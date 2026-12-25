import assert from "node:assert/strict"; import { after, before, test } from "node:test";
import { app, member, owner, setup, teardown, tenant } from "./helpers.ts"; import { mock } from "./mock.ts"; import { deliverWebhooks, dispatchEvents } from "../server/lib/dispatch.ts"; import { hmacHex } from "../server/lib/vault.ts";
let t: any, m: any; before(async () => { await setup(); t = await tenant("Crm"); m = await mock([], () => ({})); }); after(async () => { await m.close(); await teardown(); }); void app; void hmacHex;
const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
test("contacts: create, refuse duplicates, link company by domain, filter, search", async () => {
  const co = ok(await t.api("POST", "/companies", { name: "Acme", domain: "acme.test" })), a = ok(await t.api("POST", "/contacts", { first_name: "Sara", email: "Sara@Acme.test", tags: ["vip"], consent: true }));
  const got = ok(await t.api("GET", `/contacts/${a.id}`)); assert.equal(got.email, "sara@acme.test"); assert.equal(got.company_id, co.id); assert.equal(got.email_consent, "subscribed");
  assert.equal((await t.api("POST", "/contacts", { email: "SARA@acme.test" })).status, 409); ok(await t.api("POST", "/contacts", { first_name: "Omar", phone: "+971501234567" }));
  const f = encodeURIComponent(JSON.stringify({ op: "and", rules: [{ field: "tags", op: "includes", value: "vip" }] })), r = ok(await t.api("GET", `/contacts?filter=${f}`)); assert.equal(r.total, 1, JSON.stringify(r)); assert.equal(ok(await t.api("GET", "/contacts?q=omar")).total, 1);
});
test("import: maps columns, reports bad rows, never undoes an opt-out", async () => {
  const [sara] = await owner`select id from contacts where email = 'sara@acme.test' and workspace_id = ${t.ws}`; ok(await t.api("POST", `/contacts/${sara.id}/consent`, { channel: "email", status: "unsubscribed", proof: "phone call" }));
  const csv = "Mail,Full name,City\nsara@acme.test,Sara Ali,Dubai\nnew@x.test,New Person,Doha\nbroken,Nobody,\n", r = ok(await t.api("POST", "/contacts/import", { csv, mapping: { Mail: "email", "Full name": "name", City: "city" }, consent: { source: "event signup", proof: "GITEX booth sheet" } }));
  assert.equal(r.created, 1); assert.equal(r.updated, 1); assert.equal(r.skipped.length, 1); const rows = await owner`select email, email_consent, city from contacts where workspace_id = ${t.ws} and email is not null order by email`; assert.deepEqual(rows.map((x) => [x.email, x.email_consent, x.city]), [["new@x.test", "subscribed", "Doha"], ["sara@acme.test", "unsubscribed", "Dubai"]]);
});
test("deals move through stages, record history and tell the owner when won", async () => {
  const d0 = ok(await t.api("GET", "/deals")), p = d0.pipelines[0], stages = d0.stages.filter((s: any) => s.pipeline_id === p.id), won = stages.find((s: any) => s.kind === "won"), lost = stages.find((s: any) => s.kind === "lost");
  const d = ok(await t.api("POST", "/deals", { title: "Website", amount: 5000, currency: "AED", pipeline_id: p.id, stage_id: stages[0].id, owner_id: t.id })); assert.equal((await t.api("POST", `/deals/${d.id}/move`, { stageId: lost.id })).status, 422, "losing needs a reason"); ok(await t.api("POST", `/deals/${d.id}/move`, { stageId: won.id }));
  const h = await owner`select * from deal_stage_history where deal_id = ${d.id}`; assert.ok(h.length >= 1); await dispatchEvents(); const [n] = await owner`select title from notifications where user_id = ${t.id} and kind = 'deal'`; assert.equal(n.title, "Won: Website");
});
test("events: scoring with a daily cap, signed webhooks, delivered once", async () => {
  await owner`delete from score_rules where workspace_id = ${t.ws}`; ok(await t.api("PUT", "/audiences/score-rules", [{ event_type: "contact.tagged", points: 10, max_per_day: 15, enabled: true }]));
  const hook = ok(await t.api("POST", "/workspace/webhooks", { url: `${m.url}/hook`, event_types: ["contact.tagged"] })), [c] = await owner`select id from contacts where email = 'new@x.test'`; for (const tags of [["a"], ["a", "b"], ["a", "b", "c"]]) ok(await t.api("PATCH", `/contacts/${c.id}`, { tags }));
  await dispatchEvents(); await dispatchEvents(); const [s] = await owner`select score from contacts where id = ${c.id}`; assert.equal(s.score, 15); await deliverWebhooks(); await deliverWebhooks(); assert.equal(m.calls.length, 3);
  const q = m.calls[0], [, ts, v] = q.headers["x-signature"].match(/t=(\d+),v1=(\w+)/); assert.equal(v, hmacHex(hook.secret, `${ts}.${q.raw}`));
});
test("merge keeps history and the strictest consent", async () => {
  const a = ok(await t.api("POST", "/contacts", { first_name: "Dup", email: "one@d.test", consent: true })), b = ok(await t.api("POST", "/contacts", { first_name: "Dup", email: "two@d.test", phone: "+971500000001" })); ok(await t.api("POST", `/contacts/${b.id}/notes`, { body: "Call back" })); ok(await t.api("POST", `/contacts/${b.id}/consent`, { channel: "email", status: "unsubscribed", proof: "call" })); ok(await t.api("POST", "/contacts/merge", { keep: a.id, remove: b.id }));
  const g = ok(await t.api("GET", `/contacts/${a.id}`)); assert.equal(g.phone, "+971500000001"); assert.equal(g.email_consent, "unsubscribed"); assert.equal((await owner`select 1 from notes where contact_id = ${a.id}`).length, 1); assert.equal((await t.api("GET", `/contacts/${b.id}`)).status, 404);
});
test("a viewer can look but not change", async () => { const v = await member(t.ws, "viewer"); assert.equal((await v.api("GET", "/contacts")).status, 200); assert.equal((await v.api("POST", "/contacts", { first_name: "x" })).status, 403); assert.equal((await v.api("GET", "/contacts/export")).status, 403); });
