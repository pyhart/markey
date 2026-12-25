// One button per account. Nobody using the platform ever sees a client ID: whoever runs it set those once.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { api, post, refresh, useAct, useGet } from "./lib.ts";
import { Box, Btn, CopyLine, Field, Input, Load, Modal, Note, Pick, TextBtn } from "./ui.tsx";
import { Logo } from "./pages/integrations.tsx";

const TOUCHED = ["/connections", "/social/accounts", "/inbox/channels", "/email", "/home"];
/** Networks that open their own sign-in with nothing to choose first. */
export const straight = (p: any) => p?.kind === "oauth" && p.app?.ready && !p.fields;
export const signIn = async (id: string, props: any = {}, method?: number) => { const r = await post(`/connections/oauth/${id}`, { props, method }); location.href = r.url; };
const OTHER: Record<string, string> = { telegram: "Use my own bot", discord: "Paste a webhook address", bluesky: "Use an app password", mastodon: "Use an access token" };

export function Fields({ fields, v, set }: { fields: any[]; v: any; set: (x: any) => void }) { return <>{fields.map((f) => (f.type === "checkbox" ? <Box key={f.key} label={f.label} on={!!v[f.key]} onChange={(x) => set({ ...v, [f.key]: x })} /> : <Field key={f.key} label={f.optional ? `${f.label}, optional` : f.label} hint={f.hint}>{f.options ? <Pick empty="Choose" options={f.options.map((o: any) => ({ value: String(o.value), label: o.label }))} value={v[f.key]} onText={(x) => set({ ...v, [f.key]: x })} /> : <Input type={f.type === "password" ? "password" : f.type === "number" ? "number" : "text"} autoComplete="off" data-1p-ignore placeholder={f.placeholder} value={v[f.key]} onText={(x) => set({ ...v, [f.key]: f.type === "number" && x ? Number(x) : x })} />}</Field>))}</>; }
const Help = ({ text }: { text: string }) => <p className="whitespace-pre-wrap text-ink2">{text.trim().split(/(https?:\/\/[^\s)]+)/g).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all text-brand hover:underline">{x}<ExternalLink size={12} /></a> : x))}</p>;
const Front = ({ p, children }: { p: any; children: ReactNode }) => <div className="grid justify-items-center gap-5 py-3 text-center"><Logo p={p} size={72} />{children}</div>;

type Props = { p: any; onClose: () => void; onDone?: (id: string) => void };
export function Connect(props: Props) { return props.p.kind === "piece" ? <Piece {...props} /> : <Native {...props} />; }

