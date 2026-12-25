// The only place contacts are found, created or merged. Forms, inbox, bookings, imports, shops and AI all come through here.
import type { Tx } from "../db/client.ts";
import { type Actor, emit } from "./http.ts";

export type ContactInput = { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; job_title?: string | null; city?: string | null; country?: string | null; language?: string | null; avatar_url?: string | null; stage?: string; source?: string | null; owner_id?: string | null; tags?: string[]; custom?: Record<string, any>; company?: string | null; company_id?: string | null };
const COLS = ["first_name", "last_name", "email", "phone", "job_title", "city", "country", "language", "avatar_url", "stage", "source", "owner_id", "company_id"] as const;
const FREE = new Set("gmail.com googlemail.com yahoo.com hotmail.com outlook.com live.com msn.com icloud.com me.com mac.com aol.com proton.me protonmail.com gmx.com gmx.de mail.com yandex.com zoho.com qq.com 163.com web.de rediffmail.com".split(" "));

export const normEmail = (e?: string | null) => { const v = e?.trim().toLowerCase(); return v && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(v) ? v : null; };
/** Keeps digits with a leading plus. A number without a country code is kept as typed digits, never guessed. */
export const normPhone = (p?: string | null) => { if (!p) return null; const d = p.replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/(?!^)\+/g, ""); return d.replace("+", "").length >= 6 ? d : null; };
/** WhatsApp and carriers disagree on these national formats, so a match tries both. */
export function phoneVariants(p: string) {
  const d = p.replace(/\D/g, ""), v = new Set([d]);
  let m; if ((m = d.match(/^55(\d{2})9(\d{8})$/))) v.add(`55${m[1]}${m[2]}`); if ((m = d.match(/^55(\d{2})(\d{8})$/))) v.add(`55${m[1]}9${m[2]}`);
  if (/^549/.test(d)) v.add("54" + d.slice(3)); else if (/^54/.test(d)) v.add("549" + d.slice(2));
  if (/^521\d{10}$/.test(d)) v.add("52" + d.slice(3)); else if (/^52\d{10}$/.test(d)) v.add("521" + d.slice(2));
  return [...v].flatMap((x) => [x, "+" + x]);
}
const splitName = (n?: string | null) => { const p = (n ?? "").trim().split(/\s+/); return { first_name: p[0] || null, last_name: p.slice(1).join(" ") || null }; };
export { splitName };

export async function companyFor(tx: Tx, o: { name?: string | null; email?: string | null }) {
  const domain = o.email?.split("@")[1]?.toLowerCase();
  if (domain && !FREE.has(domain)) {
    const [c] = await tx`select id from companies where lower(domain) = ${domain}`; if (c) return c.id as string;
    if (o.name) return (await tx`insert into companies (name, domain) values (${o.name}, ${domain}) returning id`)[0].id as string;
    return null;
  }
  if (!o.name) return null;
  const [c] = await tx`select id from companies where lower(name) = lower(${o.name}) limit 1`;
  return (c ?? (await tx`insert into companies (name) values (${o.name}) returning id`)[0]).id as string;
}

/**
 * Finds the contact by channel identity, email or phone, or creates it.
 * fill: keep existing values and only complete the empty ones (forms, inbox). overwrite: replace (imports, edits).
 */
export async function upsertContact(tx: Tx, input: ContactInput, o: { actor: Actor; mode?: "fill" | "overwrite"; identity?: { channel: string; id: string; connectionId?: string; data?: object }; depth?: number; quiet?: boolean }): Promise<{ id: string; created: boolean }> {
  const v: any = { ...input, email: normEmail(input.email), phone: normPhone(input.phone) }, id = o.identity;
  const lock = id ? `${id.channel}:${id.id}` : v.email ?? v.phone;
  if (lock) await tx`select pg_advisory_xact_lock(hashtextextended(current_setting('app.workspace_id') || ${lock}, 0))`;
  let row: any;
  if (id) [row] = await tx`select c.* from contact_identities i join contacts c on c.id = i.contact_id where i.channel = ${id.channel} and i.external_id = ${id.id}`;
  if (!row && v.email) [row] = await tx`select * from contacts where lower(email) = ${v.email}`;
  if (!row && v.phone) {
    [row] = await tx`select * from contacts where phone = any(${phoneVariants(v.phone)}) order by created_at limit 1`;
    if (row?.email && v.email && row.email.toLowerCase() !== v.email) row = undefined; // same phone, different address: not proven to be one person
  }
  if (input.company && !v.company_id) v.company_id = await companyFor(tx, { name: input.company, email: v.email });
  else if (!row && !v.company_id && v.email) v.company_id = await companyFor(tx, { email: v.email });
  let created = false;
  if (!row) {
    const cols = Object.fromEntries(COLS.filter((k) => v[k] !== undefined && v[k] !== null && v[k] !== "").map((k) => [k, v[k]]));
    [row] = await tx`insert into contacts ${tx({ ...cols, tags: input.tags ?? [], custom: tx.json(input.custom ?? {}) } as any)} returning *`;
    created = true;
    if (!o.quiet) await emit(tx, { type: "contact.created", contactId: row.id, actor: o.actor.id, subject: { type: "contact", id: row.id }, data: { source: v.source ?? null }, depth: o.depth });
  } else {
    const set: any = {}, before: any = {};
    for (const k of COLS) { const nv = v[k]; if (nv === undefined || nv === null || nv === "") continue; if (o.mode === "overwrite" ? row[k] !== nv : !row[k]) { if (k === "source" && row.source) continue; set[k] = nv; before[k] = row[k]; } }
    if (set.email && (await tx`select 1 from contacts where lower(email) = ${set.email} and id <> ${row.id}`).length) delete set.email;
    const tags = (input.tags ?? []).filter((t) => !row.tags.includes(t)); if (tags.length) set.tags = [...row.tags, ...tags];
    const custom = Object.fromEntries(Object.entries(input.custom ?? {}).filter(([k, x]) => x !== undefined && x !== "" && (o.mode === "overwrite" || row.custom[k] === undefined)));
    if (Object.keys(custom).length) set.custom = tx.json({ ...row.custom, ...custom });
    if (Object.keys(set).length) {
      await tx`update contacts set ${tx(set)}, updated_at = now() where id = ${row.id}`;
      if (!o.quiet) { await emit(tx, { type: "contact.updated", contactId: row.id, actor: o.actor.id, subject: { type: "contact", id: row.id }, data: { fields: Object.keys(set), before }, depth: o.depth }); for (const t of tags) await emit(tx, { type: "contact.tagged", contactId: row.id, actor: o.actor.id, data: { tag: t }, depth: o.depth }); }
    }
  }
  if (id) await tx`insert into contact_identities (channel, external_id, contact_id, connection_id, data) values (${id.channel}, ${id.id}, ${row.id}, ${id.connectionId ?? null}, ${tx.json((id.data ?? {}) as any)}) on conflict (workspace_id, channel, external_id) do update set data = contact_identities.data || excluded.data`;
  return { id: row.id, created };
}

