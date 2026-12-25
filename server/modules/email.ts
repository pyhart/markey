import { resolveTxt } from "node:dns/promises";
import { Hono } from "hono";
import { isbot } from "isbot";
import sanitize from "sanitize-html";
import { z } from "zod";
import { esc, htmlToText, renderEmail, type EmailBlock } from "../../shared/email.ts";
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { env, publicUrl } from "../env.ts";
import { onDecision, requestApproval } from "../lib/approvals.ts";
import { openConnection, withConnection } from "../lib/connections.ts";
import { contactFilter } from "../lib/filter-sql.ts";
import { type Env, audit, body, can, db, emit, fail, found, id, notify, pick, requireWorkspace, uuid } from "../lib/http.ts";
import { loop } from "../lib/jobs.ts";
import { type Mail, sendMail } from "../lib/mailer.ts";
import { MERGE_FIELDS, personalise, setConsent } from "../lib/people.ts";
import { hmacHex, safeEqual, sign, unsign } from "../lib/vault.ts";

const cleanHtml = (h: string) => sanitize(h, { allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "h2", "h3", "blockquote", "span", "img"], allowedAttributes: { a: ["href", "title"], span: ["style"], p: ["style"], img: ["src", "alt", "width"] }, allowedStyles: { "*": { color: [/^#[0-9a-f]{3,8}$/i, /^rgb/], "text-align": [/^(left|right|center)$/] } }, allowedSchemes: ["http", "https", "mailto", "tel"] });
export const cleanBlocks = (b: any[]): EmailBlock[] => b.slice(0, 200).map((x) => (x.type === "text" ? { ...x, html: cleanHtml(x.html ?? "") } : x.type === "columns" ? { ...x, left: cleanHtml(x.left ?? ""), right: cleanHtml(x.right ?? "") } : x));

type Content = { subject: string; preheader?: string | null; blocks: EmailBlock[]; style: any };
/** Builds the final message for one person: merge fields, signed links, footer, one-click unsubscribe. */
export function compose(o: { content: Content; contact: any; sender: any; workspace: any; messageId: string; ws: string; kind: "marketing" | "transactional"; trackOpens: boolean; trackClicks: boolean; utm?: string | null; extra?: any }): Mail {
  const { contact, sender, messageId, ws } = o, unsub = `${publicUrl}/u/${sign({ w: ws, m: messageId, c: contact?.id }, "unsub")}`, s = o.workspace.settings ?? {};
  const footer = o.kind === "marketing" ? `${esc(s.legal_name || o.workspace.name)}${s.postal_address ? `<br>${esc(s.postal_address)}` : ""}<br><a href="${unsub}" style="color:#5b6876">Unsubscribe</a>` : esc(s.legal_name || o.workspace.name);
  let html = personalise(renderEmail(o.content.blocks, o.content.style, { preheader: o.content.preheader, footerHtml: "%%FOOTER%%" }), contact, o.extra, esc).replace("%%FOOTER%%", footer);
  const text = htmlToText(html);
  html = html.replace(/(<a [^>]*href=")([^"]+)(")/g, (all, a, raw, z) => {
    const url = raw.replace(/&amp;/g, "&").replace(/&#39;/g, "'"); if (!/^https?:/i.test(url) || url === unsub) return all;
    let to = url; if (o.utm) try { const u = new URL(url); if (!u.searchParams.has("utm_campaign")) { u.searchParams.set("utm_source", "email"); u.searchParams.set("utm_medium", "email"); u.searchParams.set("utm_campaign", o.utm); to = u.href; } } catch { /* keep as typed */ }
    return o.trackClicks ? `${a}${publicUrl}/t/c/${sign({ w: ws, m: messageId, u: to }, "click")}${z}` : `${a}${esc(to)}${z}`;
  });
  if (o.trackOpens) html = html.replace("</body>", `<img src="${publicUrl}/t/o/${sign({ w: ws, m: messageId }, "open")}.gif" width="1" height="1" alt="" style="display:block"></body>`);
  const mac = hmacHex(env.AUTH_SECRET, `mid:${messageId}`).slice(0, 16);
  return { from: sender.from_email, fromName: sender.from_name, to: contact?.email ?? "", replyTo: sender.reply_to, subject: personalise(o.content.subject, contact, o.extra).replace(/[\r\n]+/g, " ").slice(0, 500), html, text, messageId: `<m.${messageId}.${mac}@${sender.domain}>`, idempotencyKey: messageId, headers: o.kind === "marketing" ? { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click", Precedence: "bulk", "X-Auto-Response-Suppress": "All" } : {} };
}
/** Reads our own signed Message-ID back, for bounces and replies. */
export const readMessageId = (v: string) => { const m = v.match(/m\.([0-9a-f-]{36})\.([0-9a-f]{16})@/i); return m && safeEqual(hmacHex(env.AUTH_SECRET, `mid:${m[1]}`).slice(0, 16), m[2]) ? m[1] : null; };

export async function audienceSql(tx: Tx, a: any) {
  const lists = (a.lists ?? []) as string[], segs = (a.segments ?? []) as string[], parts: any[] = [];
  if (a.all) parts.push(tx`true`);
  if (lists.length) parts.push(tx`exists (select 1 from list_members lm where lm.contact_id = c.id and lm.list_id = any(${lists}::uuid[]))`);
  for (const s of segs) { const [r] = await tx`select rules from segments where id = ${s}`; if (!r) fail(409, "A segment used by this campaign was deleted"); parts.push(tx`(${contactFilter(tx, r.rules)})`); }
  if (a.contacts?.length) parts.push(tx`c.id = any(${a.contacts}::uuid[])`);
  if (!parts.length) return { sql: tx`false` };
  const inc = parts.reduce((x, y) => tx`${x} or ${y}`), ex: any[] = [];
  if (a.excludeLists?.length) ex.push(tx`exists (select 1 from list_members lm where lm.contact_id = c.id and lm.list_id = any(${a.excludeLists}::uuid[]))`);
  return { sql: ex.length ? tx`(${inc}) and not (${ex[0]})` : tx`(${inc})` }; // wrapped: awaiting a bare fragment would run it
}
const mailable = (tx: Tx) => tx`c.email is not null and c.email_consent = 'subscribed' and not exists (select 1 from suppressions s where s.channel = 'email' and s.address = lower(c.email))`;

/** Everything that would stop a send, in words the person can act on. */
async function problems(tx: Tx, m: any) {
  const out: string[] = [], [s] = m.sender_id ? await tx`select s.*, c.status, c.enabled from email_senders s join connections c on c.id = s.connection_id where s.id = ${m.sender_id}` : [];
  if (!s) out.push("Choose who the email is from"); else if (s.status !== "connected" || !s.enabled) out.push("The sending account needs to be connected again");
  if (!m.subject?.trim()) out.push("Write a subject");
  if (!m.blocks?.length) out.push("Add some content");
  const [w] = await tx`select current_setting('app.workspace_id') as id`, [ws] = await owner`select settings from workspaces where id = ${w.id}`;
  if (!ws.settings.postal_address || !ws.settings.legal_name) out.push("Add your company name and postal address in Settings. Marketing email must show them by law in most countries.");
  if (JSON.stringify(m.blocks).match(/"(url|src)":"(#|)"/)) out.push("A button or image has no address");
  const custom = new Set((await tx`select key from custom_fields where entity = 'contact'`).map((x) => `custom.${x.key}`)), odd = new Set([...JSON.stringify([m.subject, m.subject_b, m.preheader, m.blocks]).matchAll(/\{\{\s*([^}|]*?)\s*(?:\|[^}]*)?\}\}/g)].map((x) => x[1]).filter((k) => !MERGE_FIELDS.includes(k) && !custom.has(k)));
  if (odd.size) out.push(`These details do not exist: ${[...odd].join(", ")}`);
  const [n] = await tx`select count(*) filter (where ${mailable(tx)}) as ok, count(*) as total from contacts c where ${(await audienceSql(tx, m.audience)).sql}`;
  if (!n.ok) out.push(n.total ? "Nobody in this audience has agreed to receive email" : "The audience is empty");
  return { problems: out, audience: { total: n.total, mailable: n.ok } };
}
export async function launch(tx: Tx, cid: string) {
  const m = found((await tx`select * from email_campaigns where id = ${cid} for update`)[0], "Email"); if (!["draft", "scheduled", "awaiting_approval"].includes(m.status)) return;
  const n = await tx`insert into email_messages (email_campaign_id, contact_id, sender_id, to_email, variant) select ${cid}, c.id, ${m.sender_id}, c.email, case when ${!!m.subject_b} and abs(hashtext(c.id::text)) % 2 = 1 then 'b' else 'a' end from contacts c where ${(await audienceSql(tx, m.audience)).sql} and ${mailable(tx)} order by c.id on conflict do nothing`;
  await tx`update email_campaigns set status = 'sending', started_at = now() where id = ${cid}`;
  await emit(tx, { type: "email_campaign.started", campaignId: m.campaign_id, subject: { type: "email_campaign", id: cid }, data: { name: m.name, recipients: n.count } });
}
onDecision("email.send", async (tx, a, ok) => { await tx`update email_campaigns set status = ${ok ? "scheduled" : "draft"}, scheduled_at = ${ok ? a.payload.at ?? new Date() : null} where id = ${a.subject_id} and status = 'awaiting_approval'`; });

/** The only way a campaign goes out: used by the page and by the assistant. */
export async function requestSend(tx: Tx, ws: string, cid: string, at: string | null, who: { id: string | null; canSend: boolean }) {
  const m = found((await tx`select * from email_campaigns where id = ${cid} for update`)[0], "Email"); if (m.status !== "draft") fail(409, "This email is not a draft");
  const p = await problems(tx, m); if (p.problems.length) fail(422, p.problems.join(". "));
  if (!who.canSend) { await tx`update email_campaigns set status = 'awaiting_approval', scheduled_at = ${at} where id = ${cid}`; await requestApproval(tx, ws, { kind: "email.send", subjectType: "email_campaign", subjectId: cid, title: `Send "${m.name}" to ${p.audience.mailable} people`, payload: { at }, by: who.id, link: `/email/${cid}` }); return "awaiting_approval"; }
  if (at && +new Date(at) > Date.now()) { await tx`update email_campaigns set status = 'scheduled', scheduled_at = ${at} where id = ${cid}`; return "scheduled"; }
  await launch(tx, cid); return "sending";
}

/** Queues one email outside a campaign: automations, bookings, tests. */
export async function queueEmail(tx: Tx, o: { contactId?: string | null; to?: string; senderId: string; content: Content; kind: "marketing" | "transactional"; runStepId?: string; extra?: any }) {
  let to = o.to; if (o.contactId) { const [c] = await tx`select email from contacts where id = ${o.contactId}`; to = c?.email; } if (!to) throw new Error("This contact has no email address");
  const [m] = await tx`insert into email_messages (contact_id, sender_id, to_email, kind, run_step_id, content) values (${o.contactId ?? null}, ${o.senderId}, ${to}, ${o.kind}, ${o.runStepId ?? null}, ${tx.json({ ...o.content, extra: o.extra } as any)}) on conflict do nothing returning id`;
  return m?.id as string | undefined;
}

async function runSender(s: any) {
  const [slot] = await owner`insert into sender_slots (sender_id) values (${s.sender_id}) on conflict (sender_id) do update set sent_today = case when sender_slots.day = current_date then sender_slots.sent_today else 0 end, day = current_date returning *, last_at::text as seen, extract(epoch from now() - last_at) as age`;
  if (slot.paused_until && +slot.paused_until > Date.now()) return;
  const rate = Math.max(0.1, slot.factor) * s.per_minute / 60; let n = Math.min(25, Math.floor(Math.max(1 / rate, Number(slot.age)) * rate)); if (Number(slot.age) * rate < 1) return;
  if (s.per_day) n = Math.min(n, s.per_day - slot.sent_today); if (n <= 0) return;
  // The slot is taken before anything is claimed. Only one worker wins it.
  const [won] = await owner`update sender_slots set last_at = now() where sender_id = ${s.sender_id} and last_at = ${slot.seen}::text::timestamptz returning 1`; if (!won) return;
  const claimed = await inWorkspace(s.workspace_id, async (tx) => {
    const rows = await tx`select m.id from email_messages m left join email_campaigns k on k.id = m.email_campaign_id where m.sender_id = ${s.sender_id} and m.status = 'queued' and m.next_attempt_at <= now() and (k.id is null or k.status = 'sending') order by (m.kind = 'transactional') desc, m.next_attempt_at, m.id limit ${n} for update of m skip locked`;
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    // Consent is checked again here, at the last moment, not only when the audience was built.
    await tx`update email_messages m set status = 'skipped', reason = 'No longer agreed to receive email' where m.id = any(${ids}::uuid[]) and m.kind = 'marketing' and not exists (select 1 from contacts c where c.id = m.contact_id and ${mailable(tx)})`;
    await tx`update email_messages m set status = 'skipped', reason = 'This address does not accept mail' where m.id = any(${ids}::uuid[]) and m.kind = 'transactional' and m.status = 'queued' and exists (select 1 from suppressions x where x.channel = 'email' and x.address = lower(m.to_email) and x.reason in ('bounced','complained'))`;
    return tx`update email_messages m set status = 'sending', claimed_at = now(), attempts = attempts + 1 where m.id = any(${ids}::uuid[]) and m.status = 'queued' returning m.*`;
  });
  if (!claimed.length) return;
  const [w] = await owner`select id, name, settings from workspaces where id = ${s.workspace_id}`;
  const ctx = await inWorkspace(s.workspace_id, async (tx) => ({ contacts: new Map((await tx`select c.*, co.name as company from contacts c left join companies co on co.id = c.company_id where c.id = any(${claimed.map((m) => m.contact_id).filter(Boolean)}::uuid[])`).map((c) => [c.id, c])), camps: new Map((await tx`select e.*, k.utm_campaign from email_campaigns e left join campaigns k on k.id = e.campaign_id where e.id = any(${[...new Set(claimed.map((m) => m.email_campaign_id).filter(Boolean))]}::uuid[])`).map((c) => [c.id, c])) }));
  let conn: any; try { conn = await openConnection(s.workspace_id, s.connection_id); } catch (e: any) { await release(s, claimed.map((m) => m.id), e.message); return; }
  let stop: string | null = null, throttled = false; const list = [...claimed], back: string[] = [];
  await Promise.all(Array.from({ length: Math.min(5, list.length) }, async () => {
    for (let m; (m = list.shift()); ) {
      if (stop || throttled) { back.push(m.id); continue; }
      const k: any = m.email_campaign_id ? ctx.camps.get(m.email_campaign_id) : null, content = k ? { subject: m.variant === "b" && k.subject_b ? k.subject_b : k.subject, preheader: k.preheader, blocks: k.blocks, style: k.style } : m.content, contact = ctx.contacts.get(m.contact_id) ?? { email: m.to_email };
      let r: any; try { const mail = compose({ content, contact: { ...contact, email: m.to_email }, sender: s, workspace: w, messageId: m.id, ws: s.workspace_id, kind: m.kind, trackOpens: k ? k.track_opens : m.kind === "marketing", trackClicks: k ? k.track_clicks : m.kind === "marketing", utm: k?.utm_campaign, extra: content.extra }); r = await sendMail(conn, mail); r.subject = mail.subject; } catch (e: any) { r = { kind: "failed", reason: e.message }; }
      if (r.kind === "retry") { throttled = true; if (m.attempts < 6) { back.push(m.id); continue; } r.kind = "failed"; }
      if (r.kind === "broken") { stop = r.reason; back.push(m.id); continue; }
      await inWorkspace(s.workspace_id, (tx) => recordResult(tx, m, k, r)).catch((e) => console.error("[email] could not record", m.id, e.message));
    }
  }));
  const sent = claimed.length - back.length;
  await owner`update sender_slots set sent_today = sent_today + ${sent}, factor = ${throttled ? owner`greatest(0.1, factor * 0.75)` : owner`least(1, factor + 0.05)`}, paused_until = ${throttled ? new Date(Date.now() + 15_000) : null} where sender_id = ${s.sender_id}`;
  if (back.length) stop ? await release(s, back, stop) : await inWorkspace(s.workspace_id, (tx) => tx`update email_messages set status = 'queued', next_attempt_at = now() + make_interval(secs => 15 * attempts * attempts) where id = any(${back}::uuid[]) and status = 'sending'`);
}
/** The sending account itself failed. Nothing more goes out until someone fixes it. */
async function release(s: any, ids: string[], why: string) {
  await owner`update sender_slots set paused_until = now() + interval '10 minutes' where sender_id = ${s.sender_id}`;
  await inWorkspace(s.workspace_id, async (tx) => {
    await tx`update email_messages set status = 'queued', next_attempt_at = now() + interval '10 minutes', attempts = greatest(0, attempts - 1) where id = any(${ids}::uuid[]) and status = 'sending'`;
    for (const k of await tx`update email_campaigns set status = 'paused', pause_reason = ${why} where id in (select email_campaign_id from email_messages where id = any(${ids}::uuid[])) and status = 'sending' returning id, name, created_by`) await notify(tx, [k.created_by], { kind: "email", title: `Sending paused: ${k.name}`, body: why, link: `/email/${k.id}` });
  });
}
async function recordResult(tx: Tx, m: any, k: any, r: any) {
  const st = r.kind === "sent" ? "sent" : r.kind;
  const [ok] = await tx`update email_messages set status = ${st}, reason = ${r.reason ?? null}, provider_id = ${r.providerId ?? null}, subject = ${r.subject ?? null}, sent_at = ${st === "sent" ? new Date() : null} where id = ${m.id} and status = 'sending' returning id`; if (!ok) return;
  if (st === "sent") { if (m.contact_id) { await tx`update contacts set last_contacted_at = now() where id = ${m.contact_id}`; await emit(tx, { type: "email.sent", contactId: m.contact_id, campaignId: k?.campaign_id, subject: { type: "email_message", id: m.id }, data: { subject: r.subject, email: k?.name } }); } }
  if (st === "bounced") await bounce(tx, m.id, "hard", r.reason);
}
export async function bounce(tx: Tx, mid: string, kind: "hard" | "soft" | "complaint", detail?: string) {
  const [m] = await tx`select m.*, k.campaign_id as umbrella from email_messages m left join email_campaigns k on k.id = m.email_campaign_id where m.id = ${mid}`; if (!m) return;
  await tx`insert into email_events (message_id, type, detail) values (${mid}, ${kind === "complaint" ? "complained" : kind === "hard" ? "bounced" : "soft_bounced"}, ${tx.json({ detail: detail ?? null })})`;
  if (kind === "soft") { const [n] = await tx`select count(*) as n from email_events e join email_messages x on x.id = e.message_id where lower(x.to_email) = ${m.to_email.toLowerCase()} and e.type = 'soft_bounced' and e.created_at > coalesce((select max(sent_at) from email_messages d where lower(d.to_email) = ${m.to_email.toLowerCase()} and d.status = 'delivered'), 'epoch')`; if (n.n < 5) return; }
  const st = kind === "complaint" ? "complained" : "bounced"; if (m.status === "complained") return;
  await tx`update email_messages set status = ${st}, reason = ${detail ?? null} where id = ${mid}`;
  await tx`insert into suppressions (address, channel, reason, detail) values (${m.to_email.toLowerCase()}, 'email', ${st}, ${detail ?? null}) on conflict (workspace_id, channel, address) do update set reason = excluded.reason, detail = excluded.detail`;
  if (m.contact_id && kind === "complaint") await setConsent(tx, m.contact_id, "email", "unsubscribed", "spam complaint");
  if (m.contact_id) await emit(tx, { type: `email.${st}`, contactId: m.contact_id, campaignId: m.umbrella, subject: { type: "email_message", id: mid }, data: { detail } });
}
export async function sendTick() {
  // Finish what a crash interrupted. The provider may already have accepted these, so they are never sent again.
  for (const m of await owner`update email_messages set status = 'unknown', reason = 'Interrupted while sending. It may or may not have arrived, so it was not sent again.' where status = 'sending' and claimed_at < now() - interval '10 minutes' returning id`) console.warn("[email] unknown outcome", m.id);
  for (const k of await owner`select id, workspace_id, name, created_by from email_campaigns where status = 'scheduled' and scheduled_at <= now() limit 20`)
    await inWorkspace(k.workspace_id, async (tx) => { const [m] = await tx`select * from email_campaigns where id = ${k.id} and status = 'scheduled' for update`; if (!m) return; const p = await problems(tx, m); if (p.problems.length) { await tx`update email_campaigns set status = 'draft', pause_reason = ${p.problems.join(". ")} where id = ${k.id}`; await notify(tx, [k.created_by], { kind: "email", title: `Not sent: ${k.name}`, body: p.problems.join(". "), link: `/email/${k.id}` }); } else await launch(tx, k.id); });
  const senders = await owner`select distinct on (s.id) s.id as sender_id, s.workspace_id, s.connection_id, s.from_name, s.from_email, s.reply_to, s.domain, s.per_minute, s.per_day from email_senders s where exists (select 1 from email_messages m where m.sender_id = s.id and m.status = 'queued' and m.next_attempt_at <= now())`;
  await Promise.all(senders.map((s) => runSender(s).catch((e) => console.error("[email]", e.message))));
  for (const k of await owner`select k.id, k.workspace_id from email_campaigns k where k.status = 'sending'`) await inWorkspace(k.workspace_id, async (tx) => {
    const [n] = await tx`select count(*) filter (where status in ('queued','sending')) as left, count(*) filter (where sent_at is not null) as sent, count(*) filter (where status = 'bounced') as bounced, count(*) filter (where status = 'complained') as complained from email_messages where email_campaign_id = ${k.id}`;
    if (n.sent >= 100 && (n.bounced / n.sent >= 0.05 || n.complained / n.sent >= 0.002)) { const why = n.bounced / n.sent >= 0.05 ? `${((100 * n.bounced) / n.sent).toFixed(1)}% of addresses bounced. Clean the list before going on.` : `${((100 * n.complained) / n.sent).toFixed(2)}% marked it as spam.`; const [x] = await tx`update email_campaigns set status = 'paused', pause_reason = ${why} where id = ${k.id} and status = 'sending' and pause_reason is null returning name, created_by`; if (x) await notify(tx, [x.created_by], { kind: "email", title: `Sending paused: ${x.name}`, body: why, link: `/email/${k.id}` }); }
    else if (!n.left) { const [x] = await tx`update email_campaigns set status = 'sent', finished_at = now() where id = ${k.id} and status = 'sending' returning name, created_by, campaign_id`; if (x) { await emit(tx, { type: "email_campaign.sent", campaignId: x.campaign_id, subject: { type: "email_campaign", id: k.id }, data: { name: x.name, sent: n.sent } }); await notify(tx, [x.created_by], { kind: "email", title: `Sent: ${x.name}`, body: `${n.sent} emails`, link: `/email/${k.id}` }); } }
  });
}
loop(1000, sendTick);

const campaignBody = z.object({ name: z.string().trim().min(1).max(200), campaign_id: uuid.nullish(), sender_id: uuid.nullish(), subject: z.string().max(300), subject_b: z.string().max(300).nullish(), preheader: z.string().max(300).nullish(), blocks: z.array(z.any()).max(200), style: z.record(z.string(), z.any()), audience: z.object({ all: z.boolean().optional(), lists: z.array(uuid).optional(), segments: z.array(uuid).optional(), excludeLists: z.array(uuid).optional() }), track_opens: z.boolean(), track_clicks: z.boolean() }).partial();
const stats = (tx: Tx) => tx`(select jsonb_build_object('total', count(*), 'sent', count(*) filter (where sent_at is not null), 'delivered', count(*) filter (where status = 'delivered'), 'opened', count(opened_at), 'clicked', count(clicked_at), 'bounced', count(*) filter (where status = 'bounced'), 'complained', count(*) filter (where status = 'complained'), 'failed', count(*) filter (where status = 'failed'), 'skipped', count(*) filter (where status = 'skipped'), 'unknown', count(*) filter (where status = 'unknown'), 'queued', count(*) filter (where status in ('queued','sending'))) from email_messages m where m.email_campaign_id = e.id)`;
const editable = (m: any) => { if (!["draft", "awaiting_approval", "scheduled"].includes(m.status)) fail(409, "This email has already started sending and cannot be changed"); };
export const email = new Hono<Env>().use(requireWorkspace)
  .get("/campaigns", can("email.view"), async (c) => c.json(await db(c, (tx) => tx`select e.id, e.name, e.subject, e.status, e.scheduled_at, e.started_at, e.finished_at, e.pause_reason, e.campaign_id, e.updated_at, ${stats(tx)} as stats from email_campaigns e order by coalesce(e.scheduled_at, e.updated_at) desc limit 200`)))
  .post("/campaigns", can("email.create"), async (c) => { const b: any = await body(c, campaignBody.extend({ template_id: uuid.nullish() })); return c.json(await db(c, async (tx) => { const t = b.template_id ? (await tx`select * from email_templates where id = ${b.template_id}`)[0] : null, [s] = await tx`select id from email_senders order by created_at limit 1`; return (await tx`insert into email_campaigns (name, subject, preheader, blocks, style, sender_id, campaign_id, audience, created_by) values (${b.name ?? "Untitled email"}, ${b.subject ?? t?.subject ?? ""}, ${b.preheader ?? t?.preheader ?? null}, ${tx.json(cleanBlocks(b.blocks ?? t?.blocks ?? []) as any)}, ${tx.json(b.style ?? t?.style ?? {})}, ${b.sender_id ?? s?.id ?? null}, ${b.campaign_id ?? null}, ${tx.json(b.audience ?? {})}, ${c.get("user").id}) returning *`)[0]; })); })
  .get("/campaigns/:id", can("email.view"), async (c) => c.json(await db(c, async (tx) => { const m = found((await tx`select e.*, ${stats(tx)} as stats from email_campaigns e where e.id = ${id(c)}`)[0], "Email"); return { ...m, check: ["draft", "scheduled", "awaiting_approval"].includes(m.status) ? await problems(tx, m) : null, links: await tx`select url, count(*) as clicks, count(distinct message_id) as people from email_events v join email_messages m on m.id = v.message_id where m.email_campaign_id = ${id(c)} and v.type = 'clicked' and not is_bot group by url order by 3 desc limit 50`, variants: m.subject_b ? await tx`select variant, count(sent_at) as sent, count(opened_at) as opened, count(clicked_at) as clicked from email_messages where email_campaign_id = ${id(c)} group by variant order by 1` : null }; })))
  .patch("/campaigns/:id", can("email.edit"), async (c) => { const b: any = await body(c, campaignBody); return c.json(await db(c, async (tx) => { const m = found((await tx`select * from email_campaigns where id = ${id(c)} for update`)[0], "Email"); editable(m); const set: any = { ...b }; if (b.blocks) set.blocks = tx.json(cleanBlocks(b.blocks) as any); if (b.style) set.style = tx.json(b.style); if (b.audience) set.audience = tx.json(b.audience);
    // Editing after approval or scheduling takes it back to draft, so what was approved is what gets sent.
    if (m.status !== "draft") { set.status = "draft"; set.scheduled_at = null; await tx`update approvals set status = 'expired' where subject_id = ${id(c)} and status = 'pending'`; }
    return (await tx`update email_campaigns set ${tx(set)}, pause_reason = null, updated_at = now() where id = ${id(c)} returning *`)[0]; })); })
  .delete("/campaigns/:id", can("email.delete"), async (c) => { await db(c, async (tx) => { const m = found((await tx`select status from email_campaigns where id = ${id(c)}`)[0], "Email"); if (m.status === "sending") fail(409, "Pause it before deleting"); await tx`delete from email_campaigns where id = ${id(c)}`; }); return c.json({ ok: true }); })
  .post("/campaigns/:id/send", can("email.edit"), async (c) => {
    const b = await body(c, z.object({ at: z.string().datetime({ offset: true }).nullish() }));
    return c.json(await db(c, async (tx) => { const status = await requestSend(tx, c.get("ws"), id(c), b.at ?? null, { id: c.get("user").id, canSend: c.get("perms").has("email.send") }); await audit(tx, c.get("actor"), status === "awaiting_approval" ? "email.approval_asked" : "email.sent", { type: "email_campaign", id: id(c) }, { at: b.at }); return { status }; }));
  })
  .post("/campaigns/:id/pause", can("email.send"), async (c) => { await db(c, (tx) => tx`update email_campaigns set status = case when status = 'scheduled' then 'draft' else 'paused' end, pause_reason = 'Paused by hand' where id = ${id(c)} and status in ('sending','scheduled')`); return c.json({ ok: true }); })
  .post("/campaigns/:id/resume", can("email.send"), async (c) => { await db(c, async (tx) => { const [m] = await tx`update email_campaigns set status = 'sending' where id = ${id(c)} and status = 'paused' returning sender_id`; if (m) await owner`update sender_slots set paused_until = null where sender_id = ${m.sender_id}`; }); return c.json({ ok: true }); })
  .post("/campaigns/:id/cancel", can("email.send"), async (c) => { await db(c, async (tx) => { await tx`update email_campaigns set status = 'cancelled', finished_at = now() where id = ${id(c)} and status in ('sending','paused','scheduled')`; await tx`update email_messages set status = 'skipped', reason = 'Cancelled' where email_campaign_id = ${id(c)} and status = 'queued'`; }); return c.json({ ok: true }); })
  .post("/campaigns/:id/test", can("email.edit"), async (c) => { const b = await body(c, z.object({ to: z.string().email().optional() })); const to = b.to ?? c.get("user").email; await db(c, async (tx) => { const m = found((await tx`select * from email_campaigns where id = ${id(c)}`)[0], "Email"); if (!m.sender_id) fail(422, "Choose who the email is from"); await queueEmail(tx, { to, senderId: m.sender_id, kind: "transactional", content: { subject: `[Test] ${m.subject}`, preheader: m.preheader, blocks: m.blocks, style: m.style }, extra: { first_name: c.get("user").name.split(" ")[0] } }); }); return c.json({ to }); })
  .get("/campaigns/:id/recipients", can("email.view"), async (c) => c.json(await db(c, (tx) => tx`select m.id, m.contact_id, m.to_email, m.status, m.reason, m.sent_at, m.opened_at, m.clicked_at from email_messages m where m.email_campaign_id = ${id(c)} ${c.req.query("status") ? tx`and m.status = ${c.req.query("status")!}` : tx``} order by m.sent_at desc nulls last limit 200`)))
  .get("/templates", can("email.view"), async (c) => c.json(await db(c, (tx) => tx`select * from email_templates order by updated_at desc`)))
  .post("/templates", can("email.create"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1), subject: z.string().default(""), preheader: z.string().nullish(), blocks: z.array(z.any()), style: z.record(z.string(), z.any()).default({}) })); return c.json((await db(c, (tx) => tx`insert into email_templates (name, subject, preheader, blocks, style) values (${b.name}, ${b.subject}, ${b.preheader ?? null}, ${tx.json(cleanBlocks(b.blocks) as any)}, ${tx.json(b.style)}) returning *`))[0]); })
  .delete("/templates/:id", can("email.delete"), async (c) => { await db(c, (tx) => tx`delete from email_templates where id = ${id(c)}`); return c.json({ ok: true }); })
  .get("/senders", can("email.view"), async (c) => c.json(await db(c, (tx) => tx`select s.*, c.name as connection, c.provider, c.status from email_senders s join connections c on c.id = s.connection_id order by s.created_at`)))
  .post("/senders", can("integrations.connect"), async (c) => { const b = await body(c, z.object({ connection_id: uuid, from_name: z.string().trim().min(1).max(80), from_email: z.string().email(), reply_to: z.string().email().nullish(), per_minute: z.number().int().min(1).max(6000).default(60), per_day: z.number().int().min(1).nullish() })); return c.json((await db(c, async (tx) => { const [k] = await tx`select provider from connections where id = ${b.connection_id}`; if (!["smtp", "mailbox", "resend", "sendgrid", "postmark", "mailgun"].includes(k?.provider)) fail(422, "Choose an account that can send email"); return tx`insert into email_senders ${tx({ ...b, domain: b.from_email.split("@")[1].toLowerCase() } as any)} returning *`; }))[0]); })
  .patch("/senders/:id", can("integrations.connect"), async (c) => { const b: any = await body(c, z.object({ from_name: z.string().trim().min(1).optional(), reply_to: z.string().email().nullish(), per_minute: z.number().int().min(1).max(6000).optional(), per_day: z.number().int().min(1).nullish() })); return c.json(found((await db(c, (tx) => tx`update email_senders set ${tx(b)} where id = ${id(c)} returning *`))[0], "Sender")); })
  .delete("/senders/:id", can("integrations.manage"), async (c) => { await db(c, (tx) => tx`delete from email_senders where id = ${id(c)}`); return c.json({ ok: true }); })
  .post("/senders/:id/check", can("email.view"), async (c) => {
    const s = found((await db(c, (tx) => tx`select s.*, c.provider from email_senders s join connections c on c.id = s.connection_id where s.id = ${id(c)}`))[0], "Sender"), txt = async (n: string) => (await resolveTxt(n).catch(() => [])).map((x) => x.join(""));
    const [root, dmarc] = await Promise.all([txt(s.domain), txt(`_dmarc.${s.domain}`)]), spf = root.filter((x) => /^v=spf1/i.test(x)), dm = dmarc.find((x) => /^v=DMARC1/i.test(x)), sel = ["google", "selector1", "selector2", "resend", "s1", "k1", "pm", "mail", "default", "dkim", "mxvault"], dkim = (await Promise.all(sel.map(async (x) => ((await txt(`${x}._domainkey.${s.domain}`)).some((r) => /p=[A-Za-z0-9+/]/.test(r)) ? x : null)))).filter(Boolean);
    const dns = { spf: { ok: spf.length === 1, found: spf[0] ?? null, note: spf.length > 1 ? "There are two SPF records. Keep one." : spf.length ? null : "Add the SPF record your sending service gives you." }, dkim: { ok: dkim.length > 0, found: dkim.join(", ") || null, note: dkim.length ? null : "No key found under the common names. If your sending service shows the domain as verified, this is fine." }, dmarc: { ok: !!dm, found: dm ?? null, note: dm ? null : `Add a TXT record at _dmarc.${s.domain} with v=DMARC1; p=none; rua=mailto:you@${s.domain}` } };
    await db(c, (tx) => tx`update email_senders set dns = ${tx.json(dns)}, dns_checked_at = now() where id = ${s.id}`); return c.json(dns);
  })
  .get("/suppressions", can("email.view"), async (c) => c.json(await db(c, (tx) => tx`select * from suppressions order by created_at desc limit 500`)))
  .post("/suppressions", can("email.edit"), async (c) => { const b = await body(c, z.object({ addresses: z.array(z.string().email()).min(1).max(50000) })); await db(c, async (tx) => { const a = b.addresses.map((x) => x.toLowerCase()); await tx`insert into suppressions (address, channel, reason, detail) select unnest(${a}::text[]), 'email', 'unsubscribed', 'added by hand' on conflict do nothing`; await tx`update contacts set email_consent = 'unsubscribed' where lower(email) = any(${a}::text[])`; }); return c.json({ ok: true }); });

