import { useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { api, post, qc, setWs, useAct, useGet, useSession } from "../lib.ts";
import { Net } from "../bits.tsx";
import { Btn, Fail, Field, Input, Pick, Wait } from "../ui.tsx";

export const Mark = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0"><rect width="32" height="32" rx="9.5" fill="#007bff" /><path d="M7 16.4 25 7.5l-5.2 17.2-4.6-5.6z" fill="#fff" /><path d="m15.2 19.1 9.8-11.6-7.4 13.9-2.4 4.1z" fill="#ffc928" /></svg>;
const NETS = ["instagram", "tiktok", "youtube", "facebook", "x", "linkedin", "threads", "pinterest", "bluesky", "telegram", "discord", "mastodon", "reddit"];
const Frame = ({ title, children }: { title: string; children: ReactNode }) => <main className="grid min-h-dvh gap-3.5 p-3.5 lg:grid-cols-[1.15fr_1fr]"><section className="hero relative flex flex-col justify-between overflow-hidden p-12 max-lg:hidden"><span className="flex items-center gap-3 text-xl font-bold"><span className="rounded-[13px] ring-2 ring-white/40"><Mark size={40} /></span></span><h2 className="max-w-xl text-[clamp(2.6rem,4.6vw,4.4rem)] font-extrabold leading-[1.02]">Post once. Be everywhere.</h2><div className="flex max-w-lg flex-wrap gap-3">{NETS.map((n) => <Net key={n} of={n} size={50} />)}</div></section><section className="grid content-center justify-items-center px-4 py-10"><div className="w-full max-w-sm"><span className="lg:hidden"><Mark size={44} /></span><h1 className="mb-6 mt-4 text-2xl font-extrabold">{title}</h1>{children}</div></section></main>;
const auth = (path: string, d: any) => post(`/auth${path}`, d), here = (p: string) => location.origin + p;
const Form = ({ children, onSubmit }: { children: ReactNode; onSubmit: () => void }) => <form className="grid gap-3.5" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>{children}</form>;
const A = (p: any) => <Link className="font-medium text-brand hover:underline" {...p} />;

/** Only on a website that is hosted apart from the server and hands requests on, see web/cloudflare.js. */
export function ConnectServer() {
  const [v, set] = useState({ server: "", code: "", site_key: "" }), [wait, setWait] = useState(false);
  const go = useMutation({ mutationFn: async () => {
    const r = await fetch("/_site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(v) }), d = await r.json().catch(() => null); if (!d || r.status === 404) throw new Error("This website shares one address with its server, so there is nothing to connect."); if (!r.ok) throw new Error(d.error ?? "That did not work."); return d;
  }, onSuccess: async (d: any) => { setWait(true); for (let i = 0; i < 45; i++) { if (await api("/about").then(() => true, () => false)) break; await new Promise((f) => setTimeout(f, 2000)); } location.href = d.claimed ? "/" : "/sign-up?next=/platform"; } });
  return <Frame title="Connect your server"><Form onSubmit={() => go.mutate()}>{go.error && <Fail error={go.error as Error} />}<Field label="Server address"><Input required autoFocus autoComplete="off" inputMode="url" placeholder="https://server.example.com" value={v.server} onText={(server) => set({ ...v, server })} /></Field><Field label="Setup code" hint="The server prints it when it starts. If the platform has an owner, make a code under Platform, General."><Input autoComplete="off" value={v.code} onText={(code) => set({ ...v, code })} /></Field><Field label="Site key" hint="The SITE_KEY of this website in Cloudflare"><Input required type="password" autoComplete="off" value={v.site_key} onText={(site_key) => set({ ...v, site_key })} /></Field><Btn type="submit" kind="main" busy={go.isPending || wait}>Connect</Btn></Form></Frame>;
}
export function SignIn() {
  const [q] = useSearchParams(), [email, setE] = useState(q.get("email") ?? ""), [password, setP] = useState(""), [code, setC] = useState<string | null>(null), done = () => qc.invalidateQueries({ queryKey: ["session"] });
  const go = useMutation({ mutationFn: () => auth("/sign-in/email", { email, password }), onSuccess: (r: any) => (r.twoFactorRedirect ? setC("") : done()) }), two = useMutation({ mutationFn: () => auth(code!.replace(/\s/g, "").length > 6 ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp", { code: code!.replace(/\s/g, "") }), onSuccess: done });
  if (code !== null) return <Frame title="Enter your sign-in code"><Form onSubmit={() => two.mutate()}>{two.error && <Fail error={two.error as Error} />}<Field label="Code" hint="From your authenticator app, or one of your backup codes"><Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onText={setC} /></Field><Btn type="submit" kind="main" busy={two.isPending}>Sign in</Btn></Form></Frame>;
  return <Frame title="Sign in"><Form onSubmit={() => go.mutate()}>{go.error && <Fail error={go.error as Error} />}<Field label="Email"><Input type="email" required autoFocus autoComplete="email" value={email} onText={setE} /></Field><Field label="Password" ><Input type="password" required autoComplete="current-password" value={password} onText={setP} /></Field><Btn type="submit" kind="main" busy={go.isPending}>Sign in</Btn></Form><p className="mt-5 flex justify-between text-ink2"><A to={`/sign-up${q.size ? `?${q}` : ""}`}>Create an account</A><A to="/forgot-password">Forgot password</A></p></Frame>;
}
export function SignUp() {
  const [q] = useSearchParams(), [v, set] = useState({ name: "", email: q.get("email") ?? "", password: "" }), go = useMutation({ mutationFn: () => auth("/sign-up/email", v), onSuccess: () => qc.invalidateQueries({ queryKey: ["session"] }) });
  return <Frame title="Create your account"><Form onSubmit={() => go.mutate()}>{go.error && <Fail error={go.error as Error} />}<Field label="Your name"><Input required autoFocus autoComplete="name" value={v.name} onText={(name) => set({ ...v, name })} /></Field><Field label="Work email"><Input type="email" required autoComplete="email" value={v.email} onText={(email) => set({ ...v, email })} /></Field><Field label="Password" hint="At least 10 characters"><Input type="password" required minLength={10} autoComplete="new-password" value={v.password} onText={(password) => set({ ...v, password })} /></Field><Btn type="submit" kind="main" busy={go.isPending}>Create account</Btn></Form><p className="mt-5 text-ink2">Already have one? <A to={`/sign-in${q.size ? `?${q}` : ""}`}>Sign in</A></p></Frame>;
}
export function ForgotPassword() {
  const [email, setE] = useState(""), go = useMutation({ mutationFn: () => auth("/request-password-reset", { email, redirectTo: here("/new-password") }) });
  return <Frame title="Reset your password">{go.isSuccess ? <p className="text-ink2">If {email} has an account, a link to choose a new password is on its way.</p> : <Form onSubmit={() => go.mutate()}>{go.error && <Fail error={go.error as Error} />}<Field label="Email"><Input type="email" required autoFocus value={email} onText={setE} /></Field><Btn type="submit" kind="main" busy={go.isPending}>Send the link</Btn></Form>}<p className="mt-5"><A to="/sign-in">Back to sign in</A></p></Frame>;
}
export function NewPassword() {
  const [q] = useSearchParams(), nav = useNavigate(), [p, setP] = useState(""), go = useMutation({ mutationFn: () => auth("/reset-password", { newPassword: p, token: q.get("token") }), onSuccess: () => { toast.success("Password changed"); nav("/sign-in"); } });
  return <Frame title="Choose a new password">{q.get("error") || !q.get("token") ? <><Fail error={new Error("This link is no longer valid.")} /><p className="mt-5"><A to="/forgot-password">Send a new link</A></p></> : <Form onSubmit={() => go.mutate()}>{go.error && <Fail error={go.error as Error} />}<Field label="New password" hint="At least 10 characters"><Input type="password" required minLength={10} autoFocus autoComplete="new-password" value={p} onText={setP} /></Field><Btn type="submit" kind="main" busy={go.isPending}>Save password</Btn></Form>}</Frame>;
}
export function Invite() {
  const { token } = useParams(), s = useSession(), signed = !!s.data?.user, i = useGet<any>(signed && `/account/invites/${token}`), nav = useNavigate(), next = `next=${encodeURIComponent(`/invite/${token}`)}`;
  const join = useAct(() => post(`/account/invites/${token}`), { refresh: ["/account"], then: (r) => { setWs(r.workspaceId); nav("/"); } });
  if (!signed) return <Frame title="You have been invited"><p className="mb-4 text-ink2">Use the email address the invitation was sent to.</p><div className="flex gap-2"><Btn kind="main" to={`/sign-up?${next}`}>Create account</Btn><Btn to={`/sign-in?${next}`}>Sign in</Btn></div></Frame>;
  if (i.error) return <Frame title="This invitation cannot be used"><Fail error={i.error} /><p className="mt-5"><A to="/">Go to Home</A></p></Frame>;
  return i.data ? <Frame title={`Join ${i.data.workspace}`}><Btn kind="main" busy={join.isPending} onClick={() => join.mutate({})}>Join workspace</Btn></Frame> : <Frame title="Invitation"><Wait rows={2} /></Frame>;
}
export const ZONES: string[] = (Intl as any).supportedValuesOf?.("timeZone") ?? ["UTC"];
export function Setup() {
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone, [v, set] = useState({ name: "", workspace: "", timezone: mine }), go = useAct(() => post("/account/orgs", { ...v, workspace: v.workspace || v.name }), { refresh: ["/account"], then: (r) => setWs(r.workspaceId) });
  return <Frame title="Set up your workspace"><Form onSubmit={() => go.mutate({})}><Field label="Company name"><Input required autoFocus value={v.name} onText={(name) => set({ ...v, name })} /></Field><Field label="Workspace name" hint="One per brand or client. You can add more later."><Input value={v.workspace} placeholder={v.name || "Same as the company"} onText={(workspace) => set({ ...v, workspace })} /></Field><Field label="Time zone" hint="Schedules and reports use this"><Pick options={ZONES.includes(mine) ? ZONES : [mine, ...ZONES]} value={v.timezone} onText={(timezone) => set({ ...v, timezone })} /></Field><Btn type="submit" kind="main" busy={go.isPending}>Create workspace</Btn></Form><p className="mt-5"><button className="text-ink2 hover:underline" onClick={async () => { await api("/auth/sign-out", "POST", {}); qc.invalidateQueries({ queryKey: ["session"] }); }}>Sign out</button></p></Frame>;
}
