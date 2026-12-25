// The conversation core. Every channel puts messages in through receive() and sends them out through deliver().
import sanitize from "sanitize-html";
import { FormData } from "undici";
import { htmlToText } from "../../shared/email.ts";
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { env } from "../env.ts";
import { type Conn, withConnection } from "./connections.ts";
import { type Actor, emit, notify } from "./http.ts";
import { type Media, mediaBytes, mediaUrl } from "./media.ts";
import { api, ApiError, said } from "./net.ts";
import { contactName, setConsent, upsertContact } from "./people.ts";
import { bearer, checkMailHost, FB, IG, smtpTransport } from "./providers.ts";
import { hmacHex, safeEqual } from "./vault.ts";

export const CHANNEL: Record<string, string> = { mailbox: "email", whatsapp: "whatsapp", messenger: "messenger", instagram_dm: "instagram", webchat: "webchat" };
const WINDOW: Record<string, number> = { whatsapp: 24, messenger: 24, instagram: 24 };
export const windowOpen = (channel: string, lastIn: Date | null) => !WINDOW[channel] || (!!lastIn && Date.now() - +lastIn < WINDOW[channel] * 3600_000);
const SYSTEM: Actor = { type: "system", id: null };
export type Attachment = { media_id?: string; url?: string; name: string; mime: string; size?: number };
export type Incoming = { connectionId: string; channel: string; user: string; name?: string | null; email?: string | null; phone?: string | null; avatar?: string | null; identityData?: object; messageId: string; text: string; html?: string | null; attachments?: Attachment[]; subject?: string | null; thread?: string | null; conversationId?: string | null; replyTo?: string | null; at?: Date; automatic?: boolean; referral?: any; campaignId?: string | null; meta?: object; echo?: boolean };

