// Builds only the website, for hosting it somewhere else than the server.
// npm run website -- https://api.example.com
import { execFileSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
let api; try { api = new URL(process.argv[2]).origin; } catch { console.error("Give the address of your server, such as: npm run website -- https://api.example.com"); process.exit(1); }
execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", "dist-website", "--emptyOutDir"], { stdio: "inherit" });
const out = (f, s) => writeFileSync(`dist-website/${f}`, s);
out("config.js", `window.SERVER = ${JSON.stringify(api)};\n`);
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
