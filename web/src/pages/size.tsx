// Which screen a video is for, how sharp it is, and everything else about the finished file.
import { useState } from "react";
import { cx } from "../lib.ts";
import { Btn, Field, Ico, Modal, Num, Pick } from "../ui.tsx";
import { FRAMES, type Out, SCREENS, SHARP, type Size, sizeBad, sizeOf } from "@shared/sizes.ts";

export type Want = { screen: string; short: number; w: number; h: number; fit: Out["fit"]; color: string; fps: number | null; speed: number; also: string[] };
export const WANT: Want = { screen: "phone", short: 720, w: 1080, h: 1920, fit: "crop", color: "#000000", fps: null, speed: 1, also: [] };
const screen = (id: string) => SCREENS.find((s) => s.id === id);
export const sizeWant = (v: Want): Size | null => (v.screen === "keep" ? null : v.screen === "exact" ? { w: v.w, h: v.h } : sizeOf(screen(v.screen)!.r, v.short));
export const wrongSize = (v: Want) => { const s = sizeWant(v); return s && sizeBad(s); };
/** What the server needs. Nothing when the video stays as it is made. */
export const toOut = (v: Want) => { const s = sizeWant(v); return s && { ...s, fit: v.fit, color: v.color, fps: v.fps, speed: v.speed, also: v.also.filter((a) => a !== v.screen).map((a) => sizeOf(screen(a)!.r, v.screen === "exact" ? 1080 : v.short)) }; };
/** The choices behind a size that was saved earlier. */
export const fromOut = (o: any, keep?: boolean): Want => { if (!o) return { ...WANT, screen: keep ? "keep" : WANT.screen }; const short = Math.min(o.w, o.h), at = SCREENS.find((s) => SHARP.some((x) => { const z = sizeOf(s.r, x.short); return z.w === o.w && z.h === o.h; })), sharp = at && SHARP.find((x) => sizeOf(at.r, x.short).w === o.w); return { screen: at?.id ?? "exact", short: sharp?.short ?? short, w: o.w, h: o.h, fit: o.fit, color: o.color, fps: o.fps ?? null, speed: o.speed, also: (o.also ?? []).map((z: Size) => SCREENS.find((s) => Math.abs(s.r[0] / s.r[1] - z.w / z.h) < 0.02)?.id).filter(Boolean) }; };
const Glyph = ({ r: [a, b] }: { r: [number, number] }) => { const k = Math.min(40 / a, 32 / b); return <span className="grid h-9 w-11 shrink-0 place-items-center"><i className="rounded-[4px] border-[3px] border-current" style={{ width: a * k, height: b * k }} /></span>; };
const tile = (on: boolean) => cx("flex min-h-14 items-center gap-2.5 rounded-[14px] border-2 px-2.5 py-2 text-left text-sm font-bold leading-tight", on ? "border-c1 bg-wash text-brand" : "border-line2 text-ink2 hover:text-brand");

export function SizePick({ v, set, keep, plain }: { v: Want; set: (p: Partial<Want>) => void; /** Offer to leave the size as it is. */ keep?: string; /** One size only. */ plain?: boolean }) {
  const [more, setMore] = useState(false), s = sizeWant(v), bad = wrongSize(v), extra = v.also.filter((a) => a !== v.screen);
  return <div className="grid gap-4"><div><b className="mb-1.5 block text-sm">Screen</b><div role="radiogroup" aria-label="Screen" className="grid grid-cols-2 gap-2">
    {keep && <button type="button" role="radio" aria-checked={v.screen === "keep"} onClick={() => set({ screen: "keep" })} className={cx(tile(v.screen === "keep"), "col-span-2")}><span className="grid h-9 w-11 place-items-center"><Ico name="image-file" size={26} /></span>{keep}</button>}
    {SCREENS.map((x) => <button key={x.id} type="button" role="radio" aria-checked={v.screen === x.id} onClick={() => set({ screen: x.id })} className={tile(v.screen === x.id)}><Glyph r={x.r} />{x.name}</button>)}
    <button type="button" role="radio" aria-checked={v.screen === "exact"} onClick={() => set({ screen: "exact", ...(s ?? {}) })} className={cx(tile(v.screen === "exact"), "col-span-2")}><span className="grid h-9 w-11 place-items-center"><Ico name="pencil" size={24} /></span>My own size</button></div></div>
    {v.screen === "exact" ? <div><div className="grid grid-cols-2 gap-3"><Field label="Width"><Num min={128} max={4096} step={2} value={v.w} onNum={(w) => set({ w: Math.round(w ?? 0) })} /></Field><Field label="Height"><Num min={128} max={4096} step={2} value={v.h} onNum={(h) => set({ h: Math.round(h ?? 0) })} /></Field></div>{bad && <p role="alert" className="mt-1.5 text-sm font-semibold text-bad">{bad}</p>}</div>
      : v.screen !== "keep" && <Field label="Sharpness" hint={s ? `${s.w} by ${s.h} points` : undefined}><Pick value={String(v.short)} onText={(x) => set({ short: Number(x) })} options={SHARP.map((x) => ({ value: String(x.short), label: x.name }))} /></Field>}
    {v.screen !== "keep" && <Btn onClick={() => setMore(true)} className="justify-self-start">{extra.length ? `More choices, ${extra.length} more ${extra.length > 1 ? "sizes" : "size"}` : "More choices"}</Btn>}
    <Modal open={more} onClose={() => setMore(false)} title="More choices" foot={<Btn kind="main" onClick={() => setMore(false)}>Done</Btn>}><div className="grid gap-5">
      {!plain && <div><b className="mb-1.5 block text-sm">The same video for other screens too, at no extra price</b><div className="grid grid-cols-2 gap-2">{SCREENS.filter((x) => x.id !== v.screen).map((x) => { const on = v.also.includes(x.id); return <button key={x.id} type="button" aria-pressed={on} disabled={!on && extra.length >= 5} onClick={() => set({ also: on ? v.also.filter((a) => a !== x.id) : [...v.also, x.id] })} className={cx(tile(on), "disabled:opacity-40")}><Glyph r={x.r} />{x.name}</button>; })}</div></div>}
      <div className="grid gap-4 sm:grid-cols-2"><Field label="If the picture has another shape"><Pick value={v.fit} onText={(fit) => set({ fit: fit as Want["fit"] })} options={[{ value: "crop", label: "Fill, cut the edges" }, { value: "blur", label: "Show all, soft background" }, { value: "bars", label: "Show all, one colour" }]} /></Field>{v.fit === "bars" && <Field label="Colour around it"><input type="color" className="field h-12! p-1!" value={v.color} onChange={(e) => set({ color: e.target.value })} /></Field>}
        <Field label="Pictures a second"><Pick value={v.fps ? String(v.fps) : ""} onText={(x) => set({ fps: x ? Number(x) : null })} options={[{ value: "", label: "Automatic" }, ...FRAMES.map((f) => ({ value: String(f), label: `${f}${f === 24 ? ", like cinema" : f === 60 ? ", very smooth" : ""}` }))]} /></Field>
        <Field label="Speed"><Pick value={String(v.speed)} onText={(x) => set({ speed: Number(x) })} options={[[0.5, "Half, slow motion"], [0.75, "A little slower"], [1, "Normal"], [1.25, "A little faster"], [1.5, "Faster"], [2, "Double"]].map(([n, l]) => ({ value: String(n), label: String(l) }))} /></Field></div></div></Modal></div>;
}
