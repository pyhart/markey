// Turns a line of text into sound. Free: the voices of the computer the server runs on, or Piper. Paid by the second: Kokoro through fal.ai and Google's voices.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../env.ts";
import { download, type Engine, falWait } from "./engines.ts";
import { api } from "./net.ts";
import { run } from "./video.ts";
export const RATE = 44_100;
export const VOICES = [...(process.platform === "win32" ? [{ id: "system:1", name: "Woman, on this computer", needs: null }, { id: "system:0", name: "Man, on this computer", needs: null }] : []), ...(env.PIPER && env.PIPER_VOICE && existsSync(env.PIPER_VOICE) ? [{ id: "piper", name: "Piper", needs: null }] : []), ...[["af_heart", "Heart"], ["af_bella", "Bella"], ["am_michael", "Michael"], ["am_puck", "Puck"]].map(([k, n]) => ({ id: `kokoro:${k}`, name: `${n}, English`, needs: "fal" })), ...["Kore", "Puck", "Charon", "Aoede"].map((k) => ({ id: `gemini:${k}`, name: `${k}, every language`, needs: "gemini" }))] as { id: string; name: string; needs: string | null }[];
const feed = (bin: string, args: string[], text: string) => new Promise<void>((ok, no) => { const p = spawn(bin, args, { windowsHide: true }), t = setTimeout(() => { p.kill("SIGKILL"); no(new Error("The voice took too long")); }, 60_000); p.on("error", no); p.on("close", (c) => { clearTimeout(t); c === 0 ? ok() : no(new Error("The voice could not be made")); }); p.stdin.end(text); });
const SAPI = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $v = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Gender -eq $args[2] } | Select-Object -First 1; if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }; $s.SetOutputToWaveFile($args[1]); $s.Speak([IO.File]::ReadAllText($args[0], [Text.Encoding]::UTF8)); $s.Dispose()`;
/** One line as plain samples: one channel, 16 bits. */
export async function speak(voice: string, text: string, dir: string, n: number, keys: Record<string, Engine | undefined>): Promise<Buffer> {
  const [kind, who] = voice.split(":"), src = join(dir, `v${n}.src`), out = join(dir, `v${n}.pcm`);
  if (kind === "system") { const t = join(dir, `v${n}.txt`), ps = join(dir, "say.ps1"); await writeFile(t, text, "utf8"); if (!existsSync(ps)) await writeFile(ps, SAPI); await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps, t, src, who === "0" ? "Male" : "Female"], { timeoutMs: 60_000 }); }
  else if (kind === "piper") await feed(env.PIPER!, ["--model", env.PIPER_VOICE!, "--output_file", src], text.replace(/\s+/g, " "));
  else if (kind === "kokoro") { if (!keys.fal) throw new Error("This voice needs fal.ai"); const r = await falWait(keys.fal, "fal-ai/kokoro/american-english", { prompt: text, voice: who }); await writeFile(src, await download(r.audio.url)); }
  else if (kind === "gemini") { if (!keys.gemini) throw new Error("This voice needs Google Gemini"); const r = await api("https://generativelanguage.googleapis.com/v1beta/interactions", { headers: { "x-goog-api-key": keys.gemini.key! }, json: { model: "gemini-3.8-flash-tts", input: text, response_format: { type: "audio" }, generation_config: { speech_config: [{ voice: who }] } }, timeoutMs: 90_000 }), a = r.steps?.filter((s: any) => s.type === "model_output").flatMap((s: any) => s.content ?? []).filter((c: any) => c.type === "audio").at(-1); if (!a?.data) throw new Error("Google returned no sound"); await writeFile(src, Buffer.from(a.data, "base64")); }
  else throw new Error("Choose a voice");
  await run(env.FFMPEG, ["-y", "-i", src, "-af", "silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-16:TP=-1.5", "-ac", "1", "-ar", String(RATE), "-f", "s16le", out], { timeoutMs: 60_000 }); return readFile(out);
}
/** How loud every frame is, from 0 to 1. The mouths follow this. */
export function loudness(pcm: Buffer, fps: number) { const step = Math.floor(RATE / fps), n = Math.floor(pcm.length / 2 / step), l: number[] = []; let top = 1; for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < step; j += 4) { const v = pcm.readInt16LE((i * step + j) * 2); s += v * v; } l.push(Math.sqrt(s / (step / 4))); top = Math.max(top, l[i]); } return l.map((v) => Math.min(1, (v / top) * 1.25)); }
