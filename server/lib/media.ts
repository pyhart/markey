import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type { Tx } from "../db/client.ts";
import { env, publicUrl } from "../env.ts";
import { ApiError, safeFetch } from "./net.ts";
import { token } from "./vault.ts";

const DIR = resolve(process.env.MEDIA_DIR ?? (env.NODE_ENV === "test" ? "data/test-media" : "data/media"));
export const MEDIA_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "audio/mpeg": "mp3", "audio/ogg": "ogg", "application/pdf": "pdf" };
/** Reads the type from the first bytes. The name and the type a browser sends are not trusted. */
export function sniff(b: Buffer): string | null {
  const h = b.subarray(0, 16), s = h.toString("latin1");
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "image/jpeg"; if (s.startsWith("\x89PNG")) return "image/png"; if (s.startsWith("GIF8")) return "image/gif"; if (s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") return "image/webp";
  if (s.slice(4, 8) === "ftyp") return s.slice(8, 10) === "qt" ? "video/quicktime" : "video/mp4"; if (h.readUInt32BE(0) === 0x1a45dfa3) return "video/webm"; if (s.startsWith("%PDF")) return "application/pdf"; if (s.startsWith("ID3") || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) return "audio/mpeg"; if (s.startsWith("OggS")) return "audio/ogg"; return null;
}
export type Media = { id: string; name: string; mime: string; size: number; width: number | null; height: number | null; storage_key: string; public_token: string; alt: string | null };
export async function saveMedia(tx: Tx, buf: Buffer, o: { name: string; by?: string | null; alt?: string | null; tags?: string[] }): Promise<Media> {
  const mime = buf.length > 16 ? sniff(buf) : null; if (!mime) throw new ApiError("This file type is not supported. Use an image, video, audio or PDF.", 422, false);
  const sha = createHash("sha256").update(buf).digest("hex"), [ex] = await tx`select * from media where sha256 = ${sha}`; if (ex) return ex as any;
  let width: number | null = null, height: number | null = null; if (mime.startsWith("image/")) try { const m = await sharp(buf).metadata(); const turned = (m.orientation ?? 1) >= 5; width = (turned ? m.height : m.width) ?? null; height = (turned ? m.width : m.height) ?? null; } catch { throw new ApiError("The image could not be read", 422, false); }
  const [w] = await tx`select current_setting('app.workspace_id') as id`, key = `${w.id}/${sha.slice(0, 2)}/${sha}.${MEDIA_TYPES[mime]}`; await mkdir(join(DIR, w.id, sha.slice(0, 2)), { recursive: true }); await writeFile(join(DIR, key), buf);
  return (await tx`insert into media (name, mime, size, width, height, sha256, storage_key, public_token, alt, tags, created_by) values (${o.name.slice(0, 200)}, ${mime}, ${buf.length}, ${width}, ${height}, ${sha}, ${key}, ${token(18)}, ${o.alt ?? null}, ${o.tags ?? []}, ${o.by ?? null}) returning *`)[0] as any;
}
/** Every file of a workspace, once the workspace itself is gone. */
export const dropFiles = (ws: string) => rm(join(DIR, ws), { recursive: true, force: true });
export const mediaPath = (m: { storage_key: string }) => join(DIR, m.storage_key);
export const mediaBytes = (m: { storage_key: string }) => readFile(mediaPath(m));
export const mediaUrl = (m: { public_token: string; mime: string }) => `${publicUrl}/m/${m.public_token}.${MEDIA_TYPES[m.mime] ?? "bin"}`;
export async function mediaFromUrl(tx: Tx, url: string, by?: string | null) { const r = await safeFetch(url, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new ApiError(`The file could not be fetched (${r.status})`, 422, false); return saveMedia(tx, Buffer.from(await r.arrayBuffer()), { name: decodeURIComponent(new URL(url).pathname.split("/").pop() || "file"), by }); }
/** Fits an image under a size limit by making it smaller, not blurrier. */
export async function fitImage(buf: Buffer, o: { maxBytes: number; maxWidth?: number; jpeg?: boolean }) {
  const m = await sharp(buf).metadata(); if (buf.length <= o.maxBytes && (!o.jpeg || m.format === "jpeg") && (!o.maxWidth || (m.width ?? 0) <= o.maxWidth) && (m.orientation ?? 1) === 1) return { data: buf, mime: `image/${m.format}`, width: m.width!, height: m.height! };
  let w = Math.min(o.maxWidth ?? 4096, m.width ?? 2048); for (let i = 0; i < 25; i++, w = Math.round(w * 0.9)) { const r = await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true }); if (r.data.length <= o.maxBytes) return { data: r.data, mime: "image/jpeg", width: r.info.width, height: r.info.height }; }
  throw new ApiError("The image could not be made small enough", 422, false);
}
