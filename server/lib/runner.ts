// Pool of sandboxed connector processes. One job per child at a time; a child is replaced after 200 jobs, on timeout, or when the workspace changes.
import { type ChildProcess, fork } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env, publicUrl } from "../env.ts";
import { ApiError } from "./net.ts";

export const CONNECTORS_DIR = fileURLToPath(new URL("../../connectors", import.meta.url));
export type Job = { op: "metadata" | "action" | "options" | "validate" | "trigger"; piece: string; name?: string; prop?: string; trigger?: boolean; hook?: "onEnable" | "onDisable" | "run" | "test"; auth?: any; props?: any; store?: any; payload?: any; webhookUrl?: string; search?: string };
type Child = { p: ChildProcess; jobs: number; ws: string; busy: boolean };
const MAX = 3, pool: Child[] = [], line: (() => void)[] = [];
let seq = 0;
const allow = env.NODE_ENV === "test" ? (process.env.RUNNER_ALLOW ?? "") : "";
function spawn(ws: string): Child {
  const p = fork(fileURLToPath(new URL("./runner-child.cjs", import.meta.url)), [], { execArgv: ["--max-old-space-size=512"], env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, CONNECTORS_DIR, RUNNER_ALLOW: allow } as any, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const c = { p, jobs: 0, ws, busy: false };
  p.on("exit", () => { const i = pool.indexOf(c); if (i >= 0) pool.splice(i, 1); line.shift()?.(); });
  pool.push(c); return c;
}
const kill = (c: Child) => { const i = pool.indexOf(c); if (i >= 0) pool.splice(i, 1); c.p.kill(); };
async function take(ws: string): Promise<Child> {
  for (;;) {
    let c = pool.find((x) => !x.busy && x.ws === ws);
    if (!c) { const idle = pool.find((x) => !x.busy); if (idle) kill(idle); if (pool.length < MAX) c = spawn(ws); }
    if (c) { c.busy = true; return c; }
    await new Promise<void>((r) => line.push(r));
  }
}
export const connectorsInstalled = () => existsSync(`${CONNECTORS_DIR}/node_modules/@activepieces`);
export async function runConnector<T = any>(ws: string, job: Job, o: { timeoutMs?: number; onFile?: (f: { fileName: string; data: string }) => Promise<string> } = {}): Promise<T> {
  if (!/^[a-z0-9-]+$/.test(job.piece)) throw new Error("Unknown connector");
  const c = await take(ws), id = `j${++seq}`;
  try {
    return await new Promise<T>((resolve, reject) => {
      // A timeout or a lost process does not tell us whether the write happened, so it is never marked retryable.
      const done = (f: () => void) => { clearTimeout(t); c.p.off("message", onMsg); c.p.off("exit", onExit); f(); };
      const t = setTimeout(() => { done(() => reject(new ApiError(`${job.piece} did not answer in time`, 0, false, undefined, { unknown: true }))); kill(c); }, o.timeoutMs ?? 60_000);
      const onExit = () => done(() => reject(new ApiError(`${job.piece} stopped unexpectedly`, 0, false, undefined, { unknown: true })));
      const onMsg = async (m: any) => {
        if (m.ask && m.job === id) { try { c.p.send({ answer: m.ask, value: o.onFile ? await o.onFile(m.args) : null }); } catch (e: any) { c.p.send({ answer: m.ask, error: e.message }); } return; }
        if (m.id !== id) return;
        done(() => (m.ok ? resolve(m.value) : reject(new ApiError(m.message, m.status ?? 0, m.status === 429))));
      };
      c.p.on("message", onMsg); c.p.on("exit", onExit);
      c.p.send({ ...job, id, publicUrl: `${publicUrl}/` });
    });
  } finally { c.busy = false; if (++c.jobs >= 200) kill(c); line.shift()?.(); }
}
export const stopRunners = () => { for (const c of [...pool]) kill(c); };
