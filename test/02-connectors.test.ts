import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as secureServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
process.env.RUNNER_ALLOW = "127.0.0.1:58998,127.0.0.1:58997";
const { runConnector, stopRunners } = await import("../server/lib/runner.ts");
let seen: any = null;
const srv = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { seen = { url: q.url, method: q.method, auth: q.headers.authorization, body: b }; r.setHeader("content-type", "application/json"); q.url!.includes("fail") ? (r.statusCode = 422, r.end('{"message":"title is required"}')) : r.end(JSON.stringify({ id: 7, title: { rendered: "Hi" }, status: "draft" })); }); }).listen(58998, "127.0.0.1");
after(() => { stopRunners(); srv.close(); });
const auth = (url: string) => ({ type: "CUSTOM_AUTH", props: { username: "u", password: "p", website_url: url } });
test("a real connector makes a real call and returns its result", async () => {
  const m = await runConnector<any>("w", { op: "metadata", piece: "wordpress" });
  assert.ok(m.actions.create_post, Object.keys(m.actions).join());
  const r = await runConnector<any>("w", { op: "action", piece: "wordpress", name: "create_post", auth: auth("http://127.0.0.1:58998"), props: { title: "Hi", content: "Body", status: "draft" } });
  assert.equal(seen.method, "POST"); assert.match(seen.auth, /^Basic /); assert.ok(r.output);
});
test("provider errors keep their status and message", async () => {
  await assert.rejects(runConnector("w", { op: "action", piece: "wordpress", name: "create_post", auth: auth("http://127.0.0.1:58998/fail"), props: { title: "Hi", content: "x" } }), (e: any) => e.status === 422 && /title is required/.test(e.message));
});
test("connectors cannot reach private addresses", async () => {
  for (const u of ["http://127.0.0.1:55460", "http://localhost:55460", "http://169.254.169.254"]) await assert.rejects(runConnector("w", { op: "action", piece: "wordpress", name: "create_post", auth: auth(u), props: { title: "Hi", content: "x" } }), /private address/, u);
});
test("connectors cannot switch off certificate checks", async () => {
  // The call above already ran their client, which tries to. A self-signed host must still be refused by the same child.
  const dir = mkdtempSync(join(tmpdir(), "cert-")), key = join(dir, "k.pem"), cert = join(dir, "c.pem"); let reached = false;
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=test", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  const tls = secureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_q, r) => { reached = true; r.end("{}"); }); await new Promise<void>((ok) => tls.listen(58997, "127.0.0.1", ok));
  try { await assert.rejects(runConnector("w", { op: "action", piece: "wordpress", name: "create_post", auth: auth("https://127.0.0.1:58997"), props: { title: "Hi", content: "x" } }), /self.signed|certificate/i); assert.equal(reached, false); } finally { tls.close(); rmSync(dir, { recursive: true, force: true }); }
});
test("connector names and hints read cleanly, and unknown API addresses say so", async () => {
  const { CATALOGUE } = await import("../server/modules/connections.ts"), { app } = await import("../server/app.ts"); assert.ok(CATALOGUE.length > 30); JSON.stringify(CATALOGUE, (k, v) => { if (["label", "help", "aiHelp"].includes(k) && typeof v === "string") assert.ok(!v.includes("\u2014"), v); return v; });
  assert.equal((await app.request("/api/nothing-here")).status, 404);
});
