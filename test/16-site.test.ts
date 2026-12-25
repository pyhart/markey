// A website on another address, such as Cloudflare Pages, that hands its visitors to this server.
import { test, before, after } from "node:test"; import assert from "node:assert/strict"; import { Hono } from "hono";
import { app, env, setup, teardown, tenant } from "./helpers.ts"; import { publicUrl, serverUrl, site } from "../server/env.ts"; import { REDIRECT } from "../server/lib/signin.ts"; import { claimed, setupCode } from "../server/lib/platform.ts"; import { announce, tunnelUrl } from "../server/lib/tunnel.ts"; import { clientIp } from "../server/lib/limit.ts";
// @ts-ignore plain JavaScript, because it runs at Cloudflare
import worker from "../web/cloudflare.js";
const SITE = "https://site.example", KEY = "a-long-site-key-for-tests", real = globalThis.fetch, kv = new Map<string, string>(); let t: any, home = "", up = true, moved = "server.example";
const cf = { SITE_KEY: KEY, SITE: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null), put: async (k: string, v: string) => void kv.set(k, v) } };
const visit = async (method: string, path: string, json?: any, headers: any = {}, e: any = cf) => { const r: Response = await worker.fetch(new Request(SITE + path, { method, headers: { origin: SITE, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...headers }, body: json ? JSON.stringify(json) : undefined }), e), text = await r.text(); let data: any = text; try { data = JSON.parse(text); } catch {} return { status: r.status, data, headers: r.headers }; };
const link = (o: any = {}) => visit("POST", "/_site", { server: `https://${moved}`, code: "", site_key: KEY, ...o });
const later = async () => { const n = Date.now; Date.now = () => n() + 20_000; try { await worker.fetch(new Request(`${SITE}/api/about`), cf); } finally { Date.now = n; } };
before(async () => { await setup(); home = env.APP_URL; globalThis.fetch = (async (a: any, o: any) => { const r = new Request(a, o); if (new URL(r.url).host !== moved || !up) throw new TypeError("fetch failed"); return app.fetch(r); }) as any; });
after(async () => { globalThis.fetch = real; await teardown(); });

