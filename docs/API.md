# API and webhooks

Your running platform has its own full list of actions, with every field: open `https://YOUR-SERVER/api/docs`. The same list for machines (OpenAPI 3.1) is at `/api/openapi.json`.

## 1. Make a key

Open **Settings**, **API and webhooks**, **New key**. Choose only the rights that your program needs. The key is shown once.

## 2. Test it

```sh
curl https://YOUR-SERVER/api/v1/me -H "Authorization: Bearer YOUR_KEY"
```

The answer has the name of the workspace and the actions that the key may use.

## 3. Use it

Every action is a `POST` to `/api/v1/NAME` with JSON.

Publish one post on several networks:

```sh
curl -X POST https://YOUR-SERVER/api/v1/publish_post \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"text": "We are open again", "networks": ["instagram", "bluesky"], "media_urls": ["https://example.com/shop.jpg"]}'
```

Add `"at": "2027-01-15T09:00:00+04:00"` to publish later. Use `"networks": ["all"]` for every connected account.

Add a contact:

```sh
curl -X POST https://YOUR-SERVER/api/v1/save_contact \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email": "ana@example.com", "first_name": "Ana", "tags": ["shop"]}'
```

In JavaScript:

```js
const call = async (name, data) => {
  const r = await fetch(`https://YOUR-SERVER/api/v1/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.MARKEY_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out.error);
  return out;
};
await call("create_link", { url: "https://example.com/sale" });
```

Often used actions: `publish_post`, `list_accounts`, `list_posts`, `save_contact`, `find_contacts`, `create_deal`, `create_task`, `create_link`, `draft_email`, `send_email_campaign`, `list_video_templates`, `make_video`, `read_video`, `read_numbers`.

## Answers

| Code | Meaning |
|---|---|
| 200 | It worked |
| 401 | The key is missing, wrong or stopped |
| 403 | The key does not have this right |
| 404 | There is no such action or thing |
| 422 | Something you sent is not valid. `error` says what |
| 429 | More than 300 calls in a minute. Wait a little |

Keep the key on your server. Never put it in a website or an app that people can open.

## Webhooks

A webhook calls your address the moment something happens. Make one in Settings, or with the API:

```sh
curl -X POST https://YOUR-SERVER/api/v1/hooks \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/hook", "events": ["form.submitted", "order.paid"]}'
```

The key needs the right to manage integrations. The answer has an `id` and a `secret`. The secret is shown once.

You receive:

```json
{
  "id": 812,
  "type": "form.submitted",
  "contact_id": "8d5e...",
  "contact": { "email": "ana@example.com", "first_name": "Ana", "last_name": "Silva", "phone": null },
  "data": { "form": "Contact us", "answers": { "message": "Hello" } },
  "created_at": "2026-12-25T09:00:00.000Z"
}
```

Answer with any code from 200 to 299 within 10 seconds. If you do not, the call is repeated up to 6 more times, with longer waits. The same event can arrive twice, so remember the `id`.

### Check that a call is real

Every call has a header `x-signature: t=TIME,v1=HASH`.

```js
import { createHmac, timingSafeEqual } from "node:crypto";
function isReal(header, rawBody, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((x) => x.split("=")));
  const good = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && v1?.length === good.length && timingSafeEqual(Buffer.from(v1), Buffer.from(good));
}
```

Your program cannot receive calls? Ask for news instead: `GET /api/v1/events?after=LAST_ID`.
