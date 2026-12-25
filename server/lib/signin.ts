// Sign-ins that need no developer app from anyone: Bluesky and Mastodon register this server by themselves,
// and Telegram works through the one bot of the platform.
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { onAddress, publicUrl, serverUrl } from "../env.ts";
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { loop } from "./jobs.ts";
import { api, ApiError, jwt } from "./net.ts";
import { appName, loadPlatform, saveSetting, setting, telegramBot } from "./platform.ts";
import { type Account, cleanHost, provider } from "./providers.ts";
import { token } from "./vault.ts";

export let REDIRECT = "";
const s256 = (v: string) => createHash("sha256").update(v).digest("base64url"), newKey = () => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }) as any;

// ---- Bluesky
const SCOPE = "atproto transition:generic", ENTRY = "https://bsky.social";
/** Bluesky reads our description from a public https address. On a local computer it accepts a fixed local name instead. */
let open = false, back = "", CLIENT = "";
onAddress(() => {
  REDIRECT = `${serverUrl}/oauth/callback`; const local = REDIRECT.replace("//localhost", "//127.0.0.1");
  open = /^https:/.test(publicUrl) && !/\/\/(localhost|127\.|\[::1\])/.test(publicUrl);
  back = open ? `${publicUrl}/oauth/callback` : local;
  CLIENT = open ? `${publicUrl}/oauth/bluesky.json` : `http://localhost?redirect_uri=${encodeURIComponent(local)}&scope=${encodeURIComponent(SCOPE)}`;
});
async function ownKey() {
  if (!setting("bluesky_key")) await owner.begin(async (tx) => { await tx`select pg_advisory_xact_lock(7301)`; await loadPlatform(); if (!setting("bluesky_key")) await saveSetting("bluesky_key", { ...newKey(), kid: randomUUID() }); });
  return setting("bluesky_key");
}
export async function blueskyClient() {
  const { d, ...pub } = await ownKey(); void d;
  return { client_id: CLIENT, client_name: appName(), client_uri: publicUrl, application_type: "web", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: SCOPE, redirect_uris: [back], token_endpoint_auth_method: "private_key_jwt", token_endpoint_auth_signing_alg: "ES256", dpop_bound_access_tokens: true, jwks: { keys: [{ ...pub, use: "sig", alg: "ES256" }] } };
}
const who = async (issuer: string) => { if (!open) return { client_id: CLIENT }; const k = await ownKey(), now = Math.floor(Date.now() / 1000), { kid, ...jwk } = k; return { client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: jwt(jwk, { typ: "JWT", kid }, { iss: CLIENT, sub: CLIENT, aud: issuer, jti: randomUUID(), iat: now, exp: now + 60 }) }; };
const signServer = async (issuer: string) => { const m = await api(`${issuer}/.well-known/oauth-authorization-server`); if (m.issuer !== issuer) throw new ApiError("The Bluesky server gave a wrong address for its sign in", 0, false); return m; };
async function blueskyStart(state: string) {
  const m = await signServer(ENTRY), dpop = newKey(), verifier = token(48);
  const p = await api(m.pushed_authorization_request_endpoint, { dpop, form: { ...(await who(m.issuer)), response_type: "code", code_challenge: s256(verifier), code_challenge_method: "S256", state, redirect_uri: back, scope: SCOPE } });
  return { url: `${m.authorization_endpoint}?${new URLSearchParams({ client_id: CLIENT, request_uri: p.request_uri })}`, keep: { dpop, verifier, issuer: m.issuer } };
}
async function blueskyFinish(q: any, k: any): Promise<Account> {
  if (q.iss !== k.issuer) throw new ApiError("The answer came from another server. Start again.", 0, false);
  const m = await signServer(k.issuer), t = await api(m.token_endpoint, { dpop: k.dpop, form: { ...(await who(m.issuer)), grant_type: "authorization_code", code: q.code, redirect_uri: back, code_verifier: k.verifier } });
  if (!/^did:(plc|web):[\w.:%-]+$/.test(t.sub ?? "") || !String(t.scope).split(" ").includes("atproto")) throw new ApiError("Bluesky did not confirm the account", 0, false);
  const doc = await api(t.sub.startsWith("did:plc:") ? `https://plc.directory/${t.sub}` : `https://${decodeURIComponent(t.sub.slice(8))}/.well-known/did.json`);
  const pds = cleanHost((doc.service ?? []).find((s: any) => String(s.id).endsWith("#atproto_pds"))?.serviceEndpoint ?? ""), res = await api(`${pds}/.well-known/oauth-protected-resource`);
  if (res.authorization_servers?.length !== 1 || res.authorization_servers[0] !== m.issuer) throw new ApiError("That account belongs to another server", 0, false);
  const handle = String(doc.alsoKnownAs?.find((a: string) => a.startsWith("at://")) ?? t.sub).replace("at://", "");
  return { externalId: t.sub, name: `@${handle}`, secret: { access_token: t.access_token, refresh_token: t.refresh_token, dpop: k.dpop, issuer: m.issuer }, config: { service: pds, handle, did: t.sub }, expiresAt: new Date(Date.now() + (t.expires_in ?? 900) * 1000) };
}
export async function blueskyRefresh(s: any) {
  const m = await signServer(s.issuer), n = await api(m.token_endpoint, { dpop: s.dpop, form: { ...(await who(m.issuer)), grant_type: "refresh_token", refresh_token: s.refresh_token } });
  return { secret: { ...s, access_token: n.access_token, refresh_token: n.refresh_token ?? s.refresh_token }, expiresAt: new Date(Date.now() + (n.expires_in ?? 900) * 1000) };
}

