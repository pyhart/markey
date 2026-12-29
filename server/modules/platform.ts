// The page of whoever runs the platform: developer apps, mail, payments, sign-up. No workspace can see any of it.
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { owner } from "../db/client.ts";
import { env, publicUrl, site } from "../env.ts";
import { appKey } from "../lib/connections.ts";
import { type Env, body, fail, found, requireUser } from "../lib/http.ts";
import { allow, clientIp } from "../lib/limit.ts";
import { note } from "../lib/log.ts";
import { mailFrom, mailTransport, systemMail } from "../lib/mail.ts";
import { ApiError } from "../lib/net.ts";
import { appName, claimed, falKey, isOwner, loadPlatform, type Mail, platformApp, saveSetting, setting, setupCode, signupMode, stripeKey, telegramBot } from "../lib/platform.ts";
import { PROVIDERS } from "../lib/providers.ts";
import { checkBot, REDIRECT } from "../lib/signin.ts";
import { safeEqual, token } from "../lib/vault.ts";
import { piece } from "./connections.ts";
import { verifyToken } from "./inbox.ts";

const PORTAL: Record<string, string> = { meta: "https://developers.facebook.com/apps", instagram: "https://developers.facebook.com/apps", threads: "https://developers.facebook.com/apps", tiktok: "https://developers.tiktok.com/apps", google: "https://console.cloud.google.com/apis/credentials", x: "https://developer.x.com/en/portal/dashboard", linkedin: "https://www.linkedin.com/developers/apps", pinterest: "https://developers.pinterest.com/apps/", reddit: "https://www.reddit.com/prefs/apps", discord: "https://discord.com/developers/applications", tiktok_ads: "https://business-api.tiktok.com/portal", telegram: "https://t.me/BotFather" };
const TITLE: Record<string, string> = { meta: "Facebook", google: "Google and YouTube", instagram: "Instagram", linkedin: "LinkedIn", discord: "Discord" };
const ORDER = ["meta", "instagram", "threads", "tiktok", "google", "x", "linkedin", "pinterest", "reddit", "discord", "tiktok_ads"];
const HOOKS = new Set(["meta", "instagram"]);
function apps() {
  const by = new Map<string, any>();
  for (const p of PROVIDERS.filter((x) => x.oauth)) { const k = appKey(p.id), a = by.get(k) ?? { key: k, icon: p.id, name: TITLE[k] ?? p.name, uses: [], needs: new Set<string>(), fields: [] }; a.uses.push(p.name); if (p.needs) a.needs.add(p.needs); a.fields.push(...(p.oauth!.appFields ?? [])); by.set(k, a); }
  return [...by.values()].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)).map((a) => { const s = platformApp(a.key); return { ...a, needs: [...a.needs], portal: PORTAL[a.key], redirect: REDIRECT, ready: !!s, client_id: s?.client_id ?? null, extra: s ? Object.fromEntries(a.fields.filter((f: any) => f.type !== "password").map((f: any) => [f.key, s.extra?.[f.key]])) : {}, hook: HOOKS.has(a.key) ? { url: `${publicUrl}/hooks/meta/platform-${a.key}`, verify: verifyToken(`platform-${a.key}`) } : null }; });
}
const mine = (c: Context<Env>) => { if (!isOwner(c.get("user") as any)) fail(403, "Only the developer of the platform can do this"); };
const mailBody = z.object({ host: z.string().trim().min(1).max(200).regex(/^[\w.-]+$/, "is not a server name"), port: z.number().int().min(1).max(65535), secure: z.boolean(), user: z.string().max(300).default(""), pass: z.string().max(500).optional(), from_name: z.string().trim().max(100).default(""), from_email: z.string().trim().email() });
/** A saved password is never sent to the browser. Leaving the field empty keeps it, but only for the same server and login. */
const fill = (b: z.infer<typeof mailBody>): Mail => { const old = setting<Mail>("mail"); if (b.pass) return b as Mail; if (old?.pass && old.host === b.host && (old.user ?? "") === b.user) return { ...b, pass: old.pass }; if (b.user) fail(422, "Enter the password"); return b; };

