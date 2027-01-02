# Markey

Markey is a marketing platform that you run yourself. Your social posts, email, inbox, customers, videos, forms, links and results live in one place and share the same data.

"Markey" is the name of this project. You can give your own copy any name on the Developer page.

## What it does

**[See all 64 features, one by one](FEATURES.md)**

| Area | What you get |
|---|---|
| **Publish** | One post to all your accounts, calendar, month planner, best times, autopilot, carousels, captions, clips from long videos |
| **Videos** | Fixed styles such as cartoon, whiteboard, quiz, news and photo tour. AI films with your own AI account, or with credits. Videos from your own words, pictures or other videos |
| **Inbox** | Messages and comments from every channel, automatic answers, comment replies |
| **Customers** | Contacts, segments, lead scores, deals, forms, meetings, popups, reviews |
| **Email** | Campaigns, senders, tracking, unsubscribe handling |
| **Earn** | Products, payment links, discount codes, affiliates, creator campaigns, link page, giveaways |
| **Results** | Website visits, goals, search positions, ads, reports |
| **Automatic work** | Automations with waits and branches, AI helpers, approvals |
| **Connections** | API, webhooks, MCP for Claude and ChatGPT, Zapier, Make, n8n, WordPress |

Networks: Instagram, Facebook, Threads, TikTok, YouTube, LinkedIn, X, Pinterest, Reddit, Bluesky, Mastodon, Telegram, Discord and WhatsApp.

## Start

You need [Node 22.18 or newer](https://nodejs.org) and [Git](https://git-scm.com). You do not need to know anything about databases. The start command gets its own database, makes the settings, and opens the platform.

```sh
git clone https://github.com/pyhart/markey.git
cd markey
npm run up
```

| System | How |
|---|---|
| **Windows** | `npm run up`, or double-click `start.bat` |
| **Windows, always on** | [Starts with the computer by itself](docs/HOSTING.md#always-on-with-windows) |
| **Mac and Linux** | `npm run up`, or `sh start.sh` |
| **Server (VPS)** | [One line installs everything](docs/HOSTING.md#one-line-for-a-server) |
| **Android phone, with Termux** | See [Termux](docs/HOSTING.md#termux-on-an-android-phone) |

The first start takes a few minutes. Then:

1. Open http://localhost:5191 and create your account.
2. Open http://localhost:5191/platform and enter the setup code from the terminal. You are now the developer, the person who runs the platform.
3. Click **Connect** and add your first account. Bluesky and Mastodon work at once.

To stop, press Ctrl and C. To start again, run the same command. Your data stays in the folder `data`.

**Keep a copy of the file `.env` in a safe place.** It holds your keys. Without it, saved accounts cannot be read again.

You do not have to install anything else. The start command gets PostgreSQL and FFmpeg by itself. `start.bat` and `sh start.sh` also get Node when it is missing.

## Host it yourself

Markey has two parts. You can run both in one place, or each in its own place.

- **Backend (the server):** publishes posts on time, sends email, makes videos and keeps the data. It must always be on.
- **Front end (the website):** what people see. The backend can show it by itself, so a second place is optional.

### 1. Choose a place for the backend

| Place | Cost | Good to know | Steps |
|---|---|---|---|
| **Small paid server (VPS)** | A monthly fee | Best for real customers. 2 GB of memory, or 4 GB for videos | [Docker](docs/HOSTING.md#1-docker-on-a-vps) or [without Docker](docs/HOSTING.md#2-vps-without-docker) |
| **Oracle free server** | Free | Oracle can take it back when it does very little for 7 days | [Oracle](docs/HOSTING.md#a-free-server-at-oracle) |
| **Your own PC** | Free | Posts go out only while the PC is on | [Own computer](docs/HOSTING.md#your-own-computer) |
| **Raspberry Pi** | Free, if you have one | Small and quiet, so it can stay on all day. Videos are slow | [Raspberry Pi](docs/HOSTING.md#raspberry-pi) |
| **Render, Railway, Fly.io and others** | Depends on the plan | Take a plan that never sleeps | [Render and similar](docs/HOSTING.md#4-render-and-similar-services) |
| **Android phone** | Free | For trying things out | [Termux](docs/HOSTING.md#termux-on-an-android-phone) |

We have not tried Oracle, the Raspberry Pi and Termux on real devices yet. Please [open an issue](https://github.com/pyhart/markey/issues) and tell us how it went.

With your own domain and a server that has Docker, this is all you need. It gets its own https certificate:

```sh
npm run setup:prod -- marketing.example.com
docker compose --env-file .env.prod -f compose.prod.yml up -d --build
```

### 2. Choose a place for the front end

| Place | Cost | Steps |
|---|---|---|
| **Together with the backend** | Nothing extra | Nothing to do. Open the address of the backend |
| **Cloudflare Pages** | Free | [Cloudflare Pages](docs/HOSTING.md#website-on-cloudflare-pages) |
| **cPanel, Vercel, Netlify or any host for plain files** | Depends on the host | [Website apart](docs/HOSTING.md#3-website-on-one-host-server-on-another) |

### 3. Connect the two

- **Together:** they are connected already.
- **Cloudflare Pages:** open your website. Enter the address of the backend, the setup code and your site key. You can see this page at https://tugger.pages.dev. That site belongs to us, so make your own.
- **Another host:** you give the address of the backend when you build the website.

Then create your account, open the **Developer** page and enter the setup code. There you set up networks, email and payments. You do not need to edit files for that.

## Guides

| Guide | For |
|---|---|
| [Hosting](docs/HOSTING.md) | Putting it online, updates and backups |
| [Connect the networks](docs/NETWORKS.md) | The developer. Set up each network once, then everyone only clicks Connect |
| [The developer page](docs/OWNER.md) | The developer. Companies, people, holds, notices, prices, security and logs |
| [Email](docs/EMAIL.md) | Mail for the platform and mail for campaigns |
| [API and webhooks](docs/API.md) | Your own code |
| [AI apps](docs/MCP.md) | Claude, ChatGPT and other MCP apps |
| [Zapier, Make, n8n, WordPress](docs/INTEGRATIONS.md) | Linking other tools without code |
| [Videos and credits](docs/VIDEOS.md) | Video styles, AI films, prices |
| [How it is built](docs/ARCHITECTURE.md) | Developers |
| [Security](SECURITY.md) | How data is protected, and how to report a problem |
| [Help with the code](CONTRIBUTING.md) | Developers |

## What costs money

The platform itself needs only a server and a database. These services set their own prices and rules:

- **X** charges for each request to its API.
- **WhatsApp** charges for template messages.
- **Meta, TikTok, Google, LinkedIn and Pinterest** are free to use but check your app before strangers can use it. This can take days or weeks.
- **AI models and AI films** are paid for each use, unless you run a model on your own computer with Ollama.
- **Email services** often have a free start and then a monthly price.

## Words used here

- **Owner:** the person who runs this copy of the platform.
- **Workspace:** one company or one client. Workspaces never see each other.
- **Developer app:** a free registration with a network such as TikTok. It gives you a client ID and a secret.

## Licence

Markey is free software under the [GNU AGPL, version 3](LICENSE). In short:

- You may use it, also for your business, and change it.
- If you change it and let other people use it, also only over the internet, you must offer them your changed code under the same licence.

The licence text is what counts, not this summary. Parts from other projects keep their own licences. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
