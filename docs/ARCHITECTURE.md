# How the platform is built

One Node server, one Postgres database, one web app. Every module shares the same contacts, campaigns, events, permissions and design. Nothing here is a wrapper around another product.

## Parts

| Part | Where | What it does |
|---|---|---|
| Web app | `web/src` | React 19, Tailwind 4, Radix, TanStack Query. One design system in `ui.tsx` and `style.css` |
| API and public pages | `server/app.ts`, `server/modules` | Hono. The web app and outside programs use the same API |
| Shared rules | `shared` | Automation language, email blocks, forms, networks, permissions. Read by both sides, so the editor and the server never disagree |
| Doors for other software | `server/modules/open.ts` | API, webhooks for programs, OpenAPI, documentation page, MCP server, sign-in for AI apps. All run the actions in `server/lib/tools.ts` |
| The owner | `server/lib/platform.ts`, `server/modules/platform.ts` | Setup code, email, payments, one developer app for each network |
| One-click sign-in | `server/lib/signin.ts` | Bluesky and Mastodon register this server by themselves. Telegram works through the bot of the platform |
| Start and hosting | `scripts/up.mjs`, `scripts/website.mjs`, `web/cloudflare.js`, `deploy`, `Dockerfile` | See the [hosting guide](HOSTING.md) |
| Ready-made links | `integrations` | Zapier app and WordPress plugin |
| Background work | `server/lib/jobs.ts` | pg-boss and short loops in the same process: publishing, sending, automations, agents, audits |
| Connectors | `server/lib/providers.ts`, `publishers.ts`, `ads.ts`, `runner.ts` | Built-in providers, plus Activepieces pieces that run in a separate child process |
| AI | `server/lib/ai.ts`, `agent.ts`, `tools.ts` | Any model, routing, spending limits, tools, approvals, MCP servers |
| Videos | `shared/templates.ts`, `server/lib/draw.ts`, `film.ts`, `voice.ts`, `engines.ts`, `video.ts` | Fixed style templates. Drawn ones are made here with FFmpeg, AI films by fal.ai, Gemini or ComfyUI |
| Credits | `server/modules/credits.ts` | Packs, monthly plans, template prices, free credits. The owner of the platform sets the prices |
| Automatic posting | `server/modules/autopilot.ts`, `studio.ts`, `clips.ts` | Autopilot, month planner, carousels, resizing, captions, clips |
| Store and growth | `server/modules/earn.ts`, `grow.ts`, `server/lib/gateways.ts` | Products, orders, codes, affiliates, creators, link page, giveaways, popups, reviews, comment replies, competitor watch |

## How the main guarantees work

- **Tenant isolation.** The server signs in to Postgres as a role that cannot see any row until a workspace is set for the transaction. Row level security refuses the rest, even if a query forgets its filter. `test/01-foundation.test.ts` checks this.
- **Secrets.** Connection keys and tokens are encrypted with a separate key per workspace, which is itself locked with `MASTER_KEY`. Lose that key and stored accounts must be connected again.
- **One event history.** Every module records what happened in the same transaction as the change. Lead scores, webhooks, automations, notifications and the activity feed all read that one list, so none of them can miss an event.
- **Durable automations.** Every step is saved before the next begins. A run continues after a restart or a wait of weeks. Steps that cannot safely repeat are marked, and stop for a person instead of running twice.
- **No double posts or emails.** A post or email that was handed to a network but never confirmed is marked "Not confirmed" and is not sent again on its own.
- **Credits.** Credits are held when a video is queued, taken when it is ready and given back if it fails. Credits that end soonest are used first. A workspace that uses its own video AI pays no credits for making a film.
- **Approvals.** Email sends, posts, pages, ad changes, automation steps and AI tools use one approval list. The change runs only after a person with the right role agrees.
- **Outgoing requests.** Any address a customer types is resolved and checked first. Private networks are refused unless listed in `ALLOW_PRIVATE_HOSTS`.

## What was taken from the repositories

The code of about 100 repositories was read, not only the readme files. Notes per area, with file names, are in [research](research).

The rule was: copy or adapt only from MIT, Apache or BSD code. AGPL, GPL, LGPL, Elastic, Functional Source, Business Source and Sustainable Use code was read for behaviour only, and none of it is in this product. Most of the product was written new for this reason, and because one shared database suits it better than parts of twenty others.

