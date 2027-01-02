import { Hono } from "hono";
import { holdsOn, saidHold } from "../lib/holds.ts";
import { inviteToken, inviteUrl } from "../lib/developer.ts";
import { gift } from "./credits.ts";
import { z } from "zod";
import { ALL_PERMISSIONS, SYSTEM_ROLES } from "../../shared/permissions.ts";
import { owner, inWorkspace } from "../db/client.ts";
import { env } from "../env.ts";
import { type Env, audit, body, can, db, fail, found, id, ip, need, pick, requireUser, requireWorkspace, uuid } from "../lib/http.ts";
import { limit, mustDo } from "../lib/platform.ts";
import { systemMail } from "../lib/mail.ts";
import { newWorkspaceKey, sha256, token } from "../lib/vault.ts";

export const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "is not a known time zone");

export async function createWorkspace(orgId: string, name: string, timezone: string) {
  const ws = crypto.randomUUID();
  await owner`insert into workspaces (id, org_id, name, timezone, data_key) values (${ws}, ${orgId}, ${name}, ${timezone}, ${newWorkspaceKey(ws)})`;
  await inWorkspace(ws, async (tx) => {
    for (const [key, r] of Object.entries(SYSTEM_ROLES)) await tx`insert into roles (name, system_key, permissions) values (${r.name}, ${key}, ${r.permissions})`;
    const [p] = await tx`insert into pipelines (name) values ('Sales') returning id`;
    const stages: [string, number, string][] = [["New", 10, "open"], ["Qualified", 25, "open"], ["Proposal", 50, "open"], ["Negotiation", 75, "open"], ["Won", 100, "won"], ["Lost", 0, "lost"]];
    for (const [i, [n, prob, kind]] of stages.entries()) await tx`insert into stages (pipeline_id, name, position, probability, kind) values (${p.id}, ${n}, ${i}, ${prob}, ${kind})`;
    for (const [t, pts, cap] of [["email.opened", 1, 3], ["email.clicked", 5, 15], ["form.submitted", 15, null], ["page.viewed", 1, 10], ["message.received", 10, 20], ["booking.created", 25, null], ["email.unsubscribed", -20, null]] as const) await tx`insert into score_rules (event_type, points, max_per_day) values (${t}, ${pts}, ${cap})`;
  });
  return ws;
}

