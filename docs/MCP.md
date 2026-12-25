# Use the platform from Claude, ChatGPT and other AI apps

The platform is an MCP server. MCP is the common way for AI apps to use other software. You can ask Claude to "write a post about our sale and publish it on Instagram and LinkedIn tomorrow at 9", and it does it here.

The address is `https://YOUR-SERVER/mcp`. You find it in **Settings**, **API and webhooks**.

## Claude

1. In Claude open **Settings**, **Connectors**, **Add custom connector**.
2. Paste the address and click **Add**, then **Connect**.
3. Your platform opens. Choose the workspace and what Claude may do. Click **Allow**.

## Claude Code

```sh
claude mcp add --transport http markey https://YOUR-SERVER/mcp
```

Then type `/mcp` in Claude Code to sign in.

## ChatGPT and other apps

Look for "connectors", "custom connector" or "MCP servers" in the settings of the app. Paste the address and sign in. Apps change their menus often, so check their own help page.

An app without sign-in support can use an API key. Send it as the header `Authorization: Bearer YOUR_KEY`.

## What you allow

| Choice | The app can |
|---|---|
| **Read only** | See contacts, posts, results and messages |
| **Read, and prepare drafts** | Also write drafts and save contacts, tasks and deals. It cannot publish or send |
| **Everything I may do** | Also publish posts, send email and answer people, without asking you again here |

The app never gets more rights than you have. If you leave the workspace, it loses access too.

## Stop an app

**Settings**, **API and webhooks**. The app is in the list of keys under its name. Click **Stop**. Every change that an app makes is in the audit log.

## Good to know

- The address must be public and use https. Claude and ChatGPT cannot reach `localhost`. Claude Code on your own computer can.
- Messages from customers can hold tricks that try to steer an AI. For an app that reads your inbox, "prepare drafts" is the safer choice.

## The other direction

The assistant inside the platform can use other MCP servers. Add them in **Settings**, **AI**.
