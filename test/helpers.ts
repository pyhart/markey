import "./db.ts";
import { app } from "../server/app.ts";
import { closeAuth, migrateAuth } from "../server/auth.ts";
import { closeDb, owner } from "../server/db/client.ts";
import { migrate } from "../server/db/migrate.ts";
import { loadPlatform } from "../server/lib/platform.ts";
import { env } from "../server/env.ts";
if (!env.DATABASE_OWNER_URL.endsWith("_test")) throw new Error("Tests must run against the test database");
export async function setup() { await migrate(); await migrateAuth(); await loadPlatform(); }
export async function teardown() { await closeDb(); await closeAuth(); }
let n = 0;
export async function person(name = "Test") {
  const email = `t${Date.now()}${n++}@example.test`;
  const r = await app.request("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json", origin: env.APP_URL }, body: JSON.stringify({ name, email, password: "correct horse 42" }) });
  if (!r.ok) throw new Error("sign up " + r.status + (await r.text()));
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), u = ((await r.json()) as any).user;
  const call = async (method: string, path: string, json?: any, ws?: string, extra: any = {}) => {
    const res = await app.request("/api" + path, { method, headers: { "content-type": "application/json", cookie, origin: env.APP_URL, ...(ws ? { "x-workspace-id": ws } : {}), ...extra }, body: json === undefined ? undefined : JSON.stringify(json) });
    const text = await res.text(); let data: any = text; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data };
  };
  return { email, id: u.id as string, cookie, call };
}
export async function tenant(name = "Co") {
  const p = await person(name + " owner"), r = await p.call("POST", "/account/orgs", { name, workspace: name + " main", timezone: "Asia/Dubai" });
  if (r.status !== 200) throw new Error(JSON.stringify(r));
  const ws = r.data.workspaceId as string;
  return { ...p, ws, api: (m: string, path: string, j?: any) => p.call(m, path, j, ws) };
}
/** Adds a second person with a built-in role. */
export async function member(ws: string, role: string) {
  const p = await person(role), [r] = await owner`select id from roles where workspace_id = ${ws} and system_key = ${role}`;
  await owner`insert into workspace_members (workspace_id, user_id, role_id) values (${ws}, ${p.id}, ${r.id})`;
  return { ...p, roleId: r.id as string, api: (m: string, path: string, j?: any) => p.call(m, path, j, ws) };
}
export { app, owner, env };
