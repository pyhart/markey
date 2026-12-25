# Workflow automation and integrations

Source reviewed at the cloned HEAD commits, December 2026. Paths are relative to each repo root.

Evidence labels used below:
- **Read**: seen in source at HEAD.
- **Registry**: seen on registry.npmjs.org or the published bundle text.
- **Tested**: run by us in our own script.
- **Not verified**: no published piece was executed, because the brief forbids running repo code. The first build step must be a smoke test (section 2.1.12).

## 0. Direct answer

**Can we run published `@activepieces/piece-*` packages inside our own Node server without the Activepieces server? Yes, technically. Do it in our own child process, not in the API process.**

- Published pieces are self-contained CommonJS bundles with `dependencies: {}`. Loading one needs only `require`. (Registry)
- A piece needs a plain context object with about 15 fields. We can implement every field on Postgres. (Read)
- The shared HTTP client sets `process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'` on every call (`packages/pieces/common/src/lib/http/core/fetch-http-client.ts:30`). In one process that turns off TLS certificate checks for everything else, including our payment, OAuth and AI calls. (Read; effect Tested on Node 22.20)
- Bundles can also read all of `process.env`, so they would see our database URL and encryption keys.
- Activepieces itself never runs pieces in its API process. It forks an engine process or uses Linux `isolate`.

So: keep the catalogue in our server, run piece code in a small pool of forked `piece-runner` children, and talk over IPC. No extra service to deploy.

## 1. Verdict table

| Repo | Licence of the useful part | State of relevant code | Verdict |
|---|---|---|---|
| activepieces | MIT outside `packages/ee` and `packages/server/api/src/app/ee` (`LICENSE`). Also avoid other folders named `ee` (`packages/core/shared/src/lib/ee`, `packages/server/worker/src/lib/execute/jobs/ee`); they are not listed as exclusions but the intent is unclear | Real and large. 751 community pieces, engine, builder. Tests uneven per piece | **npm dependency** for pieces (pinned), **reuse code** for engine helpers, flow model and canvas |
| n8n | Sustainable Use Licence; `.ee.` files need a paid licence (`LICENSE.md`) | v1 engine mature. New unfinished engine in `packages/@n8n/engine` | **Learn behaviour only**. No code |
| temporal | MIT | Mature Go server | **Learn semantics**. Too heavy to run for this product |
| prefect | Apache-2.0 | Mature, Python | **Learn**: orchestration rules and cache keys (`src/prefect/server/orchestration/core_policy.py`) |
| airflow | Apache-2.0 | Mature, Python | **Learn**: `DEFERRED` state plus triggerer, human approval record (`airflow-core/src/airflow/models/hitl.py`) |
| airbyte | ELv2, repo and per connector (`metadata.yaml`) | 621 `source-*` connectors; ad sources are certified | **Learn API facts only** |
| meltano | MIT | Real Singer runner (`src/meltano/core/runner/singer.py`), Python | **Skip**; optional external connector for big imports |
| dbt-core | Apache-2.0 | Moving to Rust (`crates/`) | **Skip**. SQL views are enough at our size |
| rudder-server | ELv2 | Real; strong delivery router and Postgres job store | **Learn behaviour only** |
| snowplow | Apache-2.0, but this repo is an umbrella of submodules with 111 files | Almost no code here. Components have their own licences; not reviewed | **Skip** |
| jitsu | MIT, repo and packages (`LICENSE`, `libs/destination-functions/package.json`) | Real. Strong TypeScript for ad conversions and audiences, about 45 test files in that package | **Reuse code**; `@jitsu/js` as **npm dependency** |
| supabase | Apache-2.0 | Studio app plus `packages/pg-meta`, UI registry | **Skip** for automation. Optional UI blocks (`apps/ui-library/registry`) |
| appwrite | BSD-3-Clause | PHP workers (`src/Appwrite/Platform/Workers/Messaging.php`), some Rust | **Skip**; wrong language |
| nocodb | Sustainable Use Licence since January 2026 (`LICENSE.md`) | Real integrations package | **Skip**. Older articles that call it AGPL are out of date |
| baserow | MIT outside `premium/` and `enterprise/` | Real automation module in Python/Django | **Learn**: retry condition and stalled-run sweep |

## 2. Best of breed

### 2.1 Integration catalogue: Activepieces pieces

#### 2.1.1 Packaging and licence

- `.github/workflows/release-pieces.yml` states that `shared`, `pieces-common` and `pieces-framework` are no longer published, and that pieces now inline them.
- The registry confirms it: `pieces-framework` stops at 0.32.0 while the repo is at 0.45.0. `core-utils` and `core-piece-types` return 404. **Do not depend on the framework package.** Vendor the MIT source we need, or define small structural types.
- The bundler (`packages/cli/src/lib/utils/bundle-piece-utils.ts`) uses esbuild: CJS, Node 20 target, minified, names kept, warning at 3 MB, 5 MB cap. Native modules such as sharp, playwright and better-sqlite3 stay as real dependencies. Pieces over the cap can fall back to external dependencies.
- Checked versions:

| Package | Version | Unpacked size |
|---|---|---|
| piece-slack | 0.24.8 | 1.45 MB |
| piece-google-sheets | 0.21.9 | 1.68 MB |
| piece-facebook-pages | 0.4.8 | 537 KB |
| piece-mailchimp | 0.7.1 | 1.18 MB |
| piece-hubspot | 0.16.2 | 5.87 MB |

