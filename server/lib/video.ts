// Cutting video with FFmpeg. The filters and settings come from Clipy.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../env.ts";
export const run = (bin: string, args: string[], o: { timeoutMs: number; cwd?: string; onOut?: (s: string) => void }) => new Promise<string>((ok, no) => { const p = spawn(bin, args, { windowsHide: true, cwd: o.cwd }); let out = "", err = ""; const t = setTimeout(() => { p.kill("SIGKILL"); no(new Error("The video took too long")); }, o.timeoutMs); p.stdout.on("data", (d) => { o.onOut ? o.onOut(String(d)) : (out += d); }); p.stderr.on("data", (d) => { err = (err + d).slice(-4000); }); p.on("error", (e: any) => { clearTimeout(t); no(e.code === "ENOENT" ? new Error("FFmpeg is not installed on the server") : e); }); p.on("close", (c) => { clearTimeout(t); c === 0 ? ok(out) : no(new Error(err.trim().split("\n").slice(-2).join(" ").slice(0, 300) || "The video could not be read")); }); });
export async function probe(file: string) {
  const d = JSON.parse(await run(env.FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { timeoutMs: 30_000 })), v = d.streams?.find((s: any) => s.codec_type === "video"); if (!v) throw new Error("This file has no video in it");
  return { duration: Number(d.format?.duration ?? v.duration) || 0, width: Number(v.width), height: Number(v.height), audio: d.streams.some((s: any) => s.codec_type === "audio") };
}
const SIZE: Record<string, [number, number]> = { "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "16:9": [1920, 1080] };
export type Cut = { start: number; end: number; ratio: string; fit?: "crop" | "blur"; speed?: number; mute?: boolean; fade?: boolean };
export function cutArgs(input: string, output: string, c: Cut, audio: boolean) {
  const len = c.end - c.start, speed = Math.min(2, Math.max(0.5, c.speed ?? 1)), final = len / speed, s = SIZE[c.ratio], fade = c.fade ? Math.min(0.4, final / 4) : 0, tail = [...(speed !== 1 ? [`setpts=${(1 / speed).toFixed(4)}*PTS`] : []), ...(fade ? [`fade=t=in:st=0:d=${fade}`, `fade=t=out:st=${(final - fade).toFixed(2)}:d=${fade}`] : []), "setsar=1", "format=yuv420p"].join(",");
  const graph = !s ? `[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,${tail}[v]` : c.fit === "blur" ? `[0:v]split[a][b];[a]scale=${s[0]}:${s[1]}:force_original_aspect_ratio=increase,crop=${s[0]}:${s[1]},boxblur=24:2[bg];[b]scale=${s[0]}:${s[1]}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,${tail}[v]` : `[0:v]scale=${s[0]}:${s[1]}:force_original_aspect_ratio=increase,crop=${s[0]}:${s[1]},${tail}[v]`;
  const af = [...(speed !== 1 ? [`atempo=${speed}`] : []), ...(fade ? [`afade=t=in:st=0:d=${fade}`, `afade=t=out:st=${(final - fade).toFixed(2)}:d=${fade}`] : [])];
  // Phones save the place where a video was made inside the file. A clip must not carry that.
  return ["-y", "-ss", c.start.toFixed(3), "-t", len.toFixed(3), "-i", input, "-filter_complex", graph, "-map", "[v]", ...(audio && !c.mute ? ["-map", "0:a:0", ...(af.length ? ["-af", af.join(",")] : []), "-c:a", "aac", "-b:a", "128k", "-ar", "48000"] : ["-an"]), "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-maxrate", "8M", "-bufsize", "16M", "-movflags", "+faststart", "-map_metadata", "-1", "-map_chapters", "-1", "-progress", "pipe:1", "-nostats", output];
}
export const cut = async (input: string, output: string, c: Cut, audio: boolean, onProgress: (n: number) => void) => { const total = (c.end - c.start) / (c.speed ?? 1); let last = 0; await run(env.FFMPEG, cutArgs(input, output, c, audio), { timeoutMs: 15 * 60_000, onOut: (s) => { const m = [...s.matchAll(/out_time_us=(\d+)/g)].at(-1); if (!m) return; const n = Math.min(99, Math.round((Number(m[1]) / 1e6 / total) * 100)); if (n >= last + 5) { last = n; onProgress(n); } } }); };
/** Splits a video at its own cuts and silences, so nobody has to look for good places by hand. */
export async function moments(file: string, duration: number, audio: boolean, want: number) {
  const marks: number[] = []; const grab = (re: RegExp) => (s: string) => { for (const m of s.matchAll(re)) marks.push(Number(m[1])); };
  const see = (args: string[], re: RegExp) => new Promise<void>((ok) => { const p = spawn(env.FFMPEG, args, { windowsHide: true }), g = grab(re), t = setTimeout(() => p.kill("SIGKILL"), 120_000); p.stderr.on("data", (d) => g(String(d))); p.on("error", () => { clearTimeout(t); ok(); }); p.on("close", () => { clearTimeout(t); ok(); }); });
  await Promise.all([see(["-hide_banner", "-i", file, "-an", "-vf", "fps=4,scale=160:-2,select='gt(scene,0.3)',showinfo", "-f", "null", "-"], /pts_time:([\d.]+)/g), ...(audio ? [see(["-hide_banner", "-i", file, "-vn", "-af", "silencedetect=noise=-32dB:d=0.45", "-f", "null", "-"], /silence_end: ([\d.]+)/g)] : [])]);
  const edges = [0, ...[...new Set(marks.map((n) => Math.round(n * 10) / 10))].sort((a, b) => a - b).filter((n) => n > 0.5 && n < duration - 0.5), duration], out: { start: number; end: number }[] = []; let at = 0;
  while (at < duration - 3 && out.length < 20) { const goal = at + want, near = edges.filter((e) => e > at + want * 0.6 && e <= at + want * 1.35).sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal))[0], end = Math.min(duration, near ?? goal); out.push({ start: at, end }); at = end; }
  return out;
}
const inFilter = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\\\:").replace(/'/g, "");
/** The sound of a video as a small file, or as timed text when a Whisper model is on this server. */
export async function hear(file: string, dir: string, soundOnly = false) {
  if (!(await probe(file)).audio) throw new Error("This video has no sound");
  if (soundOnly) { await run(env.FFMPEG, ["-y", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "sound.mp3"], { timeoutMs: 300_000, cwd: dir }); return join(dir, "sound.mp3"); }
  await run(env.FFMPEG, ["-y", "-i", file, "-vn", "-af", `aresample=16000,whisper=model=${inFilter(env.WHISPER_MODEL!)}:language=auto:queue=10:destination=out.srt:format=srt`, "-f", "null", "-"], { timeoutMs: 15 * 60_000, cwd: dir }); return readFile(join(dir, "out.srt"), "utf8");
}
/** Draws the lines in s.srt onto the picture. */
export async function burn(file: string, dir: string, s: { look?: string; place?: string; size?: string }) {
  const size = { s: 13, m: 17, l: 22 }[s.size ?? "m"], v = await probe(file), tall = v.height > v.width, style = ["FontName=Arial", "Bold=1", `FontSize=${tall ? Math.round(size! * 0.62) : size}`, `PrimaryColour=${s.look === "yellow" ? "&H0028C9FF" : "&H00FFFFFF"}`, ...(s.look === "box" ? ["BorderStyle=3", "OutlineColour=&H40000000", "Outline=3", "Shadow=0"] : ["BorderStyle=1", "OutlineColour=&H00101010", "Outline=2", "Shadow=0"]), `Alignment=${s.place === "top" ? 8 : s.place === "middle" ? 5 : 2}`, `MarginV=${tall ? 60 : 24}`].join(",");
  await run(env.FFMPEG, ["-y", "-i", file, "-vf", `subtitles=s.srt:force_style='${style}',format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-map_metadata", "-1", "out.mp4"], { timeoutMs: 15 * 60_000, cwd: dir }); return join(dir, "out.mp4");
}
