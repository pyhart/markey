import { allow, clientIp } from "./limit.ts";
import { type Hold, holdsOn, saidHold } from "./holds.ts";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Permission } from "../../shared/permissions.ts";
import { ALL_PERMISSIONS } from "../../shared/permissions.ts";
import { auth } from "../auth.ts";
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { limit, mustDo } from "./platform.ts";
import { sha256 } from "./vault.ts";

export type Actor = { type: "user" | "api_key" | "ai" | "automation" | "system"; id: string | null; name?: string };
export type Env = { Variables: { user: { id: string; name: string; email: string }; ws: string; perms: Set<string>; actor: Actor; tz: string } };
export type Ctx = Context<Env>;
export const fail = (status: 400 | 401 | 402 | 403 | 404 | 409 | 422 | 429 | 502, message: string): never => { throw new HTTPException(status, { message }); };
export const ip = (c: Context): string | null => clientIp(c) || null;

export const requireUser: MiddlewareHandler<Env> = async (c, next) => {
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!s) fail(401, "Sign in to continue");
  c.set("user", s!.user as any); c.set("actor", { type: "user", id: s!.user.id, name: s!.user.name });
  if (!reads(c)) obey(c, (await owner`select ${holdsOn(s!.user.id, null)} as holds`)[0].holds);
  await next();
};
/** Works out who is calling and which workspace they may touch. Accepts a session cookie or an API key. */
export const requireWorkspace: MiddlewareHandler<Env> = async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer (mk_\S+)$/)?.[1];
  if (bearer) {
    const [k] = await owner`update api_keys set last_used_at = now() where key_hash = ${sha256(bearer)} and revoked_at is null and exists (select 1 from workspaces w where w.id = workspace_id and w.deleted_at is null) and not exists (select 1 from blocked_users b where b.user_id = created_by) returning id, workspace_id, permissions, name, created_by, client_id, (select timezone from workspaces w where w.id = workspace_id) as timezone, ${holdsOn(owner`created_by`, owner`(select org_id from workspaces w where w.id = workspace_id)`)} as holds`;
    if (!k) fail(401, "This API key is not valid"); obey(c, k!.holds);
    if (!allow(`key:${k!.id}`, limit("key"), 60_000)) fail(429, `This key made more than ${limit("key")} calls in a minute. Wait a moment.`);
    c.set("ws", k!.workspace_id); c.set("tz", k!.timezone); const now = k!.client_id ? await workspaceAccess(k!.created_by, k!.workspace_id) : null; if (k!.client_id && !now) fail(401, "The person who allowed this app has left the workspace"); c.set("perms", new Set((k!.permissions as string[]).filter((p) => !now || now.permissions.has(p)))); c.set("actor", { type: "api_key", id: k!.id, name: k!.name }); c.set("user", { id: k!.created_by, name: k!.name, email: "" });
    return next();
  }
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!s) fail(401, "Sign in to continue");
  const id = c.req.header("x-workspace-id") ?? c.req.query("workspace") ?? "";
  if (!z.string().uuid().safeParse(id).success) fail(400, "Choose a workspace");
  const access = await look(s!.user.id, id);
  if (!access) fail(403, "You do not have access to this workspace"); const must = mustDo(s!.user); if (must) fail(403, must === "confirm" ? "Confirm your email address first" : "Turn on two-step sign-in first"); obey(c, access!.holds);
  c.set("user", s!.user as any); c.set("actor", { type: "user", id: s!.user.id, name: s!.user.name });
  c.set("ws", id); c.set("perms", access!.permissions); c.set("tz", access!.timezone);
  await next();
};
const reads = (c: Context) => c.req.method === "GET" || c.req.method === "HEAD" || /\/(notifications\/read|notices\/[\w-]+\/read)$/.test(c.req.path);
/** Whoever is on hold gets the reason. Whoever may only look cannot change anything. */
const obey = (c: Context, holds: Hold[] | null) => { const h = holds?.[0]; if (h && (h.level === "none" || !reads(c))) fail(403, saidHold(h)); };
export const workspaceAccess = async (userId: string, ws: string) => { const a = await look(userId, ws); return a?.holds?.some((h) => h.kind === "company" && h.level === "none") ? null : a; };
async function look(userId: string, ws: string) {
  const [r] = await owner`
    select w.timezone, om.role as org_role, r.permissions, ${holdsOn(userId, owner`w.org_id`)} as holds from workspaces w
    left join org_members om on om.org_id = w.org_id and om.user_id = ${userId}
    left join workspace_members m on m.workspace_id = w.id and m.user_id = ${userId}
    left join roles r on r.id = m.role_id where w.id = ${ws} and w.deleted_at is null`;
  if (!r) return null;
  if (r.org_role === "owner" || r.org_role === "admin") return { timezone: r.timezone as string, holds: r.holds as Hold[] | null, permissions: new Set<string>(ALL_PERMISSIONS) };
  return r.permissions ? { timezone: r.timezone as string, holds: r.holds as Hold[] | null, permissions: new Set<string>(r.permissions) } : null;
}
export const can = (p: Permission): MiddlewareHandler<Env> => async (c, next) => { need(c, p); await next(); };
export const need = (c: Ctx, p: Permission) => { if (!c.get("perms").has(p)) fail(403, `Your role does not include "${p.replace(".", ": ").replace("_", " ")}"`); };
export const db = <T>(c: Ctx, fn: (tx: Tx) => Promise<T>) => inWorkspace(c.get("ws"), fn);
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  const r = schema.safeParse(await c.req.json().catch(() => ({})));
  if (!r.success) { const i = r.error.issues[0]; fail(422, `${i.path.join(".") || "Request"}: ${i.message}`); }
  return r.data as any;
}
export const uuid = z.string().uuid();
export const id = (c: Ctx, k = "id") => { const v = c.req.param(k) ?? ""; if (!uuid.safeParse(v).success) fail(404, "Not found"); return v; };
export const found = <T>(row: T | undefined, what = "Item"): T => { if (!row) fail(404, `${what} not found`); return row as T; };

