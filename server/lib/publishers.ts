// One publisher per network. Each one saves what it has done so far, so a restart continues instead of posting twice.
import { createHash } from "node:crypto";
import { FormData } from "undici";
import { withLink } from "../../shared/networks.ts";
import { publicUrl } from "../env.ts";
import { type Media, fitImage, mediaBytes, mediaUrl } from "./media.ts";
import { api, ApiError, safeFetch, readable } from "./net.ts";
import { type Conn } from "./connections.ts";
import { bearer, bskyAuth, FB, IG, liHeaders, UA } from "./providers.ts";

export type Job = { conn: Conn; targetId: string; text: string; link: string | null; media: Media[]; options: any; state: any; /** Commits progress. */ save: (patch: object) => Promise<void>; /** Commits that the publish call is about to go out. */ sent: () => Promise<void> };
export type Done = { id: string; url: string | null; note?: string } | { wait: number };
const content = (m: string) => new ApiError(m, 422, false, undefined, { content: true });
const isVid = (m: Media) => m.mime.startsWith("video/"), isImg = (m: Media) => m.mime.startsWith("image/");
const reach = () => { if (!/^https:/.test(publicUrl) || /localhost|127\.0\.0\.1/.test(publicUrl)) throw content("This network downloads media from your server, so it needs a public https address. Set PUBLIC_URL and try again."); };
const linkIn = (t: string) => t.match(/https?:\/\/[^\s]+/)?.[0]?.replace(/[.,;:!?)]+$/, "");
/** Title, description and picture of a page, for networks that do not build the card themselves. */
export async function linkCard(url: string) {
  const { load } = await import("cheerio");
  try { const r = await safeFetch(url, { signal: AbortSignal.timeout(10_000), maxBytes: 3_000_000, headers: { "user-agent": UA, accept: "text/html" } }); if (!r.ok || !/html/.test(r.headers.get("content-type") ?? "")) return { title: url, description: "", image: null }; const $ = load(readable(await r.text())), m = (n: string) => $(`meta[property="${n}"],meta[name="${n}"]`).first().attr("content")?.trim(); const img = m("og:image") ?? m("twitter:image"); return { title: (m("og:title") ?? $("title").first().text().trim()) || url, description: m("og:description") ?? m("description") ?? "", image: img ? new URL(img, url).href : null }; } catch { return { title: url, description: "", image: null }; }
}
const form = (o: Record<string, any>, files: Record<string, { data: Buffer; name: string; mime: string }> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) f.append(k, String(v)); for (const [k, v] of Object.entries(files)) f.append(k, new Blob([new Uint8Array(v.data)], { type: v.mime }), v.name); return f; };

