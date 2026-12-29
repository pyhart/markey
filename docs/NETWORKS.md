# Connect the networks

## For everyone

Open **Connections** and click **Connect** next to a network. You sign in on the network's own page and come back. That is all.

Does it say that the network is not switched on yet? Then the owner has to do the steps below once.

## For the owner

Networks only talk to apps that they know. You register your platform once with each network. The network gives you a **client ID** and a **client secret**. You paste them on the Developer page. Your users never see them.

For each network:

1. Open **Developer**, **Networks**, and click the network.
2. Follow the link to the network's developer site and create an app.
3. Copy the **return address** from the Platform page into the app. It looks like `https://marketing.example.com/oauth/callback`. It must be exactly the same.
4. Paste the client ID and secret, and click **Switch on**.

| Network | Developer site | Do strangers need approval first? | Cost |
|---|---|---|---|
| Bluesky | Nothing to do | No | Free |
| Mastodon | Nothing to do | No | Free |
| Telegram | [BotFather](https://t.me/BotFather) | No | Free |
| Discord | [Discord](https://discord.com/developers/applications) | No | Free |
| LinkedIn | [LinkedIn](https://www.linkedin.com/developers/apps) | Not for people. Yes for company pages | Free |
| X | [X](https://developer.x.com/en/portal/dashboard) | No | Paid for each request |
| Facebook | [Meta](https://developers.facebook.com/apps) | Yes, app review | Free |
| Instagram | [Meta](https://developers.facebook.com/apps) | Yes, app review | Free |
| Threads | [Meta](https://developers.facebook.com/apps) | Yes, app review | Free |
| TikTok | [TikTok](https://developers.tiktok.com/apps) | Yes, an audit | Free |
| YouTube and Google | [Google Cloud](https://console.cloud.google.com/apis/credentials) | Yes, verification | Free |
| Pinterest | [Pinterest](https://developers.pinterest.com/apps/) | Yes | Free |
| Reddit | [Reddit](https://www.reddit.com/prefs/apps) | Yes for business use | Ask Reddit |

**Before approval** most networks let you connect accounts that belong to the app's own team. So you can test at once.

Networks change their rules and menus. When this guide and the developer site disagree, the developer site is right.

### Telegram

1. In Telegram, open BotFather and send `/newbot`. Choose a name.
2. Paste the token on the Developer page.

Your users then click **Connect**, Telegram opens, and they add your bot to their channel. They can also use a bot of their own with its token.

### Discord

1. Create an application. Open **OAuth2**.
2. Under **Redirects**, add the return address.
3. Copy the client ID and secret.

Your users pick a server and a channel. They can also paste a webhook address instead.

### Facebook, Instagram and Threads

You need a business account at Meta.

1. Create an app. Choose the use cases for managing Pages, Instagram and Threads.
2. Each of the three has **its own ID and secret**. Look for them inside each use case, not only on the first page of the app.
3. Add the return address in the settings of each one.
4. For messages in the inbox, add the webhook from the Platform page too: the address and the verify token.
5. Send the app to **App Review**. Meta wants a short video that shows how you use each right, and a business verification.

Instagram works only with professional accounts (business or creator).

### TikTok

1. Create an app and add **Login Kit** and **Content Posting API**.
2. TikTok calls the client ID "Client key".
3. Until TikTok has audited the app, posts are private. This is a rule of TikTok.

### YouTube and Google

One app does YouTube, Google Ads, Search Console and Google Analytics.

1. In Google Cloud, create a project. Switch on the APIs that you need, such as **YouTube Data API v3**.
2. Set up the consent screen. Add yourself as a test user.
3. Create an **OAuth client ID** of the type "Web application". Add the return address.
4. For Google Ads you also need a developer token from your Google Ads manager account.

### X

Create a project and an app. Switch on **OAuth 2.0**, choose "Web App", and allow reading and writing. X charges you for each request, so set a spending limit there.

### LinkedIn

Create an app. Add the products **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn**. For company pages, ask for the **Community Management API**. Tick the box on the Developer page only after LinkedIn has said yes.

### WhatsApp

Each workspace connects its own number under **Connections**, **WhatsApp Business**, with the values from its Meta app. Meta charges for template messages.

## On your own computer

Bluesky, Mastodon, Telegram, Discord, Google, LinkedIn and X accept a sign-in on `localhost`. Instagram, Facebook and TikTok need a public https address.
