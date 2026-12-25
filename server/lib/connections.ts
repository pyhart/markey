// Opens stored accounts. Refreshes tokens under a row lock, so rotating refresh tokens are never used twice.
import { inWorkspace, type Tx } from "../db/client.ts";
import { api, ApiError } from "./net.ts";
import { emit, notify, usersWith } from "./http.ts";
import { platformApp, telegramBot } from "./platform.ts";
import { bearer, provider } from "./providers.ts";
import { blueskyRefresh } from "./signin.ts";
import { decryptSecret, encryptSecret } from "./vault.ts";

export type Conn = { id: string; ws: string; provider: string; name: string; external_id: string; config: any; secret: any; enabled: boolean };
export async function oauthApp(tx: Tx, ws: string, providerId: string) {
  // Related products share one developer app: people should not enter the same Meta or Google keys five times.
  const shared: Record<string, string> = { facebook: "meta", messenger: "meta", meta_ads: "meta", instagram: "instagram", instagram_dm: "instagram", youtube: "google", search_console: "google", google_ads: "google", linkedin_ads: "linkedin", };
  const k = shared[providerId] ?? providerId, [a] = await tx`select * from oauth_apps where provider = ${k}`;
  // Normally the owner of the platform set the app once. A workspace may still bring its own.
  const p = platformApp(k); if (!a) return p ? { id: p.client_id, secret: p.client_secret, extra: p.extra ?? {} } : null;
  const s = await decryptSecret(ws, a.id, a.secret); return { id: a.client_id as string, secret: s.client_secret as string, extra: { ...a.extra, ...s.extra } };
}
export const appKey = (id: string) => (["facebook", "messenger", "meta_ads"].includes(id) ? "meta" : ["instagram", "instagram_dm"].includes(id) ? "instagram" : ["youtube", "search_console", "google_ads"].includes(id) ? "google" : id === "linkedin_ads" ? "linkedin" : id);

