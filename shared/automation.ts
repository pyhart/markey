// The automation language: what can start one, what each step needs, and how values flow between steps. The builder, the checks and the engine all read this file.
import type { Group } from "./filters.ts";
export type FieldKind = "text" | "long" | "number" | "select" | "toggle" | "date" | "rules" | "stage" | "sender" | "template" | "accounts" | "person" | "agent" | "list" | "tags" | "pairs" | "event" | "email" | "deal_stage" | "campaign" | "zone";
export type StepField = { key: string; label: string; kind: FieldKind; required?: boolean; options?: { value: string; label: string }[]; hint?: string; when?: [string, string[]]; placeholder?: string };
export type StepType = { label: string; group: "People" | "Messages" | "Sales and work" | "Flow" | "AI" | "Outside"; fields: StepField[]; /** Safe to repeat after a crash. */ safe: boolean; output?: string[]; perm?: string };
export type Step = { id: string; type: string; name?: string; props: Record<string, any>; onError?: "stop" | "continue"; branches?: { id: string; name: string; rules?: Group; expr?: Check[]; steps: Step[] }[]; steps?: Step[] };
export type Check = { left: string; op: string; right?: string };
export type Trigger = { type: string; props: Record<string, any> };
export type Graph = { trigger: Trigger; steps: Step[] };

