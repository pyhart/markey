import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { env } from "../env.ts";

/** Creates the database and the restricted user when they are missing, then applies every new migration once. */
export async function migrate() {
  const target = new URL(env.DATABASE_OWNER_URL), app = new URL(env.DATABASE_APP_URL), name = decodeURIComponent(target.pathname.slice(1)), user = (u: URL) => decodeURIComponent(u.username).split(".")[0], role = user(app), quoted = `"${role.replaceAll('"', "")}"`;
  if (role === user(target)) throw new Error("DATABASE_APP_URL needs its own database user. With one user for both, workspaces would not be kept apart.");
  let sql = postgres(target.href, { max: 1, onnotice: () => {} });
  try { await sql`select 1`; } catch (e: any) {
    if (e.code !== "3D000") throw e; await sql.end();
    const admin = new URL(target); admin.pathname = "/postgres"; const a = postgres(admin.href, { max: 1 });
    await a.unsafe(`create database "${name.replaceAll('"', "")}"`); await a.end(); sql = postgres(target.href, { max: 1, onnotice: () => {} });
  }
  try {
    // Two servers that start together take turns.
    await sql`select pg_advisory_lock(727401)`;
    let [r] = await sql`select rolsuper, rolbypassrls from pg_roles where rolname = ${role}`;
    if (!r) {
      const pass = decodeURIComponent(app.password); if (pass.length < 12) throw new Error("Give the user in DATABASE_APP_URL a password of at least 12 characters");
      try { await sql.unsafe(`create role ${quoted} login password '${pass.replaceAll("'", "''")}' nosuperuser nobypassrls`); }
      catch (e: any) { if (e.code === "42501") throw new Error(`This database user may not create other users. Create the user ${role} in your hosting panel, give it access to the database and start again.`); throw e; }
      [r] = await sql`select rolsuper, rolbypassrls from pg_roles where rolname = ${role}`;
    }
    if (r.rolsuper || r.rolbypassrls) throw new Error(`The database user ${role} may read everything. Use an ordinary user in DATABASE_APP_URL, or workspaces are not kept apart.`);
    await sql`create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await sql`select name from migrations`).map((x) => x.name)), dir = fileURLToPath(new URL("./migrations/", import.meta.url));
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      await sql.begin(async (tx) => { await tx.unsafe(readFileSync(dir + f, "utf8").replaceAll("app_rls", quoted)); await tx`insert into migrations (name) values (${f})`; });
      console.log("Applied", f);
    }
  } finally { await sql.end(); }
}
if (process.argv[1]?.endsWith("migrate.ts")) await migrate();
