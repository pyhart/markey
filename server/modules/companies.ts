// Companies, invitations and notices for the developer of the platform. Never shows what a company writes or whom it knows.
import { Hono } from "hono";
import { z } from "zod";
import { owner } from "../db/client.ts";
import { env } from "../env.ts";
import { body, type Ctx, type Env, fail, found, id, requireUser, uuid } from "../lib/http.ts";
import { holdsOn, place, release } from "../lib/holds.ts";
import { systemMail } from "../lib/mail.ts";
import { dropFiles } from "../lib/media.ts";
import { appName } from "../lib/platform.ts";
import { sha256 } from "../lib/vault.ts";
import { credits, did, holdBody, inviteToken, inviteUrl, only, PAGE, until } from "../lib/developer.ts";
import { createWorkspace, tz } from "./workspaces.ts";

const company = async (c: Ctx) => found((await owner`select id, name from orgs where id = ${id(c)}`)[0] as any, "Company"), told = (o: any) => ({ company: o.name });
/** Takes a company away with everything in it. A plan that still charges money has to be stopped first. */
export async function dropCompany(tx: any, org: string) {
  const ws = await tx`select w.id, w.name, exists (select 1 from credit_orders k where k.workspace_id = w.id and k.kind = 'plan' and k.status = 'active') as plan from workspaces w where w.org_id = ${org}`;
  for (const w of ws) if (w.plan) fail(409, `${w.name} still pays for a plan every month. Stop the plan in Stripe first.`);
  await tx`delete from holds where kind = 'company' and about = ${org}`; await tx`delete from orgs where id = ${org}`; return ws as { id: string; name: string }[];
}
const lastOwner = async (tx: any, org: string, user: string) => { await tx`select 1 from orgs where id = ${org} for update`; if (!(await tx`select 1 from org_members where org_id = ${org} and role = 'owner' and user_id <> ${user} limit 1`).length) fail(409, "A company needs an owner. Make someone else the owner first."); };
const everyone = (org: string) => owner`select u.id, u.name, u.email from auth."user" u where u.id in (select user_id from org_members where org_id = ${org} union select m.user_id from workspace_members m join workspaces w on w.id = m.workspace_id where w.org_id = ${org})`;

