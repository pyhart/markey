import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { api, cx, num, post, useAct, useGet } from "../lib.ts";
import { Fields } from "../connect.tsx";
import { Badge, Btn, CopyLine, Field, H, Input, Load, Modal, Note, Num, Page, Pick, Seg, TabBar, Tile, useAsk, useParam } from "../ui.tsx";
import { Net } from "../bits.tsx";
import { Companies, Notices, WhoJoins } from "./companies.tsx";
import { Logs, People, Person } from "./people.tsx";

const ALL = ["/platform", "/connections/providers", "/connections/pieces", "/credits", "/about"];
export function Platform() {
  const q = useGet<any>("/platform"), [sp] = useSearchParams(), [tab, setTab] = useParam("tab", sp.get("app") ? "apps" : "companies"), [who, setWho] = useParam("person");
  return <Page title="Developer"><Load q={q}>{(d) => !d.owner ? (d.claimed ? <Note>Only the developer of this platform can open this page.</Note> : <Claim />) : <><TabBar value={tab} onChange={setTab} tabs={[{ value: "companies", label: "Companies" }, { value: "people", label: "People", count: d.people }, { value: "notices", label: "Notices" }, { value: "apps", label: "Networks", count: d.apps.filter((a: any) => a.ready).length + (d.telegram ? 1 : 0) + 2 }, { value: "email", label: "Email" }, { value: "pay", label: "Payments" }, { value: "logs", label: "Logs" }, { value: "general", label: "General" }]} />
    {tab === "email" ? <Mail d={d} /> : tab === "pay" ? <Pay d={d} /> : tab === "companies" ? <Companies onPerson={setWho} signup={d.signup} /> : tab === "people" ? <People onPerson={setWho} /> : tab === "notices" ? <Notices /> : tab === "logs" ? <Logs /> : tab === "general" ? <General d={d} /> : <Apps d={d} />}{who && <Person key={who} id={who} onClose={() => setWho("")} />}</>}</Load></Page>;
}
function Claim() {
  const [code, setCode] = useState(""), go = useAct(() => post("/platform/claim", { code }), { refresh: ALL, done: "You run this platform now" });
  return <form className="card mx-auto grid max-w-md justify-items-center gap-5 p-8 text-center" onSubmit={(e) => { e.preventDefault(); go.mutate({}); }}><Tile name="key" size={72} tone="yellow" /><h2 className="text-2xl font-extrabold">Do you run this platform?</h2><Field label="Setup code" hint="Printed in the server log when it starts" className="w-full text-left"><Input autoFocus autoComplete="off" value={code} onText={setCode} /></Field><Btn kind="main" type="submit" disabled={!code} busy={go.isPending}>Continue</Btn></form>;
}

