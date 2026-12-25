import nodemailer from "nodemailer";
import { env } from "../env.ts";
import { appName, setting, settingsVersion, type Mail } from "./platform.ts";

export const mailTransport = (m: Mail) => nodemailer.createTransport({ host: m.host, port: m.port, secure: m.secure, requireTLS: !m.secure && !/^(127\.|localhost$|mailpit$)/.test(m.host), auth: m.user ? { user: m.user, pass: m.pass } : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 } as any);
export const mailFrom = (m?: Mail) => (m ? { name: m.from_name || appName(), address: m.from_email } : env.SYSTEM_MAIL_FROM);
let made = -1, transport: ReturnType<typeof nodemailer.createTransport> | undefined;
function current() {
  if (made !== settingsVersion()) { transport?.close(); const m = setting<Mail>("mail"); transport = m ? mailTransport(m) : nodemailer.createTransport(env.SYSTEM_SMTP_URL); made = settingsVersion(); }
  return transport!;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Account mail only (sign-in, invites, resets, bookings). Marketing mail goes through a workspace sender. */
export const systemMail = (to: string, subject: string, lines: string[], button?: { label: string; url: string }) =>
  current().sendMail({
    from: mailFrom(setting<Mail>("mail")), to, subject,
    text: [...lines, button ? `${button.label}: ${button.url}` : "", appName()].filter(Boolean).join("\n\n"),
    html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#15191f;max-width:520px">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}${button ? `<p><a href="${esc(button.url)}" style="background:#0070ee;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">${esc(button.label)}</a></p>` : ""}</div>`,
  });
