// Writes THIRD_PARTY_NOTICES.md from the packages that are installed. Run it again after changing packages.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const groups = new Map(), seen = new Set(), missing = [];
for (const root of [".", "connectors"]) {
  if (!existsSync(`${root}/package-lock.json`)) continue;
  for (const [path, v] of Object.entries(JSON.parse(readFileSync(`${root}/package-lock.json`, "utf8")).packages)) {
    const dir = `${root}/${path}`; if (!path || v.dev || !existsSync(`${dir}/package.json`)) continue;
    const p = JSON.parse(readFileSync(`${dir}/package.json`, "utf8")), id = `${p.name}@${p.version}`; if (seen.has(id)) continue; seen.add(id);
    const licence = typeof p.license === "string" ? p.license : p.license?.type ?? p.licenses?.map?.((x) => x.type).join(" OR ") ?? "";
    const text = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts|json)$/.test(f)).map((f) => { try { return readFileSync(`${dir}/${f}`, "utf8").trim(); } catch { return ""; } }).filter(Boolean).join("\n\n");
    const set = p.name.startsWith("@activepieces/") ? "MIT, see Connectors above" : ""; if (!licence && !text && !set) missing.push(id);
    const key = (text || `${licence || set}. The package does not include a licence file.`).replace(/\r/g, ""); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(`${id} (${licence || set || "see text"})`);
  }
}
const own = readFileSync("scripts/notices-own.md", "utf8");
writeFileSync("THIRD_PARTY_NOTICES.md", `${own.trim()}\n\n## Packages\n\n${[...groups].sort((a, b) => a[1][0].localeCompare(b[1][0])).map(([text, ids]) => `${ids.sort().map((x) => `- ${x}`).join("\n")}\n\n\`\`\`text\n${text.replaceAll("```", "'''")}\n\`\`\``).join("\n\n")}\n`);
console.log(`${seen.size} packages, ${groups.size} licence texts${missing.length ? `. No licence found: ${missing.join(", ")}` : ""}`);
