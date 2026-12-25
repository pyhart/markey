// Runs third party connector code in its own process. It never receives our database address or keys.
const { createRequire } = require("node:module");
const path = require("node:path");
// The connector HTTP client tries to switch off certificate checks on every call. This ignores that.
process.env = new Proxy({ ...process.env }, { set(t, k, v) { if (k === "NODE_TLS_REJECT_UNAUTHORIZED") return true; t[k] = String(v); return true; }, defineProperty(t, k, d) { return k === "NODE_TLS_REJECT_UNAUTHORIZED" ? true : Reflect.defineProperty(t, k, d); } });
// Private network addresses are refused for every socket opened here.
const dns = require("node:dns"), net = require("node:net");
const priv = new net.BlockList();
for (const [a, b] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3], ["168.63.129.16", 32]]) priv.addSubnet(a, b, "ipv4");
for (const [a, b] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]]) priv.addSubnet(a, b, "ipv6");
const allow = new Set((process.env.RUNNER_ALLOW || "").split(",").filter(Boolean));
const blocked = (ip) => { const f = net.isIP(ip); if (!f) return false; const m = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i); return m ? priv.check(m[1], "ipv4") : priv.check(ip, f === 6 ? "ipv6" : "ipv4"); };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (o && typeof o === "object" && !o.path) {
    const host = o.host || "127.0.0.1", listed = allow.has(`${host}:${o.port}`);
    if (!listed) {
      if (net.isIP(host) && blocked(host)) { process.nextTick(() => this.destroy(new Error(`${host} is a private address and was blocked`))); return this; }
      const base = o.lookup || dns.lookup;
      o.lookup = (h, opts, cb) => base(h, opts, (e, a, f) => { if (e) return cb(e); const l = Array.isArray(a) ? a.map((x) => x.address) : [a]; const bad = l.find(blocked); return bad ? cb(new Error(`${h} points to a private address and was blocked`)) : cb(null, a, f); });
    }
  }
  return connect.apply(this, args);
};
const req = createRequire(path.join(process.env.CONNECTORS_DIR, "package.json")), cache = new Map();
function load(name) {
  if (!cache.has(name)) { const m = req("@activepieces/piece-" + name), p = Object.values(m).find((e) => e && e.constructor && e.constructor.name === "Piece"); if (!p) throw new Error("No connector found in package"); cache.set(name, p); }
  return cache.get(name);
}
let seq = 0; const waiting = new Map();
const ask = (job, op, args) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); process.send({ ask: id, job, op, args }); });
const plain = (v) => { const seen = new WeakSet(); return v === undefined ? null : JSON.parse(JSON.stringify(v, (k, x) => { if (typeof x === "function") return undefined; if (Buffer.isBuffer(x)) return { base64: x.toString("base64") }; if (x && typeof x === "object") { if (seen.has(x)) return undefined; seen.add(x); } return x; })); };
function context(m, piece, writes) {
  const v = piece.getContextInfo ? piece.getContextInfo().version : undefined, old = v === undefined, a = m.auth;
  const auth = old && a ? (a.type === "SECRET_TEXT" ? a.secret_text : a.type === "CUSTOM_AUTH" ? a.props : a) : a;
  const key = (k, s) => `${s === "COLLECTION" || s === "PROJECT" ? "project" : "flow"}:${k}`;
  const url = m.publicUrl;
  return {
    executionType: "BEGIN", auth, propsValue: m.props || {}, payload: m.payload, webhookUrl: m.webhookUrl, isRepublish: false,
    store: { put: async (k, val, s) => { writes[key(k, s)] = plain(val); return val; }, get: async (k, s) => (key(k, s) in writes ? writes[key(k, s)] : ((m.store || {})[key(k, s)] ?? null)), delete: async (k, s) => { writes[key(k, s)] = null; } },
    files: { write: async ({ fileName, data }) => ask(m.id, "file", { fileName, data: Buffer.isBuffer(data) ? data.toString("base64") : Buffer.from(data).toString("base64") }) },
    connections: { get: async () => null }, server: { token: "", apiUrl: url, publicUrl: url }, serverUrl: url, project: { id: "workspace", externalId: async () => undefined },
    flows: { list: async () => ({ data: [], next: null, previous: null }), current: { id: "flow", version: { id: "1" } } }, step: { name: "step" }, tags: { add: async () => {} }, output: { update: async () => {} },
    run: { id: m.id, stop: () => {}, respond: () => {}, pause: () => { throw new Error("Use the wait or approval step instead"); }, createWaitpoint: async () => { throw new Error("Use the wait or approval step instead"); }, waitForWaitpoint: () => { throw new Error("Use the wait or approval step instead"); } },
    generateResumeUrl: () => "", setSchedule: () => {}, app: { createListeners: () => {} }, searchValue: m.search,
  };
}
const ops = {
  metadata: async (m) => plain({ ...load(m.piece).metadata() }),
  action: async (m) => { const p = load(m.piece), a = p.getAction(m.name); if (!a) throw new Error("Unknown action"); const w = {}, out = await a.run(context(m, p, w)); return { output: plain(out), writes: w }; },
  options: async (m) => { const p = load(m.piece), a = m.trigger ? p.getTrigger(m.name) : p.getAction(m.name), prop = a.props[m.prop], c = context(m, p, {}), input = { ...(m.props || {}), auth: c.auth }; return plain(prop.type === "DYNAMIC" ? { fields: await prop.props(input, c) } : await prop.options(input, c)); },
  validate: async (m) => { const p = load(m.piece), defs = Array.isArray(p.auth) ? p.auth : [p.auth], d = defs.find((x) => x && x.type === m.auth.type); if (!d || !d.validate) return { valid: true, checked: false }; const a = m.auth; const r = await d.validate({ auth: a.type === "SECRET_TEXT" ? a.secret_text : a.type === "CUSTOM_AUTH" ? a.props : a, server: { apiUrl: m.publicUrl, publicUrl: m.publicUrl, token: "" } }); return { ...plain(r), checked: true }; },
  trigger: async (m) => { const p = load(m.piece), t = p.getTrigger(m.name); if (!t) throw new Error("Unknown trigger"); const w = {}, r = await t[m.hook](context(m, p, w)); return { output: plain(r), writes: w }; },
};
process.on("message", async (m) => {
  if (m.answer) { const w = waiting.get(m.answer); waiting.delete(m.answer); if (w) m.error ? w.rej(new Error(m.error)) : w.res(m.value); return; }
  try { process.send({ id: m.id, ok: true, value: await ops[m.op](m) }); }
  catch (e) {
    const status = Number(e?.response?.status ?? e?.status ?? e?.statusCode) || undefined, body = e?.response?.body ?? e?.response?.data;
    let msg = (body && (body.message || body.error_description || body.error?.message || (typeof body.error === "string" && body.error))) || e?.message || String(e);
    for (let c = e?.cause, i = 0; c && i < 5; c = c.cause, i++) if (c.message) msg = c.message;
    if (/^\{/.test(msg)) { try { const j = JSON.parse(msg); msg = j.response?.body?.message || j.response?.body?.error?.message || j.message || msg; } catch {} }
    process.send({ id: m.id, ok: false, status, message: String(msg).slice(0, 500) });
  }
});
process.on("unhandledRejection", () => {}); process.on("uncaughtException", () => {});