export const audit = (tx: Tx, actor: Actor, action: string, target?: { type: string; id: string }, detail: object = {}, addr?: string | null) =>
  tx`insert into audit_log (actor_type, actor_id, action, target_type, target_id, detail, ip) values (${actor.type}, ${actor.id}, ${action}, ${target?.type ?? null}, ${target?.id ?? null}, ${tx.json(detail as any)}, ${addr ?? null})`;

export type EventInput = { type: string; contactId?: string | null; campaignId?: string | null; subject?: { type: string; id: string }; actor?: string | null; data?: object; depth?: number };
/** Records something that happened, in the caller's transaction. Never emit outside one. */
export const emit = (tx: Tx, e: EventInput) =>
  tx`insert into events (type, contact_id, campaign_id, subject_type, subject_id, actor, data, depth) values (${e.type}, ${e.contactId ?? null}, ${e.campaignId ?? null}, ${e.subject?.type ?? null}, ${e.subject?.id ?? null}, ${e.actor ?? null}, ${tx.json((e.data ?? {}) as any)}, ${e.depth ?? 0})`;
export const notify = async (tx: Tx, userIds: (string | null | undefined)[], n: { kind: string; title: string; body?: string; link?: string }) => {
  for (const u of new Set(userIds.filter(Boolean) as string[])) await tx`insert into notifications (user_id, kind, title, body, link) values (${u}, ${n.kind}, ${n.title}, ${n.body ?? null}, ${n.link ?? null})`;
};
/** Members of the workspace who hold a permission, for approvals and alerts. */
export async function usersWith(ws: string, p: Permission): Promise<string[]> {
  return (await owner`select m.user_id from workspace_members m join roles r on r.id = m.role_id where m.workspace_id = ${ws} and ${p} = any(r.permissions)
    union select om.user_id from org_members om join workspaces w on w.org_id = om.org_id where w.id = ${ws} and om.role in ('owner','admin')`).map((r) => r.user_id);
}
/** Keeps only the listed keys that were actually sent, for partial updates. */
export const pick = (o: any, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
