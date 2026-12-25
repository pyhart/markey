// A free public address for a computer at home: runs Cloudflare's tunnel program next to the server.
// Its address is new after each start, so the website in front of this server is told about it.
import { spawn, type ChildProcess } from "node:child_process";
import { env, site } from "../env.ts";

export const tunnelUrl = (text: string) => text.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];
/** Tells the website where this server is now. The key is the one both agreed on when they were connected. */
export async function announce(url: string) {
  if (!site) return false;
  const r = await fetch(`${site.url}/_site`, { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ server: url, server_key: site.key }), signal: AbortSignal.timeout(30_000) }), out: any = await r.json().catch(() => ({}));
  if (!r.ok || !out.connected) throw new Error(out.error ?? `the website answered ${r.status}`); return true;
}
let child: ChildProcess | undefined, timer: NodeJS.Timeout | undefined, ended = false;
export function startTunnel() {
  if (!env.TUNNEL) return;
  let wait = 5_000;
  const again = () => { if (ended) return; clearTimeout(timer); timer = setTimeout(open, wait); wait = Math.min(wait * 2, 300_000); };
  const open = () => {
    let url = "", told = false, misses = 0, gone = false, seen = ""; const p = child = spawn(env.TUNNEL!, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${env.port}`], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const over = (why: string) => { if (gone) return; gone = true; clearInterval(beat); if (!ended) console.error(`The tunnel stopped (${why}). It starts again by itself.`); again(); };
    // Every half minute: is the address still reachable, and does the website know it?
    const look = async () => {
      if (gone || !url) return;
      const ok = await fetch(`${url}/health`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.ok, () => false); if (gone) return;
      if (!ok) { if (++misses >= 6) p.kill(); return; } misses = 0; wait = 5_000;
      if (!told) try { told = await announce(url); if (told) console.log(`${site!.url} now uses this server`); } catch (e: any) { console.error(`The website could not be told about the new address yet: ${e.message}`); }
    };
    const beat = setInterval(look, 30_000);
    p.stderr!.on("data", (d) => { if (url) return; seen = (seen + d).slice(-4000); url = tunnelUrl(seen) ?? ""; if (url) { console.log(`Public address of this server: ${url}`); setTimeout(look, 8_000); } });
    p.on("error", (e: any) => over(e.code === "ENOENT" ? "the program in TUNNEL was not found" : e.message)); p.on("exit", (c) => over(`code ${c}`));
  };
  open();
}
export const stopTunnel = () => { ended = true; clearTimeout(timer); child?.kill(); };