- **Licence**: the source is MIT because `packages/pieces` is outside the `ee` exclusions. The published tarballs carry **no `license` field and no LICENSE file**. Ship the MIT text and Activepieces copyright line in our own third-party notices. Inlined libraries keep only the legal comments that esbuild preserved, so generate notices from the source `package.json` files.
- Pin exact versions with integrity hashes. Copy their installer rule: refuse versions younger than 3 days (`packages/server/sandbox/src/lib/cache/pieces/piece-installer.ts`).

#### 2.1.2 Load and enumerate

Rule from `extractPieceFromModule` (`packages/core/shared/src/lib/automation/pieces/utils.ts`): find the export whose constructor name is `Piece`. `instanceof` does not work across bundles.

```ts
const mod = createRequire(import.meta.url)(entryPath);
const piece = Object.values(mod).find((e: any) => e?.constructor?.name === 'Piece') as any;
const meta = piece.metadata();              // JSON-safe after stringify; functions drop out
const action = piece.getAction('create_post');
const trigger = piece.getTrigger('new_lead');
const contextVersion = piece.getContextInfo?.().version;   // undefined, '1' or '2'
```

- `metadata()` returns display name, logo URL, auth, actions, triggers, categories, authors and supported release range.
- Generate the catalogue once at build time and store JSON. The web app then never loads piece code.
- Action fields that matter: `props`, `requireAuth`, `errorHandlingOptions`, `outputSchema`, `audience` (`human`, `ai`, `both`), `aiMetadata.description`, `aiMetadata.idempotent`, `classification` (`READ`, `SEARCH`, `WRITE`, `DESTRUCTIVE`).
- Those last fields drive our AI tools directly: READ and SEARCH run freely, WRITE asks for approval, DESTRUCTIVE always asks. Treat a missing value as WRITE and not idempotent.

#### 2.1.3 Auth definitions

`piece.auth` is one definition, an array (unique by type), or undefined.

| Type | Definition fields | Value passed as `ctx.auth` |
|---|---|---|
| `OAUTH2` | `authUrl`, `tokenUrl`, `scope[]`, `prompt`, `pkce`, `pkceMethod`, `authorizationMethod` (HEADER or BODY, default BODY), `grantType`, `extra`, `props`, `discovery` | `{type, access_token, refresh_token, expires_in, claimed_at, token_type, scope, token_url, client_id, client_secret, redirect_url, grant_type, data, props}` |
| `SECRET_TEXT` | display name, `validate` | `{type:'SECRET_TEXT', secret_text}` |
| `BASIC_AUTH` | username and password labels | `{type:'BASIC_AUTH', username, password}` |
| `CUSTOM_AUTH` | `props` map, optional `refresh.generate` | `{type:'CUSTOM_AUTH', props, access_token?, token_refresh_at?}` |
| `OIDC` | needs a token-minting server (AWS, GCP) | skip |

- **Old pieces** (no context version) expect the bare secret string or bare props instead of the object.
- `validate({auth, server})` is different again: SECRET_TEXT gets the string, CUSTOM_AUTH gets props, OAUTH2 and BASIC get the full object.
- `{prop}` placeholders in the auth URL, token URL and scopes are filled from auth props. Validate the result: a tenant-supplied host is an SSRF path.
- OAuth behaviour to port (`packages/server/api/src/app/app-connection/app-connection-service/oauth2/`):
  - defaults `access_type=offline`, `prompt=consent`; piece `extra` values override.
  - keep the raw token response minus standard fields in `data` (Slack needs `authed_user`).
  - missing `expires_in` means 3600 s; refresh 15 minutes early; 20 s timeout.
  - on refresh, merge only non-null fields, so the old refresh token survives.
  - only `invalid_grant` marks a connection as broken. Other failures are temporary.
  - one refresh at a time per connection. Use a row lock.
- Strip the `ee/secret-managers` imports when porting. Store OAuth `state` on the server and use S256 PKCE; Activepieces leaves state checking to the client.
- **We must register our own OAuth apps.** The npm packages contain no client IDs. Meta, LinkedIn, Google Ads, TikTok and Pinterest reviews are the real schedule risk.

#### 2.1.4 Dynamic dropdowns

Source: `packages/server/engine/src/lib/helper/piece-helper.ts`.

- `DROPDOWN` and `MULTI_SELECT_DROPDOWN`: call `property.options({...resolvedInputs, auth}, ctx)`. Returns `{disabled, options:[{label,value}], placeholder}`.
- `DYNAMIC`: call `property.props({...resolvedInputs, auth}, ctx)`. Returns more property definitions. Save that schema with the step, because the run needs it.
- `ctx` is `{searchValue, server, project, flows, step, connections}`.
- `refreshers` lists the fields that trigger a reload. `refreshOnSearch` means server-side search.
- Dynamic keys containing `. [ ] " '` break react-hook-form. Port `helper/dynamic-prop-keys.ts`, which escapes them reversibly.
- Upstream hides errors as a disabled dropdown. Return a typed error so the UI can offer "Reconnect".

#### 2.1.5 Action context

Built in `packages/server/engine/src/lib/handler/piece-executor.ts`.