const CHANGED: [RegExp, string][] = [[/claim$/, "platform.claimed"], [/site\/code$/, "website.code"], [/site$/, "website.disconnected"], [/brand$/, "name.changed"], [/signup$/, "signup.changed"], [/mail$/, "email.changed"], [/pay$/, "payments.changed"], [/apps\//, "network.changed"]];
export const platform = new Hono<Env>().use(requireUser).use(async (c, next) => {
  await next(); if (c.req.method === "GET" || !c.res.ok) return; const [, action] = CHANGED.find(([re]) => re.test(c.req.path)) ?? []; if (action) await note("owner", action, { user: c.get("user").id, ip: clientIp(c), detail: { ...(action === "network.changed" ? { name: c.req.path.split("/").pop() } : action === "signup.changed" ? { mode: signupMode() } : action === "name.changed" ? { name: appName() } : {}), ...(c.req.method === "DELETE" ? { removed: true } : {}) } });
})
  .get("/", async (c) => {
    await loadPlatform(); if (!isOwner(c.get("user") as any)) return c.json({ owner: false, claimed: claimed(), brand: { name: appName() } });
    const m = setting<Mail>("mail"), [n] = await owner`select (select count(*) from auth."user")::int as people, (select count(*) from workspaces where deleted_at is null)::int as workspaces`;
    return c.json({ owner: true, claimed: true, brand: { name: appName() }, signup: signupMode(), mail: m ? { ...m, pass: undefined, saved: !!m.pass } : null, mail_env: !m && !/127\.0\.0\.1|localhost/.test(env.SYSTEM_SMTP_URL), pay: { stripe: !!stripeKey(), stripe_test: !!stripeKey()?.includes("_test_"), fal: !!falKey() }, apps: apps(), telegram: telegramBot()?.username ?? null, address: publicUrl, site: site?.url ?? null, open: /^https:/.test(publicUrl), ...n });
  })
  .post("/claim", async (c) => {
    if (!allow(`claim:${clientIp(c)}`, 8, 900_000)) fail(429, "Too many tries. Wait 15 minutes."); await loadPlatform(); if (claimed()) fail(409, "This platform already has an owner");
    const b = await body(c, z.object({ code: z.string().trim() })); if (!safeEqual(b.code, setupCode)) fail(403, "That code is not right. It is printed in the server log.");
    await saveSetting("owners", [c.get("user").id]); return c.json({ ok: true });
  })
  // For a website on another address, such as Cloudflare Pages. The code works once, for one hour.
  .post("/site/code", async (c) => { mine(c); const code = token(9); await saveSetting("site_code", { code, until: Date.now() + 3_600_000 }); return c.json({ code }); })
  .delete("/site", async (c) => { mine(c); await saveSetting("site", null); return c.json({ ok: true }); })
  .put("/brand", async (c) => { mine(c); await saveSetting("brand", await body(c, z.object({ name: z.string().trim().min(1).max(60) }))); return c.json({ ok: true }); })
  .put("/signup", async (c) => { mine(c); await saveSetting("signup", await body(c, z.object({ mode: z.enum(["open", "request", "invite", "closed"]) }))); return c.json({ ok: true }); })
  .put("/mail", async (c) => { mine(c); await saveSetting("mail", fill(await body(c, mailBody))); return c.json({ ok: true }); })
  .delete("/mail", async (c) => { mine(c); await saveSetting("mail", null); return c.json({ ok: true }); })
  // Sends to the owner's own address only.
  .post("/mail/test", async (c) => {
    mine(c); if (!allow(`mailtest:${c.get("user").id}`, 10, 600_000)) fail(429, "Wait a few minutes before the next test"); const raw: any = await c.req.json().catch(() => ({})), to = c.get("user").email;
    try {
      if (raw.host) { const p = mailBody.safeParse(raw); if (!p.success) return fail(422, `${p.error.issues[0].path.join(".")}: ${p.error.issues[0].message}`); const m = fill(p.data), t = mailTransport(m); try { await t.sendMail({ from: mailFrom(m), to, subject: `${appName()} can send email`, text: "Your email settings work." }); } finally { t.close(); } }
      else await systemMail(to, `${appName()} can send email`, ["Your email settings work."]);
    } catch (e: any) { if (e.status) throw e; fail(422, /EAUTH|Invalid login|535/.test(`${e.code} ${e.message}`) ? "The mail server refused the login. Check the user name and password." : /ENOTFOUND|EDNS/.test(e.code) ? "That mail server was not found." : /ETIMEDOUT|ECONNREFUSED|ESOCKET|ECONNECTION/.test(e.code) ? `The mail server could not be reached on this port: ${String(e.message).slice(0, 160)}` : String(e.message).slice(0, 300)); }
    return c.json({ to });
  })
  .put("/pay", async (c) => { mine(c); const b = await body(c, z.object({ stripe_key: z.string().trim().regex(/^(sk|rk)_(test|live)_\w+$/, "is not a Stripe secret key").nullish(), fal_key: z.string().trim().min(10).nullish() })), old = setting("pay") ?? {}; await saveSetting("pay", { stripe_key: b.stripe_key === undefined ? old.stripe_key : b.stripe_key, fal_key: b.fal_key === undefined ? old.fal_key : b.fal_key }); return c.json({ ok: true }); })
  .put("/apps/telegram", async (c) => { mine(c); const b = await body(c, z.object({ token: z.string().trim().regex(/^\d+:[\w-]{30,}$/, "does not look like a bot token") })); try { await saveSetting("telegram", await checkBot(b.token)); } catch (e: any) { if (e instanceof ApiError) fail(422, "Telegram did not accept this token"); throw e; } await saveSetting("telegram_seen", null); return c.json({ username: telegramBot()!.username }); })
  .put("/apps/:key", async (c) => {
    mine(c); const k = c.req.param("key"), a = found(apps().find((x) => x.key === k) ?? (k.startsWith("piece:") && piece(k.slice(6)) ? { key: k, fields: [] } : undefined), "App"), b = await body(c, z.object({ client_id: z.string().trim().min(1).max(300), client_secret: z.string().trim().max(500).default(""), extra: z.record(z.string(), z.any()).default({}) })), old = platformApp(a.key);
    const secret = b.client_secret || (old?.client_id === b.client_id ? old!.client_secret : ""); if (!secret) fail(422, "Enter the secret"); const keep = Object.fromEntries(a.fields.map((f: any) => [f.key, b.extra[f.key] === undefined || b.extra[f.key] === "" ? old?.extra?.[f.key] : b.extra[f.key]]).filter(([, v]: any) => v !== undefined));
    await saveSetting(`app:${a.key}`, { client_id: b.client_id, client_secret: secret, extra: keep }); return c.json({ ok: true });
  })
  .delete("/apps/:key", async (c) => { mine(c); const k = c.req.param("key"); if (k !== "telegram" && !k.startsWith("piece:")) found(apps().find((x) => x.key === k), "App"); await saveSetting(k === "telegram" ? "telegram" : `app:${k}`, null); return c.json({ ok: true }); });
/** A website asks to hand its visitors to this server. It needs the setup code, a code from the owner, or its own old key when only the server moved. */
export const siteLink = new Hono().post("/", async (c) => {
  if (!allow(`site:${clientIp(c)}`, 10, 900_000)) fail(429, "Too many tries. Wait 15 minutes."); await loadPlatform();
  const b = await body(c, z.object({ url: z.string().url().refine((u) => new URL(u).origin === u && (/^https:/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)), "must start with https"), key: z.string().min(32).max(200), code: z.string().max(200).default(""), old: z.string().max(200).default("") })), once = setting<{ code: string; until: number }>("site_code");
  const fits = (site && b.old && b.url === site.url && safeEqual(b.old, site.key)) || (b.code && ((!claimed() && safeEqual(b.code, setupCode)) || (once && once.until > Date.now() && safeEqual(b.code, once.code))));
  if (!fits) fail(403, claimed() ? "That code is not right. The owner makes one on the Developer page of the server, under General." : "That code is not right. The server prints it when it starts.");
  await saveSetting("site", { url: b.url, key: b.key }); if (once) await saveSetting("site_code", null); return c.json({ connected: true, claimed: claimed() });
});
/** What the sign-in screens may know before anyone signs in. */
export const about = new Hono().get("/", async (c) => c.json({ name: appName(), signup: signupMode() === "open" || !(await owner`select 1 from auth."user" limit 1`).length ? "open" : signupMode() }));
