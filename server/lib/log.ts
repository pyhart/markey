// The log of the platform. Only its owner reads it, on the Platform page.
import { owner } from "../db/client.ts";

/** Error texts of other services can name customers, so addresses, phone numbers and long secrets are taken out. */
export const hide = (s: string) => s.replace(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[^\s@<>"'(),;:]+/g, "(address)").replace(/\b[\w-]{0,12}[_-]?[A-Za-z0-9_-]{24,}/g, "(hidden)").replace(/\+?\d[\d ()-]{8,}\d/g, "(number)").slice(0, 500);

type Entry = { user?: string | null; ws?: string | null; detail?: object; ip?: string | null };
/** Never gets in the way of what is being logged. */
export const note = async (kind: "account" | "owner" | "error", action: string, o: Entry = {}) => {
  try { return (await owner`insert into platform_log (kind, action, user_id, workspace_id, detail, ip) values (${kind}, ${action}, ${o.user ?? null}, ${o.ws ?? null}, ${owner.json((o.detail ?? {}) as any)}, ${o.ip ?? null}) returning id`)[0].id as number; } catch { return null; }
};
const seen = new Map<string, { id: number | null; at: number }>(); let fresh = 0, minute = 0;
/** The same thing again within an hour raises a number, so one fault cannot fill the log. */
export async function again(kind: "account" | "error", action: string, o: Entry = {}) {
  const now = Date.now(), key = JSON.stringify([kind, action, o.detail, o.ip]), old = seen.get(key);
  if (old && now - old.at < 3_600_000) { if (old.id) await owner`update platform_log set times = times + 1, last_at = now() where id = ${old.id}`.catch(() => {}); return; }
  if (now - minute > 60_000) { minute = now; fresh = 0; } if (++fresh > 60) return; if (seen.size > 500) seen.clear();
  const slot = { id: null as number | null, at: now }; seen.set(key, slot); slot.id = await note(kind, action, o);
}
/** Everything the server reports as an error also lands in the log. */
export function watchErrors() {
  const print = console.error;
  console.error = (...a: any[]) => { print(...a); const text = a.map((x) => (x instanceof Error ? x.message : typeof x === "string" ? x.split("\n")[0] : "")).filter(Boolean).join(" "); if (text) void again("error", "server.error", { detail: { text: hide(text) } }); };
}