export async function receive(tx: Tx, m: Incoming): Promise<{ conversationId: string; messageId: string; contactId: string } | null> {
  const n = m.name?.trim().split(/\s+/) ?? [], who = await upsertContact(tx, { first_name: n[0], last_name: n.slice(1).join(" ") || null, email: m.email, phone: m.phone, avatar_url: m.avatar, source: m.channel }, { actor: SYSTEM, mode: "fill", identity: { channel: m.channel, id: m.user, connectionId: m.connectionId, data: m.identityData } });
  await tx`select pg_advisory_xact_lock(hashtextextended(${m.connectionId + who.id}, 1))`;
  if ((await tx`select 1 from messages x join conversations c on c.id = x.conversation_id where x.external_id = ${m.messageId} and c.connection_id = ${m.connectionId}`).length) return null;
  let conv: any; if (m.conversationId) [conv] = await tx`select * from conversations where id = ${m.conversationId}`;
  if (!conv && m.channel !== "email") [conv] = await tx`select * from conversations where connection_id = ${m.connectionId} and contact_id = ${who.id} order by last_message_at desc limit 1`;
  const at = m.at ?? new Date(), preview = (m.text || (m.attachments?.length ? m.attachments[0].name : "")).replace(/\s+/g, " ").slice(0, 160);
  if (!conv) {
    conv = await newConversation(tx, { connectionId: m.connectionId, channel: m.channel, contactId: who.id, externalId: m.thread ?? m.user, subject: m.subject, campaignId: m.campaignId });
    await emit(tx, { type: "conversation.created", contactId: who.id, campaignId: m.campaignId, subject: { type: "conversation", id: conv.id }, data: { channel: m.channel } });
  }
  const [msg] = await tx`insert into messages (conversation_id, direction, body, html, attachments, author_type, author_id, external_id, in_reply_to, status, meta, created_at) values (${conv.id}, ${m.echo ? "out" : "in"}, ${m.text.slice(0, 150000)}, ${m.html ? safeHtml(m.html) : null}, ${tx.json((m.attachments ?? []).slice(0, 15) as any)}, ${m.echo ? "external" : "contact"}, ${who.id}, ${m.messageId}, ${m.replyTo ?? null}, ${m.echo ? "sent" : "received"}, ${tx.json({ ...m.meta, automatic: m.automatic || undefined } as any)}, ${at}) on conflict do nothing returning id`;
  if (!msg) return null;
  if (m.echo) { await tx`update conversations set last_message_at = ${at}, preview = ${preview}, waiting_since = null where id = ${conv.id}`; return { conversationId: conv.id, messageId: msg.id, contactId: who.id }; }
  const reopened = ["resolved", "snoozed"].includes(conv.status);
  await tx`update conversations set last_message_at = ${at}, last_inbound_at = greatest(last_inbound_at, ${at}), waiting_since = ${m.automatic ? tx`waiting_since` : tx`coalesce(waiting_since, ${at})`}, unread = unread + 1, preview = ${preview}, status = ${reopened ? "open" : conv.status}, snoozed_until = null where id = ${conv.id}`;
  await tx`update contacts set last_seen_at = greatest(last_seen_at, ${at}) where id = ${who.id}`;
  if (reopened) await event(tx, conv.id, "Reopened by a new message");
  if (["whatsapp", "webchat"].includes(m.channel) && /^\s*(stop|unsubscribe|opt ?out|إيقاف|الغاء الاشتراك)\s*[.!]?\s*$/i.test(m.text)) await setConsent(tx, who.id, "message", "unsubscribed", "message", m.text);
  if (m.referral) await tx`insert into touches (contact_id, channel, source, medium, content, landing, ref_type, ref_id) values (${who.id}, 'Paid social', 'meta', 'click_to_message', ${m.referral.headline ?? null}, ${m.referral.source_url ?? null}, 'ad', ${m.referral.source_id ?? null})`;
  await emit(tx, { type: "message.received", contactId: who.id, campaignId: m.campaignId, subject: { type: "conversation", id: conv.id }, data: { text: m.text.slice(0, 2000), channel: m.channel, message_id: msg.id, automatic: !!m.automatic } });
  if (conv.assignee_id) await notify(tx, [conv.assignee_id], { kind: "message", title: `New message from ${m.name || m.email || m.phone || "a visitor"}`, body: preview, link: `/inbox/${conv.id}` });
  if (!m.automatic) await autoReply(tx, conv, m.connectionId);
  return { conversationId: conv.id, messageId: msg.id, contactId: who.id };
}
export async function newConversation(tx: Tx, o: { connectionId: string; channel: string; contactId: string; externalId?: string | null; subject?: string | null; campaignId?: string | null }) {
  await tx`select pg_advisory_xact_lock(hashtextextended(current_setting('app.workspace_id'), 2))`;
  const [k] = await tx`select config from connections where id = ${o.connectionId}`; let assignee: string | null = null; const team = k?.config?.team_id;
  if (team && k.config.auto_assign) { const [a] = await tx`select u as id from teams t, unnest(t.member_ids) u where t.id = ${team} order by (select count(*) from conversations c where c.assignee_id = u and c.status in ('open','pending')), (select max(c.created_at) from conversations c where c.assignee_id = u) nulls first limit 1`; assignee = a?.id ?? null; }
  const [c] = await tx`insert into conversations (number, connection_id, channel, contact_id, external_id, subject, assignee_id, team_id, campaign_id) values ((select coalesce(max(number), 0) + 1 from conversations), ${o.connectionId}, ${o.channel}, ${o.contactId}, ${o.externalId ?? null}, ${o.subject ?? null}, ${assignee}, ${team ?? null}, ${o.campaignId ?? null}) returning *`; return c as any;
}
export const event = (tx: Tx, cid: string, text: string, by?: string | null) => tx`insert into messages (conversation_id, direction, body, author_type, author_id) values (${cid}, 'event', ${text}, 'system', ${by ?? null})`;
export const safeHtml = (h: string) => sanitize(h, { allowedTags: sanitize.defaults.allowedTags.concat(["img", "h1", "h2", "center", "font"]), allowedAttributes: { a: ["href"], img: ["alt", "width", "height"], "*": ["align", "dir"] }, allowedSchemes: ["http", "https", "mailto", "tel"], transformTags: { a: sanitize.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }) } }).slice(0, 400_000);
/** Is it now inside the opening hours? Hours look like {"1": ["09:00","18:00"]} with 1 for Monday. */
export function isOpen(hours: any, tz: string, now = new Date()) { if (!hours || !Object.keys(hours).length) return true; const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now).map((x) => [x.type, x.value])), d = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1, h = hours[d], t = `${p.hour}:${p.minute}`; return !!h && t >= h[0] && t < h[1]; }
async function autoReply(tx: Tx, conv: any, connectionId: string) {
  const [k] = await tx`select config from connections where id = ${connectionId}`, a = k?.config?.auto_reply; if (!a?.enabled || !a.text) return; const [{ id: ws }] = await tx`select current_setting('app.workspace_id') as id`, [w] = await owner`select timezone from workspaces where id = ${ws}`;
  if (a.when === "closed" && isOpen(k.config.hours, w.timezone)) return;
  const [r] = await tx`select 1 from messages where conversation_id = ${conv.id} and author_type = 'auto' and created_at > now() - interval '12 hours'`; if (!r) await queueMessage(tx, { conversationId: conv.id, text: a.text, authorType: "auto" });
}

