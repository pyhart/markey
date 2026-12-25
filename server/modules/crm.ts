import { Hono } from "hono";
import Papa from "papaparse";
import { z } from "zod";
import { CONTACT_FIELDS, STAGES } from "../../shared/filters.ts";
import type { Tx } from "../db/client.ts";
import { contactFilter } from "../lib/filter-sql.ts";
import { type Env, audit, body, can, db, emit, fail, found, id, ip, pick, requireWorkspace, uuid } from "../lib/http.ts";
import { contactName, mergeContacts, normEmail, normPhone, setConsent, upsertContact } from "../lib/people.ts";

const str = z.string().trim().max(500).nullish(), filter: z.ZodType<any> = z.any();
const contactBody = z.object({ first_name: str, last_name: str, email: str, phone: str, job_title: str, city: str, country: str, language: str, source: str, owner_id: str, company: str, company_id: uuid.nullish(), stage: z.enum(STAGES as any).optional(), tags: z.array(z.string().trim().min(1).max(60)).optional(), custom: z.record(z.string(), z.any()).optional() });
const parse = (s?: string) => { try { return s ? JSON.parse(s) : null; } catch { return fail(422, "The filter is not valid"); } };
const search = (tx: Tx, q?: string) => (q ? tx`and (coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')||' '||coalesce(c.email,'')||' '||coalesce(c.phone,'')) ilike ${"%" + q.replace(/[\\%_]/g, "\\$&") + "%"}` : tx``);
const SORT: Record<string, string> = { newest: "created_at desc", oldest: "created_at asc", name: "first_name asc nulls last", score: "score desc", seen: "last_seen_at desc nulls last" };

