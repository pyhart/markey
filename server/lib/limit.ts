import { site } from "../env.ts";
import { limit } from "./platform.ts";
import { safeEqual } from "./vault.ts";
const hits = new Map<string, { n: number; until: number }>();
/** Counts calls per key in a fixed window. Returns false once the limit is passed. */
export function allow(key: string, max: number, windowMs: number) { const now = Date.now(), h = hits.get(key); if (!h || h.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return true; } return ++h.n <= max; }
/** The same for visitors without an account. The developer makes all of these stricter or looser at once. */
export const allowVisitor = (key: string, max: number, windowMs: number) => allow(key, Math.max(1, Math.round((max * limit("visitors")) / 100)), windowMs);
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until < now) hits.delete(k); }, 60_000).unref();
/** The caller's address. A forwarded address is only believed when the request came through our own proxy. */
export function clientIp(c: any): string { const k = site && c.req.header("x-site-key"), v = c.req.header("x-site-ip"); if (k && v && safeEqual(k, site!.key)) return v; const s = String(c.env?.incoming?.socket?.remoteAddress ?? "").replace(/^::ffff:/, ""), near = !s || s === "::1" || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s), f = c.req.header("x-forwarded-for")?.split(",").pop()?.trim(); return (near && f) || s || "local"; }