/** Records a consent change with its proof. Opting out always works; opting back in needs an explicit source. */
export async function setConsent(tx: Tx, contactId: string, channel: "email" | "message", status: "subscribed" | "unsubscribed", source: string, proof?: string, depth = 0) {
  const col = channel === "email" ? "email_consent" : "message_consent";
  const [c] = await tx`select ${tx(col)} as cur, email, phone from contacts where id = ${contactId} for update`;
  if (!c) return false;
  const address = channel === "email" ? c.email?.toLowerCase() : c.phone;
  if (address) { if (status === "unsubscribed") await tx`insert into suppressions (address, channel, reason) values (${address}, ${channel}, 'unsubscribed') on conflict do nothing`; else await tx`delete from suppressions where address = ${address} and channel = ${channel} and reason = 'unsubscribed'`; }
  if (c.cur === status) return false;
  await tx`update contacts set ${tx(col)} = ${status}, updated_at = now() where id = ${contactId}`;
  await tx`insert into consent_log (contact_id, channel, status, source, proof) values (${contactId}, ${channel}, ${status}, ${source}, ${proof ?? null})`;
  await emit(tx, { type: status === "subscribed" ? `${channel}.subscribed` : `${channel}.unsubscribed`, contactId, data: { source }, depth });
  return true;
}

export const contactName = (c: any) => [c?.first_name, c?.last_name].filter(Boolean).join(" ") || c?.email || c?.phone || "Unknown visitor";

export const MERGE_FIELDS = ["first_name", "last_name", "name", "email", "phone", "job_title", "city", "country", "company", "language"];
/** Replaces {{first_name|there}} style fields. Unknown fields become their fallback or nothing. */
export const personalise = (text: string, c: any, extra: Record<string, any> = {}, escape: (s: string) => string = (s) => s) =>
  text.replace(/\{\{\s*([\w.]+)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_, k: string, fb = "") => {
    const v = k.startsWith("custom.") ? c?.custom?.[k.slice(7)] : k === "name" ? (c ? contactName(c) : "") : extra[k] ?? (MERGE_FIELDS.includes(k) ? c?.[k] : undefined);
    return escape(v === undefined || v === null || v === "" ? fb : String(v));
  });

/** Folds one contact into another in a single transaction and keeps a copy of what was removed. */
export async function mergeContacts(tx: Tx, winnerId: string, loserId: string, actor: Actor) {
  const rows = await tx`select * from contacts where id in (${winnerId}, ${loserId}) order by id for update`, w = rows.find((r) => r.id === winnerId), l = rows.find((r) => r.id === loserId);
  if (!w || !l || winnerId === loserId) throw new Error("Choose two different contacts");
  await tx`insert into merges (winner_id, loser, actor) values (${winnerId}, ${tx.json(l as any)}, ${actor.id})`;
  await tx`insert into list_members (list_id, contact_id) select list_id, ${winnerId} from list_members where contact_id = ${loserId} on conflict do nothing`;
  await tx`delete from email_messages m using email_messages k where m.contact_id = ${loserId} and k.contact_id = ${winnerId} and k.email_campaign_id = m.email_campaign_id and m.status in ('queued','skipped')`;
  await tx`update email_messages m set contact_id = null where m.contact_id = ${loserId} and exists (select 1 from email_messages k where k.contact_id = ${winnerId} and k.email_campaign_id = m.email_campaign_id)`;
  for (const t of ["contact_identities", "consent_log", "notes", "deals", "tasks", "conversations", "email_messages", "form_submissions", "bookings", "events", "touches", "score_log", "visits", "link_clicks", "runs"]) await tx`update ${tx(t)} set contact_id = ${winnerId} where contact_id = ${loserId}`;
  await tx`delete from contacts where id = ${loserId}`;
  const set: any = { tags: [...new Set([...w.tags, ...l.tags])], custom: tx.json({ ...l.custom, ...w.custom }), score: Math.max(w.score, l.score) };
  for (const k of COLS) if (!w[k] && l[k]) set[k] = l[k];
  for (const k of ["email_consent", "message_consent"]) if (w[k] === "unsubscribed" || l[k] === "unsubscribed") set[k] = "unsubscribed"; else if (w[k] === "unknown") set[k] = l[k];
  await tx`update contacts set ${tx(set)}, updated_at = now() where id = ${winnerId}`;
  await emit(tx, { type: "contact.merged", contactId: winnerId, actor: actor.id, data: { removed: contactName(l) } });
}
