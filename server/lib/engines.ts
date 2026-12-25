// The services that make real AI video. fal.ai runs LTX, Wan and Kling, Google runs Gemini Omni, and ComfyUI runs any open model on the person's own machine (Wan, LTX, HunyuanVideo, CogVideoX, Mochi, AnimateDiff).
import { ApiError, api, safeFetch } from "./net.ts";
import { MODELS } from "../../shared/video.ts";
export const ENGINES: Record<string, { name: string; url: string; about: string }> = { fal: { name: "fal.ai", url: "https://fal.ai/dashboard/keys", about: "LTX 2.5, Wan 2.5, Kling 3" }, gemini: { name: "Google Gemini", url: "https://aistudio.google.com/apikey", about: "Gemini Omni" }, comfy: { name: "ComfyUI", url: "https://github.com/comfyanonymous/ComfyUI", about: "Any open model on your own computer" } };
export type Engine = { kind: string; key?: string; base?: string | null; workflow?: any };
export type Ask = { model: string | null; prompt: string; seconds: number; ratio: string; width: number; height: number };
const FAL = "https://queue.fal.run", GEM = "https://generativelanguage.googleapis.com/v1beta/interactions", MAX = 250_000_000;
const falAuth = (e: Engine) => ({ authorization: `Key ${e.key}` });
/** The key goes only to fal, whatever address an answer names. */
const onFal = (u: any) => { const x = new URL(String(u)); if (x.origin !== FAL) throw new ApiError("The service sent an unexpected address", 502, false); return x.href; };
export async function download(url: string) { const r = await safeFetch(url, { signal: AbortSignal.timeout(180_000) }); if (!r.ok) throw new ApiError(`The file could not be fetched (${r.status})`, 502, r.status >= 500); if (Number(r.headers.get("content-length") ?? 0) > MAX) throw new ApiError("The file is too large", 422, false); const b = Buffer.from(await r.arrayBuffer()); if (b.length > MAX) throw new ApiError("The file is too large", 422, false); return b; }
/** Fills {{prompt}}, {{width}} and the others in a workflow exported from ComfyUI. */
export function fillFlow(flow: any, v: Record<string, string | number>): any { if (typeof flow === "string") { const one = flow.match(/^\{\{(\w+)\}\}$/); if (one && one[1] in v) return v[one[1]]; return flow.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in v ? String(v[k]) : m)); } if (Array.isArray(flow)) return flow.map((x) => fillFlow(x, v)); if (flow && typeof flow === "object") return Object.fromEntries(Object.entries(flow).map(([k, x]) => [k, fillFlow(x, v)])); return flow; }
export async function falRun(e: Engine, model: string, input: any) { const r = await api(`${FAL}/${model}`, { headers: falAuth(e), json: input }); return { kind: "fal", status: onFal(r.status_url), result: onFal(r.response_url) }; }
export async function falResult(e: Engine, job: any): Promise<any | null> { const s = await api(onFal(job.status), { headers: falAuth(e) }); if (s.status !== "COMPLETED") return null; if (s.error) throw new ApiError(String(s.error).slice(0, 300), 422, false); return api(onFal(job.result), { headers: falAuth(e) }); }
export async function falWait(e: Engine, model: string, input: any, ms = 180_000) { const job = await falRun(e, model, input), end = Date.now() + ms; for (let i = 0; Date.now() < end; i++) { const r = await falResult(e, job); if (r) return r; await new Promise((ok) => setTimeout(ok, Math.min(5000, 600 + i * 400))); } throw new ApiError("The service took too long", 504, true); }
/** Starts one clip. What comes back is saved before anything else happens, so a restart asks for the same clip and never buys it twice. */
export async function start(e: Engine, a: Ask): Promise<any> {
  if (e.kind === "comfy") { const r = await api(`${e.base}/prompt`, { json: { prompt: fillFlow(e.workflow, { prompt: a.prompt, seconds: a.seconds, width: a.width, height: a.height, frames: Math.round(a.seconds * 16 / 4) * 4 + 1, seed: Math.floor(Math.random() * 2 ** 32) }) } }); if (!r.prompt_id) throw new ApiError("ComfyUI did not accept the workflow", 422, false); return { kind: "comfy", id: r.prompt_id }; }
  const m = MODELS[a.model!]; if (!m) throw new ApiError("Choose a model", 422, false);
  if (e.kind === "gemini") { const r = await api(GEM, { headers: { "x-goog-api-key": e.key! }, json: { model: a.model, input: a.prompt, response_format: { type: "video", aspect_ratio: a.ratio, ...m.input(a.seconds) } }, timeoutMs: 8 * 60_000 }), v = r.steps?.filter((s: any) => s.type === "model_output").flatMap((s: any) => s.content ?? []).filter((c: any) => c.type === "video").at(-1); if (!v?.data) throw new ApiError(r.error?.message ?? "Google returned no video for this scene. Try other words.", 422, false); return { kind: "gemini", data: Buffer.from(v.data, "base64") }; }
  return falRun(e, a.model!, { prompt: a.prompt, aspect_ratio: a.ratio, ...m.input(a.seconds) });
}
/** The finished clip, or null while it is still being made. */
export async function collect(e: Engine, job: any): Promise<Buffer | null> {
  if (job.kind === "fal") { const r = await falResult(e, job); if (!r) return null; if (!r.video?.url) throw new ApiError("The service returned no video", 502, false); return download(r.video.url); }
  const h = (await api(`${e.base}/history/${encodeURIComponent(job.id)}`))[job.id]; if (!h) return null; if (h.status?.status_str === "error") { const m = h.status.messages?.find((x: any) => x[0] === "execution_error")?.[1]; throw new ApiError(`ComfyUI: ${m?.exception_message ?? "the workflow failed"}`.slice(0, 300), 422, false); } if (h.status && !h.status.completed) return null;
  const files = Object.values(h.outputs ?? {}).flatMap((o: any) => [...(o.videos ?? []), ...(o.gifs ?? []), ...(o.images ?? [])]), f: any = files.find((x: any) => /\.(mp4|webm|mov|webp|gif)$/i.test(x.filename)) ?? files[0]; if (!f) throw new ApiError("The workflow made no video", 422, false);
  return download(`${e.base}/view?${new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? "", type: f.type ?? "output" })}`);
}
/** Refuses a wrong key or address before it is saved. None of these cost anything. */
export async function checkEngine(e: Engine) {
  if (e.kind === "comfy") { await api(`${e.base}/system_stats`); if (!e.workflow || typeof e.workflow !== "object" || !Object.values(e.workflow).some((n: any) => n?.class_type)) throw new ApiError("Use Workflow, Export (API) in ComfyUI and paste that file", 422, false); if (!JSON.stringify(e.workflow).includes("{{prompt}}")) throw new ApiError("Put {{prompt}} where the text belongs in the workflow", 422, false); return; }
  if (e.kind === "gemini") { await api("https://generativelanguage.googleapis.com/v1beta/models/gemini-omni-1.2-flash", { headers: { "x-goog-api-key": e.key! } }); return; }
  // An unknown request number answers 401 or 403 for a bad key and 404 or 422 for a good one.
  try { await api(`${FAL}/fal-ai/flux/requests/00000000-0000-4000-8000-000000000000/status`, { headers: falAuth(e) }); } catch (x: any) { if ([401, 403].includes(x.status)) throw new ApiError("fal.ai does not accept this key", 422, false); if (![400, 404, 405, 422].includes(x.status)) throw x; }
}