export async function saveSecret(tx: Tx, ws: string, id: string, secret: any, expiresAt?: Date | null) {
  await tx`update connections set secret = ${await encryptSecret(ws, id, secret)}, token_expires_at = ${expiresAt ?? null}, status = 'connected', last_error = null where id = ${id}`;
}
const REFRESH_EARLY: Record<string, number> = { instagram: 7 * 864e5, instagram_dm: 7 * 864e5, threads: 7 * 864e5 };
export async function openConnection(ws: string, id: string, force = false): Promise<Conn> {
  let dead: string | null = null;
  const conn = await inWorkspace(ws, async (tx) => {
    let [r] = await tx`select * from connections where id = ${id}`;
    if (!r) throw new ApiError("This account is no longer connected", 0, false);
    if (!r.enabled) throw new ApiError(`${r.name} is turned off`, 0, false);
    if (r.status === "needs_reconnect") throw new ApiError(`${r.name} needs to be connected again`, 401, false);
    if (secretOfBot(r)) return { id: r.id, ws, provider: r.provider, name: r.name, external_id: r.external_id, config: r.config, secret: await botSecret(ws, r), enabled: r.enabled } as Conn;
    const early = REFRESH_EARLY[r.provider] ?? 120_000, due = (x: any) => x.token_expires_at && +x.token_expires_at - Date.now() < early;
    let secret = r.secret ? await decryptSecret(ws, r.id, r.secret) : {};
    if (r.secret && (force || due(r))) {
      const seen = Buffer.from(r.secret).toString("base64");
      [r] = await tx`select * from connections where id = ${id} for update`;
      secret = await decryptSecret(ws, r.id, r.secret);
      const already = Buffer.from(r.secret).toString("base64") !== seen; // someone else refreshed while we waited
      if (!already) {
        try { const n = await refresh(tx, ws, r, secret); if (n) { secret = n.secret; await saveSecret(tx, ws, id, secret, n.expiresAt); } else if (r.token_expires_at && +r.token_expires_at < Date.now()) dead = "The sign-in expired"; }
        catch (e: any) { if (isDeadLogin(e)) dead = e.message; else if (!r.token_expires_at || +r.token_expires_at < Date.now()) throw e; }
      }
    }
    return { id: r.id, ws, provider: r.provider, name: r.name, external_id: r.external_id, config: r.config, secret, enabled: r.enabled } as Conn;
  });
  if (dead) { await markDead(ws, id, dead); throw new ApiError(`${conn.name} needs to be connected again`, 401, false); }
  return conn;
}
const secretOfBot = (r: any) => r.provider === "telegram" && !!r.secret;
/** Channels connected through the bot of the platform hold no token of their own. */
async function botSecret(ws: string, r: any) { const s = await decryptSecret(ws, r.id, r.secret); if (!s.platform) return s; const b = telegramBot(); if (!b) throw new ApiError("Telegram is switched off on this platform", 0, false); return { access_token: b.token }; }
const isDeadLogin = (e: any) => e instanceof ApiError && (/invalid_grant|invalid_request/.test(JSON.stringify(e.body ?? "")) || (e.status === 400 && /ExpiredToken|InvalidToken/.test(JSON.stringify(e.body ?? ""))) || (e.status === 400 && e.body?.error?.code === 190));
async function refresh(tx: Tx, ws: string, r: any, s: any): Promise<{ secret: any; expiresAt: Date | null } | null> {
  const at = (n?: number) => (n ? new Date(Date.now() + n * 1000) : null);
  if (r.provider === "bluesky") {
    if (s.dpop) return blueskyRefresh(s);
    let n; try { n = await api(`${r.config.service}/xrpc/com.atproto.server.refreshSession`, { method: "POST", headers: bearer(s.refresh_token) }); }
    catch { n = await api(`${r.config.service}/xrpc/com.atproto.server.createSession`, { json: { identifier: r.config.did, password: s.password } }); }
    return { secret: { ...s, access_token: n.accessJwt, refresh_token: n.refreshJwt }, expiresAt: at(5400) };
  }
  const o = r.provider.startsWith("piece:") ? s.oauth : provider(r.provider)?.oauth; if (!o) return null;
  const app = r.provider.startsWith("piece:") ? { id: s.client_id, secret: s.client_secret } : await oauthApp(tx, ws, r.provider); if (!app) return null;
  if (o.refresh) { const n = await o.refresh(s, app); return { secret: { ...s, access_token: n.access_token }, expiresAt: at(n.expires_in) }; }
  if (!s.refresh_token) return null;
  const n = await api(o.token, { headers: o.basic ? { authorization: "Basic " + Buffer.from(`${encodeURIComponent(app.id)}:${encodeURIComponent(app.secret)}`).toString("base64") } : {}, form: { grant_type: "refresh_token", refresh_token: s.refresh_token, ...(o.basic ? {} : { [o.idParam ?? "client_id"]: app.id, client_secret: app.secret }) } });
  if (!n.access_token) throw new ApiError("The refresh answer had no token", 400, false, undefined, n);
  return { secret: { ...s, ...Object.fromEntries(Object.entries(n).filter(([, v]) => v !== null && v !== "")) }, expiresAt: at(n.expires_in) };
}
export async function markDead(ws: string, id: string, why: string) {
  const users = await usersWith(ws, "integrations.connect");
  await inWorkspace(ws, async (tx) => {
    const [c] = await tx`update connections set status = 'needs_reconnect', last_error = ${why} where id = ${id} and status <> 'needs_reconnect' returning name, provider`;
    if (!c) return;
    await emit(tx, { type: "connection.lost", subject: { type: "connection", id }, data: { name: c.name, provider: c.provider } });
    await notify(tx, users, { kind: "connection", title: `${c.name} needs to be connected again`, body: why, link: "/integrations" });
  });
}
/** Runs a call with a stored account: one refresh and one retry after a 401, and a shared pause after a rate limit. */
export async function withConnection<T>(ws: string, id: string, fn: (c: Conn) => Promise<T>): Promise<T> {
  const [lim] = await inWorkspace(ws, (tx) => tx`update connections set calls_today = case when calls_day = current_date then calls_today + 1 else 1 end, calls_day = current_date where id = ${id} returning rate_limited_until, name`);
  if (lim?.rate_limited_until && +lim.rate_limited_until > Date.now()) throw new ApiError(`${lim.name} asked us to slow down`, 429, true, +lim.rate_limited_until - Date.now());
  let c = await openConnection(ws, id);
  try { return await fn(c); }
  catch (e: any) {
    if (e instanceof ApiError && e.status === 429) await inWorkspace(ws, (tx) => tx`update connections set rate_limited_until = now() + make_interval(secs => ${Math.min(86400, Math.max(5, (e.retryAfterMs ?? 60_000) / 1000))}) where id = ${id}`);
    const expired = e instanceof ApiError && (e.status === 401 || e.body?.error?.code === 190 || /ExpiredToken/.test(JSON.stringify(e.body ?? "")));
    if (!expired) throw e;
    const before = JSON.stringify(c.secret);
    c = await openConnection(ws, id, true);
    if (JSON.stringify(c.secret) === before) { await markDead(ws, id, e.message); throw e; }
    try { return await fn(c); } catch (e2: any) { if (e2 instanceof ApiError && e2.status === 401) await markDead(ws, id, e2.message); throw e2; }
  }
}
