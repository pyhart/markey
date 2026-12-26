import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { compress } from "hono/compress";
import { app } from "./app.ts";
import { closeAuth, migrateAuth } from "./auth.ts";
import { closeDb } from "./db/client.ts";
import { migrate } from "./db/migrate.ts";
import { env, split } from "./env.ts";
import { closeMcp } from "./lib/agent.ts";
import { watchErrors } from "./lib/log.ts";
import { closeMailers } from "./lib/mailer.ts";
import { startPlatform } from "./lib/platform.ts";
import { startTunnel, stopTunnel } from "./lib/tunnel.ts";
import { startJobs, stopJobs } from "./lib/jobs.ts";

await migrate(); await migrateAuth(); watchErrors(); await startPlatform(); await startJobs();
if (existsSync("dist")) {
  const other = split ? ` ${env.API_URL}` : "";
  app.use("/assets/*", compress(), serveStatic({ root: "dist", onFound: (_, c) => { c.header("Cache-Control", "public, max-age=31536000, immutable"); } }));
  const page = serveStatic({ root: "dist", path: "index.html", onFound: (_, c) => { c.header("Cache-Control", "no-cache"); c.header("X-Frame-Options", "DENY"); c.header("X-Content-Type-Options", "nosniff"); c.header("Referrer-Policy", "strict-origin-when-cross-origin"); c.header("Content-Security-Policy", `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob: https: http:; font-src 'self' data:; connect-src 'self'${other}; frame-src 'self'${other} blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`); } });
  app.get("/", page); app.get("*", serveStatic({ root: "dist" }), page);
}
const server = serve({ fetch: app.fetch, port: env.port, hostname: env.HOST }, (i) => { console.log(`API ready on http://localhost:${i.port}`); startTunnel(); });
let stopping = false;
const stop = async () => { if (stopping) return; stopping = true; stopTunnel(); server.close(); await stopJobs(); closeMailers(); await closeMcp(); await closeDb(); await closeAuth(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
