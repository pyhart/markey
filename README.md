# Markey

Markey is a marketing platform that you run yourself. Your social posts, email, inbox, customers, videos, forms, links and results live in one place and share the same data.

"Markey" is the name of this project. You can give your own copy any name on the Platform page.

## What it does

| Area | What you get |
|---|---|
| **Publish** | One post to all your accounts, calendar, month planner, best times, autopilot, carousels, captions, clips from long videos |
| **Videos** | Fixed styles such as cartoon, whiteboard, quiz, news and photo tour. AI films with your own AI account, or with credits |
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
| **Mac and Linux** | `npm run up` |
| **Android phone, with Termux** | See [Termux](docs/HOSTING.md#termux-on-an-android-phone) |

The first start takes a few minutes. Then:

1. Open http://localhost:5191 and create your account.
2. Open http://localhost:5191/platform and enter the setup code from the terminal. You are now the owner.
3. Click **Connect** and add your first account. Bluesky and Mastodon work at once.

To stop, press Ctrl and C. To start again, run the same command. Your data stays in the folder `data`.

**Keep a copy of the file `.env` in a safe place.** It holds your keys. Without it, saved accounts cannot be read again.

To make videos you also need [FFmpeg](https://ffmpeg.org/download.html).

## Put it online

The easiest way is one server with Docker. It gets its own https certificate.

```sh
npm run setup:prod -- marketing.example.com
docker compose --env-file .env.prod -f compose.prod.yml up -d --build
```

**The website can live on Cloudflare Pages for free.** Ours is at https://tugger.pages.dev. You enter the address of your server on the website itself, and set up everything else on its Platform page.

[The hosting guide](docs/HOSTING.md) explains every way, step by step: Docker, a plain VPS, a free server, Cloudflare Pages, cPanel, Render, and a phone with Termux.

## Guides

| Guide | For |
|---|---|
| [Hosting](docs/HOSTING.md) | Putting it online, updates and backups |
| [Connect the networks](docs/NETWORKS.md) | The owner. Set up each network once, then everyone only clicks Connect |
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
