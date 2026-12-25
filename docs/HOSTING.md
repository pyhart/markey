# Hosting guide

## Choose your way

| Way | Good for | Skill | Everything works |
|---|---|---|---|
| [1. Docker on a VPS](#1-docker-on-a-vps) | Most people | Easy | Yes |
| [2. VPS without Docker](#2-vps-without-docker) | You already have a server | Medium | Yes |
| [3. Website and server apart](#3-website-on-one-host-server-on-another) | The website on cPanel, Vercel, Netlify or Cloudflare | Medium | Yes |
| [4. Render and similar](#4-render-and-similar-services) | No server care | Easy | Yes |
| [5. All on cPanel](#5-everything-on-cpanel) | Small tests only | Medium | No, see the list there |
| [Your own computer](#your-own-computer) | Trying it out, or one person | Very easy | Networks that need https need a tunnel |
| [Termux](#termux-on-an-android-phone) | An Android phone | Easy | Not tested on a real phone yet |

You always need:

- a domain name, such as `marketing.example.com`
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
6. Open `https://marketing.example.com/platform` and enter the setup code. You are now the owner.
7. On that page, set up **Email**, then **Networks**.

If something is wrong, look at the log:

```sh
docker compose --env-file .env.prod -f compose.prod.yml logs app --tail 100
```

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
   - **Netlify or Cloudflare Pages:** drag the folder onto the page for a new site.
   - **Vercel:** run `npx vercel deploy --prod` inside the folder.
3. Open `https://app.example.com`.

Did the server move? Change its address in `config.js` on the website. You do not need to build again.

Links for your customers, such as forms, short links and pages, use the server's address.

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

### Give it a public address

Instagram, Facebook and TikTok need https. A tunnel gives your computer a public address without changes to your router. One free way is [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), with a domain that you manage at Cloudflare:

1. Make a tunnel that sends `marketing.example.com` to `http://localhost:5191`.
2. In `.env`, set `APP_URL=https://marketing.example.com`.
3. Start the platform again.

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
| `SETUP_CODE` | No | The code that makes you the owner |
| `DB_MAX` | No | Most database connections, 20 if you leave it out |
| `SYSTEM_SMTP_URL`, `SYSTEM_MAIL_FROM` | No | Email. You can set it on the Platform page as well |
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
| Videos do not start | Install FFmpeg, or set `FFMPEG` to its place |
| No email arrives | Platform, Email, **Send me a test**. The message tells you what the mail server said |
| Lost the setup code | Set `SETUP_CODE` yourself and restart |
