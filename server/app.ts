import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { bodyLimit } from "hono/body-limit";
import { auth } from "./auth.ts";
import { cors } from "hono/cors";
import { env, origins, split } from "./env.ts";
import { ip } from "./lib/http.ts";
import { again } from "./lib/log.ts";
import { ApiError } from "./lib/net.ts";
import { modules, publicModules } from "./modules/index.ts";

export const app = new Hono();
// Only used when the website lives on another host than this server.
app.use("/api/*", async (c, next) => (!split || c.req.path.startsWith("/api/v1") ? next() : cors({ origin: env.APP_URL, credentials: true, allowHeaders: ["content-type", "x-workspace-id"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 600 })(c, next)));
const headers = { split: secureHeaders({ crossOriginResourcePolicy: "cross-origin" }), one: secureHeaders({ crossOriginResourcePolicy: "same-origin" }) };
app.use("/api/*", (c, next) => (split ? headers.split : headers.one)(c, next));
app.use("*", bodyLimit({ maxSize: 110 * 1024 * 1024 }));
// Cookie requests that change something must come from our own page.
app.use("/api/*", async (c, next) => {
  const o = c.req.header("origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && c.req.header("cookie") && o && !origins().includes(o)) return c.json({ error: "Request from another site was refused" }, 403);
  await next();
});
app.on(["GET", "POST"], "/api/auth/*", async (c) => { const h = new Headers(c.req.raw.headers); h.set("x-client-ip", ip(c) ?? "127.0.0.1"); const r = await auth.handler(new Request(c.req.raw, { headers: h })); if (r.status === 401 && c.req.path.endsWith("/sign-in/email")) void again("account", "account.wrong_password", { ip: ip(c) }); return r; });
for (const [path, m] of publicModules) app.route(path, m as any);
for (const [path, m] of modules) app.route(`/api${path}`, m as any);
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
app.get("/health", (c) => c.json({ ok: true }));
app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((e: any, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  if (e instanceof ApiError) return c.json({ error: e.message }, 502);
  if (e.code === "23505") return c.json({ error: "That already exists" }, 409);
  if (e.code === "23503") return c.json({ error: "Something this refers to does not exist, or is still in use" }, 409);
  if (e.code === "23514" || e.code === "22P02") return c.json({ error: "One of the values is not valid" }, 422);
  console.error(`[api] ${c.req.method} ${c.req.path}`, e);
  return c.json({ error: "Something failed on our side. Try again." }, 500);
});