function Native({ p, onClose, onDone }: Props) {
  const signs = p.kind === "oauth", [typed, setTyped] = useState(!signs), [v, set] = useState<any>(() => Object.fromEntries((p.fields ?? []).filter((f: any) => /^\d+$/.test(f.placeholder ?? "")).map((f: any) => [f.key, Number(f.placeholder)]))), [server, setServer] = useState("mastodon.social");
  const go = useAct(() => post(`/connections/fields/${p.id}`, { values: v }), { refresh: TOUCHED, done: (r) => `${r.name} is connected`, then: (r) => { onDone?.(r.id); onClose(); } });
  const sign = useAct(() => signIn(p.id, p.id === "mastodon" ? { instance: server } : {}));
  const swap = signs && p.fields && <TextBtn onClick={() => setTyped(!typed)}>{typed ? `Sign in to ${p.name} instead` : OTHER[p.id] ?? "Enter the details myself"}</TextBtn>;
  if (typed) return <Modal open onClose={onClose} title={`Connect ${p.name}`} foot={<Btn kind="main" busy={go.isPending} onClick={() => go.mutate({})}>Connect</Btn>}><div className="grid gap-4"><Fields fields={p.fields ?? []} v={v} set={set} />{swap && <span>{swap}</span>}</div></Modal>;
  return <Modal open onClose={onClose} title={`Connect ${p.name}`}><Front p={p}>{!p.app?.ready ? <NotReady p={p} /> : p.id === "telegram" ? <Telegram p={p} onDone={(id) => { onDone?.(id); onClose(); }} /> : <>
    {p.id === "mastodon" && <Field label="Your server" className="w-full max-w-xs text-left"><Input value={server} onText={setServer} placeholder="mastodon.social" /></Field>}
    <Btn kind="main" className="h-12! px-7! text-lg!" busy={sign.isPending} onClick={() => sign.mutate({})}>Connect with {p.name.replace(/ (channel|Page)$/, "")}</Btn></>}{swap}</Front></Modal>;
}
/** Shown until whoever runs the platform has added its keys. Only that person gets the way to do it. */
function NotReady({ p }: { p: any }) {
  const me = useGet<any>("/platform", { staleTime: 60_000 });
  return me.data?.owner || me.data?.claimed === false ? <><p className="max-w-sm text-lg font-semibold">Switch on {p.name} once, and everyone here connects with one click.</p><Link className="inline-flex h-12 items-center rounded-[13px] px-7 text-lg font-bold glossy" to={me.data.owner ? `/platform?app=${p.app?.key ?? p.id}` : "/platform"}>Switch on {p.name}</Link></> : <p className="max-w-sm text-lg font-semibold">{p.name} is not switched on here yet. Ask the person who runs this platform.</p>;
}
function Telegram({ p, onDone }: { p: any; onDone: (id: string) => void }) {
  const [s, setS] = useState<{ state: string; url: string } | null>(null), q = useGet<any>(s && `/connections/telegram/${s.state}`, { refetchInterval: (x: any) => (["done", "over"].includes(x.state.data?.step) ? false : 2000), staleTime: 0 }), step = q.data?.step;
  // The tab opens on the click itself, otherwise the browser blocks it.
  const start = useAct(async () => { const tab = window.open("", "_blank"); try { const r = await post(`/connections/oauth/telegram`); if (tab) { tab.opener = null; tab.location.href = r.url; } return r; } catch (e) { tab?.close(); throw e; } }, { then: setS });
  useEffect(() => { if (step === "done") { refresh(...TOUCHED); onDone(q.data.id); } }, [step]); // eslint-disable-line
  if (!s || step === "over") return <><Btn kind="main" className="h-12! px-7! text-lg!" busy={start.isPending} onClick={() => start.mutate({})}>Connect with {p.name.replace(" channel", "")}</Btn>{step === "over" && <p className="text-ink2">That took too long. Press Connect again.</p>}</>;
  return <><p className="max-w-sm text-lg font-semibold" role="status">{step === "choose" ? "Pick your channel or group in Telegram." : "Press Start in Telegram."}</p><span className="h-2 w-40 animate-pulse rounded-full bg-c1" /><a className="font-medium text-brand hover:underline" href={s.url} target="_blank" rel="noreferrer">Open Telegram again</a></>;
}
/** Apps from the connector library. Those that sign in still need an app of their own, which an administrator adds. */
function Piece({ p, onClose, onDone }: Props) {
  const defs = useGet<any>(`/connections/pieces/${p.id.slice(6)}/auth`), me = useGet<any>("/platform", { staleTime: 60_000 }), [mi, setMi] = useState(0), m = defs.data?.methods[mi], [v, set] = useState<any>({}), [app, setApp] = useState<any>({}), signs = m?.type === "OAUTH2", ready = m?.app?.ready;
  const go = useAct(() => post(`/connections/fields/${p.id}`, { values: v, method: m.index }), { refresh: TOUCHED, done: (r) => `${r.name} is connected`, then: (r) => { onDone?.(r.id); onClose(); } }), sign = useAct(() => signIn(p.id, v, m.index)), save = useAct(() => api(`/platform/apps/${m.app.key}`, "PUT", app), { refresh: ["/connections/providers", "/connections/pieces"], done: `${p.name} is switched on` });
  return <Modal open onClose={onClose} title={`Connect ${p.name}`} foot={m && (signs ? (ready ? <Btn kind="main" busy={sign.isPending} onClick={() => sign.mutate({})}>Connect with {p.name}</Btn> : me.data?.owner && <Btn kind="main" disabled={!app.client_id || !app.client_secret} busy={save.isPending} onClick={() => save.mutate({})}>Switch on</Btn>) : <Btn kind="main" busy={go.isPending} onClick={() => go.mutate({})}>Connect</Btn>)}><Load q={defs} rows={2}>{(d: any) => <div className="grid gap-4">
    {d.methods.length > 1 ? <Field label="How to connect"><Pick options={d.methods.map((x: any, i: number) => ({ value: String(i), label: x.label }))} value={String(mi)} onText={(x) => { setMi(Number(x)); set({}); }} /></Field> : d.methods.length ? null : <Note tone="plain">This app needs no account. Use it directly in an automation.</Note>}
    {m && (signs ? (ready ? <Fields fields={m.fields} v={v} set={set} /> : me.data?.owner ? <><Field label={`Return address for your ${p.name} app`}><CopyLine text={m.app.redirect} /></Field><Field label="Client ID"><Input autoComplete="off" value={app.client_id} onText={(client_id) => setApp({ ...app, client_id })} /></Field><Field label="Client secret"><Input type="password" autoComplete="off" value={app.client_secret} onText={(client_secret) => setApp({ ...app, client_secret })} /></Field></> : me.data && <Note>{p.name} is not switched on here yet. Ask the person who runs this platform.</Note>) : <>{m.help && <Help text={m.help} />}<Fields fields={m.fields ?? []} v={v} set={set} /></>)}</div>}</Load></Modal>;
}