/** Account level: which companies and workspaces the signed-in person has. */
export const account = new Hono<Env>().use(requireUser)
  .get("/", async (c) => {
    const u = c.get("user").id;
    const orgs = await owner`select o.id, o.name, m.role from orgs o join org_members m on m.org_id = o.id where m.user_id = ${u} order by o.name`;
    const workspaces = await owner`select distinct w.id, w.name, w.org_id, w.timezone, o.name as org_name, ${holdsOn(null, owner`w.org_id`)}->0 as hold from workspaces w join orgs o on o.id = w.org_id
      left join org_members om on om.org_id = w.org_id and om.user_id = ${u} and om.role in ('owner','admin')
      left join workspace_members m on m.workspace_id = w.id and m.user_id = ${u} where w.deleted_at is null and (om.user_id is not null or m.user_id is not null) order by w.name`;
    const [{ hold }] = await owner`select ${holdsOn(u, null)}->0 as hold`, notices = await owner`select n.id, n.body, n.created_at from notices n where (n.user_id = ${u} or (n.user_id is null and n.org_id is null and n.created_at > (select "createdAt" from auth."user" where id = ${u})) or n.org_id in (select org_id from org_members where user_id = ${u})) and not exists (select 1 from notice_reads r where r.notice_id = n.id and r.user_id = ${u}) order by n.created_at limit 10`;
    const [ask] = await owner`select status from join_requests where user_id = ${u}`; return c.json({ user: c.get("user"), orgs, workspaces, hold, notices, request: ask?.status ?? null, must: mustDo(c.get("user")), password: limit("password") });
  })
  .post("/notices/:id/read", async (c) => { await owner`insert into notice_reads (notice_id, user_id) select id, ${c.get("user").id} from notices where id = ${id(c)} on conflict do nothing`; return c.json({ ok: true }); })
  .post("/orgs", async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), workspace: z.string().trim().min(1).max(80), timezone: tz }));
    if ((await owner`select 1 from join_requests where user_id = ${c.get("user").id}`).length) fail(403, "Your request to join has not been accepted yet");
    const [o] = await owner`insert into orgs (name, created_by) values (${b.name}, ${c.get("user").id}) returning id`;
    await owner`insert into org_members (org_id, user_id, role) values (${o.id}, ${c.get("user").id}, 'owner')`;
    return c.json({ workspaceId: await createWorkspace(o.id, b.workspace, b.timezone) });
  })
  .post("/orgs/:id/workspaces", async (c) => {
    const org = id(c), [m] = await owner`select role from org_members where org_id = ${org} and user_id = ${c.get("user").id}`;
    if (!m || m.role === "member") fail(403, "Only company owners and admins can add workspaces"); const [{ hold }] = await owner`select ${holdsOn(null, org)}->0 as hold`; if (hold) fail(403, saidHold(hold));
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), timezone: tz }));
    return c.json({ workspaceId: await createWorkspace(org, b.name, b.timezone) });
  })
  .get("/invites/:token", async (c) => {
    const [n] = await owner`select i.email, coalesce(o.name, i.company) as company, i.org_id is null as fresh from org_invites i left join orgs o on o.id = i.org_id where token_hash = ${sha256(c.req.param("token"))} and accepted_at is null and expires_at > now()`; if (n) return c.json(n);
    const [i] = await owner`select i.email, w.name as workspace from invites i join workspaces w on w.id = i.workspace_id where token_hash = ${sha256(c.req.param("token"))} and accepted_at is null and expires_at > now()`;
    return c.json(found(i, "Invitation"));
  })
  .post("/invites/:token", async (c) => {
    const u = c.get("user"), [n] = await owner`select * from org_invites where token_hash = ${sha256(c.req.param("token"))} and accepted_at is null and expires_at > now()`;
    if (n) {
      if (n.email.toLowerCase() !== u.email.toLowerCase()) fail(403, `This invitation is for ${n.email}. Sign in with that address.`);
      const b = await body(c, z.object({ name: z.string().trim().max(80).default(""), timezone: tz.default("UTC") })), name = b.name || n.company;
      const org = await owner.begin(async (tx) => {
        if (!(await tx`update org_invites set accepted_at = now() where id = ${n.id} and accepted_at is null returning id`).length) fail(409, "This invitation was already used"); await tx`delete from join_requests where user_id = ${u.id}`;
        const o = n.org_id ?? (await tx`insert into orgs (name, created_by) values (${name}, ${u.id}) returning id`)[0].id; if (!n.org_id) await tx`update org_invites set org_id = ${o} where id = ${n.id}`;
        await tx`insert into org_members (org_id, user_id, role) values (${o}, ${u.id}, ${n.role}) on conflict (org_id, user_id) do update set role = case when org_members.role = 'owner' then 'owner' else excluded.role end`; return o as string;
      });
      let ws = n.org_id && (await owner`select id from workspaces where org_id = ${org} and deleted_at is null order by created_at limit 1`)[0]?.id; if (!ws) { ws = await createWorkspace(org, name || "Main", b.timezone); if (n.credits) await gift(ws, n.credits, { type: "system", id: "platform", name: "Platform" } as any); }
      return c.json({ workspaceId: ws });
    }
    const [i] = await owner`select i.*, w.org_id from invites i join workspaces w on w.id = i.workspace_id where token_hash = ${sha256(c.req.param("token"))} and accepted_at is null and expires_at > now()`;
    found(i, "Invitation");
    if (i.email.toLowerCase() !== u.email.toLowerCase()) fail(403, `This invitation is for ${i.email}. Sign in with that address.`);
    await owner.begin(async (tx) => {
      const [won] = await tx`update invites set accepted_at = now() where id = ${i.id} and accepted_at is null returning id`;
      if (!won) fail(409, "This invitation was already used"); await tx`delete from join_requests where user_id = ${u.id}`;
      await tx`insert into org_members (org_id, user_id, role) values (${i.org_id}, ${u.id}, 'member') on conflict do nothing`;
      await tx`insert into workspace_members (workspace_id, user_id, role_id) values (${i.workspace_id}, ${u.id}, ${i.role_id}) on conflict (workspace_id, user_id) do update set role_id = excluded.role_id`;
    });
    return c.json({ workspaceId: i.workspace_id });
  });

export const people = (ws: string) => owner`
  select u.id, u.name, u.email, u.image, m.role_id, om.role as org_role from auth."user" u join workspaces w on w.id = ${ws}
  left join workspace_members m on m.workspace_id = w.id and m.user_id = u.id left join org_members om on om.org_id = w.org_id and om.user_id = u.id
  where m.user_id is not null or om.role in ('owner','admin') order by u.name`;

