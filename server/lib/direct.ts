// Videos made straight from what a person asks for: words, pictures, or another video. No template and no scenes.
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { inWorkspace } from "../db/client.ts";
import { env } from "../env.ts";
import type { Prices } from "../../shared/video.ts";
import { creditsFor, MODELS, modelsOf, pickSeconds } from "../../shared/video.ts";
import { FROM_VIDEO, WAYS } from "../../shared/ideas.ts";
import { FRAMES, LEAST, MOST, nearest, sizeBad, workSize } from "../../shared/sizes.ts";
import { type Engine, collect, estimate, putFile, start, startPremium } from "./engines.ts";
import { ALL, sizeFor } from "./film.ts";
import { fail, found } from "./http.ts";
import { costKey, costs, type Level, levelOf, LEVELS, type Order, rate, realCost, serviceOn } from "./levels.ts";
import { again } from "./log.ts";
import { fitImage, mediaBytes, mediaPath } from "./media.ts";
import { ApiError } from "./net.ts";
import { falKey, premiumKey, saveSetting } from "./platform.ts";
import { probe, run } from "./video.ts";

const uuid = z.string().uuid();
const side = z.number().int().min(LEAST).max(MOST), size = z.object({ w: side, h: side }).superRefine((s, c) => { const bad = sizeBad(s); if (bad) c.addIssue({ code: "custom", message: bad }); });
/** What the finished file should be. Everything has a sensible default, so a size alone is enough. */
export const outBody = z.object({ w: side, h: side, fit: z.enum(["crop", "blur", "bars"]).default("crop"), color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#000000"), fps: z.number().int().refine((n) => FRAMES.includes(n), "Choose another number of pictures a second").nullish().transform((n) => n ?? null), speed: z.number().min(0.5).max(2).default(1), also: z.array(size).max(5).default([]) }).superRefine((s, c) => { const bad = sizeBad(s); if (bad) c.addIssue({ code: "custom", message: bad }); });
export const askBody = z.object({
  way: z.enum(["resize", ...WAYS.map((w) => w.id as string)] as [string, ...string[]]), level: z.string().max(120), prompt: z.string().trim().max(2500).default(""), seconds: z.number().int().min(3).max(30).default(6), ratio: z.enum(["9:16", "1:1", "16:9", "3:4", "4:3", "21:9"]).default("9:16"), out: outBody.nullish(), sound: z.boolean().default(true),
  images: z.array(uuid).max(8).default([]), last: uuid.nullish(), video: uuid.nullish(), preset: uuid.nullish(), shots: z.array(z.object({ prompt: z.string().trim().min(1).max(512), seconds: z.number().int().min(1).max(15) })).max(6).default([]),
});
export type AskOf = z.infer<typeof askBody>;
const NEEDS: Record<string, [number, number]> = { text: [0, 0], image: [1, 1], pictures: [1, 8], motion: [1, 1], style: [0, 5], change: [0, 8], longer: [0, 0], resize: [0, 0] };
/** Checks a request and says which engine makes it, what it costs and how many seconds are charged. */
export async function readAsk(tx: any, a: AskOf, p: Prices) {
  if (a.way === "resize") { const [v] = a.video ? await tx`select id from media where id = ${a.video} and mime like 'video/%'` : []; if (!v) return fail(422, "Choose a video"); if (!a.out) return fail(422, "Choose a size"); return { engine: "studio", model: null, cost: 0, billed: a.seconds, ratio: nearest(a.out, ALL), res: 720 }; }
  const [n, m] = NEEDS[a.way]; if (a.images.length < n) fail(422, "Add a picture"); if (a.images.length > m) fail(422, m ? `Use at most ${m} picture${m > 1 ? "s" : ""}` : "This way takes no pictures");
  if (!["motion", "style"].includes(a.way) && !a.prompt && !a.shots.length) fail(422, "Say what the video should show");
  const shape = (l: string[]) => (a.out && l.length ? nearest(a.out, l) : a.ratio), [kind, ...rest] = a.level.split(":"), own = ["fal", "gemini", "comfy"].includes(kind) ? kind : null;
  if (own) {
    if (a.way !== "text" || a.shots.length) fail(422, "Your own video AI makes videos from words here"); found((await tx`select 1 from video_engines where kind = ${own}`)[0], "Video AI"); const model = own === "comfy" ? null : rest.join(":"), ratio = shape(model ? MODELS[model]?.ratios ?? [] : ["9:16", "1:1", "16:9"]); if (model && (!modelsOf(own).includes(model) || !MODELS[model].ratios.includes(ratio))) fail(422, "This model cannot make that");
    return { engine: own, model, cost: 0, billed: a.seconds, ratio, res: 720 };
  }
  const l = levelOf(a.level); if (!l || !serviceOn(l) || p.levels?.[l.id]?.off || !l.ways[a.way]) return fail(422, "Choose another quality"); const ratio = shape(l.ratios), res = workSize(a.out, l.steps ?? []); if (l.ratios.length && !FROM_VIDEO.includes(a.way) && a.way !== "image" && !l.ratios.includes(ratio)) fail(422, "This quality cannot make that shape");
  const [least, most] = l.seconds; let seconds = a.seconds;
  if (a.shots.length) { if (!l.shots || !["text", "image"].includes(a.way)) fail(422, "This quality makes one shot only"); seconds = a.shots.reduce((s, x) => s + x.seconds, 0); }
  if (!["motion", "style", "change"].includes(a.way) && (seconds < least || seconds > most)) fail(422, `This quality makes ${least} to ${most} seconds`);
  if (a.last && (a.way !== "image" || !l.last)) fail(422, "This quality takes no last picture"); if (a.way === "style" && !a.preset) fail(422, "Choose a style");
  const ids = [...a.images, ...(a.last ? [a.last] : [])]; if (ids.length) { const r = await tx`select id, width, height from media where mime like 'image/%' and id = any(${ids}::uuid[])`; if (r.length !== new Set(ids).size) fail(422, "One of the pictures was not found"); if (r.some((x: any) => Math.min(x.width ?? 999, x.height ?? 999) < 300)) fail(422, "Use pictures of at least 300 by 300 points"); }
  let billed = seconds;
  if (FROM_VIDEO.includes(a.way)) {
    const [v] = a.video ? await tx`select * from media where id = ${a.video} and mime like 'video/%'` : []; if (!v) return fail(422, "Choose a video"); const { duration } = await probe(mediaPath(v as any)).catch(() => ({ duration: 0 })); if (a.way === "motion" && duration < 3) fail(422, "The video must be at least 3 seconds long"); if (a.way === "style" && duration < 4) fail(422, "The video must be at least 4 seconds long");
    const from = Math.max(a.way === "motion" ? 3 : 4, Math.ceil(Math.min(30, duration) - 0.01)); billed = a.way === "longer" ? from + seconds : from;
  }
  return { engine: l.service === "fal" ? "platform" : "premium", model: l.id, cost: rate(l, p, a.way, res) * billed, billed, ratio, res };
}

const jpeg = async (ws: string, id: string) => { const [m] = await inWorkspace(ws, (tx) => tx`select * from media where id = ${id}`); if (!m) throw new ApiError("One of the pictures was deleted", 422, false); return (await fitImage(await mediaBytes(m as any), { maxBytes: 9_000_000, maxWidth: 2048, jpeg: true })).data; };
/** A tidy copy to send away: at most 30 seconds, a size every model takes, and without the place where it was filmed. */
async function tidy(ws: string, id: string, dir: string) { const [m] = await inWorkspace(ws, (tx) => tx`select * from media where id = ${id}`); if (!m) throw new ApiError("The video was deleted", 422, false); const out = join(dir, "from.mp4"); await run(env.FFMPEG, ["-y", "-i", mediaPath(m as any), "-t", "30", "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-map_metadata", "-1", out], { timeoutMs: 10 * 60_000 }); return out; }
/** Some services send only the new part back. Then it is put behind the old one. */
async function behind(from: string, buf: Buffer, dir: string, want: number) {
  const b = join(dir, "more.mp4"), out = join(dir, "both.mp4"); await writeFile(b, buf); const [x, y] = [await probe(from), await probe(b)]; if (y.duration > want + 1.5) return buf; const size = `scale=${x.width}:${x.height}:force_original_aspect_ratio=increase,crop=${x.width}:${x.height},setsar=1,fps=30,format=yuv420p`, sound = x.audio && y.audio;
  await run(env.FFMPEG, ["-y", "-i", from, "-i", b, "-filter_complex", `[0:v]${size}[a];[1:v]${size}[b];${sound ? "[0:a]aresample=48000[c];[1:a]aresample=48000[d];[a][c][b][d]concat=n=2:v=1:a=1[v][s]" : "[a][b]concat=n=2:v=1:a=0[v]"}`, "-map", "[v]", ...(sound ? ["-map", "[s]", "-c:a", "aac", "-b:a", "160k"] : []), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", out], { timeoutMs: 10 * 60_000 }); return readFile(out);
}
const nap = (ms: number) => new Promise((ok) => setTimeout(ok, env.NODE_ENV === "test" ? 20 : ms));
/** Makes the video and gives back the file. The request number is saved first, so a restart never pays twice. */
export async function makeAsk(v: any, own: Record<string, Engine>, dir: string, step: (n: number) => void, p: Prices): Promise<Buffer> {
  const ws = v.workspace_id, a = v.ask as AskOf & { billed: number; res?: number; job?: any }, res = a.res ?? 720, keep = (job: any) => inWorkspace(ws, (tx) => tx`update videos set ask = jsonb_set(ask, '{job}', coalesce(${tx.json(job)}::jsonb, 'null'::jsonb)), claimed_at = now() where id = ${v.id}`), end = Date.now() + 90 * 60_000; let job = a.job, from = "", e: Engine;
  if (a.way === "resize") { const [m] = await inWorkspace(ws, (tx) => tx`select * from media where id = ${a.video!}`); if (!m) throw new ApiError("The video was deleted", 422, false); return mediaBytes(m as any); }
  const l = ["premium", "platform"].includes(v.engine) ? levelOf(v.model) : undefined; if (v.engine === "premium") e = { kind: "premium", key: premiumKey() }; else if (v.engine === "platform") e = { kind: "fal", key: falKey() }; else e = own[v.engine]; if (!e || (!e.key && e.kind !== "comfy")) throw new Error(l ? "This is switched off right now" : "Connect the video AI again");
  if (a.way === "longer") from = await tidy(ws, a.video!, dir); step(5);
  if (e.kind === "premium") {
    if (!job || job.kind === "sent") {
      const key = e.key!, l2 = l!, path = l2.ways[a.way]; let input = job?.input; if (!input) {
      const up = async (id: string) => putFile(key, await jpeg(ws, id), "image/jpeg"), images: string[] = []; for (const i of a.images) images.push(await up(i));
      const video = a.video ? await putFile(key, await readFile(from || (await tidy(ws, a.video, dir))), "video/mp4") : undefined, order: Order = { ...a, res, prompt: a.prompt || a.shots.map((s) => s.prompt).join(" "), images, last: a.last ? await up(a.last) : undefined, video, preset: a.preset ?? undefined }, made = l2.body(order); input = made; step(8);
      // Without a price of their own, the developer keeps the wanted profit: a higher cost changes the price before anything is bought.
      if (p.levels?.[l2.id]?.credits === undefined) { const usd = await estimate(key, path, input).catch(() => null); if (usd !== null && creditsFor(usd / a.billed, p) * a.billed > v.credits * 1.02) { await learn({ [costKey(l2.id, a.way, res)]: usd / a.billed }); throw new ApiError("The price of this kind of video has just changed. Look at the new price and try again.", 409, false); } } }
      const idem = job?.idem ?? randomUUID(); await keep({ kind: "sent", idem, input });
      for (;;) try { job = await startPremium(key, path, input, idem); break; } catch (x: any) { if (!x.retryable || Date.now() > end) { await keep(null); throw x; } step(8); await nap(Math.min(60_000, x.retryAfterMs ?? 10_000)); }
      await keep(job);
    }
  } else if (!job || job.kind === "sent") {
    if (job) throw new ApiError("The server stopped while this was being sent. Look at your account there before you try again.", 409, false);
    const model = l ? l.ways.text : v.model, [W, H] = sizeFor(v.ratio); await keep({ kind: "sent" }); try { const r = await start(e, { model, prompt: a.prompt, seconds: model ? pickSeconds(model, a.seconds) : a.seconds, ratio: v.ratio, width: Math.round(W / 1.5 / 16) * 16, height: Math.round(H / 1.5 / 16) * 16 }); if (r.data) { await keep(null); return r.data; } job = r; await keep(job); } catch (x) { await keep(null); throw x; }
  }
  for (let i = 0; ; i++) {
    if (Date.now() > end) throw new Error("The video took too long. Press Make it again to keep waiting for it."); let buf: Buffer | null = null; try { buf = await collect(e, job); } catch (x: any) { if (!x.retryable) { await keep(null); throw x; } }
    if (buf) { const out = a.way === "longer" ? await behind(from, buf, dir, a.seconds) : buf; await keep(null); return out; } step(Math.min(88, 10 + Math.round(78 * (1 - Math.exp(-i / 40))))); await nap(Math.min(10_000, 2000 + i * 500));
  }
}

/** Remembers what a second really costs. */
export const learn = (found: Record<string, number>) => saveSetting("video_costs", { ...costs(), ...found });
/** Asks the service for the price of every quality. This is free and makes no video. */
export async function readCosts() {
  const key = premiumKey(); if (!key) return; const out: Record<string, number> = {}, pic = "https://example.com/picture.jpg", vid = "https://example.com/video.mp4";
  for (const l of LEVELS.filter((x) => x.service === "premium")) for (const [way, path] of Object.entries(l.ways)) {
    if (["motion", "style", "change", "longer"].includes(way)) continue; const seconds = Math.max(5, l.seconds[0]); for (const res of l.steps ?? [720]) {
    const usd = await estimate(key, path, l.body({ way, prompt: "A cup of coffee on a table", seconds, ratio: "9:16", res, sound: l.sound !== "never", images: [pic], video: way === "text" || way === "image" || way === "pictures" ? undefined : vid, shots: [] })).catch((e: any) => { if ([401, 403].includes(e.status)) throw e; return null; }); if (usd !== null) out[costKey(l.id, way, res)] = usd / seconds; }
  }
  if (Object.keys(out).length) await learn(out);
}
export const levelView = (l: Level, p: Prices) => ({ id: l.id, name: l.name, ways: Object.keys(l.ways), seconds: l.seconds, ratios: l.ratios, sound: l.sound, shots: !!l.shots, last: !!l.last, steps: l.steps ?? [], prices: Object.fromEntries((l.steps ?? [720]).map((r) => [r, Object.fromEntries(Object.keys(l.ways).map((w) => [w, rate(l, p, w, r)]))])), rates: Object.fromEntries(Object.keys(l.ways).map((w) => [w, rate(l, p, w)])), own: false });
export const levelAdmin = (p: Prices) => LEVELS.map((l) => ({ id: l.id, name: l.name, real: l.real, service: l.service, on: serviceOn(l), ways: Object.keys(l.ways), cost: realCost(l), guess: l.guess, credits: p.levels?.[l.id]?.credits ?? null, off: !!p.levels?.[l.id]?.off }));
export const warnDeveloper = (e: any) => { if (e?.secret) void again("error", "video.service", { detail: { text: String(e.secret).slice(0, 400) } }); };
