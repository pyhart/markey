// Builds only the website, for hosting it somewhere else than the server.
// npm run website -- https://api.example.com   for any host, the browser talks to that server
// npm run website                              for Cloudflare Pages, the server is chosen on the website itself
import { execFileSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { SERVER_FILES, SERVER_FOLDERS } from "../shared/paths.mjs";
let api = ""; try { if (process.argv[2]) api = new URL(process.argv[2]).origin; } catch { console.error("Give the address of your server, such as: npm run website -- https://api.example.com"); process.exit(1); }
execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", "dist-website", "--emptyOutDir"], { stdio: "inherit" });
const out = (f, s) => writeFileSync(`dist-website/${f}`, s);
out("config.js", `window.SERVER = ${JSON.stringify(api)};\n`);
if (!api) {
  copyFileSync("web/cloudflare.js", "dist-website/_worker.js");
  // Only these addresses wake the program. Everything else is a plain file, which is free and fast.
  out("_routes.json", JSON.stringify({ version: 1, include: ["/_site", ...SERVER_FILES, ...SERVER_FOLDERS.map((x) => `/${x}/*`)], exclude: [] }, null, 2) + "\n");
  out("_headers", "/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob: https: http:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
  console.log("\nReady for Cloudflare Pages: the folder dist-website."); process.exit(0);
}
// Every host needs one rule: an address without a file shows index.html.
out(".htaccess", `<IfModule mod_rewrite.c>
RewriteEngine On
RewriteBase /
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^ index.html [L]
</IfModule>
<IfModule mod_headers.c>
Header set X-Frame-Options "DENY"
Header set X-Content-Type-Options "nosniff"
<FilesMatch "^(index\\.html|config\\.js)$">
Header set Cache-Control "no-cache"
</FilesMatch>
</IfModule>
`);
copyFileSync("dist-website/index.html", "dist-website/404.html"); // GitHub Pages
out("_redirects", "/* /index.html 200\n");
out("_headers", "/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n/config.js\n  Cache-Control: no-cache\n");
out("vercel.json", JSON.stringify({ rewrites: [{ source: "/(.*)", destination: "/index.html" }], headers: [{ source: "/(.*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] }] }, null, 2) + "\n");
console.log(`\nReady. Upload everything inside dist-website, also the hidden file .htaccess. It talks to ${api}.`);
