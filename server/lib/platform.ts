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
  all = next; if (all.site?.url !== site?.url || all.site?.key !== site?.key) setSite(all.site ?? null);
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
export const stripeKey = (): string | undefined => all.pay?.stripe_key || env.PLATFORM_STRIPE_KEY;
export const appName = (): string => all.brand?.name || env.APP_NAME;
export const signupMode = (): "open" | "request" | "invite" | "closed" => all.signup?.mode ?? "open";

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
