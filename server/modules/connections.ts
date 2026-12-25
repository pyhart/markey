import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { auth } from "../auth.ts";
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { env } from "../env.ts";
import { allow } from "../lib/limit.ts";
import { platformApp, platformAppKeys, telegramBot } from "../lib/platform.ts";
import { blueskyClient, onTelegram, REDIRECT, SELF, telegramStart } from "../lib/signin.ts";
import { appKey, markDead, oauthApp, openConnection, saveSecret, withConnection } from "../lib/connections.ts";
import { type Env, audit, body, can, db, emit, fail, found, id, need, requireWorkspace, workspaceAccess } from "../lib/http.ts";
import { loop } from "../lib/jobs.ts";
import { api, ApiError } from "../lib/net.ts";
import { type Account, type Field, PROVIDERS, provider } from "../lib/providers.ts";
import { runConnector } from "../lib/runner.ts";
import { decryptSecret, encryptSecret, token } from "../lib/vault.ts";
void getCookie;

// Names and hints are tidied for reading. Option values are left alone, because the services need them unchanged.
export const CATALOGUE: any[] = JSON.parse(readFileSync(fileURLToPath(new URL("../lib/catalogue.json", import.meta.url)), "utf8"), (k, v) => (typeof v === "string" && ["label", "help", "aiHelp"].includes(k) ? v.replace(/\s*\u2014\s*/g, ", ") : v));
export const piece = (id: string) => CATALOGUE.find((p) => p.id === id);
const NATIVE_TWIN = new Set(["discord", "ghostcms", "wordpress", "telegram-bot", "resend", "sendgrid"]);
const pieceAuth = new Map<string, any[]>();
async function authDefs(ws: string, name: string): Promise<any[]> {
  if (!pieceAuth.has(name)) { const m = await runConnector(ws, { op: "metadata", piece: name }); pieceAuth.set(name, (Array.isArray(m.auth) ? m.auth : [m.auth]).filter(Boolean)); }
  return pieceAuth.get(name)!;
}
const plainHelp = (s?: string) => s?.replace(/\*\*|`/g, "").replace(/\s*\u2014\s*/g, ", ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim() || undefined;
const fieldsOf = (d: any): Field[] => {
  if (d.type === "SECRET_TEXT") return [{ key: "value", label: d.displayName ?? "API key", type: "password", hint: plainHelp(d.description) }];
  if (d.type === "BASIC_AUTH") return [{ key: "username", label: d.username?.displayName ?? "Username" }, { key: "password", label: d.password?.displayName ?? "Password", type: "password" }];
  return Object.entries<any>(d.props ?? {}).filter(([, p]) => p.type !== "MARKDOWN").map(([key, p]) => ({ key, label: p.displayName, type: p.type === "SECRET_TEXT" ? "password" : p.type === "NUMBER" ? "number" : p.type === "CHECKBOX" ? "checkbox" : "text", optional: !p.required, hint: plainHelp(p.description), options: p.options?.options }) as any);
};
/** The stored secret in the shape the connector code expects. */
export const pieceCredential = (s: any) => (s.type === "OAUTH2" ? { type: "OAUTH2", access_token: s.access_token, refresh_token: undefined, props: s.props ?? {}, data: s.data ?? {}, scope: s.scope, token_type: s.token_type } : s);
export async function runPiece(ws: string, connectionId: string | null, job: { piece: string; name: string; props?: any; store?: any; timeoutMs?: number; onFile?: any }) {
  const call = (auth?: any) => runConnector<{ output: any; writes: any }>(ws, { op: "action", piece: job.piece, name: job.name, props: job.props, store: job.store, auth }, { timeoutMs: job.timeoutMs, onFile: job.onFile });
  return connectionId ? withConnection(ws, connectionId, (c) => { if (c.provider !== `piece:${job.piece}`) throw new ApiError("This account belongs to another app", 0, false); return call(pieceCredential(c.secret)); }) : call();
}

async function store(tx: Tx, ws: string, user: string, prov: string, a: Account, kind: string) {
  const [old] = await tx`select id from connections where provider = ${prov} and external_id = ${a.externalId}`;
  const [r] = old ? await tx`update connections set name = ${a.name}, config = config || ${tx.json(a.config ?? {})}, enabled = true, rate_limited_until = null where id = ${old.id} returning id, name` : await tx`insert into connections (provider, name, external_id, auth_kind, config, created_by) values (${prov}, ${a.name}, ${a.externalId}, ${kind}, ${tx.json(a.config ?? {})}, ${user}) returning id, name`;
  await saveSecret(tx, ws, r.id, a.secret, a.expiresAt); await tx`update connections set last_checked_at = now() where id = ${r.id}`;
  await emit(tx, { type: "connection.added", subject: { type: "connection", id: r.id }, actor: user, data: { name: a.name, provider: prov } });
  return r.id as string;
}
const afterConnect: ((ws: string, id: string, provider: string) => Promise<void>)[] = [];
/** Modules add setup work here, such as subscribing a page to message webhooks. */
export const onConnected = (fn: (ws: string, id: string, provider: string) => Promise<void>) => afterConnect.push(fn);
async function connected(ws: string, ids: string[], prov: string) { for (const i of ids) for (const f of afterConnect) await f(ws, i, prov).catch(async (e) => { await inWorkspace(ws, (tx) => tx`update connections set last_error = ${String(e.message).slice(0, 300)} where id = ${i}`); }); }

const view = (tx: Tx) => tx`id, provider, name, external_id, auth_kind, config - 'sns_topic' as config, enabled, status, last_error, last_checked_at, token_expires_at, rate_limited_until, case when calls_day = current_date then calls_today else 0 end as calls_today, created_at`;
export async function checkConnection(ws: string, cid: string) {
  let error: string | null = null, dead = false;
  try {
    const c = await openConnection(ws, cid);
    if (c.provider.startsWith("piece:")) { if (c.secret.type !== "OAUTH2") { const r = await runConnector(ws, { op: "validate", piece: c.provider.slice(6), auth: pieceCredential(c.secret) }); if (!r.valid) { error = r.error ?? "The key was refused"; dead = true; } } }
    else if (c.provider !== "webchat") await provider(c.provider)!.test(c.secret, c.config);
  } catch (e: any) { error = e.message; dead = e instanceof ApiError && e.status === 401; }
  if (dead) await markDead(ws, cid, error!);
  else await inWorkspace(ws, (tx) => tx`update connections set status = ${error ? "error" : "connected"}, last_error = ${error}, last_checked_at = now() where id = ${cid} and status <> 'needs_reconnect'`);
  return { ok: !error, error };
}
export const connections = new Hono<Env>().use(requireWorkspace)
  .get("/", can("integrations.view"), async (c) => c.json(await db(c, (tx) => tx`select ${view(tx)} from connections where auth_kind <> 'none' order by created_at`)))
  .get("/providers", can("integrations.view"), async (c) => {
    const apps = new Set((await db(c, (tx) => tx`select provider from oauth_apps`)).map((r) => r.provider).concat(platformAppKeys()));
    return c.json([...PROVIDERS.map((p) => ({ id: p.id, name: p.name, category: p.category, needs: p.needs, paid: p.paid, kind: p.oauth || SELF[p.id] || p.id === "telegram" ? "oauth" : "fields", fields: p.fields, app: p.oauth ? { key: appKey(p.id), ready: apps.has(appKey(p.id)) } : SELF[p.id] ? { ready: true } : p.id === "telegram" ? { key: "telegram", ready: !!telegramBot() } : undefined })),
      ...CATALOGUE.filter((p) => !NATIVE_TWIN.has(p.id)).map((p) => ({ id: `piece:${p.id}`, name: p.name, category: "apps", description: p.description, logo: p.logo, actions: p.actions.length, triggers: p.triggers.length, kind: "piece" }))]);
  })
  .get("/pieces/:piece", can("integrations.view"), async (c) => { const p = found(piece(c.req.param("piece")), "App"); return c.json(p); })
  .get("/pieces/:piece/auth", can("integrations.connect"), async (c) => {
    const p = found(piece(c.req.param("piece")), "App"), [app] = await db(c, (tx) => tx`select 1 from oauth_apps where provider = ${`piece:${p.id}`}`), defs = await authDefs(c.get("ws"), p.id);
    return c.json({ methods: defs.map((d, i) => ({ index: i, type: d.type, label: d.type === "OAUTH2" ? "Sign in" : d.type === "SECRET_TEXT" ? "API key" : d.displayName ?? "Details", help: plainHelp(d.description), fields: d.type === "OAUTH2" ? fieldsOf(d) : fieldsOf(d), app: d.type === "OAUTH2" ? { key: `piece:${p.id}`, ready: !!app || !!platformApp(`piece:${p.id}`), redirect: REDIRECT } : undefined })) });
  })
  // Developer apps
  .get("/apps", can("integrations.manage"), async (c) => c.json(await db(c, (tx) => tx`select provider, client_id, created_at from oauth_apps order by provider`)))
  .put("/apps/:key", can("integrations.manage"), async (c) => {
    const key = c.req.param("key"), b = await body(c, z.object({ client_id: z.string().trim().min(1), client_secret: z.string().trim().min(1), extra: z.record(z.string(), z.any()).default({}) }));
    if (!PROVIDERS.some((p) => p.oauth && appKey(p.id) === key) && !(key.startsWith("piece:") && piece(key.slice(6)))) fail(404, "Unknown app");
    await db(c, async (tx) => { const [r] = await tx`insert into oauth_apps (provider, client_id, secret) values (${key}, ${b.client_id}, ''::bytea) on conflict (workspace_id, provider) do update set client_id = excluded.client_id returning id`; const secretKeys = PROVIDERS.filter((p) => appKey(p.id) === key).flatMap((p) => p.oauth?.appFields ?? []).filter((f) => f.type === "password").map((f) => f.key), sec: any = {}, open: any = {}; for (const [k, v] of Object.entries(b.extra)) (secretKeys.includes(k) ? sec : open)[k] = v; await tx`update oauth_apps set secret = ${await encryptSecret(c.get("ws"), r.id, { client_secret: b.client_secret, extra: sec })}, extra = ${tx.json(open)} where id = ${r.id}`; await audit(tx, c.get("actor"), "developer_app.saved", { type: "oauth_app", id: r.id }, { provider: key }); });
    return c.json({ ok: true });
  })
  .delete("/apps/:key", can("integrations.manage"), async (c) => { await db(c, (tx) => tx`delete from oauth_apps where provider = ${c.req.param("key")}`); return c.json({ ok: true }); })
  // Connect with typed details
  .post("/fields/:provider", can("integrations.connect"), async (c) => {
    const pid = c.req.param("provider"), f: any = await body(c, z.object({ method: z.number().int().optional(), values: z.record(z.string(), z.any()) })), ws = c.get("ws"); let acc: Account;
    try {
      if (pid.startsWith("piece:")) {
        const name = pid.slice(6), p = found(piece(name), "App"), d = (await authDefs(ws, name))[f.method ?? 0]; if (!d || d.type === "OAUTH2") fail(422, "Choose how to connect");
        for (const x of fieldsOf(d)) if (!x.optional && x.type !== "checkbox" && !f.values[x.key]) fail(422, `${x.label} is needed`);
        const secret = d.type === "SECRET_TEXT" ? { type: d.type, secret_text: f.values.value } : d.type === "BASIC_AUTH" ? { type: d.type, username: f.values.username, password: f.values.password } : { type: d.type, props: f.values };
        const r = await runConnector(ws, { op: "validate", piece: name, auth: secret }); if (!r.valid) fail(422, r.error ?? "The key was refused");
        acc = { externalId: `m:${createHash("sha256").update(JSON.stringify(secret)).digest("hex").slice(0, 16)}`, name: f.values.name || p.name, secret, config: { checked: r.checked } };
      } else { const p = found(provider(pid), "Provider"); if (!p.connect) fail(422, "This one connects by signing in"); for (const x of p.fields ?? []) if (!x.optional && x.type !== "checkbox" && !f.values[x.key] && !x.placeholder?.match(/^\d+$/)) fail(422, `${x.label} is needed`); acc = await p.connect!(f.values); }
    } catch (e: any) { if (e instanceof ApiError) fail(422, e.message); throw e; }
    const cid = await db(c, async (tx) => { const i = await store(tx, ws, c.get("user").id, pid, acc, "fields"); await audit(tx, c.get("actor"), "connection.added", { type: "connection", id: i }, { provider: pid, name: acc.name }); return i; });
    await connected(ws, [cid], pid); return c.json({ id: cid, name: acc.name });
  })
  // Connect by signing in
  .post("/oauth/:provider", can("integrations.connect"), async (c) => {
    const pid = c.req.param("provider"), b: any = await body(c, z.object({ props: z.record(z.string(), z.any()).default({}), method: z.number().int().optional() })), ws = c.get("ws"), sid = token(), verifier = token(48);
    if (!allow(`signin:${c.get("user").id}`, 40, 600_000)) fail(429, "Wait a few minutes before you try again");
    if (pid === "telegram") { if (!telegramBot()) fail(409, "Telegram sign in is not switched on yet"); return c.json(await telegramStart(ws, c.get("user").id)); }
    if (SELF[pid]) { try { const r = await SELF[pid].start(sid, String(b.props.instance ?? "").slice(0, 200)); await owner`insert into oauth_states (id, workspace_id, user_id, provider, verifier, params) values (${sid}, ${ws}, ${c.get("user").id}, ${pid}, 'self', ${owner.json({ keep: Buffer.from(await encryptSecret(ws, sid, r.keep)).toString("base64") })})`; return c.json({ url: r.url }); } catch (e: any) { if (e instanceof ApiError) fail(422, e.message); throw e; } }
    const url = await db(c, async (tx) => {
      const app = await oauthApp(tx, ws, pid); if (!app) return fail(409, "This sign in is not switched on yet");
      let o: any = provider(pid)?.oauth, fill = (s: string) => s;
      if (pid.startsWith("piece:")) { const d = (await authDefs(ws, pid.slice(6))).find((x) => x.type === "OAUTH2"); if (!d) fail(422, "This app has no sign in"); fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => { const v = String(b.props[k] ?? ""); if (!/^[\w.-]+$/.test(v)) fail(422, `${d.props?.[k]?.displayName ?? k} is not valid`); return v; }); o = { authorize: fill(d.authUrl), scopes: d.scope ?? [], pkce: d.pkce, extra: d.extra ?? {} }; }
      if (!o) return fail(422, "This one does not use sign in");
      const u = new URL(o.authorize); u.searchParams.set("response_type", "code"); u.searchParams.set(o.idParam ?? "client_id", app.id); u.searchParams.set("redirect_uri", REDIRECT); u.searchParams.set("state", sid);
      const scopes = pid === "linkedin" && app.extra?.pages ? [...o.scopes, "w_organization_social", "r_organization_social", "rw_organization_admin"] : o.scopes; if (scopes.length) u.searchParams.set("scope", scopes.map(fill).join(o.scopeSep ?? " "));
      if (o.pkce) { u.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url")); u.searchParams.set("code_challenge_method", "S256"); }
      for (const [k, v] of Object.entries<any>(o.extra ?? {})) u.searchParams.set(k, v); return u.href;
    });
    await owner`insert into oauth_states (id, workspace_id, user_id, provider, verifier, params) values (${sid}, ${ws}, ${c.get("user").id}, ${pid}, ${verifier}, ${owner.json(b.props)})`;
    return c.json({ url });
  })
  .get("/telegram/:state", can("integrations.connect"), async (c) => { const [s] = await owner`select params, expires_at < now() as over from oauth_states where id = ${c.req.param("state")} and provider = 'telegram' and workspace_id = ${c.get("ws")} and user_id = ${c.get("user").id}`; return c.json(s ? { step: s.params.done ? "done" : s.over ? "over" : s.params.from ? "choose" : "open", name: s.params.name, id: s.params.done } : { step: "over" }); })
  .get("/oauth/pick/:state", can("integrations.connect"), async (c) => { const [s] = await owner`select * from oauth_states where id = ${c.req.param("state")} and workspace_id = ${c.get("ws")} and user_id = ${c.get("user").id} and accounts is not null and expires_at > now()`; if (!s) return fail(404, "This sign in has expired. Start again."); const list = await decryptSecret<Account[]>(s.workspace_id, s.id, s.accounts); return c.json({ provider: s.provider, accounts: list.map((a) => ({ id: a.externalId, name: a.name })) }); })
  .post("/oauth/pick/:state", can("integrations.connect"), async (c) => {
    const b = await body(c, z.object({ ids: z.array(z.string()).min(1) })), ws = c.get("ws"), [s] = await owner`delete from oauth_states where id = ${c.req.param("state")} and workspace_id = ${ws} and user_id = ${c.get("user").id} and accounts is not null and expires_at > now() returning *`; if (!s) return fail(404, "This sign in has expired. Start again.");
    const list = await decryptSecret<any[]>(ws, s.id, s.accounts), ids = await db(c, async (tx) => { const out: string[] = []; for (const a of list.filter((x) => b.ids.includes(x.externalId))) out.push(await store(tx, ws, c.get("user").id, s.provider, { ...a, expiresAt: a.expiresAt ? new Date(a.expiresAt) : null }, "oauth")); await audit(tx, c.get("actor"), "connection.added", undefined, { provider: s.provider, count: out.length }); return out; });
    await connected(ws, ids, s.provider); return c.json({ ids });
  })
  .post("/:id/check", can("integrations.view"), async (c) => { const i = id(c); found((await db(c, (tx) => tx`select 1 from connections where id = ${i}`))[0], "Account"); return c.json(await checkConnection(c.get("ws"), i)); })
  .patch("/:id", can("integrations.connect"), async (c) => { const b: any = await body(c, z.object({ enabled: z.boolean().optional(), name: z.string().trim().min(1).max(120).optional() })); return c.json(found(await db(c, async (tx) => { const [r] = await tx`update connections set ${tx(b)} where id = ${id(c)} returning ${view(tx)}`; await audit(tx, c.get("actor"), "connection.changed", { type: "connection", id: id(c) }, b); return r; }), "Account")); })
  .delete("/:id", can("integrations.manage"), async (c) => { await db(c, async (tx) => { const [r] = await tx`delete from connections where id = ${id(c)} returning name, provider`; found(r, "Account"); await audit(tx, c.get("actor"), "connection.removed", { type: "connection", id: id(c) }, r); }); return c.json({ ok: true }); })
  .post("/pieces/:piece/options", can("integrations.view"), async (c) => { const p = found(piece(c.req.param("piece")), "App"), b: any = await body(c, z.object({ connection_id: z.string().uuid().nullish(), name: z.string(), prop: z.string(), trigger: z.boolean().optional(), props: z.record(z.string(), z.any()).default({}), search: z.string().optional() })), ws = c.get("ws"), job: any = { op: "options", piece: p.id, name: b.name, prop: b.prop, trigger: b.trigger, props: b.props, search: b.search };
    try { return c.json(b.connection_id ? await withConnection(ws, b.connection_id, (k) => runConnector(ws, { ...job, auth: pieceCredential(k.secret) }, { timeoutMs: 30_000 })) : await runConnector(ws, job, { timeoutMs: 30_000 })); } catch (e: any) { return c.json({ options: [], disabled: true, placeholder: e.message }); } })
  .post("/pieces/:piece/run", can("integrations.connect"), async (c) => { need(c, "automations.run"); const p = found(piece(c.req.param("piece")), "App"), b: any = await body(c, z.object({ connection_id: z.string().uuid().nullish(), name: z.string(), props: z.record(z.string(), z.any()).default({}) })); await db(c, (tx) => audit(tx, c.get("actor"), "connector.run", undefined, { app: p.id, action: b.name })); try { return c.json({ output: (await runPiece(c.get("ws"), b.connection_id ?? null, { piece: p.id, name: b.name, props: b.props })).output }); } catch (e: any) { return fail(422, e.message); } });

/** The browser comes back here after signing in. The person must be the one who started it. */
export const oauthPublic = new Hono().get("/oauth/bluesky.json", async (c) => c.json(await blueskyClient())).get("/oauth/callback", async (c) => {
  // Bluesky sends local installs back to 127.0.0.1, where the session of localhost is not known.
  if (/^127\.0\.0\.1(:|$)/.test(c.req.header("host") ?? "") && new URL(REDIRECT).hostname === "localhost") return c.redirect(`${REDIRECT}?${new URL(c.req.url).searchParams}`);
  const back = (q: Record<string, string>) => c.redirect(`${env.APP_URL}/integrations?${new URLSearchParams(q)}`), q = c.req.query(); q.code ||= q.auth_code;
  const s = await auth.api.getSession({ headers: c.req.raw.headers }); if (!s) return back({ error: "Sign in again, then retry" });
  const [st] = await owner`select * from oauth_states where id = ${q.state ?? ""} and user_id = ${s.user.id} and accounts is null and expires_at > now()`; if (!st) return back({ error: "This sign in has expired. Start again." });
  if (q.error || !q.code) { await owner`delete from oauth_states where id = ${st.id}`; return back({ error: (q.error_description ?? q.error ?? "The sign in was cancelled").slice(0, 300) }); }
  if (!(await workspaceAccess(s.user.id, st.workspace_id))?.permissions.has("integrations.connect")) return back({ error: "Your role cannot add accounts" });
  const [won] = await owner`update oauth_states set verifier = null where id = ${st.id} and verifier is not null returning id`; if (!won) return back({ error: "This sign in was already used" });
  if (SELF[st.provider]) try {
    const a = await SELF[st.provider].finish(q, await decryptSecret(st.workspace_id, st.id, Buffer.from(st.params.keep, "base64"))), cid = await inWorkspace(st.workspace_id, async (tx) => { const i = await store(tx, st.workspace_id, s.user.id, st.provider, a, "oauth"); await audit(tx, { type: "user", id: s.user.id, name: s.user.name }, "connection.added", { type: "connection", id: i }, { provider: st.provider, name: a.name }); return i; });
    await owner`delete from oauth_states where id = ${st.id}`; await connected(st.workspace_id, [cid], st.provider); return back({ added: a.name });
  } catch (e: any) { await owner`delete from oauth_states where id = ${st.id}`; return back({ error: String(e.message).slice(0, 300) }); }
  try {
    const ws = st.workspace_id, pid = st.provider, app = (await inWorkspace(ws, (tx) => oauthApp(tx, ws, pid)))!; let list: Account[];
    const isPiece = pid.startsWith("piece:"), d = isPiece ? (await authDefs(ws, pid.slice(6))).find((x) => x.type === "OAUTH2") : null, o: any = isPiece ? { token: d.tokenUrl.replace(/\{(\w+)\}/g, (_: any, k: string) => st.params[k]), pkce: d.pkce, basic: d.authorizationMethod === "HEADER" } : provider(pid)!.oauth;
    const t: any = o.json ? (await api(o.token, { json: { app_id: app.id, secret: app.secret, auth_code: q.code } }).then((r: any) => { if (r.code) throw new Error(r.message); return r.data; })) : await api(o.token, { headers: o.basic ? { authorization: "Basic " + Buffer.from(`${encodeURIComponent(app.id)}:${encodeURIComponent(app.secret)}`).toString("base64") } : {}, form: { grant_type: "authorization_code", code: q.code.replace(/#_$/, ""), redirect_uri: REDIRECT, ...(o.basic ? {} : { [o.idParam ?? "client_id"]: app.id, client_secret: app.secret }), ...(o.pkce ? { code_verifier: st.verifier } : {}) } });
    const tok = t.data?.[0]?.access_token ? t.data[0] : t; if (!tok.access_token && !tok.authed_user?.access_token) throw new Error(tok.error_description ?? tok.error ?? "No token came back");
    if (isPiece) { const { access_token, refresh_token, expires_in, scope, token_type, ...data } = tok; list = [{ externalId: `o:${createHash("sha256").update(String(data.team?.id ?? data.instance_url ?? data.hub_id ?? data.workspace_id ?? refresh_token ?? access_token)).digest("hex").slice(0, 16)}`, name: [piece(pid.slice(6)).name, data.team?.name ?? data.workspace_name].filter(Boolean).join(": "), secret: { type: "OAUTH2", access_token, refresh_token, scope, token_type, data, props: st.params, client_id: app.id, client_secret: app.secret, oauth: { token: o.token, basic: o.basic } }, expiresAt: expires_in ? new Date(Date.now() + expires_in * 1000) : null }]; }
    else list = await provider(pid)!.oauth!.accounts(tok, app);
    if (!list.length) throw new Error("No accounts were found on this sign in");
    await owner`update oauth_states set accounts = ${await encryptSecret(ws, st.id, list)} where id = ${st.id}`;
    return back({ pick: st.id });
  } catch (e: any) { await owner`delete from oauth_states where id = ${st.id}`; return back({ error: String(e.message).slice(0, 300) }); }
});
// Look at each account every six hours, so a lost login is found before a post fails.
loop(60_000, async () => { for (const k of await owner`select id, workspace_id from connections where enabled and auth_kind <> 'none' and status <> 'needs_reconnect' and coalesce(last_checked_at, 'epoch') < now() - interval '6 hours' order by last_checked_at nulls first limit 10`) await checkConnection(k.workspace_id, k.id).catch(() => {}); });
onTelegram(async (tx, ws, user, a) => { const i = await store(tx, ws, user, "telegram", a, "bot"); await audit(tx, { type: "user", id: user }, "connection.added", { type: "connection", id: i }, { provider: "telegram", name: a.name }); return i; });