/** Puts a reply in line to be sent. Checks the messaging window and stops runaway automatic replies. */
export async function queueMessage(tx: Tx, o: { conversationId: string; text: string; attachments?: Attachment[]; authorType: "user" | "ai" | "automation" | "auto"; authorId?: string | null; template?: { name: string; language: string; params?: string[] } | null }) {
  const [c] = await tx`select c.*, x.message_consent from conversations c join contacts x on x.id = c.contact_id where c.id = ${o.conversationId} for update of c`; if (!c) throw new ApiError("Conversation not found", 404, false);
  if (!o.template && !windowOpen(c.channel, c.last_inbound_at)) throw new ApiError(c.channel === "whatsapp" ? "More than 24 hours have passed since their last message. WhatsApp only allows an approved template now." : "More than 24 hours have passed since their last message, so this channel is closed until they write again.", 422, false);
  if (o.authorType !== "user") { const [n] = await tx`select count(*) as n from messages where conversation_id = ${c.id} and direction = 'out' and author_type <> 'user' and created_at > now() - interval '1 minute'`; if (n.n >= 6) throw new ApiError("Too many automatic messages in one minute", 429, false); }
  if (o.template && c.message_consent === "unsubscribed") throw new ApiError("This person asked not to receive messages", 422, false);
  const [m] = await tx`insert into messages (conversation_id, direction, body, attachments, author_type, author_id, status, meta) values (${c.id}, 'out', ${o.text}, ${tx.json((o.attachments ?? []) as any)}, ${o.authorType}, ${o.authorId ?? null}, 'queued', ${tx.json(o.template ? { template: o.template } : {})}) returning id`;
  await tx`update conversations set last_message_at = now(), preview = ${o.text.replace(/\s+/g, " ").slice(0, 160)} ${o.authorType === "user" ? tx`, waiting_since = null, first_reply_at = coalesce(first_reply_at, now()), unread = 0, assignee_id = coalesce(assignee_id, ${o.authorId ?? null})` : o.authorType === "ai" ? tx`, waiting_since = null` : tx``} where id = ${c.id}`;
  await emit(tx, { type: "message.sent", contactId: c.contact_id, subject: { type: "conversation", id: c.id }, actor: o.authorId, data: { channel: c.channel, by: o.authorType, text: o.text.slice(0, 500) } }); return m.id as string;
}
const mac = (c: string, m: string) => hmacHex(env.AUTH_SECRET, `conv:${c}:${m}`).slice(0, 16);
/** Reads the conversation out of a Message-ID we signed. Anything else returns null. */
export const conversationFromId = (v: string) => { const m = v.match(/c\.([0-9a-f-]{36})\.([0-9a-f-]{36})\.([0-9a-f]{16})@/i); return m && safeEqual(mac(m[1], m[2]), m[3]) ? m[1] : null; };

