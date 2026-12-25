// Email document and renderer. The editor preview and the server send use this same function.
export type EmailBlock =
  | { id: string; type: "heading"; text: string; align?: string; size?: number }
  | { id: string; type: "text"; html: string; align?: string }
  | { id: string; type: "button"; text: string; url: string; align?: string }
  | { id: string; type: "image"; src: string; alt: string; url?: string; width?: number }
  | { id: string; type: "divider" } | { id: string; type: "spacer"; height: number }
  | { id: string; type: "columns"; left: string; right: string };
export type EmailStyle = { background?: string; panel?: string; text?: string; accent?: string; font?: string; rtl?: boolean };
export const EMAIL_STYLE: Required<EmailStyle> = { background: "#eef1f4", panel: "#ffffff", text: "#1b2733", accent: "#0070ee", font: "Arial, Helvetica, sans-serif", rtl: false };
export const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const color = (v: any, d: string) => (/^#[0-9a-f]{3,8}$/i.test(v ?? "") ? v : d), al = (v: any) => (["left", "center", "right"].includes(v) ? v : "left");
const href = (u: any) => (/^(https?:|mailto:|tel:|\{\{)/i.test(String(u ?? "").trim()) ? esc(String(u).trim()) : "#");
export function renderEmail(blocks: EmailBlock[], style: EmailStyle = {}, o: { preheader?: string | null; footerHtml?: string } = {}) {
  const s = { background: color(style.background, EMAIL_STYLE.background), panel: color(style.panel, EMAIL_STYLE.panel), text: color(style.text, EMAIL_STYLE.text), accent: color(style.accent, EMAIL_STYLE.accent), font: /^[\w\s,'-]+$/.test(style.font ?? "") ? style.font! : EMAIL_STYLE.font }, dir = style.rtl ? "rtl" : "ltr", start = style.rtl ? "right" : "left";
  const row = (inner: string, pad = "8px 32px") => `<tr><td style="padding:${pad};font-family:${s.font};color:${s.text};font-size:16px;line-height:1.55">${inner}</td></tr>`, a = (x: any) => (al(x) === "left" ? start : al(x));
  const body = blocks.map((b) => {
    switch (b.type) {
      case "heading": return row(`<h1 style="margin:0;font-size:${Math.min(48, Math.max(16, b.size ?? 26))}px;line-height:1.25;text-align:${a(b.align)}">${esc(b.text)}</h1>`, "16px 32px 8px");
      case "text": return row(`<div style="text-align:${a(b.align)}">${b.html}</div>`);
      case "button": return row(`<table role="presentation" cellpadding="0" cellspacing="0" ${al(b.align) === "center" ? 'align="center"' : al(b.align) === "right" ? 'align="right"' : ""}><tr><td style="background:${s.accent};border-radius:6px"><a href="${href(b.url)}" style="display:inline-block;padding:12px 22px;font-family:${s.font};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(b.text)}</a></td></tr></table>`, "12px 32px");
      case "image": { const w = Math.min(600, Math.max(40, b.width ?? 600)), img = `<img src="${href(b.src)}" alt="${esc(b.alt)}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;margin:0 auto">`; return row(b.url ? `<a href="${href(b.url)}">${img}</a>` : img, w >= 600 ? "0" : "8px 32px"); }
      case "divider": return row(`<hr style="border:0;border-top:1px solid #d6dce2;margin:0">`, "16px 32px");
      case "spacer": return `<tr><td style="height:${Math.min(200, Math.max(4, b.height))}px;font-size:0;line-height:0">&nbsp;</td></tr>`;
      case "columns": return row(`<div style="font-size:0"><div class="col" style="display:inline-block;width:50%;min-width:240px;vertical-align:top;font-size:16px"><div style="padding:0 8px 8px 0">${b.left}</div></div><div class="col" style="display:inline-block;width:50%;min-width:240px;vertical-align:top;font-size:16px"><div style="padding:0 0 8px 8px">${b.right}</div></div></div>`);
      default: return "";
    }
  }).join("");
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><style>p{margin:0 0 12px}a{color:${s.accent}}@media(max-width:560px){.col{width:100%!important}}</style></head><body style="margin:0;padding:0;background:${s.background}">${o.preheader ? `<div style="display:none;max-height:0;overflow:hidden">${esc(o.preheader)}</div>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${s.background}"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${s.panel};border-radius:8px;overflow:hidden"><tr><td style="height:16px"></td></tr>${body}<tr><td style="height:20px"></td></tr></table>${o.footerHtml ? `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px"><tr><td style="padding:16px 32px;font-family:${s.font};font-size:13px;line-height:1.5;color:#5b6876;text-align:center">${o.footerHtml}</td></tr></table>` : ""}</td></tr></table></body></html>`;
}
export const htmlToText = (h: string) => h.replace(/<(style|head)[\s\S]*?<\/\1>/gi, "").replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => { const x = t.replace(/<[^>]+>/g, "").trim(); return x ? (x === u ? u : `${x} (${u})`) : ""; }).replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|h1|h2|li|tr|div)>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
