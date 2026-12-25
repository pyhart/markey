import type { Tx } from "../db/client.ts";
import { type Actor, emit, notify, usersWith } from "./http.ts";
type Handler = (tx: Tx, a: any, approved: boolean, by: Actor) => Promise<void>;
const handlers = new Map<string, Handler>();
/** Each module says what happens after a decision. It runs in the same transaction as the decision. */
export const onDecision = (kind: string, fn: Handler) => handlers.set(kind, fn);
export async function requestApproval(tx: Tx, ws: string, a: { kind: string; subjectType: string; subjectId: string; title: string; payload?: any; by?: string | null; link?: string }) {
  await tx`update approvals set status = 'expired' where subject_type = ${a.subjectType} and subject_id = ${a.subjectId} and status = 'pending'`;
  const [r] = await tx`insert into approvals (kind, subject_type, subject_id, title, payload, requested_by) values (${a.kind}, ${a.subjectType}, ${a.subjectId}, ${a.title}, ${tx.json(a.payload ?? {})}, ${a.by ?? null}) returning id`;
  await notify(tx, await usersWith(ws, "approvals.decide"), { kind: "approval", title: `Approval needed: ${a.title}`, link: a.link ?? "/approvals" });
  await emit(tx, { type: "approval.requested", subject: { type: a.subjectType, id: a.subjectId }, actor: a.by, data: { title: a.title, kind: a.kind } });
  return r.id as string;
}
export async function decide(tx: Tx, id: string, approved: boolean, by: Actor, note?: string | null) {
  const [a] = await tx`update approvals set status = ${approved ? "approved" : "rejected"}, decided_by = ${by.id}, decided_at = now(), note = ${note ?? null} where id = ${id} and status = 'pending' returning *`;
  if (!a) return null;
  await handlers.get(a.kind)?.(tx, a, approved, by);
  await notify(tx, [a.requested_by], { kind: "approval", title: `${approved ? "Approved" : "Not approved"}: ${a.title}`, body: note ?? undefined });
  await emit(tx, { type: approved ? "approval.approved" : "approval.rejected", subject: { type: a.subject_type, id: a.subject_id }, actor: by.id, data: { title: a.title, note } });
  return a;
}
