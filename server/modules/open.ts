// The door for other software: a plain API, instant webhooks for Zapier and Make, and an MCP server for AI apps.
// All of them run the tools in lib/tools.ts, so there is one set of checks and one description of what is possible.
import { createHash } from "node:crypto";
import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { EVENTS } from "../../shared/automation.ts";
import { inWorkspace, owner } from "../db/client.ts";
import { env, onAddress, serverUrl } from "../env.ts";
import { type Env, audit, body, db, fail, found, id, need, requireUser, requireWorkspace, uuid, workspaceAccess } from "../lib/http.ts";
import { allow, clientIp } from "../lib/limit.ts";
import { api, said } from "../lib/net.ts";
import { appName } from "../lib/platform.ts";
import { type Call, TOOLS, type Tool, toolSchema } from "../lib/tools.ts";
import { encryptSecret, sha256, sign, token, unsign } from "../lib/vault.ts";

const callOf = (c: Context<Env>): Call => ({ ws: c.get("ws"), user: c.get("user").id, perms: c.get("perms"), tz: c.get("tz") ?? "UTC", actor: c.get("actor") });
/** Runs one tool for a program. The key was given these rights by a person, so nothing waits for another yes. */
async function runTool(t: Tool, raw: unknown, k: Call) {
  const p = t.input.safeParse(raw ?? {}); if (!p.success) { const i = p.error.issues[0]; return fail(422, `${i.path.join(".") || "Request"}: ${i.message}`); }
  const out = t.outside ? await t.outside(p.data, k) : await inWorkspace(k.ws, (tx) => t.run!(tx, p.data, k));
  if (t.risk !== "read") await inWorkspace(k.ws, (tx) => audit(tx, k.actor, `api.${t.name}`)); return out ?? { ok: true };
}
const words = (e: any) => (e.status && e.name !== "ApiError" ? e.message : said(e));
const mayRun = (perms: Set<string>) => TOOLS.filter((t) => perms.has(t.perm));

// ---- API
const SAMPLE: Record<string, any> = Object.fromEntries(EVENTS.map((e) => [e.type, { id: 1, type: e.type, contact_id: null, contact: { id: null, email: "ana@example.com", phone: "+15550100", first_name: "Ana", last_name: "Silva" }, subject: null, data: Object.fromEntries(e.data.map((k) => [k, `Example ${k.replace(/_/g, " ")}`])), created_at: "2026-01-01T09:00:00.000Z" }]));
export const v1 = new Hono<Env>().use(cors({ origin: "*", allowHeaders: ["authorization", "content-type"], maxAge: 86_400 })).use(requireWorkspace)
  .get("/me", async (c) => { const [w] = await owner`select id, name, timezone from workspaces where id = ${c.get("ws")}`; return c.json({ workspace: w, key: c.get("actor").name, permissions: [...c.get("perms")], actions: mayRun(c.get("perms")).map((t) => t.name) }); })
  .get("/actions", (c) => c.json(mayRun(c.get("perms")).map((t) => ({ name: t.name, label: t.label, about: t.about, changes: t.risk !== "read", input: toolSchema(t) }))))
  // What happened lately. Programs that cannot receive calls can ask for it, and Zapier shows it as an example.
  .get("/events", async (c) => {
    need(c, "integrations.manage"); const type = c.req.query("type"), after = Number(c.req.query("after") ?? 0) || 0, limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 20) || 20)); if (type && !SAMPLE[type]) fail(422, "Unknown event");
    const l = await db(c, (tx) => tx`select id, type, contact_id, (select jsonb_build_object('id', c.id, 'email', c.email, 'phone', c.phone, 'first_name', c.first_name, 'last_name', c.last_name) from contacts c where c.id = events.contact_id) as contact, subject_type, subject_id, data, created_at from events where id > ${after} ${type ? tx`and type = ${type}` : tx``} order by id desc limit ${limit}`), out = l.map((e) => ({ id: e.id, type: e.type, contact_id: e.contact_id, contact: e.contact, subject: e.subject_type ? { type: e.subject_type, id: e.subject_id } : null, data: e.data, created_at: e.created_at }));
    return c.json(!out.length && c.req.query("sample") && type ? [SAMPLE[type]] : out);
  })
  .get("/hooks", async (c) => { need(c, "integrations.manage"); return c.json(await db(c, (tx) => tx`select id, url, event_types as events, enabled, created_at from webhook_endpoints order by created_at`)); })
  .post("/hooks", async (c) => {
    need(c, "integrations.manage"); const b = await body(c, z.object({ url: z.string().url().max(2000).refine((u) => /^https:/.test(u) || env.NODE_ENV === "test", "must start with https"), events: z.array(z.enum(EVENTS.map((e) => e.type) as [string, ...string[]])).default([]) })), secret = `whsec_${token(24)}`, key = c.get("actor").type === "api_key" ? c.get("actor").id : null;
    const w = await db(c, async (tx) => { if (Number((await tx`select count(*) as n from webhook_endpoints`)[0].n) >= 200) fail(422, "This workspace already has 200 webhooks"); const [r] = await tx`insert into webhook_endpoints (url, event_types, secret, key_id) values (${b.url}, ${b.events}, ''::bytea, ${key}) returning id`; await tx`update webhook_endpoints set secret = ${await encryptSecret(c.get("ws"), r.id, secret)} where id = ${r.id}`; await audit(tx, c.get("actor"), "webhook.created", { type: "webhook", id: r.id }, { url: b.url }); return r; });
    return c.json({ id: w.id, secret });
  })
  .delete("/hooks/:id", async (c) => { need(c, "integrations.manage"); await db(c, (tx) => tx`delete from webhook_endpoints where id = ${id(c)}`); return c.json({ ok: true }); })
  .post("/:action", async (c) => {
    const t = found(TOOLS.find((x) => x.name === c.req.param("action")), "Action"); need(c, t.perm);
    try { return c.json(await runTool(t, await c.req.json().catch(() => ({})), callOf(c))); } catch (e: any) { if (e.status && e.name !== "ApiError") throw e; return fail(422, said(e)); }
  });

