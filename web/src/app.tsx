import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { getWs, setWs, setZone, useAccount, useSession, useWorkspace, useWs } from "./lib.ts";
import { HubPage, HUBS } from "./hubs.tsx";
import { Shell } from "./shell.tsx";
import { Btn, Empty, Fail, Page, Wait } from "./ui.tsx";
import { ConnectServer, ForgotPassword, Invite, NewPassword, Setup, SignIn, SignUp } from "./pages/access.tsx";

const page = (load: () => Promise<any>, name: string) => lazy(async () => ({ default: (await load())[name] }));
const home = () => import("./pages/home.tsx"), crm = () => import("./pages/crm.tsx"), social = () => import("./pages/social.tsx"), email = () => import("./pages/email.tsx"), inbox = () => import("./pages/inbox.tsx"), auto = () => import("./pages/automations.tsx"), capture = () => import("./pages/capture.tsx"), growth = () => import("./pages/growth.tsx"), content = () => import("./pages/content.tsx"), work = () => import("./pages/work.tsx"), connect = () => import("./pages/integrations.tsx"), settings = () => import("./pages/settings.tsx"), ai = () => import("./pages/assistant.tsx"), studio = () => import("./pages/studio.tsx"), grow = () => import("./pages/grow.tsx");
const R: [string, ReturnType<typeof page>][] = [
  ["/", page(home, "Home")], ["/calendar", page(home, "Calendar")], ["/platform", page(() => import("./pages/platform.tsx"), "Platform")], ["/allow/:request", page(() => import("./pages/allow.tsx"), "Allow")], ["/connect", page(() => import("./pages/connect.tsx"), "ConnectPage")], ["/autopilot", page(() => import("./pages/autopilot.tsx"), "Autopilot")], ["/clips/:id?", page(() => import("./pages/clips.tsx"), "Clips")], ["/creators/:id?", page(() => import("./pages/earn.tsx"), "Creators")], ["/store", page(() => import("./pages/earn.tsx"), "Store")], ["/videos/:id?", page(() => import("./pages/videos.tsx"), "Videos")], ["/credits", page(() => import("./pages/credits.tsx"), "CreditsPage")], ["/planner", page(studio, "Planner")], ["/carousel", page(studio, "Carousel")], ["/resize", page(studio, "Resizer")], ["/captions/:id?", page(studio, "Captions")], ["/hashtags", page(studio, "Hashtags")], ["/writer", page(studio, "Writer")], ["/popups", page(grow, "Popups")], ["/reviews", page(grow, "Reviews")], ["/giveaways", page(grow, "Giveaways")], ["/comments", page(grow, "Comments")], ["/watch", page(grow, "Watch")], ["/inbox/:id?", page(inbox, "Inbox")], ["/contacts", page(crm, "Contacts")], ["/contacts/:id", page(crm, "Contact")], ["/companies", page(crm, "Companies")], ["/companies/:id", page(crm, "Company")], ["/deals", page(crm, "Deals")], ["/tasks", page(work, "Tasks")],
  ["/campaigns", page(work, "Campaigns")], ["/campaigns/:id", page(work, "Campaign")], ["/approvals", page(work, "Approvals")], ["/social", page(social, "Social")], ["/social/:id", page(social, "Composer")], ["/email", page(email, "Email")], ["/email/:id", page(email, "EmailCampaign")], ["/ads", page(growth, "Ads")], ["/content", page(content, "Content")], ["/content/:id", page(content, "PageEditor")], ["/media", page(content, "MediaPage")],
  ["/forms", page(capture, "Forms")], ["/forms/:id", page(capture, "FormEditor")], ["/bookings", page(capture, "Bookings")], ["/links", page(capture, "Links")], ["/seo", page(growth, "Seo")], ["/analytics", page(growth, "Analytics")], ["/automations", page(auto, "Automations")], ["/automations/:id", page(auto, "Automation")], ["/assistant/:id?", page(ai, "Assistant")], ["/integrations", page(connect, "Integrations")], ["/settings/:tab?", page(settings, "Settings")],
];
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
  const a = useAccount(), ws = useWs(), list = a.data?.workspaces;
  useEffect(() => { if (list?.length && !list.some((w) => w.id === getWs())) setWs(list[0].id); }, [list]);
  if (!a.data) return <div className="mx-auto max-w-xl p-10">{a.error ? <Fail error={a.error} retry={a.refetch} /> : <Wait />}</div>;
  if (!list!.length) return <Setup />;
  return ws && list!.some((w) => w.id === ws) ? <Workspace key={ws} /> : <Wait />;
}
function Workspace() {
  const w = useWorkspace(), loc = useLocation(), go = useNavigate();
  if (w.data) setZone(w.data.timezone);
  if (!w.data) return <div className="mx-auto max-w-xl p-10">{w.error ? <Fail error={w.error} retry={w.refetch} /> : <Wait />}</div>;
  return <Shell><Guard at={loc.pathname}><Suspense fallback={<div className="mx-auto max-w-[1240px] px-6 py-6"><Wait /></div>}><Routes>{HUBS.filter((h) => h.items.length).map((h) => <Route key={h.to} path={h.to} element={<HubPage to={h.to} />} />)}{R.map(([p, C]) => <Route key={p} path={p} element={<C />} />)}<Route path="*" element={<Page title="Page not found"><Empty title="There is nothing at this address" action={<Btn onClick={() => go("/")}>Go to Home</Btn>} /></Page>} /></Routes></Suspense></Guard></Shell>;
}