// ---- Networks
function Apps({ d }: { d: any }) {
  const [sp, setSp] = useSearchParams(), key = sp.get("app"), open = (k: string | null) => { const n = new URLSearchParams(sp); k ? n.set("app", k) : n.delete("app"); setSp(n, { replace: true }); };
  const list = [...d.apps, { key: "telegram", icon: "telegram", name: "Telegram", uses: [], ready: !!d.telegram, sub: d.telegram && `@${d.telegram}` }], a = list.find((x) => x.key === key), none = ["bluesky", "mastodon"];
  return <>{!d.open && <div className="mb-5"><Note>Instagram, Facebook and TikTok accept a sign-in only from a public https address. This server is on {d.address}.</Note></div>}
    <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">{list.map((x) => <li key={x.key}><button type="button" onClick={() => open(x.key)} className={cx("card flex w-full items-center gap-4 p-4 text-left transition hover:-translate-y-0.5", x.ready && "ring-2 ring-c1")}><Net of={x.icon} size={50} /><span className="min-w-0 flex-1"><span className="block truncate text-lg font-bold">{x.name}</span>{(x.sub || x.uses.length > 1) && <span className="block truncate text-sm text-ink3">{x.sub || x.uses.join(", ")}</span>}</span>{x.ready ? <Badge tone="good">On</Badge> : <span className="font-bold text-brand">Switch on</span>}</button></li>)}
      {none.map((x) => <li key={x} className="card flex items-center gap-4 p-4 ring-2 ring-c1"><Net of={x} size={50} /><span className="min-w-0 flex-1 text-lg font-bold capitalize">{x}</span><Badge tone="good">Always on</Badge></li>)}</ul>
    {a && (a.key === "telegram" ? <Bot ready={d.telegram} onClose={() => open(null)} /> : <AppForm key={a.key} a={a} onClose={() => open(null)} />)}</>;
}
const Step = ({ n, title, children }: { n: number; title: string; children?: ReactNode }) => <li className="flex gap-3.5"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-c1 font-extrabold text-white">{n}</span><div className="grid min-w-0 flex-1 gap-3 pt-1"><b className="text-base">{title}</b>{children}</div></li>;
function useOff(key: string, name: string, onClose: () => void) {
  const ask = useAsk(), off = useAct(() => api(`/platform/apps/${key}`, "DELETE"), { refresh: ALL, done: `${name} is switched off`, then: onClose });
  return async () => { if (await ask({ title: `Switch off ${name}?`, body: "Accounts connected through it stop working until you switch it on again.", yes: "Switch off", danger: true })) off.mutate({}); };
}
function AppForm({ a, onClose }: { a: any; onClose: () => void }) {
  const [v, set] = useState<any>({ client_id: a.client_id ?? "", client_secret: "" }), [x, setX] = useState<any>(a.extra ?? {}), save = useAct(() => api(`/platform/apps/${a.key}`, "PUT", { ...v, extra: x }), { refresh: ALL, done: `${a.name} is on. Everyone can connect it now.`, then: onClose }), off = useOff(a.key, a.name, onClose);
  return <Modal open onClose={onClose} title={a.name} foot={<>{a.ready && <Btn onClick={off}>Switch off</Btn>}<Btn kind="main" disabled={!v.client_id || (!v.client_secret && v.client_id !== a.client_id)} busy={save.isPending} onClick={() => save.mutate({})}>{a.ready ? "Save" : "Switch on"}</Btn></>}><ol className="grid gap-6">
    <Step n={1} title="Create an app"><ul className="grid list-disc gap-1 pl-5 text-ink2">{a.needs.map((n: string) => <li key={n}>{n}</li>)}</ul><Btn href={a.portal} className="justify-self-start">Open {new URL(a.portal).hostname.replace("www.", "")}</Btn></Step>
    <Step n={2} title="Give it this return address"><CopyLine text={a.redirect} /></Step>
    <Step n={3} title="Paste its keys here"><Field label="Client ID" hint={a.key === "tiktok" ? "TikTok calls it Client key" : ["meta", "instagram", "threads"].includes(a.key) ? "Meta calls it App ID" : undefined}><Input autoComplete="off" value={v.client_id} onText={(client_id) => set({ ...v, client_id })} /></Field><Field label="Client secret"><Input type="password" autoComplete="new-password" placeholder={a.ready ? "Saved" : undefined} value={v.client_secret} onText={(client_secret) => set({ ...v, client_secret })} /></Field><Fields fields={a.fields} v={x} set={setX} /></Step>
    {a.hook && <Step n={4} title="For messages, add this webhook"><Field label="Callback URL"><CopyLine text={a.hook.url} /></Field><Field label="Verify token"><CopyLine text={a.hook.verify} /></Field></Step>}</ol></Modal>;
}
function Bot({ ready, onClose }: { ready: string | null; onClose: () => void }) {
  const [t, setT] = useState(""), save = useAct(() => api("/platform/apps/telegram", "PUT", { token: t }), { refresh: ALL, done: (r) => `@${r.username} is on. Everyone can connect Telegram now.`, then: onClose }), off = useOff("telegram", "Telegram", onClose);
  return <Modal open onClose={onClose} title="Telegram" foot={<>{ready && <Btn onClick={off}>Switch off</Btn>}<Btn kind="main" disabled={!t} busy={save.isPending} onClick={() => save.mutate({})}>{ready ? "Save" : "Switch on"}</Btn></>}><ol className="grid gap-6"><Step n={1} title="Send /newbot to BotFather"><Btn href="https://t.me/BotFather" className="justify-self-start">Open BotFather</Btn></Step><Step n={2} title="Paste the token it gives you"><Field label="Bot token"><Input type="password" autoComplete="new-password" placeholder={ready ? `Saved for @${ready}` : undefined} value={t} onText={setT} /></Field></Step></ol></Modal>;
}

