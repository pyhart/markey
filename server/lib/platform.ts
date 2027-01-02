// Settings of whoever runs the platform: owner, mail, payments, developer apps. The database wins over .env.
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { env, setSite, site } from "../env.ts";
import { owner } from "../db/client.ts";
import { openPlatform, sealPlatform } from "./vault.ts";

export type Mail = { host: string; port: number; secure: boolean; user?: string; pass?: string; from_name?: string; from_email: string };
export type DevApp = { client_id: string; client_secret: string; extra?: any };
const fileApps: Record<string, DevApp> = env.PLATFORM_APPS ? JSON.parse(readFileSync(env.PLATFORM_APPS, "utf8")) : {};
let all: Record<string, any> = {}, version = 0;

export async function loadPlatform() {
  const next: Record<string, any> = {};
  for (const r of await owner`select key, value from platform_settings`) next[r.key] = openPlatform(r.key, r.value);
  if (JSON.stringify(next) !== JSON.stringify(all)) version++;
  const before = JSON.stringify(all.limits); all = next; if (JSON.stringify(all.limits) !== before) ruleHooks.forEach((f) => f()); if (all.site?.url !== site?.url || all.site?.key !== site?.key) setSite(all.site ?? null);
}
export const saveSetting = async (key: string, value: any) => {
  if (value === null) await owner`delete from platform_settings where key = ${key}`;
  else await owner`insert into platform_settings (key, value) values (${key}, ${sealPlatform(key, value)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  await loadPlatform();
};
export const setting = <T = any>(key: string): T | undefined => all[key];
/** Changes whenever a setting does, so a mail connection knows when to be rebuilt. */
export const settingsVersion = () => version;

export const platformApp = (key: string): DevApp | null => all[`app:${key}`] ?? fileApps[key] ?? null;
export const platformAppKeys = () => [...new Set([...Object.keys(all).filter((k) => k.startsWith("app:")).map((k) => k.slice(4)), ...Object.keys(fileApps)])];
export const telegramBot = (): { token: string; username: string } | null => all.telegram ?? null;
export const falKey = (): string | undefined => all.pay?.fal_key || env.PLATFORM_FAL_KEY;
/** The optional service for videos from words, pictures and other videos. Only the developer knows its name. */
export const premiumKey = (): string | undefined => all.pay?.premium_key || env.PLATFORM_HIGGSFIELD_KEY;
export const stripeKey = (): string | undefined => all.pay?.stripe_key || env.PLATFORM_STRIPE_KEY;
export const appName = (): string => all.brand?.name || env.APP_NAME;
export const signupMode = (): "open" | "request" | "invite" | "closed" => all.signup?.mode ?? "open";

// ---- Limits and security. Each number has a safe range, so nobody can lock everyone out.
export const LIMITS = {
  sign_in: [8, 3, 100], sign_up: [8, 1, 1000], auth: [100, 30, 2000], password: [10, 8, 64], days: [14, 1, 365],
  key: [300, 30, 10_000], ai: [40, 5, 1000], visitors: [100, 25, 1000], video_day: [100, 1, 100_000], video_now: [10, 1, 200], video_jobs: [4, 1, 40],
} as const satisfies Record<string, readonly [usual: number, least: number, most: number]>;
export type Limit = keyof typeof LIMITS;
export const limit = (k: Limit): number => { const n = all.limits?.[k], [usual, least, most] = LIMITS[k]; return typeof n === "number" ? Math.min(most, Math.max(least, n)) : usual; };
const ruleHooks: (() => void)[] = []; export const onRules = (f: () => void) => { ruleHooks.push(f); };
export const canMail = () => !!all.mail || !/127\.0\.0\.1|localhost/.test(env.SYSTEM_SMTP_URL);
/** What a signed-in person still has to do before they may work here. The owner always gets in without a confirmed address. */
export const mustDo = (u: any): "confirm" | "two_step" | null => (all.limits?.confirm && canMail() && !u.emailVerified && !isOwner(u) ? "confirm" : all.limits?.two_step && !u.twoFactorEnabled ? "two_step" : null);

// ---- The owner
const listed = () => env.PLATFORM_ADMINS.toLowerCase().split(/[\s,]+/).filter(Boolean);
export const claimed = () => !!all.owners?.length || listed().length > 0;
export const isOwner = (u?: { id: string; email?: string; emailVerified?: boolean } | null) => !!u && ((all.owners ?? []).includes(u.id) || (!!u.email && u.emailVerified !== false && listed().includes(u.email.toLowerCase())));
export const setupCode = env.SETUP_CODE ?? randomBytes(9).toString("base64url");
/** Reads the settings now and keeps them fresh when several servers share one database. */
export async function startPlatform() {
  await loadPlatform(); setInterval(() => loadPlatform().catch((e) => console.error("[platform]", e.message)), 10_000).unref();
  if (!claimed()) console.log(`No owner yet. Sign up, open ${env.APP_URL}/platform and enter ${env.SETUP_CODE ? "your SETUP_CODE" : `this code: ${setupCode}`}`);
}
