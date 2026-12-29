// One command for every computer: npm run up
// It installs what is missing, makes the settings, looks after its own database and starts the platform.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTools } from "./tools.mjs";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const win = process.platform === "win32", termux = process.platform === "android", exe = win ? ".exe" : "", hex = (n) => randomBytes(n).toString("hex");
const say = (t) => console.log(`\n> ${t}`), stop = (t) => { console.error(`\n${t}\n`); process.exit(1); };
const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 18)) stop(`This needs Node 22.18 or newer. You have ${process.versions.node}. Start with ${win ? "start.bat" : "sh start.sh"} instead, which gets it for you.`);
if (!win && process.getuid?.() === 0) stop("Please do not run this as root. Use an ordinary user, or run: sh install.sh");

// ---- Packages. They are installed again only when the list changed.
mkdirSync("data", { recursive: true });
const memo = "data/up.json", done = existsSync(memo) ? JSON.parse(readFileSync(memo, "utf8")) : {}, keep = (k, v) => { done[k] = v; writeFileSync(memo, JSON.stringify(done)); };
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const npm = (args) => spawnSync("npm", args, { stdio: "inherit", shell: win }).status === 0;
if (!existsSync("node_modules") || done.packages !== hash("package-lock.json")) {
  say("Installing packages. The first time takes a few minutes."); if (!npm(["ci", "--no-audit", "--no-fund"])) stop("The packages could not be installed. Check your internet connection and try again.");
  // Phones have no ready image library of their own, so they use the one that runs everywhere.
  if (termux && !npm(["install", "--no-save", "--no-audit", "--no-fund", "--force", "--cpu=wasm32", "sharp"])) stop("The image library could not be installed.");
  keep("packages", hash("package-lock.json"));
}
if (done.connectors !== hash("connectors/package-lock.json")) { say("Installing the connectors for other apps"); if (npm(["ci", "--no-audit", "--no-fund", "--prefix", "connectors"])) keep("connectors", hash("connectors/package-lock.json")); else console.log("That did not work, so some app connections are not available. Everything else is."); }

