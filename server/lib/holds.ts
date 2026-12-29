// Holds: the developer of the platform stops a person or a company for a while, or until further notice.
import { owner, type Tx } from "../db/client.ts";
import { cron } from "./jobs.ts";
import { note } from "./log.ts";

export type Hold = { kind: "person" | "company"; level: "view" | "none"; reason: string; until: string | null };
type Stopped = Record<string, string[]>;
const day = (d: any) => `${new Date(d).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
export const saidHold = (h: Hold) => `${h.kind === "company" ? "This company" : "This account"} ${h.level === "none" ? (h.until ? "is on hold" : "is blocked") : "can look, but not change anything"}${h.until ? ` until ${day(h.until)}` : ""}.${h.reason ? ` ${h.reason}` : h.level === "none" ? " Write to the people who run this platform." : ""}`;
/** The holds that count right now, the strictest first. */
export const holdsOn = (user: any, org: any) => owner`(select jsonb_agg(jsonb_build_object('kind', h.kind, 'level', h.level, 'reason', h.reason, 'until', h.until) order by h.level, h.kind desc) from holds h where (h.until is null or h.until > now()) and ((h.kind = 'person' and h.about = ${user}) or (h.kind = 'company' and h.about = ${org}::text)))`;

/** Workspaces of the companies this person owns, where nobody else could take over the work. */
export const alone = (user: string) => owner`select w.id, w.name, w.org_id from workspaces w join org_members m on m.org_id = w.org_id and m.user_id = ${user} and m.role = 'owner'
  where not exists (select 1 from org_members o where o.org_id = w.org_id and o.user_id <> ${user} and o.role in ('owner','admin') and not exists (select 1 from blocked_users b where b.user_id = o.user_id))`;

const SWITCHES = ["workflows", "autopilots", "comment_rules"];
/** Planned work goes back to a draft, so nothing leaves on its own and nothing is lost. What was stopped is remembered. */
async function stop(tx: Tx, ws: string[]): Promise<Stopped> {
  if (!ws.length) return {}; const ids = (r: any[]) => r.map((x) => x.id as string), s: Stopped = {};
  s.posts = ids(await tx`update posts set status = 'draft' where workspace_id = any(${ws}) and status = 'scheduled' returning id`); await tx`update posts set status = 'draft' where workspace_id = any(${ws}) and status = 'awaiting_approval'`; await tx`update approvals set status = 'expired' where workspace_id = any(${ws}) and status = 'pending'`;
  s.emails = ids(await tx`update email_campaigns set status = 'draft', pause_reason = 'Stopped by the platform' where workspace_id = any(${ws}) and status = 'scheduled' returning id`); await tx`update email_campaigns set status = 'paused', pause_reason = 'Stopped by the platform' where workspace_id = any(${ws}) and status = 'sending'`;
  for (const t of SWITCHES) s[t] = ids(await tx`update ${tx(t)} set enabled = false where workspace_id = any(${ws}) and enabled returning id`);
  await tx`update runs set status = 'cancelled', finished_at = now() where workspace_id = any(${ws}) and status in ('queued','running','waiting')`; return s;
}
/** Puts back what the hold stopped and is still in the future, unless something else still holds that workspace. */
async function restart(tx: Tx, s: Stopped) {
  const ok = tx`workspace_id in (select w.id from workspaces w where not w.held and w.deleted_at is null and exists (select 1 from org_members o where o.org_id = w.org_id and o.role in ('owner','admin') and not exists (select 1 from blocked_users b where b.user_id = o.user_id)))`;
  if (s.posts?.length) await tx`update posts set status = 'scheduled' where id = any(${s.posts}) and status = 'draft' and scheduled_at > now() and ${ok}`;
  if (s.emails?.length) await tx`update email_campaigns set status = 'scheduled', pause_reason = null where id = any(${s.emails}) and status = 'draft' and scheduled_at > now() and ${ok}`;
  for (const t of SWITCHES) if (s[t]?.length) await tx`update ${tx(t)} set enabled = true where id = any(${s[t]}) and ${ok}`;
}
async function lift(tx: Tx, kind: string, about: string) {
  const [h] = await tx`delete from holds where kind = ${kind} and about = ${about} returning *`; if (!h) return null;
  if (kind === "company") await tx`update workspaces set held = false where org_id = ${about}::uuid`; await restart(tx, h.stopped); return h;
}
/** A new hold replaces the old one. Returns the names of the workspaces where work was stopped. */
export const place = (kind: "person" | "company", about: string, h: { level: "view" | "none"; reason: string; until: Date | null }, by: string) => owner.begin(async (tx) => {
  const [old] = await tx`select level, stopped from holds where kind = ${kind} and about = ${about} for update`, same = old?.level === "none" && h.level === "none"; if (old && !same) await lift(tx, kind, about);
  const list = h.level !== "none" || same ? [] : kind === "company" ? await tx`update workspaces set held = true where org_id = ${about}::uuid returning id, name` : await alone(about), stopped = same ? old.stopped : await stop(tx, list.map((w) => w.id));
  if (kind === "person" && h.level === "none") await tx`delete from auth.session where "userId" = ${about}`;
  await tx`insert into holds (kind, about, level, reason, until, stopped, made_by) values (${kind}, ${about}, ${h.level}, ${h.reason}, ${h.until}, ${tx.json(stopped)}, ${by}) on conflict (kind, about) do update set level = excluded.level, reason = excluded.reason, until = excluded.until, stopped = excluded.stopped, made_by = excluded.made_by, created_at = now()`;
  return list.map((w) => w.name as string);
});
export const release = (kind: "person" | "company", about: string) => owner.begin((tx) => lift(tx, kind, about));
export async function endHolds() {
  for (const h of await owner`select kind, about from holds where until <= now()`) { if (await release(h.kind, h.about)) await note("owner", `${h.kind}.hold_ended`, { detail: { name: (h.kind === "company" ? await owner`select name from orgs where id = ${h.about}::uuid` : await owner`select email as name from auth."user" where id = ${h.about}`)[0]?.name } }); }
}
cron("holds", "* * * * *", endHolds);
