// Every test file gets its own database, so files can run at the same time without touching each other's rows.
import { basename } from "node:path";
import postgres from "postgres";
const file = [...process.argv, ...process.execArgv].map((a) => basename(a)).find((a) => /^\d\d-.*\.test\.ts$/.test(a)); if (!file) throw new Error("Could not tell which test file this is: " + JSON.stringify([process.argv, process.execArgv]));
const name = `marketing_${file.replace(/\W/g, "_").toLowerCase()}_test`;
const base = new URL(process.env.DATABASE_OWNER_URL!);
for (const k of ["DATABASE_OWNER_URL", "DATABASE_APP_URL"]) { const u = new URL(process.env[k]!); u.pathname = `/${name}`; process.env[k] = u.href; }
process.env.MEDIA_DIR ??= `data/test-media/${name}`;
const no = Number(file.slice(0, 2)); process.env.MOCK_PORT = String(55300 + no); process.env.ALLOW_PRIVATE_HOSTS += `,127.0.0.1:${55300 + no}`;
// Everything above must run before the first await: other modules read these values while we wait.
const admin = postgres(new URL("/marketing", base).href, { max: 1, onnotice: () => {} }); await admin.unsafe(`drop database if exists "${name}" with (force)`); const [tpl] = file!.startsWith("00-") ? [] : await admin`select 1 from pg_database where datname = 'marketing_00_template_test_ts_test'`; await admin.unsafe(`create database "${name}"${tpl ? ' template "marketing_00_template_test_ts_test"' : ""}`); await admin.end();
