import { PgBoss } from "pg-boss";
import { env, pgUrl } from "../env.ts";
export const boss = new PgBoss({ connectionString: pgUrl, schema: "jobs", max: 6 });
boss.on("error", (e: any) => console.error("[jobs]", e.message));
type Opts = { retryLimit?: number; retryDelay?: number; expireInSeconds?: number; concurrency?: number };
const queues: { name: string; opts: Opts; fn: (data: any) => Promise<void> }[] = [], crons: { name: string; cron: string; fn: () => Promise<void> }[] = [];
export const queue = (name: string, opts: Opts, fn: (data: any) => Promise<void>) => queues.push({ name, opts, fn });
export const cron = (name: string, expr: string, fn: () => Promise<void>) => crons.push({ name, cron: expr, fn });
let started = false;
export const enqueue = async (name: string, data: object = {}, o: { startAfter?: number | Date; singletonKey?: string } = {}) => { if (started) await boss.send(name, data, o as any); };

const loops: { every: number; fn: () => Promise<void> }[] = [], timers: NodeJS.Timeout[] = [];
/** Short polling loop. State lives in Postgres, so a restart picks up exactly where it stopped. */
export const loop = (every: number, fn: () => Promise<void>) => loops.push({ every, fn });
export async function startJobs() {
  await boss.start(); started = true;
  for (const q of queues) {
    await boss.createQueue(q.name, { retryLimit: q.opts.retryLimit ?? 3, retryDelay: q.opts.retryDelay ?? 20, retryBackoff: true, expireInSeconds: q.opts.expireInSeconds ?? 600 });
    for (let i = 0; i < (q.opts.concurrency ?? 1); i++) await boss.work(q.name, { pollingIntervalSeconds: 1 }, async ([job]: any) => q.fn(job.data));
  }
  for (const c of crons) { const n = `cron-${c.name}`; await boss.createQueue(n, { retryLimit: 0 }); await boss.schedule(n, c.cron); await boss.work(n, async () => c.fn()); }
  for (const l of loops) { let busy = false; timers.push(setInterval(async () => { if (busy) return; busy = true; try { await l.fn(); } catch (e: any) { console.error("[loop]", e.message); } finally { busy = false; } }, l.every)); }
}
export async function stopJobs() { timers.forEach(clearInterval); if (started) { started = false; await boss.stop({ graceful: true, timeout: 5000 }); } }
/** Runs every loop once. Tests use it to move time forward without waiting. */
export const tick = async () => { for (const l of loops) await l.fn(); };
