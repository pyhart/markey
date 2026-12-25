// Makes the short silent film each drawn template shows in the gallery. Run it again after changing a drawing: node scripts/template-films.ts [id ...]
import { mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import sharp from "sharp";
import { frame } from "../server/lib/draw.ts";
import { SIZE } from "../server/lib/film.ts";
import { TEMPLATES } from "../shared/templates.ts";
const only = process.argv.slice(2), out = new URL("../web/public/tpl/", import.meta.url), RATE = 10, LEN = 2.6; mkdirSync(out, { recursive: true });
for (const t of TEMPLATES.filter((x) => !x.ai && x.sample.length && (!only.length || only.includes(x.id)))) {
  const [W, H] = SIZE[t.ratio], w = 360, h = Math.round((w * H) / W / 2) * 2, loud = Array.from({ length: Math.round(LEN * 24) }, (_, i) => 0.35 + 0.5 * Math.abs(Math.sin(i * 1.1))), shots: any = t.sample.map((s, i) => ({ show: "", ...s, from: i * LEN, len: LEN, loud }));
  const f = spawn(process.env.FFMPEG ?? "ffmpeg", ["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w}x${h}`, "-r", String(RATE), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `web/public/tpl/${t.id}.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < shots.length * LEN * RATE; i++) { const b = await sharp(Buffer.from(frame(t.style, shots, i / RATE, W, H, { color: "#0070ee", accent: "#ffc928", name: "" }))).resize(w, h).flatten({ background: "#fff" }).removeAlpha().raw().toBuffer(); if (!f.stdin.write(b)) await new Promise((r) => f.stdin.once("drain", r)); }
  f.stdin.end(); await new Promise<void>((ok, no) => f.on("close", (c) => (c ? no(new Error(`${t.id} failed`)) : ok()))); console.log(t.id);
}
