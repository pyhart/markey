// Zapier app. Triggers arrive the moment something happens. Actions call the same API as everything else.
const base = (b) => String(b.authData.server || "").trim().replace(/\/+$/, "");
const call = async (z, b, method, path, body, params) => (await z.request({ method, url: `${base(b)}/api/v1${path}`, body, params })).data;
const run = (name, clean = (d) => d) => (z, b) => call(z, b, "POST", `/${name}`, clean(Object.fromEntries(Object.entries(b.inputData).filter(([, v]) => v !== "" && v != null))));

const authentication = {
  type: "custom", connectionLabel: "{{workspace__name}}",
  fields: [
    { key: "server", label: "Address of your platform", required: true, placeholder: "https://marketing.example.com", helpText: "The address of the server, without anything after it." },
    { key: "key", label: "API key", type: "password", required: true, helpText: "Create one in Settings, API and webhooks. It needs the right to manage integrations for triggers." },
  ],
  test: async (z, b) => call(z, b, "GET", "/me"),
};
const addKey = (req, z, b) => { if (b.authData && b.authData.key) req.headers.Authorization = `Bearer ${b.authData.key}`; return req; };
const explain = (res, z) => { if (res.status >= 400) { const m = (res.data && res.data.error) || `The platform answered ${res.status}`; if (res.status === 401) throw new z.errors.Error(m, "AuthenticationError", 401); throw new z.errors.Error(m, "RequestError", res.status); } return res; };

const contact = { id: "8d5e8a7a-0000-4000-8000-000000000001", email: "ana@example.com", phone: "+15550100", first_name: "Ana", last_name: "Silva" };
const trigger = (key, type, noun, label, description, data) => ({
  key, noun, display: { label, description },
  operation: {
    type: "hook", inputFields: [],
    performSubscribe: (z, b) => call(z, b, "POST", "/hooks", { url: b.targetUrl, events: [type] }),
    performUnsubscribe: (z, b) => call(z, b, "DELETE", `/hooks/${b.subscribeData.id}`),
    perform: (z, b) => [b.cleanedRequest],
    performList: (z, b) => call(z, b, "GET", "/events", undefined, { type, limit: 3, sample: 1 }),
    sample: { id: 1, type, contact_id: contact.id, contact, data, created_at: "2026-01-01T09:00:00.000Z" },
  },
});
const triggers = Object.fromEntries([
  trigger("new_contact", "contact.created", "Contact", "New Contact", "Triggers when a contact is added.", { source: "form" }),
  trigger("form_filled", "form.submitted", "Form answer", "Form Filled In", "Triggers when someone fills in a form.", { form: "Contact us", answers: { message: "Hello" } }),
  trigger("meeting_booked", "booking.created", "Meeting", "Meeting Booked", "Triggers when someone books a meeting.", { name: "Intro call", starts_at: "2026-01-02T10:00:00.000Z" }),
  trigger("new_message", "message.received", "Message", "New Message", "Triggers when a message arrives in the inbox.", { channel: "instagram", text: "Is this in stock?" }),
  trigger("new_sale", "order.paid", "Sale", "New Sale", "Triggers when a product is sold.", { product: "Guide", amount: 19, currency: "USD" }),
  trigger("new_review", "review.received", "Review", "New Review", "Triggers when a review arrives.", { rating: 5, text: "Great", name: "Ana" }),
  trigger("post_published", "post.published", "Post", "Post Published", "Triggers when a social post is live.", { text: "Hello" }),
  trigger("deal_won", "deal.won", "Deal", "Deal Won", "Triggers when a deal is won.", { title: "Website", amount: 900 }),
  trigger("video_ready", "video.ready", "Video", "Video Ready", "Triggers when a video is finished.", { name: "Summer sale" }),
].map((t) => [t.key, t]));
// Fills the list of accounts. People never see it as a trigger.
triggers.accounts = { key: "accounts", noun: "Account", display: { label: "Accounts", description: "Triggers to fill the list of connected accounts.", hidden: true }, operation: { perform: async (z, b) => (await call(z, b, "POST", "/list_accounts", {})).accounts.map((a) => ({ id: a.id, name: `${a.name} (${a.provider})` })) } };

const text = (key, label, o = {}) => ({ key, label, type: "string", ...o }), action = (key, name, noun, label, description, inputFields, sample, clean) => ({ key, noun, display: { label, description }, operation: { inputFields, perform: run(name, clean), sample } });
const id = "8d5e8a7a-0000-4000-8000-000000000002";
const creates = Object.fromEntries([
  action("publish_post", "publish_post", "Post", "Publish Post", "Publishes one post on every account you choose, now or later.", [
    { key: "text", label: "Text", type: "text", required: true }, { key: "account_ids", label: "Accounts", list: true, required: true, dynamic: "accounts.id.name" },
    { key: "media_urls", label: "Pictures or video", list: true, type: "string", helpText: "Public web addresses of the files." }, text("link", "Link"), { key: "at", label: "Publish at", type: "datetime", helpText: "Leave it empty to publish now." },
  ], { id, status: "scheduled" }),
  action("save_contact", "save_contact", "Contact", "Create or Update Contact", "Adds a contact, or updates the one with the same email or phone.", [text("email", "Email"), text("phone", "Phone"), text("first_name", "First name"), text("last_name", "Last name"), text("job_title", "Job title"), text("city", "City"), text("country", "Country"), { key: "tags", label: "Tags", list: true, type: "string" }], { id }),
  action("create_deal", "create_deal", "Deal", "Create Deal", "Adds a deal to the pipeline.", [text("title", "Title", { required: true }), { key: "amount", label: "Amount", type: "number" }, text("currency", "Currency", { helpText: "Three letters, such as USD." }), text("contact_id", "Contact ID")], { id }),
  action("create_task", "create_task", "Task", "Create Task", "Adds a task for the team.", [text("title", "Title", { required: true }), { key: "notes", label: "Notes", type: "text" }, { key: "due_at", label: "Due", type: "datetime" }], { id }),
  action("create_link", "create_link", "Link", "Create Short Link", "Makes a short link that counts its clicks.", [text("url", "Address", { required: true }), text("title", "Name")], { id, url: "https://marketing.example.com/s/ab12" }),
  action("make_video", "make_video", "Video", "Make Video", "Makes a video from a template. Uses credits.", [text("template", "Template", { required: true, helpText: "The id of a template, such as did-you-know." }), { key: "about", label: "What it is about", type: "text", required: true }, text("name", "Name")], { id, status: "queued" }),
].map((a) => [a.key, a]));
const searches = { find_contact: { key: "find_contact", noun: "Contact", display: { label: "Find Contact", description: "Finds a contact by name, email or phone." }, operation: { inputFields: [text("query", "Name, email or phone", { required: true })], perform: async (z, b) => { const r = await call(z, b, "POST", "/find_contacts", { query: b.inputData.query }); return Array.isArray(r) ? r : r.contacts || r.people || []; }, sample: { id, name: "Ana Silva", email: "ana@example.com" } } } };

module.exports = { version: require("./package.json").version, platformVersion: require("./package.json").dependencies["zapier-platform-core"], authentication, beforeRequest: [addKey], afterResponse: [explain], triggers, creates, searches };
