import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { Hono } from "hono";
import sharp from "sharp";
import { z } from "zod";
import { owner } from "../db/client.ts";
import { mediaBytes, mediaFromUrl, mediaPath, mediaUrl, saveMedia } from "../lib/media.ts";
import { type Env, body, can, db, fail, found, id, requireWorkspace } from "../lib/http.ts";
const out = (m: any) => ({ id: m.id, name: m.name, mime: m.mime, size: m.size, width: m.width, height: m.height, alt: m.alt, tags: m.tags, created_at: m.created_at, url: mediaUrl(m), path: new URL(mediaUrl(m)).pathname });
export const media = new Hono<Env>().use(requireWorkspace)
  .get("/", can("content.view"), async (c) => { const q = c.req.query("q") ?? "", kind = c.req.query("kind"); return c.json((await db(c, (tx) => tx`select * from media where (${q} = '' or name ilike ${"%" + q + "%"} or alt ilike ${"%" + q + "%"} or ${q} = any(tags)) ${kind ? tx`and mime like ${kind + "/%"}` : tx``} order by created_at desc limit 200`)).map(out)); })
  .post("/", can("content.create"), async (c) => { const f = await c.req.parseBody({ all: true }), files = [f.file].flat().filter((x): x is File => x instanceof File); if (!files.length) fail(422, "Choose a file"); const res = []; for (const x of files) { if (x.size > 100 * 1024 * 1024) fail(422, `${x.name} is over 100 MB`); const b = Buffer.from(await x.arrayBuffer()); res.push(out(await db(c, (tx) => saveMedia(tx, b, { name: x.name, by: c.get("user").id })))); } return c.json(res); })
  .post("/from-url", can("content.create"), async (c) => { const b = await body(c, z.object({ url: z.string().url() })); return c.json(out(await db(c, (tx) => mediaFromUrl(tx, b.url, c.get("user").id)))); })
  .post("/:id/crop", can("content.create"), async (c) => { const b = await body(c, z.object({ ratio: z.number().min(0.2).max(5), width: z.number().int().min(100).max(4000).default(1440) })), m: any = found((await db(c, (tx) => tx`select * from media where id = ${id(c)}`))[0], "File"); if (!m.mime.startsWith("image/")) fail(422, "Only images can be cropped"); const img = await sharp(await mediaBytes(m)).rotate().resize({ width: b.width, height: Math.round(b.width / b.ratio), fit: "cover", position: "attention" }).jpeg({ quality: 90 }).toBuffer(); return c.json(out(await db(c, (tx) => saveMedia(tx, img, { name: m.name.replace(/(\.\w+)?$/, `-${b.ratio.toFixed(2)}.jpg`), by: c.get("user").id, alt: m.alt })))); })
  .patch("/:id", can("content.edit"), async (c) => { const b: any = await body(c, z.object({ name: z.string().min(1).optional(), alt: z.string().max(2000).nullish(), tags: z.array(z.string()).optional() })); return c.json(out(found((await db(c, (tx) => tx`update media set ${tx(b)} where id = ${id(c)} returning *`))[0], "File"))); })
  .delete("/:id", can("content.delete"), async (c) => { await db(c, async (tx) => { const [u] = await tx`select 1 from posts where ${id(c)}::uuid = any(media_ids) and status in ('scheduled','publishing','awaiting_approval') limit 1`; if (u) fail(409, "A scheduled post uses this file"); await tx`delete from media where id = ${id(c)}`; }); return c.json({ ok: true }); });
export const mediaPublic = new Hono().get("/m/:file", async (c) => {
  const [m] = await owner`select * from media where public_token = ${c.req.param("file").split(".")[0]}`; if (!m) return c.text("Not found", 404);
  const p = mediaPath(m as any), size = await stat(p).then((s) => s.size, () => 0); if (!size) return c.text("Not found", 404);
  const h: any = { "content-type": m.mime, "cache-control": "public, max-age=31536000, immutable", "accept-ranges": "bytes", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" }, r = c.req.header("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (r && (r[1] || r[2])) { const s = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2])), e = r[1] && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1; if (s > e || s >= size) return c.body(null, 416, { "content-range": `bytes */${size}` }); return c.body(Readable.toWeb(createReadStream(p, { start: s, end: e })) as any, 206, { ...h, "content-range": `bytes ${s}-${e}/${size}`, "content-length": String(e - s + 1) }); }
  return c.body(Readable.toWeb(createReadStream(p)) as any, 200, { ...h, "content-length": String(size) });
});
