import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { twoFactor } from "better-auth/plugins";
import pg from "pg";
import { APP_NAME, env, onAddress, origins, pgUrl, serverUrl, split } from "./env.ts";
import { owner } from "./db/client.ts";
import { signupMode } from "./lib/platform.ts";
import { APIError } from "better-auth/api";
import { note } from "./lib/log.ts";
import { systemMail } from "./lib/mail.ts";

const pool = new pg.Pool({ connectionString: pgUrl, options: "-c search_path=auth", max: 5 });
// A database that restarts must not take the whole server down. The next question opens a new connection.
pool.on("error", (e) => console.error("[auth]", e.message));
const tail = (u: string) => new URL(u).hostname.split(".").slice(-2).join(".");
function sameSite() { return tail(env.APP_URL) === tail(env.API_URL) && !/^(com|co|org|net|gov|ac)\.\w\w$|(vercel|netlify|pages|workers|onrender|railway|fly|herokuapp|github)\./.test(tail(env.APP_URL)); }
/** The first person may always join, because someone has to own the platform. */
async function mayJoin(email: string) {
  const mode = signupMode(); if (mode === "open" || !(await owner`select 1 from auth."user" limit 1`).length) return;
  if (mode === "invite" && (await owner`select 1 from invites where lower(email) = ${email.toLowerCase()} and accepted_at is null and expires_at > now() limit 1`).length) return;
  throw new APIError("FORBIDDEN", { message: mode === "invite" ? "You need an invitation to join" : "New accounts are closed" });
}
/** Someone can still sign up while email is not set up yet. */
const mailError = (e: any) => console.error("[mail]", e.message);
const options = () => ({
  appName: APP_NAME, database: pool, secret: env.AUTH_SECRET, baseURL: serverUrl, basePath: "/api/auth",
  trustedOrigins: origins(),
  emailAndPassword: {
    enabled: true, minPasswordLength: 10,
    sendResetPassword: async ({ user, url }: any) => { await systemMail(user.email, "Reset your password", ["Use the button below to choose a new password. The link works for one hour."], { label: "Choose a new password", url }).catch(mailError); },
  },
  emailVerification: {
    sendOnSignUp: true, autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }: any) => { await systemMail(user.email, "Confirm your email address", ["Confirm this address to finish setting up your account."], { label: "Confirm address", url }).catch(mailError); },
  },
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
  rateLimit: { enabled: env.NODE_ENV !== "test", window: 60, max: 100, customRules: { "/sign-in/email": { window: 60, max: 8 }, "/sign-up/email": { window: 300, max: 8 } } },
  advanced: {
    ipAddress: { ipAddressHeaders: ["x-client-ip"] },
    // On two unrelated domains the browser only sends the session when the cookie allows it.
    ...(split && !sameSite() ? { defaultCookieAttributes: { sameSite: "none", secure: true } } : {}),
  },
  databaseHooks: {
    user: { create: { before: async (user: any) => { await mayJoin(user.email); return { data: user }; }, after: async (user: any) => { await note("account", "account.created", { user: user.id, detail: { email: user.email } }); } } },
    session: { create: {
      before: async (s: any) => { if ((await owner`select 1 from blocked_users where user_id = ${s.userId}`).length) throw new APIError("FORBIDDEN", { message: "This account is blocked. Write to the people who run this platform." }); return { data: s }; },
      after: async (s: any) => { await note("account", "account.signed_in", { user: s.userId, ip: s.ipAddress }); },
    } },
  },
  plugins: [twoFactor({ issuer: APP_NAME })],
}) as const;
const make = () => betterAuth(options() as any);
export let auth: ReturnType<typeof make>;
onAddress(() => { auth = make(); });
export async function migrateAuth() {
  await pool.query("create schema if not exists auth");
  const { runMigrations } = await getMigrations(options() as any);
  await runMigrations();
}
export const closeAuth = () => pool.end();
