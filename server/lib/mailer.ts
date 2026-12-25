// Hands one finished message to a provider and sorts the answer into: sent, wait and retry, this address failed, or the whole sender is broken.
import type { Conn } from "./connections.ts";
import { api, ApiError } from "./net.ts";
import { basic, bearer, checkMailHost, smtpTransport } from "./providers.ts";
export type Mail = { from: string; fromName: string; to: string; replyTo?: string | null; subject: string; html: string; text: string; messageId: string; headers: Record<string, string>; idempotencyKey: string };
export type Outcome = { kind: "sent"; providerId: string } | { kind: "retry" | "failed" | "bounced" | "broken" | "unknown"; reason: string; retryAfterMs?: number };
const pools = new Map<string, { t: any; key: string; used: number }>();
async function smtp(c: Conn) {
  const key = JSON.stringify(c.secret), cur = pools.get(c.id);
  if (cur?.key === key) { cur.used = Date.now(); return cur.t; }
  await checkMailHost(c.secret.host, Number(c.secret.port));
  // Another send may have opened the pool while we waited; a second one would never be closed.
  const now = pools.get(c.id); if (now?.key === key) { now.used = Date.now(); return now.t; } now?.t.close();
  const t = smtpTransport(c.secret, true); pools.set(c.id, { t, key, used: Date.now() }); return t;
}
export const closeMailers = () => { for (const p of pools.values()) p.t.close(); pools.clear(); };
setInterval(() => { for (const [k, p] of pools) if (Date.now() - p.used > 120_000) { p.t.close(); pools.delete(k); } }, 60_000).unref();

export async function sendMail(c: Conn, m: Mail): Promise<Outcome> {
  const from = `${m.fromName.replace(/["\r\n<>]/g, "")} <${m.from}>`, k = c.secret.key, h = { ...m.headers, "Message-ID": m.messageId };
  try {
    switch (c.provider) {
      case "smtp": case "mailbox": { const t = await smtp(c), i = await t.sendMail({ from: { name: m.fromName, address: m.from }, to: m.to, replyTo: m.replyTo || undefined, subject: m.subject, html: m.html, text: m.text, messageId: m.messageId, headers: m.headers, envelope: { from: m.from, to: m.to } }); return { kind: "sent", providerId: i.messageId ?? m.messageId }; }
      case "resend": { const r = await api("https://api.resend.com/emails", { headers: { ...bearer(k), "idempotency-key": m.idempotencyKey }, json: { from, to: [m.to], reply_to: m.replyTo || undefined, subject: m.subject, html: m.html, text: m.text, headers: h } }); return { kind: "sent", providerId: r.id }; }
      case "postmark": { const r = await api("https://api.postmarkapp.com/email", { headers: { "x-postmark-server-token": k }, json: { From: from, To: m.to, ReplyTo: m.replyTo || undefined, Subject: m.subject, HtmlBody: m.html, TextBody: m.text, MessageStream: m.headers.Precedence ? "broadcast" : "outbound", Headers: Object.entries(h).map(([Name, Value]) => ({ Name, Value })), Metadata: { id: m.idempotencyKey } } }); return { kind: "sent", providerId: r.MessageID }; }
      case "sendgrid": { await api("https://api.sendgrid.com/v3/mail/send", { headers: bearer(k), json: { personalizations: [{ to: [{ email: m.to }], custom_args: { mid: m.idempotencyKey } }], from: { email: m.from, name: m.fromName }, reply_to: m.replyTo ? { email: m.replyTo } : undefined, subject: m.subject, content: [{ type: "text/plain", value: m.text }, { type: "text/html", value: m.html }], headers: h, tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false } } } }); return { kind: "sent", providerId: m.idempotencyKey }; }
      case "mailgun": { const r = await api(`https://api.${c.secret.eu ? "eu." : ""}mailgun.net/v3/${encodeURIComponent(c.secret.domain)}/messages`, { headers: basic("api", k), form: { from, to: m.to, subject: m.subject, html: m.html, text: m.text, "h:Reply-To": m.replyTo || undefined, "v:mid": m.idempotencyKey, "o:tracking": "no", ...Object.fromEntries(Object.entries(h).map(([a, b]) => [`h:${a}`, b])) } }); return { kind: "sent", providerId: String(r.id).replace(/[<>]/g, "") }; }
    }
    return { kind: "broken", reason: "This account cannot send email" };
  } catch (e: any) { return classify(e); }
}
export function classify(e: any): Outcome {
  const reason = String(e.message ?? e).slice(0, 400);
  if (e instanceof ApiError) {
    if (e.status === 429 || e.status === 503) return { kind: "retry", reason, retryAfterMs: e.retryAfterMs };
    if (e.status === 401 || e.status === 403) return { kind: "broken", reason };
    if (e.status === 0) return /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|could not be found/.test(reason) ? { kind: "retry", reason } : /blocked/.test(reason) ? { kind: "broken", reason } : { kind: "unknown", reason };
    if (e.status >= 500) return { kind: "unknown", reason };
    if (e.body?.ErrorCode === 406) return { kind: "bounced", reason };
    return { kind: "failed", reason };
  }
  const code = e.responseCode as number | undefined, enh = String(e.response ?? "").match(/^5\d\d[ -](5\.\d{1,3}\.\d{1,3})/)?.[1];
  if (["ECONNECTION", "EDNS", "ESOCKET"].includes(e.code) && !e.command?.includes("DATA")) return { kind: "retry", reason };
  if (e.code === "EAUTH") return { kind: "broken", reason };
  if (!code) return { kind: "unknown", reason };
  if (code >= 400 && code < 500) return { kind: "retry", reason };
  if (e.command === "MAIL FROM") return { kind: "broken", reason };
  if (enh ? /^5\.1\.(1|2|3|6|10)$/.test(enh) : [550, 551, 553].includes(code) && /user unknown|no such user|unknown user|mailbox (not found|unavailable|does not exist)|invalid recipient/i.test(reason)) return { kind: "bounced", reason };
  return { kind: "failed", reason };
}
