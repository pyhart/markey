import { QueryClient, useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { DateTime } from "luxon";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { Permission } from "@shared/permissions.ts";

// ---- Workspace choice
const subs = new Set<() => void>();
let ws = localStorage.getItem("ws") ?? "";
export const getWs = () => ws;
export const setWs = (id: string) => { if (id === ws) return; ws = id; id ? localStorage.setItem("ws", id) : localStorage.removeItem("ws"); qc.clear(); subs.forEach((f) => f()); };
export const useWs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ws);

// ---- Requests
const base = String((window as any).SERVER ?? "").replace(/\/+$/, "");
/** Where the server lives. The same address as this website unless config.js says otherwise. */
export const server = base || location.origin;
export const credentials: RequestCredentials = base ? "include" : "same-origin";
export class ApiFailure extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
export async function api<T = any>(path: string, method = "GET", data?: any, signal?: AbortSignal): Promise<T> {
  const form = data instanceof FormData;
  let r: Response;
  try { r = await fetch(`${base}/api${path}`, { method, signal, credentials, headers: { ...(ws ? { "x-workspace-id": ws } : {}), ...(data !== undefined && !form ? { "content-type": "application/json" } : {}) }, body: data === undefined ? undefined : form ? data : JSON.stringify(data) }); }
  catch (e: any) { if (e.name === "AbortError") throw e; throw new ApiFailure(0, "The server cannot be reached. Check your connection."); }
  const text = await r.text(); let out: any; try { out = text ? JSON.parse(text) : null; } catch { out = text; }
  if (!r.ok) { if (r.status === 401 && !path.startsWith("/auth")) qc.invalidateQueries({ queryKey: ["session"] }); throw new ApiFailure(r.status, out?.error?.message ?? out?.error ?? out?.message ?? (r.status >= 500 ? "Something failed on the server. Try again." : "That did not work.")); }
  return out;
}
export const post = <T = any>(p: string, d: any = {}) => api<T>(p, "POST", d);
/** Address for links the browser opens itself, such as downloads and streams. */
export const direct = (path: string) => `${base}/api${path}${path.includes("?") ? "&" : "?"}workspace=${ws}`;
/** Reads a stream of server-sent events from a POST. */
export async function stream(path: string, data: any, on: (e: any) => void, signal?: AbortSignal) {
  const r = await fetch(`${base}/api${path}`, { method: "POST", signal, credentials, headers: { "content-type": "application/json", "x-workspace-id": ws }, body: JSON.stringify(data) });
  if (!r.ok || !r.body) { const e = await r.json().catch(() => ({})); throw new ApiFailure(r.status, e?.error?.message ?? e?.error ?? e?.message ?? "That did not work."); }
  const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "";
  for (;;) { const { done, value } = await rd.read(); if (done) return; buf += value; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const l = buf.slice(0, i).split("\n").filter((x) => x.startsWith("data:")).map((x) => x.slice(5).trim()).join("\n"); buf = buf.slice(i + 2); if (l) on(JSON.parse(l)); } }
}

export const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e: any) => n < 2 && (e.status === 0 || e.status >= 500) }, mutations: { onError: (e: any) => { toast.error(e.message); } } } });
/** Loads an address. The address is the cache key, so `refresh("/email")` reloads everything under it. */
export const useGet = <T = any>(path: string | null | false, o: Partial<UseQueryOptions<T, ApiFailure>> = {}) => useQuery<T, ApiFailure>({ queryKey: [path], queryFn: ({ signal }: { signal: AbortSignal }) => api<T>(path as string, "GET", undefined, signal), enabled: !!path, ...o } as any);
export const refresh = (...prefixes: string[]) => qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && prefixes.some((p) => (q.queryKey[0] as string).startsWith(p)) });
/** Runs a change, reloads what it touched and says so. */
export function useAct<V = any, R = any>(fn: (v: V) => Promise<R>, o: { refresh?: string[]; done?: string | ((r: R, v: V) => string | void); then?: (r: R, v: V) => void; fail?: (e: any) => void } = {}) {
  useQueryClient();
  return useMutation<R, any, V>({ mutationFn: fn, onSuccess: (r, v) => { if (o.refresh) refresh(...o.refresh); const m = typeof o.done === "function" ? o.done(r, v) : o.done; if (m) toast.success(m); o.then?.(r, v); }, onError: (e) => { o.fail ? o.fail(e) : toast.error(e.message); } });
}

