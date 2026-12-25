// Turns the first line of a post into a picture, so networks that only take pictures can be filled without a designer.
import sharp from "sharp";
import { esc } from "../../shared/email.ts";
import { hex, onColor } from "./page.ts";
export function headline(text: string) { const line = text.split("\n").map((s) => s.trim()).find((s) => s && !s.startsWith("#")) ?? text.trim(), one = line.match(/^.{12,150}?[.!?](?=\s|$)/u)?.[0] ?? line; const chars = [...one]; return chars.length > 150 ? `${chars.slice(0, 147).join("").replace(/\s+\S*$/, "")}...` : one; }
export function wrap(text: string, max: number) { const out: string[] = []; let row = ""; for (const w of text.split(/\s+/)) { if (row && [...row, ...w].length + 1 > max) { out.push(row); row = w; } else row = row ? `${row} ${w}` : w; } if (row) out.push(row); return out; }
export async function postCard(text: string, o: { color?: string; accent?: string; name?: string; whole?: boolean; page?: string }) {
  const tidy = text.replace(/https?:\/\/\S+/g, "").replace(/\p{Extended_Pictographic}/gu, "").trim(), h = o.whole ? tidy : headline(tidy), n = [...h].length, size = n < 50 ? 112 : n < 90 ? 90 : n < 170 ? 72 : n < 280 ? 58 : 48, bg = hex(o.color, "#0070ee"), on = onColor(bg), rows = wrap(h, Math.floor(900 / (size * 0.53))), step = size * 1.16, top = 610 - ((rows.length - 1) * step) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="${bg}"/><rect x="90" y="130" width="120" height="16" rx="8" fill="${hex(o.accent, "#ffc928")}"/><g font-family="Urbanist, 'Segoe UI', 'Noto Sans', Arial, sans-serif" font-weight="800" fill="${on}"><g font-size="${size}">${rows.map((r, i) => `<text x="90" y="${Math.round(top + i * step)}">${esc(r)}</text>`).join("")}</g>${o.name ? `<text x="90" y="1240" font-size="42" font-weight="700">${esc(o.name)}</text>` : ""}${o.page ? `<text x="990" y="1240" font-size="42" font-weight="700" text-anchor="end">${esc(o.page)}</text>` : ""}</g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
