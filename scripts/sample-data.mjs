// Creates a local account with sample data, to look around the app. Works on this computer only.
// The login is written to data/local-login.txt, which git ignores.
import { randomBytes } from "node:crypto"; import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const B = process.env.APP_URL ?? "http://localhost:5190", FILE = "data/local-login.txt", timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (!["localhost", "127.0.0.1"].includes(new URL(B).hostname)) throw new Error("Sample data is only for a local copy");
const had = existsSync(FILE) ? readFileSync(FILE, "utf8") : "", line = (k) => had.match(new RegExp(`^${k}:\\s*(\\S+)`, "m"))?.[1];
const email = line("Email") ?? `demo-${randomBytes(2).toString("hex")}@example.test`, password = line("Password") ?? randomBytes(6).toString("hex");
const r = await fetch(B + `/api/auth/sign-${had ? "in" : "up"}/email`, { method: "POST", headers: { "content-type": "application/json", origin: B }, body: JSON.stringify({ name: "Demo Owner", email, password }) }); if (!r.ok) throw new Error(`Sign ${had ? "in" : "up"} failed: ${r.status} ${await r.text()}`);
const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "); let ws;
const call = async (m, p, j) => { const x = await fetch(B + "/api" + p, { method: m, headers: { "content-type": "application/json", cookie, origin: B, ...(ws ? { "x-workspace-id": ws } : {}) }, body: j === undefined ? undefined : JSON.stringify(j) }), t = await x.text(); if (!x.ok) throw new Error(`${m} ${p}: ${x.status} ${t.slice(0, 300)}`); return JSON.parse(t); };
const P = (p, j) => call("POST", p, j), day = (d, h = 10) => { const x = new Date(Date.now() + d * 864e5); x.setHours(h, 0, 0, 0); return x.toISOString(); };
/** The store and growth tools. Only fills what is still empty, so it is safe to run again. */
async function more() {
  const store = await call("GET", "/store");
  if (!store.products.length) { await P("/store/products", { name: "Home barista guide", description: "Forty pages on grinding, water and milk.", price_cents: 1900, currency: "USD", live: true }); await P("/store/products", { name: "Latte art class", description: "Two hours at the roastery, for one person.", price_cents: 4500, currency: "USD", live: true }); }
  if (!store.bio.length) await P("/store/bio", { slug: `harbour-${randomBytes(2).toString("hex")}`, title: "Harbour Coffee", about: "Small batch roaster on the quay.", links: [{ label: "Subscribe", url: "https://harbour.test/subscribe" }, { label: "Visit us", url: "https://harbour.test/visit" }], show_products: true, live: true });
  const deals = await call("GET", "/grow/deals"); if (!deals.coupons.length) await P("/grow/coupons", { code: "WINTER", percent: 15, live: true }); if (!deals.affiliates.length) await P("/grow/affiliates", { name: "Mei Chen", email: "mei.chen@example.test", percent: 20, code: "MEI", invite: false });
  if (!(await call("GET", "/creators")).campaigns.length) await P("/creators", { title: "Winter blend clips", brief: "Show the first pour. Say what you taste.", networks: ["tiktok", "instagram", "youtube"], currency: "USD", rate_cents: 200, budget_cents: 50000, max_payout_cents: 5000, min_views: 1000 });
  if (!(await call("GET", "/grow/giveaways")).length) await P("/grow/giveaways", { title: "Win a year of coffee", prize: "One bag every month for a year", rules: "Open to adults. We email the winner.", ends_at: day(14), winners: 1, bonus: 3 });
  const pop = await call("GET", "/grow/popups"); if (!pop.popups.length && pop.sites.length) await P("/grow/popups", { site_id: pop.sites[0].id, name: "Newsletter", kind: "box", title: "15% off your first bag", text: "Join our list.", action: "email", button: "Get my code", thanks: "Thank you. Use WINTER at checkout.", show_when: "delay", after: 5, pages: "", again_days: 7, live: false });
}
if (had) { ws = (await call("GET", "/account")).workspaces[0].id; await more(); console.log("The new areas now have sample data."); process.exit(0); }
ws = (await P("/account/orgs", { name: "Harbour Coffee", workspace: "Harbour Coffee", timezone })).workspaceId;
await call("PATCH", "/workspace", { settings: { legal_name: "Harbour Coffee Trading", postal_address: "12 Quay Road\nSeaport" } });
const cos = []; for (const [name, domain] of [["Bluewater Hotels", "bluewater.test"], ["Atlas Offices", "atlas.test"], ["Marina Gym", "marinagym.test"]]) cos.push(await P("/companies", { name, domain }));
const names = ["Lina Haddad", "Omar Khalil", "Priya Nair", "Tom Becker", "Ana Silva", "Yusuf Demir", "Grace Okafor", "Kenji Mori", "Sofia Rossi", "Daniel Craig-Smith", "Mei Chen", "Hassan Ali"]; const cs = [];
for (const [i, n] of names.entries()) cs.push(await P("/contacts", { first_name: n.split(" ")[0], last_name: n.split(" ").slice(1).join(" "), email: `${n.toLowerCase().replace(/[^a-z]/g, ".")}@example.test`, phone: i % 3 ? null : `+97150123450${i % 10}`, city: ["Dubai", "Sharjah", "Berlin"][i % 3], company_id: cos[i % 4]?.id, tags: i % 2 ? ["wholesale"] : ["newsletter", "vip"], consent: i !== 4, stage: ["lead", "lead", "customer"][i % 3] }));
const list = await P("/audiences/lists", { name: "Newsletter" }); await P("/contacts/bulk", { ids: cs.map((c) => c.id), action: "add_to_list", value: list.id });
const camp = await P("/campaigns", { name: "New year subscriptions", goal_type: "clicks", goal_target: 200, starts_on: day(-3).slice(0, 10), ends_on: day(20).slice(0, 10) });
const { pipelineId, stages } = await call("GET", "/deals"); for (const [i, t] of ["Lobby coffee bar", "Office beans, monthly", "Gym smoothie counter", "Staff kitchen machines"].entries()) await P("/deals", { title: t, amount: 4000 + i * 3500, currency: "AED", pipeline_id: pipelineId, stage_id: stages[i % 3].id, contact_id: cs[i].id, company_id: cos[i % 3].id });
await P("/tasks", { title: "Call Bluewater about the lobby bar", due_at: day(0, 16), contact_id: cs[0].id }); await P("/tasks", { title: "Photograph the winter blend", due_at: day(-1) });
const smtp = await P("/connections/fields/smtp", { values: { host: "127.0.0.1", port: 51060, insecure: true } });
const sender = await P("/email/senders", { connection_id: smtp.id, from_name: "Harbour Coffee", from_email: "hello@harbour.test", per_minute: 600 });
const link = await P("/links", { target_url: "https://harbour.test/subscribe", slug: "winter", title: "Winter subscription", campaign_id: camp.id });
const mail = await P("/email/campaigns", { name: "January letter", subject: "A new roast for the new year", preheader: "Out on Monday", campaign_id: camp.id, sender_id: sender.id, audience: { all: true }, blocks: [{ id: "h", type: "heading", text: "The winter blend is here" }, { id: "t", type: "text", html: "<p>Hello {{first_name|there}}, our new roast is ready.</p>" }, { id: "b", type: "button", text: "Subscribe", url: link.url }] }); await P(`/email/campaigns/${mail.id}/send`, {});
for (const b of ["Our winter blend lands on Monday. Notes of orange and cocoa.", "Behind the counter: how we dial in a new roast", "Two weeks left to start a new year subscription"]) await P("/social/posts", { body: b, campaign_id: camp.id, targets: [] });
const f = await P("/forms", { name: "Wholesale enquiry", mode: "page", campaign_id: camp.id }); await call("PATCH", `/forms/${f.id}`, { status: "live" });
await P("/bookings/types", { name: "Tasting visit", minutes: 30, notice_hours: 1, days_ahead: 21, timezone: timezone, hours: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, [["09:00", "17:00"]]])), location: "12 Quay Road", questions: [] });
const site = await P("/sites", { name: "Harbour site", domain: new URL(B).host }); await call("PATCH", `/sites/${site.id}`, { chat_enabled: true, chat: { title: "Harbour Coffee", greeting: "Hi, how can we help?" } });
const art = await P("/content", { kind: "article", title: "How to store coffee beans", html: "<h2>Keep air out</h2><p>Use a closed jar.</p>", campaign_id: camp.id }); await P(`/content/${art.id}/publish`, {});
await P("/content", { kind: "landing", title: "Winter subscription", campaign_id: camp.id, body: { sections: [{ id: "s1", type: "hero", title: "Fresh coffee, every month", text: "Roasted on Monday, at your door by Thursday.", button: "Start", url: "#form" }, { id: "s2", type: "points", title: "How it works", items: [{ title: "Pick a roast", text: "Light, medium or dark." }, { title: "Choose how often", text: "Weekly or monthly." }, { title: "Stop any time", text: "No contract." }] }, { id: "s3", type: "form", title: "Ask us", form: f.public_id }] } });
await more();
mkdirSync("data", { recursive: true }); writeFileSync(FILE, `Address:  ${B}\nEmail:    ${email}\nPassword: ${password}\n`);
console.log(`Ready. The login is in ${FILE}`);