export const contacts = new Hono<Env>().use(requireWorkspace)
  .get("/", can("contacts.view"), async (c) => {
    const q = c.req.query(), limit = Math.min(200, Number(q.limit) || 50), offset = Number(q.offset) || 0;
    return c.json(await db(c, async (tx) => {
      const where = tx`where ${contactFilter(tx, parse(q.filter))} ${search(tx, q.q)}`;
      const rows = await tx`select c.*, co.name as company from contacts c left join companies co on co.id = c.company_id ${where} order by c.${tx.unsafe(SORT[q.sort ?? "newest"] ?? SORT.newest!)}, c.id limit ${limit} offset ${offset}`;
      const [n] = await tx`select count(*) as total from contacts c ${where}`; return { rows, total: n.total };
    }));
  })
  .get("/fields", can("contacts.view"), async (c) => c.json(await db(c, async (tx) => {
    const custom = await tx`select * from custom_fields where entity = 'contact' order by position, label`, lists = await tx`select id, name from lists order by name`, tags = await tx`select distinct unnest(tags) as t from contacts order by 1 limit 500`;
    return { fields: [...CONTACT_FIELDS.map((f) => (f.key === "tags" ? { ...f, options: tags.map((t) => t.t) } : f.key === "list" ? { ...f, choices: lists.map((l) => ({ value: l.id, label: l.name })) } : f)), ...custom.map((f) => ({ key: `custom.${f.key}`, label: f.label, type: f.type, options: f.options }))], custom };
  })))
  .post("/", can("contacts.create"), async (c) => {
    const b = await body(c, contactBody.extend({ consent: z.boolean().optional() })), email = normEmail(b.email), phone = normPhone(b.phone);
    if (b.email && !email) fail(422, "That email address is not valid");
    if (!b.first_name && !b.last_name && !email && !phone) fail(422, "Enter a name, an email or a phone number");
    return c.json(await db(c, async (tx) => {
      if (email) { const [d] = await tx`select id from contacts where lower(email) = ${email}`; if (d) fail(409, "A contact with this email already exists"); }
      const r = await upsertContact(tx, b as any, { actor: c.get("actor") });
      if (b.consent) await setConsent(tx, r.id, "email", "subscribed", "added by hand", `Recorded by ${c.get("user").name}`);
      await audit(tx, c.get("actor"), "contact.created", { type: "contact", id: r.id }); return r;
    }));
  })
  .get("/duplicates", can("contacts.view"), async (c) => c.json(await db(c, (tx) => tx`
    select a.id as a_id, b.id as b_id, to_jsonb(a) as a, to_jsonb(b) as b, case when a.phone = b.phone then 'Same phone' else 'Similar name, same company' end as reason from contacts a join contacts b on a.id < b.id and b.workspace_id = a.workspace_id and
    ((a.phone is not null and a.phone = b.phone) or (a.company_id is not null and a.company_id = b.company_id and similarity(coalesce(a.first_name,'')||' '||coalesce(a.last_name,''), coalesce(b.first_name,'')||' '||coalesce(b.last_name,'')) > 0.6)) limit 50`)))
  .post("/merge", can("contacts.delete"), async (c) => { const b = await body(c, z.object({ keep: uuid, remove: uuid })); await db(c, async (tx) => { await mergeContacts(tx, b.keep, b.remove, c.get("actor")); await audit(tx, c.get("actor"), "contact.merged", { type: "contact", id: b.keep }, { removed: b.remove }, ip(c)); }); return c.json({ ok: true }); })
  .post("/import", can("contacts.create"), async (c) => {
    const b = await body(c, z.object({ csv: z.string().max(40_000_000), mapping: z.record(z.string(), z.string()), listId: uuid.nullish(), tags: z.array(z.string()).default([]), consent: z.object({ source: z.string().trim().min(3), proof: z.string().trim().min(3) }).nullish(), dryRun: z.boolean().default(false) }));
    const p = Papa.parse<Record<string, string>>(b.csv.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: "greedy" });
    if (!p.data.length) fail(422, "The file has no rows");
    if (b.dryRun) return c.json({ columns: p.meta.fields, sample: p.data.slice(0, 5), rows: p.data.length });
    if (p.data.length > 100_000) fail(422, "Import at most 100,000 rows at a time");
    const out = { created: 0, updated: 0, skipped: [] as { row: number; reason: string }[] };
    for (let i = 0; i < p.data.length; i += 500) await db(c, async (tx) => {
      for (const [k, row] of p.data.slice(i, i + 500).entries()) {
        const v: any = { custom: {}, tags: [...b.tags] };
        for (const [col, f] of Object.entries(b.mapping)) { const x = row[col]?.trim(); if (!x || !f) continue; if (f === "name") Object.assign(v, { first_name: x.split(/\s+/)[0], last_name: x.split(/\s+/).slice(1).join(" ") }); else if (f === "tags") v.tags.push(...x.split(/[;,]/).map((t: string) => t.trim()).filter(Boolean)); else if (f.startsWith("custom.")) v.custom[f.slice(7)] = x; else if (f in contactBody.shape) v[f] = x; }
        if (v.stage && !STAGES.includes(v.stage)) delete v.stage;
        if (!normEmail(v.email) && !normPhone(v.phone)) { if (out.skipped.length < 1000) out.skipped.push({ row: i + k + 2, reason: v.email ? "Email address is not valid" : "No email or phone" }); continue; }
        const r = await upsertContact(tx, { source: "import", ...v }, { actor: c.get("actor"), mode: "overwrite", quiet: true });
        r.created ? out.created++ : out.updated++;
        if (b.listId) await tx`insert into list_members (list_id, contact_id) values (${b.listId}, ${r.id}) on conflict do nothing`;
        // An import can record consent for new people. It can never undo an opt-out.
        if (b.consent) { const [cur] = await tx`select email_consent from contacts where id = ${r.id}`; if (cur.email_consent === "unknown") await setConsent(tx, r.id, "email", "subscribed", `import: ${b.consent.source}`, b.consent.proof); }
      }
    });
    await db(c, (tx) => audit(tx, c.get("actor"), "contacts.imported", undefined, { created: out.created, updated: out.updated, skipped: out.skipped.length }, ip(c)));
    return c.json(out);
  })
  .get("/export", can("contacts.export"), async (c) => {
    const rows = await db(c, async (tx) => { const r = await tx`select c.first_name, c.last_name, c.email, c.phone, c.job_title, co.name as company, c.stage, c.source, c.score, array_to_string(c.tags, ';') as tags, c.email_consent, c.message_consent, c.city, c.country, c.created_at, c.custom from contacts c left join companies co on co.id = c.company_id where ${contactFilter(tx, parse(c.req.query("filter")))} ${search(tx, c.req.query("q"))} order by c.created_at limit 200000`; await audit(tx, c.get("actor"), "contacts.exported", undefined, { count: r.length }, ip(c)); return r; });
    const flat = rows.map(({ custom, created_at, ...r }: any) => ({ ...r, created_at: created_at.toISOString(), ...Object.fromEntries(Object.entries(custom).map(([k, v]) => [`custom.${k}`, v])) }));
    // Cells starting with these characters would run as formulas in a spreadsheet.
    const safe = flat.map((r: any) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !/^\+\d+$/.test(v) ? `'${v}` : v])));
    return c.body(Papa.unparse(safe), 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="contacts.csv"' });
  })
  .post("/bulk", can("contacts.edit"), async (c) => {
    const b = await body(c, z.object({ ids: z.array(uuid).min(1).max(5000), action: z.enum(["tag", "untag", "add_to_list", "remove_from_list", "stage", "owner", "delete"]), value: z.string().default("") }));
    if (b.action === "delete" && !c.get("perms").has("contacts.delete")) fail(403, "Your role cannot delete contacts");
    await db(c, async (tx) => {
      const ids = b.ids;
      if (b.action === "tag") { const r = await tx`update contacts set tags = array_append(tags, ${b.value}) where id = any(${ids}::uuid[]) and not ${b.value} = any(tags) returning id`; for (const x of r) await emit(tx, { type: "contact.tagged", contactId: x.id, actor: c.get("actor").id, data: { tag: b.value } }); }
      if (b.action === "untag") await tx`update contacts set tags = array_remove(tags, ${b.value}) where id = any(${ids}::uuid[])`;
      if (b.action === "add_to_list") { const r = await tx`insert into list_members (list_id, contact_id) select ${b.value}, id from contacts where id = any(${ids}::uuid[]) on conflict do nothing returning contact_id`; for (const x of r) await emit(tx, { type: "contact.listed", contactId: x.contact_id, actor: c.get("actor").id, data: { list_id: b.value } }); }
      if (b.action === "remove_from_list") await tx`delete from list_members where list_id = ${b.value} and contact_id = any(${ids}::uuid[])`;
      if (b.action === "stage") await tx`update contacts set stage = ${b.value}, updated_at = now() where id = any(${ids}::uuid[])`;
      if (b.action === "owner") await tx`update contacts set owner_id = ${b.value || null} where id = any(${ids}::uuid[])`;
      if (b.action === "delete") await tx`delete from contacts where id = any(${ids}::uuid[])`;
      await audit(tx, c.get("actor"), `contacts.bulk_${b.action}`, undefined, { count: ids.length, value: b.value }, ip(c));
    });
    return c.json({ ok: true });
  })
  .get("/:id", can("contacts.view"), async (c) => c.json(await db(c, async (tx) => {
    const k = id(c), row = found((await tx`select c.*, co.name as company from contacts c left join companies co on co.id = c.company_id where c.id = ${k}`)[0], "Contact");
    const [lists, deals, conversations, tasks, consent, touches, identities] = await Promise.all([tx`select l.id, l.name from lists l join list_members m on m.list_id = l.id where m.contact_id = ${k}`, tx`select d.*, s.name as stage, s.kind from deals d join stages s on s.id = d.stage_id where d.contact_id = ${k} order by d.created_at desc`, tx`select id, number, channel, status, subject, preview, last_message_at from conversations where contact_id = ${k} order by last_message_at desc limit 20`, tx`select * from tasks where contact_id = ${k} order by done_at nulls first, due_at`, tx`select * from consent_log where contact_id = ${k} order by id desc limit 20`, tx`select * from touches where contact_id = ${k} order by id limit 50`, tx`select channel, external_id from contact_identities where contact_id = ${k}`]);
    return { ...row, lists, deals, conversations, tasks, consent, touches, identities };
  })))
  .get("/:id/timeline", can("contacts.view"), async (c) => c.json(await db(c, async (tx) => {
    const k = id(c);
    return tx`select * from (select 'event' as kind, id::text, type, data, actor, created_at from events where contact_id = ${k} union all select 'note', id::text, kind, jsonb_build_object('body', body), author_id, created_at from notes where contact_id = ${k}) x order by created_at desc limit 200`;
  })))
  .patch("/:id", can("contacts.edit"), async (c) => {
    const b = await body(c, contactBody), k = id(c), set: any = pick(b, ["first_name", "last_name", "job_title", "city", "country", "language", "stage", "owner_id", "company_id", "tags"]);
    if (b.email !== undefined) { set.email = normEmail(b.email); if (b.email && !set.email) fail(422, "That email address is not valid"); }
    if (b.phone !== undefined) { set.phone = normPhone(b.phone); if (b.phone && !set.phone) fail(422, "That phone number is not valid"); }
    await db(c, async (tx) => {
      const row = found((await tx`select * from contacts where id = ${k} for update`)[0], "Contact"), changed = Object.keys(set).filter((f) => JSON.stringify(set[f]) !== JSON.stringify(row[f]));
      if (b.custom) { set.custom = tx.json({ ...row.custom, ...b.custom }); changed.push("custom"); }
      if (!changed.length) return;
      await tx`update contacts set ${tx(set)}, updated_at = now() where id = ${k}`;
      await emit(tx, { type: "contact.updated", contactId: k, actor: c.get("actor").id, subject: { type: "contact", id: k }, data: { fields: changed, before: pick(row, changed), after: pick(b, changed) } });
      for (const t of (b.tags ?? []).filter((t) => !row.tags.includes(t))) await emit(tx, { type: "contact.tagged", contactId: k, actor: c.get("actor").id, data: { tag: t } });
    });
    return c.json({ ok: true });
  })
  .post("/:id/consent", can("contacts.edit"), async (c) => { const b = await body(c, z.object({ channel: z.enum(["email", "message"]), status: z.enum(["subscribed", "unsubscribed"]), proof: z.string().trim().min(3, "say how this was agreed") })); await db(c, (tx) => setConsent(tx, id(c), b.channel, b.status, `recorded by ${c.get("user").name}`, b.proof)); return c.json({ ok: true }); })
  .post("/:id/notes", can("contacts.edit"), async (c) => { const b = await body(c, z.object({ body: z.string().trim().min(1).max(20000), kind: z.enum(["note", "call", "meeting"]).default("note") })); await db(c, (tx) => tx`insert into notes (contact_id, body, kind, author_id) values (${id(c)}, ${b.body}, ${b.kind}, ${c.get("user").id})`); return c.json({ ok: true }); })
  .get("/:id/data", can("contacts.export"), async (c) => c.json(await db(c, async (tx) => { const k = id(c), row = found((await tx`select * from contacts where id = ${k}`)[0], "Contact"), t: any = { contact: row }; for (const n of ["events", "notes", "consent_log", "touches", "form_submissions", "email_messages", "bookings", "deals"]) t[n] = await tx`select * from ${tx(n)} where contact_id = ${k}`; t.messages = await tx`select m.* from messages m join conversations v on v.id = m.conversation_id where v.contact_id = ${k}`; await audit(tx, c.get("actor"), "contact.data_exported", { type: "contact", id: k }, {}, ip(c)); return t; })))
  .delete("/:id", can("contacts.delete"), async (c) => {
    const k = id(c);
    await db(c, async (tx) => {
      const row = found((await tx`select * from contacts where id = ${k}`)[0], "Contact");
      // Erase the person, but keep an opt-out so they are never mailed again if re-imported.
      if (row.email && row.email_consent === "unsubscribed") await tx`insert into suppressions (address, channel, reason) values (${row.email.toLowerCase()}, 'email', 'unsubscribed') on conflict do nothing`;
      await tx`update email_messages set to_email = 'erased' where contact_id = ${k}`; await tx`delete from events where contact_id = ${k}`; await tx`delete from form_submissions where contact_id = ${k}`; await tx`update visits set contact_id = null where contact_id = ${k}`;
      await tx`delete from contacts where id = ${k}`; await audit(tx, c.get("actor"), "contact.deleted", { type: "contact", id: k }, {}, ip(c));
    });
    return c.json({ ok: true });
  });

