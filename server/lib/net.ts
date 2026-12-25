// Outbound HTTP for any address a user or a web page supplied. The address is checked at connect time,
// so a name that resolves to a private network, or changes after the check, is still refused.
import { createHash, createPrivateKey, randomUUID, sign as signBytes } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as ufetch } from "undici";
import { env } from "../env.ts";
const allowed = new Set(env.ALLOW_PRIVATE_HOSTS.split(",").map((s) => s.trim()).filter(Boolean));
const AZURE_HOST = "168.63.129.16"; // cloud metadata on a public looking address
export function isPublicAddress(ip: string): boolean {
  try {
    const a: any = ipaddr.parse(ip);
    if (a.kind() === "ipv4") return a.range() === "unicast" && a.toString() !== AZURE_HOST;
    if (a.isIPv4MappedAddress()) return isPublicAddress(a.toIPv4Address().toString());
    if (a.range() !== "unicast") return false;
    const p: number[] = a.parts; // IPv4 hidden inside IPv6: ::a.b.c.d and ISATAP
    const v4 = `${p[6] >> 8}.${p[6] & 255}.${p[7] >> 8}.${p[7] & 255}`;
    if (p.slice(0, 6).every((x) => x === 0) || (p[5] === 0x5efe && (p[4] === 0 || p[4] === 0x200))) return isPublicAddress(v4);
    return true;
  } catch { return false; }
}
const guarded = new Agent({
  connect: {
    lookup(host: string, opts: any, cb: any) {
      dnsLookup(host, { ...opts, all: true }, (err, list: any) => {
        if (err) return cb(err);
        const bad = list.find((a: any) => !isPublicAddress(a.address));
        if (bad) return cb(new Error(`${host} points to a private address and was blocked`));
        opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
      });
    },
  } as any,
  headersTimeout: 30_000, bodyTimeout: 60_000,
});
const direct = new Agent({ headersTimeout: 300_000, bodyTimeout: 300_000 });
const MAX_BYTES = 60 * 1024 * 1024;
const SAFE_CROSS_ORIGIN = new Set(["accept", "accept-language", "user-agent", "range"]);
/** Tests point provider hosts at a local server here. Ignored outside tests. */
export const testHosts = new Map<string, string>();
export async function safeFetch(input: string | URL | Request, init: any = {}): Promise<Response> {
  if (input instanceof Request) { init = { method: input.method, headers: input.headers, body: input.body ? await input.arrayBuffer() : undefined, signal: input.signal, ...init }; }
  let url = new URL(input instanceof Request ? input.url : String(input));
  if (env.NODE_ENV === "test" && testHosts.size) { const to = testHosts.get(url.hostname); if (to) url = new URL(`${to}/${url.hostname}${url.pathname}${url.search}`); }
  for (let hop = 0; hop < 6; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error("Only http and https addresses are allowed");
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    // The allow list covers addresses someone typed in, never where a server redirects us.
    const listed = hop === 0 && allowed.has(`${url.hostname.replace(/^localhost$/, "127.0.0.1")}:${port}`);
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (!listed && ipaddr.isValid(literal) && !isPublicAddress(literal)) throw new Error(`${url.hostname} is a private address and was blocked`);
    const res: any = await ufetch(url, { ...init, redirect: "manual", dispatcher: listed ? direct : guarded });
    const next = res.headers.get("location");
    if (init.redirect === "manual" || res.status < 300 || res.status > 399 || !next) return capped(res, init.maxBytes ?? MAX_BYTES);
    await res.body?.cancel();
    const to = new URL(next, url);
    if (to.origin !== url.origin) {
      if ((res.status === 307 || res.status === 308) && init.body) throw new Error(`${url.hostname} tried to forward the request to ${to.hostname}, which was blocked`);
      const h = new Headers(); new Headers(init.headers).forEach((v, k) => { if (SAFE_CROSS_ORIGIN.has(k)) h.set(k, v); });
      init = { ...init, headers: h };
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && init.method === "POST")) init = { ...init, method: "GET", body: undefined };
    url = to;
  }
  throw new Error("Too many redirects");
}
function capped(res: Response, max: number): Response {
  if (Number(res.headers.get("content-length")) > max) { void res.body?.cancel(); throw new Error("The answer is too large"); }
  if (!res.body) return res;
  let n = 0;
  const limited = (res.body as any).pipeThrough(new TransformStream({ transform(chunk: any, ctl) { n += chunk.byteLength; n > max ? ctl.error(new Error("The answer is too large")) : ctl.enqueue(chunk); } }));
  const out = new Response(limited, { status: res.status, statusText: res.statusText, headers: [...res.headers] as any });
  Object.defineProperty(out, "url", { value: res.url }); return out;
}
export class ApiError extends Error {
  status: number; retryable: boolean; retryAfterMs?: number; body?: any;
  constructor(message: string, status: number, retryable: boolean, retryAfterMs?: number, body?: any) { super(message); this.status = status; this.retryable = retryable; this.retryAfterMs = retryAfterMs; this.body = body; }
}
/** The reason a job failed, in words a person can use. A fault in our own code goes to the log and never to the screen. */
export function said(e: any, max = 400): string {
  const own = (e instanceof TypeError && !e.cause) || e instanceof ReferenceError || e instanceof RangeError || e?.name === "PostgresError";
  if (own) { console.error("[fault]", e.stack ?? e); return "Something went wrong in the app. Try again, and check the server log if it happens again."; }
  return String(e?.responseText ?? e?.message ?? e).slice(0, max);
}
/** A signed token, for services that ask callers to prove they hold a key. */
export function jwt(jwk: any, head: object, claims: object) {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url"), data = `${b({ alg: "ES256", ...head })}.${b(claims)}`;
  return `${data}.${signBytes("sha256", Buffer.from(data), { key: createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
const nonces = new Map<string, string>();
/** Proof that a request comes from the holder of the key a sign-in was tied to (DPoP). */
function proof(jwk: any, method: string, u: URL, access?: string) {
  const { d, ...pub } = jwk, nonce = nonces.get(u.origin); void d;
  return jwt(jwk, { typ: "dpop+jwt", jwk: pub }, { jti: randomUUID(), htm: method, htu: u.origin + u.pathname, iat: Math.floor(Date.now() / 1000), ...(nonce ? { nonce } : {}), ...(access ? { ath: createHash("sha256").update(access).digest("base64url") } : {}) });
}
/** JSON call to a provider, with errors sorted into retry later or give up. */
export async function api<T = any>(url: string, o: { method?: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, any>; body?: any; query?: Record<string, any>; timeoutMs?: number; /** Key of a sign-in that is tied to a key. */ dpop?: any } = {}, again = false): Promise<T> {
  const u = new URL(url);
  for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  const headers: Record<string, string> = { accept: "application/json", ...o.headers };
  let body = o.body;
  if (o.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(o.json); }
  if (o.form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(Object.entries(o.form).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString(); }
  const method = o.method ?? (body ? "POST" : "GET"), held = o.dpop ?? (headers["x-dpop"] ? JSON.parse(headers["x-dpop"]) : null); delete headers["x-dpop"];
  if (held) headers.dpop = proof(held, method, u, headers.authorization?.match(/^DPoP (.+)$/)?.[1]);
  let res: Response;
  try { res = await safeFetch(u, { method, headers, body, signal: AbortSignal.timeout(o.timeoutMs ?? 60_000) }); }
  catch (e: any) { const why = e.cause?.message ?? e.message; throw new ApiError(`Could not reach ${u.hostname}: ${why}`, 0, !/blocked|not allowed/.test(why)); }
  const text = await res.text(), nonce = held && res.headers.get("dpop-nonce"); if (nonce) { if (nonces.size > 5000) nonces.clear(); nonces.set(u.origin, nonce); }
  if (nonce && !again && (res.status === 400 || res.status === 401) && /use_dpop_nonce/.test(text + (res.headers.get("www-authenticate") ?? ""))) return api(url, o, true);
  let data: any = text; try { data = text ? JSON.parse(text) : null; } catch { /* plain text answer */ }
  if (!res.ok) {
    const d = data?.error?.message ?? data?.error_description ?? data?.detail ?? data?.message ?? data?.errors?.[0]?.message ?? data?.error ?? (typeof data === "string" ? data.slice(0, 300) : res.statusText);
    const ra = Number(res.headers.get("retry-after"));
    throw new ApiError(`${u.hostname} answered ${res.status}: ${typeof d === "string" ? d : JSON.stringify(d).slice(0, 300)}`, res.status, res.status === 429 || res.status >= 500, ra ? ra * 1000 : undefined, data);
  }
  return data as T;
}

const OPEN = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|p|li|td|th|tr|dt|dd|option|thead|tbody|tfoot|html|head|body)$/;
/** Refuses markup nested so deep that reading it would hold up the server. Real pages stay far below the limit. */
export function readable(html: string, limit = 800) {
  let depth = 0, close = -1; const tags = /<(\/?)([a-z][\w:-]{0,40})/gi;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    if (close < tags.lastIndex) close = html.indexOf(">", tags.lastIndex); if (close < 0) break;
    if (html[close - 1] === "/" || OPEN.test(m[2].toLowerCase())) continue; depth = m[1] ? Math.max(0, depth - 1) : depth + 1; if (depth > limit) throw new Error("The page is nested too deeply to read");
  }
  return html;
}
