// Puts a video together: voices, pictures or clips, words on the screen and music.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { env } from "../env.ts";
import { type Scene, speakSeconds } from "../../shared/video.ts";
import { FPS, frame, type Look, type Shot } from "./draw.ts";
import type { Engine } from "./engines.ts";
import { probe, run } from "./video.ts";
import { type Out, type Size, sizeOf } from "../../shared/sizes.ts";
import { loudness, RATE, speak } from "./voice.ts";
export const SIZE: Record<string, [number, number]> = { "9:16": [720, 1280], "1:1": [960, 960], "16:9": [1280, 720] };
export const ALL = ["9:16", "1:1", "16:9", "3:4", "4:3", "21:9"];
export type Frame = [w: number, h: number];
export const sizeFor = (ratio: string): [number, number] => SIZE[ratio] ?? (() => { const [a, b] = ratio.split(":").map(Number), k = 720 / Math.min(a, b); return [Math.round((a * k) / 2) * 2, Math.round((b * k) / 2) * 2] as [number, number]; })();
/** The size to draw in. The drawings look right from tall to cinema. A narrower shape is made from the nearest one of these. */
export const canvas = (s: Size): { size: [number, number]; exact: boolean } => { const r = s.w / s.h, ok = r >= 0.5 && r <= 2.4; if (ok) return { size: [s.w, s.h], exact: true }; const t = r < 1 ? sizeOf([9, 16], Math.min(1080, Math.max(480, s.w))) : sizeOf([21, 9], Math.min(1080, Math.max(480, s.h))); return { size: [t.w, t.h], exact: false }; };
const even = (n: number) => Math.round(n / 2) * 2;
/** Gives a finished video another size, speed or number of pictures a second. */
export async function reshape(file: string, out: string, s: Size, o: Partial<Out>, onBusy?: () => void) {
  const i = await probe(file); if (i.width === s.w && i.height === s.h && !o.fps && (o.speed ?? 1) === 1) return file; const { w, h } = s, speed = o.speed ?? 1, size = `${w}:${h}`, same = Math.abs(Math.log(i.width / i.height / (w / h))) < 0.012, cover = `scale=${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}`, small = `${even(w / 8)}:${even(h / 8)}`;
  const shape = same ? `[0:v]scale=${size}:flags=lanczos` : o.fit === "blur" ? `[0:v]split[a][b];[a]scale=${small}:force_original_aspect_ratio=increase,crop=${small},boxblur=6:2,scale=${size}[bg];[b]scale=${size}:force_original_aspect_ratio=decrease:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2` : o.fit === "bars" ? `[0:v]scale=${size}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${size}:(ow-iw)/2:(oh-ih)/2:color=0x${(o.color ?? "#000000").slice(1)}` : `[0:v]${cover}`;
  const beat = onBusy && setInterval(onBusy, 60_000); try { await run(env.FFMPEG, ["-y", "-i", file, "-filter_complex", `${shape}${speed === 1 ? "" : `,setpts=PTS/${speed}`}${o.fps ? `,fps=${o.fps}` : ""},setsar=1[v]`, "-map", "[v]", ...(i.audio ? ["-map", "0:a:0", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", ...(speed === 1 ? [] : ["-af", `atempo=${speed}`])] : []), ...X264, "-movflags", "+faststart", "-map_metadata", "-1", out], { timeoutMs: 40 * 60_000 }); } finally { clearInterval(beat); } return out;
}
const X264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"];
/** Speaks every scene and sets how long each one is on screen. */
export async function voices(scenes: Scene[], voice: string, dir: string, keys: Record<string, Engine | undefined>, least: (s: Scene) => number = () => 0): Promise<{ shots: Shot[]; track: Buffer | null }> {
  const pcm: Buffer[] = []; if (voice !== "none") for (let i = 0; i < scenes.length; i += 3) pcm.push(...(await Promise.all(scenes.slice(i, i + 3).map((s, j) => (s.say.trim() ? speak(s.who === "b" && /^system/.test(voice) ? `system:${voice.endsWith("1") ? 0 : 1}` : voice, s.say, dir, i + j, keys) : Buffer.alloc(0))))));
  let from = 0; const shots = scenes.map((s, i): Shot => { const said = pcm[i]?.length ? pcm[i].length / 2 / RATE + 0.35 : 0, len = Math.round(Math.max(said || speakSeconds(s.say), least(s)) * FPS) / FPS, r = { ...s, from, len, loud: pcm[i]?.length ? loudness(pcm[i], FPS) : Array.from({ length: Math.ceil(len * FPS) }, (_, f) => (f / FPS < len - 0.5 ? Math.abs(Math.sin(f * 0.9)) * 0.8 : 0)) }; from += len; return r; });
  if (!pcm.some((b) => b.length)) return { shots, track: null }; const track = Buffer.alloc(Math.round(from * RATE) * 2); shots.forEach((s, i) => pcm[i].copy(track, Math.round(s.from * RATE) * 2, 0, Math.min(pcm[i].length, Math.round(s.len * RATE) * 2))); return { shots, track };
}
/** Draws every frame and hands it to FFmpeg in order. Several frames are drawn at once, one for each core but one. */
export async function drawn(style: string, shots: Shot[], [W, H]: Frame, look: Look, dir: string, onProgress: (n: number) => void) {
  const k = Math.min(W, H) / (W === H ? 960 : 720), dw = Math.round(W / k), dh = Math.round(H / k), total = Math.round((shots.at(-1)!.from + shots.at(-1)!.len) * FPS / 2), out = join(dir, "pic.mp4"), p = spawn(env.FFMPEG, ["-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", String(FPS / 2), "-i", "-", "-r", String(FPS), ...X264, out], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] }); let err = "", dead: Error | null = null; p.stderr.on("data", (d) => { err = (err + d).slice(-2000); }); p.stdin.on("error", () => {}); p.on("error", (e: any) => { dead = e.code === "ENOENT" ? new Error("FFmpeg is not installed on the server") : e; }); const closed = new Promise<number>((ok) => { p.on("close", (c) => ok(c ?? 1)); p.on("error", () => ok(1)); });
  const n = Math.max(2, cpus().length - 1), draw = async (i: number) => (await sharp(Buffer.from(frame(style, shots, (i * 2) / FPS, dw, dh, look)), { density: Math.min(2400, 72 * k) }).resize(W, H, { fit: "fill" }).flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer()), wait: Promise<Buffer>[] = []; let next = 0;
  try { for (let i = 0; i < total; i++) { while (next < total && wait.length < n * 2) { const q = draw(next++); q.catch(() => {}); wait.push(q); } const b = await wait.shift()!; if (dead) throw dead; if (!p.stdin.write(b)) await Promise.race([once(p.stdin, "drain"), closed]); if (p.exitCode !== null) break; if (i % 48 === 0) onProgress(Math.round((i / total) * 90)); } } catch (e) { p.kill("SIGKILL"); throw e; }
  p.stdin.end(); if ((await closed) !== 0) throw dead ?? new Error(err.trim().split("\n").at(-1)?.slice(0, 300) || "The video could not be made"); return out;
}
/** A still picture that moves slowly, cut to the shape of the video. */
export async function still(pic: Buffer, len: number, [W, H]: Frame, n: number, dir: string) { const big = Math.min(2, 4096 / Math.max(W, H)), f = join(dir, `s${n}.png`), out = join(dir, `c${n}.mp4`), t = Math.max(1, Math.round(len * FPS)), z = n % 2 ? `1.16-0.14*on/${t}` : `1.02+0.14*on/${t}`; await sharp(pic).rotate().resize(Math.round(W * big), Math.round(H * big), { fit: "cover", position: sharp.strategy.attention }).flatten({ background: "#ffffff" }).png().toFile(f); await run(env.FFMPEG, ["-y", "-i", f, "-vf", `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${t}:s=${W}x${H}:fps=${FPS},setsar=1`, "-frames:v", String(t), ...X264, out], { timeoutMs: 180_000 }); return out; }
/** A clip from a service, made the right size and exactly as long as its line. A clip that is too short holds its last picture. */
export async function clip(buf: Buffer, len: number, [W, H]: Frame, n: number, dir: string) { const src = join(dir, `r${n}`), out = join(dir, `c${n}.mp4`); await writeFile(src, buf); await run(env.FFMPEG, ["-y", "-i", src, "-an", "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},tpad=stop_mode=clone:stop_duration=${Math.ceil(len) + 1},setsar=1`, "-t", len.toFixed(3), ...X264, out], { timeoutMs: 300_000 }); return out; }
export async function join_(files: string[], dir: string) { const list = join(dir, "list.txt"), out = join(dir, "pic.mp4"); await writeFile(list, files.map((f) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n")); await run(env.FFMPEG, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out], { timeoutMs: 180_000 }); return out; }
/** Adds the voice and the music. Music gets quiet while somebody speaks. */
export async function finish(pic: string, track: Buffer | null, music: string | null, dir: string) {
  const out = join(dir, "film.mp4"), len = (await probe(pic)).duration, a: string[] = [], fade = `afade=t=out:st=${Math.max(0, len - 1.2).toFixed(2)}:d=1.2`; let graph = "", map: string[] = [];
  if (track) { await writeFile(join(dir, "voice.pcm"), track); a.push("-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", join(dir, "voice.pcm")); } if (music) a.push("-stream_loop", "-1", "-i", music);
  if (track && music) graph = `[1:a]asplit[v][k];[2:a]aresample=${RATE},volume=0.35[m];[m][k]sidechaincompress=threshold=0.03:ratio=8:release=400[q];[v][q]amix=inputs=2:duration=longest:normalize=0,${fade}[a]`; else if (track) graph = "[1:a]anull[a]"; else if (music) graph = `[1:a]volume=0.7,${fade}[a]`; else { a.push("-f", "lavfi", "-i", `anullsrc=r=${RATE}:cl=stereo`); graph = "[1:a]anull[a]"; } map = ["-map", "0:v", "-map", "[a]"];
  await run(env.FFMPEG, ["-y", "-i", pic, ...a, "-filter_complex", graph, ...map, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-t", len.toFixed(3), "-movflags", "+faststart", "-map_metadata", "-1", out], { timeoutMs: 300_000 }); return out;
}