| Verdict | Repositories |
|---|---|
| **Runs in the product** | Activepieces (38 connector packages, MIT) |
| **Logic adapted, with notice** | Cal.com (free time calculation, MIT) |
| **Learned from, permissive licence** | Chatwoot, LibreChat, Umami, PostHog, Shlink, YOURLS, Novu, Crawlee, Scrapy, MCP servers, mcp-ads, Payload, Medusa, Jitsu, Krayin, Rocket.Chat, Zulip, Temporal, Prefect, Airflow, Baserow, Langflow, LangChain, LlamaIndex, CrewAI, Superset, Redash |
| **Learned from, behaviour only** | Postiz, TryPost, Social0, Postbase, Mixpost, Postmill, MailQuilt, Notifuse, Plunk, listmonk, Mautic, phpList, Formbricks, Typebot, Dub, Zammad, FreeScout, Mattermost, Twenty, EspoCRM, Frappe CRM, Horilla, Odoo, n8n, Airbyte, RudderStack, Plausible, Rybbit, OpenPanel, Swetrix, Matomo, Dify, Flowise, Open WebUI, AutoGPT, OSP marketing tools |
| **Video tools, permissive or public domain** | MoneyPrinterTurbo, openshorts (without its `cloud` folder), AI-Youtube-Shorts-Generator, HyperFrames, auto-editor. Read for how they split a script into scenes, time captions and cut clips |
| **Video tools, behaviour only** | OpenMontage, MoneyPrinterV2, openshorts `cloud`. ComfyUI is only called over its web address |
| **The owner's own projects** | Clipy (look, payment code), Aurum (icons) |
| **Connects to it** | WordPress, Ghost, Ollama, and through connector packages PostHog and Plausible. Any MCP server, such as Supermetrics or Toffu. Any web address, such as ntfy, Gotify, Apprise, Metabase or Firecrawl |
| **Not used** | See below |

Not used, and why:

| Repository | Why |
|---|---|
| Papercups, OpenSupports | No commits since 2022 |
| AutoGen | Archived. Adds nothing here beyond a messages table |
| Directus, NocoDB | Their current licences forbid a competing product |
| Baileys, whatsapp-web.js, WPPConnect | Unofficial WhatsApp access. Numbers can be banned. The official WhatsApp Business API is used |
| mautic-mcp | No licence file, so all rights are reserved |
| mailchimp-mcp-server | The repository holds no code |
| Post0, Postsider | Older copies of Postiz |
| SendDock, SuiteCRM, ERPNext | Nothing the others lack |
| Strapi, Saleor | A second content system or shop, not a part |
| Supabase, Appwrite, dbt, Meltano, Snowplow | A second backend or data stack. One Postgres is enough |
| Playwright, browser-use, OpenHands | No feature needs a driven browser yet |
| awesome-mcp-servers | A list, not code |

## Accounts, approvals and costs you need

Nothing in this table can be bypassed by software. The app shows the same notes next to each connection.

| Service | What you need | Cost |
|---|---|---|
| Bluesky, Mastodon, Telegram, Discord | A password or key from the account itself | Free |
| Email by SMTP | Any mail server, and a domain with SPF, DKIM and DMARC | Your provider's price |
| Resend, SendGrid, Mailgun, Postmark, or Amazon SES through SMTP | An account and a verified domain | Usage |
| Facebook, Instagram, Threads, Messenger | A Meta app. Meta reviews it before other people's pages can connect | Free |
| WhatsApp Business | A Meta app and a business number | Per message |
| Meta Ads | A Meta app with the Marketing API | Free. Ads cost money |
| Google Ads | A developer token that Google approves, and a Google Cloud app | Free. Ads cost money |
| YouTube, Search Console | A Google Cloud app. Google verifies it for outside users | Free within limits |
| LinkedIn pages and ads | A LinkedIn app with reviewed products | Free. Ads cost money |
| TikTok | A developer app. Posts stay private until TikTok audits it | Free |
| TikTok Ads | A TikTok for Business app, reviewed | Free. Ads cost money |
| Pinterest | An app. Trial access only posts to a sandbox | Free |
| Reddit | An app, and approval for commercial use | Depends on use |
| X | A developer app | Paid |
| Claude, OpenAI, Google and other AI models | An API key | Usage. The app records the cost and can stop at a limit |
| fal.ai, Google Gemini video | An API key | Usage, charged per second of film |
| ComfyUI | The program on your own computer, with a video model and a strong graphics card | Free |
| Stripe, PayPal, Razorpay | A merchant account, checked by them | A share of each sale |
| Reading and answering Facebook comments | The same Meta app, with two more permissions that Meta reviews | Free |
| Ollama | The program on your own computer or server | Free |

LinkedIn, Meta, Google and TikTok must also be able to reach the server on an https address, set as `PUBLIC_URL`.

## Not included

- Creating new ad campaigns. Existing ones can be read, paused, started and given a new budget. LinkedIn ads can only be read.
- Microsoft and Snapchat ads, and importing Google Analytics history.
- Your own domain for short links.
- Paying affiliates and creators. The app counts what is owed, and you send the money yourself.
- Checking clip views on networks other than YouTube. You type them in.
- Unofficial scraping of any network.

## Known package warnings

`npm audit` lists warnings for the packages that read HTML (`cheerio`, `mailparser` and what they use). They describe pages built to slow a server down. Fixed versions of the inner packages do not work with `cheerio` 1.2 yet, so the app checks how deeply a page is nested before reading it (`readable` in `server/lib/net.ts`) and does not let `mailparser` turn HTML into text. Update both packages once new versions are out.
