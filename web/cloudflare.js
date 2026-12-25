// Runs on Cloudflare Pages in front of the website. It hands requests to your server, wherever that is,
// so visitors only ever see one address. The server is chosen on the website itself, at /connect-server.
// Needs in the Pages project: a KV binding named SITE, and a secret named SITE_KEY.
const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const local = (h) => h === "localhost" || h === "127.0.0.1";
let known, until = 0;
async function server(env) {
  if (Date.now() < until) return known;
  known = (await env.SITE?.get("server", { type: "json", cacheTtl: 60 })) ?? (env.SERVER ? { url: new URL(env.SERVER).origin, key: "" } : null);
  until = Date.now() + (known ? 15_000 : 2_000); return known;
}
async function same(a, b) {
  const h = async (v) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))), [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0;
}
async function connect(req, env, here) {
  if (req.method !== "POST") return json({ connected: !!(await server(env)) });
  const b = (await req.json().catch(() => null)) ?? {}, moved = !!b.server_key;
  // A server that moved is not a browser. It shows the key it already shares with this website.
  if (!moved && req.headers.get("origin") !== here.origin) return json({ error: "Request from another site was refused" }, 403);
  if (!env.SITE || (env.SITE_KEY ?? "").length < 16) return json({ error: "This website is not ready yet. Add the KV binding SITE and the secret SITE_KEY in Cloudflare. The hosting guide shows how." }, 503);
  const old = await env.SITE.get("server", "json");
  if (moved) { if (!old?.key || !(await same(String(b.server_key), old.key))) return json({ error: "The key of the server is not right. Connect it again on the website." }, 403); }
  else if (!(await same(String(b.site_key ?? "").trim(), env.SITE_KEY))) return json({ error: "The site key is not right. You find it in your Cloudflare project." }, 403);
  let to; try { to = new URL(/^https?:\/\//i.test(b.server) ? b.server : `https://${b.server}`); } catch { return json({ error: "That is not a web address" }, 422); }
  if (to.host === here.host) return json({ error: "That is the address of this website. Enter the address of your server." }, 422);
  if (to.protocol !== "https:" && !local(to.hostname)) return json({ error: "The server needs an address that starts with https" }, 422);
  if (moved && to.origin === old.url) return json({ connected: true });
  const key = moved ? old.key : [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
  let r, out; try { r = await fetch(`${to.origin}/api/site`, { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: here.origin, key, code: moved ? "" : String(b.code ?? "").trim(), old: old?.key ?? "" }), signal: AbortSignal.timeout(15_000) }); out = await r.json(); } catch { return json({ error: "No Markey server answers at that address. Check that it runs and can be reached from the internet." }, 502); }
  if (!r.ok || !out?.connected) return json({ error: typeof out?.error === "string" ? out.error : "That address is not a Markey server" }, r.ok ? 422 : r.status);
  known = { url: to.origin, key }; until = Date.now() + 15_000; await env.SITE.put("server", JSON.stringify(known));
  return json({ connected: true, claimed: out.claimed });
}
export default {
  async fetch(req, env) {
    const here = new URL(req.url); if (here.pathname === "/_site") return connect(req, env, here);
    const s = await server(env), api = here.pathname.startsWith("/api/"), say = (error, status) => (api ? json({ error }, status) : new Response(error, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }));
    if (!s) return say("This website is not connected to a server yet", 428);
    const h = new Headers(req.headers); h.set("x-forwarded-host", here.host); h.set("x-forwarded-proto", "https"); h.delete("x-site-key"); h.delete("x-site-ip");
    if (s.key) { h.set("x-site-key", s.key); h.set("x-site-ip", req.headers.get("cf-connecting-ip") ?? ""); }
    try {
      const r = await fetch(new Request(s.url + here.pathname + here.search, { method: req.method, headers: h, body: req.body, duplex: "half", redirect: "manual" }));
      // Cloudflare's own pages for a server that is switched off, or for a tunnel without one. Markey itself answers a 502 with JSON.
      return r.status >= 520 || ((r.status === 502 || r.status === 504) && /text\/html/.test(r.headers.get("content-type") ?? "")) ? say("The server does not answer. Check that it is running.", 502) : r;
    } catch { return say("The server does not answer. Check that it is running.", 502); }
  },
};