export const EVENTS: { type: string; label: string; data: string[] }[] = [
  { type: "contact.created", label: "Contact added", data: ["source"] }, { type: "contact.updated", label: "Contact details changed", data: ["fields"] }, { type: "contact.tagged", label: "Tag added to contact", data: ["tag"] }, { type: "email.subscribed", label: "Contact subscribed to email", data: ["source"] }, { type: "email.unsubscribed", label: "Contact unsubscribed from email", data: ["source"] },
  { type: "popup.signup", label: "Signed up in a popup", data: ["popup", "email"] }, { type: "review.received", label: "Review received", data: ["rating", "text", "name"] }, { type: "giveaway.entered", label: "Giveaway entered", data: ["giveaway"] }, { type: "video.ready", label: "Video ready", data: ["name"] }, { type: "order.paid", label: "Product sold", data: ["product", "amount", "currency"] }, { type: "form.submitted", label: "Form filled in", data: ["form", "form_id", "answers"] }, { type: "booking.created", label: "Meeting booked", data: ["name", "starts_at"] }, { type: "booking.moved", label: "Meeting moved", data: ["name", "starts_at"] }, { type: "booking.cancelled", label: "Meeting cancelled", data: ["name", "starts_at"] },
  { type: "message.received", label: "Message received", data: ["channel", "text"] }, { type: "conversation.created", label: "Conversation started", data: ["channel"] }, { type: "conversation.resolved", label: "Conversation resolved", data: ["channel"] },
  { type: "email.opened", label: "Email opened", data: ["email"] }, { type: "email.clicked", label: "Email link clicked", data: ["url", "email"] }, { type: "email.replied", label: "Email answered", data: ["email", "text"] }, { type: "email.bounced", label: "Email bounced", data: ["detail"] }, { type: "link.clicked", label: "Short link clicked", data: ["url", "slug"] },
  { type: "deal.created", label: "Deal created", data: ["title", "amount", "currency"] }, { type: "deal.stage_changed", label: "Deal moved to a stage", data: ["title", "from", "to", "amount"] }, { type: "deal.won", label: "Deal won", data: ["title", "amount"] }, { type: "deal.lost", label: "Deal lost", data: ["title", "lost_reason"] },
  { type: "page.published", label: "Page or article published", data: ["title", "url"] }, { type: "page.viewed", label: "Known contact visited a page", data: ["path", "title"] }, { type: "goal.reached", label: "Website goal reached", data: ["name", "revenue"] }, { type: "post.published", label: "Post published", data: ["text"] }, { type: "post.failed", label: "Post failed", data: ["text"] }, { type: "task.done", label: "Task finished", data: ["title"] }, { type: "campaign.created", label: "Campaign created", data: ["name"] },
];
export const TRIGGERS = [{ type: "event", label: "Something happens" }, { type: "schedule", label: "On a schedule" }, { type: "webhook", label: "Another system calls a web address" }, { type: "app", label: "Something happens in a connected app" }, { type: "manual", label: "Started by hand" }];
const ops = [["is", "is"], ["is_not", "is not"], ["contains", "contains"], ["not_contains", "does not contain"], ["gt", "is more than"], ["lt", "is less than"], ["empty", "is empty"], ["not_empty", "has a value"]];
export const CHECK_OPS = ops.map(([value, label]) => ({ value, label }));
const T = (key: string, label: string, kind: FieldKind = "text", o: Partial<StepField> = {}): StepField => ({ key, label, kind, required: true, ...o }), opt = { required: false };
const UNITS = [{ value: "minutes", label: "Minutes" }, { value: "hours", label: "Hours" }, { value: "days", label: "Days" }];
export const STEPS: Record<string, StepType> = {
  branch: { label: "Split into paths", group: "Flow", safe: true, fields: [] },
  loop: { label: "Repeat for each item", group: "Flow", safe: true, fields: [T("items", "List to go through", "text", { placeholder: "{{trigger.items}}" })], output: ["item", "index"] },
  delay: { label: "Wait for a time", group: "Flow", safe: true, fields: [T("amount", "How long", "number"), T("unit", "Unit", "select", { options: UNITS })] },
  wait_until: { label: "Wait until a date", group: "Flow", safe: true, fields: [T("date", "Date and time", "text", { placeholder: "{{trigger.starts_at}}" }), T("hours_before", "Hours before that moment", "number", opt)] },
  wait_event: { label: "Wait for the contact to do something", group: "Flow", safe: true, fields: [T("event", "What to wait for", "event"), T("amount", "Give up after", "number"), T("unit", "Unit", "select", { options: UNITS })], output: ["happened", "data"] },
  approval: { label: "Ask a person to approve", group: "Flow", safe: true, fields: [T("title", "What they are approving"), T("details", "Details", "long", opt)], output: ["approved", "note"] },
  stop: { label: "Stop here", group: "Flow", safe: true, fields: [] },
  update_contact: { label: "Update contact", group: "People", safe: true, perm: "contacts.edit", fields: [T("add_tags", "Add tags", "tags", opt), T("remove_tags", "Remove tags", "tags", opt), T("stage", "Set stage", "stage", opt), T("fields", "Set fields", "pairs", { ...opt, hint: "Use custom.name for your own fields" }), T("add_list", "Add to list", "list", opt), T("remove_list", "Remove from list", "list", opt)] },
  save_contact: { label: "Find or create contact", group: "People", safe: true, perm: "contacts.create", fields: [T("email", "Email", "text", opt), T("phone", "Phone", "text", opt), T("first_name", "First name", "text", opt), T("last_name", "Last name", "text", opt), T("tags", "Tags", "tags", opt)], output: ["id", "created"] },
  send_email: { label: "Send an email", group: "Messages", safe: true, perm: "email.send", fields: [T("sender_id", "Sender", "sender"), T("subject", "Subject"), T("blocks", "Message", "email"), T("kind", "Kind of email", "select", { options: [{ value: "marketing", label: "Marketing, needs consent" }, { value: "transactional", label: "Service message, such as a receipt" }] })], output: ["id"] },
  send_message: { label: "Send a chat message", group: "Messages", safe: true, perm: "inbox.reply", fields: [T("text", "Message", "long", { hint: "Goes to the contact's latest open conversation" })], output: ["id"] },
  create_post: { label: "Create a social post", group: "Messages", safe: true, perm: "social.publish", fields: [T("body", "Text", "long"), T("connection_ids", "Accounts", "accounts"), T("mode", "Then", "select", { options: [{ value: "draft", label: "Save as draft" }, { value: "publish", label: "Publish now" }] })], output: ["id", "status"] },
  notify: { label: "Notify a teammate", group: "Sales and work", safe: true, fields: [T("user_id", "Who", "person"), T("title", "Message")] },
  create_task: { label: "Create a task", group: "Sales and work", safe: true, fields: [T("title", "Task"), T("notes", "Notes", "long", opt), T("assignee_id", "For", "person", opt), T("due_days", "Due in how many days", "number", opt)], output: ["id"] },
  create_deal: { label: "Create a deal", group: "Sales and work", safe: true, perm: "deals.create", fields: [T("title", "Deal name"), T("amount", "Amount", "text", opt), T("stage_id", "Stage", "deal_stage", opt), T("owner_id", "Owner", "person", opt)], output: ["id"] },
  move_deal: { label: "Move the contact's open deal", group: "Sales and work", safe: true, perm: "deals.edit", fields: [T("stage_id", "To stage", "deal_stage"), T("lost_reason", "Reason, if lost", "text", opt)], output: ["id"] },
  ai_text: { label: "Write or decide with AI", group: "AI", safe: true, perm: "ai.use", fields: [T("prompt", "What to do", "long", { placeholder: "Summarise this message in one line: {{trigger.text}}" }), T("choices", "Only allow these answers", "tags", { ...opt, hint: "Leave empty for free text" })], output: ["text"] },
  agent: { label: "Hand a job to an AI agent", group: "AI", safe: true, perm: "ai.use", fields: [T("agent_id", "Agent", "agent"), T("prompt", "The job", "long")], output: ["text"] },
  app: { label: "Use a connected app", group: "Outside", safe: false, perm: "integrations.view", fields: [], output: ["output"] },
  http: { label: "Call a web address", group: "Outside", safe: false, fields: [T("method", "Method", "select", { options: ["GET", "POST", "PUT", "PATCH", "DELETE"].map((v) => ({ value: v, label: v })) }), T("url", "Address", "text", { placeholder: "https://" }), T("headers", "Headers", "pairs", opt), T("body", "Body", "long", { ...opt, when: ["method", ["POST", "PUT", "PATCH", "DELETE"]] })], output: ["status", "body"] },
};
export const cronLabel = (p: any) => (p.every === "hour" ? "Every hour" : p.every === "day" ? `Every day at ${p.time}` : p.every === "week" ? `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][p.weekday ?? 1]} at ${p.time}` : p.every === "month" ? `Day ${p.day ?? 1} of each month at ${p.time}` : p.cron ?? "");
export const toCron = (p: any) => { const [h, m] = String(p.time ?? "09:00").split(":").map(Number); return p.every === "hour" ? "0 * * * *" : p.every === "day" ? `${m} ${h} * * *` : p.every === "week" ? `${m} ${h} * * ${p.weekday ?? 1}` : p.every === "month" ? `${m} ${h} ${p.day ?? 1} * *` : String(p.cron ?? ""); };