test("nothing works before the website is connected", async () => { const r = await visit("GET", "/api/about"); assert.equal(r.status, 428); assert.deepEqual((await visit("GET", "/_site")).data, { connected: false }); });
test("only someone with both codes can connect it", async () => {
  assert.equal((await link({ code: setupCode, site_key: "guess" })).status, 403); assert.equal((await link({ code: "guess" })).status, 403); assert.equal((await link({ code: setupCode, server: "http://server.example" })).status, 422); assert.equal((await link({ code: setupCode, server: SITE })).status, 422); assert.equal((await link({ code: setupCode, server: "https://nobody.example" })).status, 502);
  assert.equal((await visit("POST", "/_site", { server: `https://${moved}`, code: setupCode, site_key: KEY }, { origin: "https://evil.example" })).status, 403); assert.equal((await visit("POST", "/_site", {}, {}, { SITE_KEY: KEY })).status, 503); assert.equal((await visit("POST", "/_site", { site_key: "" }, {}, { SITE: cf.SITE })).status, 503);
  assert.equal(site, null); assert.equal(kv.size, 0); const r = await link({ server: moved, code: setupCode }); assert.deepEqual([r.status, r.data], [200, { connected: true, claimed: false }]);
});
test("the server takes the address of the website", async () => { assert.deepEqual([site!.url, env.APP_URL, serverUrl, publicUrl, REDIRECT], [SITE, SITE, SITE, SITE, `${SITE}/oauth/callback`]); assert.equal((await visit("GET", "/.well-known/oauth-authorization-server")).data.issuer, SITE); });
test("people sign up and work through the website", async () => {
  const r = await visit("POST", "/api/auth/sign-up/email", { name: "Ana", email: "ana@example.test", password: "correct horse 42" }); assert.equal(r.status, 200); const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "); assert.match(r.headers.getSetCookie()[0], /^__Secure-.*Secure/s);
  assert.equal((await visit("GET", "/api/auth/get-session", undefined, { cookie })).data.user.email, "ana@example.test"); assert.equal((await visit("POST", "/api/platform/claim", { code: setupCode }, { cookie })).status, 200); assert.ok(claimed());
  assert.equal((await visit("POST", "/api/platform/site/code", {}, { cookie, origin: "https://evil.example" })).status, 403); t = { cookie };
});
test("the visitor's own address counts, and nobody can make one up", async () => {
  const h = new Hono().get("*", (c) => c.text(clientIp(c))), ask = async (headers: any) => (await h.request("/", { headers })).text(), key = JSON.parse(kv.get("server")!).key;
  assert.equal(await ask({ "x-site-key": key, "x-site-ip": "203.0.113.9" }), "203.0.113.9"); assert.notEqual(await ask({ "x-site-key": "x".repeat(64), "x-site-ip": "203.0.113.9" }), "203.0.113.9");
});
test("a server that moved connects again without a code, another website does not", async () => {
  moved = "new.example"; assert.equal((await link()).status, 200); const other = await app.request("/api/site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "https://evil.example", key: "k".repeat(40), code: setupCode, old: JSON.parse(kv.get("server")!).key }) }); assert.equal(other.status, 403); assert.equal(site!.url, SITE);
});
test("a server with a new address tells the website by itself", async () => {
  const before = JSON.parse(kv.get("server")!), mocked = globalThis.fetch; globalThis.fetch = (async (a: any, o: any) => { const r = new Request(a, o); return new URL(r.url).origin === SITE ? worker.fetch(r, cf) : mocked(r); }) as any;
  try {
    moved = "tunnel.example"; assert.equal(await announce(`https://${moved}`), true); assert.deepEqual(JSON.parse(kv.get("server")!), { url: `https://${moved}`, key: before.key }); assert.equal(site!.key, before.key); assert.equal(await announce(`https://${moved}`), true);
    await assert.rejects(announce("https://nobody.example"), /No Markey server/); assert.equal(JSON.parse(kv.get("server")!).url, `https://${moved}`);
  } finally { globalThis.fetch = mocked; }
  for (const server_key of ["guess", KEY, before.key + "x"]) assert.equal((await visit("POST", "/_site", { server: "https://evil.example", server_key })).status, 403);
  assert.equal((await visit("POST", "/_site", { server: "http://evil.example", server_key: before.key })).status, 422); assert.equal((await visit("GET", "/api/about")).status, 200);
  assert.equal(tunnelUrl("failed: https://api.trycloudflare.com/tunnel"), undefined); assert.equal(tunnelUrl("|  https://two-red-dogs.trycloudflare.com  |"), "https://two-red-dogs.trycloudflare.com");
});
test("the owner's code works once", async () => {
  const { code } = (await visit("POST", "/api/platform/site/code", {}, { cookie: t.cookie })).data, put = (c: string) => app.request("/api/site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: SITE, key: "k".repeat(40), code: c }) });
  assert.equal((await put(code)).status, 200); assert.equal((await put(code)).status, 403);
});
test("a server with the site key in its settings connects itself", async () => {
  const mocked = globalThis.fetch; globalThis.fetch = (async (a: any, o: any) => { const r = new Request(a, o); return new URL(r.url).origin === SITE ? worker.fetch(r, cf) : mocked(r); }) as any;
  try {
    assert.equal((await visit("DELETE", "/api/platform/site", undefined, { cookie: t.cookie })).status, 200); assert.equal(site, null); assert.equal(await announce(`https://${moved}`), false);
    env.SITE_URL = SITE; env.SITE_KEY = "a-wrong-site-key-here"; await assert.rejects(announce(`https://${moved}`), /site key is not right/); assert.equal(site, null);
    env.SITE_KEY = KEY; assert.equal(await announce(`https://${moved}`), true); assert.deepEqual(site, { url: SITE, key: JSON.parse(kv.get("server")!).key }); await later(); assert.equal((await visit("GET", "/api/about")).status, 200);
  } finally { globalThis.fetch = mocked; env.SITE_URL = env.SITE_KEY = undefined; }
});
test("a server that is off gives a clear answer", async () => { up = false; const r = await visit("GET", "/api/about"); up = true; assert.equal(r.status, 502); assert.match(r.data.error, /does not answer/);
  const mocked = globalThis.fetch; try { globalThis.fetch = (async () => new Response("<title>Bad gateway</title>", { status: 502, headers: { "content-type": "text/html; charset=UTF-8" } })) as any; const p = await visit("GET", "/api/about"); assert.equal(p.status, 502); assert.match(p.data.error, /does not answer/);
    globalThis.fetch = (async () => Response.json({ error: "The network refused it" }, { status: 502 })) as any; assert.equal((await visit("GET", "/api/about")).data.error, "The network refused it"); } finally { globalThis.fetch = mocked; }
});
test("disconnecting brings the old address back", async () => { assert.equal((await visit("DELETE", "/api/platform/site", undefined, { cookie: t.cookie })).status, 200); assert.equal(site, null); assert.deepEqual([env.APP_URL, REDIRECT], [home, `${serverUrl}/oauth/callback`]); await later(); const x = await tenant("After"); assert.ok(x.ws); });
