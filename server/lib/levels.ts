// What people can choose when they ask for a video directly. They see our names. The names of the models behind them are for the developer only.
// Field names and limits come from the API pages of the service, read in January 2027.
import { CLIP_SECONDS, priceOf, type Template } from "../../shared/templates.ts";
import { creditsFor, type Prices } from "../../shared/video.ts";
import { falKey, premiumKey, setting } from "./platform.ts";

export type Order = { way: string; prompt: string; seconds: number; ratio: string; /** Points of the short side. */ res: number; sound: boolean; images: string[]; last?: string; video?: string; preset?: string; shots: { prompt: string; seconds: number }[] };
export type Level = { id: string; name: string; real: string; service: "premium" | "fal"; ways: Record<string, string>; seconds: [number, number]; ratios: string[]; sound: "never" | "choice" | "always"; shots?: boolean; last?: boolean; /** How sharp it can work, when that can be chosen. */ steps?: number[]; /** A careful guess of the dollars for one second, until the real cost is known. */ guess: number; /** Dollars for one second when the service prints it. */ usd?: number; body: (o: Order) => any };
const THREE = ["9:16", "1:1", "16:9"], SIX = [...THREE, "3:4", "4:3", "21:9"], K = "kling-video/v3.0", S = "bytedance/seedance-2.5";
const kling = (o: Order) => ({ prompt: o.prompt, sound: o.sound ? "on" : "off", duration: o.seconds, ...(o.way === "image" ? { image_url: o.images[0], ...(o.last ? { last_image_url: o.last } : {}) } : { aspect_ratio: o.ratio }), ...(o.shots.length ? { multi_shots: true, multi_prompt: o.shots.map((s) => ({ prompt: s.prompt, duration: s.seconds })) } : {}) });
const klings = (id: string, name: string, real: string, tier: string, guess: number): Level => ({ id, name, real, service: "premium", ways: { text: `${K}/${tier}/text-to-video`, image: `${K}/${tier}/image-to-video` }, seconds: [3, 15], ratios: THREE, sound: "choice", shots: true, last: true, guess, body: kling });
const moves = (id: string, name: string, real: string, tier: string, guess: number): Level => ({ id, name, real, service: "premium", ways: { motion: `kling-video/v3/motion-control/${tier}` }, seconds: [3, 30], ratios: [], sound: "choice", guess, body: (o) => ({ prompt: o.prompt, image_url: o.images[0], video_url: o.video, keep_original_sound: o.sound ? "yes" : "no", character_orientation: "video" }) });
const styles = (id: string, name: string, size: string, usd: number): Level => ({ id, name, real: `Genjutsu Restyle ${size}`, service: "premium", ways: { style: "higgsfield/genjutsu/restyle/v1.0" }, seconds: [4, 30], ratios: [], sound: "always", guess: usd, usd, body: (o) => ({ video_url: o.video, preset_id: o.preset, image_urls: o.images, prompt: o.prompt, resolution: size }) });
export const LEVELS: Level[] = [
  { id: "basic", name: "Basic", real: "LTX 2.5 on fal.ai", service: "fal", ways: { text: "lightricks/ltx-2.5/text-to-video/fast" }, seconds: [6, 20], ratios: ["9:16", "16:9"], sound: "never", guess: 0.09, usd: 0.09, body: () => ({}) },
  { id: "saver", name: "Saver", real: "Muse Video 2.0", service: "premium", ways: { text: "meta/muse-video-2.0/text-to-video" }, seconds: [4, 30], ratios: SIX, sound: "always", guess: 0.08, usd: 0.08, body: (o) => ({ prompt: o.prompt, duration: o.seconds, resolution: "720p", aspect_ratio: o.ratio }) },
  { id: "quick", name: "Quick", real: "Kling 3.0 Turbo", service: "premium", ways: { text: "kling-video/v3.0-turbo/text-to-video", image: "kling-video/v3.0-turbo/image-to-video" }, seconds: [3, 15], ratios: THREE, steps: [720, 1080], sound: "never", guess: 0.15, body: (o) => ({ prompt: o.prompt, duration: o.seconds, resolution: `${o.res}p`, ...(o.way === "image" ? { image_url: o.images[0] } : { aspect_ratio: o.ratio }) }) },
  klings("standard", "Standard", "Kling 3.0 Standard", "std", 0.25), klings("fine", "Fine", "Kling 3.0 Pro", "pro", 0.35), klings("sharp", "4K", "Kling 3.0 4K", "4k", 0.6),
  { id: "long", name: "Long", real: "Seedance 2.5", service: "premium", ways: { text: `${S}/text-to-video`, image: `${S}/image-to-video`, pictures: `${S}/reference-to-video`, change: `${S}/video-edit`, longer: `${S}/video-extend` }, seconds: [4, 30], ratios: SIX, steps: [480, 720, 1080], sound: "choice", last: true, guess: 0.45, body: (o) => ({ prompt: o.prompt, resolution: `${o.res}p`, generate_audio: o.sound, ...(o.way === "change" ? {} : { duration: o.seconds }), ...(o.way === "text" || o.way === "pictures" ? { aspect_ratio: o.ratio } : {}), ...(o.way === "image" ? { image_url: o.images[0], ...(o.last ? { end_image_url: o.last } : {}) } : {}), ...(o.way === "pictures" || (o.way === "change" && o.images.length) ? { image_urls: o.images } : {}), ...(o.video ? { video_url: o.video } : {}) }) },
  moves("move", "Standard", "Kling 3.0 Motion Control Standard", "std", 0.25), moves("move-fine", "Fine", "Kling 3.0 Motion Control Pro", "pro", 0.35),
  styles("style-small", "Small", "480p", 0.318), styles("style", "Standard", "720p", 0.681), styles("style-full", "Full HD", "1080p", 1.632),
];
export const levelOf = (id: string | null | undefined) => LEVELS.find((l) => l.id === id);
export const serviceOn = (l: Level) => (l.service === "fal" ? !!falKey() : !!premiumKey());
export const levelsOn = (p: Prices) => LEVELS.filter((l) => serviceOn(l) && !p.levels?.[l.id]?.off);
export const costs = (): Record<string, number> => setting("video_costs") ?? {};
/** The name a cost is kept under. The usual sharpness has no number, so older costs stay valid. */
export const costKey = (id: string, way: string, res = 720) => (res === 720 ? `${id}:${way}` : `${id}:${way}:${res}`);
/** Until the service tells us, a sharper video is expected to cost about this much more. */
const MORE: Record<number, number> = { 480: 0.6, 720: 1, 1080: 2.4 };
/** What one second really costs the developer, as far as anyone told us. One quality can cost more in one way than in another. */
export const realCost = (l: Level, way?: string, res = 720): number | null => { const c = costs(); if (way) return c[costKey(l.id, way, res)] ?? (res === 720 ? l.usd ?? null : null); const all = Object.keys(l.ways).map((w) => c[`${l.id}:${w}`]).filter((n) => n !== undefined); return all.length ? Math.max(...all) : l.usd ?? null; };
/** Credits for one second. The developer's own price wins, and grows with the sharpness like the cost does. Without one it follows the real cost and the wanted profit. */
export const rate = (l: Level, p: Prices, way = "text", res = 720) => {
  const usual = realCost(l, way) ?? Math.max(l.guess, realCost(l) ?? 0), usd = realCost(l, way, res) ?? usual * (MORE[res] ?? 1), own = p.levels?.[l.id]?.credits;
  return own === undefined ? creditsFor(usd, p) : Math.ceil(own * (usual > 0 ? usd / usual : 1) - 1e-6);
};
/** A film made from a template is paid by its scenes. */
export const filmCost = (l: Level, p: Prices, scenes: number, res = 720) => rate(l, p, "text", res) * Math.max(l.seconds[0], CLIP_SECONDS) * scenes;
/** Drawn templates cost only computer time. An AI film without a price of its own follows the real cost. */
export const templatePrice = (t: Template, p: Prices) => { const x = priceOf(t, p.templates); return t.ai && p.templates[t.id]?.make === undefined ? { ...x, make: filmCost(levelOf("basic")!, p, t.beats.length) } : x; };