// ---- Settings
const answers = (port) => new Promise((ok) => { const s = connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); ok(true); }).once("error", () => ok(false)); });
const free = async (from) => { for (let p = from; ; p++) if (await new Promise((ok) => { const s = createServer(); s.once("error", () => ok(false)).listen(p, "127.0.0.1", () => s.close(() => ok(true))); })) return p; };
if (!existsSync(".env")) {
  const web = await free(5191), db = await free(55460), a = hex(16), b = hex(16), code = hex(4);
  writeFileSync(".env", `# Made by "npm run up". Keep a copy of this file. Without MASTER_KEY saved accounts cannot be read.
LOCAL_DB=${db}
DATABASE_OWNER_URL=postgres://owner:${a}@127.0.0.1:${db}/marketing
DATABASE_APP_URL=postgres://app_rls:${b}@127.0.0.1:${db}/marketing
MASTER_KEY=${randomBytes(32).toString("base64")}
AUTH_SECRET=${hex(32)}
SETUP_CODE=${code}
APP_URL=${process.env.MARKEY_URL || `http://localhost:${web}`}
PORT=${web}
ALLOW_PRIVATE_HOSTS=127.0.0.1:11434
`, { mode: 0o600 });
  say("Made your settings in the file .env");
}
process.loadEnvFile(".env"); const own = Number(process.env.LOCAL_DB), port = Number(process.env.PORT ?? process.env.API_PORT ?? 5191);
if (await answers(port)) stop(`Something already runs on port ${port}. Maybe the platform is open already: ${process.env.APP_URL}`);

// ---- Programs. They are fetched while the rest goes on.
const tools = getTools();

// ---- Database. Uses PostgreSQL from this computer, or a private copy that needs no installation.
const dir = resolve("data/pg"), run = (bin, name, args, o = {}) => execFileSync(join(bin, name + exe), args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...o });
const version = (bin) => { try { return Number(String(run(bin, "initdb", ["--version"])).match(/(\d+)/)[1]); } catch { return 0; } };
function findBin(want) {
  const places = [...(process.env.PATH ?? "").split(win ? ";" : ":").filter((p) => p && existsSync(join(p, "initdb" + exe)))];
  for (const root of [win ? "C:/Program Files/PostgreSQL" : "/usr/lib/postgresql", "/opt/homebrew/opt", "/usr/local/opt"]) if (existsSync(root)) for (const d of readdirSync(root)) if (existsSync(join(root, d, "bin", "initdb" + exe))) places.push(join(root, d, "bin"));
  const good = places.map((p) => [version(p), p]).filter(([v]) => (want ? v === want : v >= 17)).sort((x, y) => y[0] - x[0]); return good[0]?.[1];
}
const packed = () => { const name = `@embedded-postgres/${win ? "windows" : process.platform}-${process.arch}`, p = resolve("data/postgres/node_modules", name, "native/bin"); return [name, existsSync(p) ? p : null]; };
let bin;
if (own) {
  const want = existsSync(join(dir, "PG_VERSION")) ? Number(readFileSync(join(dir, "PG_VERSION"), "utf8")) : 0; bin = findBin(want);
  if (!bin) {
    let [name, p] = packed();
    if (!p && !termux) { say("Getting a private copy of PostgreSQL"); mkdirSync("data/postgres", { recursive: true }); if (npm(["install", "--no-audit", "--no-fund", "--prefix", "data/postgres", `${name}@17.12.0-beta.19`])) [name, p] = packed(); }
    if (p && (!want || version(p) === want)) bin = p;
  }
  if (!bin) stop(want ? `Your data needs PostgreSQL ${want}, and it was not found on this computer.` : termux ? "Run this first: pkg install postgresql" : "PostgreSQL 17 was not found. Install it from https://www.postgresql.org/download and run this again.");
  if (!want) {
    say("Making the database"); const pw = resolve("data/pg.pw"); writeFileSync(pw, decodeURIComponent(new URL(process.env.DATABASE_OWNER_URL).password), { mode: 0o600 });
    try { run(bin, "initdb", ["-D", dir, "-U", "owner", `--pwfile=${pw}`, "-A", "scram-sha-256", "-E", "UTF8", "--locale-provider=builtin", "--builtin-locale=C.UTF-8", "--locale=C"]); } catch (e) { rmSync(dir, { recursive: true, force: true }); stop(`The database could not be made.\n${e.stderr}`); } finally { rmSync(pw, { force: true }); }
    // Only this computer can reach it.
    appendFileSync(join(dir, "postgresql.conf"), `\nlisten_addresses = '127.0.0.1'\nport = ${own}\nunix_socket_directories = ''\nmax_connections = 60\n`);
  }
  if (!(await answers(own))) {
    say("Starting the database"); const log = resolve("data/pg.log"), r = spawnSync(join(bin, "pg_ctl" + exe), ["-D", dir, "-l", log, "-w", "-t", "120", "start"], { stdio: "ignore", windowsHide: true });
    if (r.status !== 0) stop(`The database did not start. The reason is at the end of ${log}`);
  }
}
const endDb = () => { if (own && bin) spawnSync(join(bin, "pg_ctl" + exe), ["-D", dir, "-m", "fast", "-w", "stop"], { stdio: "ignore", windowsHide: true }); };

// ---- Website, built again after an update
const newest = (p) => (statSync(p).isDirectory() ? Math.max(0, ...readdirSync(p).map((f) => newest(join(p, f)))) : statSync(p).mtimeMs), stamp = String(Math.max(...["web", "shared", "index.html", "package-lock.json"].map(newest)));
if (!existsSync("dist/index.html") || done.web !== stamp) { say("Building the website"); if (spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"], { stdio: "inherit" }).status !== 0) { endDb(); stop("The website could not be built."); } keep("web", stamp); }
await tools;

const app = spawn(process.execPath, ["server/index.ts"], { stdio: "inherit", env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "production" } }); let ending = false;
const end = () => { if (ending) return; ending = true; say("Stopping"); if (!win) app.kill("SIGTERM"); setTimeout(() => app.kill("SIGKILL"), 15_000).unref(); };
process.on("SIGINT", end); process.on("SIGTERM", end); process.on("SIGHUP", end);
let again = false;
app.on("exit", (c) => {
  endDb(); if (!again) process.exit(c ?? 0);
  // The new version starts in this same window. This process only waits for it.
  const next = spawn(process.execPath, ["scripts/up.mjs"], { stdio: "inherit" }); for (const x of ["SIGINT", "SIGTERM", "SIGHUP"]) { process.removeAllListeners(x); process.on(x, () => { if (!win) next.kill("SIGTERM"); }); } next.on("exit", (n) => process.exit(n ?? 0));
});

// ---- Updates. With AUTO_UPDATE=1 in .env a new version is fetched, built and started by itself. Your own changes to the code are never overwritten.
const git = (...a) => { const r = spawnSync("git", a, { encoding: "utf8", windowsHide: true, timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }); return r.status === 0 ? r.stdout.trim() : null; };
let bad = "";
if (process.env.AUTO_UPDATE === "1") setInterval(() => {
  if (ending || again || git("fetch", "-q") === null) return; const old = git("rev-parse", "HEAD"), fresh = git("rev-parse", "@{u}"); if (!old || !fresh || old === fresh || fresh === bad || git("merge-base", "--is-ancestor", old, fresh) === null) return;
  if (git("merge", "-q", "--ff-only", fresh) === null) { bad = fresh; return console.log("A new version is waiting, but files here were changed, so it was not installed."); }
  say(`Updating to ${fresh.slice(0, 7)}`);
  // The website is built while the old version still answers, so people wait only for the restart. New packages are installed after it stops.
  if (done.packages === hash("package-lock.json")) { const t = String(Math.max(...["web", "shared", "index.html", "package-lock.json"].map(newest))); if (t !== done.web) { if (spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"], { stdio: "inherit", windowsHide: true }).status !== 0) { bad = fresh; git("reset", "-q", "--keep", old); return console.log("The new version could not be built. The old one keeps running."); } keep("web", t); } }
  again = true; app.kill(win ? "SIGKILL" : "SIGTERM"); if (!win) setTimeout(() => app.kill("SIGKILL"), 15_000).unref();
}, 120_000).unref();
for (let i = 0; i < 240 && !ending; i++) { if (await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false)) { console.log(`\nReady. Open ${process.env.APP_URL}\nFirst time? Create your account, then open ${process.env.APP_URL}/platform\nSetup code: ${process.env.SETUP_CODE ?? "see above"}\nTo stop, press Ctrl and C.\n`); break; } await new Promise((r) => setTimeout(r, 500)); }
