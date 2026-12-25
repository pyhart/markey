import { useState } from "react";
import { useParams } from "react-router";
import { post, useAccount, useAct, useGet, useWs } from "../lib.ts";
import { Btn, Field, Load, Page, Pick, Tile } from "../ui.tsx";

const LEVELS = [{ value: "read", label: "Read only" }, { value: "work", label: "Read, and prepare drafts" }, { value: "all", label: "Everything I may do, also publish and send" }];
/** Another app, such as Claude or ChatGPT, asks to work with a workspace. */
export function Allow() {
  const { request = "" } = useParams(), q = useGet<any>(`/allow/${request}`), list = useAccount().data?.workspaces ?? [], now = useWs(), [ws, pick] = useState(now), [level, setLevel] = useState("work"), send = useAct((allow: boolean) => post(`/allow/${request}`, allow ? { allow, workspace_id: ws, level } : { allow }), { then: (r) => { location.href = r.url; } });
  return <Page title="Connect an app"><Load q={q}>{(d) => <div className="card mx-auto grid max-w-md gap-5 p-8"><div className="grid justify-items-center gap-4 text-center"><Tile name="key" size={72} tone="yellow" /><h2 className="text-2xl font-extrabold">{d.name} wants to connect</h2><p className="text-ink2">You go back to <b>{d.host}</b></p></div>
    <Field label="Workspace"><Pick options={list.map((w: any) => ({ value: w.id, label: w.name }))} value={ws} onText={pick} /></Field><Field label="What it may do" hint="You can stop it at any time in Settings, API"><Pick options={LEVELS} value={level} onText={setLevel} /></Field>
    <div className="flex gap-2"><Btn kind="main" busy={send.isPending} disabled={!ws} onClick={() => send.mutate(true)}>Allow</Btn><Btn disabled={send.isPending} onClick={() => send.mutate(false)}>Cancel</Btn></div></div>}</Load></Page>;
}
