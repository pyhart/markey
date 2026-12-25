import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { cx, useCan, useGet } from "../lib.ts";
import { Net, netName } from "../bits.tsx";
import { Btn, Ico, Load, Page, State } from "../ui.tsx";
import { toast } from "sonner";
import { Connect as Dialog, signIn, straight } from "../connect.tsx";

const ORDER = ["instagram", "tiktok", "youtube", "facebook", "x", "linkedin", "pinterest", "threads", "telegram", "discord", "bluesky", "mastodon", "reddit"];
/** Large network buttons. A connected one shows its accounts, the others open their sign-in. */
export function Networks() {
  const can = useCan(), prov = useGet<any[]>("/connections/providers", { staleTime: 60_000 }), acc = useGet<any[]>("/social/accounts"), [add, setAdd] = useState<any>(null), by = useMemo(() => new Map((prov.data ?? []).map((p) => [p.id, p])), [prov.data]);
  const nets = [...ORDER].sort((a, b) => Number(ready(by.get(b))) - Number(ready(by.get(a))));
  return <><Load q={prov}>{() => <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-5">{nets.map((n) => { const p = by.get(n), mine = (acc.data ?? []).filter((a) => a.provider === n); return p && <button key={n} type="button" disabled={!can("integrations.connect")} onClick={() => (straight(p) ? void signIn(n).catch((e) => toast.error(e.message)) : setAdd(p))} className={cx("card group relative grid justify-items-center gap-3 px-3 py-6 transition hover:-translate-y-0.5", mine.length && "ring-2 ring-c1")}><Net of={n} size={64} /><span className="text-lg font-bold">{netName(n)}</span>{mine.length ? <span className="flex max-w-full items-center gap-1.5 text-sm font-bold text-brand"><Ico name="check-circle" size={16} /><span className="truncate">{mine.length > 1 ? `${mine.length} accounts` : mine[0].name}</span></span> : <span className="text-sm font-bold text-ink3 group-hover:text-brand">Connect</span>}</button>; })}</div>}</Load>{add && <Dialog p={add} onClose={() => setAdd(null)} />}</>;
}
const ready = (p: any) => !!p && (p.kind === "fields" || p.app?.ready);
export function ConnectPage() {
  const acc = useGet<any[]>("/social/accounts"), nav = useNavigate(), broken = (acc.data ?? []).filter((a) => a.status !== "connected");
  return <Page title="Social accounts" actions={!!acc.data?.length && <Btn kind="main" onClick={() => nav("/social/new")}>New post</Btn>}><Networks />{broken.length > 0 && <ul className="card mt-5 divide-y divide-line px-5">{broken.map((a) => <li key={a.id} className="flex items-center gap-3 py-3"><Net of={a.provider} size={30} /><b className="flex-1">{a.name}</b><State of={a.status} /></li>)}</ul>}{!!acc.data?.length && <Btn className="mt-5" to="/integrations">Manage accounts</Btn>}</Page>;
}
