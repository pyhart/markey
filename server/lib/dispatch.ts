// Reads new events in order and fans them out: score, webhooks, notifications, automations.
import { inWorkspace, owner, type Tx } from "../db/client.ts";
import { notify, usersWith } from "./http.ts";
import { cron, enqueue, loop, queue } from "./jobs.ts";
import { safeFetch } from "./net.ts";
import { contactName } from "./people.ts";
import { decryptSecret, hmacHex } from "./vault.ts";

export type Ev = { id: number; workspace_id: string; type: string; contact_id: string | null; campaign_id: string | null; subject_type: string | null; subject_id: string | null; actor: string | null; data: any; depth: number; created_at: Date };
const listeners: ((tx: Tx, e: Ev) => Promise<void>)[] = [];
/** Modules subscribe here. A listener runs in the same transaction that marks the event as handled, so it happens once. */
export const onEvent = (fn: (tx: Tx, e: Ev) => Promise<void>) => listeners.push(fn);

export async function dispatchEvents(limit = 200) {
  const batch = (await owner`select * from events where dispatched_at is null order by id limit ${limit}`) as unknown as Ev[];
  for (const e of batch) {
    try {
      await inWorkspace(e.workspace_id, async (tx) => {
        const [mine] = await tx`update events set dispatched_at = now() where id = ${e.id} and dispatched_at is null returning id`; if (!mine) return;
        await score(tx, e);
        for (const h of await tx`select id from webhook_endpoints where enabled and (event_types = '{}' or ${e.type} = any(event_types))`) await tx`insert into webhook_deliveries (endpoint_id, event_id) values (${h.id}, ${e.id}) on conflict do nothing`;
        for (const l of listeners) await l(tx, e);
      });
    } catch (err: any) { console.error(`[events] ${e.type} #${e.id}:`, err.message); await owner`update events set dispatched_at = now(), data = data || ${owner.json({ dispatch_error: String(err.message).slice(0, 300) })} where id = ${e.id}`; }
  }
  return batch.length;
}
async function score(tx: Tx, e: Ev) {
  if (!e.contact_id) return;
  const [r] = await tx`select points, max_per_day from score_rules where event_type = ${e.type} and enabled`; if (!r) return;
  let pts = r.points;
  if (r.max_per_day) { const [d] = await tx`select coalesce(sum(points),0) as n from score_log where contact_id = ${e.contact_id} and event_type = ${e.type} and created_at > now() - interval '1 day'`; pts = Math.min(pts, r.max_per_day - Number(d.n)); if (pts <= 0) return; }
  const [c] = await tx`update contacts set score = greatest(0, score + ${pts}) where id = ${e.contact_id} returning score`; if (!c) return;
  await tx`insert into score_log (contact_id, event_type, points) values (${e.contact_id}, ${e.type}, ${pts})`;
}
onEvent(async (tx, e) => {
  if (e.type === "deal.won") { const [d] = await tx`select owner_id, title from deals where id = ${e.subject_id}`; if (d) await notify(tx, [d.owner_id], { kind: "deal", title: `Won: ${d.title}`, link: "/deals" }); }
  if (e.type === "form.submitted") { const [c] = await tx`select * from contacts where id = ${e.contact_id}`; await notify(tx, await usersWith(e.workspace_id, "growth.edit"), { kind: "form", title: `${contactName(c)} filled in ${e.data.form}`, link: e.contact_id ? `/contacts/${e.contact_id}` : "/forms" }); }
});
loop(1000, async () => { while ((await dispatchEvents()) === 200); });

export async function deliverWebhooks() {
  const due = await owner`select d.id, d.workspace_id, d.attempts, w.url, w.secret, w.id as wid, e.id as eid, e.type, e.contact_id, e.subject_type, e.subject_id, e.data, e.created_at, (select jsonb_build_object('id', c.id, 'email', c.email, 'phone', c.phone, 'first_name', c.first_name, 'last_name', c.last_name) from contacts c where c.id = e.contact_id) as contact from webhook_deliveries d join webhook_endpoints w on w.id = d.endpoint_id join events e on e.id = d.event_id where d.status = 'pending' and w.enabled and d.created_at + make_interval(secs => (power(3, d.attempts) - 1) * 10) <= now() order by d.created_at limit 50`;
  await Promise.all(due.map(async (d) => {
    const bodyText = JSON.stringify({ id: d.eid, type: d.type, contact_id: d.contact_id, contact: d.contact, subject: d.subject_type ? { type: d.subject_type, id: d.subject_id } : null, data: d.data, created_at: d.created_at }), ts = Math.floor(Date.now() / 1000);
    let status = 0, error: string | null = null;
    try { const s = await decryptSecret<string>(d.workspace_id, d.wid, d.secret); const r = await safeFetch(d.url, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", "x-event-id": String(d.eid), "x-signature": `t=${ts},v1=${hmacHex(s, `${ts}.${bodyText}`)}` }, body: bodyText, signal: AbortSignal.timeout(10_000) }); status = r.status; await r.body?.cancel(); if (status >= 300) error = `Answered ${status}`; }
    catch (e: any) { error = e.cause?.message ?? e.message; }
    const final = !error ? "delivered" : d.attempts >= 6 ? "failed" : "pending";
    await owner`update webhook_deliveries set status = ${final}, attempts = attempts + 1, response_status = ${status || null}, error = ${error} where id = ${d.id}`;
    if (final !== "pending") await owner`update webhook_endpoints set failures = ${error ? owner`failures + 1` : 0}, enabled = enabled and ${error ? owner`failures < 20` : true} where id = ${d.wid}`;
  }));
}
loop(3000, deliverWebhooks);
// Task reminders
loop(20_000, async () => {
  for (const t of await owner`select id, workspace_id, title, assignee_id from tasks where due_at <= now() and done_at is null and reminded_at is null limit 200`)
    await inWorkspace(t.workspace_id, async (tx) => { const [x] = await tx`update tasks set reminded_at = now() where id = ${t.id} and reminded_at is null returning id`; if (x) await notify(tx, [t.assignee_id], { kind: "task", title: `Due now: ${t.title}`, link: "/tasks" }); });
});
cron("cleanup", "15 3 * * *", async () => { await owner`delete from oauth_states where expires_at < now()`; await owner`delete from oauth_codes where expires_at < now()`; await owner`delete from oauth_clients o where created_at < now() - interval '2 days' and not exists (select 1 from api_keys k where k.client_id = o.id and k.revoked_at is null) and not exists (select 1 from oauth_codes c where c.client_id = o.id)`; await owner`delete from webhook_receipts where created_at < now() - interval '7 days'`; await owner`delete from web_salts where day < current_date - 1`; await owner`delete from webhook_deliveries where created_at < now() - interval '30 days'`; await owner`delete from platform_log where last_at < now() - interval '90 days'`; });
void enqueue; void queue;