export const companies = new Hono<Env>().use(requireUser)
  .get("/companies", only, async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 100), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`, page = Math.min(10_000, Math.max(0, Number(c.req.query("page")) || 0)), held = c.req.query("show") === "held";
    const where = owner`where (${q} = '' or o.name ilike ${like} or exists (select 1 from workspaces w where w.org_id = o.id and w.name ilike ${like})) ${held ? owner`and exists (select 1 from holds h where h.kind = 'company' and h.about = o.id::text and (h.until is null or h.until > now()))` : owner``}`;
    const [{ n }] = await owner`select count(*)::int as n from orgs o ${where}`;
    const rows = await owner`select o.id, o.name, o.created_at, ${holdsOn(null, owner`o.id`)}->0 as hold, (select count(*) from workspaces w where w.org_id = o.id and w.deleted_at is null)::int as workspaces, (select count(*) from org_members m where m.org_id = o.id)::int as people, (select count(*) from connections k join workspaces w on w.id = k.workspace_id where w.org_id = o.id)::int as accounts,
      coalesce((select sum(${credits(owner`w.id`)}) from workspaces w where w.org_id = o.id and w.deleted_at is null), 0)::int as credits, (select string_agg(u.name, ', ' order by m.created_at) from org_members m join auth."user" u on u.id = m.user_id where m.org_id = o.id and m.role = 'owner') as owners from orgs o ${where} order by o.created_at desc, o.id limit ${PAGE} offset ${page * PAGE}`;
    return c.json({ total: n, page, pages: Math.ceil(n / PAGE), rows });
  })
  .get("/companies/:id", only, async (c) => {
    const o = await company(c), [x] = await owner`select created_at, ${holdsOn(null, o.id)}->0 as hold from orgs where id = ${o.id}`;
    const workspaces = await owner`select w.id, w.name, w.created_at, ${credits(owner`w.id`)} as credits, (select count(*) from connections k where k.workspace_id = w.id)::int as accounts from workspaces w where w.org_id = ${o.id} and w.deleted_at is null order by w.name`;
    const people = await owner`select u.id, u.name, u.email, u.image, coalesce(o.role, 'member') as role, (select string_agg(distinct r.name, ', ') from workspace_members m join workspaces w on w.id = m.workspace_id join roles r on r.id = m.role_id where w.org_id = ${o.id} and m.user_id = u.id) as roles from auth."user" u left join org_members o on o.org_id = ${o.id} and o.user_id = u.id where u.id in (select e.id from (${everyone(o.id)}) e) order by array_position(array['owner','admin','member'], coalesce(o.role, 'member')), u.name`;
    const invites = await owner`select id, email, role, expires_at from org_invites where org_id = ${o.id} and accepted_at is null order by created_at desc`;
    return c.json({ ...o, ...x, workspaces, people, invites });
  })
  .patch("/companies/:id", only, async (c) => { const o = await company(c), b = await body(c, z.object({ name: z.string().trim().min(1).max(80) })); await owner`update orgs set name = ${b.name} where id = ${o.id}`; await did(c, "company.renamed", null, { company: b.name, was: o.name }); return c.json({ ok: true }); })
  .post("/companies/:id/hold", only, async (c) => { const o = await company(c), b = await body(c, holdBody), stopped = await place("company", o.id, { level: b.level, reason: b.reason, until: until(b.hours) }, c.get("user").id); await did(c, b.level === "view" ? "company.restricted" : "company.held", null, { ...told(o), hours: b.hours ?? undefined, reason: b.reason || undefined }); return c.json({ stopped }); })
  .post("/companies/:id/release", only, async (c) => { const o = await company(c); if (await release("company", o.id)) await did(c, "company.released", null, told(o)); return c.json({ ok: true }); })
  .post("/companies/:id/delete", only, async (c) => {
    const o = await company(c), b = await body(c, z.object({ name: z.string() })); if (b.name.trim() !== o.name.trim()) fail(422, "The name does not match");
    const gone = await owner.begin((tx) => dropCompany(tx, o.id)); for (const w of gone) await dropFiles(w.id).catch((e) => console.error("[files]", e.message));
    await did(c, "company.deleted", null, { ...told(o), workspaces: gone.map((w) => w.name) }); return c.json({ ok: true });
  })
  .post("/companies/:id/workspaces", only, async (c) => { const o = await company(c), b = await body(c, z.object({ name: z.string().trim().min(1).max(80), timezone: tz })), ws = await createWorkspace(o.id, b.name, b.timezone); await did(c, "workspace.created", null, { ...told(o), workspace: b.name }, ws); return c.json({ id: ws }); })
  .put("/companies/:id/people/:user", only, async (c) => {
    const o = await company(c), b = await body(c, z.object({ role: z.enum(["owner", "admin", "member"]) })), u = found((await everyone(o.id)).find((x) => x.id === c.req.param("user")), "Person");
    await owner.begin(async (tx) => { if (b.role !== "owner") await lastOwner(tx, o.id, u.id); await tx`insert into org_members (org_id, user_id, role) values (${o.id}, ${u.id}, ${b.role}) on conflict (org_id, user_id) do update set role = excluded.role`; });
    await did(c, "company.role", { id: u.id, email: u.email }, { ...told(o), role: b.role }); return c.json({ ok: true });
  })
  .delete("/companies/:id/people/:user", only, async (c) => {
    const o = await company(c), u = found((await everyone(o.id)).find((x) => x.id === c.req.param("user")), "Person");
    await owner.begin(async (tx) => {
      await lastOwner(tx, o.id, u.id); const ws = (await tx`select id from workspaces where org_id = ${o.id}`).map((w) => w.id);
      await tx`delete from workspace_members where user_id = ${u.id} and workspace_id = any(${ws})`; await tx`update api_keys set revoked_at = now() where created_by = ${u.id} and workspace_id = any(${ws}) and revoked_at is null`; await tx`delete from org_members where org_id = ${o.id} and user_id = ${u.id}`;
    });
    await did(c, "company.removed", { id: u.id, email: u.email }, told(o)); return c.json({ ok: true });
  })
  // ---- Requests: people who signed up and wait
  .get("/requests", only, async (c) => c.json(await owner`select u.id, u.name, u.email, u.image, u."emailVerified" as confirmed, r.created_at from join_requests r join auth."user" u on u.id = r.user_id where r.status = 'waiting' order by r.created_at limit 200`))
  .post("/requests/:id", only, async (c) => {
    const b = await body(c, z.object({ accept: z.boolean() })), u = found((await owner`select u.id, u.email from join_requests r join auth."user" u on u.id = r.user_id where r.user_id = ${c.req.param("id")}`)[0] as any, "Request");
    if (b.accept) await owner`delete from join_requests where user_id = ${u.id}`; else await owner`update join_requests set status = 'declined' where user_id = ${u.id}`; await did(c, b.accept ? "request.accepted" : "request.declined", u);
    if (b.accept) void systemMail(u.email, `You can use ${appName()} now`, ["Your request was accepted. Sign in to start your company."], { label: "Sign in", url: env.APP_URL }).catch((e) => console.error("[mail]", e.message));
    return c.json({ ok: true });
  })
  // ---- Invitations: a new company, or an owner or admin for one that exists
  .get("/invitations", only, async (c) => c.json(await owner`select i.id, i.email, i.role, i.credits, i.expires_at, i.created_at, coalesce(o.name, i.company) as company, i.org_id is null as fresh from org_invites i left join orgs o on o.id = i.org_id where i.accepted_at is null order by i.created_at desc limit 200`))
  .post("/invitations", only, async (c) => {
    const b = await body(c, z.object({ email: z.string().trim().email(), company: z.string().trim().max(80).default(""), org_id: uuid.nullish(), role: z.enum(["owner", "admin"]).default("owner"), credits: z.number().int().min(0).max(100_000).default(0) }));
    const o = b.org_id ? found((await owner`select id, name from orgs where id = ${b.org_id}`)[0], "Company") : null; if (!o && !b.company) fail(422, "Enter the name of the company");
    const i = crypto.randomUUID(), name = o?.name ?? b.company, url = inviteUrl(i);
    await owner.begin(async (tx) => { await tx`delete from org_invites where lower(email) = lower(${b.email}) and accepted_at is null and org_id is not distinct from ${b.org_id ?? null} and (org_id is not null or company = ${b.company})`; await tx`insert into org_invites (id, email, company, org_id, role, credits, token_hash, invited_by, expires_at) values (${i}, ${b.email}, ${b.company}, ${b.org_id ?? null}, ${o ? b.role : "owner"}, ${o ? 0 : b.credits}, ${sha256(inviteToken(i))}, ${c.get("user").id}, now() + interval '14 days')`; });
    const sent = await systemMail(b.email, `${name} on ${appName()}`, [`You are invited to run ${name} on ${appName()}.`, "The invitation works for 14 days."], { label: "Open the invitation", url }).then(() => true, (e) => { console.error("[mail]", e.message); return false; });
    await did(c, "company.invited", null, { email: b.email, company: name }); return c.json({ id: i, url, sent });
  })
  .post("/invitations/:id/link", only, async (c) => { found((await owner`update org_invites set expires_at = now() + interval '14 days' where id = ${id(c)} and accepted_at is null returning id`)[0], "Invitation"); return c.json({ url: inviteUrl(id(c)) }); })
  .delete("/invitations/:id", only, async (c) => { const i = found((await owner`delete from org_invites where id = ${id(c)} and accepted_at is null returning email`)[0], "Invitation"); await did(c, "invitation.withdrawn", null, { email: i.email }); return c.json({ ok: true }); })
  // ---- Notices: shown until the reader closes them
  .get("/notices", only, async (c) => c.json(await owner`select n.id, n.body, n.created_at, coalesce(o.name, u.name, 'Everyone') as for, (select count(*) from notice_reads r where r.notice_id = n.id)::int as reads from notices n left join orgs o on o.id = n.org_id left join auth."user" u on u.id = n.user_id order by n.created_at desc limit 100`))
  .post("/notices", only, async (c) => {
    const b = await body(c, z.object({ user_id: z.string().max(100).nullish(), org_id: uuid.nullish(), body: z.string().trim().min(1).max(2000), email: z.boolean().default(false) })); if (b.user_id && b.org_id) fail(422, "Choose a person or a company");
    const to = b.user_id ? [found((await owner`select id, name, email from auth."user" where id = ${b.user_id}`)[0], "Person")] : b.org_id ? await everyone(found((await owner`select id from orgs where id = ${b.org_id}`)[0], "Company").id) : [], name = b.user_id ? to[0].email : b.org_id ? (await owner`select name from orgs where id = ${b.org_id}`)[0].name : "Everyone";
    if (b.email && !b.user_id && !b.org_id) fail(422, "Email goes to one person or one company");
    const [n] = await owner`insert into notices (user_id, org_id, body, made_by) values (${b.user_id ?? null}, ${b.org_id ?? null}, ${b.body}, ${c.get("user").id}) returning id`;
    let mailed = 0; if (b.email) for (const u of to.slice(0, 200)) await systemMail(u.email, `A message from ${appName()}`, b.body.split(/\n+/), { label: `Open ${appName()}`, url: env.APP_URL }).then(() => mailed++, (e) => console.error("[mail]", e.message));
    await did(c, "notice.sent", null, { to: name }); return c.json({ id: n.id, mailed, asked: b.email ? to.length : 0 });
  })
  .delete("/notices/:id", only, async (c) => { found((await owner`delete from notices where id = ${id(c)} returning id`)[0], "Notice"); return c.json({ ok: true }); });