// ---- Mastodon. Every server is its own network, and each one lets software register itself.
async function mastodonStart(state: string, typed: string) {
  let instance: string; try { instance = cleanHost(String(typed || "mastodon.social").replace(/^@?[^@\s/]+@/, "").trim()); } catch (e: any) { throw new ApiError(e instanceof ApiError ? e.message : "That is not a server address", 0, false); }
  const key = `mastodon:${instance}|${REDIRECT}`; let app = setting(key);
  if (!app) { const r = await api(`${instance}/api/v1/apps`, { json: { client_name: appName(), redirect_uris: REDIRECT, scopes: "read write", website: publicUrl } }).catch((e) => { throw new ApiError(`${new URL(instance).host} is not a Mastodon server, or it is not answering (${e.message})`, 0, false); }); if (!r?.client_id) throw new ApiError(`${new URL(instance).host} is not a Mastodon server`, 0, false); app = { id: r.client_id, secret: r.client_secret }; await saveSetting(key, app); }
  const verifier = token(48);
  return { url: `${instance}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: app.id, redirect_uri: REDIRECT, scope: "read write", state, code_challenge: s256(verifier), code_challenge_method: "S256", force_login: "false" })}`, keep: { instance, verifier, key } };
}
async function mastodonFinish(q: any, k: any): Promise<Account> {
  const app = setting(k.key); if (!app) throw new ApiError("Start the sign in again", 0, false);
  const t = await api(`${k.instance}/oauth/token`, { form: { grant_type: "authorization_code", code: q.code, client_id: app.id, client_secret: app.secret, redirect_uri: REDIRECT, code_verifier: k.verifier, scope: "read write" } });
  return provider("mastodon")!.connect!({ instance: k.instance, token: t.access_token });
}
export const SELF: Record<string, { start: (state: string, typed: string) => Promise<{ url: string; keep: any }>; finish: (q: any, keep: any) => Promise<Account> }> = { bluesky: { start: blueskyStart, finish: blueskyFinish }, mastodon: { start: mastodonStart, finish: mastodonFinish } };

