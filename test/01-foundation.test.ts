import "./db.ts";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import { appDb, inWorkspace } from "../server/db/client.ts";
import { isPublicAddress, safeFetch } from "../server/lib/net.ts";
import { decryptSecret, encryptSecret, sign, unsign } from "../server/lib/vault.ts";
import { app, env, member, owner, person, setup, teardown, tenant } from "./helpers.ts";
before(setup); after(teardown);

test("one workspace cannot read or write another", async () => {
  const a = await tenant("A"), b = await tenant("B");
  await inWorkspace(a.ws, (tx) => tx`insert into contacts (first_name) values ('Secret')`);
  assert.equal((await inWorkspace(b.ws, (tx) => tx`select * from contacts`)).length, 0);
  assert.equal((await appDb`select * from contacts`).length, 0, "no workspace set means no rows");
  await assert.rejects(inWorkspace(b.ws, (tx) => tx`insert into contacts (first_name, workspace_id) values ('x', ${a.ws})`), /row-level security/);
  assert.equal((await b.call("GET", "/workspace", undefined, a.ws)).status, 403);
  await assert.rejects(appDb`select * from workspaces`, /permission denied/);
});
test("every tenant table has row level security", async () => {
  const bad = await owner`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity and c.relname not in ('orgs','org_members','workspaces','migrations','web_salts','webhook_receipts','oauth_states','sender_slots')`;
  // Tables of the platform itself hold no customer rows. The restricted user may read the prices and nothing else.
  const ours: Record<string, string> = { platform_settings: "", oauth_clients: "", oauth_codes: "", platform_log: "", blocked_users: "", join_requests: "", holds: "", org_invites: "", notices: "", notice_reads: "", platform_prices: "SELECT" };
  assert.deepEqual(bad.map((r) => r.relname).filter((n) => !(n in ours)), []);
  for (const [name, may] of Object.entries(ours)) for (const right of ["SELECT", "INSERT", "UPDATE", "DELETE"]) assert.equal((await owner`select has_table_privilege('app_rls', ${name}, ${right}) as yes`)[0].yes, right === may, `${name} ${right}`);
});
test("secrets are bound to workspace and record", async () => {
  const a = await tenant(), b = await tenant(), s = await encryptSecret(a.ws, "r1", { k: "topsecret" });
  assert.ok(!s.toString("latin1").includes("topsecret"));
  assert.deepEqual(await decryptSecret(a.ws, "r1", s), { k: "topsecret" });
  await assert.rejects(decryptSecret(a.ws, "r2", s)); await assert.rejects(decryptSecret(b.ws, "r1", s));
});
test("roles limit what people can do and cannot be escalated", async () => {
  const a = await tenant(), v = await member(a.ws, "viewer"), roles = (await a.api("GET", "/workspace/roles")).data;
  assert.equal((await v.api("POST", "/workspace/roles", { name: "x", permissions: [] })).status, 403);
  const hr = (await a.api("POST", "/workspace/roles", { name: "People", permissions: ["workspace.members", "workspace.roles"] })).data;
  await a.api("PATCH", `/workspace/members/${v.id}`, { roleId: hr.id });
  assert.equal((await v.api("PATCH", `/workspace/members/${v.id}`, { roleId: roles.find((r: any) => r.system_key === "admin").id })).status, 403);
  assert.equal((await v.api("PUT", `/workspace/roles/${hr.id}`, { name: "People", permissions: ["email.send"] })).status, 403);
  assert.equal((await v.api("GET", "/workspace/api-keys")).status, 403);
});
test("invitations work once and only for the invited address", async () => {
  const a = await tenant(), guest = await person(), other = await person(), role = (await a.api("GET", "/workspace/roles")).data.find((r: any) => r.system_key === "marketer");
  assert.equal((await a.api("POST", "/workspace/invites", { email: guest.email, roleId: role.id })).status, 200);
  const list: any = await (await fetch(`http://127.0.0.1:58060/api/v1/search?query=${encodeURIComponent(`to:${guest.email} subject:Join`)}`)).json();
  const mail: any = await (await fetch(`http://127.0.0.1:58060/api/v1/message/${list.messages[0].ID}`)).json(), t = mail.Text.match(/invite\/([\w-]+)/)[1];
  assert.equal((await other.call("POST", `/account/invites/${t}`)).status, 403);
  assert.equal((await guest.call("POST", `/account/invites/${t}`)).status, 200);
  assert.equal((await guest.call("POST", `/account/invites/${t}`)).status, 404);
  assert.ok((await guest.call("GET", "/workspace", undefined, a.ws)).data.permissions.includes("social.create"));
});
test("API keys are scoped and revocable", async () => {
  const a = await tenant(), k = (await a.api("POST", "/workspace/api-keys", { name: "ci", permissions: ["contacts.view"] })).data.key;
  const get = (p: string) => app.request("/api" + p, { headers: { authorization: `Bearer ${k}` } });
  assert.equal((await get("/workspace")).status, 200); assert.equal((await get("/workspace/api-keys")).status, 403);
  await a.api("DELETE", `/workspace/api-keys/${(await a.api("GET", "/workspace/api-keys")).data[0].id}`);
  assert.equal((await get("/workspace")).status, 401);
});
test("audit log cannot be changed by the application role", async () => {
  const a = await tenant(); await assert.rejects(inWorkspace(a.ws, (tx) => tx`delete from audit_log`), /permission denied/);
});
test("other sites and private addresses are refused", async () => {
  const a = await person();
  assert.equal((await a.call("POST", "/account/orgs", { name: "x", workspace: "x", timezone: "UTC" }, undefined, { origin: "https://evil.example" })).status, 403);
  for (const u of ["http://127.0.0.1:55460", "http://169.254.169.254/latest", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "file:///etc/passwd"]) await assert.rejects(safeFetch(u), /private|Only http/);
  await assert.rejects(safeFetch("http://localhost:55460/"), (e: any) => /private/.test(e.cause?.message ?? e.message));
});
test("address checks see through disguises", () => {
  for (const a of ["168.63.129.16", "::7f00:1", "2001:db8::1", "fe80::5efe:10.0.0.1", "2607:f8b0::5efe:c0a8:1", "100.64.0.1", "0.0.0.0", "nonsense"]) assert.equal(isPublicAddress(a), false, a);
  for (const a of ["1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(a), true, a);
});
test("signed values expire and do not cross purposes", () => {
  const s = sign({ a: 1 }, "x", 10); assert.equal(unsign(s, "x").a, 1); assert.equal(unsign(s, "y"), null); assert.equal(unsign(sign({ a: 1 }, "x", -5), "x"), null); assert.ok(env);
});
test("two-step sign-in asks for the code, refuses a wrong one, and backup codes work once", async () => {
  const p = await person("Two step"), h = { "content-type": "application/json", origin: env.APP_URL }, post = (path: string, j: any, cookie = "") => app.request(`/api/auth${path}`, { method: "POST", headers: { ...h, cookie }, body: JSON.stringify(j) }), jar = (r: Response) => r.headers.getSetCookie().filter((c) => !/max-age=0/i.test(c)).map((c) => c.split(";")[0]).join("; ");
  const on: any = await (await post("/two-factor/enable", { password: "correct horse 42" }, p.cookie)).json(), secret = new URL(on.totpURI).searchParams.get("secret")!;
  const code = (step = 0) => { let bits = ""; for (const c of secret) bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"); const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))), t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step)); const m = createHmac("sha1", key).update(t).digest(), o = m[19] & 15; return String((m.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0"); };
  assert.equal((await post("/two-factor/verify-totp", { code: code() }, p.cookie)).status, 200);
  const first = await post("/sign-in/email", { email: p.email, password: "correct horse 42" }), half = jar(first); assert.equal(((await first.json()) as any).twoFactorRedirect, true); assert.equal((await app.request("/api/account", { headers: { cookie: half } })).status, 401, "a password alone is not enough");
  assert.notEqual((await post("/two-factor/verify-totp", { code: code() === "000000" ? "000001" : "000000" }, half)).status, 200); const good = await post("/two-factor/verify-totp", { code: code() }, half); assert.equal(good.status, 200); assert.equal((await app.request("/api/account", { headers: { cookie: jar(good) } })).status, 200);
  for (const want of [true, false]) { const again = jar(await post("/sign-in/email", { email: p.email, password: "correct horse 42" })); assert.equal((await post("/two-factor/verify-backup-code", { code: on.backupCodes[0] }, again)).status === 200, want); }
});