/** Every step in the tree with the steps that run before it. */
export function walk(steps: Step[], fn: (s: Step, before: Step[], depth: number) => void, before: Step[] = [], depth = 0) {
  const seen = [...before];
  for (const s of steps) { fn(s, seen, depth); for (const b of s.branches ?? []) walk(b.steps, fn, [...seen, s], depth + 1); if (s.steps) walk(s.steps, fn, [...seen, s], depth + 1); seen.push(s); }
}
export const PATH = /\{\{\s*([\w-]+(?:\.[\w -]+)*)\s*(?:\|([^}]*))?\}\}/g;
export type Problem = { step: string | null; message: string };
export function checkGraph(g: Graph, app?: (piece: string, name: string, trigger: boolean) => any): Problem[] {
  const out: Problem[] = [], bad = (step: string | null, message: string) => out.push({ step, message }), t = g.trigger, ids = new Set<string>(); let n = 0;
  if (!TRIGGERS.some((x) => x.type === t?.type)) bad(null, "Choose what starts this automation");
  else if (t.type === "event" && !EVENTS.some((e) => e.type === t.props.event)) bad(null, "Choose what has to happen"); else if (t.type === "schedule" && !toCron(t.props)) bad(null, "Choose when it runs");
  else if (t.type === "app") { const d = t.props.piece && app?.(t.props.piece, t.props.name, true); if (!d) bad(null, "Choose the app and what has to happen in it"); else for (const [k, p] of Object.entries<any>(d.props ?? {})) if (p.required && blank(t.props.input?.[k])) bad(null, `${p.label ?? k} is missing`); }
  if (!g.steps?.length) bad(null, "Add at least one step");
  walk(g.steps ?? [], (s, before, depth) => {
    const d = STEPS[s.type], name = s.name || d?.label || s.type; if (++n > 100) return void (n === 101 && bad(null, "An automation can have up to 100 steps")); if (!d) return bad(s.id, `Unknown step ${s.type}`); if (!/^[\w-]{1,40}$/.test(s.id) || ids.has(s.id) || ["trigger", "contact", "now"].includes(s.id)) bad(s.id, `${name} has a duplicate name`); ids.add(s.id); if (depth > 6) bad(s.id, `${name} is nested too deeply`);
    for (const f of d.fields) if (f.required && (!f.when || f.when[1].includes(s.props[f.when[0]])) && blank(s.props[f.key])) bad(s.id, `${name}: ${f.label.toLowerCase()} is missing`);
    if (s.type === "branch" && !(s.branches?.length! >= 2)) bad(s.id, `${name} needs at least two paths`); if (s.type === "loop" && !s.steps?.length) bad(s.id, `${name} has nothing to repeat`);
    if (s.type === "app") { const a = s.props.piece && app?.(s.props.piece, s.props.name, false); if (!a) bad(s.id, `${name}: choose the app and the action`); else { if (a.requireAuth !== false && !s.props.connection_id) bad(s.id, `${name}: choose the account to use`); for (const [k, p] of Object.entries<any>(a.props ?? {})) if (p.required && blank(s.props.input?.[k])) bad(s.id, `${name}: ${p.label ?? k} is missing`); } }
    const known = new Set(["trigger", "contact", "now", ...before.map((b) => b.id)]); for (const m of JSON.stringify([s.props, (s.branches ?? []).map((b) => b.expr)]).matchAll(PATH)) { const root = m[1].split(".")[0]; if (!known.has(root) && !(s.type === "send_email" && m[1].match(/^(first_name|last_name|email|company|phone)$/))) bad(s.id, `${name} uses {{${m[1]}}}, which is not available at this point`); }
  });
  return out;
}
const blank = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
