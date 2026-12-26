// People and logs for the owner of the platform. Shows accounts and what went wrong, never what customers write or whom they know.
import { statfs } from "node:fs/promises";
import { freemem, totalmem } from "node:os";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { owner } from "../db/client.ts";
import { env, site } from "../env.ts";
import { body, type Ctx, type Env, fail, found, id, ip, requireUser } from "../lib/http.ts";
import { hide, note } from "../lib/log.ts";
import { dropFiles } from "../lib/media.ts";
import { isOwner, setting } from "../lib/platform.ts";
import { gift } from "./credits.ts";

const only: MiddlewareHandler<Env> = async (c, next) => { if (!isOwner(c.get("user") as any)) fail(403, "Only the owner of the platform can do this"); await next(); };
const PAGE = 50, soon = () => new Date(Date.now() + 60_000).toISOString();
/** To the microsecond, so a page starts exactly where the last one ended. */
const exact = (at: any) => owner`to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cut`;
const did = (c: Ctx, action: string, who: { id: string; email: string } | null, detail: object = {}, ws?: string) => note("owner", action, { user: c.get("user").id, ws, ip: ip(c), detail: { ...(who ? { about: who.id, email: who.email } : {}), ...detail } });
/** Workspaces of the companies this person owns, where nobody else could take over the work. */
const alone = (user: string) => owner`select w.id, w.name, w.org_id from workspaces w join org_members m on m.org_id = w.org_id and m.user_id = ${user} and m.role = 'owner'
  where not exists (select 1 from org_members o where o.org_id = w.org_id and o.user_id <> ${user} and o.role in ('owner','admin') and not exists (select 1 from blocked_users b where b.user_id = o.user_id))`;
const person = async (c: Ctx) => found((await owner`select id, name, email, "emailVerified" from auth."user" where id = ${c.req.param("id")!}`)[0] as any, "Person");
/** The owner cannot lock themselves out. */
const other = async (c: Ctx) => { const p = await person(c); if (p.id === c.get("user").id || isOwner(p)) fail(409, "This person runs the platform"); return p; };
const credits = (ws: any) => owner`coalesce((select sum(total - used) from credit_lots l where l.workspace_id = ${ws} and (ends_at is null or ends_at > now())), 0)::int`;
const lastSeen = owner`greatest((select max(s."updatedAt") from auth.session s where s."userId" = u.id), (select max(l.last_at) from platform_log l where l.user_id = u.id and l.action = 'account.signed_in'))`;

/** Things that failed in workspaces. Only the kind and the reason, with addresses and numbers taken out. */
const failures = (before: string) => owner`select * from (
  select 'post' as what, t.workspace_id, t.error, coalesce(t.claimed_at, p.scheduled_at, p.updated_at) as at, k.provider from post_targets t join posts p on p.id = t.post_id join connections k on k.id = t.connection_id where t.status = 'failed'
  union all select 'message', workspace_id, error, created_at, null from messages where status = 'failed'
  union all select 'email', workspace_id, reason, coalesce(sent_at, created_at), null from email_messages where status = 'failed'
  union all select 'automation', workspace_id, error, coalesce(finished_at, created_at), null from runs where status = 'failed'
  union all select 'video', workspace_id, error, created_at, null from videos where status = 'failed'
  union all select 'clip', workspace_id, error, created_at, null from clips where status = 'failed'
  union all select 'plan', workspace_id, error, created_at, null from plans where status = 'failed'
  union all select 'website_check', workspace_id, error, coalesce(finished_at, created_at), null from audits where status = 'failed'
  union all select 'ad', workspace_id, error, created_at, null from ad_changes where status = 'failed'
  union all select 'webhook', workspace_id, error, created_at, null from webhook_deliveries where status = 'failed'
  union all select 'connection', workspace_id, last_error, coalesce(last_checked_at, created_at), provider from connections where enabled and status <> 'connected') x where at < ${before}::text::timestamptz and at > now() - interval '90 days'`;

