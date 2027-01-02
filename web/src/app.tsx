import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { getWs, post, setWs, setZone, useAccount, useAct, useSession, useWorkspace, useWs, when } from "./lib.ts";
import { HubPage, HUBS } from "./hubs.tsx";
import { Shell, signOut } from "./shell.tsx";
import { Btn, Empty, Fail, Modal, Page, Tile, Wait } from "./ui.tsx";
import { AwaitOk, ConfirmFirst, ConnectServer, ForgotPassword, Invite, NewPassword, Setup, SignIn, SignUp } from "./pages/access.tsx";

const page = (load: () => Promise<any>, name: string) => lazy(async () => ({ default: (await load())[name] }));
const home = () => import("./pages/home.tsx"), crm = () => import("./pages/crm.tsx"), social = () => import("./pages/social.tsx"), email = () => import("./pages/email.tsx"), inbox = () => import("./pages/inbox.tsx"), auto = () => import("./pages/automations.tsx"), capture = () => import("./pages/capture.tsx"), growth = () => import("./pages/growth.tsx"), content = () => import("./pages/content.tsx"), work = () => import("./pages/work.tsx"), connect = () => import("./pages/integrations.tsx"), settings = () => import("./pages/settings.tsx"), ai = () => import("./pages/assistant.tsx"), studio = () => import("./pages/studio.tsx"), grow = () => import("./pages/grow.tsx");
const R: [string, ReturnType<typeof page>][] = [
  ["/", page(home, "Home")], ["/calendar", page(home, "Calendar")], ["/platform", page(() => import("./pages/platform.tsx"), "Platform")], ["/allow/:request", page(() => import("./pages/allow.tsx"), "Allow")], ["/connect", page(() => import("./pages/connect.tsx"), "ConnectPage")], ["/autopilot", page(() => import("./pages/autopilot.tsx"), "Autopilot")], ["/clips/:id?", page(() => import("./pages/clips.tsx"), "Clips")], ["/creators/:id?", page(() => import("./pages/earn.tsx"), "Creators")], ["/store", page(() => import("./pages/earn.tsx"), "Store")], ["/videos/:id?", page(() => import("./pages/videos.tsx"), "Videos")], ["/credits", page(() => import("./pages/credits.tsx"), "CreditsPage")], ["/planner", page(studio, "Planner")], ["/carousel", page(studio, "Carousel")], ["/resize", page(studio, "Resizer")], ["/captions/:id?", page(studio, "Captions")], ["/hashtags", page(studio, "Hashtags")], ["/writer", page(studio, "Writer")], ["/popups", page(grow, "Popups")], ["/reviews", page(grow, "Reviews")], ["/giveaways", page(grow, "Giveaways")], ["/comments", page(grow, "Comments")], ["/watch", page(grow, "Watch")], ["/inbox/:id?", page(inbox, "Inbox")], ["/contacts", page(crm, "Contacts")], ["/contacts/:id", page(crm, "Contact")], ["/companies", page(crm, "Companies")], ["/companies/:id", page(crm, "Company")], ["/deals", page(crm, "Deals")], ["/tasks", page(work, "Tasks")],
  ["/campaigns", page(work, "Campaigns")], ["/campaigns/:id", page(work, "Campaign")], ["/approvals", page(work, "Approvals")], ["/social", page(social, "Social")], ["/social/:id", page(social, "Composer")], ["/email", page(email, "Email")], ["/email/:id", page(email, "EmailCampaign")], ["/ads", page(growth, "Ads")], ["/content", page(content, "Content")], ["/content/:id", page(content, "PageEditor")], ["/media", page(content, "MediaPage")],
  ["/forms", page(capture, "Forms")], ["/forms/:id", page(capture, "FormEditor")], ["/bookings", page(capture, "Bookings")], ["/links", page(capture, "Links")], ["/seo", page(growth, "Seo")], ["/analytics", page(growth, "Analytics")], ["/automations", page(auto, "Automations")], ["/automations/:id", page(auto, "Automation")], ["/assistant/:id?", page(ai, "Assistant")], ["/integrations", page(connect, "Integrations")], ["/settings/:tab?", page(settings, "Settings")], ["/developer", () => <Navigate to="/platform" replace />] as any,
];
const Two = page(settings, "TwoStep") as any;
/** Keeps one broken page from taking the whole interface down. */
class Guard extends Component<{ children: ReactNode; at: string }, { error?: Error; at: string }> {
  state = { at: this.props.at } as { error?: Error; at: string };
  static getDerivedStateFromError(error: Error) { return { error }; }
  static getDerivedStateFromProps(p: any, s: any) { return p.at !== s.at ? { at: p.at, error: undefined } : null; }
  render() { return this.state.error ? <Page title="This page could not be shown"><Fail error={this.state.error} retry={() => location.reload()} /></Page> : this.props.children; }
}
const next = (q: string) => { const n = new URLSearchParams(q).get("next") ?? ""; return /^\/(?![/\\])/.test(n) ? n : "/"; };
export function App() {
  const s = useSession(), loc = useLocation(), signed = !!s.data?.user;
  if (loc.pathname === "/connect-server" || (s.error as any)?.status === 428) return <ConnectServer />;
  if (s.isPending) return <div className="mx-auto max-w-xl p-10"><Wait /></div>;
  if (s.error && !s.data) return <div className="mx-auto max-w-xl p-10"><Fail error={s.error} retry={s.refetch} /></div>;
  return <Routes><Route path="/sign-in" element={signed ? <Navigate to={next(loc.search)} replace /> : <SignIn />} /><Route path="/sign-up" element={signed ? <Navigate to={next(loc.search)} replace /> : <SignUp />} /><Route path="/forgot-password" element={<ForgotPassword />} /><Route path="/new-password" element={<NewPassword />} /><Route path="/invite/:token" element={<Invite />} />
    <Route path="*" element={signed ? <Inside /> : <Navigate to={`/sign-in${loc.pathname === "/" ? "" : `?next=${encodeURIComponent(loc.pathname + loc.search)}`}`} replace />} /></Routes>;
}
function Inside() {
  const a = useAccount(), ws = useWs(), loc = useLocation(), list = a.data?.workspaces;
  useEffect(() => { if (list?.length && !list.some((w) => w.id === getWs())) setWs(list[0].id); }, [list]);
  if (!a.data) return <div className="mx-auto max-w-xl p-10">{a.error ? <Fail error={a.error} retry={a.refetch} /> : <Wait />}</div>;
  const must = (a.data as any).must; if (must === "confirm") return <ConfirmFirst email={a.data.user.email} onOut={() => void signOut()} />; if (must === "two_step") return <main className="grid min-h-dvh place-items-center p-4"><div className="card w-full max-w-lg p-8"><p className="mb-5 font-semibold">Everyone here needs two-step sign-in. Turn it on to go on.</p><Suspense fallback={<Wait rows={2} />}><Two on={false} /></Suspense><Btn kind="quiet" className="mt-5" onClick={() => void signOut()}>Sign out</Btn></div></main>;
  const at = list!.find((w) => w.id === ws) as any, stop = at?.hold?.level === "none" && loc.pathname !== "/platform" ? at.hold : null;
  if (!list!.length && (a.data as any).request) return <><AwaitOk status={(a.data as any).request} onOut={() => void signOut()} /><Notice list={(a.data as any).notices} /></>;
  if (!list!.length) return <><Setup /><Notice list={(a.data as any).notices} /></>;
  if (stop) return <><Held name={at.org_name} hold={stop} others={list!.filter((w) => w.id !== ws && (w as any).hold?.level !== "none")} /><Notice list={(a.data as any).notices} /></>;
  return at ? <><Workspace key={ws} /><Notice list={(a.data as any).notices} /></> : <Wait />;
}
/** What the developer of the platform wants to say. It stays until the reader closes it. */
function Notice({ list }: { list?: { id: string; body: string }[] }) {
  const n = list?.[0], read = useAct(() => post(`/account/notices/${n!.id}/read`), { refresh: ["/account"] });
  return n ? <Modal key={n.id} open onClose={() => read.mutate({})} title="Message for you" foot={<Btn kind="main" busy={read.isPending} onClick={() => read.mutate({})}>OK</Btn>}><p className="whitespace-pre-line text-lg">{n.body}</p></Modal> : null;
}
function Held({ name, hold, others }: { name: string; hold: any; others: any[] }) {
  return <main className="grid min-h-dvh place-items-center p-4"><section className="card grid w-full max-w-md justify-items-center gap-4 p-8 text-center"><Tile name="key" size={72} tone="yellow" /><h1 className="text-2xl font-extrabold">{name} is {hold.until ? "on hold" : "blocked"}</h1>{hold.until && <p className="font-semibold">Until {when(hold.until)}</p>}<p className="text-ink2">{hold.reason || "Write to the people who run this platform."}</p>{others.map((w) => <Btn key={w.id} className="w-full" onClick={() => setWs(w.id)}>Open {w.name}</Btn>)}<Btn kind="quiet" onClick={() => void signOut()}>Sign out</Btn></section></main>;
}
function Workspace() {
  const w = useWorkspace(), loc = useLocation(), go = useNavigate();
  if (w.data) setZone(w.data.timezone);
  if (!w.data) return <div className="mx-auto max-w-xl p-10">{w.error ? <Fail error={w.error} retry={w.refetch} /> : <Wait />}</div>;
  return <Shell><Guard at={loc.pathname}><Suspense fallback={<div className="mx-auto max-w-[1240px] px-6 py-6"><Wait /></div>}><Routes>{HUBS.filter((h) => h.items.length).map((h) => <Route key={h.to} path={h.to} element={<HubPage to={h.to} />} />)}{R.map(([p, C]) => <Route key={p} path={p} element={<C />} />)}<Route path="*" element={<Page title="Page not found"><Empty title="There is nothing at this address" action={<Btn onClick={() => go("/")}>Go to Home</Btn>} /></Page>} /></Routes></Suspense></Guard></Shell>;
}