// ---- Email
const HOSTS: Record<string, any> = {
  custom: { label: "Other mail server", host: "", port: 587, secure: false }, gmail: { label: "Gmail", host: "smtp.gmail.com", port: 465, secure: true, pass: "App password", hint: "Google account, Security, App passwords" }, cpanel: { label: "cPanel mailbox", host: "", port: 465, secure: true, hostHint: "Usually mail.yourdomain.com" },
  brevo: { label: "Brevo", host: "smtp-relay.brevo.com", port: 587, secure: false, pass: "SMTP key" }, sendgrid: { label: "SendGrid", host: "smtp.sendgrid.net", port: 587, secure: false, user: "apikey", pass: "API key" }, mailgun: { label: "Mailgun", host: "smtp.mailgun.org", port: 587, secure: false }, postmark: { label: "Postmark", host: "smtp.postmarkapp.com", port: 587, secure: false, pass: "Server token" },
  ses: { label: "Amazon SES", host: "email-smtp.us-east-1.amazonaws.com", port: 587, secure: false, pass: "SMTP password", hostHint: "Change us-east-1 to your region" }, zoho: { label: "Zoho Mail", host: "smtp.zoho.com", port: 465, secure: true, pass: "App password" }, resend: { label: "Resend", host: "smtp.resend.com", port: 465, secure: true, user: "resend", pass: "API key" },
};
function Mail({ d }: { d: any }) {
  const m = d.mail, [kind, setKind] = useState(() => Object.keys(HOSTS).find((k) => m && HOSTS[k].host === m.host) ?? "custom"), k = HOSTS[kind], [v, setV] = useState<any>({ host: "", port: 587, secure: false, user: "", pass: "", from_name: d.brand.name, from_email: "", ...m }), set = (p: any) => setV((x: any) => ({ ...x, ...p })), clean = () => ({ host: v.host, port: v.port, secure: v.secure, user: v.user ?? "", pass: v.pass || undefined, from_name: v.from_name ?? "", from_email: v.from_email });
  const test = useAct(() => post("/platform/mail/test", clean()), { done: (r) => `Sent to ${r.to}` }), save = useAct(() => api("/platform/mail", "PUT", clean()), { refresh: ALL, done: "Email settings saved" }), off = useAct(() => api("/platform/mail", "DELETE"), { refresh: ALL, done: "Email settings removed" });
  return <div className="card grid max-w-3xl gap-4 p-6">{d.mail_env && <Note tone="good">Email is set up on the server. What you save here replaces it.</Note>}
    <Field label="Mail service"><Pick options={Object.entries(HOSTS).map(([value, x]) => ({ value, label: x.label }))} value={kind} onText={(x) => { const h = HOSTS[x]; setKind(x); set({ host: h.host, port: h.port, secure: h.secure, ...(h.user ? { user: h.user } : {}), pass: "" }); }} /></Field>
    <div className="grid gap-4 sm:grid-cols-[1fr_7rem_auto]"><Field label="Server" hint={k.hostHint}><Input value={v.host} onText={(host) => set({ host })} placeholder="smtp.example.com" /></Field><Field label="Port"><Num value={v.port} onNum={(port) => set({ port, secure: port === 465 })} /></Field><Field label="Security"><Seg label="Security" value={v.secure ? "ssl" : "tls"} onChange={(x) => set({ secure: x === "ssl" })} options={[{ value: "ssl", label: "SSL" }, { value: "tls", label: "STARTTLS" }]} /></Field></div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="User name"><Input autoComplete="off" value={v.user} onText={(user) => set({ user })} /></Field><Field label={k.pass ?? "Password"} hint={k.hint}><Input type="password" autoComplete="new-password" placeholder={m?.saved ? "Saved" : undefined} value={v.pass ?? ""} onText={(pass) => set({ pass })} /></Field><Field label="Sender name"><Input value={v.from_name} onText={(from_name) => set({ from_name })} /></Field><Field label="Sender address"><Input type="email" value={v.from_email} onText={(from_email) => set({ from_email })} placeholder="hello@example.com" /></Field></div>
    <div className="flex flex-wrap gap-2"><Btn kind="main" busy={save.isPending} disabled={!v.host || !v.from_email} onClick={() => save.mutate({})}>Save</Btn><Btn busy={test.isPending} disabled={!v.host || !v.from_email} onClick={() => test.mutate({})}>Send me a test</Btn>{m && <Btn kind="quiet" busy={off.isPending} onClick={() => off.mutate({})}>Remove</Btn>}</div></div>;
}