export const audiences = new Hono<Env>().use(requireWorkspace)
  .get("/lists", can("contacts.view"), async (c) => c.json(await db(c, (tx) => tx`select l.*, (select count(*) from list_members m where m.list_id = l.id) as members from lists l order by name`)))
  .post("/lists", can("contacts.edit"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1).max(80) })); return c.json((await db(c, (tx) => tx`insert into lists (name) values (${b.name}) returning *`))[0]); })
  .delete("/lists/:id", can("contacts.delete"), async (c) => { await db(c, (tx) => tx`delete from lists where id = ${id(c)}`); return c.json({ ok: true }); })
  .get("/segments", can("contacts.view"), async (c) => c.json(await db(c, async (tx) => { const s = await tx`select * from segments order by name`; for (const x of s) x.members = (await tx`select count(*) as n from contacts c where ${contactFilter(tx, x.rules)}`)[0].n; return s; })))
  .post("/segments", can("contacts.edit"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), rules: filter })); return c.json(await db(c, async (tx) => { await tx`select 1 from contacts c where ${contactFilter(tx, b.rules)} limit 1`; return (await tx`insert into segments (name, rules) values (${b.name}, ${tx.json(b.rules)}) returning *`)[0]; })); })
  .put("/segments/:id", can("contacts.edit"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), rules: filter })); return c.json(await db(c, async (tx) => { await tx`select 1 from contacts c where ${contactFilter(tx, b.rules)} limit 1`; return found((await tx`update segments set name = ${b.name}, rules = ${tx.json(b.rules)} where id = ${id(c)} returning *`)[0], "Segment"); })); })
  .delete("/segments/:id", can("contacts.delete"), async (c) => { await db(c, (tx) => tx`delete from segments where id = ${id(c)}`); return c.json({ ok: true }); })
  .post("/count", can("contacts.view"), async (c) => { const b = await body(c, z.object({ rules: filter })); return c.json(await db(c, async (tx) => (await tx`select count(*) as total, count(*) filter (where email_consent = 'subscribed') as mailable from contacts c where ${contactFilter(tx, b.rules)}`)[0])); })
  .get("/views", async (c) => c.json(await db(c, (tx) => tx`select * from saved_views where shared or owner_id = ${c.get("user").id} order by name`)))
  .post("/views", can("contacts.view"), async (c) => { const b = await body(c, z.object({ entity: z.enum(["contact", "deal"]), name: z.string().trim().min(1), filter, sort: z.string().optional(), shared: z.boolean().default(true) })); return c.json((await db(c, (tx) => tx`insert into saved_views (entity, name, filter, sort, shared, owner_id) values (${b.entity}, ${b.name}, ${tx.json(b.filter ?? {})}, ${b.sort ?? null}, ${b.shared}, ${c.get("user").id}) returning *`))[0]); })
  .delete("/views/:id", can("contacts.view"), async (c) => { await db(c, (tx) => tx`delete from saved_views where id = ${id(c)} and owner_id = ${c.get("user").id}`); return c.json({ ok: true }); })
  .get("/fields", async (c) => { const e = c.req.query("entity") ?? "contact"; return c.json(await db(c, (tx) => tx`select * from custom_fields where entity = ${e} order by position, label`)); })
  .post("/fields", can("workspace.settings"), async (c) => { const b = await body(c, z.object({ entity: z.enum(["contact", "company", "deal"]), label: z.string().trim().min(1).max(60), type: z.enum(["text", "number", "date", "boolean", "select"]), options: z.array(z.string()).default([]) })), key = b.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || `field_${Date.now()}`; return c.json((await db(c, (tx) => tx`insert into custom_fields (entity, key, label, type, options) values (${b.entity}, ${key}, ${b.label}, ${b.type}, ${b.options}) returning *`))[0]); })
  .delete("/fields/:id", can("workspace.settings"), async (c) => { await db(c, (tx) => tx`delete from custom_fields where id = ${id(c)}`); return c.json({ ok: true }); })
  .get("/score-rules", can("contacts.view"), async (c) => c.json(await db(c, (tx) => tx`select * from score_rules order by points desc`)))
  .put("/score-rules", can("workspace.settings"), async (c) => { const b = await body(c, z.array(z.object({ event_type: z.string().min(3), points: z.number().int().min(-1000).max(1000), max_per_day: z.number().int().nullish(), enabled: z.boolean().default(true) }))); await db(c, async (tx) => { await tx`delete from score_rules`; for (const r of b) await tx`insert into score_rules (event_type, points, max_per_day, enabled) values (${r.event_type}, ${r.points}, ${r.max_per_day ?? null}, ${r.enabled})`; }); return c.json({ ok: true }); });