// ---- Telegram. The person opens our bot, which ties their Telegram account to this sign in, then adds the bot to a channel.
const tg = (method: string, json: any = {}) => api(`https://api.telegram.org/bot${telegramBot()!.token}/${method}`, { json, timeoutMs: 20_000 }).then((r) => r.result);
export async function checkBot(t: string) { const b = `https://api.telegram.org/bot${t}`, me = (await api(`${b}/getMe`, { json: {} })).result; await api(`${b}/deleteWebhook`, { json: {} }); return { token: t, username: me.username as string }; }
type Save = (tx: Tx, ws: string, user: string, a: Account) => Promise<string>;
let save: Save; export const onTelegram = (fn: Save) => { save = fn; };
const RIGHTS = "post_messages+edit_messages+delete_messages";
const say = (chat: number, text: string, buttons?: any) => tg("sendMessage", { chat_id: chat, text, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) }).catch(() => {});
async function attach(from: number, chat: any): Promise<string | null> {
  const [s] = await owner`select * from oauth_states where provider = 'telegram' and params->>'from' = ${String(from)} and expires_at > now() order by expires_at desc limit 1`; if (!s) return null;
  if (!["channel", "group", "supergroup"].includes(chat.type)) return "Choose a channel or a group.";
  const me = await tg("getMe"), [bot, person] = await Promise.all([tg("getChatMember", { chat_id: chat.id, user_id: me.id }), tg("getChatMember", { chat_id: chat.id, user_id: from })]).catch(() => [null, null]);
  if (!bot || !["administrator", "member"].includes(bot.status) || (chat.type === "channel" && !(bot.status === "administrator" && bot.can_post_messages !== false))) return `Add me to ${chat.title} as an administrator that can post, then try again.`;
  if (!["creator", "administrator"].includes(person?.status)) return `Only an administrator of ${chat.title} can connect it.`;
  const cid = await inWorkspace(s.workspace_id, (tx) => save(tx, s.workspace_id, s.user_id, { externalId: String(chat.id), name: chat.title, secret: { platform: true }, config: { username: chat.username ?? null } }));
  await owner`update oauth_states set params = params || ${owner.json({ done: cid, name: chat.title })} where id = ${s.id}`; return `${chat.title} is connected. You can go back to ${appName()}.`;
}
export async function telegramTick() {
  const bot = telegramBot(); if (!bot || !(await owner`select 1 from oauth_states where provider = 'telegram' and expires_at > now() and not params ? 'done' limit 1`).length) return;
  // Telegram hands out updates once, so only one server may ask at a time.
  await owner.begin(async (tx) => {
    if (!(await tx`select pg_try_advisory_xact_lock(7302) as mine`)[0].mine) return;
    for (const u of await tg("getUpdates", { timeout: 0, allowed_updates: ["message", "my_chat_member"], ...(setting("telegram_seen") ? { offset: setting("telegram_seen") } : {}) })) {
      await saveSetting("telegram_seen", u.update_id + 1);
      const m = u.message, from = (m ?? u.my_chat_member)?.from?.id; if (!from) continue;
      try {
        const code = m?.chat?.type === "private" && m.text?.match(/^\/start ([\w-]{20,64})$/)?.[1];
        if (code) {
          const [s] = await owner`update oauth_states set params = params || ${owner.json({ from: String(from) })} where id = ${code} and provider = 'telegram' and expires_at > now() and not params ? 'from' returning id`;
          await say(m.chat.id, s ? "Where should I post? Pick a channel or a group you manage. If I am already in it, send me its @name." : "This link has expired. Press Connect again.", s && [[{ text: "Add to a channel", url: `https://t.me/${bot.username}?startchannel&admin=${RIGHTS}` }], [{ text: "Add to a group", url: `https://t.me/${bot.username}?startgroup=c&admin=${RIGHTS}` }]]);
        } else if (u.my_chat_member && ["administrator", "member"].includes(u.my_chat_member.new_chat_member?.status)) { const r = await attach(from, u.my_chat_member.chat); if (r) await say(from, r); }
        else if (m?.chat?.type === "private") { const name = m.text?.match(/^(?:@|(?:https:\/\/)?t\.me\/)(\w{4,32})$/)?.[1], chat = m.forward_origin?.chat ?? (name ? await tg("getChat", { chat_id: `@${name}` }).catch(() => null) : null), r = chat ? await attach(from, chat) : null; if (r) await say(m.chat.id, r); }
      } catch (e: any) { console.error("[telegram]", e.message); }
    }
  });
}
loop(2000, telegramTick);
export async function telegramStart(ws: string, user: string) { const b = telegramBot()!, id = token(); await owner`insert into oauth_states (id, workspace_id, user_id, provider) values (${id}, ${ws}, ${user}, 'telegram')`; return { state: id, url: `https://t.me/${b.username}?start=${id}` }; }
