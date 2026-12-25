// Writes .env.prod for Docker with fresh random keys. Never overwrites an existing file.
// npm run setup:prod -- marketing.example.com
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
const domain = process.argv[2]; if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain ?? "")) { console.error("Give your domain, such as: npm run setup:prod -- marketing.example.com"); process.exit(1); }
if (existsSync(".env.prod")) { console.error(".env.prod already exists and was left as it is."); process.exit(1); }
const hex = (n) => randomBytes(n).toString("hex"), code = hex(5);
writeFileSync(".env.prod", `# Keep a copy of this file in a safe place. Without MASTER_KEY saved accounts cannot be read.
DOMAIN=${domain}
DB_OWNER_PASSWORD=${hex(16)}
DB_APP_PASSWORD=${hex(16)}
MASTER_KEY=${randomBytes(32).toString("base64")}
AUTH_SECRET=${hex(32)}
SETUP_CODE=${code}
APP_NAME=Marketing platform
# Email. You can also set it on the Platform page after you sign in.
SYSTEM_SMTP_URL=
SYSTEM_MAIL_FROM=
`, { mode: 0o600 });
console.log(`Created .env.prod. Your setup code is ${code}`);
