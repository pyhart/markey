// Gets the programs the platform needs when this computer does not have them. They go to data/tools, so nothing else on the computer changes.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const win = process.platform === "win32", mac = process.platform === "darwin", exe = win ? ".exe" : "", dir = resolve("data/tools"), arm = process.arch === "arm64";
// Programs in data/tools are found first, and npm is the one that belongs to this Node.
process.env.PATH = [dir, dirname(process.execPath), process.env.PATH].join(delimiter);
const works = (bin, arg = "-version") => { const r = spawnSync(bin, [arg], { stdio: "ignore", windowsHide: true }); return !r.error && r.status === 0; };
const place = (from, name) => { const to = join(dir, name + exe); rmSync(to, { force: true }); try { renameSync(from, to); } catch { copyFileSync(from, to); } chmodSync(to, 0o755); };
/** Downloads one file of a release on GitHub and compares it with the checksum that GitHub shows for it. */
async function release(...a) { try { return await once(...a); } catch { return once(...a); } }
async function once(repo, tag, want) {
  const get = (u, ms) => fetch(u, { headers: { "user-agent": "markey" }, signal: AbortSignal.timeout(ms) }).then((r) => (r.ok ? r : Promise.reject(new Error(`${new URL(u).host} answered ${r.status}`))));
  const all = (await (await get(`https://api.github.com/repos/${repo}/releases/${tag}`, 30_000)).json()).assets.filter((a) => want.test(a.name)).sort((a, b) => b.name.localeCompare(a.name, "en", { numeric: true }))[0];
  if (!all?.digest?.startsWith("sha256:")) throw new Error("there is no checked download for this computer");
  const data = Buffer.from(await (await get(all.browser_download_url, 900_000)).arrayBuffer()); if (createHash("sha256").update(data).digest("hex") !== all.digest.slice(7)) throw new Error("the download was damaged");
  const box = join(dir, "new"); rmSync(box, { recursive: true, force: true }); mkdirSync(box, { recursive: true }); const file = join(box, all.name); writeFileSync(file, data); return { box, file };
}
const unpack = ({ box, file }) => { const r = spawnSync(win ? join(process.env.SystemRoot ?? "C:/Windows", "System32/tar.exe") : "tar", ["-xf", file, "-C", box], { stdio: "ignore", windowsHide: true }); if (r.error || r.status !== 0) throw new Error("it could not be unpacked"); };
const find = (at, name) => readdirSync(at, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name === name + exe).map((f) => join(f.parentPath, f.name))[0];
const clean = () => rmSync(join(dir, "new"), { recursive: true, force: true });

const say = (t) => console.log(`\n> ${t}`), npm = (args) => spawnSync("npm", args, { stdio: "inherit", shell: win }).status === 0;

/** FFmpeg makes the videos. */
async function ffmpeg() {
  const has = () => works(process.env.FFMPEG ?? "ffmpeg") && works(process.env.FFPROBE ?? "ffprobe"); if (has()) return true;
  say("Getting FFmpeg, which makes the videos");
  try {
    if (process.platform === "android") spawnSync("pkg", ["install", "-y", "ffmpeg"], { stdio: "inherit" });
    else if (mac) {
      if (!works("brew", "--version") || spawnSync("brew", ["install", "ffmpeg"], { stdio: "inherit" }).status !== 0) {
        const at = join(dir, "npm"); mkdirSync(at, { recursive: true }); if (!npm(["install", "--no-audit", "--no-fund", "--prefix", "data/tools/npm", "ffmpeg-static@5.3.0", "@ffprobe-installer/ffprobe@2.1.2"])) throw new Error("the packages could not be installed");
        for (const name of ["ffmpeg", "ffprobe"]) place(find(join(at, "node_modules"), name), name);
      }
    } else { const r = await release("BtbN/FFmpeg-Builds", "tags/latest", new RegExp(`^ffmpeg-n[\\d.]+-latest-${win ? "win" : "linux"}${arm ? "arm64" : "64"}-gpl-[\\d.]+\\.(zip|tar\\.xz)$`)); unpack(r); for (const name of ["ffmpeg", "ffprobe"]) place(find(r.box, name), name); }
  } catch (e) { console.log(`That did not work: ${e.message}.`); } finally { clean(); }
  if (has()) return true; console.log("Videos cannot be made yet. Everything else works. The next start tries again."); return false;
}
/** The tunnel gives a computer at home a public address. It is only fetched when TUNNEL is set. */
async function tunnel() {
  const want = process.env.TUNNEL; if (!want || works(want, "--version")) return;
  say("Getting cloudflared, which gives this computer a public address");
  try {
    if (process.platform === "android") spawnSync("pkg", ["install", "-y", "cloudflared"], { stdio: "inherit" });
    else { const r = await release("cloudflare/cloudflared", "latest", new RegExp(`^cloudflared-${win ? "windows" : mac ? "darwin" : "linux"}-${arm && !win ? "arm64" : "amd64"}${win ? "\\.exe" : mac ? "\\.tgz" : ""}$`)); if (mac) unpack(r); place(mac ? find(r.box, "cloudflared") : r.file, "cloudflared"); }
  } catch (e) { console.log(`That did not work: ${e.message}. The next start tries again.`); } finally { clean(); }
}
/** Fetches what is missing in a process of its own, while the start goes on. */
export const getTools = () => new Promise((ok) => spawn(process.execPath, [fileURLToPath(import.meta.url)], { stdio: "inherit", windowsHide: true }).on("error", ok).on("exit", () => {
  if (process.env.TUNNEL && existsSync(join(dir, "cloudflared" + exe))) process.env.TUNNEL = join(dir, "cloudflared" + exe); ok();
}));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { mkdirSync(dir, { recursive: true }); await ffmpeg(); await tunnel(); }
