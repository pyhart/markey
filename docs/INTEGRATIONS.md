# Zapier, Make, n8n, Pabbly and WordPress

All of these need an API key: **Settings**, **API and webhooks**, **New key**. Give it the rights for what you want to do, and the right to manage integrations if something should start in this platform.

The platform must be on a public https address.

## Zapier

The Zapier app is in [`integrations/zapier`](../integrations/zapier). It is not in the public Zapier list. The owner adds it once to a Zapier account:

1. Make a free developer account at [developer.zapier.com](https://developer.zapier.com).
2. Run:

   ```sh
   cd integrations/zapier
   npm install
   npx zapier-platform-cli login
   npx zapier-platform-cli register "My platform"
   npx zapier-platform-cli push
   ```

3. In the Zapier developer page, open the app and use **Sharing** to invite your customers with a link. To put it in the public list, ask Zapier for a review there.

When you connect it, Zapier asks for the address of your platform and the API key.

| Starts a Zap | Does something |
|---|---|
| New contact | Publish a post on many accounts |
| Form filled in | Create or update a contact |
| Meeting booked | Create a deal |
| New message | Create a task |
| New sale | Create a short link |
| New review | Make a video |
| Post published, deal won, video ready | Find a contact |

## Make

1. Start a scenario with **Webhooks**, **Custom webhook**. Copy its address.
2. In this platform open **Settings**, **API and webhooks**, **New webhook**. Paste the address and choose the events.
3. To do something here, add the module **HTTP**, **Make a request**:
   - URL: `https://YOUR-SERVER/api/v1/publish_post`
   - Method: `POST`
   - Header: `Authorization` with the value `Bearer YOUR_KEY`
   - Body type: Raw, JSON. Example: `{"text": "Hello", "networks": ["all"]}`

## n8n

- To start: a **Webhook** node with the method POST. Paste its production address as a new webhook here.
- To do something: an **HTTP Request** node, set up like the one for Make. Save the key as a **Header Auth** credential.
- n8n can also read `https://YOUR-SERVER/api/openapi.json`, or use the **MCP Client** node with `https://YOUR-SERVER/mcp`.

## Pabbly Connect

Use **Webhook by Pabbly** to start and **API by Pabbly** to do something. The values are the same as for Make.

## WordPress

The plugin adds visits, chat, popups and forms to your website.

1. Make a zip file of the folder [`integrations/wordpress/markey`](../integrations/wordpress/markey).
2. In WordPress: **Plugins**, **Add New**, **Upload Plugin**. Choose the zip and activate it.
3. Open **Settings**, **Markey**. Enter the address of your platform and your Site ID. You find the ID in the code for your website, after `data-site=`.
4. Show a form anywhere with `[markey_form id="FORM_ID"]`. The ID is the last part of the form's link.

You can also publish articles from the platform to WordPress: **Connections**, **WordPress**.

## Any other software

- It can send a web request: use the [API](API.md).
- It can receive a web request: use a [webhook](API.md#webhooks).
- It should start an automation here: add an automation that begins with "Another system calls a web address". You get an address that needs no key.
