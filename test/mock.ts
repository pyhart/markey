import { createServer, type IncomingMessage } from "node:http";
import { testHosts } from "../server/lib/net.ts";
export type Req = { method: string; host: string; path: string; query: URLSearchParams; headers: any; raw: Buffer; json: any; text: string };
/** A stand-in for provider APIs that records what we really send. */
export async function mock(hosts: string[], handle: (r: Req) => any) {
  const calls: Req[] = [];
  const s = createServer(async (q: IncomingMessage, res) => {
    const parts: Buffer[] = []; for await (const c of q) parts.push(c as Buffer); const raw = Buffer.concat(parts), u = new URL(q.url!, "http://x"), first = u.pathname.split("/")[1], host = hosts.includes(first) ? first : "", path = host ? u.pathname.slice(first.length + 1) : u.pathname;
    let json: any = null; try { json = JSON.parse(raw.toString()); } catch { /* not json */ } if (!json && /urlencoded/.test(q.headers["content-type"] ?? "")) json = Object.fromEntries(new URLSearchParams(raw.toString()));
    const r = { method: q.method!, host, path, query: u.searchParams, headers: q.headers, raw, json, text: raw.toString("latin1") }; calls.push(r);
    if (process.env.MOCK_LOG) console.error(r.method, r.host, r.path);
    let out: any; try { out = await handle(r); } catch (e: any) { out = { status: 500, body: { error: e.message } }; }
    if (out === "drop") return q.socket.destroy(); if (typeof out?.status === "number" || out?.headers) { res.writeHead(out.status ?? 200, { "content-type": "application/json", ...out.headers }); res.end(out.body === undefined ? "" : typeof out.body === "string" || Buffer.isBuffer(out.body) ? out.body : JSON.stringify(out.body)); } else { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out ?? {})); }
  });
  // Test files run at the same time, so a port can be taken: then the next one is tried.
  const first = Number(process.env.MOCK_PORT ?? 0), start = Math.floor(Math.random() * 50); let port = 0;
  for (let i = 0; i < 50 && !port; i++) { const p = first || 55400 + ((start + i) % 50); await new Promise<void>((ok, no) => { const bad = (e: any) => (e.code === "EADDRINUSE" && !first ? ok() : no(e)); s.once("error", bad); s.listen(p, "127.0.0.1", () => { s.off("error", bad); port = p; ok(); }); }); }
  if (!port) throw new Error("No free port for the stand-in service"); const url = `http://127.0.0.1:${port}`; for (const h of hosts) testHosts.set(h, url);
  return { url, calls, of: (h: string, p?: string | RegExp) => calls.filter((c) => c.host === h && (!p || (typeof p === "string" ? c.path === p : p.test(c.path)))), close: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }) };
}