| Field | What it must contain | Our implementation |
|---|---|---|
| `executionType` | `BEGIN` or `RESUME` | from the step row |
| `resumePayload` | `{body, headers, queryParams}` on resume | from the waitpoint row |
| `auth` | see 2.1.3 | decrypt just before the call |
| `propsValue` | resolved, typed and validated inputs | props pipeline below |
| `store` | `put`, `get`, `delete` with scope FLOW (default) or PROJECT. Missing key returns null. Key limit 128 characters, value limit 512 KB | `piece_store` table |
| `files` | `write({fileName, data})` returns a URL string; `upload` returns `{id, url}`. Buffer or stream | our object storage |
| `connections` | `get(key)` | allow only connections attached to this flow version |
| `server` | `{token, apiUrl, publicUrl}`, both URLs with a trailing slash | empty token, our public URL |
| `project` | `{id, externalId()}` | tenant or brand ID |
| `flows` | `{list, current:{id, version:{id}}}` | `list` returns an empty page |
| `step` | `{name}` | step name |
| `tags` | `add()` | run tags or no-op |
| `output` | `update()` for streaming progress | IPC event |
| `run` | `id`, `canPause`, `stop`, `respond`, `createWaitpoint`, `waitForWaitpoint` | waitpoints, section 2.2 |

- `run` hooks do not throw. They record an intent (`stopped`, `respond`, `paused`), which the executor reads after `run()` returns.
- Versions before V2 need extra members (`run.pause`, `generateResumeUrl`, `serverUrl`). Port `packages/pieces/framework/src/lib/context/versioning.ts`, but replace its legacy pause hook: it calls `process.exit(1)` on failure.
- Input order: resolve expressions, then convert by property type (`engine/src/lib/variables/processors/*`), then validate. FILE accepts a URL or base64 and becomes `{filename, extension, base64, data}`. The upstream file processor returns null on a failed download; make that an error, or a post can go out without its image.

#### 2.1.6 Trigger context

Built in `packages/server/engine/src/lib/helper/trigger-helper.ts`. Same base fields, plus:

| Field | Purpose |
|---|---|
| `webhookUrl` | the public URL for this flow |
| `payload` | `{body, headers, queryParams, rawBody, method}` |
| `isRepublish` | true when only the version changed |
| `setSchedule()` | cron and timezone, or an interval |
| `app.createListeners({events, identifierValue})` | registers an app-level route |

| Type | Lifecycle |
|---|---|
| `POLLING` | `onEnable` seeds the cursor, schedule calls `run`, `onDisable` cleans up. Default interval 5 minutes |
| `WEBHOOK` | `onEnable` registers at the provider and saves its ID in `store`; `run` parses the payload; `onDisable` deletes it; `onRenew` runs on cron if configured |
| `APP_WEBHOOK` | one endpoint for the whole provider app. `piece.events.parseAndReply` gives a challenge reply or `{event, identifierValue}`; look up listeners; `piece.events.verify` checks the signature |
| `MANUAL` | started by a user |

- `run` returns an array. Each item starts one run. An empty array starts none.
- Handshake requests are matched by header, query, body field or HEAD method (`packages/core/piece-types/src/lib/trigger.ts`), then sent to `onHandshake`.
- APP_WEBHOOK pieces: Slack, Square, Facebook Leads, Intercom, Teams Bot (`packages/server/api/src/app/trigger/app-event-routing/`).
- **Polling loses events on a crash.** The shared helper (`packages/pieces/common/src/lib/polling/index.ts`) saves the cursor before the items are stored. Buffer `store.put` calls in the runner and commit the cursor and the events in one transaction.
- **Webhook events are also lost on a trigger timeout.** `execute-webhook.ts` returns OK after a sandbox timeout with no run created.
- Upstream deduplication on `_dedupe_key` lasts only 30 seconds in Redis (`trigger/dedupe-service.ts`). Use a unique index.
- The Facebook Leads piece uses a fixed verify token and reads only the first entry and change, so batched leads are dropped. Write our own lead webhook.

#### 2.1.7 What breaks without the Activepieces server

- Tables, subflows and the built-in AI pieces call Activepieces API routes.
- OIDC auth on AWS and Google Cloud pieces. Static keys still work.
- Approval and link helpers that build `server.publicUrl` addresses need matching routes on our side. Slack is the main one.
- The core delay, approval and webhook-response pieces rely on waitpoints. Use native steps instead.

#### 2.1.8 Security limits

| Risk | Control |
|---|---|
| Global TLS disable | Child process only. Replace `process.env` with a Proxy that ignores that key. **Tested**: Node then keeps rejecting bad certificates |
| Secrets in the environment | Fork with a minimal env. No database URL and no encryption key |
| SSRF through tenant-supplied hosts | Port the guards in `packages/server/engine/src/lib/network/` and Jitsu's fail-closed classifier (`libs/core-functions-lib/src/functions/lib/public-address.ts`, `guarded-*.ts`). Their comments say this is not a boundary against malicious code |
| Hanging calls | The HTTP client has no default timeout. Put a deadline on each call and kill the child |
| Memory | `--max-old-space-size`; restart after N calls |
| Log leaks | The client logs errors with request bodies. Capture stdout and stderr, redact known secrets |
| Supply chain | Reviewed allowlist, exact pins, integrity hashes, no install scripts. **Never let tenants install pieces** |
| Cross-tenant leakage | Bundles may keep module state. One job at a time per child; recycle between tenants for sensitive pieces |

A forked process stops accidents, not a hostile package. Our boundary is the reviewed allowlist. Network and OS isolation can be added in production.

#### 2.1.9 Runner shape

