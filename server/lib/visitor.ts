// Counts visitors without cookies. The visitor id is a hash with a random salt that is thrown away after two days, so nobody can be followed over time unless they identify themselves.
import { createHmac, randomBytes } from "node:crypto";
import { isbot } from "isbot";
import { owner, type Tx } from "../db/client.ts";
import { emit } from "./http.ts";
import { clientIp } from "./limit.ts";
let cache: { day: string; list: Buffer[] } | null = null;
async function salts() { const day = new Date().toISOString().slice(0, 10); if (cache?.day === day) return cache.list; await owner`insert into web_salts (day, salt) values (${day}, ${randomBytes(16)}) on conflict do nothing`; const r = await owner`select salt from web_salts where day >= ${day}::date - 1 order by day desc`; cache = { day, list: r.map((x) => Buffer.from(x.salt)) }; return cache.list; }
/** Today's id first, then yesterday's, so a visit across midnight stays one visit. */
export async function visitorIds(c: any, scope: string) { const v = `${scope}|${clientIp(c)}|${c.req.header("user-agent") ?? ""}`; return (await salts()).map((s) => { const h = createHmac("sha256", s).update(v).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; }); }
export const robot = (c: any) => { const u = c.req.header("user-agent") ?? ""; return !u || isbot(u) || /headless|preview|prefetch/i.test(u) || /prefetch|preview/i.test(c.req.header("sec-purpose") ?? c.req.header("purpose") ?? ""); };
export function agentOf(u = "") { const os = /iPhone|iPad|iPod/.test(u) ? "iOS" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X/.test(u) ? "macOS" : /CrOS/.test(u) ? "ChromeOS" : /Linux/.test(u) ? "Linux" : "Other", browser = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Instagram/.test(u) ? "Instagram" : /FBAN|FBAV/.test(u) ? "Facebook" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "Other", device = /iPad|Tablet/.test(u) || (/Android/.test(u) && !/Mobile/.test(u)) ? "Tablet" : /Mobi|iPhone|Android/.test(u) ? "Phone" : "Computer"; return { os, browser, device }; }
export const countryOf = (c: any) => { const v = c.req.header("cf-ipcountry") ?? c.req.header("x-vercel-ip-country") ?? c.req.header("cloudfront-viewer-country"); return v && /^[A-Z]{2}$/.test(v) && v !== "XX" ? v : null; };
const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|naver|brave|startpage|qwant)\./, SOCIAL = /(^|\.)(facebook|instagram|linkedin|lnkd|x|twitter|t|tiktok|pinterest|reddit|threads|snapchat|bsky|mastodon|telegram|whatsapp|wa|quora|tumblr|vk)\.(com|co|in|net|org|me|app|social|it)$/, VIDEO = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|dailymotion\.com)$/, AI = /(^|\.)(chatgpt\.com|openai\.com|claude\.ai|gemini\.google\.com|perplexity\.ai|copilot\.microsoft\.com|deepseek\.com|meta\.ai|grok\.com|mistral\.ai)$/, SRC_SOCIAL = /^(facebook|fb|instagram|ig|linkedin|twitter|x|tiktok|pinterest|reddit|threads|snapchat|social|meta|bluesky|mastodon|telegram|whatsapp)$/, SRC_SEARCH = /^(google|bing|yahoo|duckduckgo|yandex|baidu|adwords)$/;
export type Origin = { utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null; utm_content?: string | null; utm_term?: string | null; click_id?: string | null; referrer?: string | null };
/** Names the channel. Our own words beat the referrer, and a Facebook click id never proves an advert because ordinary links carry it too. */
export function channelOf(o: Origin): string {
  const s = (o.utm_source ?? "").toLowerCase(), m = (o.utm_medium ?? "").toLowerCase(), r = (o.referrer ?? "").toLowerCase(), k = o.click_id?.split(":")[0] ?? "", paid = /^(cpc|cpm|cpv|cpa|ppc|retargeting|display|banner|paid.*)$/.test(m) || (["gclid", "gbraid", "wbraid"].includes(k) && (!s || SRC_SEARCH.test(s))) || (k === "msclkid" && (!s || s === "bing"));
  if (paid) return SRC_SOCIAL.test(s) || /social/.test(m) || SOCIAL.test(r) ? "Paid social" : SRC_SEARCH.test(s) || SEARCH.test(r) || /clid|braid/.test(k) || m === "cpc" || m === "ppc" ? "Paid search" : /display|banner|cpm/.test(m) ? "Display" : "Paid other";
  if (/^e-?mail$|newsletter/.test(m) || /^e-?mail$|newsletter/.test(s)) return "Email"; if (/^sms$/.test(m)) return "SMS"; if (/affiliate/.test(m)) return "Affiliate"; if (/social/.test(m) || SRC_SOCIAL.test(s)) return "Social"; if (AI.test(r) || /chatgpt|claude|perplexity|gemini/.test(s)) return "AI assistants"; if (m === "organic" || SRC_SEARCH.test(s)) return "Search"; if (VIDEO.test(r) || s === "youtube") return "Video"; if (SOCIAL.test(r)) return "Social"; if (SEARCH.test(r)) return "Search"; if (s || m) return "Campaign"; return r ? "Referral" : k === "fbclid" ? "Social" : "Direct";
}
export function originOf(url: string, referrer?: string | null): Origin & { path: string; host: string } {
  const u = new URL(url), q = u.searchParams, t = (k: string) => q.get(k)?.trim().slice(0, 200) || null; let ref: string | null = null; try { const h = new URL(referrer ?? "").hostname.replace(/^www\./, ""); if (h && h !== u.hostname.replace(/^www\./, "")) ref = h; } catch {}
  let click: string | null = null; for (const k of ["gclid", "gbraid", "wbraid", "msclkid", "fbclid", "ttclid", "twclid", "li_fat_id", "epik", "ScCid", "rdt_cid"]) if (q.get(k)) { click = `${k}:${q.get(k)!.slice(0, 250)}`; break; }
  return { utm_source: t("utm_source"), utm_medium: t("utm_medium"), utm_campaign: t("utm_campaign"), utm_content: t("utm_content"), utm_term: t("utm_term"), click_id: click, referrer: ref, path: u.pathname.slice(0, 500), host: u.hostname };
}
/** Remembers how a known contact reached us, for campaign results. The same visit or click is stored once. */
export async function touch(tx: Tx, contactId: string, o: Origin & { landing?: string }, ref: { type: string; id: string }) {
  if ((await tx`select 1 from touches where contact_id = ${contactId} and ref_type = ${ref.type} and ref_id = ${ref.id}`).length) return; const [k] = o.utm_campaign ? await tx`select id from campaigns where utm_campaign = ${o.utm_campaign}` : [];
  await tx`insert into touches (contact_id, channel, source, medium, utm_campaign, campaign_id, content, term, click_id, referrer, landing, ref_type, ref_id) values (${contactId}, ${channelOf(o)}, ${o.utm_source ?? o.referrer ?? null}, ${o.utm_medium ?? null}, ${o.utm_campaign ?? null}, ${k?.id ?? null}, ${o.utm_content ?? null}, ${o.utm_term ?? null}, ${o.click_id ?? null}, ${o.referrer ?? null}, ${o.landing ?? null}, ${ref.type}, ${ref.id})`;
}
/** Joins an anonymous visit to a contact. A visit that already belongs to someone else is left alone. */
export async function claimVisit(tx: Tx, visitId: string, contactId: string) {
  const [v] = await tx`update visits set contact_id = ${contactId} where id = ${visitId} and (contact_id is null or contact_id = ${contactId}) returning *`; if (!v) return;
  await touch(tx, contactId, { ...v, referrer: v.referrer_domain, landing: v.entry_path } as any, { type: "visit", id: v.id }); await tx`update contacts set last_seen_at = now() where id = ${contactId}`;
}
export { emit };