const companyBody = z.object({ name: z.string().trim().min(1).max(200), domain: str, phone: str, industry: str, size: str, city: str, country: str, notes: z.string().nullish(), owner_id: str });
const cleanDomain = (d?: string | null) => d?.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
export const companies = new Hono<Env>().use(requireWorkspace)
  .get("/", can("contacts.view"), async (c) => c.json(await db(c, (tx) => tx`select co.*, (select count(*) from contacts x where x.company_id = co.id) as people, (select coalesce(sum(d.amount),0) from deals d join stages s on s.id = d.stage_id where d.company_id = co.id and s.kind = 'open') as open_value from companies co where ${c.req.query("q") ? tx`co.name ilike ${"%" + c.req.query("q")!.replace(/[\\%_]/g, "\\$&") + "%"}` : tx`true`} order by co.name limit 500`)))
  .post("/", can("contacts.create"), async (c) => { const b = await body(c, companyBody); return c.json((await db(c, (tx) => tx`insert into companies ${tx({ ...b, domain: cleanDomain(b.domain) } as any)} returning *`))[0]); })
  .get("/:id", can("contacts.view"), async (c) => c.json(await db(c, async (tx) => ({ ...found((await tx`select * from companies where id = ${id(c)}`)[0], "Company"), contacts: await tx`select * from contacts where company_id = ${id(c)} order by first_name`, deals: await tx`select d.*, s.name as stage, s.kind from deals d join stages s on s.id = d.stage_id where d.company_id = ${id(c)} order by d.created_at desc` }))))
  .patch("/:id", can("contacts.edit"), async (c) => { const b: any = await body(c, companyBody.partial()); if (b.domain !== undefined) b.domain = cleanDomain(b.domain); return c.json(found((await db(c, (tx) => tx`update companies set ${tx(b)}, updated_at = now() where id = ${id(c)} returning *`))[0], "Company")); })
  .delete("/:id", can("contacts.delete"), async (c) => { await db(c, (tx) => tx`delete from companies where id = ${id(c)}`); return c.json({ ok: true }); });