// ---- Addresses that mail programs and recipients open
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const PROXY = /GoogleImageProxy|YahooMailProxy|safelinks|proofpoint|mimecast|barracuda|headless/i;
const machine = (c: any, sentAt?: Date | null) => { const ua = c.req.header("user-agent") ?? ""; return !ua || ua === "Mozilla/5.0" || isbot(ua) || PROXY.test(ua) || (sentAt ? Date.now() - +sentAt < 5000 : false); };
async function track(ws: string, mid: string, type: "opened" | "clicked", c: any, url?: string) {
  await inWorkspace(ws, async (tx) => {
    const [m] = await tx`select m.id, m.contact_id, m.sent_at, m.email_campaign_id, k.campaign_id, k.name from email_messages m left join email_campaigns k on k.id = m.email_campaign_id where m.id = ${mid}`; if (!m) return;
    const bot = machine(c, env.NODE_ENV === "test" ? null : m.sent_at); await tx`insert into email_events (message_id, type, url, is_bot) values (${mid}, ${type}, ${url ?? null}, ${bot})`; if (bot) return;
    const col = type === "opened" ? "opened_at" : "clicked_at", [first] = await tx`update email_messages set ${tx(col)} = now(), opened_at = coalesce(opened_at, now()) where id = ${mid} and ${tx(col)} is null returning id`;
    if (m.contact_id) { await tx`update contacts set last_seen_at = now() where id = ${m.contact_id}`; if (first) await emit(tx, { type: `email.${type}`, contactId: m.contact_id, campaignId: m.campaign_id, subject: { type: "email_campaign", id: m.email_campaign_id ?? mid }, data: { url, email: m.name } }); }
  });
}
const page = (title: string, inner: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{font:17px/1.5 system-ui,sans-serif;color:#1b2733;background:#eef1f4;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;padding:32px;border-radius:8px;max-width:420px;margin:16px}h1{font-size:22px;margin:0 0 16px}button{font:inherit;font-weight:600;background:#0070ee;color:#fff;border:0;border-radius:6px;padding:11px 18px;cursor:pointer}</style></head><body><main><h1>${esc(title)}</h1>${inner}</main></body></html>`;
async function verifySns(b: any) {
  const u = new URL(b.SigningCertURL ?? "x:"); if (u.protocol !== "https:" || !/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname)) return false;
  const cert = await (await fetch(u, { redirect: "error" })).text(), f = b.Type === "Notification" ? ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"], { createVerify } = await import("node:crypto");
  return createVerify(b.SignatureVersion === "2" ? "RSA-SHA256" : "RSA-SHA1").update(f.filter((k) => b[k] !== undefined).map((k) => `${k}\n${b[k]}\n`).join("")).verify(cert, b.Signature, "base64");
}
type Signal = { ref?: string | null; kind: "delivered" | "hard" | "soft" | "complaint"; detail?: string; key: string };
export const emailPublic = new Hono()
  .get("/t/o/:t", async (c) => { const p = unsign(c.req.param("t").replace(/\.gif$/, ""), "open"); if (p) await track(p.w, p.m, "opened", c).catch(() => {}); return c.body(GIF, 200, { "content-type": "image/gif", "cache-control": "no-store, private" }); })
  .on(["GET", "HEAD"], "/t/c/:t", async (c) => { const p = unsign(c.req.param("t"), "click"); if (!p || !/^https?:\/\//i.test(p.u)) return c.html(page("This link is not valid", ""), 404); if (c.req.method === "GET") await track(p.w, p.m, "clicked", c, p.u).catch(() => {}); c.header("cache-control", "no-store"); c.header("referrer-policy", "no-referrer"); return c.redirect(p.u, 302); })
  // Opening the link only shows a button, because mail scanners open every link. One-click POST acts at once.
  .get("/u/:t", (c) => { const p = unsign(c.req.param("t"), "unsub"); return p ? c.html(page("Stop receiving these emails?", `<form method="post"><button name="from" value="page">Unsubscribe</button></form>`)) : c.html(page("This link is not valid", ""), 404); })
  .post("/u/:t", async (c) => {
    const p = unsign(c.req.param("t"), "unsub");
    if (p) await inWorkspace(p.w, async (tx) => { const [m] = await tx`select m.*, k.campaign_id as umbrella from email_messages m left join email_campaigns k on k.id = m.email_campaign_id where m.id = ${p.m}`; const cid = m?.contact_id ?? p.c; if (cid) await setConsent(tx, cid, "email", "unsubscribed", "unsubscribe link", `Email ${p.m}`); if (m) { await tx`insert into suppressions (address, channel, reason) values (${m.to_email.toLowerCase()}, 'email', 'unsubscribed') on conflict do nothing`; await tx`insert into email_events (message_id, type) values (${m.id}, 'unsubscribed')`; } });
    return c.html(page("You are unsubscribed", ""));
  })
  .post("/hooks/email/:conn", async (c) => {
    const raw = Buffer.from(await c.req.arrayBuffer()), cid = c.req.param("conn"); if (!uuid.safeParse(cid).success || raw.length > 5_000_000) return c.json({}, 404);
    const [k] = await owner`select id, workspace_id, provider from connections where id = ${cid}`; if (!k) return c.json({}, 404);
    const conn = await openConnection(k.workspace_id, k.id).catch(() => null); if (!conn) return c.json({}, 404);
    const sec = conn.secret.webhook_secret, h = (n: string) => c.req.header(n) ?? "", out: Signal[] = []; let j: any; try { j = JSON.parse(raw.toString()); } catch { return c.json({}, 400); }
    const fresh = (t: number, s: number) => Math.abs(Date.now() / 1000 - t) < s;
    if (k.provider === "resend") {
      if (!sec) return c.json({ error: "No signing secret saved" }, 401);
      const want = hmacB64(Buffer.from(sec.replace(/^whsec_/, ""), "base64"), `${h("svix-id")}.${h("svix-timestamp")}.${raw}`); if (!fresh(Number(h("svix-timestamp")), 300) || !h("svix-signature").split(" ").some((s) => safeEqual(s.replace(/^v1,/, ""), want))) return c.json({}, 401);
      const b = j.data?.bounce, kind = j.type === "email.delivered" ? "delivered" : j.type === "email.bounced" ? (/transient|soft/i.test(b?.type ?? "") ? "soft" : "hard") : j.type === "email.complained" ? "complaint" : j.type === "email.delivery_delayed" ? null : null; if (kind) out.push({ ref: j.data.email_id, kind, detail: b?.message, key: h("svix-id") });
    } else if (k.provider === "postmark") {
      if (!sec || !safeEqual(h("x-webhook-secret") || Buffer.from(h("authorization").replace(/^Basic /, ""), "base64").toString().split(":").slice(1).join(":"), sec)) return c.json({}, 401);
      const kind = j.RecordType === "Delivery" ? "delivered" : j.RecordType === "SpamComplaint" ? "complaint" : j.RecordType === "Bounce" ? (["HardBounce", "BadEmailAddress", "ManuallyDeactivated"].includes(j.Type) ? "hard" : ["SoftBounce", "Transient", "DnsError", "Blocked"].includes(j.Type) ? "soft" : null) : null; if (kind) out.push({ ref: j.MessageID, kind, detail: j.Description, key: `${j.RecordType}${j.ID ?? j.MessageID}` });
    } else if (k.provider === "mailgun") {
      const s = j.signature ?? {}; if (!sec || !fresh(Number(s.timestamp), 900) || !safeEqual(hmacHex(sec, `${s.timestamp}${s.token}`), String(s.signature))) return c.json({}, 401);
      const e = j["event-data"] ?? {}, kind = e.event === "delivered" ? "delivered" : e.event === "complained" ? "complaint" : e.event === "failed" ? (e.severity === "permanent" ? "hard" : "soft") : null; if (kind) out.push({ ref: e["user-variables"]?.mid ?? e.message?.headers?.["message-id"], kind, detail: e["delivery-status"]?.message, key: e.id });
    } else if (k.provider === "sendgrid") {
      const { createPublicKey, verify } = await import("node:crypto"); if (!sec) return c.json({}, 401);
      let ok = false; try { ok = verify("sha256", Buffer.concat([Buffer.from(h("x-twilio-email-event-webhook-timestamp")), raw]), createPublicKey({ key: Buffer.from(sec, "base64"), format: "der", type: "spki" }), Buffer.from(h("x-twilio-email-event-webhook-signature"), "base64")); } catch { /* bad key */ } if (!ok) return c.json({}, 401);
      for (const e of Array.isArray(j) ? j : []) { const kind = e.event === "delivered" ? "delivered" : e.event === "spamreport" ? "complaint" : e.event === "bounce" ? (e.type === "blocked" || /^4/.test(e.status ?? "") ? "soft" : "hard") : null; if (kind) out.push({ ref: e.mid, kind, detail: e.reason, key: e.sg_event_id }); }
    } else if (k.provider === "smtp") {
      if (!(await verifySns(j).catch(() => false))) return c.json({}, 401); // Amazon SES through SNS, for people who send with SES over SMTP
      if (conn.config.sns_topic && conn.config.sns_topic !== j.TopicArn) return c.json({}, 401);
      if (j.Type === "SubscriptionConfirmation") { const u = new URL(j.SubscribeURL); if (/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname)) { await fetch(u); await owner`update connections set config = config || ${owner.json({ sns_topic: j.TopicArn })} where id = ${k.id}`; } return c.json({}); }
      const m = JSON.parse(j.Message), t = m.notificationType ?? m.eventType, hid = m.mail?.headers?.find((x: any) => /^message-id$/i.test(x.name))?.value ?? m.mail?.commonHeaders?.messageId ?? "", b = m.bounce, kind = t === "Delivery" ? "delivered" : t === "Complaint" ? "complaint" : t === "Bounce" ? (b.bounceType === "Permanent" ? "hard" : ["MessageTooLarge", "ContentRejected", "AttachmentRejected"].includes(b.bounceSubType) ? null : "soft") : null; if (kind) out.push({ ref: readMessageId(hid), kind, detail: b?.bouncedRecipients?.[0]?.diagnosticCode, key: j.MessageId });
    }
    for (const s of out) {
      const [n] = await owner`insert into webhook_receipts (provider, delivery_id) values (${`${k.provider}:${k.id}`}, ${s.key}) on conflict do nothing returning 1`; if (!n || !s.ref) continue;
      await inWorkspace(k.workspace_id, async (tx) => { const [m] = uuid.safeParse(s.ref).success ? await tx`select id from email_messages where id = ${s.ref!} or provider_id = ${s.ref!}` : await tx`select id from email_messages where provider_id = ${s.ref!}`; if (!m) return; if (s.kind === "delivered") await tx`update email_messages set status = 'delivered' where id = ${m.id} and status in ('sent','unknown','sending')`; else await bounce(tx, m.id, s.kind, s.detail); });
    }
    return c.json({ ok: true });
  });
function hmacB64(key: Buffer, v: string) { return Buffer.from(hmacHex(key as any, v), "hex").toString("base64"); }
void pick; void withConnection;
