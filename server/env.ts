import { existsSync } from "node:fs";
import { z } from "zod";
// Values set by the host win over the file.
if (existsSync(".env") && process.env.NODE_ENV !== "test") process.loadEnvFile(".env");
const schema = z.object({
  DATABASE_OWNER_URL: z.string().url(),
  DATABASE_APP_URL: z.string().url(),
  MASTER_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64"),
  DB_MAX: z.coerce.number().int().min(2).default(20), // most connections for workspace queries, lower it on small database plans
  AUTH_SECRET: z.string().min(32),
  APP_URL: z.string().url(),
  API_URL: z.string().url().optional(), // only when the server lives on another address than the website
  API_PORT: z.coerce.number().optional(), PORT: z.coerce.number().default(5191), // hosts such as Render set PORT themselves
  HOST: z.string().default("127.0.0.1"), // 0.0.0.0 inside a container
  APP_NAME: z.string().default("Marketing platform"),
  SETUP_CODE: z.string().optional(), // claims the platform for its owner, printed to the log when left out
  PUBLIC_URL: z.string().url().optional(), // https address other services can reach, for media and webhooks
  SYSTEM_SMTP_URL: z.string().default("smtp://127.0.0.1:51060"),
  SYSTEM_MAIL_FROM: z.string().default("no-reply@localhost"),
  ALLOW_PRIVATE_HOSTS: z.string().default(""),
  WHISPER_MODEL: z.string().optional(), // path to a whisper.cpp model file, for captions without a paid service
  PIPER: z.string().optional(), PIPER_VOICE: z.string().optional(), // the piper program and a voice file, for free voices on any server
  PLATFORM_ADMINS: z.string().default(""), // e-mail addresses of the people who run this platform and set its prices
  PLATFORM_FAL_KEY: z.string().optional(), PLATFORM_HIGGSFIELD_KEY: z.string().optional(), PLATFORM_STRIPE_KEY: z.string().optional(), // for videos sold with credits
  FFMPEG: z.string().default("ffmpeg"), FFPROBE: z.string().default("ffprobe"),
  TUNNEL: z.string().optional(), // the cloudflared program, for a free public address without a domain
  SITE_URL: z.string().url().optional(), SITE_KEY: z.string().min(16).optional(), // with TUNNEL: connects itself to this website the first time
  PLATFORM_APPS: z.string().optional(), // path to a JSON file with shared developer apps, see docs
  NODE_ENV: z.string().default("development"),
});
// Empty lines in an .env file mean "not set".
const read = schema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== "")));
if (!read.success) { console.error("Settings are missing or not valid. See .env.example.\n" + read.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")); process.exit(1); }
const slash = (u: string) => u.replace(/\/+$/, "");
export const env = { ...read.data, APP_URL: slash(read.data.APP_URL), API_URL: slash(read.data.API_URL ?? read.data.APP_URL), port: read.data.API_PORT ?? read.data.PORT };
// "channel_binding" comes with some providers' addresses and is not a setting the driver knows.
const dbUrl = (u: string) => { const x = new URL(u); x.searchParams.delete("channel_binding"); return x.href; };
env.DATABASE_OWNER_URL = dbUrl(env.DATABASE_OWNER_URL); env.DATABASE_APP_URL = dbUrl(env.DATABASE_APP_URL);
/** The "pg" driver checks certificates more strictly than "sslmode=require" asks for, unless told to behave like the PostgreSQL tools. */
export const pgUrl = (() => { const x = new URL(env.DATABASE_OWNER_URL); if (x.searchParams.has("sslmode")) x.searchParams.set("uselibpqcompat", "true"); return x.href; })();
export const APP_NAME = env.APP_NAME;
/** The website and the server can live on two hosts. On one host the website's address serves both. */
export let split = false, serverUrl = "", publicUrl = "";
/** A website somewhere else that hands its visitors to this server, such as one on Cloudflare Pages. Then its address is the only one people see. */
export type Site = { url: string; key: string };
export let site: Site | null = null;
const own = { app: env.APP_URL, api: env.API_URL }, after: (() => void)[] = [];
/** Runs now, and again whenever the address changes. */
export const onAddress = (fn: () => void) => { after.push(fn); fn(); };
export function setSite(s: Site | null) {
  site = s; env.APP_URL = s?.url ?? own.app; env.API_URL = s?.url ?? own.api;
  split = new URL(env.API_URL).hostname !== new URL(env.APP_URL).hostname; serverUrl = split ? env.API_URL : env.APP_URL; publicUrl = s?.url ?? slash(env.PUBLIC_URL ?? serverUrl);
  for (const f of after) f();
}
setSite(null);
/** Pages that may use the session. The server's own address keeps working next to the website. */
export const origins = () => [...new Set([env.APP_URL, env.API_URL, own.app, own.api])];