```ts
type Invoke = {
  id: string; piece: string; version: string;
  op: 'action' | 'options' | 'dynamicProps' | 'validateAuth'
    | 'onEnable' | 'onDisable' | 'onRenew' | 'handshake' | 'run' | 'parseAndReply' | 'verify';
  name?: string; auth?: unknown; props: Record<string, unknown>;
  execution?: { type: 'BEGIN' | 'RESUME'; payload?: unknown };
  deadlineMs: number;
};
type Result =
  | { ok: true; output: unknown; storeWrites: StoreWrite[]; hook?: 'stopped' | 'respond' | 'paused' }
  | { ok: false; kind: 'auth' | 'rate_limit' | 'validation' | 'provider' | 'unknown'; status?: number;
      retryAfterMs?: number; message: string };
```

- The parent answers `store.get`, `files.write` and `connections.get` over IPC and applies the tenant from the job. Never trust a tenant ID sent by the child.
- Reject all pending calls when the child exits.

#### 2.1.10 Marketing pieces

"AI" counts actions marked for agents only. Names were extracted by script from HEAD; triggers built by factories can be missed. Quality: **good** = broad and usable, **ok** = usable with gaps, **thin** = write our own or skip. This rates coverage from source, not live API behaviour.

| Piece | Version | Auth | Main actions and triggers | Quality |
|---|---|---|---|---|
| facebook-pages | 0.4.8 | OAuth2 | create_post, create_photo_post, create_video_post, 16 AI. Graph v23.0, no triggers, no tests | ok |
| instagram-business | 1.1.6 | OAuth2 | upload_photo, upload_reel, publish_carousel, publish_story, comments, insights, publishing limit | good |
| linkedin | 0.6.8 | OAuth2 | create_share_update, create_company_update, 6 AI. API version 202611 | ok |
| twitter | 0.6.4 | Custom | create-tweet, create-reply. Pasted OAuth1 keys, 3 images, no video | thin |
| pinterest | 0.3.1 | OAuth2 | createPin, createBoard, deletePin, findPin, 29 AI, 3 triggers | good |
| reddit | 0.5.1 | OAuth2 | createRedditPost, comment edit and delete, 47 AI | good |
| youtube | 0.9.10 | OAuth2 | mostly reads, 24 AI, new-video | ok |
| mastodon | 0.9.6 | Custom | post_status, schedule_status, upload_media | good |
| bluesky | 0.3.2 | Custom | createPost, repost, like, search, 6 triggers | good |
| google-my-business | 0.6.6 | OAuth2 | create-post, create-reply, list-posts, update-post, new_review | good |
| telegram-bot | 0.9.7 | Secret | send_text_message, send_media, polls, webhook | good |
| discord | 0.9.5 | Secret | channel messages, moderation | ok |
| slack | 0.24.8 | OAuth2, Custom | send_channel_message, send_direct_message, uploadFile, request_approval_message, 15 app triggers | good |
| whatsapp | 1.1.4 | Custom | sendMessage, send-template-message, sendMedia, templates, webhook | good |
| buffer | 0.2.5 | Secret | post scheduling | ok |
| hootsuite | 0.2.2 | OAuth2 | 3 actions | thin |
| google-ads | 0.0.8 | OAuth2 | addCustomerMatchData, removeCustomerMatchData, createRecord, updateRecord, retrieveReport, searchRecords | ok, very new |
| facebook-leads | 0.5.7 | OAuth2 | new_lead, 8 AI. Drops batched leads | broken for volume |
| mailchimp | 0.7.1 | OAuth2 | 47 actions, 9 webhook triggers | good |
| klaviyo | 0.3.4 | Secret, OAuth2 | 27 actions: profiles, lists, events | good |
| activecampaign | 0.3.2 | Custom | 45 actions, 13 webhooks | good |
| sendgrid | 0.7.1 | Secret | send_email, send_dynamic_template, contacts, suppression | good |
| sendinblue (Brevo) | 0.6.5 | Secret | 6 plus 32 AI, no triggers | ok |
| mailer-lite | 0.10.7 | Secret | 10 plus 37 AI | good |
| convertkit | 0.5.2 | Secret | 72 actions, 12 webhooks | good |
| campaign-monitor | 0.2.3 | Secret | 23 actions | ok |
| constant-contact | 0.4.5 | OAuth2 | 28 actions | ok |
| getresponse | 0.1.8 | OAuth2, Custom | 5 actions | thin |
| customer-io | 0.6.2 | Custom | create_event | thin |
| omnisend | 0.1.5 | Secret | 5 actions | thin |
| drip | 0.6.6 | Secret | 35 actions, 10 webhooks | good |
| mailgun | 0.1.7 | Custom | 8 actions | ok |
| postmark | 0.1.6 | Secret | 4 actions | thin |
| resend | 0.6.6 | Secret | 57 actions, email_bounced | good |
| amazon-ses | 0.1.9 | Custom | 7 actions | ok |
| beehiiv | 0.6.2 | Secret | 29 actions | good |
| mailjet | 0.3.1 | Basic | send_email plus 117 AI | ok |
| lemlist | 0.2.6 | Secret | 67 actions | good |
| smartlead | 0.2.5 | Secret | 20 actions | ok |
| instantly-ai | 0.2.9 | Secret | 5 actions | thin |
| hubspot | 0.16.2 | OAuth2, Custom | 53 actions, 24 polling triggers, 50 tests | good |
| salesforce | 0.11.1 | OAuth2 | 105 actions, 31 tests | good |
| pipedrive | 0.10.8 | OAuth2 | 61 actions | good |
| zoho-crm | 0.5.1 | OAuth2 | 44 actions | good |
| attio | 0.4.2 | Secret | 91 actions | good |
| close | 0.3.7 | Secret | 45 actions | good |
| copper | 0.2.7 | Custom | 19 actions | ok |
| lead-connector (GoHighLevel) | 0.4.7 | OAuth2 | 10 actions | ok |
| microsoft-dynamics-crm | 0.5.5 | OAuth2 | 39 actions | ok |
| apollo | 0.3.2 | Secret | 6 actions | thin |
| google-search-console | 0.5.2 | OAuth2 | search_analytics, urlInspection, sitemaps, sites | good |
| google-bigquery | 0.1.10 | OAuth2, Custom | 9 actions | ok |
| posthog | 0.7.7 | Secret, Custom | 42 actions | good |
| mixpanel | 0.2.7 | Secret | track_event | thin |
| segment | 0.1.8 | Secret | identifyUser | thin |
| matomo | 0.3.1 | Custom | 11 actions | ok |
| plausible | 0.2.6 | Secret | 19 actions, traffic_spike | good |
| shopify | 0.11.7 | Custom, OAuth2 | 290 actions (264 AI), webhooks, abandoned checkout | good |
| woocommerce | 0.5.5 | Custom | 54 actions; action IDs contain spaces | ok |
| bigcommerce | 0.2.7 | Custom | 15 actions, 11 webhooks | ok |
| stripe | 0.10.4 | Secret | 97 actions, 13 webhooks | good |
| google-sheets | 0.21.9 | OAuth2, Custom | 60 actions, 39 tests | good |
| airtable | 0.11.2 | Secret | 33 actions | good |
| notion | 0.10.0 | OAuth2 | 36 actions | good |
| microsoft-excel-365 | 0.16.3 | OAuth2 | 32 actions | good |
| google-drive | 0.14.8 | OAuth2 | 52 actions | good |
| gmail | 0.19.11 | OAuth2 | 36 actions | good |
| microsoft-outlook | 0.9.1 | OAuth2 | 56 actions | good |
| microsoft-teams | 0.10.7 | OAuth2 | 74 actions | good |
| twilio | 0.7.7 | Basic | send_sms, make_call, 5 polling triggers | good |
| intercom | 0.10.1 | OAuth2, Custom | 56 actions, 22 app triggers | good |
| zendesk | 0.6.2 | Custom, OAuth2 | 115 actions | good |
| typeform, tally, jotform | 0.7.5, 0.7.5, 0.6.3 | mixed | form submission triggers | good |
| wordpress | 0.9.8 | Custom | posts and media | good |
| webflow, ghostcms | 0.5.1, 0.4.5 | OAuth2, Custom | content publishing | ok |
| canva | 0.3.7 | OAuth2 | 29 actions | good |