export async function moveDeal(tx: Tx, dealId: string, stageId: string, actor: string | null, o: { lostReason?: string | null; position?: number; depth?: number } = {}) {
  const d = found((await tx`select d.*, s.kind, s.name as stage from deals d join stages s on s.id = d.stage_id where d.id = ${dealId} for update of d`)[0], "Deal"), s = found((await tx`select * from stages where id = ${stageId} and pipeline_id = ${d.pipeline_id}`)[0], "Stage");
  if (s.kind === "lost" && d.stage_id !== stageId && !o.lostReason?.trim()) fail(422, "Say why the deal was lost");
  await tx`update deals set stage_id = ${stageId}, position = ${o.position ?? d.position}, updated_at = now() ${d.stage_id !== stageId ? tx`, stage_changed_at = now(), closed_at = ${s.kind === "open" ? null : new Date()}, lost_reason = ${s.kind === "lost" ? o.lostReason ?? null : null}` : tx``} where id = ${dealId}`;
  if (d.stage_id === stageId) return;
  await tx`insert into deal_stage_history (deal_id, from_stage, to_stage, seconds, actor) values (${dealId}, ${d.stage_id}, ${stageId}, ${Math.round((Date.now() - +d.stage_changed_at) / 1000)}, ${actor})`;
  const data = { title: d.title, from: d.stage, to: s.name, amount: d.amount, currency: d.currency, lost_reason: o.lostReason };
  await emit(tx, { type: "deal.stage_changed", contactId: d.contact_id, campaignId: d.campaign_id, subject: { type: "deal", id: dealId }, actor, data, depth: o.depth });
  if (s.kind !== "open") await emit(tx, { type: `deal.${s.kind}`, contactId: d.contact_id, campaignId: d.campaign_id, subject: { type: "deal", id: dealId }, actor, data, depth: o.depth });
  if (s.kind === "won" && d.contact_id) await tx`update contacts set stage = 'customer' where id = ${d.contact_id}`;
}
const dealBody = z.object({ title: z.string().trim().min(1).max(200), amount: z.number().min(0).nullish(), currency: z.string().length(3).optional(), pipeline_id: uuid.optional(), stage_id: uuid.optional(), contact_id: uuid.nullish(), company_id: uuid.nullish(), campaign_id: uuid.nullish(), owner_id: str, expected_close: z.string().nullish() });
export async function createDeal(tx: Tx, b: any, actor: string | null, depth = 0) {
  const p = b.pipeline_id ?? (await tx`select id from pipelines order by position limit 1`)[0]?.id, st = b.stage_id ?? (await tx`select id from stages where pipeline_id = ${p} order by position limit 1`)[0]?.id;
  if (!b.campaign_id && b.contact_id) b.campaign_id = (await tx`select campaign_id from touches where contact_id = ${b.contact_id} and campaign_id is not null order by id desc limit 1`)[0]?.campaign_id ?? null;
  if (!b.company_id && b.contact_id) b.company_id = (await tx`select company_id from contacts where id = ${b.contact_id}`)[0]?.company_id ?? null;
  const [d] = await tx`insert into deals ${tx({ ...pick(b, ["title", "amount", "currency", "contact_id", "company_id", "campaign_id", "owner_id", "expected_close"]), pipeline_id: p, stage_id: st, position: Date.now() } as any)} returning *`;
  await emit(tx, { type: "deal.created", contactId: d.contact_id, campaignId: d.campaign_id, subject: { type: "deal", id: d.id }, actor, data: { title: d.title, amount: d.amount, currency: d.currency }, depth });
  return d;
}
export const deals = new Hono<Env>().use(requireWorkspace)
  .get("/", can("deals.view"), async (c) => c.json(await db(c, async (tx) => {
    const pipelines = await tx`select * from pipelines order by position, name`, p = c.req.query("pipeline") ?? pipelines[0]?.id;
    const stages = await tx`select * from stages where pipeline_id = ${p} order by position`;
    const deals = await tx`select d.*, coalesce(nullif(trim(coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')), ''), c.email) as contact, co.name as company, extract(day from now() - greatest(d.stage_changed_at, d.updated_at)) as idle_days from deals d left join contacts c on c.id = d.contact_id left join companies co on co.id = d.company_id join stages s on s.id = d.stage_id where d.pipeline_id = ${p} and (s.kind = 'open' or d.closed_at > now() - interval '30 days') order by d.position limit 2000`;
    return { pipelines, stages, deals, pipelineId: p };
  })))
  .post("/", can("deals.create"), async (c) => { const b = await body(c, dealBody); return c.json(await db(c, (tx) => createDeal(tx, b, c.get("actor").id))); })
  .patch("/:id", can("deals.edit"), async (c) => { const b: any = await body(c, dealBody.partial()); delete b.stage_id; delete b.pipeline_id; return c.json(found((await db(c, (tx) => tx`update deals set ${tx(b)}, updated_at = now() where id = ${id(c)} returning *`))[0], "Deal")); })
  .post("/:id/move", can("deals.edit"), async (c) => { const b = await body(c, z.object({ stageId: uuid, position: z.number().optional(), lostReason: z.string().max(300).nullish() })); await db(c, (tx) => moveDeal(tx, id(c), b.stageId, c.get("actor").id, b)); return c.json({ ok: true }); })
  .delete("/:id", can("deals.delete"), async (c) => { await db(c, (tx) => tx`delete from deals where id = ${id(c)}`); return c.json({ ok: true }); })
  .put("/pipelines/:id", can("workspace.settings"), async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1), stages: z.array(z.object({ id: uuid.optional(), name: z.string().trim().min(1), probability: z.number().int().min(0).max(100), kind: z.enum(["open", "won", "lost"]) })).min(2) }));
    await db(c, async (tx) => { const keep = b.stages.filter((s) => s.id).map((s) => s.id!); await tx`update pipelines set name = ${b.name} where id = ${id(c)}`; const [used] = await tx`select 1 from deals d where d.pipeline_id = ${id(c)} and not d.stage_id = any(${keep}::uuid[]) limit 1`; if (used) fail(409, "Move the deals out of a stage before removing it"); await tx`delete from stages where pipeline_id = ${id(c)} and not id = any(${keep}::uuid[])`; for (const [i, s] of b.stages.entries()) s.id ? await tx`update stages set name = ${s.name}, probability = ${s.probability}, kind = ${s.kind}, position = ${i} where id = ${s.id}` : await tx`insert into stages (pipeline_id, name, probability, kind, position) values (${id(c)}, ${s.name}, ${s.probability}, ${s.kind}, ${i})`; });
    return c.json({ ok: true });
  });