// ---- Payments and general
const Pay = ({ d }: { d: any }) => <div className="grid max-w-2xl gap-4"><Secret name="Stripe" label="Secret key" on={d.pay.stripe} field="stripe_key" hint="Customers buy credits with it" extra={d.pay.stripe_test ? "Test mode" : undefined} /><Secret name="fal.ai" label="API key" on={d.pay.fal} field="fal_key" hint="Makes the AI films that customers pay for with credits. fal.ai charges you for each film." /><Btn to="/credits" className="justify-self-start">Set prices</Btn></div>;
function Secret({ name, label, on, field, hint, extra }: { name: string; label: string; on: boolean; field: string; hint: string; extra?: string }) {
  const [v, setV] = useState(""), save = useAct((x: string | null) => api("/platform/pay", "PUT", { [field]: x }), { refresh: ALL, done: "Saved", then: () => setV("") });
  return <form className="card grid gap-4 p-6" onSubmit={(e) => { e.preventDefault(); save.mutate(v); }}><H right={on && <Badge tone="good">{extra ?? "On"}</Badge>}>{name}</H><Field label={label} hint={hint}><Input type="password" autoComplete="new-password" placeholder={on ? "Saved" : undefined} value={v} onText={setV} /></Field><div className="flex gap-2"><Btn kind="main" type="submit" disabled={!v} busy={save.isPending}>Save</Btn>{on && <Btn kind="quiet" onClick={() => save.mutate(null)}>Remove</Btn>}</div></form>;
}
function Site({ d }: { d: any }) {
  const ask = useAsk(), [code, setCode] = useState(""), make = useAct(() => post("/platform/site/code"), { then: (r) => setCode(r.code) }), off = useAct(() => api("/platform/site", "DELETE"), { refresh: ALL, done: "The website is disconnected" });
  return <div className="card grid justify-items-start gap-4 p-6"><H right={d.site && <Badge tone="good">On</Badge>}>Website on another address</H>{d.site && <b className="break-all">{d.site}</b>}{code && <Field label="Connection code" hint="Works once, for one hour. Enter it on your website at /connect-server." className="w-full"><CopyLine text={code} /></Field>}
    <div className="flex flex-wrap gap-2"><Btn busy={make.isPending} onClick={() => make.mutate({})}>Make a connection code</Btn>{d.site && <Btn kind="quiet" busy={off.isPending} onClick={async () => { if (await ask({ title: "Disconnect the website?", body: `Nobody can sign in at ${d.site} until you connect it again.`, yes: "Disconnect", danger: true })) off.mutate({}); }}>Disconnect</Btn>}</div></div>;
}
function General({ d }: { d: any }) {
  const [name, setName] = useState(d.brand.name), brand = useAct(() => api("/platform/brand", "PUT", { name }), { refresh: ALL, done: "Saved" });
  return <div className="grid max-w-2xl gap-4"><div className="grid grid-cols-2 gap-4">{([["People", d.people, "users"], ["Workspaces", d.workspaces, "building"]] as const).map(([l, n, i]) => <div key={l} className="card flex items-center gap-4 p-5"><Tile name={i} size={50} /><span><b className="block text-3xl font-extrabold tabular-nums">{num(n)}</b><span className="font-semibold text-ink2">{l}</span></span></div>)}</div>
    <form className="card grid gap-4 p-6" onSubmit={(e) => { e.preventDefault(); brand.mutate({}); }}><Field label="Name of the platform"><Input value={name} onText={setName} maxLength={60} /></Field><Btn kind="main" type="submit" className="justify-self-start" disabled={!name.trim() || name === d.brand.name} busy={brand.isPending}>Save</Btn></form>
    <div className="card grid justify-items-start gap-4 p-6"><H>Who can create an account</H><WhoJoins mode={d.signup} /></div><Site d={d} /></div>;
}
