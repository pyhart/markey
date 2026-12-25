// Form fields, and the rules that decide which are asked. The page and the server use the same rules; the server's answer counts.
export type FormField = { id: string; type: "text" | "long" | "email" | "phone" | "number" | "select" | "multi" | "yes_no" | "date" | "rating" | "consent" | "hidden"; label: string; help?: string; required?: boolean; options?: { id: string; label: string }[]; /** Contact field this answer fills in. */ map?: string | null; showIf?: { field: string; op: "is" | "is_not" | "answered"; value?: string } | null };
export const FIELD_TYPES: Record<FormField["type"], string> = { text: "Short text", long: "Long text", email: "Email", phone: "Phone", number: "Number", select: "One choice", multi: "Several choices", yes_no: "Yes or no", date: "Date", rating: "Rating", consent: "Permission to email", hidden: "Hidden value" };
export const MAPPABLE = ["first_name", "last_name", "email", "phone", "company", "job_title", "city", "country"];
const empty = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
/** An unanswered question makes every condition false, also "is not", so questions do not flash in and out. */
export function shown(fields: FormField[], answers: Record<string, any>): Set<string> {
  const out = new Set<string>();
  for (const f of fields) { const c = f.showIf; if (!c?.field) { out.add(f.id); continue; } if (!out.has(c.field)) continue; const v = answers[c.field]; if (empty(v)) continue; const has = Array.isArray(v) ? v.map(String).includes(String(c.value)) : String(v) === String(c.value); if (c.op === "answered" || (c.op === "is" ? has : !has)) out.add(f.id); }
  return out;
}
export function checkForm(fields: FormField[]): string[] {
  const out: string[] = [], before = new Set<string>(), ids = new Set<string>(); if (!fields.some((f) => f.type !== "hidden")) out.push("Add at least one question");
  for (const f of fields) { if (ids.has(f.id)) out.push(`Two questions share the id ${f.id}`); ids.add(f.id); if (!f.label?.trim()) out.push("A question has no text"); if (["select", "multi"].includes(f.type) && (f.options?.length ?? 0) < 2) out.push(`"${f.label}" needs at least two choices`); if (f.showIf?.field && !before.has(f.showIf.field)) out.push(`"${f.label}" depends on a question that does not come before it`); before.add(f.id); }
  return out;
}
/** Cleans the answers. Answers to questions that were not asked are dropped. */
export function readAnswers(fields: FormField[], raw: Record<string, any>, complete = true): { answers: Record<string, any>; errors: Record<string, string> } {
  const answers: Record<string, any> = {}, errors: Record<string, string> = {};
  for (const f of fields) {
    if (!shown(fields, answers).has(f.id)) continue; let v = raw?.[f.id]; if (typeof v === "string") v = v.trim();
    if (empty(v) || (f.type === "consent" && v !== true)) { if (f.required && complete && f.type !== "hidden") errors[f.id] = f.type === "consent" ? "Please tick this to go on" : "Please answer this"; continue; }
    const s = String(v).slice(0, 5000), ok = new Set(f.options?.map((o) => o.id));
    if (f.type === "email") { if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(s)) answers[f.id] = s.toLowerCase(); else errors[f.id] = "This does not look like an email address"; }
    else if (f.type === "phone") { if (s.replace(/\D/g, "").length >= 6) answers[f.id] = s; else errors[f.id] = "This does not look like a phone number"; }
    else if (f.type === "number") { const n = Number(s.replace(",", ".")); if (Number.isFinite(n)) answers[f.id] = n; else errors[f.id] = "Enter a number"; }
    else if (f.type === "rating") { const n = Number(s); if (n >= 1 && n <= 5 && Number.isInteger(n)) answers[f.id] = n; else errors[f.id] = "Choose 1 to 5"; }
    else if (f.type === "date") { if (/^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(+new Date(s))) answers[f.id] = s; else errors[f.id] = "Choose a date"; }
    else if (f.type === "select") { if (ok.has(s)) answers[f.id] = s; else errors[f.id] = "Choose one of the options"; }
    else if (f.type === "multi") { const l = (Array.isArray(v) ? v : [v]).map(String).filter((x) => ok.has(x)); if (l.length) answers[f.id] = l; else if (f.required) errors[f.id] = "Choose at least one"; }
    else if (f.type === "yes_no") answers[f.id] = v === true || s === "yes" ? "yes" : "no"; else if (f.type === "consent") answers[f.id] = true; else answers[f.id] = s;
  }
  return { answers, errors };
}
/** The answer as a person reads it. */
export const answerText = (f: FormField, v: any): string => (empty(v) ? "" : f.type === "select" ? f.options?.find((o) => o.id === v)?.label ?? String(v) : f.type === "multi" ? (v as string[]).map((x) => f.options?.find((o) => o.id === x)?.label ?? x).join(", ") : f.type === "yes_no" ? (v === "yes" ? "Yes" : "No") : f.type === "consent" ? "Agreed" : String(v));