const taskBody = z.object({ title: z.string().trim().min(1).max(300), notes: z.string().max(5000).nullish(), due_at: z.string().datetime({ offset: true }).nullish(), assignee_id: str, contact_id: uuid.nullish(), deal_id: uuid.nullish(), campaign_id: uuid.nullish() });
export const tasks = new Hono<Env>().use(requireWorkspace)
  .get("/", async (c) => c.json(await db(c, (tx) => tx`select t.*, coalesce(nullif(trim(coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')), ''), c.email) as contact from tasks t left join contacts c on c.id = t.contact_id where ${c.req.query("mine") ? tx`t.assignee_id = ${c.get("user").id}` : tx`true`} and (t.done_at is null or t.done_at > now() - interval '7 days') order by t.done_at nulls first, t.due_at nulls last limit 500`)))
  .post("/", async (c) => { const b = await body(c, taskBody); return c.json((await db(c, (tx) => tx`insert into tasks ${tx({ ...b, assignee_id: b.assignee_id ?? c.get("user").id, created_by: c.get("user").id } as any)} returning *`))[0]); })
  .patch("/:id", async (c) => { const b: any = await body(c, taskBody.partial().extend({ done: z.boolean().optional() })), { done, ...set } = b; if (done !== undefined) set.done_at = done ? new Date() : null; if (set.due_at !== undefined) set.reminded_at = null; return c.json(await db(c, async (tx) => { const t = found((await tx`update tasks set ${tx(set)} where id = ${id(c)} returning *`)[0], "Task"); if (done) await emit(tx, { type: "task.done", contactId: t.contact_id, subject: { type: "task", id: t.id }, actor: c.get("actor").id, data: { title: t.title } }); return t; })); })
  .delete("/:id", async (c) => { await db(c, (tx) => tx`delete from tasks where id = ${id(c)}`); return c.json({ ok: true }); });
void contactName;
