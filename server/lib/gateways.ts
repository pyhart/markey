// Taking payments with the workspace's own Stripe, PayPal or Razorpay account. From Clipy. The payment company is always asked directly whether an order was paid, so nothing a visitor or a message says is trusted.
import { api, ApiError } from "./net.ts";
export const GATEWAYS: Record<string, { name: string; url: string; fields: { key: string; label: string; secret: boolean; hint?: string }[] }> = {
  stripe: { name: "Stripe", url: "https://dashboard.stripe.com/apikeys", fields: [{ key: "key", label: "Secret key", secret: true, hint: "Starts with sk_ or rk_" }] },
  paypal: { name: "PayPal", url: "https://developer.paypal.com/dashboard/applications", fields: [{ key: "id", label: "Client ID", secret: false }, { key: "key", label: "Secret", secret: true }] },
  razorpay: { name: "Razorpay", url: "https://dashboard.razorpay.com/app/keys", fields: [{ key: "id", label: "Key ID", secret: false }, { key: "key", label: "Key secret", secret: true }] },
};
/** All of these have two decimals, so cents work the same way everywhere. */
export const CURRENCIES = ["USD", "EUR", "GBP", "AED", "SAR", "INR", "CAD", "AUD", "SGD", "ZAR", "BRL", "MXN"];
export type Gate = { kind: string; test: boolean; id?: string; key: string };
export type Order = { id: string; name: string; cents: number; currency: string; email: string; back: string; cancel: string };
const basic = (a: string, b: string) => ({ authorization: `Basic ${Buffer.from(`${a}:${b}`).toString("base64")}` }), dollars = (c: number) => (c / 100).toFixed(2);
const PP = (g: Gate) => (g.test ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com"), ppAuth = async (g: Gate) => ({ authorization: `Bearer ${(await api(`${PP(g)}/v1/oauth2/token`, { headers: basic(g.id!, g.key), form: { grant_type: "client_credentials" } })).access_token}` });
/** Refuses wrong keys before they are saved, and says whether they are test keys. */
export async function checkGate(g: Gate): Promise<boolean> {
  if (g.kind === "stripe") { if (!/^(sk|rk)_/.test(g.key)) throw new ApiError("Use the secret key. It starts with sk_ or rk_", 422, false); await api("https://api.stripe.com/v1/checkout/sessions", { headers: { authorization: `Bearer ${g.key}` }, query: { limit: 1 } }); return g.key.includes("_test_"); }
  if (g.kind === "razorpay") { await api("https://api.razorpay.com/v1/payment_links", { headers: basic(g.id!, g.key), query: { count: 1 } }); return g.id!.includes("_test_"); }
  try { await ppAuth({ ...g, test: false }); return false; } catch { await ppAuth({ ...g, test: true }); return true; }
}
export async function startPay(g: Gate, o: Order): Promise<{ url: string; reference: string }> {
  if (g.kind === "stripe") { const s = await api("https://api.stripe.com/v1/checkout/sessions", { headers: { authorization: `Bearer ${g.key}`, "idempotency-key": o.id }, form: { mode: "payment", client_reference_id: o.id, customer_email: o.email, success_url: o.back, cancel_url: o.cancel, "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": o.currency.toLowerCase(), "line_items[0][price_data][unit_amount]": String(o.cents), "line_items[0][price_data][product_data][name]": o.name.slice(0, 200) } }); return { url: s.url, reference: s.id }; }
  if (g.kind === "razorpay") { const s = await api("https://api.razorpay.com/v1/payment_links", { headers: basic(g.id!, g.key), json: { amount: o.cents, currency: o.currency, reference_id: o.id.slice(0, 40), description: o.name.slice(0, 200), customer: { email: o.email }, notify: { sms: false, email: false }, callback_url: o.back, callback_method: "get" } }); return { url: s.short_url, reference: s.id }; }
  const s = await api(`${PP(g)}/v2/checkout/orders`, { headers: { ...(await ppAuth(g)), "paypal-request-id": o.id }, json: { intent: "CAPTURE", purchase_units: [{ custom_id: o.id, description: o.name.slice(0, 120), amount: { currency_code: o.currency, value: dollars(o.cents) } }], payment_source: { paypal: { experience_context: { user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING", return_url: o.back, cancel_url: o.cancel } } } } });
  return { url: s.links?.find((l: any) => ["payer-action", "approve"].includes(l.rel))?.href, reference: s.id };
}
/** What was really paid, or null while nothing was. PayPal money is taken here, once the buyer agreed. */
export async function paid(g: Gate, reference: string): Promise<{ order: string; cents: number; currency: string } | null> {
  if (g.kind === "stripe") { const s = await api(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(reference)}`, { headers: { authorization: `Bearer ${g.key}` } }); return s.payment_status === "paid" ? { order: s.client_reference_id, cents: s.amount_total, currency: String(s.currency).toUpperCase() } : null; }
  if (g.kind === "razorpay") { const s = await api(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(reference)}`, { headers: basic(g.id!, g.key) }); return s.status === "paid" ? { order: s.reference_id, cents: s.amount_paid, currency: s.currency } : null; }
  const auth = await ppAuth(g), url = `${PP(g)}/v2/checkout/orders/${encodeURIComponent(reference)}`; let s = await api(url, { headers: auth });
  if (s.status === "APPROVED") { try { await api(`${url}/capture`, { headers: { ...auth, "paypal-request-id": `take-${reference}` }, json: {} }); } catch (e: any) { if (!/ALREADY_CAPTURED/.test(JSON.stringify(e.body ?? ""))) throw e; } s = await api(url, { headers: auth }); }
  const u = s.purchase_units?.[0], k = u?.payments?.captures?.find((x: any) => x.status === "COMPLETED"); return k ? { order: k.custom_id ?? u.custom_id, cents: Math.round(Number(k.amount.value) * 100), currency: k.amount.currency_code } : null;
}
