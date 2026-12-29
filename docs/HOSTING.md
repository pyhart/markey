# Hosting guide

## Choose your way

| Way | Good for | Skill | Everything works |
|---|---|---|---|
| [1. Docker on a VPS](#1-docker-on-a-vps) | Most people | Easy | Yes |
| [2. VPS without Docker](#2-vps-without-docker) | You already have a server | Medium | Yes |
| [3. Website and server apart](#3-website-on-one-host-server-on-another) | The website on cPanel, Vercel, Netlify or Cloudflare | Medium | Yes |
| [Website on Cloudflare Pages](#website-on-cloudflare-pages) | A free website that finds its server by itself | Easy | Yes, with a server from another row |
| [A free server at Oracle](#a-free-server-at-oracle) | No monthly cost | Medium | Yes, but read the limits there |
| [4. Render and similar](#4-render-and-similar-services) | No server care | Easy | Yes |
| [5. All on cPanel](#5-everything-on-cpanel) | Small tests only | Medium | No, see the list there |
| [Your own computer](#your-own-computer) | Trying it out, or one person | Very easy | Networks that need https need a tunnel |
| [Raspberry Pi](#raspberry-pi) | A small computer at home that stays on | Medium | Not tested on a real one yet |
| [Termux](#termux-on-an-android-phone) | An Android phone | Easy | Not tested on a real phone yet |

For real use you need:

- a domain name, such as `marketing.example.com`. Cloudflare Pages and Oracle below show ways without one
- 2 GB of memory. Take 4 GB if you make videos
- https. Instagram, Facebook and TikTok refuse to work without it

The platform has three parts:

1. **Database:** PostgreSQL 17.
2. **Server:** a Node program that must always run. It publishes posts at the right time, sends email and makes videos.
3. **Website:** plain files. The server can show them too, so you do not need a second host.

## 1. Docker on a VPS

Any VPS with Ubuntu or Debian works.

1. At your domain company, add an **A record** for `marketing.example.com` that points to the address of your VPS.
2. Connect to the VPS and install Docker. Follow [the Docker guide](https://docs.docker.com/engine/install/).
3. Get the code and make your settings:

   ```sh
   git clone https://github.com/pyhart/markey.git
   cd markey
   docker run --rm -v "$PWD":/app -w /app node:22-slim node scripts/env-prod.mjs marketing.example.com
   ```

   This writes `.env.prod` and shows your **setup code**. Copy both to a safe place.
4. Start it:

   ```sh
   docker compose --env-file .env.prod -f compose.prod.yml up -d --build
   ```

5. Open `https://marketing.example.com` and create your account.
6. Open `https://marketing.example.com/platform` and enter the setup code. You are now the developer, the person who runs the platform.
7. On that page, set up **Email**, then **Networks**.

If something is wrong, look at the log:

```sh
docker compose --env-file .env.prod -f compose.prod.yml logs app --tail 100
```

## One line for a server

For a new VPS with Ubuntu or Debian. Point your domain to the server first. Then sign in as root and run this with your own domain:

```sh
curl -fsSL https://raw.githubusercontent.com/pyhart/markey/main/install.sh | sh -s -- marketing.example.com
```

It installs Git, Node, PostgreSQL, FFmpeg and Caddy, makes https, and starts Markey now and each time the server starts. At the end it shows your **setup code**. If nginx or Apache is already there, it leaves them alone and tells you what to do.

Markey is in `/opt/markey`. Run the same line again to update. To look at what it says: `journalctl -u markey -f`.

## 2. VPS without Docker

These commands are for Ubuntu.

1. Install Node 22, PostgreSQL 17, FFmpeg and nginx. For Node use [NodeSource](https://github.com/nodesource/distributions), for PostgreSQL use [its own packages](https://www.postgresql.org/download/linux/ubuntu/).

   ```sh
   sudo apt install -y nodejs postgresql-17 ffmpeg nginx fonts-dejavu-core
   ```

2. Make the database. Choose two different long passwords with letters and numbers.

   ```sh
   sudo -u postgres psql -c "create role owner login createrole password 'PASSWORD_ONE'"
   sudo -u postgres createdb -O owner marketing
   ```

   The platform creates the second user, `app_rls`, by itself.
3. Get the code:

   ```sh
   sudo useradd -r -m -d /opt/markey markey
   sudo -u markey git clone https://github.com/pyhart/markey.git /opt/markey/app
   cd /opt/markey/app
   sudo -u markey npm ci
   sudo -u markey npm ci --prefix connectors
   sudo -u markey npm run build
   sudo -u markey cp .env.example .env
   ```

4. Fill in `.env`. Every line has a note.
5. Copy `deploy/markey.service` to `/etc/systemd/system/`. Change `WorkingDirectory` to `/opt/markey/app`. Start it:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now markey
   ```

6. Copy `deploy/nginx.conf` to `/etc/nginx/sites-available/markey` and change the name in it. Then:

   ```sh
   sudo ln -s /etc/nginx/sites-available/markey /etc/nginx/sites-enabled/
   sudo nginx -t
   sudo systemctl reload nginx
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d marketing.example.com
   ```

7. The setup code is in the log: `sudo journalctl -u markey | grep code`. Open `/platform` and enter it.

## 3. Website on one host, server on another

The website can live on cPanel, Vercel, Netlify, Cloudflare Pages, GitHub Pages or any host for plain files. The server runs on a VPS or on Render.

On Cloudflare Pages there is an easier way, see [below](#website-on-cloudflare-pages).

**Use one domain for both**, such as `app.example.com` for the website and `api.example.com` for the server. Some browsers block the sign-in when the two domains have nothing in common.

### The server

Follow way 1, 2 or 4 with these settings:

```ini
APP_URL=https://app.example.com
API_URL=https://api.example.com
```

With Docker, put these in `.env.prod`:

```ini
DOMAIN=app.example.com
SERVER_DOMAIN=api.example.com
API_URL=https://api.example.com
```

### The website

1. On your own computer, run:

   ```sh
   npm ci
   npm run website -- https://api.example.com
   ```

2. Upload everything **inside** the new folder `dist-website`:
   - **cPanel:** File Manager, open the folder of the domain, Upload. Turn on "Show hidden files" and check that `.htaccess` is there too.
   - **Netlify:** drag the folder onto the page for a new site.
   - **Vercel:** run `npx vercel deploy --prod` inside the folder.
3. Open `https://app.example.com`.

Did the server move? Change its address in `config.js` on the website. You do not need to build again.

Links for your customers, such as forms, short links and pages, use the server's address.

## Website on Cloudflare Pages

Cloudflare Pages shows the website for free. It hands all other requests to your server. Visitors only see one address, so the sign-in works in every browser. You choose the server on the website itself, and you can change it at any time without building again.

Cloudflare Pages cannot run the server. The server needs a program that is always on and a PostgreSQL database.

### Make the website

You need a free Cloudflare account and your own copy (fork) of this repository on GitHub.

1. In the Cloudflare dashboard, open **Workers & Pages** and create a **Pages** project from a GitHub repository. Choose your copy.
2. Fill in:

   | Field | Value |
   |---|---|
   | Project name | Your choice, such as `my-markey`. The page shows the address you will get. If somebody has the name already, Cloudflare adds letters to it |
   | Production branch | `main` |
   | Build command | `npm run website` |
   | Build output directory | `dist-website` |
   | Environment variable | `NODE_VERSION` with the value `22.20.0` |

3. Click **Save and Deploy**. From now on, each push to `main` updates the website by itself.

**Without GitHub** you can send the files from your own computer:

```sh
npm ci
npm run website
npx wrangler login
npx wrangler pages project create my-markey --production-branch main
npx wrangler pages deploy dist-website --project-name my-markey --branch main
```

Both ways need two settings. Open the project in the Cloudflare dashboard and go to **Settings**:

1. Under **Bindings**, add a **KV namespace**. Make a new one. The variable name must be `SITE`.
2. Under **Variables and Secrets**, add a **secret** with the name `SITE_KEY`. Make up a long password of at least 16 characters. It stops strangers from connecting your website to their server.
3. Publish once more, so the settings are used. Under **Deployments**, choose **Retry deployment**. Without GitHub, run the last command again.

### Connect the server

1. Start a server with any other way in this guide. It needs an https address.
2. Open your website. It asks for three things:
   - **Server address**, such as `https://server.example.com`
   - **Setup code**, which the server prints when it starts
   - **Site key**, the `SITE_KEY` from above
3. Create your account and enter the setup code on the Developer page. You are now the developer, the person who runs the platform. Set up networks, email and payments there.

The server now uses the address of your website everywhere, also as the return address for the networks. Leave `APP_URL` as it is.

- **The server moved?** Open `/connect-server` on the website and enter the new address and the site key.
- **The platform is already set up?** Open the server at its own address. Under **Developer, General**, click **Make a connection code** and use it instead of the setup code.

### Publish only after all tests pass

You only need this when you did not connect GitHub in Cloudflare. This repository can publish the website itself. In your copy on GitHub, open **Settings, Secrets and variables, Actions** and add:

| Kind | Name | Value |
|---|---|---|
| Variable | `CLOUDFLARE_PROJECT` | The name of your Pages project |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | In the Cloudflare dashboard, on the page of your account |
| Secret | `CLOUDFLARE_API_TOKEN` | A token from [your Cloudflare profile](https://dash.cloudflare.com/profile/api-tokens) with the permission **Account, Cloudflare Pages, Edit** |

Each push to `main` is tested first. Only when all tests pass, the website is published.

## A free server at Oracle

Oracle gives away a small server that is big enough for this platform: 2 processors, 12 GB of memory and 200 GB of disk ([Oracle's own list](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)). **We have not tried this on a real Oracle server yet.** Our tests build the program for this kind of processor.

Know the limits first:

- **Oracle may take back a server that does too little.** That is when processor, network and memory all stay under 20% for 7 days. A small platform can fall under this rule. Make backups and keep them somewhere else.
- Oracle can change the free offer at any time.
- For real customers, a small paid server is safer.

Steps:

1. Make an account at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/).
2. Create an instance. Image: **Ubuntu**. Shape: **Ampere, VM.Standard.A1.Flex**, with 1 processor and 6 GB of memory. Save the SSH key it gives you.
3. In the network of the instance, open its **Security List** and add ingress rules for TCP ports **80** and **443** from `0.0.0.0/0`.
4. Connect with SSH. Ubuntu at Oracle has its own firewall, so open the ports there as well:

   ```sh
   sudo iptables -I INPUT 1 -p tcp -m multiport --dports 80,443 -j ACCEPT
   sudo netfilter-persistent save
   ```

5. Follow [way 1](#1-docker-on-a-vps). Do you have no domain? Then use the address of the server with dashes and `.sslip.io` behind it. For `203.0.113.7` that is `203-0-113-7.sslip.io`. It costs nothing and works with https.
6. Connect it to your [website on Cloudflare Pages](#connect-the-server) if you have one.

## 4. Render and similar services

**Render:** this repository has a `render.yaml`. In Render choose New, then Blueprint, then this repository. Render asks for these values:

| Name | Value |
|---|---|
| `APP_URL` | The address of your service, such as `https://markey.onrender.com` |
| `DATABASE_APP_URL` | The internal database address, with the user changed to `app_rls` and a new long password that you make up |
| `MASTER_KEY` | Run `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and paste the result |

Find `SETUP_CODE` under Environment when the service runs.

**Railway, Fly.io, Coolify, Dokku, DigitalOcean and others:** they can all build the `Dockerfile`. Add a PostgreSQL database, set the values from `.env.example`, and keep the folder `/app/data` on a disk that stays. Use `/health` as the health check.

**A database from Neon, Supabase or another company** works too:

- Use the **direct** address, not the one with "pooler" in it.
- Add `?sslmode=require` to the end of both addresses.
- On a small plan, set `DB_MAX=5`.

Choose a plan that never sleeps. A sleeping server does not publish your posts.

## 5. Everything on cPanel

This is possible when your cPanel has **Setup Node.js App** with Node 22.18 or newer. Know the limits first:

- cPanel stops the program when nobody visits. Scheduled posts then go out late. The cron job in step 7 helps, but it is no guarantee.
- FFmpeg is often missing. Then videos cannot be made.
- The PostgreSQL in cPanel is often old. Use a database from Neon or Supabase, see above.

For real work, use way 3: the website on cPanel, the server on a small VPS.

1. In **Setup Node.js App**, create an application. Choose Node 22, mode Production, and `server.cjs` as the startup file.
2. Build on your own computer with `npm ci` and `npm run build`. Upload the project with the `dist` folder, but without `node_modules`, `data` and `.env`.
3. In cPanel, click **Run NPM Install**.
4. In the Terminal of cPanel, go to the project and run `npm ci --omit=dev --prefix connectors`.
5. Add the values from `.env.example` under Environment variables. Set `APP_URL` to your https address.
6. Click **Restart**. Open your address, create your account, then open `/platform`. Set `SETUP_CODE` yourself in step 5, so you do not have to search for it in a log.
7. Under **Cron Jobs**, add one that runs every minute:

   ```sh
   curl -fsS https://marketing.example.com/health > /dev/null
   ```

## Your own computer

Works on Windows, Mac and Linux. You need Node 22.18 or newer.

```sh
npm run up
```

The command does everything:

1. It installs the packages.
2. It writes your settings with new random keys to `.env`.
3. It uses PostgreSQL 17 or newer when you have it. If not, it downloads a private copy into the folder `data`. Nothing else on your computer changes.
4. It builds the website and starts.

Only your own computer can open it. Posts are published only while it runs.

### Updates by themselves

Put `AUTO_UPDATE=1` in `.env` and start again. Every two minutes `npm run up` looks for a new version, builds it, and restarts with it. If the new version cannot be built, the old one keeps running. Your own changes to the code are never overwritten.

## Always on with Windows

For a Windows computer that stays on. Open PowerShell as administrator in the folder of the platform and run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\always-on.ps1
```

The platform now starts with Windows, also when nobody signs in, and starts again after a crash. The first start takes a few minutes. Read what it says, with the setup code and the public address, in `data\markey.log`. Turn off sleep in the power settings of Windows.

To give it a [public address](#give-it-a-public-address) this way, put `TUNNEL=cloudflared` in `.env` and run the command again. The program is fetched for you.

Node, PostgreSQL and FFmpeg are fetched for you when they are missing. They are kept in the folder `data`.

To stop it and undo this, add `-Remove` to the command. Your data stays.

### Give it a public address

Instagram, Facebook and TikTok need https. A tunnel gives your computer a public address without changes to your router. One free way is [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), with a domain that you manage at Cloudflare:

1. Make a tunnel that sends `marketing.example.com` to `http://localhost:5191`.
2. In `.env`, set `APP_URL=https://marketing.example.com`.
3. Start the platform again.

**No domain?** With a [website on Cloudflare Pages](#website-on-cloudflare-pages) you do not need one. Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), add this line to `.env` and start the platform again:

```sh
TUNNEL=cloudflared
```

If the command is not found, write the full path of the program instead. The platform now opens the tunnel itself and shows a line such as `Public address of this server: https://some-words.trycloudflare.com`. Enter that address once on your website as the server address. The address changes after each start, and the platform then tells your website the new one by itself. This can take a minute.

**Nothing to paste.** Add these two lines as well, and the platform connects itself to your website the first time. `SITE_KEY` is the same secret as in your Cloudflare project.

```sh
SITE_URL=https://my-markey.pages.dev
SITE_KEY=your-site-key
```

Cloudflare offers these free addresses for trying things out and gives no promise that they always work. For a business, use a domain. Answers of the assistant arrive in one piece.

## Raspberry Pi

**This way has not been tested on a real Raspberry Pi yet.** The parts it needs all have versions for it.

You need a Raspberry Pi 4 or 5 with 4 GB of memory or more, and the **64-bit** Raspberry Pi OS. An SSD is safer for your data than a memory card.

1. Install Git. The other programs are fetched for you.

   ```sh
   sudo apt update
   sudo apt install -y git curl xz-utils fonts-dejavu-core
   ```

2. Get Markey and start it. Do not use `sudo` here.

   ```sh
   cd ~
   git clone https://github.com/pyhart/markey.git
   cd markey
   sh start.sh
   ```

3. Wait until you see "Ready" and the setup code. Copy the code, then stop with Ctrl and C.
4. Let it start by itself when the Pi gets power. Run `crontab -e` and add this line at the end:

   ```sh
   @reboot cd "$HOME/markey" && PATH=/usr/local/bin:/usr/bin:/bin sh start.sh >> data/start.log 2>&1
   ```

5. Restart the Pi with `sudo reboot`.
6. Give it a public address with a tunnel, as described [above](#give-it-a-public-address). You do not have to change your router.

Does it not start? Look at `~/markey/data/start.log`.

## Termux on an Android phone

**This way has not been tested on a real phone yet.** The parts it needs all have Android versions. Please open an issue and tell us how it went.

You need a 64-bit phone with about 3 GB of free space and 4 GB of memory.

1. Install **Termux** from [F-Droid](https://f-droid.org/packages/com.termux/). The one in the Play Store is different.
2. Open it and run:

   ```sh
   pkg update
   pkg install git
   git clone https://github.com/pyhart/markey.git
   cd markey
   sh start.sh
   ```

3. Wait until you see "Ready". Then open http://localhost:5191 in the browser of the phone.

The script installs Node, PostgreSQL and FFmpeg in Termux for you.

Good to know:

- Android stops programs in the background. In the battery settings of the phone, set Termux to "not restricted".
- Making videos on a phone is slow.
- Use the tunnel above for a public address. `pkg install cloudflared` installs it.
- For real work with customers, use a VPS.

## Why PostgreSQL, and not MySQL or SQLite

PostgreSQL can keep each customer's data apart inside the database itself. That is the main protection of this platform, and MySQL and SQLite do not have it. You never have to write SQL. The platform creates and updates all tables by itself.

## All settings

| Name | Needed | What it is |
|---|---|---|
| `DATABASE_OWNER_URL` | Yes | The database user that owns the tables |
| `DATABASE_APP_URL` | Yes | A second, restricted user. It keeps workspaces apart. The server refuses to start when both are the same |
| `MASTER_KEY` | Yes | Locks all saved keys and tokens. Never lose it |
| `AUTH_SECRET` | Yes | Signs the sign-in. At least 32 characters |
| `APP_URL` | Yes | The address people open |
| `API_URL` | Only for way 3 | The address of the server |
| `PORT`, `HOST` | No | Where the server listens. Use `0.0.0.0` in a container |
| `SETUP_CODE` | No | The code that makes you the developer |
| `DB_MAX` | No | Most database connections, 20 if you leave it out |
| `SYSTEM_SMTP_URL`, `SYSTEM_MAIL_FROM` | No | Email. You can set it on the Developer page as well |
| `TUNNEL` | No | The `cloudflared` program, for a free public address without a domain |
| `SITE_URL`, `SITE_KEY` | No | With `TUNNEL`: the website to connect to by itself, and its site key |
| `ALLOW_PRIVATE_HOSTS` | No | Addresses in your own network that may be reached, such as Ollama |
| `FFMPEG`, `FFPROBE` | No | Where FFmpeg is, when it is not found by itself |
| `WHISPER_MODEL`, `PIPER`, `PIPER_VOICE` | No | Free captions and voices on your own server |

## Update

Make a backup first. On your own computer or phone: `git pull`, then start again. With Docker:

```sh
git pull
docker compose --env-file .env.prod -f compose.prod.yml up -d --build
```

Without Docker: `git pull`, `npm ci`, `npm ci --prefix connectors`, `npm run build`, then restart the service. The database updates itself when the server starts.

## Backup

On your own computer or phone: stop the platform, then copy the folder `data` and the file `.env`.

On a server, save three things:

1. **The database:**

   ```sh
   docker compose --env-file .env.prod -f compose.prod.yml exec -T postgres pg_dump -U owner -d marketing -Fc > marketing.dump
   ```

2. **The files:** the `data` folder, or the Docker volume `markey_files`.
3. **The keys:** `.env` or `.env.prod`. A database without its `MASTER_KEY` has lost every connected account.

Put the database back with:

```sh
docker compose --env-file .env.prod -f compose.prod.yml exec -T postgres pg_restore -U owner -d marketing --clean --if-exists < marketing.dump
```

## When something does not work

| You see | Do this |
|---|---|
| "Settings are missing or not valid" | The next lines name the setting. Compare it with `.env.example` |
| "This database user may not create other users" | Create the user from `DATABASE_APP_URL` in your hosting panel, give it access to the database, restart |
| "The database user may read everything" | `DATABASE_APP_URL` uses an administrator. Use an ordinary user |
| The website loads, but nothing happens after sign-in | `APP_URL` must be exactly the address in the browser, with https and without a slash at the end |
| A network says the return address is wrong | Copy the address from the Platform page into the network's app again |
| Videos do not start | Start again with internet, so FFmpeg can be fetched, or set `FFMPEG` to its place |
| No email arrives | Platform, Email, **Send me a test**. The message tells you what the mail server said |
| Lost the setup code | Set `SETUP_CODE` yourself and restart |
