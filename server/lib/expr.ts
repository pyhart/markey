// Fills {{trigger.name}} style values. Paths only, no code. A value that does not exist stops the step instead of sending a blank.
import { PATH, type Check } from "../../shared/automation.ts";
import { esc } from "../../shared/email.ts";
export function lookup(path: string, ctx: any): any { let v = ctx; for (const k of path.split(".")) { if (v === null || v === undefined || typeof v !== "object" || !Object.hasOwn(v, k)) return undefined; v = v[k]; } return v; }
const show = (v: any) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v));
export function fill(text: string, ctx: any, o: { html?: boolean; lenient?: boolean } = {}): any {
  const get = (path: string, or?: string) => { if (o.lenient && !Object.hasOwn(ctx, path.split(".")[0])) return undefined; const v = lookup(path, ctx); if (v === undefined || v === null || v === "") { if (or !== undefined) return or.trim(); if (v === undefined) throw new Error(`{{${path}}} has no value`); } return v; };
  const whole = text.trim().match(new RegExp(`^${PATH.source}$`)); if (whole && !o.html) { const v = get(whole[1], whole[2]); return v === undefined ? text : v; }
  return text.replace(PATH, (all, p, or) => { const v = get(p, or); return v === undefined ? all : o.html ? esc(show(v)) : show(v); });
}
export function fillAll(v: any, ctx: any, o: { lenient?: boolean } = {}, key = ""): any {
  if (typeof v === "string") return fill(v, ctx, { ...o, html: ["html", "left", "right"].includes(key) }); if (Array.isArray(v)) return v.map((x) => fillAll(x, ctx, o, key));
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillAll(x, ctx, o, k)])) : v;
}
export function passes(c: Check, ctx: any): boolean {
  let l: any; try { l = fill(c.left ?? "", ctx); } catch { l = null; } const r = fill(c.right ?? "", ctx), a = show(l).toLowerCase().trim(), b = show(r).toLowerCase().trim();
  switch (c.op) { case "is": return a === b; case "is_not": return a !== b; case "contains": return a.includes(b); case "not_contains": return !a.includes(b); case "empty": return a === ""; case "not_empty": return a !== ""; case "gt": return a !== "" && Number(a) > Number(b); case "lt": return a !== "" && Number(a) < Number(b); }
  throw new Error(`Unknown comparison ${c.op}`);
}
