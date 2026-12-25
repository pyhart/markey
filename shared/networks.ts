// What each network accepts. The composer and the server both check posts with this file.
export type NetRule = { name: string; max: number; bytes?: boolean; images: number; videos: number; mixed: boolean; textOnly: boolean; maxVideoSeconds?: number; imageBytes: number; videoBytes: number; publicMedia?: "all" | "video"; kinds?: { value: string; label: string }[]; comment?: boolean };
const MB = 1024 * 1024;
export const NETWORKS: Record<string, NetRule> = {
  bluesky: { name: "Bluesky", max: 300, images: 4, videos: 1, mixed: false, textOnly: true, imageBytes: 50 * MB, videoBytes: 300_000_000 },
  mastodon: { name: "Mastodon", max: 500, images: 4, videos: 1, mixed: false, textOnly: true, imageBytes: 10 * MB, videoBytes: 40 * MB },
  x: { name: "X", max: 280, images: 4, videos: 1, mixed: true, textOnly: true, imageBytes: 50 * MB, videoBytes: 512 * MB },
  linkedin: { name: "LinkedIn", max: 3000, images: 10, videos: 1, mixed: false, textOnly: true, imageBytes: 50 * MB, videoBytes: 5000 * MB, comment: true },
  facebook: { name: "Facebook", max: 63206, images: 10, videos: 1, mixed: false, textOnly: true, imageBytes: 50 * MB, videoBytes: 1000 * MB, publicMedia: "all", kinds: [{ value: "post", label: "Post" }, { value: "reel", label: "Reel" }, { value: "story", label: "Story" }], comment: true },
  instagram: { name: "Instagram", max: 2200, images: 20, videos: 20, mixed: true, textOnly: false, imageBytes: 50 * MB, videoBytes: 300 * MB, publicMedia: "all", kinds: [{ value: "feed", label: "Post" }, { value: "reel", label: "Reel" }, { value: "story", label: "Story" }], comment: true },
  threads: { name: "Threads", max: 500, images: 10, videos: 10, mixed: true, textOnly: true, imageBytes: 50 * MB, videoBytes: 1000 * MB, publicMedia: "all" },
  tiktok: { name: "TikTok", max: 2200, images: 35, videos: 1, mixed: false, textOnly: false, imageBytes: 20 * MB, videoBytes: 4000 * MB },
  youtube: { name: "YouTube", max: 5000, bytes: true, images: 0, videos: 1, mixed: false, textOnly: false, imageBytes: 0, videoBytes: 100 * MB },
  pinterest: { name: "Pinterest", max: 800, images: 5, videos: 1, mixed: false, textOnly: false, imageBytes: 20 * MB, videoBytes: 2000 * MB },
  reddit: { name: "Reddit", max: 10000, images: 0, videos: 0, mixed: false, textOnly: true, imageBytes: 0, videoBytes: 0 },
  telegram: { name: "Telegram", max: 4096, images: 10, videos: 10, mixed: true, textOnly: true, imageBytes: 50 * MB, videoBytes: 50 * MB },
  discord: { name: "Discord", max: 2000, images: 10, videos: 10, mixed: true, textOnly: true, imageBytes: 20 * MB, videoBytes: 20 * MB },
};
const seg = typeof Intl !== "undefined" && (Intl as any).Segmenter ? new Intl.Segmenter() : null;
const URLS = /https?:\/\/[^\s]+/g;
export function textLength(network: string, text: string) {
  if (network === "youtube") return new TextEncoder().encode(text).length;
  if (network === "x") { let n = 0; for (const ch of text.replace(URLS, "x".repeat(23)).normalize("NFC")) { const c = ch.codePointAt(0)!; n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2; } return n; }
  if (network === "mastodon") return [...text.replace(URLS, "x".repeat(23))].length;
  if (network === "bluesky") return seg ? [...seg.segment(text)].length : [...text].length;
  return [...text].length;
}
export type CheckMedia = { mime: string; size: number; width?: number | null; height?: number | null; name?: string };
/** Text the network receives: the post, plus the link where the network has no separate link field. */
export const withLink = (network: string, text: string, link?: string | null) => (link && !["reddit", "pinterest", "linkedin", "facebook"].includes(network) && !text.includes(link) ? `${text}${text ? "\n\n" : ""}${link}` : text);
export function checkPost(network: string, p: { text: string; link?: string | null; media: CheckMedia[]; options?: any; maxChars?: number }): string[] {
  const r = NETWORKS[network], out: string[] = []; if (!r) return ["This account cannot receive posts"];
  const o = p.options ?? {}, text = withLink(network, p.text, p.link), n = textLength(network, text), max = network === "telegram" && p.media.length === 1 && n <= 1024 ? 1024 : p.maxChars ?? r.max;
  if (n > max) out.push(`${n - max} characters too long for ${r.name}`);
  const img = p.media.filter((m) => m.mime.startsWith("image/")), vid = p.media.filter((m) => m.mime.startsWith("video/")), other = p.media.filter((m) => !/^(image|video)\//.test(m.mime));
  if (other.length && !(network === "linkedin" && other.length === 1 && p.media.length === 1 && other[0].mime === "application/pdf")) out.push(`${r.name} does not accept ${other[0].name ?? "this file"}`);
  if (!p.media.length && !r.textOnly) out.push(`${r.name} needs ${r.images ? "an image or video" : "a video"}`);
  if (!p.media.length && !text.trim() && network !== "reddit") out.push("Write something or add media");
  if (img.length > r.images) out.push(r.images ? `${r.name} takes up to ${r.images} images` : `${r.name} posts here cannot include images`);
  if (vid.length > r.videos) out.push(r.videos ? `${r.name} takes ${r.videos} video` : `${r.name} posts here cannot include video`);
  if (img.length && vid.length && !r.mixed) out.push(`${r.name} cannot mix images and video`);
  for (const m of img) if (m.size > r.imageBytes && r.imageBytes) out.push(`${m.name ?? "An image"} is too large for ${r.name}`);
  for (const m of vid) if (m.size > r.videoBytes && r.videoBytes) out.push(`${m.name ?? "The video"} is too large for ${r.name}`);
  if (network === "instagram") {
    const kind = o.kind ?? "feed"; if (kind !== "feed" && p.media.length !== 1) out.push(`An Instagram ${kind} takes one file`); if (kind === "reel" && !vid.length) out.push("A reel needs a video");
    if (kind === "feed") for (const m of img) if (m.width && m.height && (m.width / m.height < 0.75 || m.width / m.height > 1.91)) out.push(`${m.name ?? "An image"} is too ${m.width > m.height ? "wide" : "tall"} for Instagram. Crop it to between 3:4 and 1.91:1.`);
    if ((p.text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) out.push("Instagram allows 30 hashtags");
  }
  if (network === "facebook" && (o.kind === "reel" || o.kind === "story")) { if (p.media.length !== 1) out.push(`A Facebook ${o.kind} takes one file`); if (o.kind === "reel" && !vid.length) out.push("A reel needs a video"); }
  if (network === "youtube") { if (!o.title?.trim()) out.push("YouTube needs a title"); else if ([...o.title].length > 100) out.push("The YouTube title is over 100 characters"); if (/[<>]/.test(`${o.title ?? ""}${p.text}`)) out.push("YouTube does not allow < or >"); }
  if (network === "pinterest") { if (!o.board_id) out.push("Choose a Pinterest board"); if (img.length === 1 || vid.length || img.length > 1) { /* one image, one video, or a carousel */ } if (o.title && [...o.title].length > 100) out.push("The Pinterest title is over 100 characters"); }
  if (network === "reddit") { if (!o.subreddit?.trim()) out.push("Choose a subreddit"); if (!o.title?.trim()) out.push("Reddit needs a title"); else if ([...o.title].length > 300) out.push("The Reddit title is over 300 characters"); }
  if (network === "tiktok" && !o.privacy) out.push("Choose who can see the TikTok post");
  return [...new Set(out)];
}
/** Fills in what can be known without asking: the choices made last time for this account, and a title from the first line. */
export function readyOptions(network: string, text: string, options: any = {}, before: any = {}) {
  const o = { ...before, ...options }; if (["youtube", "reddit"].includes(network) && !o.title?.trim()) { const line = text.split("\n").map((x) => x.trim()).find(Boolean) ?? ""; const c = [...line.replace(/[<>]/g, "")]; o.title = c.length > 95 ? `${c.slice(0, 92).join("").replace(/\s+\S*$/, "")}...` : c.join(""); } return o;
}
