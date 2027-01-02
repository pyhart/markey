// The screens a video can be made for, and how a size in points follows from them. The page and the server both read this file.
export type Size = { w: number; h: number };
export type Out = Size & { /** What happens when the picture has another shape. */ fit: "crop" | "blur" | "bars"; color: string; /** Nothing keeps what the video has. */ fps: number | null; speed: number; also: Size[] };
export const SCREENS: { id: string; name: string; r: [number, number] }[] = [
  { id: "phone", name: "Phone, Reels, TikTok", r: [9, 16] }, { id: "tv", name: "TV, YouTube", r: [16, 9] }, { id: "square", name: "Square post", r: [1, 1] }, { id: "feed", name: "Tall post", r: [4, 5] },
  { id: "pin", name: "Pinterest", r: [2, 3] }, { id: "tablet", name: "Tablet", r: [3, 4] }, { id: "old", name: "Old TV, projector", r: [4, 3] }, { id: "cinema", name: "Cinema", r: [21, 9] },
];
export const SHARP: { short: number; name: string }[] = [{ short: 480, name: "Small, 480p" }, { short: 720, name: "HD, 720p" }, { short: 1080, name: "Full HD, 1080p" }, { short: 1440, name: "2K, 1440p" }, { short: 2160, name: "4K, 2160p" }];
export const FRAMES = [24, 25, 30, 50, 60], LEAST = 128, MOST = 4096, POINTS = 4096 * 2304, MANY = 4;
const even = (n: number) => Math.round(n / 2) * 2;
/** The size of a screen when its short side has this many points. Very wide ones are kept below the largest size. */
export const sizeOf = ([a, b]: [number, number], short: number): Size => { const k = Math.min(short / Math.min(a, b), MOST / Math.max(a, b), Math.sqrt(POINTS / (a * b))); return { w: Math.floor((a * k) / 2 + 1e-6) * 2, h: Math.floor((b * k) / 2 + 1e-6) * 2 }; };
export const sizeBad = ({ w, h }: Size) => (![w, h].every((n) => Number.isInteger(n) && n >= LEAST && n <= MOST) ? `Each side must be ${LEAST} to ${MOST} points` : w % 2 || h % 2 ? "Use even numbers" : w * h > POINTS ? "This size is too large" : Math.max(w / h, h / w) > 8 ? "This size is too narrow" : null);
export const screenOf = (s: Size) => SCREENS.find(({ r }) => Math.abs(Math.log(s.w / s.h / (r[0] / r[1]))) < 0.01);
const num = (r: string) => { const [a, b] = r.split(":").map(Number); return a / b; };
/** The shape nearest to a size. */
export const nearest = (s: Size, ratios: string[]) => [...ratios].sort((a, b) => Math.abs(Math.log(num(a) / (s.w / s.h))) - Math.abs(Math.log(num(b) / (s.w / s.h))))[0];
/** How sharp a model must work for a size: the smallest step that is large enough, or its largest. */
export const workSize = (s: Size | null | undefined, steps: number[], usual = 720) => { if (!steps.length) return usual; if (!s) return steps.includes(usual) ? usual : steps[0]; return steps.find((n) => n >= Math.min(s.w, s.h)) ?? steps.at(-1)!; };