**No community piece exists for:** TikTok, Threads, Medium, Meta Ads, TikTok Ads, LinkedIn Ads, Microsoft Ads, Snapchat, GA4, Semrush, DataForSEO. Write these natively.

#### 2.1.11 Use pieces for breadth, native code for the core

| Native | Pieces |
|---|---|
| Social publishing, Meta/Google/LinkedIn/TikTok ads, GA4, Search Console, email sending, lead webhooks | CRM sync, email platforms, ecommerce, sheets, chat alerts, forms, helpdesk |

Publishing and ads need media checks, quota handling, post IDs, analytics and uncertain-delivery handling. Generic pieces do not give us that.

#### 2.1.12 Smoke test before committing

1. Install slack, google-sheets, hubspot, mailchimp and facebook-pages at the versions above.
2. Load each in a forked child and store its `metadata()` JSON.
3. Run one action against a local mock server, one dropdown and one polling trigger.
4. Confirm the parent and the child both still reject a self-signed certificate.
5. Kill a child mid-call and confirm the job is classified correctly.

### 2.2 Durable execution

#### Comparison

| Topic | Activepieces | n8n | Temporal | Our choice |
|---|---|---|---|---|
| Saved state | Whole journal as a compressed file every **15 s** and at the end (`engine/src/lib/helper/flow-run-progress-reporter.ts`) | v1: run data blob. v2: one row per step | Event history, committed per event | One row per step, committed before moving on |
| After a crash | Up to 15 s of finished steps can run again | v1 marks the run crashed. v2 repeats a stuck step only if it is idempotent, otherwise fails it | Replays history; finished activities are not repeated | Same rule as n8n v2, plus an `unknown` state |
| Retry | In-process sleep, any error, opt-in | v1: 2 to 5 tries, 0 to 5 s wait, in process | Server side: 1 s start, factor 2, cap 100 times the start, unlimited attempts, non-retryable types, server-set delay | Durable job with classified errors |
| Waits | `waitpoint` table | `waitTill` plus a sweep | Durable timers and signals | `waitpoints` table |
| Versioning | Draft and locked versions; run pinned | Published version and history | Code replay must be deterministic | Immutable versions; run pinned |
| Limits | 600 s per run segment, 30-day pause limit | Configurable | 50 MB or 51,200 history events | Explicit limits per plan |

Two points matter most:
- **None of them gives exactly-once external side effects.** Temporal activities are at-least-once too. An activity that finished remotely but failed to report runs again.
- Activepieces is not durable enough for sending campaigns. Its snapshot gap can send the same email twice. Reuse its model, not its executor loop.

#### Flow model to reuse