/** Links, mentions and tags with positions in UTF-8 bytes, which is how Bluesky marks them. Same rules as the official library. */
export function findFacets(text: string) {
  const out: { kind: "link" | "mention" | "tag"; value: string; start: number; end: number }[] = [], at = (i: number) => Buffer.byteLength(text.slice(0, i)), push = (kind: any, value: string, i: number, len: number) => out.push({ kind, value, start: at(i), end: at(i + len) });
  for (const m of text.matchAll(/(^|\s|\()(https?:\/\/[\S]+|(?:[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|co|ai|app|dev|ae|me|shop|store|uk|de|fr)(?:\/\S*)?))/gim)) { let u = m[2].replace(/[.,;:!?]+$/, ""); if (u.endsWith(")") && !u.includes("(")) u = u.slice(0, -1); push("link", /^https?:/i.test(u) ? u : `https://${u}`, m.index + m[1].length, u.length); }
  for (const m of text.matchAll(/(^|\s|\()@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)/gi)) push("mention", m[2], m.index + m[1].length, m[2].length + 1);
  for (const m of text.matchAll(/(^|\s)[#＃]([^\s#＃\u00AD\u2060\u200A-\u200D]*[^\d\s\p{P}#＃]+[^\s#＃]*)/gu)) { const t = m[2].replace(/\p{P}+$/u, ""); if (t && t.length <= 64) push("tag", t, m.index + m[1].length, t.length + 1); }
  return out;
}
async function bluesky(j: Job): Promise<Done> {
  const { conn: c } = j, s = c.config.service, h = bskyAuth(c.secret), text = withLink("bluesky", j.text, j.link).replace(/\n{3,}/g, "\n\n").trim(), facets: any[] = [];
  for (const f of findFacets(text)) { let feature: any; if (f.kind === "mention") { const did = await api(`${s}/xrpc/com.atproto.identity.resolveHandle`, { headers: h, query: { handle: f.value } }).then((r) => r.did, () => null); if (!did) continue; feature = { $type: "app.bsky.richtext.facet#mention", did }; } else feature = f.kind === "tag" ? { $type: "app.bsky.richtext.facet#tag", tag: f.value } : { $type: "app.bsky.richtext.facet#link", uri: f.value }; facets.push({ index: { byteStart: f.start, byteEnd: f.end }, features: [feature] }); }
  const upload = (data: Buffer, mime: string) => api(`${s}/xrpc/com.atproto.repo.uploadBlob`, { method: "POST", headers: { ...h, "content-type": mime }, body: new Uint8Array(data), timeoutMs: 180_000 }).then((r) => r.blob);
  let embed: any; const vid = j.media.find(isVid);
  if (vid) {
    const did = c.config.did, V = "https://video.bsky.app/xrpc";
    if (!j.state.videoJob) {
      const pds = new URL(await pdsOf(did, s)).host, tok = (aud: string, lxm: string) => api(`${s}/xrpc/com.atproto.server.getServiceAuth`, { headers: h, query: { aud, lxm, exp: Math.floor(Date.now() / 1000) + 1700 } }).then((r) => r.token);
      const r = await api(`${V}/app.bsky.video.uploadVideo`, { method: "POST", headers: { ...bearer(await tok(`did:web:${pds}`, "com.atproto.repo.uploadBlob")), "content-type": "video/mp4" }, query: { did, name: `${vid.id}.mp4` }, body: new Uint8Array(await mediaBytes(vid)), timeoutMs: 280_000 }).catch((e) => { if (e.status === 409 && e.body?.jobId) return e.body; throw e; });
      await j.save({ videoJob: r.jobId ?? r.jobStatus?.jobId }); return { wait: 5000 };
    }
    const st = (await api(`${V}/app.bsky.video.getJobStatus`, { query: { jobId: j.state.videoJob } })).jobStatus;
    if (st.state === "JOB_STATE_FAILED") throw content(`Bluesky could not process the video: ${st.error ?? st.message ?? ""}`); if (!st.blob) return { wait: 8000 };
    embed = { $type: "app.bsky.embed.video", video: st.blob, alt: vid.alt ?? undefined, aspectRatio: vid.width ? { width: vid.width, height: vid.height } : undefined };
  } else if (j.media.length) {
    const images = j.state.images ?? []; for (const m of j.media.slice(images.length)) { const f = await fitImage(await mediaBytes(m), { maxBytes: 976_560, maxWidth: 2048 }); images.push({ alt: (m.alt ?? "").slice(0, 2000), image: await upload(f.data, f.mime), aspectRatio: { width: f.width, height: f.height } }); await j.save({ images }); }
    embed = { $type: "app.bsky.embed.images", images };
  } else { const u = j.link ?? linkIn(text); if (u) { const k = await linkCard(u); let thumb; if (k.image) try { const r = await safeFetch(k.image, { signal: AbortSignal.timeout(15_000), maxBytes: 10_000_000 }), f = await fitImage(Buffer.from(await r.arrayBuffer()), { maxBytes: 976_560, maxWidth: 1200, jpeg: true }); thumb = await upload(f.data, f.mime); } catch { /* a card without a picture is fine */ } embed = { $type: "app.bsky.embed.external", external: { uri: u, title: k.title.slice(0, 300), description: k.description.slice(0, 1000), thumb } }; } }
  // A key made from our own id: writing the same record twice changes nothing, so a lost answer is safe to repeat.
  const rkey = j.state.rkey ?? tid(); await j.save({ rkey, createdAt: j.state.createdAt ?? new Date().toISOString() }); await j.sent();
  await api(`${s}/xrpc/com.atproto.repo.putRecord`, { headers: h, json: { repo: c.config.did, collection: "app.bsky.feed.post", rkey, record: { $type: "app.bsky.feed.post", text, facets: facets.length ? facets : undefined, embed, langs: j.options.language ? [j.options.language] : undefined, createdAt: j.state.createdAt } } });
  return { id: `at://${c.config.did}/app.bsky.feed.post/${rkey}`, url: `https://bsky.app/profile/${c.config.handle}/post/${rkey}` };
}
const B32 = "234567abcdefghijklmnopqrstuvwxyz";
const tid = () => { let n = (BigInt(Date.now()) * 1000n << 10n) | BigInt(Math.floor(Math.random() * 1024)), o = ""; for (let i = 0; i < 13; i++) { o = B32[Number(n & 31n)] + o; n >>= 5n; } return o; };
async function pdsOf(did: string, fallback: string) { const d = await api(did.startsWith("did:web:") ? `https://${did.slice(8)}/.well-known/did.json` : `https://plc.directory/${did}`).catch(() => null); return d?.service?.find((x: any) => x.id === "#atproto_pds")?.serviceEndpoint ?? fallback; }

async function mastodon(j: Job): Promise<Done> {
  const b = j.conn.config.instance, h = bearer(j.conn.secret.access_token), ids: string[] = j.state.media ?? [];
  for (const m of j.media.slice(ids.length)) { const f = isImg(m) && m.mime !== "image/gif" ? await fitImage(await mediaBytes(m), { maxBytes: 8_000_000, maxWidth: 3840 }) : { data: await mediaBytes(m), mime: m.mime }, r = await api(`${b}/api/v2/media`, { method: "POST", headers: h, body: form({ description: m.alt?.slice(0, 1500) }, { file: { ...f, name: m.name } }), timeoutMs: 180_000 }); ids.push(r.id); await j.save({ media: ids }); }
  for (const i of ids) { const r = await api(`${b}/api/v1/media/${i}`, { headers: h }); if (!r.url) return { wait: 5000 }; }
  await j.sent(); // The server remembers this key for an hour, so repeating it cannot post twice.
  const r = await api(`${b}/api/v1/statuses`, { headers: { ...h, "idempotency-key": j.targetId }, json: { status: withLink("mastodon", j.text, j.link), media_ids: ids.length ? ids : undefined, visibility: j.options.visibility ?? "public", spoiler_text: j.options.warning || undefined, language: j.options.language || undefined } });
  return { id: r.id, url: r.url };
}
async function telegram(j: Job): Promise<Done> {
  const b = `https://api.telegram.org/bot${j.conn.secret.access_token}`, chat = j.conn.external_id, text = withLink("telegram", j.text, j.link), url = (id: number) => (j.conn.config.username ? `https://t.me/${j.conn.config.username}/${id}` : `https://t.me/c/${chat.replace(/^-100/, "")}/${id}`);
  const files = await Promise.all(j.media.map(async (m) => ({ m, f: isImg(m) && m.mime !== "image/gif" ? await fitImage(await mediaBytes(m), { maxBytes: 9_500_000, maxWidth: 4096, jpeg: true }) : { data: await mediaBytes(m), mime: m.mime } }))), short = text.length <= 1024;
  if (!files.length) { await j.sent(); const r = (await api(`${b}/sendMessage`, { json: { chat_id: chat, text, disable_notification: !!j.options.silent } })).result; return { id: String(r.message_id), url: url(r.message_id) }; }
  if (!j.state.first) {
    await j.sent(); let r: any;
    if (files.length === 1) { const { m, f } = files[0], k = m.mime === "image/gif" ? "Animation" : isVid(m) ? "Video" : isImg(m) ? "Photo" : "Document"; r = (await api(`${b}/send${k}`, { method: "POST", body: form({ chat_id: chat, caption: short ? text : undefined }, { [k.toLowerCase()]: { ...f, name: m.name } }), timeoutMs: 180_000 })).result; }
    else r = (await api(`${b}/sendMediaGroup`, { method: "POST", body: form({ chat_id: chat, media: JSON.stringify(files.map(({ m }, i) => ({ type: isVid(m) ? "video" : "photo", media: `attach://f${i}`, caption: i === 0 && short ? text : undefined }))) }, Object.fromEntries(files.map(({ m, f }, i) => [`f${i}`, { ...f, name: m.name }]))), timeoutMs: 180_000 })).result[0];
    await j.save({ first: r.message_id, publish_sent: false });
  }
  if (!short && !j.state.second) { await j.sent(); await api(`${b}/sendMessage`, { json: { chat_id: chat, text, reply_parameters: { message_id: j.state.first } } }); await j.save({ second: true }); }
  return { id: String(j.state.first), url: url(j.state.first) };
}
async function discord(j: Job): Promise<Done> {
  const files = await Promise.all(j.media.map(async (m) => ({ data: await mediaBytes(m), name: m.name, mime: m.mime, alt: m.alt }))), payload = { content: withLink("discord", j.text, j.link), allowed_mentions: { parse: [] }, attachments: files.map((f, i) => ({ id: i, filename: f.name, description: f.alt?.slice(0, 1024) || undefined })) };
  await j.sent(); const u = `${j.conn.secret.webhook}?wait=true`, r = files.length ? await api(u, { method: "POST", body: form({ payload_json: JSON.stringify(payload) }, Object.fromEntries(files.map((f, i) => [`files[${i}]`, f]))), timeoutMs: 120_000 }) : await api(u, { json: { content: payload.content, allowed_mentions: payload.allowed_mentions } });
  return { id: r.id, url: j.conn.config.guild ? `https://discord.com/channels/${j.conn.config.guild}/${r.channel_id}/${r.id}` : null };
}
async function x(j: Job): Promise<Done> {
  const X = "https://api.x.com/2", h = bearer(j.conn.secret.access_token), ids: string[] = j.state.media ?? [];
  for (const m of j.media.slice(ids.length)) {
    const vid = isVid(m) || m.mime === "image/gif", f = vid ? { data: await mediaBytes(m), mime: m.mime } : await fitImage(await mediaBytes(m), { maxBytes: 4_900_000, maxWidth: 2048 });
    const init = (await api(`${X}/media/upload/initialize`, { headers: h, json: { media_type: f.mime, total_bytes: f.data.length, media_category: isVid(m) ? "tweet_video" : m.mime === "image/gif" ? "tweet_gif" : "tweet_image" } })).data;
    for (let i = 0, n = 0; i < f.data.length; i += 1_000_000, n++) await api(`${X}/media/upload/${init.id}/append`, { method: "POST", headers: h, body: form({ segment_index: n }, { media: { data: f.data.subarray(i, i + 1_000_000), name: "part", mime: "application/octet-stream" } }), timeoutMs: 120_000 });
    await api(`${X}/media/upload/${init.id}/finalize`, { method: "POST", headers: h }); if (m.alt) await api(`${X}/media/metadata`, { headers: h, json: { id: init.id, metadata: { alt_text: { text: m.alt.slice(0, 1000) } } } }).catch(() => {}); ids.push(init.id); await j.save({ media: ids, slow: j.state.slow || vid });
  }
  if (j.state.slow) for (const i of ids) { const p = (await api(`${X}/media/upload`, { headers: h, query: { command: "STATUS", media_id: i } })).data?.processing_info; if (p?.state === "failed") throw content(`X could not process the media: ${p.error?.message ?? ""}`); if (p && p.state !== "succeeded") return { wait: (p.check_after_secs ?? 5) * 1000 }; }
  await j.sent(); const r = (await api(`${X}/tweets`, { headers: h, json: { text: withLink("x", j.text, j.link), media: ids.length ? { media_ids: ids } : undefined, reply_settings: j.options.replies && j.options.replies !== "everyone" ? j.options.replies : undefined } })).data;
  return { id: r.id, url: `https://x.com/${j.conn.config.username}/status/${r.id}` };
}
const little = (t: string) => t.replace(/[\\|{}@[\]()<>*_~]/g, (c) => `\\${c}`).replace(/#(?![\p{L}\p{N}])/gu, "\\#");
async function linkedin(j: Job): Promise<Done> {
  const L = "https://api.linkedin.com/rest", h = liHeaders(j.conn.secret.access_token), owner = j.conn.external_id, st = j.state.assets ?? [];
  const put = async (url: string, data: Buffer, mime = "application/octet-stream") => { const r = await safeFetch(url, { method: "PUT", headers: { ...bearer(j.conn.secret.access_token), "content-type": mime }, body: new Uint8Array(data), signal: AbortSignal.timeout(280_000) }); if (!r.ok) throw new ApiError(`LinkedIn refused the upload (${r.status})`, r.status, r.status >= 500); return r.headers.get("etag") ?? ""; };
  const image = async (data: Buffer) => { const v = (await api(`${L}/images`, { headers: h, query: { action: "initializeUpload" }, json: { initializeUploadRequest: { owner } } })).value; await put(v.uploadUrl, data); return v.image as string; };
  for (const m of j.media.slice(st.length)) {
    if (isImg(m)) st.push({ kind: "images", urn: await image((await fitImage(await mediaBytes(m), { maxBytes: 5_000_000, maxWidth: 2048 })).data), alt: m.alt });
    else if (isVid(m)) { const d = await mediaBytes(m), v = (await api(`${L}/videos`, { headers: h, query: { action: "initializeUpload" }, json: { initializeUploadRequest: { owner, fileSizeBytes: d.length, uploadCaptions: false, uploadThumbnail: false } } })).value, tags = []; for (const i of v.uploadInstructions) tags.push(await put(i.uploadUrl, d.subarray(i.firstByte, i.lastByte + 1))); await api(`${L}/videos`, { headers: h, query: { action: "finalizeUpload" }, json: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? "", uploadedPartIds: tags.map((t) => t.replace(/"/g, "")) } } }); st.push({ kind: "videos", urn: v.video }); }
    else { const v = (await api(`${L}/documents`, { headers: h, query: { action: "initializeUpload" }, json: { initializeUploadRequest: { owner } } })).value; await put(v.uploadUrl, await mediaBytes(m)); st.push({ kind: "documents", urn: v.document, title: m.name }); }
    await j.save({ assets: st });
  }
  for (const a of st) { const r = await api(`${L}/${a.kind}/${encodeURIComponent(a.urn)}`, { headers: h }); if (r.status === "PROCESSING_FAILED") throw content("LinkedIn could not process the media"); if (r.status !== "AVAILABLE") return { wait: 5000 }; }
  const link = !st.length ? j.link ?? linkIn(j.text) : null; let c: any;
  if (st.length > 1) c = { multiImage: { images: st.map((a: any) => ({ id: a.urn, altText: (a.alt ?? "").slice(0, 4086) })) } }; else if (st.length) c = { media: { id: st[0].urn, altText: st[0].kind === "images" ? (st[0].alt ?? "").slice(0, 4086) : undefined, title: st[0].kind !== "images" ? j.options.title || st[0].title || undefined : undefined } };
  else if (link) { const k = await linkCard(link); let thumbnail; if (k.image) try { const r = await safeFetch(k.image, { signal: AbortSignal.timeout(15_000) }); thumbnail = await image((await fitImage(Buffer.from(await r.arrayBuffer()), { maxBytes: 5_000_000, maxWidth: 1200, jpeg: true })).data); } catch { /* no picture */ } c = { article: { source: link, title: k.title.slice(0, 399), description: k.description.slice(0, 1000) || undefined, thumbnail } }; }
  await j.sent(); const res = await safeFetch(`${L}/posts`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ author: owner, commentary: little(j.text), visibility: j.options.visibility === "connections" ? "CONNECTIONS" : "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, content: c, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false }), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) { const b: any = await res.json().catch(() => ({})); throw new ApiError(`LinkedIn answered ${res.status}: ${b.message ?? ""}`, res.status, res.status === 429, undefined, b); }
  const id = res.headers.get("x-restli-id"); if (!id) throw new ApiError("LinkedIn gave no post id", 500, false); return { id, url: `https://www.linkedin.com/feed/update/${id}` };
}
async function facebook(j: Job): Promise<Done> {
  if (j.media.length) reach(); const p = j.conn.external_id, h = bearer(j.conn.secret.access_token), kind = j.options.kind ?? "post", v = j.media.find(isVid);
  if (kind === "story" && !v) { const ph = j.state.photo ?? (await api(`${FB}/${p}/photos`, { headers: h, form: { url: mediaUrl(j.media[0]), published: false } })).id; await j.save({ photo: ph }); await j.sent(); const r = await api(`${FB}/${p}/photo_stories`, { headers: h, form: { photo_id: ph } }); return { id: r.post_id, url: `https://www.facebook.com/stories/${p}/${r.post_id}` }; }
  if (v && (kind === "reel" || kind === "story")) {
    const edge = kind === "reel" ? "video_reels" : "video_stories";
    if (!j.state.video) { const s = await api(`${FB}/${p}/${edge}`, { headers: h, form: { upload_phase: "start" } }); await api(s.upload_url, { method: "POST", headers: { authorization: `OAuth ${j.conn.secret.access_token}`, file_url: mediaUrl(v) }, timeoutMs: 180_000 }); await j.save({ video: s.video_id }); return { wait: 8000 }; }
    const st = (await api(`${FB}/${j.state.video}`, { headers: h, query: { fields: "status" } })).status; if (st?.uploading_phase?.status === "error" || st?.video_status === "error") throw content(`Facebook could not process the video: ${st.uploading_phase?.errors?.[0]?.message ?? st.processing_phase?.errors?.[0]?.message ?? ""}`); if (st?.uploading_phase?.status !== "complete") return { wait: 8000 };
    await j.sent(); const r = await api(`${FB}/${p}/${edge}`, { headers: h, form: { upload_phase: "finish", video_id: j.state.video, video_state: kind === "reel" ? "PUBLISHED" : undefined, description: kind === "reel" ? j.text : undefined } }); return kind === "reel" ? { id: j.state.video, url: `https://www.facebook.com/reel/${j.state.video}` } : { id: r.post_id ?? j.state.video, url: null };
  }
  if (v) { await j.sent(); const r = await api(`${FB}/${p}/videos`, { headers: h, form: { file_url: mediaUrl(v), description: withLink("instagram", j.text, j.link), title: j.options.title || undefined }, timeoutMs: 180_000 }); return { id: r.id, url: `https://www.facebook.com/${p}/videos/${r.id}` }; }
  const photos: string[] = j.state.photos ?? []; for (const m of j.media.slice(photos.length)) { photos.push((await api(`${FB}/${p}/photos`, { headers: h, form: { url: mediaUrl(m), published: false, alt_text_custom: m.alt?.slice(0, 1000) } })).id); await j.save({ photos }); }
  await j.sent(); const r = await api(`${FB}/${p}/feed`, { headers: h, form: { message: photos.length && j.link && !j.text.includes(j.link) ? `${j.text}\n\n${j.link}` : j.text, link: photos.length ? undefined : j.link ?? undefined, ...Object.fromEntries(photos.map((x, i) => [`attached_media[${i}]`, JSON.stringify({ media_fbid: x })])) } }); return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}
async function instagram(j: Job): Promise<Done> {
  reach(); const u = j.conn.external_id, h = bearer(j.conn.secret.access_token), kind = j.options.kind ?? "feed", text = withLink("instagram", j.text, j.link), s = j.state;
  const make = (f: any) => api(`${IG}/${u}/media`, { headers: h, form: f }).then((r) => String(r.id)), src = (m: Media) => (isVid(m) ? { video_url: mediaUrl(m) } : { image_url: `${mediaUrl(m)}`, alt_text: m.alt?.slice(0, 1000) || undefined });
  const ready = async (id: string) => { const r = await api(`${IG}/${id}`, { headers: h, query: { fields: "status_code,status" } }); if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw content(`Instagram could not use the media: ${r.status ?? r.status_code}`); return r.status_code as string; };
  const q = !s.container && !s.children ? await api(`${IG}/${u}/content_publishing_limit`, { headers: h, query: { fields: "config,quota_usage" } }).then((r) => r.data?.[0], () => null) : null; if (q && q.quota_usage >= (q.config?.quota_total ?? 50)) throw new ApiError("Instagram's daily post limit is reached", 429, true, 3600_000);
  if (!s.container) {
    if (j.media.length > 1) {
      const kids: string[] = s.children ?? []; for (const m of j.media.slice(kids.length)) { kids.push(await make({ ...src(m), is_carousel_item: true, media_type: isVid(m) ? "VIDEO" : undefined })); await j.save({ children: kids }); }
      for (const k of kids) if ((await ready(k)) !== "FINISHED") return { wait: 6000 }; await j.save({ container: await make({ media_type: "CAROUSEL", children: kids.join(","), caption: text }) });
    } else { const m = j.media[0]; await j.save({ container: await make({ ...src(m), media_type: kind === "story" ? "STORIES" : isVid(m) ? "REELS" : undefined, caption: kind === "story" ? undefined : text, share_to_feed: kind === "reel" ? j.options.share_to_feed !== false : undefined }) }); }
  }
  const st = await ready(s.container); if (st === "PUBLISHED") return latest(j, h, u); if (st !== "FINISHED") return { wait: 6000 };
  await j.sent(); const r = await api(`${IG}/${u}/media_publish`, { headers: h, form: { creation_id: s.container } }); const url = await api(`${IG}/${r.id}`, { headers: h, query: { fields: "permalink" } }).then((x) => x.permalink, () => null); return { id: String(r.id), url };
}
/** The container says it is live but we never got the id back: find it among the newest posts. */
async function latest(j: Job, h: any, u: string): Promise<Done> { const r = await api(`${IG}/${u}/media`, { headers: h, query: { fields: "id,permalink,caption", limit: 5 } }), m = (r.data ?? []).find((x: any) => (x.caption ?? "").trim() === withLink("instagram", j.text, j.link).trim()) ?? r.data?.[0]; return { id: m?.id ?? j.state.container, url: m?.permalink ?? null }; }
async function threads(j: Job): Promise<Done> {
  if (j.media.length) reach(); const T = "https://graph.threads.net/v1.0", u = j.conn.external_id, h = bearer(j.conn.secret.access_token), s = j.state, make = (f: any) => api(`${T}/${u}/threads`, { headers: h, form: f }).then((r) => String(r.id)), text = withLink("threads", j.text, j.link), src = (m: Media) => (isVid(m) ? { media_type: "VIDEO", video_url: mediaUrl(m) } : { media_type: "IMAGE", image_url: mediaUrl(m) }), alt = (m: Media) => ({ alt_text: m.alt?.slice(0, 1000) || undefined });
  const ready = async (id: string) => { const r = await api(`${T}/${id}`, { headers: h, query: { fields: "status,error_message" } }); if (r.status === "ERROR" || r.status === "EXPIRED") throw content(`Threads could not use the media: ${r.error_message ?? r.status}`); return r.status === "FINISHED" || r.status === "PUBLISHED"; };
  if (!s.container) { if (j.media.length > 1) { const kids: string[] = s.children ?? []; for (const m of j.media.slice(kids.length)) { kids.push(await make({ ...src(m), ...alt(m), is_carousel_item: true })); await j.save({ children: kids }); } for (const k of kids) if (!(await ready(k))) return { wait: 6000 }; await j.save({ container: await make({ media_type: "CAROUSEL", children: kids.join(","), text }) }); } else await j.save({ container: await make(j.media.length ? { ...src(j.media[0]), ...alt(j.media[0]), text } : { media_type: "TEXT", text }) }); }
  if (!(await ready(s.container))) return { wait: 5000 }; await j.sent(); // Publishing the same container again returns the same post.
  const r = await api(`${T}/${u}/threads_publish`, { headers: h, form: { creation_id: s.container } }), url = await api(`${T}/${r.id}`, { headers: h, query: { fields: "permalink" } }).then((x) => x.permalink, () => null); return { id: String(r.id), url };
}
const tiktokErr = (r: any) => { if (r?.error && r.error.code !== "ok") throw new ApiError(`TikTok: ${r.error.message || r.error.code}`, /rate_limit|too_many|user_cap/.test(r.error.code) ? 429 : 400, false, undefined, r); return r.data; };
async function tiktok(j: Job): Promise<Done> {
  const T = "https://open.tiktokapis.com/v2", h = { ...bearer(j.conn.secret.access_token), "content-type": "application/json; charset=UTF-8" }, o = j.options, s = j.state, post = async (p: string, json: any) => tiktokErr(await api(`${T}${p}`, { headers: h, json }));
  if (!s.publish_id) {
    const who = await post("/post/publish/creator_info/query/", {}); if (!who.privacy_level_options?.includes(o.privacy)) throw content("This TikTok account does not allow the chosen audience");
    const info = { title: withLink("tiktok", j.text, j.link), privacy_level: o.privacy, disable_comment: who.comment_disabled || !!o.no_comments, brand_content_toggle: !!o.branded, brand_organic_toggle: !!o.own_brand }, v = j.media.find(isVid); await j.sent();
    if (v) {
      const d = await mediaBytes(v), size = d.length, chunk = size <= 64_000_000 ? size : 10_000_000, n = size <= 64_000_000 ? 1 : Math.floor(size / chunk), r = await post("/post/publish/video/init/", { post_info: { ...info, disable_duet: who.duet_disabled || !!o.no_duet, disable_stitch: who.stitch_disabled || !!o.no_stitch }, source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: n } });
      for (let i = 0; i < n; i++) { const a = i * chunk, b = i === n - 1 ? size : a + chunk, x = await safeFetch(r.upload_url, { method: "PUT", headers: { "content-type": v.mime, "content-range": `bytes ${a}-${b - 1}/${size}` }, body: new Uint8Array(d.subarray(a, b)), signal: AbortSignal.timeout(280_000) }); if (x.status >= 400) throw content(`TikTok refused the upload (${x.status})`); } await j.save({ publish_id: r.publish_id });
    } else { reach(); const r = await post("/post/publish/content/init/", { post_info: { ...info, title: (o.title ?? "").slice(0, 90), description: info.title }, source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: j.media.map(mediaUrl) }, post_mode: "DIRECT_POST", media_type: "PHOTO" }); await j.save({ publish_id: r.publish_id }); }
    return { wait: 6000 };
  }
  const r = await safeFetch(`${T}/post/publish/status/fetch/`, { method: "POST", headers: h, body: JSON.stringify({ publish_id: s.publish_id }), signal: AbortSignal.timeout(30_000) }), raw = await r.text(), b = JSON.parse(raw), d = tiktokErr(b);
  if (d.status === "FAILED") throw content(`TikTok could not publish: ${d.fail_reason}`); if (!/PUBLISH_COMPLETE|SEND_TO_USER_INBOX/.test(d.status)) return { wait: 8000 };
  const id = raw.match(/"publicaly_available_post_id"\s*:\s*\[\s*"?(\d+)/)?.[1]; return { id: id ?? s.publish_id, url: id && j.conn.config.username ? `https://www.tiktok.com/@${j.conn.config.username}/${j.media.some(isVid) ? "video" : "photo"}/${id}` : null };
}
async function youtube(j: Job): Promise<Done> {
  const v = j.media.find(isVid)!, d = await mediaBytes(v), h = bearer(j.conn.secret.access_token), o = j.options;
  if (!j.state.upload) { const r = await safeFetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", { method: "POST", headers: { ...h, "content-type": "application/json", "x-upload-content-length": String(d.length), "x-upload-content-type": v.mime }, body: JSON.stringify({ snippet: { title: o.title, description: withLink("youtube", j.text, j.link), tags: o.tags?.length ? o.tags : undefined, categoryId: o.category || "22" }, status: { privacyStatus: o.privacy ?? "public", selfDeclaredMadeForKids: !!o.kids } }), signal: AbortSignal.timeout(60_000) }); if (!r.ok) { const b: any = await r.json().catch(() => null), why = b?.error?.errors?.[0]?.reason; throw new ApiError(`YouTube: ${b?.error?.message ?? r.status}`, /quota|uploadLimit|PerDay/i.test(why ?? "") ? 429 : r.status, r.status >= 500, /quota|uploadLimit|PerDay/i.test(why ?? "") ? 6 * 3600_000 : undefined, b); } await j.save({ upload: r.headers.get("location") }); }
  await j.sent(); // The upload address remembers how far it got, so an interrupted upload carries on.
  let at = 0, done: any; const probe = async () => { const r = await safeFetch(j.state.upload, { method: "PUT", redirect: "manual", headers: { "content-range": `bytes */${d.length}`, "content-length": "0" }, signal: AbortSignal.timeout(30_000) }); if (r.status === 200 || r.status === 201) done = await r.json(); else if (r.status === 308) at = r.headers.get("range") ? Number(r.headers.get("range")!.split("-")[1]) + 1 : 0; else throw content("The YouTube upload expired. Try again."); };
  if (j.state.started) await probe(); else await j.save({ started: true });
  for (let bad = 0; !done && at < d.length; ) { const end = Math.min(d.length, at + 8 * 1024 * 1024); try { const r = await safeFetch(j.state.upload, { method: "PUT", redirect: "manual", headers: { "content-range": `bytes ${at}-${end - 1}/${d.length}` }, body: new Uint8Array(d.subarray(at, end)), signal: AbortSignal.timeout(280_000) }); if (r.status === 308) at = Number(r.headers.get("range")?.split("-")[1] ?? -1) + 1; else if (r.ok) done = await r.json(); else if (r.status >= 500) throw new Error("busy"); else { const b: any = await r.json().catch(() => null); throw content(`YouTube: ${b?.error?.message ?? r.status}`); } bad = 0; } catch (e: any) { if (e instanceof ApiError || ++bad > 4) throw e; await new Promise((r) => setTimeout(r, 1000 * 2 ** bad)); await probe(); } }
  return { id: done.id, url: `https://www.youtube.com/watch?v=${done.id}` };
}
async function pinterest(j: Job): Promise<Done> {
  const P = "https://api.pinterest.com/v5", h = bearer(j.conn.secret.access_token), o = j.options, v = j.media.find(isVid); let src: any;
  if (v) { if (!j.state.media) { const r = await api(`${P}/media`, { headers: h, json: { media_type: "video" } }), up = await safeFetch(r.upload_url, { method: "POST", body: form(r.upload_parameters, { file: { data: await mediaBytes(v), name: v.name, mime: v.mime } }), signal: AbortSignal.timeout(280_000) }); if (!up.ok) throw new ApiError("Pinterest refused the upload", up.status, up.status >= 500); await j.save({ media: r.media_id }); return { wait: 8000 }; } const s = await api(`${P}/media/${j.state.media}`, { headers: h }); if (s.status === "failed") throw content("Pinterest could not process the video"); if (s.status !== "succeeded") return { wait: 8000 }; src = { source_type: "video_id", media_id: j.state.media, cover_image_key_frame_time: 1 }; }
  else { const imgs = await Promise.all(j.media.map(async (m) => { const f = await fitImage(await mediaBytes(m), { maxBytes: 9_000_000, maxWidth: 1600 }); return { content_type: f.mime, data: f.data.toString("base64") }; })); src = imgs.length === 1 ? { source_type: "image_base64", ...imgs[0] } : { source_type: "multiple_image_base64", items: imgs }; }
  await j.sent(); const r = await api(`${P}/pins`, { headers: h, json: { board_id: o.board_id, title: o.title || undefined, description: j.text, link: j.link ?? undefined, alt_text: j.media[0]?.alt?.slice(0, 500) || undefined, media_source: src }, timeoutMs: 120_000 }); return { id: r.id, url: `https://www.pinterest.com/pin/${r.id}` };
}
async function reddit(j: Job): Promise<Done> {
  const h = { ...bearer(j.conn.secret.access_token), "user-agent": UA }, o = j.options, sr = o.subreddit.replace(/^\/?r\//, ""); await j.sent();
  const r = await api("https://oauth.reddit.com/api/submit", { headers: h, form: { api_type: "json", sr, title: o.title, kind: j.link && !j.text.trim() ? "link" : "self", url: j.link && !j.text.trim() ? j.link : undefined, text: j.text.trim() ? (j.link && !j.text.includes(j.link) ? `${j.text}\n\n${j.link}` : j.text) : undefined, flair_id: o.flair_id || undefined, resubmit: true } }), e = r.json?.errors?.[0];
  if (e) throw new ApiError(`Reddit: ${e[1]}`, e[0] === "RATELIMIT" ? 429 : 400, false, 600_000, { refused: true }); return { id: r.json.data.name, url: r.json.data.url };
}
export const PUBLISHERS: Record<string, (j: Job) => Promise<Done>> = { bluesky, mastodon, telegram, discord, x, linkedin, facebook, instagram, threads, tiktok, youtube, pinterest, reddit };
/** Networks where repeating the last call gives the same post, so a lost answer can be settled by asking again. */
export const REPEATABLE = new Set(["bluesky", "mastodon", "threads", "instagram", "tiktok", "youtube"]);

export async function comment(c: Conn, postId: string, text: string) {
  const h = bearer(c.secret.access_token);
  if (c.provider === "facebook") await api(`${FB}/${postId}/comments`, { headers: h, form: { message: text } }); else if (c.provider === "instagram") await api(`${IG}/${postId}/comments`, { headers: h, form: { message: text } });
  else if (c.provider === "linkedin") await api(`https://api.linkedin.com/rest/socialActions/${encodeURIComponent(postId)}/comments`, { headers: liHeaders(c.secret.access_token), json: { actor: c.external_id, object: postId, message: { text } } });
}
export type Metrics = Partial<Record<"views" | "reach" | "likes" | "comments" | "shares" | "saves" | "clicks", number>>;
const n = (v: any) => (v === undefined || v === null || v === "" ? undefined : Number(v));
export const METRICS: Record<string, (c: Conn, id: string) => Promise<Metrics>> = {
  bluesky: async (c, id) => { const p = (await api(`${c.config.service}/xrpc/app.bsky.feed.getPosts`, { headers: bskyAuth(c.secret), query: { uris: id } })).posts[0]; return { likes: p?.likeCount, comments: p?.replyCount, shares: (p?.repostCount ?? 0) + (p?.quoteCount ?? 0) }; },
  mastodon: async (c, id) => { const p = await api(`${c.config.instance}/api/v1/statuses/${id}`, { headers: bearer(c.secret.access_token) }); return { likes: p.favourites_count, comments: p.replies_count, shares: p.reblogs_count }; },
  x: async (c, id) => { const p = (await api(`https://api.x.com/2/tweets/${id}`, { headers: bearer(c.secret.access_token), query: { "tweet.fields": "public_metrics" } })).data.public_metrics; return { views: p.impression_count, likes: p.like_count, comments: p.reply_count, shares: p.retweet_count + p.quote_count, saves: p.bookmark_count }; },
  facebook: async (c, id) => { const p = await api(`${FB}/${id}`, { headers: bearer(c.secret.access_token), query: { fields: "shares,comments.limit(0).summary(total_count),reactions.limit(0).summary(total_count)" } }), i = await api(`${FB}/${id}/insights`, { headers: bearer(c.secret.access_token), query: { metric: "post_media_view,post_total_media_view_unique,post_clicks" } }).catch(() => ({ data: [] })), g = (k: string) => n(i.data.find((x: any) => x.name === k)?.values?.[0]?.value); return { views: g("post_media_view"), reach: g("post_total_media_view_unique"), clicks: g("post_clicks"), likes: p.reactions?.summary?.total_count, comments: p.comments?.summary?.total_count, shares: p.shares?.count ?? 0 }; },
  instagram: async (c, id) => { const i = await api(`${IG}/${id}/insights`, { headers: bearer(c.secret.access_token), query: { metric: "reach,views,likes,comments,shares,saved" } }), g = (k: string) => n(i.data.find((x: any) => x.name === k)?.values?.[0]?.value); return { reach: g("reach"), views: g("views"), likes: g("likes"), comments: g("comments"), shares: g("shares"), saves: g("saved") }; },
  threads: async (c, id) => { const i = await api(`https://graph.threads.net/v1.0/${id}/insights`, { headers: bearer(c.secret.access_token), query: { metric: "views,likes,replies,reposts,quotes" } }), g = (k: string) => n(i.data.find((x: any) => x.name === k)?.values?.[0]?.value) ?? 0; return { views: g("views"), likes: g("likes"), comments: g("replies"), shares: g("reposts") + g("quotes") }; },
  tiktok: async (c, id) => { const v = tiktokErr(await api("https://open.tiktokapis.com/v2/video/query/", { headers: bearer(c.secret.access_token), query: { fields: "id,view_count,like_count,comment_count,share_count" }, json: { filters: { video_ids: [id] } } })).videos?.[0]; return { views: v?.view_count, likes: v?.like_count, comments: v?.comment_count, shares: v?.share_count }; },
  youtube: async (c, id) => { const s = (await api("https://www.googleapis.com/youtube/v3/videos", { headers: bearer(c.secret.access_token), query: { part: "statistics", id } })).items?.[0]?.statistics ?? {}; return { views: n(s.viewCount), likes: n(s.likeCount), comments: n(s.commentCount) }; },
  pinterest: async (c, id) => { const d = (x: number) => new Date(Date.now() - x * 864e5).toISOString().slice(0, 10), r = await api(`https://api.pinterest.com/v5/pins/${id}/analytics`, { headers: bearer(c.secret.access_token), query: { start_date: d(89), end_date: d(0), metric_types: "IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK" } }), s = r.all?.summary_metrics ?? {}; return { views: n(s.IMPRESSION), saves: n(s.SAVE), clicks: n(s.OUTBOUND_CLICK) }; },
  reddit: async (c, id) => { const p = (await api("https://oauth.reddit.com/api/info", { headers: { ...bearer(c.secret.access_token), "user-agent": UA }, query: { id } })).data.children[0]?.data ?? {}; return { likes: p.score, comments: p.num_comments }; },
};
/** Choices the composer needs from the network itself. */
export async function composeOptions(c: Conn): Promise<any> {
  const h = bearer(c.secret.access_token);
  if (c.provider === "pinterest") { const boards = []; let bookmark: string | undefined; do { const r: any = await api("https://api.pinterest.com/v5/boards", { headers: h, query: { page_size: 100, bookmark } }); boards.push(...r.items.map((b: any) => ({ value: b.id, label: b.name }))); bookmark = r.bookmark; } while (bookmark && boards.length < 1000); return { boards }; }
  if (c.provider === "tiktok") { const d = tiktokErr(await api("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", { headers: h, json: {} })); return { privacy: d.privacy_level_options, noComments: d.comment_disabled, noDuet: d.duet_disabled, noStitch: d.stitch_disabled, maxSeconds: d.max_video_post_duration_sec }; }
  if (c.provider === "reddit") { const r = await api("https://oauth.reddit.com/subreddits/mine/subscriber", { headers: { ...h, "user-agent": UA }, query: { limit: 100 } }); return { subreddits: r.data.children.map((x: any) => ({ value: x.data.display_name, label: x.data.display_name_prefixed })) }; }
  return {};
}
export const contentHash = (s: string) => createHash("sha256").update(s).digest("hex");