/** Nobody can hand out a permission they do not hold themselves. */
const noEscalation = (c: any, perms: string[]) => { const mine = c.get("perms"); const extra = perms.find((p) => !mine.has(p)); if (extra) fail(403, `You cannot grant "${extra}" because your own role does not include it`); };

export const workspace = new Hono<Env>().use(requireWorkspace)
  .get("/", async (c) => {
    const [w] = await owner`select w.id, w.name, w.timezone, w.settings, w.org_id, o.name as org_name from workspaces w join orgs o on o.id = w.org_id where w.id = ${c.get("ws")}`;
    return c.json({ ...w, permissions: [...c.get("perms")], members: (await people(c.get("ws"))).map(({ id, name, image, email }) => ({ id, name, image, email })) });
  })
  .patch("/", can("workspace.settings"), async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(80).optional(), timezone: tz.optional(), settings: z.record(z.string(), z.any()).optional() }));
    if (b.name || b.timezone) await owner`update workspaces set ${owner(pick(b, ["name", "timezone"]))} where id = ${c.get("ws")}`;
    if (b.settings) await owner`update workspaces set settings = settings || ${owner.json(b.settings)} where id = ${c.get("ws")}`;
    await db(c, (tx) => audit(tx, c.get("actor"), "workspace.updated", undefined, { fields: Object.keys({ ...b, ...b.settings }) }, ip(c)));
    return c.json({ ok: true });
  })
  .get("/members", can("workspace.members"), async (c) => c.json({ members: await people(c.get("ws")), invites: await db(c, (tx) => tx`select id, email, role_id, expires_at from invites where accepted_at is null and expires_at > now() order by created_at desc`) }))
  // Shows the link again and gives it another week.
  .post("/invites/:id/link", can("workspace.members"), async (c) => { const i = id(c); found((await db(c, (tx) => tx`update invites set token_hash = ${sha256(inviteToken(i))}, expires_at = now() + interval '7 days' where id = ${i} and accepted_at is null returning id`))[0], "Invitation"); return c.json({ url: inviteUrl(i) }); })
  .post("/invites", can("workspace.members"), async (c) => {
    const b = await body(c, z.object({ email: z.string().email(), roleId: uuid })), iid = crypto.randomUUID(), t = inviteToken(iid);
    const r = await db(c, async (tx) => {
      const role = found((await tx`select * from roles where id = ${b.roleId}`)[0], "Role"); noEscalation(c, role.permissions);
      await tx`delete from invites where lower(email) = lower(${b.email}) and accepted_at is null`;
      await tx`insert into invites (id, email, role_id, token_hash, invited_by, expires_at) values (${iid}, ${b.email}, ${b.roleId}, ${sha256(t)}, ${c.get("user").id}, now() + interval '7 days')`;
      await audit(tx, c.get("actor"), "member.invited", undefined, { email: b.email, role: role.name }, ip(c)); return role;
    });
    const url = `${env.APP_URL}/invite/${t}`, [w] = await owner`select name from workspaces where id = ${c.get("ws")}`;
    const sent = await systemMail(b.email, `Join ${w.name}`, [`${c.get("user").name} invited you to ${w.name} as ${r.name}.`, "The invitation works for 7 days."], { label: "Join workspace", url }).then(() => true, (e) => { console.error("[mail]", e.message); return false; });
    return c.json({ ok: true, url, sent });
  })
  .delete("/invites/:id", can("workspace.members"), async (c) => { await db(c, (tx) => tx`delete from invites where id = ${id(c)}`); return c.json({ ok: true }); })
  .patch("/members/:userId", can("workspace.members"), async (c) => {
    const b = await body(c, z.object({ roleId: uuid })), u = c.req.param("userId");
    await db(c, async (tx) => {
      const role = found((await tx`select * from roles where id = ${b.roleId}`)[0], "Role"); noEscalation(c, role.permissions);
      const [cur] = await tx`select r.permissions from workspace_members m join roles r on r.id = m.role_id where m.user_id = ${u}`; found(cur, "Member"); noEscalation(c, cur.permissions);
      await tx`update workspace_members set role_id = ${b.roleId} where user_id = ${u}`;
      await audit(tx, c.get("actor"), "member.role_changed", { type: "user", id: u }, { role: role.name }, ip(c));
    });
    return c.json({ ok: true });
  })
  .delete("/members/:userId", can("workspace.members"), async (c) => {
    const u = c.req.param("userId");
    await db(c, async (tx) => { await tx`delete from workspace_members where user_id = ${u}`; await tx`update api_keys set revoked_at = now() where created_by = ${u} and revoked_at is null`; await audit(tx, c.get("actor"), "member.removed", { type: "user", id: u }, {}, ip(c)); });
    return c.json({ ok: true });
  })
  .get("/roles", async (c) => c.json(await db(c, (tx) => tx`select r.*, (select count(*) from workspace_members m where m.role_id = r.id) as members from roles r order by system_key is null, name`)))
  .post("/roles", can("workspace.roles"), async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(40), permissions: z.array(z.enum(ALL_PERMISSIONS as any)) })); noEscalation(c, b.permissions as string[]);
    return c.json(await db(c, async (tx) => { const [r] = await tx`insert into roles (name, permissions) values (${b.name}, ${b.permissions as string[]}) returning *`; await audit(tx, c.get("actor"), "role.created", { type: "role", id: r.id }, { name: b.name }, ip(c)); return r; }));
  })
  .put("/roles/:id", can("workspace.roles"), async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(40), permissions: z.array(z.enum(ALL_PERMISSIONS as any)) })); noEscalation(c, b.permissions as string[]);
    return c.json(await db(c, async (tx) => {
      const [r] = await tx`update roles set name = ${b.name}, permissions = ${b.permissions as string[]} where id = ${id(c)} and system_key is distinct from 'admin' returning *`;
      if (!r) fail(409, "The Admin role cannot be changed");
      await audit(tx, c.get("actor"), "role.updated", { type: "role", id: r.id }, { permissions: b.permissions }, ip(c)); return r;
    }));
  })
  .delete("/roles/:id", can("workspace.roles"), async (c) => {
    await db(c, async (tx) => { const [u] = await tx`select count(*) as n from workspace_members where role_id = ${id(c)}`; if (u.n) fail(409, "Move the people in this role to another role first"); const [r] = await tx`delete from roles where id = ${id(c)} and system_key is null returning name`; if (!r) fail(409, "Built-in roles cannot be deleted"); await audit(tx, c.get("actor"), "role.deleted", undefined, { name: r.name }, ip(c)); });
    return c.json({ ok: true });
  })
  .get("/teams", async (c) => c.json(await db(c, (tx) => tx`select * from teams order by name`)))
  .post("/teams", can("workspace.members"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1), memberIds: z.array(z.string()).default([]) })); return c.json((await db(c, (tx) => tx`insert into teams (name, member_ids) values (${b.name}, ${b.memberIds}) returning *`))[0]); })
  .put("/teams/:id", can("workspace.members"), async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1), memberIds: z.array(z.string()) })); return c.json(found((await db(c, (tx) => tx`update teams set name = ${b.name}, member_ids = ${b.memberIds} where id = ${id(c)} returning *`))[0], "Team")); })
  .delete("/teams/:id", can("workspace.members"), async (c) => { await db(c, (tx) => tx`delete from teams where id = ${id(c)}`); return c.json({ ok: true }); })
  .get("/api-keys", can("workspace.api_keys"), async (c) => c.json(await db(c, (tx) => tx`select id, name, prefix, permissions, last_used_at, created_at from api_keys where revoked_at is null order by created_at desc`)))
  .post("/api-keys", can("workspace.api_keys"), async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(60), permissions: z.array(z.enum(ALL_PERMISSIONS as any)).min(1) })); noEscalation(c, b.permissions as string[]);
    const key = `mk_${token(30)}`;
    await db(c, async (tx) => { await tx`insert into api_keys (name, prefix, key_hash, permissions, created_by) values (${b.name}, ${key.slice(0, 9)}, ${sha256(key)}, ${b.permissions as string[]}, ${c.get("user").id})`; await audit(tx, c.get("actor"), "api_key.created", undefined, { name: b.name }, ip(c)); });
    return c.json({ key });
  })
  .delete("/api-keys/:id", can("workspace.api_keys"), async (c) => { await db(c, async (tx) => { await tx`update api_keys set revoked_at = now() where id = ${id(c)}`; await audit(tx, c.get("actor"), "api_key.revoked", { type: "api_key", id: id(c) }, {}, ip(c)); }); return c.json({ ok: true }); })
  .get("/audit", can("workspace.audit"), async (c) => { const before = Number(c.req.query("before")) || Number.MAX_SAFE_INTEGER; return c.json(await db(c, (tx) => tx`select * from audit_log where id < ${before} order by id desc limit 100`)); });
void need;