- `packages/core/execution/src/lib/flows/`: draft and locked versions, `schemaVersion` with JSON migrations, `connectionIds[]`, piece version pinned per step.
- A flow is a linked tree through `nextAction`, with `children[]` for branches and `firstLoopAction` for loops. No free-form edges, so no cycles and simple layout. Keep this. Marketing flows rarely need a general graph.
- Step types: piece, code, loop, batch fan-out, router (first match or all matches, OR of AND groups, fallback). 22 branch operators.
- Edits are pure functions over JSON (`flows/operations/*.ts`), so the same code runs in the browser and on the server.
- Upstream gotcha: branch comparisons on invalid numbers fall back to text comparison. Raise an error instead.

#### Tables

All tables carry `tenant_id` with row level security.

| Table | Key columns | Constraints |
|---|---|---|
| `flows` | status, published_version_id | |
| `flow_versions` | flow_id, state, definition jsonb, schema_version | locked rows are immutable |
| `flow_runs` | flow_version_id, status, trigger_event_id, deadline_at, parent_run_id, error | unique (flow_id, trigger_event_id) |
| `step_runs` | run_id, step_path, attempt, status, input_redacted, output, error, idempotency_key, lease_token, lease_until, next_attempt_at | unique (run_id, step_path) |
| `step_attempts` | step_run_id, attempt, started_at, ended_at, error_kind, provider_request_id | append only |
| `waitpoints` | run_id, step_path, type, status, resume_at, token_hash, payload, assignees | unique (run_id, step_path) |
| `trigger_sources` | flow_version_id, type, schedule, cursor, consecutive_errors, next_poll_at, lease columns | one live row per flow |
| `trigger_events` | source_id, dedupe_key, payload, received_at | unique (source_id, dedupe_key) |
| `app_event_routes` | app, event, identifier, flow_id | unique on all four |
| `piece_store` | scope, key, value | unique (tenant_id, scope, key) |
| `connections` | type, encrypted_value, status, expires_at, refresh lock | |

`step_path` includes loop position, for example `loop_1[3]/send_email`. Upstream uses the same idea for its waitpoint keys.

#### State machine

```
run:   queued -> running -> waiting -> running -> succeeded | failed | cancelled | timed_out
step:  pending -> running -> succeeded | failed | skipped
                  running -> retry_wait -> running
                  running -> waiting -> succeeded
                  running -> unknown -> succeeded | failed | running   (after check or user choice)
```

#### One step, in order

1. Claim: move `pending` or due `retry_wait` to `running`, set a lease token, raise `attempt`. Commit.
2. Resolve inputs from saved outputs. Decrypt the connection. Call the runner **outside** any transaction.
3. In one transaction, only if the lease token still matches: save output, store writes, waitpoint and next step, and enqueue the next job. pg-boss accepts a caller's database connection, so the job and the state can commit together. Confirm this against our pinned pg-boss and Drizzle versions.
4. If the commit finds a different lease token, drop the result.

Steps that run quickly can continue in the same worker loop. Each still commits separately.

#### Delivery semantics

| Case | Handling |
|---|---|
| Trigger event | Effectively once: unique `dedupe_key`, event and run in one transaction |
| Internal state | Exactly once, by transaction and unique keys |
| Read or idempotent action | At least once. Repeat after a crash |
| Provider accepts an idempotency key | Send `hash(run_id, step_path)`. It must not change between attempts. Respect the provider's retention window |
| Other writes (social posts, most sends) | At most once automatically. If the process dies or the response is lost, set `unknown` |
| `unknown` | Run a provider lookup if we have one, such as recent posts by text hash. Otherwise show "Check and continue" or "Send again" |

Jitsu supports this position independently: its Meta client attempts writes once and treats a timeout or 429 as unproven delivery (`libs/destination-functions/src/functions/facebook/client.ts`).

#### Retry policy

| Error | Action |
|---|---|
| Connection refused, DNS failure, clearly before sending | retry |
| 429 | retry after `Retry-After`; pause that connection's queue |
| 408, timeout, lost response, 5xx | retry only if read, idempotent or keyed; otherwise `unknown` |
| 401 | refresh once, then mark the connection for reconnect |
| 400, 403, 404, 422 | fail now |

Default 4 attempts at 10 s, 1 min, 5 min with jitter, stored in `next_attempt_at`. Let users set "continue on failure" per step.

#### Waits and approvals

- Delay, webhook and approval are the same record with different ways to complete it.
- **Resume race**: a click can arrive before the run is marked waiting. Activepieces handles it by letting a pending waitpoint complete while the run is still running, then consuming it (`packages/server/api/src/app/waitpoints/waitpoint-service.ts`, `resume-service.ts`). In our design, insert the waitpoint and set `waiting` in one transaction, and lock the row on completion.
- Conditional update from `pending` to `completed` makes double clicks safe. The second click gets "already processed" (upstream returns 410).
- **Never resolve an approval on GET.** Email scanners open links. Show a page with a button.
- Store a hash of the token, an expiry, assignees, the responder and the response. Airflow's `hitl.py` is a good field list, including an idempotency key.
- Keep `resume_at` in the table as the source of truth. A sweep each minute catches timers that pg-boss missed.

#### Sweeps

n8n's new engine uses separate small detectors, each with a conditional repair, because a crash can happen between any two writes. We need three:
1. `running` steps with an expired lease: repeat if safe, otherwise `unknown`.
2. Due waitpoints and retries with no job.
3. Runs past their deadline.

