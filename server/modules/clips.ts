// Clips: one long video becomes many short ones, ready to post.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { inWorkspace, owner } from "../db/client.ts";
import { audit, body, can, db, type Env, emit, fail, found, id, requireWorkspace, uuid } from "../lib/http.ts";
import { loop } from "../lib/jobs.ts";
import { allow } from "../lib/limit.ts";
import { mediaPath, mediaUrl, saveMedia } from "../lib/media.ts";
import { cut, moments, probe } from "../lib/video.ts";

export async function clipTick() {
  await owner`update clips set status = 'queued' where status = 'running' and claimed_at < now() - interval '20 minutes'`;
  const [k] = await owner`update clips set status = 'running', claimed_at = now(), progress = 0 where id = (select id from clips where status = 'queued' order by created_at limit 1 for update skip locked) returning *`; if (!k) return;
  const ws = k.workspace_id, dir = await mkdtemp(join(tmpdir(), "clip-"));
  try {
    const [m] = await inWorkspace(ws, (tx) => tx`select storage_key from media where id = ${k.source_id}`), src = mediaPath(m as any), info = await probe(src), out = join(dir, "clip.mp4");
    await cut(src, out, { start: k.start_s, end: Math.min(k.end_s, info.duration), ratio: k.ratio, ...k.options }, info.audio, (n) => void inWorkspace(ws, (tx) => tx`update clips set progress = ${n} where id = ${k.id} and status = 'running'`).catch(() => {}));
    const buf = await readFile(out), size = await probe(out); await inWorkspace(ws, async (tx) => { const s = await saveMedia(tx, buf, { name: `${k.name}.mp4`, by: k.created_by, tags: ["clip"] }); await tx`update media set width = ${size.width}, height = ${size.height} where id = ${s.id}`; await tx`update clips set status = 'done', progress = 100, media_id = ${s.id}, error = null where id = ${k.id}`; await emit(tx, { type: "clip.ready", subject: { type: "clip", id: k.id }, actor: k.created_by, data: { name: k.name } }); });
  } catch (e: any) { await inWorkspace(ws, (tx) => tx`update clips set status = 'failed', error = ${String(e.message).slice(0, 300)} where id = ${k.id}`); }
  finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}
loop(3000, clipTick);
const part = z.object({ name: z.string().trim().max(120).optional(), start: z.number().min(0), end: z.number() }).refine((p) => p.end - p.start >= 1 && p.end - p.start <= 600, "must be between 1 second and 10 minutes");
export const clips = new Hono<Env>().use(requireWorkspace)
  .get("/", can("content.view"), async (c) => c.json((await db(c, (tx) => tx`select k.*, m.public_token, m.mime, s.name as source from clips k left join media m on m.id = k.media_id join media s on s.id = k.source_id order by k.created_at desc, k.start_s limit 300`)).map(({ public_token, mime, ...k }) => ({ ...k, url: public_token ? mediaUrl({ public_token, mime }) : null }))))
  .post("/look", can("content.create"), async (c) => { if (!allow(`look:${c.get("ws")}`, 6, 60_000)) fail(429, "Wait a minute before the next video"); const b = await body(c, z.object({ media_id: uuid, length: z.number().min(5).max(180).default(30) })), m = found((await db(c, (tx) => tx`select * from media where id = ${b.media_id} and mime like 'video/%'`))[0], "Video"); try { const i = await probe(mediaPath(m as any)); return c.json({ ...i, url: mediaUrl(m as any), parts: await moments(mediaPath(m as any), i.duration, i.audio, b.length) }); } catch (e: any) { return fail(422, e.message); } })
  .post("/", can("content.create"), async (c) => { const b = await body(c, z.object({ media_id: uuid, parts: z.array(part).min(1).max(20), ratio: z.enum(["9:16", "1:1", "4:5", "16:9", "original"]), fit: z.enum(["crop", "blur"]).default("crop"), speed: z.number().min(0.5).max(2).default(1), mute: z.boolean().default(false), fade: z.boolean().default(false) })); return c.json(await db(c, async (tx) => { const m = found((await tx`select name from media where id = ${b.media_id} and mime like 'video/%'`)[0], "Video"), base = m.name.replace(/\.\w+$/, ""), ids: string[] = []; for (const [i, p] of b.parts.entries()) ids.push((await tx`insert into clips (source_id, name, start_s, end_s, ratio, options, created_by) values (${b.media_id}, ${p.name || `${base}, part ${i + 1}`}, ${p.start}, ${p.end}, ${b.ratio}, ${tx.json({ fit: b.fit, speed: b.speed, mute: b.mute, fade: b.fade })}, ${c.get("user").id}) returning id`)[0].id); await audit(tx, c.get("actor"), "clips.created", { type: "media", id: b.media_id }, { count: ids.length }); return { ids }; })); })
  .post("/:id/retry", can("content.create"), async (c) => { await db(c, (tx) => tx`update clips set status = 'queued', error = null where id = ${id(c)} and status = 'failed'`); return c.json({ ok: true }); })
  .delete("/:id", can("content.delete"), async (c) => { await db(c, (tx) => tx`delete from clips where id = ${id(c)}`); return c.json({ ok: true }); });