function openapi() {
  const err = { description: "It did not work", content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } } } } } }, ok = { 200: { description: "It worked", content: { "application/json": { schema: {} } } }, 401: err, 403: err, 422: err, 429: err };
  return {
    openapi: "3.1.0", info: { title: `${appName()} API`, version: "1.0.0", description: "Create a key in Settings, API and webhooks. Send it with every call." }, servers: [{ url: `${serverUrl}/api/v1` }], security: [{ key: [] }], components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } },
    paths: {
      "/me": { get: { operationId: "me", summary: "Check your key", responses: ok } },
      "/events": { get: { operationId: "events", summary: "What happened lately", parameters: [{ name: "type", in: "query", schema: { type: "string", enum: EVENTS.map((e) => e.type) } }, { name: "after", in: "query", description: "Only events with a higher id", schema: { type: "integer" } }, { name: "limit", in: "query", schema: { type: "integer", maximum: 100 } }], responses: ok } },
      "/hooks": { get: { operationId: "list_hooks", summary: "List your webhooks", responses: ok }, post: { operationId: "add_hook", summary: "Get a call when something happens", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["url"], properties: { url: { type: "string", format: "uri" }, events: { type: "array", items: { type: "string", enum: EVENTS.map((e) => e.type) } } } } } } }, responses: ok } },
      "/hooks/{id}": { delete: { operationId: "remove_hook", summary: "Stop a webhook", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: ok } },
      ...Object.fromEntries(TOOLS.map((t) => [`/${t.name}`, { post: { operationId: t.name, summary: t.label, description: `${t.about} Needs the right "${t.perm}".`, requestBody: { content: { "application/json": { schema: toolSchema(t) } } }, responses: ok } }])),
    },
  };
}
const esc = (s: any) => String(s).replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`), KIND: Record<string, string> = { read: "Reads", write: "Changes", send: "Sends or publishes" };
function docs() {
  const curl = (n: string, b: any) => `curl -X POST ${serverUrl}/api/v1/${n} \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(b)}'`;
  const type = (v: any): string => v.enum ? v.enum.join(", ") : v.type === "array" ? `list of ${type(v.items ?? {}) || "values"}` : v.format ?? v.type ?? (v.anyOf ? v.anyOf.map(type).join(" or ") : "");
  const table = (t: Tool) => { const s = toolSchema(t), l = Object.entries<any>(s.properties ?? {}); return l.length ? `<table><tr><th>Name</th><th>Type</th><th>Notes</th></tr>${l.map(([k, v]) => `<tr><td><code>${esc(k)}</code>${s.required?.includes(k) ? " *" : ""}</td><td>${esc(type(v)).slice(0, 300)}</td><td>${esc(v.description ?? "").slice(0, 700)}</td></tr>`).join("")}</table>` : "<p>Nothing to send.</p>"; };
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(appName())} API</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#15191f;max-width:920px;margin:0 auto;padding:32px 20px 90px}h1{font-size:40px;line-height:1.1}h2{margin-top:52px}h3{margin:36px 0 4px;font-size:20px}a{color:#0070ee}pre{background:#f1f5fb;border-radius:12px;padding:16px;overflow:auto}code{font-size:14px}table{width:100%;border-collapse:collapse;font-size:15px}td,th{text-align:left;padding:8px 10px 8px 0;border-bottom:1px solid #e3e9f2;vertical-align:top;overflow-wrap:anywhere}small{color:#5c6675;font-weight:600}</style>
<h1>${esc(appName())} API</h1><p>Create a key in <a href="${esc(env.APP_URL)}/settings/api">Settings</a> and choose what it may do. Send it with every call. A key can make 300 calls a minute.</p><pre>${esc(curl("publish_post", { text: "Hello from the API", networks: ["bluesky", "linkedin"] }))}</pre>
<p>Answers are JSON. When something is wrong the answer holds <code>error</code> with the reason. The same list for machines is at <a href="${esc(serverUrl)}/api/openapi.json">openapi.json</a>.</p>
<h2 id="hooks">Webhooks</h2><p>Give an https address to <code>POST /api/v1/hooks</code> and it is called when one of these events happens. Each call carries <code>x-signature: t=TIME,v1=HASH</code>. HASH is the HMAC SHA-256 of <code>TIME.BODY</code> with the secret you got.</p><pre>${esc(curl("hooks", { url: "https://example.com/hook", events: ["form.submitted"] }))}</pre><table><tr><th>Event</th><th>When</th><th>Data</th></tr>${EVENTS.map((e) => `<tr><td><code>${e.type}</code></td><td>${esc(e.label)}</td><td>${esc(e.data.join(", "))}</td></tr>`).join("")}</table>
<h2 id="mcp">AI apps</h2><p>Add <code>${esc(serverUrl)}/mcp</code> as a connector in Claude, ChatGPT or any app that speaks MCP, then sign in.</p>
<h2>Actions</h2>${TOOLS.map((t) => `<h3 id="${t.name}">${esc(t.label)}</h3><small>POST /api/v1/${t.name}. ${KIND[t.risk]}. Needs ${esc(t.perm)}.</small><p>${esc(t.about)}</p>${table(t)}`).join("")}</html>`;
}

// ---- MCP. Clients of the 2026 version carry their version in every request, older ones say hello first. Both work, and nothing is remembered between calls.
const NEW = "2026-07-28", OLD = ["2025-11-25", "2025-06-18", "2025-03-26"], META = "io.modelcontextprotocol/";
let mcpUrl = "", resource = "";
onAddress(() => { mcpUrl = `${serverUrl}/mcp`; resource = `${serverUrl}/.well-known/oauth-protected-resource/mcp`; });
const describe = (t: Tool) => { const s = toolSchema(t); return { name: t.name, title: t.label, description: t.about, inputSchema: { type: "object", ...s }, annotations: { title: t.label, readOnlyHint: t.risk === "read", destructiveHint: t.risk === "send", idempotentHint: t.risk === "read", openWorldHint: t.risk === "send" } }; };
class Rpc extends Error { code: number; http: number; data?: any; constructor(code: number, message: string, http = 200, data?: any) { super(message); this.code = code; this.http = http; this.data = data; } }
async function answer(m: any, c: Context<Env>) {
  const p = m.params ?? {}, v = p._meta?.[`${META}protocolVersion`], info = { name: appName(), version: "1.0.0" }, about = "Marketing workspace: social posts, email, contacts, inbox, videos and results. Read the accounts and contacts you need before you write.", h = (n: string) => c.req.header(n);
  if (v !== undefined || m.method === "server/discover") {
    if (typeof v !== "string" || typeof p._meta?.[`${META}clientCapabilities`] !== "object") throw new Rpc(-32602, "The request does not say which version and abilities the client has", 400);
    const name = h("mcp-name")?.replace(/^=\?base64\?(.*)\?=$/, (_, x) => Buffer.from(x, "base64").toString());
    if (h("mcp-protocol-version") !== v || h("mcp-method") !== m.method || (m.method === "tools/call" && name !== p.name)) throw new Rpc(-32020, "The headers do not match the request", 400);
    if (v !== NEW) throw new Rpc(-32022, "Unsupported protocol version", 400, { supported: [NEW, ...OLD], requested: v });
  }
  const done = (r: any, list = false) => (v ? { resultType: "complete", ...r, ...(list ? { ttlMs: 300_000, cacheScope: "private" } : {}), _meta: { [`${META}serverInfo`]: info } } : r);
  if (m.method === "server/discover") return done({ supportedVersions: [NEW, ...OLD], capabilities: { tools: {} }, instructions: about }, true);
  if (m.method === "initialize" && !v) return { protocolVersion: OLD.includes(p.protocolVersion) ? p.protocolVersion : OLD[0], capabilities: { tools: {} }, serverInfo: info, instructions: about };
  if (m.method === "ping" && !v) return {};
  if (m.method === "tools/list") return done({ tools: mayRun(c.get("perms")).map(describe) }, true);
  if (m.method === "tools/call") {
    const t = mayRun(c.get("perms")).find((x) => x.name === p.name); if (!t) throw new Rpc(-32602, `Unknown tool: ${String(p.name).slice(0, 60)}`);
    try { const out = await runTool(t, p.arguments, callOf(c)); return done({ content: [{ type: "text", text: JSON.stringify(out) }], isError: false }); } catch (e: any) { return done({ content: [{ type: "text", text: words(e) }], isError: true }); }
  }
  throw new Rpc(-32601, "Method not found", v ? 404 : 200);
}

// ---- Sign-in for AI apps (OAuth 2.1 with PKCE)
const LOOP = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/, redirectOk = (u: string) => { try { const x = new URL(u); return !x.hash && !x.username && (x.protocol === "https:" || LOOP.test(u)); } catch { return false; } };
/** Programs on a computer pick a new port every time, so the port of a local address is not compared. */
const same = (a: string, b: string) => { if (a === b) return true; if (!LOOP.test(a) || !LOOP.test(b)) return false; const x = new URL(a), y = new URL(b); return x.hostname === y.hostname && x.pathname === y.pathname && x.search === y.search; };
async function clientOf(cid: string) {
  if (!/^https:\/\/[^/]+\/.+/.test(cid)) return (await owner`select * from oauth_clients where id = ${cid}`)[0] ?? null;
  // The client describes itself on its own website.
  const d = await api(cid, { timeoutMs: 8000 }).catch(() => null), list = z.array(z.string().max(500)).min(1).max(20).safeParse(d?.redirect_uris); if (!d || d.client_id !== cid || !list.success || !list.data.every(redirectOk)) return null;
  return (await owner`insert into oauth_clients (id, name, redirect_uris) values (${cid}, ${String(d.client_name ?? new URL(cid).hostname).slice(0, 80)}, ${list.data}) on conflict (id) do update set name = excluded.name, redirect_uris = excluded.redirect_uris returning *`)[0];
}
// "work" leaves out everything that sends, publishes, deletes, costs credits or acts in another app.
const LEVELS = { read: (p: string) => p.endsWith(".view"), work: (p: string) => !/^workspace\.|\.(delete|send|publish|reply|pay|run|manage|configure|decide|connect)$|^content\.create$/.test(p), all: (p: string) => !p.startsWith("workspace.") } as const;
export const consent = new Hono<Env>().use(requireUser)
  .get("/:request", async (c) => { const r = unsign(c.req.param("request"), "mcp") ?? fail(404, "This request has expired. Start again from the other app."), k = found((await clientOf(r.client_id)) ?? undefined, "App"); return c.json({ name: k.name, host: new URL(r.redirect_uri).host }); })
  .post("/:request", async (c) => {
    const r = unsign(c.req.param("request"), "mcp") ?? fail(404, "This request has expired. Start again from the other app."), b = await body(c, z.object({ allow: z.boolean(), workspace_id: uuid.optional(), level: z.enum(["read", "work", "all"]).default("read") })), to = new URL(r.redirect_uri); if (r.state) to.searchParams.set("state", r.state); to.searchParams.set("iss", serverUrl);
    if (!b.allow) { to.searchParams.set("error", "access_denied"); return c.json({ url: to.href }); }
    const a = b.workspace_id ? await workspaceAccess(c.get("user").id, b.workspace_id) : null; if (!a) return fail(403, "You do not have access to this workspace");
    const code = token(32); await owner`insert into oauth_codes (code_hash, client_id, user_id, workspace_id, permissions, redirect_uri, challenge, resource, expires_at) values (${sha256(code)}, ${r.client_id}, ${c.get("user").id}, ${b.workspace_id!}, ${[...a.permissions].filter(LEVELS[b.level])}, ${r.redirect_uri}, ${r.challenge}, ${r.resource ?? null}, now() + interval '5 minutes')`;
    to.searchParams.set("code", code); return c.json({ url: to.href });
  });

const open = cors({ origin: "*", allowHeaders: ["*"], exposeHeaders: ["www-authenticate"], maxAge: 86_400 });
const about = (c: Context) => c.json({ resource: mcpUrl, authorization_servers: [serverUrl], bearer_methods_supported: ["header"], resource_name: appName(), resource_documentation: `${serverUrl}/api/docs` });
const server = (c: Context) => c.json({ issuer: serverUrl, authorization_endpoint: `${serverUrl}/oauth/authorize`, token_endpoint: `${serverUrl}/oauth/token`, registration_endpoint: `${serverUrl}/oauth/register`, revocation_endpoint: `${serverUrl}/oauth/revoke`, response_types_supported: ["code"], grant_types_supported: ["authorization_code"], token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true });
export const openPublic = new Hono<Env>()
  .use("/.well-known/*", open).use("/mcp", open).use("/oauth/token", open).use("/oauth/register", open)
  .get("/api/openapi.json", (c) => c.json(openapi())).get("/api/docs", (c) => { c.header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'"); return c.html(docs()); })
  .get("/.well-known/oauth-protected-resource", about).get("/.well-known/oauth-protected-resource/mcp", about).get("/.well-known/oauth-authorization-server", server)
  .post("/oauth/register", async (c) => {
    if (!allow(`reg:${clientIp(c)}`, 30, 3_600_000)) return c.json({ error: "too_many_requests" }, 429);
    const p = z.object({ client_name: z.string().trim().max(200).default("App"), redirect_uris: z.array(z.string().max(500)).min(1).max(10) }).safeParse(await c.req.json().catch(() => ({}))); if (!p.success || !p.data.redirect_uris.every(redirectOk)) return c.json({ error: "invalid_redirect_uri", error_description: "Every return address must use https, or be on this computer" }, 400);
    const cid = `app_${token(18)}`, name = p.data.client_name.slice(0, 80); await owner`insert into oauth_clients (id, name, redirect_uris) values (${cid}, ${name}, ${p.data.redirect_uris})`;
    return c.json({ client_id: cid, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: p.data.redirect_uris, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" }, 201);
  })
  .get("/oauth/authorize", async (c) => {
    const q = c.req.query(), k = q.client_id && allow(`authz:${clientIp(c)}`, 60, 600_000) ? await clientOf(q.client_id) : null;
    // Until the return address is known to belong to the client, a mistake is shown here and never sent away.
    if (!k || !k.redirect_uris.some((u: string) => same(u, q.redirect_uri ?? ""))) return c.text("This app is not known here, or its return address does not match. Remove it and add it again.", 400);
    const back = (error: string) => { const u = new URL(q.redirect_uri!); u.searchParams.set("error", error); if (q.state) u.searchParams.set("state", q.state); u.searchParams.set("iss", serverUrl); return c.redirect(u.href); };
    if (q.response_type !== "code") return back("unsupported_response_type"); if (q.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(q.code_challenge ?? "")) return back("invalid_request"); if (q.resource && ![mcpUrl, serverUrl].includes(q.resource.replace(/\/$/, ""))) return back("invalid_target");
    return c.redirect(`${env.APP_URL}/allow/${sign({ client_id: k.id, redirect_uri: q.redirect_uri, state: q.state?.slice(0, 2000), challenge: q.code_challenge, resource: q.resource }, "mcp", 900)}`);
  })
  .post("/oauth/token", async (c) => {
    c.header("cache-control", "no-store"); if (!allow(`tok:${clientIp(c)}`, 120, 600_000)) return c.json({ error: "slow_down" }, 429);
    const b: any = await c.req.parseBody().catch(() => ({})); if (b.grant_type !== "authorization_code") return c.json({ error: "unsupported_grant_type" }, 400);
    const [k] = await owner`delete from oauth_codes where code_hash = ${sha256(String(b.code ?? ""))} returning *, expires_at > now() as fresh`;
    if (!k?.fresh || k.client_id !== b.client_id || k.redirect_uri !== b.redirect_uri || createHash("sha256").update(String(b.code_verifier ?? "")).digest("base64url") !== k.challenge) return c.json({ error: "invalid_grant", error_description: "The code is wrong, used or expired" }, 400);
    const key = `mk_${token(32)}`, [n] = await owner`select name from oauth_clients where id = ${k.client_id}`;
    await inWorkspace(k.workspace_id, async (tx) => { await tx`insert into api_keys (name, prefix, key_hash, permissions, created_by, client_id) values (${n.name}, ${key.slice(0, 9)}, ${sha256(key)}, ${k.permissions}, ${k.user_id}, ${k.client_id})`; await audit(tx, { type: "user", id: k.user_id }, "app.allowed", undefined, { name: n.name }); });
    return c.json({ access_token: key, token_type: "Bearer" });
  })
  .post("/oauth/revoke", async (c) => { const b: any = await c.req.parseBody().catch(() => ({})); await owner`update api_keys set revoked_at = now() where key_hash = ${sha256(String(b.token ?? ""))} and client_id is not null`; return c.json({}); })
  .on(["GET", "DELETE"], "/mcp", (c) => c.json({ error: "Send requests with POST" }, 405, { allow: "POST" }))
  .post("/mcp", async (c, next) => { if (!/^Bearer mk_\S+$/.test(c.req.header("authorization") ?? "")) return c.json({ error: "Sign in to continue" }, 401, { "www-authenticate": `Bearer resource_metadata="${resource}"` }); try { return await requireWorkspace(c, next); } catch (e: any) { if (e.status === 401) return c.json({ error: e.message }, 401, { "www-authenticate": `Bearer error="invalid_token", resource_metadata="${resource}"` }); throw e; } }, async (c) => {
    const m: any = await c.req.json().catch(() => null), bad = (id: any, code: number, message: string, http: any = 200, data?: any) => c.json({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }, http);
    if (!m || Array.isArray(m) || m.jsonrpc !== "2.0" || typeof m.method !== "string") return bad(null, m ? -32600 : -32700, m ? "Send one request at a time" : "That is not JSON", 400); if (m.id === undefined) return c.body(null, 202);
    try { return c.json({ jsonrpc: "2.0", id: m.id, result: await answer(m, c) }); } catch (e: any) { if (e instanceof Rpc) return bad(m.id, e.code, e.message, e.http, e.data); console.error("[mcp]", e); return bad(m.id, -32603, "Something failed on our side"); }
  });