Also copy n8n's safety stop: turn a flow off after several crashed runs in a row and tell the owner.

#### Polling

Behaviour worth matching from n8n (`packages/cli/src/workflows/triggers/`): cursor and new run are saved in one transaction; a lease fence rejects a stale poller; transient errors back off up to 30 minutes; permanent errors go straight to 30 minutes; `Retry-After` raises the floor and is capped at 1 hour.

#### Logs

- Store redacted inputs, never raw ones. Activepieces resolves inputs twice to get a censored copy (`variables/props-resolver.ts`); we can redact by connection values.
- Move outputs over 32 KB to object storage and keep a reference.
- Set retention per plan and delete in batches.

### 2.3 Expressions

Best design: `packages/server/engine/src/lib/variables/props-resolver.ts` and `property-path.ts`.

- `{{step.field}}` alone returns the typed value. Mixed with text, it becomes a string.
- `{{connections['id']}}` and `{{variables.NAME}}` are separate roots.
- Simple paths are parsed with `jsep` and read directly, with `__proto__`, `constructor` and `prototype` blocked. **Port this part only.** It needs no sandbox.
- Do not port arbitrary JavaScript evaluation. Upstream needs Deno or isolated-vm for it. Offer about 20 named functions (date, text, number, default) instead.
- Upstream turns a missing value or failed expression into an empty string with a console warning. **Make it an error**, unless the user sets a default. A blank name in a campaign is worse than a stopped run.

### 2.4 Builder UI

`packages/web/src/app/builder`: about 34,500 lines in 197 TypeScript files. React 19, `@xyflow/react` 12, zustand 4, dnd-kit, react-hook-form, TipTap 3, radix, TanStack Query. All permissive and close to our stack.

| Part | Portability | Advice |
|---|---|---|
| `flow-canvas/utils/flow-canvas-utils.ts` (838 lines), `layout-consts.ts`, `svg-path-utils.ts`, `edges/*` | **High**. Pure recursive layout from tree to nodes and edges; no dagre or elk | Port. Drop the horizontal mode |
| `packages/core/execution/src/lib/flows/operations` | **High**. Pure functions | Port |
| `flow-canvas/nodes/step-node` | Medium. Tied to the store and piece hooks | Rebuild smaller |
| `piece-properties/properties-utils.tsx`, `dynamic-*-property.tsx` | Medium | Port the property-type switch and refresher logic; use our inputs |
| `piece-properties/text-input-with-mentions` | Medium. TipTap editor with formula support, 966 lines in one file | Port mention chips only |
| `state/flow-state.ts` (1,009 lines) | Low. Coupled to their API, sockets, toasts | Take the idea: apply locally, queue saves in order, debounce 1 s |
| `step-settings`, `run-details`, version upgrade dialogs | Low | Skip |

Do not import the whole builder. It pulls in 124 imports of `@activepieces/shared`, plus permissions, embedding and i18n. A focused version should be a small fraction of that size.

### 2.5 Event ingestion and ad delivery: Jitsu

**Ingestion** (`bulker/ingest/router.go`, `router_ingest_handler.go`; Go, Kafka):
- Segment-compatible: `track`, `page`, `identify`, `group`, `alias`, `screen`. Batch endpoint included.
- Write key from `Authorization` (Basic or Bearer), `X-Write-Key` or the query string.
- The server sets `receivedAt`. It fills `timestamp` and `messageId` if absent, limits IDs to 64 safe characters and event names to 128.
- Browser requests: IP comes from the connection, not the body. Internal fields are stripped.
- `X-IP-Policy` can remove the IP or its last octet.
- CORS is a constant `*` without credentials. Unlisted headers are kept by name with the value masked.
- Browser endpoints return 200 even for bad events; server endpoints return 400 or 401.
- Known limit: Kafka, ClickHouse, MongoDB and Redis appear across the services. Do not run Jitsu. Re-implement the endpoint in Hono in a few hundred lines.

**Browser client**: use `@jitsu/js` 1.11.0 from npm (MIT, one dependency, `analytics`). It already collects UTM values, `_fbc`, `_fbp`, `gclid`, `gbraid`, `wbraid`, `dclid` and GA4 client and session IDs, including the newer GA4 cookie format. Types: `types/protocols/analytics.d.ts`.

**Identity**: `user-recognition.ts` holds anonymous events for 30 days and re-emits them with the user ID after `identify`. In Postgres this is an alias table and an update.

**Best find in this domain**: `libs/destination-functions/src/functions/`, in TypeScript and MIT, not published to npm.

| Path | Content |
|---|---|
| `facebook/conversions.ts`, `identifiers.ts`, `client.ts` | Conversions API on Graph v26.0: hashing rules, per-source required fields, test events |
| `facebook/audience.ts`, `provisioning.ts` | Custom Audiences: batches of 1,000, session receipts, removal, mirror |
| `google-ads/audience/*`, `conversions/*` | Data Manager API v1 and Google Ads v26: async receipts and status polling |
| `microsoft-ads/*` | Campaign Management v13 audiences and conversions |
| `openai-ads/*` | Conversions and audiences |
| `ga4-destination.ts` | Measurement Protocol with ecommerce event mapping |
| `webhook/signing.ts` | HMAC and Ed25519 signatures with timestamp |

## 3. Port list

### 3.1 Permissive code, ranked