export const ownerPanel = new Hono<Env>().use(requireUser)
  .get("/people", only, async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 100), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`, show = c.req.query("show") ?? "", page = Math.min(10_000, Math.max(0, Number(c.req.query("page")) || 0));
    const where = owner`where (${q} = '' or u.name ilike ${like} or u.email ilike ${like}) ${show === "blocked" ? owner`and b.user_id is not null` : show === "unconfirmed" ? owner`and not u."emailVerified"` : owner``}`;
    const [{ n }] = await owner`select count(*)::int as n from auth."user" u left join blocked_users b on b.user_id = u.id ${where}`;
    const rows = await owner`select u.id, u.name, u.email, u."emailVerified" as confirmed, u."createdAt" as created_at, b.user_id is not null as blocked, ${lastSeen} as seen_at,
      (select count(distinct w.id) from workspaces w left join org_members o on o.org_id = w.org_id and o.user_id = u.id and o.role in ('owner','admin') left join workspace_members m on m.workspace_id = w.id and m.user_id = u.id where w.deleted_at is null and (o.user_id is not null or m.user_id is not null))::int as workspaces,
      coalesce((select sum(${credits(owner`w.id`)}) from workspaces w join org_members o on o.org_id = w.org_id and o.user_id = u.id and o.role = 'owner' where w.deleted_at is null), 0)::int as credits
      from auth."user" u left join blocked_users b on b.user_id = u.id ${where} order by u."createdAt" desc, u.id limit ${PAGE} offset ${page * PAGE}`;
    return c.json({ total: n, page, pages: Math.ceil(n / PAGE), rows: rows.map((r) => ({ ...r, owner: isOwner({ id: r.id, email: r.email, emailVerified: r.confirmed }) })) });
  })
  .get("/people/:id", only, async (c) => {
    const p = await person(c);
    const [u] = await owner`select u.id, u.name, u.email, u."emailVerified" as confirmed, u."twoFactorEnabled" as two_factor, u."createdAt" as created_at, b.created_at as blocked_at, ${lastSeen} as seen_at from auth."user" u left join blocked_users b on b.user_id = u.id where u.id = ${p.id}`;
    const workspaces = await owner`select w.id, w.name, coalesce(o.role, 'member') as role, r.name as role_name, w.created_at, ${credits(owner`w.id`)} as credits from workspaces w left join org_members o on o.org_id = w.org_id and o.user_id = ${p.id} and o.role in ('owner','admin') left join workspace_members m on m.workspace_id = w.id and m.user_id = ${p.id} left join roles r on r.id = m.role_id where w.deleted_at is null and (o.user_id is not null or m.user_id is not null) order by w.name`;
    const devices = await owner`select "ipAddress" as ip, "userAgent" as agent, "updatedAt" as at from auth.session where "userId" = ${p.id} and "expiresAt" > now() order by "updatedAt" desc limit 20`;
    return c.json({ ...u, owner: isOwner(p), workspaces, devices, goes: (await alone(p.id)).map((w) => w.name) });
  })
  .post("/people/:id/sign-out", only, async (c) => { const p = await person(c), r = await owner`delete from auth.session where "userId" = ${p.id}`; await did(c, "person.signed_out", p); return c.json({ devices: r.count }); })
  .post("/people/:id/block", only, async (c) => {
    const p = await other(c);
    const stopped = await owner.begin(async (tx) => {
      const [b] = await tx`insert into blocked_users (user_id, blocked_by) values (${p.id}, ${c.get("user").id}) on conflict do nothing returning user_id`; if (!b) return [];
      await tx`delete from auth.session where "userId" = ${p.id}`; const list = await alone(p.id), ws = list.map((w) => w.id as string);
      // What was planned goes back to a draft, so nothing leaves on its own while nobody can sign in, and nothing is lost.
      if (ws.length) {
        await tx`update posts set status = 'draft' where workspace_id = any(${ws}) and status in ('scheduled','awaiting_approval')`; await tx`update approvals set status = 'expired' where workspace_id = any(${ws}) and status = 'pending'`;
        await tx`update email_campaigns set status = case when status = 'scheduled' then 'draft' else 'paused' end, pause_reason = 'Stopped by the platform' where workspace_id = any(${ws}) and status in ('sending','scheduled')`;
        for (const t of ["workflows", "autopilots", "comment_rules"]) await tx`update ${tx(t)} set enabled = false where workspace_id = any(${ws}) and enabled`;
        await tx`update runs set status = 'cancelled', finished_at = now() where workspace_id = any(${ws}) and status in ('queued','running','waiting')`;
      } return list.map((w) => w.name as string);
    });
    await did(c, "person.blocked", p, stopped.length ? { workspaces: stopped } : {}); return c.json({ stopped });
  })
  .post("/people/:id/unblock", only, async (c) => { const p = await person(c), r = await owner`delete from blocked_users where user_id = ${p.id}`; if (r.count) await did(c, "person.unblocked", p); return c.json({ ok: true }); })
  .post("/people/:id/delete", only, async (c) => {
    const p = await other(c), b = await body(c, z.object({ email: z.string() })); if (b.email.trim().toLowerCase() !== p.email.toLowerCase()) fail(422, "The email address does not match");
    const gone: string[] = [], names: string[] = [];
    await owner.begin(async (tx) => {
      for (const o of await tx`select o.id from orgs o join org_members m on m.org_id = o.id where m.user_id = ${p.id} and m.role = 'owner' and not exists (select 1 from org_members x where x.org_id = o.id and x.role = 'owner' and x.user_id <> ${p.id}) for update of o`) {
        // Colleagues keep their work: the one who has been there longest takes over, admins first.
        const [heir] = await tx`select x.user_id from (select user_id, role = 'admin' as admin, created_at from org_members where org_id = ${o.id} union all select m.user_id, false, m.created_at from workspace_members m join workspaces w on w.id = m.workspace_id where w.org_id = ${o.id}) x join auth."user" u on u.id = x.user_id where x.user_id <> ${p.id} and not exists (select 1 from blocked_users b where b.user_id = x.user_id) order by admin desc, created_at limit 1`;
        if (heir) { await tx`insert into org_members (org_id, user_id, role) values (${o.id}, ${heir.user_id}, 'owner') on conflict (org_id, user_id) do update set role = 'owner'`; continue; }
        const ws = await tx`select w.id, w.name, exists (select 1 from credit_orders k where k.workspace_id = w.id and k.kind = 'plan' and k.status = 'active') as plan from workspaces w where w.org_id = ${o.id}`;
        for (const w of ws) { if (w.plan) fail(409, `${w.name} still pays for a plan every month. Stop the plan in Stripe first.`); gone.push(w.id); names.push(w.name); }
        await tx`delete from orgs where id = ${o.id}`;
      }
      await tx`update api_keys set revoked_at = now() where created_by = ${p.id} and revoked_at is null`;
      for (const t of ["org_members", "workspace_members", "notifications", "blocked_users", "oauth_codes"]) await tx`delete from ${tx(t)} where user_id = ${p.id}`;
      await tx`delete from auth.session where "userId" = ${p.id}`; await tx`delete from auth.account where "userId" = ${p.id}`; await tx`delete from auth."twoFactor" where "userId" = ${p.id}`; await tx`delete from auth."user" where id = ${p.id}`;
    });
    for (const w of gone) await dropFiles(w).catch((e) => console.error("[files]", e.message));
    await did(c, "person.deleted", p, names.length ? { workspaces: names } : {}); return c.json({ workspaces: names });
  })
  .get("/workspaces", only, async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 100), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`, page = Math.min(10_000, Math.max(0, Number(c.req.query("page")) || 0)), where = owner`where w.deleted_at is null and (${q} = '' or w.name ilike ${like} or o.name ilike ${like})`;
    const [{ n }] = await owner`select count(*)::int as n from workspaces w join orgs o on o.id = w.org_id ${where}`;
    const rows = await owner`select w.id, w.name, o.name as company, w.created_at, ${credits(owner`w.id`)} as credits, (select count(*) from connections k where k.workspace_id = w.id)::int as accounts,
      (select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'email', u.email) order by u.name) from auth."user" u where u.id in (select user_id from org_members where org_id = o.id and role in ('owner','admin') union select user_id from workspace_members where workspace_id = w.id)) as people
      from workspaces w join orgs o on o.id = w.org_id ${where} order by w.created_at desc, w.id limit ${PAGE} offset ${page * PAGE}`;
    return c.json({ total: n, page, pages: Math.ceil(n / PAGE), rows: rows.map((r) => ({ ...r, people: r.people ?? [] })) });
  })
  .post("/workspaces/:id/credits", only, async (c) => {
    const ws = id(c), b = await body(c, z.object({ credits: z.number().int().min(1).max(100_000) })); found((await owner`select id from workspaces where id = ${ws} and deleted_at is null`)[0], "Workspace");
    await gift(ws, b.credits, c.get("actor")); return c.json({ ok: true });
  })
  .get("/logs", only, async (c) => {
    const kind = c.req.query("kind") ?? "", t = c.req.query("before") ?? "", before = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(t) && !Number.isNaN(+new Date(t)) ? t : soon();
    const mine = kind === "failed" ? [] : await owner`select 'l' || l.id as id, l.kind, l.action, l.detail, l.times, l.ip, l.last_at as at, ${exact(owner`l.last_at`)}, l.workspace_id, l.user_id from platform_log l where l.last_at < ${before}::text::timestamptz ${["account", "owner", "error"].includes(kind) ? owner`and l.kind = ${kind}` : owner``} order by l.last_at desc limit ${PAGE}`;
    const theirs = kind === "failed" || !kind ? await owner`select f.*, ${exact(owner`f.at`)} from (${failures(before)}) f order by at desc limit ${PAGE}` : [];
    const all: any[] = [...mine, ...theirs.map((f, i) => ({ id: `f${+f.at}-${i}`, kind: "failed", action: `failed.${f.what}`, detail: { text: hide(f.error ?? ""), provider: f.provider }, times: 1, at: f.at, cut: f.cut, workspace_id: f.workspace_id }))].sort((a, b) => (a.cut < b.cut ? 1 : a.cut > b.cut ? -1 : 0)).slice(0, PAGE);
    const users = new Map((await owner`select id, name, email from auth."user" where id = any(${[...new Set(all.map((r) => r.user_id).filter(Boolean))]})`).map((u) => [u.id, u])), spaces = new Map((await owner`select id, name from workspaces where id = any(${[...new Set(all.map((r) => r.workspace_id).filter(Boolean))]}::uuid[])`).map((w) => [w.id, w.name]));
    return c.json({ rows: all.map(({ user_id, workspace_id, ...r }) => ({ ...r, who: users.get(user_id)?.name ?? null, email: r.detail.email ?? users.get(user_id)?.email ?? null, workspace: spaces.get(workspace_id) ?? null })), more: all.length === PAGE });
  })
  .get("/health", only, async (c) => {
    const t = performance.now(), [d] = await owner`select pg_database_size(current_database())::float8 as size, current_setting('server_version') as version`, ms = Math.round(performance.now() - t), disk = await statfs(".").catch(() => null);
    const [n] = await owner`select (select count(*) from posts where status = 'scheduled' and scheduled_at < now() - interval '5 minutes')::int as late, (select coalesce(sum(times), 0) from platform_log where kind = 'error' and last_at > now() - interval '1 day')::int as errors, (select count(*) from (${failures(soon())}) y where at > now() - interval '1 day')::int as failed`;
    const web = site ? await fetch(`${site.url}/health`, { signal: AbortSignal.timeout(8000), redirect: "manual" }).then((r) => r.ok, () => false) : null;
    return c.json({ up: Math.round(process.uptime()), node: process.versions.node, memory: { used: totalmem() - freemem(), total: totalmem() }, disk: disk ? { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize } : null, database: { ms, size: d.size, version: String(d.version).split(" ")[0] }, website: site ? { url: site.url, ok: web } : null, tunnel: !!env.TUNNEL, mail: !!setting("mail") || !/127\.0\.0\.1|localhost/.test(env.SYSTEM_SMTP_URL), ...n });
  });