async function send(ws: string, c: Conn, conv: any, m: any, to: string): Promise<string | null> {
  const files: { a: Attachment; media: Media }[] = []; for (const a of m.attachments) if (a.media_id) { const [x] = await inWorkspace(ws, (tx) => tx`select * from media where id = ${a.media_id}`); if (x) files.push({ a, media: x as any }); }
  if (c.provider === "webchat") return m.id;
  if (c.provider === "mailbox") {
    const refs = (await inWorkspace(ws, (tx) => tx`select external_id from messages where conversation_id = ${conv.id} and external_id is not null and direction in ('in','out') order by created_at desc limit 10`)).map((r) => r.external_id).reverse(), mid = `<c.${conv.id}.${m.id}.${mac(conv.id, m.id)}@${c.config.email.split("@")[1]}>`, subject = conv.subject ?? "Message";
    await checkMailHost(c.secret.host, Number(c.secret.port)); const t = smtpTransport(c.secret);
    try { await t.sendMail({ from: { name: m.author_name ?? c.config.from_name ?? "", address: c.config.email }, to, subject: refs.length && !/^re:/i.test(subject) ? `Re: ${subject}` : subject, text: m.body, messageId: mid, inReplyTo: refs.at(-1), references: refs, headers: m.author_type === "auto" ? { "Auto-Submitted": "auto-replied", "X-Auto-Response-Suppress": "All" } : {}, attachments: await Promise.all(files.map(async (f) => ({ filename: f.media.name, content: await mediaBytes(f.media), contentType: f.media.mime }))) }); } finally { t.close(); }
    return mid;
  }
  const h = bearer(c.secret.access_token);
  if (c.provider === "whatsapp") {
    const url = `${FB}/${c.external_id}/messages`, dest = /^[A-Z]{2}\./.test(to) ? { recipient_type: "individual", recipient: to } : { recipient_type: "individual", to }, base = { messaging_product: "whatsapp", ...dest }, out: string[] = [], tpl = m.meta.template;
    if (tpl) out.push((await api(url, { headers: h, json: { ...base, type: "template", template: { name: tpl.name, language: { code: tpl.language }, components: tpl.params?.length ? [{ type: "body", parameters: tpl.params.map((text: string) => ({ type: "text", text })) }] : undefined } } })).messages[0].id);
    else {
      for (const [i, f] of files.entries()) { const fd = new FormData(); fd.append("messaging_product", "whatsapp"); fd.append("file", new Blob([new Uint8Array(await mediaBytes(f.media))], { type: f.media.mime }), f.media.name); const id = (await api(`${FB}/${c.external_id}/media`, { method: "POST", headers: h, body: fd })).id, k = f.media.mime === "image/webp" ? "sticker" : ["image", "video", "audio"].find((x) => f.media.mime.startsWith(x)) ?? "document"; out.push((await api(url, { headers: h, json: { ...base, type: k, [k]: { id, caption: i === 0 && m.body && ["image", "video", "document"].includes(k) ? m.body : undefined, filename: k === "document" ? f.media.name : undefined } } })).messages[0].id); }
      if (m.body && !(files.length && /^(image\/(?!webp)|video|application)/.test(files[0].media.mime))) out.push((await api(url, { headers: h, json: { ...base, type: "text", text: { body: m.body, preview_url: true } } })).messages[0].id);
    }
    return out.at(-1) ?? null;
  }
  const G = c.provider === "messenger" ? FB : IG, url = `${G}/${c.external_id}/messages`, base = c.provider === "messenger" ? { messaging_type: "RESPONSE" } : {}; let id: string | null = null;
  for (const f of files) id = (await api(url, { headers: h, json: { ...base, recipient: { id: to }, message: { attachment: { type: ["image", "video", "audio"].find((x) => f.media.mime.startsWith(x)) ?? "file", payload: { url: mediaUrl(f.media) } } } } })).message_id;
  if (m.body) id = (await api(url, { headers: h, json: { ...base, recipient: { id: to }, message: { text: m.body } } })).message_id; return id;
}
export async function deliver() {
  for (const m of await owner`update messages set status = 'failed', error = 'Interrupted while sending. It may have arrived, so it was not sent again.' where status = 'sending' and (meta->>'claimed')::timestamptz < now() - interval '10 minutes' returning id`) console.warn("[inbox] unknown outcome", m.id);
  const due = await owner`select m.id, m.workspace_id from messages m where m.status = 'queued' and coalesce((m.meta->>'after')::timestamptz, 'epoch') <= now() order by m.created_at limit 20`;
  await Promise.all(due.map(async (d) => {
    const row = await inWorkspace(d.workspace_id, async (tx) => { const [m] = await tx`update messages set status = 'sending', meta = meta || jsonb_build_object('claimed', now(), 'tries', coalesce((meta->>'tries')::int, 0) + 1) where id = ${d.id} and status = 'queued' returning *`; if (!m) return null; const [c] = await tx`select c.*, x.email, (select external_id from contact_identities i where i.contact_id = c.contact_id and i.channel = c.channel order by (i.connection_id = c.connection_id) desc limit 1) as address from conversations c join contacts x on x.id = c.contact_id where c.id = ${m.conversation_id}`; return { m, c }; }); if (!row) return;
    const { m, c } = row; if (m.author_type === "user" && m.author_id) { const [u] = await owner`select name from auth."user" where id = ${m.author_id}`; m.author_name = u?.name; }
    try { if (!m.meta.template && !windowOpen(c.channel, c.last_inbound_at)) throw new ApiError("The 24 hour window closed before this was sent", 422, false); const ext = await withConnection(d.workspace_id, c.connection_id, (k) => send(d.workspace_id, k, c, m, c.channel === "email" ? c.email ?? c.address : c.address)); await inWorkspace(d.workspace_id, (tx) => tx`update messages set status = 'sent', external_id = ${ext} where id = ${m.id} and status = 'sending'`); }
    catch (e: any) { const never = (e instanceof ApiError && (e.status === 429 || (e.status === 0 && /ECONNREFUSED|ENOTFOUND/.test(e.message)))) || ["ECONNECTION", "EDNS"].includes(e.code), again = never && m.meta.tries < 5; await inWorkspace(d.workspace_id, (tx) => tx`update messages set status = ${again ? "queued" : "failed"}, error = ${said(e, 400)}, meta = meta || ${tx.json(again ? { after: new Date(Date.now() + 30_000 * m.meta.tries).toISOString() } : {})} where id = ${m.id}`); }
  }));
}
const ORDER = ["queued", "sending", "sent", "delivered", "read"];
export async function messageStatus(tx: Tx, connectionId: string, externalId: string, status: string, error?: string) {
  const [m] = await tx`select m.id, m.status from messages m join conversations c on c.id = m.conversation_id where m.external_id = ${externalId} and c.connection_id = ${connectionId} and m.direction = 'out' for update of m`; if (!m) return;
  if (status === "failed" || ORDER.indexOf(status) > ORDER.indexOf(m.status)) await tx`update messages set status = ${status}, error = ${status === "failed" ? error ?? "Not delivered" : null} where id = ${m.id}`;
}
/** Cuts the earlier mail out of a reply. Keeps the whole text if cutting would leave nothing. */
export function cutQuote(text: string) {
  const marks = [/^\s*On .{5,200} wrote:\s*$/m, /^\s*(Le|El|Am|Il|Op) .{5,200}(écrit|escribió|schrieb|ha scritto|schreef)\s*.{0,60}:\s*$/m, /^\s*في .{5,200}كتب.{0,80}:\s*$/m, /^-{2,}\s*(Original Message|Ursprüngliche Nachricht|Mensaje original|Message d'origine)\s*-{2,}/im, /^_{10,}\s*$/m, /^\s*From:\s.+\n\s*(Sent|Date|To):\s/m, /(^>.*\n?){2,}\s*$/m]; let best = text;
  for (const r of marks) { const i = text.search(r); if (i > 0) { const cut = text.slice(0, i).trim(); if (cut && cut.length < best.length) best = cut; } } return best.trim();
}
export { contactName, htmlToText };