| # | Source | What to change |
|---|---|---|
| 1 | Activepieces engine: `piece-executor.ts`, `trigger-helper.ts`, `piece-helper.ts`, `piece-loader.ts` | Rewrite as our `piece-runner` child. Replace HTTP calls to their API with IPC |
| 2 | Activepieces `variables/processors/*`, `props-processor.ts`, `property-path.ts`, `dynamic-prop-keys.ts` | Direct port. Fail on missing values and files |
| 3 | Activepieces `pieces/framework/src/lib/context/versioning.ts` | Remove `process.exit` |
| 4 | Activepieces OAuth2 helpers (section 2.1.3) | Remove `ee` imports; server-side state; row lock |
| 5 | Jitsu `functions/facebook`, `google-ads`, `reverse-etl/{identity,failure,meta}.ts` | Replace Nango with our connections; keep "one write attempt" and receipts |
| 6 | Activepieces `flows/operations/*`, router evaluators | Trim to our step types |
| 7 | Activepieces canvas layout and edges | Our node design; vertical only |
| 8 | Jitsu `public-address.ts`, `guarded-agent.ts`, `guarded-fetch.ts`, `guarded-socket.ts` | Use for all user-supplied URLs, not only pieces |
| 9 | Activepieces waitpoint logic, including barrier policy (`packages/core/execution/src/lib/flow-run/waitpoint/index.ts`) | Postgres only; no Redis locks |
| 10 | Jitsu `ga4-destination.ts`, `webhook/signing.ts` | Small direct ports. The GA4 error path logs the full request; redact it |

Keep the MIT copyright notices for Activepieces Inc. and Jitsu Labs, Inc.

### 3.2 Behaviour specs from restricted code

**Meta Marketing API reads (Airbyte, ELv2)**
- Rate-limit codes: 4, 17, 32, 613, 80000 to 80006, 80008. Code 2 is a temporary OAuth error, 960 a batch timeout, 104 a connection reset. Retry all of these on reads.
- It slows down as reported usage nears 95 percent, with waits up to 10 minutes.
- Large insight queries run as async report jobs and are split when they fail.

**LinkedIn Ads (Airbyte, ELv2)**
- Base `https://api.linkedin.com/rest/`, headers `LinkedIn-Version: 202609` and `X-Restli-Protocol-Version: 2.0.0`.
- Page size 500 on most lists. Up to 5 retries.
- A data-volume throttle mentions 45 million metric values; wait about 330 s for the window to clear.

**TikTok Business API (Airbyte, ELv2)**
- Base `https://business-api.tiktok.com/open_api/v1.3/`.
- Errors come in the body `code`, so check it even on HTTP 200.
- Retry after 60 s, up to 9 times: rate limits, 50000, 51001, 51002, 51004, 51041, 51043, 60001.
- Do not retry: 40001 (missing permission), 40002 (not accessible).
- Page size up to 1,000 on reports.

**Delivery router (rudder-server, ELv2)**
- 2xx is success. 408, 429 and 5xx are retried. Other codes end the job.
- Backoff 10 s, doubling, capped at 300 s.
- A job is dropped only after both 3 failures and a 180-minute window, so a short outage does not lose events.
- Event order per user is kept by default: a failed event holds back later ones for that user.
- Throttle by destination and by endpoint.

**Step recovery (n8n engine v2, Sustainable Use)**
- A `running` step is stale after 10 minutes, a `queued` one after 60 s.
- Idempotent steps get up to 3 attempts. Others fail with a message that a second run could repeat side effects.
- A slow worker that finishes late finds another status or attempt number and its result is ignored.

**Retry condition (Baserow, MIT)**
- A step can succeed but be retried because its output is not ready yet, using a user formula. Useful for "wait until the video is processed".

**Google audiences (Jitsu, MIT; facts to keep)**
- An accepted upload is only a receipt. Poll the request ID and count only a clean success.
- Default membership 540 days; refresh unchanged members every 30 days.
- Full replacement uploads everyone first, then removes members older than a cutoff taken from Google's clock.

## 4. What the READMEs do not tell you

**Gems**
- Activepieces actions carry AI metadata, risk class and idempotency hints. That is a ready approval policy.
- Jitsu contains production-grade TypeScript for Meta, Google, Microsoft and OpenAI ads. Its README does not lead with it.
- n8n is rebuilding its engine around one Postgres row per step. This supports our design. Its README says not to use the package yet.

**Gotchas**
- Activepieces disables TLS verification globally from its HTTP client. Not documented for piece users.
- Activepieces framework npm packages are frozen and older than the repo. Tutorials that import them are out of date.
- Published pieces have no licence file.
- Many "actions" are for AI only. Shopify has 290 actions, 264 of them AI only. Filter by `audience` in the step picker.
- Activepieces has no TikTok, Threads, GA4 or Meta Ads piece despite its size.
- Its X piece needs each user's developer keys.
- Trigger deduplication lasts 30 s, and app-event redelivery protection works only when the body has `event_id`, for 1 hour.
- Job-level retry waits 8 minutes with exponential backoff and 2 attempts, so a failed worker is not retried quickly.
- NocoDB is no longer open source by the usual definition.
- The Snowplow repo holds almost no product code.
- Airbyte connectors are all ELv2, so they cannot be ported to a hosted product without legal review.

**Open items**
- Run the smoke test in 2.1.12. Nothing here proves live provider behaviour.
- Confirm the transactional enqueue with our pg-boss version.
- Start OAuth app reviews early.
- Get a licence check on third-party notices for bundled pieces.