// ---- Who is here
export type Member = { id: string; name: string; email: string; image: string | null };
export type Workspace = { id: string; name: string; timezone: string; settings: any; org_id: string; org_name: string; permissions: Permission[]; members: Member[] };
export const useSession = () => useQuery<any>({ queryKey: ["session"], queryFn: () => api("/auth/get-session"), staleTime: 60_000 });
export const useAccount = (on = true) => useGet<{ user: Member; orgs: any[]; workspaces: any[] }>(on && "/account", { staleTime: 60_000, refetchInterval: 60_000 });
export const useWorkspace = () => useGet<Workspace>("/workspace", { staleTime: 60_000 });
export const useCan = () => { const p = useWorkspace().data?.permissions; return (x: Permission) => !!p?.includes(x); };
export const useMembers = () => useWorkspace().data?.members ?? [];

// ---- Time, always in the workspace's own zone
let zone = "UTC"; export const setZone = (z: string) => { zone = z; };
export const getZone = () => zone;
export const now = () => DateTime.now().setZone(zone);
export const at = (v: string | Date) => (v instanceof Date ? DateTime.fromJSDate(v) : DateTime.fromISO(v)).setZone(zone);
export const day = (v?: string | null) => { if (!v) return ""; const d = at(v), n = now(); return d.hasSame(n, "day") ? "Today" : d.hasSame(n.plus({ days: 1 }), "day") ? "Tomorrow" : d.hasSame(n.minus({ days: 1 }), "day") ? "Yesterday" : d.toFormat(d.year === n.year ? "d LLL" : "d LLL yyyy"); };
export const time = (v?: string | null) => (v ? at(v).toFormat("HH:mm") : "");
export const when = (v?: string | null) => (v ? `${day(v)}, ${time(v)}` : "");
export const ago = (v?: string | null) => { if (!v) return ""; const s = (Date.now() - new Date(v).getTime()) / 1000; if (s < 0) return when(v); return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : s < 604800 ? `${Math.floor(s / 86400)} d` : day(v); };
export const toInput = (v?: string | null) => (v ? at(v).toFormat("yyyy-MM-dd'T'HH:mm") : "");
export const fromInput = (v: string) => (v ? DateTime.fromISO(v, { zone }).toUTC().toISO()! : null);
export const plainDate = (v?: string | null) => (v ? DateTime.fromISO(v.slice(0, 10)).toFormat("d LLL yyyy") : "");

// ---- Words and numbers
export const num = (n: any) => { const v = Number(n) || 0; return Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e4 ? `${+(v / 1e3).toFixed(1)}K` : v.toLocaleString("en", { maximumFractionDigits: 1 }); };
export const money = (n: any, currency = "USD", digits?: number) => { try { return new Intl.NumberFormat("en", { style: "currency", currency: currency || "USD", maximumFractionDigits: digits ?? (Math.abs(Number(n)) >= 100 ? 0 : 2) }).format(Number(n) || 0); } catch { return `${num(n)} ${currency}`; } };
export const pct = (a: any, b: any) => (Number(b) ? `${+((Number(a) / Number(b)) * 100).toFixed(1)}%` : "0%");
export const plural = (n: any, one: string, many = `${one}s`) => `${num(n)} ${Number(n) === 1 ? one : many}`;
export const nameOf = (c: any) => [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim() || c?.email || c?.phone || "Unknown visitor";
export const words = (s?: string | null) => { const t = String(s ?? "").replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const cx = (...a: any[]) => a.filter(Boolean).join(" ");
export const uid = () => Math.random().toString(36).slice(2, 9);
export const copy = async (t: string, said = "Copied", otherwise?: string) => { try { await navigator.clipboard.writeText(t); toast.success(said); } catch { if (otherwise) toast.success(otherwise); else toast.error("Your browser did not allow copying"); } };
export const get = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
