// Reads every installed connector once and writes a static catalogue, so the API never loads connector code itself.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { CONNECTORS_DIR, runConnector, stopRunners } from "./runner.ts";
const dir = `${CONNECTORS_DIR}/node_modules/@activepieces`, out: any[] = [], clean = (p: any): any => Object.fromEntries(Object.entries(p ?? {}).map(([k, v]: any) => [k, { type: v.type, label: v.displayName, help: v.description || undefined, required: !!v.required, refreshers: v.refreshers, options: v.options?.options, defaultValue: v.defaultValue ?? undefined, properties: v.properties ? clean(v.properties) : undefined, markdown: v.type === "MARKDOWN" ? v.description : undefined }]));
const auth = (a: any) => ({ type: a.type, label: a.displayName, help: a.description || undefined, authUrl: a.authUrl, tokenUrl: a.tokenUrl, scope: a.scope, pkce: a.pkce, prompt: a.prompt, extra: a.extra, method: a.authorizationMethod, username: a.username, password: a.password, props: a.props ? clean(a.props) : undefined });
for (const d of readdirSync(dir)) {
  const id = d.replace("piece-", "");
  try {
    const m = await runConnector<any>("catalogue", { op: "metadata", piece: id });
    out.push({ id, version: JSON.parse(readFileSync(`${dir}/${d}/package.json`, "utf8")).version, name: m.displayName, description: m.description, logo: m.logoUrl, categories: m.categories ?? [], auth: (Array.isArray(m.auth) ? m.auth : [m.auth]).filter(Boolean).map(auth),
      actions: Object.values<any>(m.actions).map((a) => ({ name: a.name, label: a.displayName, help: a.description, audience: a.audience ?? "both", risk: a.classification ?? "WRITE", idempotent: a.aiMetadata?.idempotent ?? false, aiHelp: a.aiMetadata?.description, requireAuth: a.requireAuth !== false, props: clean(a.props) })),
      triggers: Object.values<any>(m.triggers).map((t) => ({ name: t.name, label: t.displayName, help: t.description, type: t.type, props: clean(t.props) })) });
  } catch (e: any) { console.log("SKIPPED", id, e.message); }
}
stopRunners();
writeFileSync(new URL("./catalogue.json", import.meta.url), JSON.stringify(out));
console.log(out.length, "connectors", out.reduce((n, p) => n + p.actions.length, 0), "actions", out.reduce((n, p) => n + p.triggers.length, 0), "triggers");
