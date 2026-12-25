// Turns a filter tree into parameterised SQL. Field names come from a fixed map or are bound values, never from user text.
import { isGroup, type Group, type Rule } from "../../shared/filters.ts";
import type { Tx } from "../db/client.ts";
import { fail } from "./http.ts";

const TEXT = new Set(["first_name", "last_name", "email", "phone", "job_title", "source", "city", "country", "language", "stage", "email_consent", "message_consent"]);
const DATE = new Set(["created_at", "last_seen_at", "last_contacted_at"]);
const like = (s: any) => String(s ?? "").replace(/[\\%_]/g, "\\$&");
const arr = (v: any) => (Array.isArray(v) ? v : [v]).filter((x) => x !== null && x !== undefined && x !== "").map(String);
const days = (v: any) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 36500) fail(422, "Enter a number of days"); return n; };
const uuids = (v: any) => arr(v).filter((x) => /^[0-9a-f-]{36}$/i.test(x));

/** SQL condition over a contacts row aliased c. */
export function contactFilter(tx: Tx, g?: Group | null, depth = 0): any {
  if (!g?.rules?.length) return tx`true`;
  if (depth > 5) fail(422, "This filter is nested too deeply");
  return g.rules.map((r) => (isGroup(r) ? tx`(${contactFilter(tx, r, depth + 1)})` : tx`(${rule(tx, r)})`)).reduce((a, b) => (g.match === "any" ? tx`${a} or ${b}` : tx`${a} and ${b}`));
}
function rule(tx: Tx, r: Rule): any {
  const { field: f, op, value: v } = r;
  if (f === "tags") { const t = arr(v); return op === "has_all" ? tx`c.tags @> ${t}::text[]` : op === "has_none" ? tx`not (c.tags && ${t}::text[])` : tx`c.tags && ${t}::text[]`; }
  if (f === "list") { const q = tx`exists (select 1 from list_members lm where lm.contact_id = c.id and lm.list_id = any(${uuids(v)}::uuid[]))`; return op === "not_in" ? tx`not ${q}` : q; }
  if (f.startsWith("did:")) { const q = tx`exists (select 1 from events e where e.contact_id = c.id and e.type = ${f.slice(4)} and e.created_at > now() - make_interval(days => ${days(v)}::int))`; return op === "not_within" ? tx`not ${q}` : q; }
  if (f === "score") return num(tx, tx`c.score`, op, v);
  if (DATE.has(f)) return date(tx, tx`c.${tx(f)}`, op, v);
  if (f === "company") return text(tx, tx`(select co.name from companies co where co.id = c.company_id)`, op, v);
  if (TEXT.has(f)) return text(tx, tx`c.${tx(f)}`, op, v);
  if (f.startsWith("custom.")) {
    const raw = tx`(c.custom ->> ${f.slice(7)})`;
    if (["gt", "lt", "eq"].includes(op)) return num(tx, tx`(case when ${raw} ~ '^-?[0-9]+([.][0-9]+)?$' then ${raw}::numeric end)`, op, v);
    if (["within", "older", "before", "after"].includes(op)) return date(tx, tx`(case when ${raw} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then ${raw}::timestamptz end)`, op, v);
    if (op === "true") return tx`${raw} = 'true'`; if (op === "false") return tx`coalesce(${raw}, 'false') = 'false'`;
    return text(tx, raw, op, v);
  }
  return fail(422, `Unknown filter field "${f}"`);
}
function text(tx: Tx, col: any, op: string, v: any) {
  switch (op) {
    case "is": return tx`lower(${col}) = lower(${String(v ?? "")})`;
    case "is_not": return tx`lower(coalesce(${col}, '')) <> lower(${String(v ?? "")})`;
    case "contains": return tx`${col} ilike ${"%" + like(v) + "%"}`;
    case "not_contains": return tx`coalesce(${col}, '') not ilike ${"%" + like(v) + "%"}`;
    case "starts": return tx`${col} ilike ${like(v) + "%"}`;
    case "empty": return tx`coalesce(${col}, '') = ''`;
    case "not_empty": return tx`coalesce(${col}, '') <> ''`;
    case "in": return tx`${col} = any(${arr(v)}::text[])`;
    case "not_in": return tx`not (coalesce(${col}, '') = any(${arr(v)}::text[]))`;
  }
  return fail(422, `Unknown comparison "${op}"`);
}
function num(tx: Tx, col: any, op: string, v: any) {
  if (op === "empty") return tx`${col} is null`;
  const n = Number(v); if (!Number.isFinite(n)) fail(422, "Enter a number");
  return op === "gt" ? tx`${col} > ${n}` : op === "lt" ? tx`${col} < ${n}` : op === "eq" ? tx`${col} = ${n}` : fail(422, `Unknown comparison "${op}"`);
}
function date(tx: Tx, col: any, op: string, v: any) {
  if (op === "empty") return tx`${col} is null`;
  if (op === "within") return tx`${col} > now() - make_interval(days => ${days(v)}::int)`;
  if (op === "older") return tx`${col} < now() - make_interval(days => ${days(v)}::int)`;
  const d = new Date(v); if (isNaN(+d)) fail(422, "Enter a date");
  return op === "before" ? tx`${col} < ${d}` : op === "after" ? tx`${col} > ${d}` : fail(422, `Unknown comparison "${op}"`);
}
