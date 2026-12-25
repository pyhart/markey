# Email, forms, links, notifications, booking

Research from source, read with `git show HEAD:path`. Nothing was run. "Tests" is the count of test files found in the clone, not a pass result. Items marked "unverified" were not confirmed in source.

Licence rule used here: MIT, BSD, Apache and ISC code may be ported. AGPL, GPL, FSL, BUSL and commercial `ee` code is described in words only. Build those parts from the specs below, not from the files.

## 1. Verdict table

| Repo (commit) | Licence of useful part | State of relevant code | Verdict | Reason |
|---|---|---|---|---|
| mailquilt/mailquilt (ec7fa04) | App AGPL-3.0-only. Editor packages on npm are MIT | Real, 323 tests. Drizzle, pg-boss 12, Postgres, React, Effect | Learn behaviour (app). npm dependency (editor) | Same stack as ours. Best at-most-once design: `packages/core/src/campaigns/campaigns.ts`, `packages/db/src/repositories/campaigns/dispatch-methods.ts`, `docs/adr/0014, 0018, 0026, 0027, 0030` |
| Notifuse/notifuse (136d056) | BUSL-1.1 since v40.0 (v39 and earlier AGPL-3.0-or-later) | Real, 1845 tests, Go | Learn behaviour only | Best per-sender rate control, circuit breaker and journey executor: `internal/service/queue/`, `internal/service/automation_executor.go` |
| useplunk/plunk (c528ec0) | AGPL-3.0 | Real, 125 tests, TS, Prisma, BullMQ, SES only | Learn behaviour only | Best SES event semantics: `apps/api/src/services/SesEventService.ts`, `SnsService.ts`, `DeliverabilityService.ts` |
| knadh/listmonk (41ada93) | AGPL-3.0. Bundled email builder is MIT | Real, 21 tests, Go | Learn behaviour. Reuse builder idea via npm | Fast, but not crash-exact: `internal/manager/manager.go`. Best mailbox DSN fixtures: `internal/bounce/mailbox/` |
| mautic/mautic (b2c72d0) | GPL-3.0 | Real, 1929 tests, PHP | Learn behaviour only | Richest journey timing, no-action paths, scoring: `app/bundles/CampaignBundle`, `PointBundle`, `LeadBundle/Segment` |
| SendDock/senddock (1bb050e) | AGPL-3.0 | Real, 45 tests, Go | Skip | Stuck rows are reset only at startup, no rate limiter seen: `backend/internal/service/broadcast_worker.go` |
| phpList/phplist3 (7fd4980) | AGPL-3.0 | Real, old, 16 tests | Learn one idea | Recipient-domain throttle in `public_html/lists/admin/actions/processqueue.php`. Its lock is racy |
| Insightful-Pipe/mailchimp-mcp-server (bdff438) | MIT | **No code.** LICENSE, README and an icon | Skip | README-only shell |
| formbricks/formbricks (e92872e) | AGPLv3 core. MIT: `packages/surveys`, `survey-ui`, `js-core`, `sdk-core`, `i18n-utils`. Commercial: `apps/web/modules/ee` | Real, 3891 tests | Port selected MIT files. Learn the rest | Offline response queue and block flow are MIT. The condition comparison they import is in AGPL `packages/types` |
| baptisteArno/typebot.io (99cc7dd) | FSL-1.1, becomes Apache-2.0 two years after each release. Embeds are FSL too | Real, 242 tests | Learn behaviour only | A form builder inside our product is a Competing Use. Engine: `packages/bot-engine/src/walkFlowForward.ts`, `continueBotFlow.ts` |
| dubinc/dub (d491d09) | AGPLv3 core. Commercial: `app/(ee)`, `[slug]/(ee)` | Real, 83 tests. Needs Tinybird, Upstash, Vercel | Learn behaviour only | Best attribution model: `lib/tinybird/record-click.ts`, `lib/api/conversions/`. `packages/utils` has no licence of its own, so treat it as AGPL |
| shlinkio/shlink (010f459) | MIT | Real, 241 tests, PHP | Port logic to TS | Redirect rules, sharded counters, code uniqueness, IP anonymising |
| YOURLS/YOURLS (7f73996) | MIT. Bundled GeoLite DB has its own EULA | Real, 75 tests, PHP | Learn two checks | Sequential codes are guessable. Loop check and flood check are useful |
| novuhq/novu (e239502) | MIT, except `enterprise/packages` | Real, 1338 tests, TS | Port provider and digest files | `packages/providers` holds webhook verification and event mapping in TS under MIT |
| caronc/apprise (f70f0d3) | BSD-2-Clause | Real, about 200 plugin files, Python | Optional external connector | Python service. Port only limits and URL ideas |
| binwiederhier/ntfy (eb9d1bc) | Apache-2.0 or GPLv2 | Real, 151 tests, Go | Optional external connector | One HTTP POST per push |
| gotify/server (7a747e8) | MIT | Real, 69 tests, Go | Optional external connector | `POST /message` with an app token |
| calcom/cal.com (ae027bb) | **MIT at root** | Real, 504 tests, TS | Port slot files | Date ranges, slots, limits and round robin are all in MIT folders |

### npm packages checked on the registry

| Package | Version | Licence | Use |
|---|---|---|---|
| @mailquilt/editor, core, renderer, templates, importers | 1.0.0 | MIT | Block email editor |
| @usewaypoint/email-builder, document-core | 0.0.9, 0.0.6 | MIT | Fallback, simplest React model |
| @react-email/editor, components, render | 1.9.2, 1.0.12, 2.3.2 | MIT | System emails written in code |
| mjml, mjml-browser | 5.4.1 | MIT | Import path |
| grapesjs, grapesjs-mjml | 0.23.9, 1.0.8 | BSD-3 | Not needed |
| @templatical/editor | 0.67.8 | MIT | Not needed, 15 MB unpacked |
| @novu/providers | 2.6.6 | MIT | Do not install, 41 dependencies. Port single files |
| isbot | 5.2.6 | Unlicense | Bot check |
| crawler-user-agents | 1.99.0 | MIT | Extra bot list |
| ua-parser-js | 1.0.40 | MIT | Pin to 1.x. **2.x is AGPL-3.0** |
| altcha, altcha-lib | 3.9.2, 2.10.0 | MIT | Self-hosted proof of work |
| svix | 2.11.2 | MIT | Resend webhook check |
| sns-validator | 0.3.6 | Apache-2.0 | Optional. Check SignatureVersion 2 support first |
| liquidjs | 10.31.1 | MIT | Merge tags |
| mailparser, nodemailer | 3.15.9, 11.1.0 | MIT, MIT-0 | DSN intake, SMTP |
| rrule | 2.8.1 | BSD-3 | Digest schedules |
| pg-boss | 12.43.0 | MIT | Jobs |
| @maily-to/core, render | 0.3.7 | No licence field on npm | Avoid. The copy in Novu `libs/maily-core` shows an MIT badge, but its package.json has no licence |

## 2. Best of breed

| Capability | Best source | Why it wins |
|---|---|---|
| Recipient snapshot and claim | mailquilt `dispatch-methods.ts`, `snapshot.ts`, ADR 0014 | One row per recipient, claimed before the provider call, with consent re-checked in the same statement. listmonk has no per-recipient send row, so a crash re-sends everything after the last checkpoint |
| Fairness between tenants | mailquilt ADR 0027 | At most 4 batch jobs in flight per campaign, and separate queues for transactional, automation and campaign mail |
| Rate per sender | mailquilt ADR 0018 (Postgres slot row) plus Notifuse `queue/rate_limiter.go` (adaptive) | The slot row works across processes. The adaptive limiter reacts to provider throttling |
| Provider outage handling | Notifuse `queue/circuit_breaker.go` | Opens on provider errors only, probes with one email, pauses the broadcast |
| SES and SNS events | Plunk `SesEventService.ts`, `SnsService.ts` | Handles unordered events and suppression subtypes, and checks topic ownership |
| Bounce classes | Notifuse `internal/domain/bounce_classification.go` | Three outcomes (hard, count, ignore) and a consecutive soft limit |
| DSN and ARF parsing | listmonk `internal/bounce/mailbox/pop.go` for breadth, mailquilt `delivery/bounce-parser.ts` for safety | listmonk ships 9 DSN fixtures. mailquilt bounds size and depth and checks the recipient |
| Tracking links | Notifuse `pkg/trackingtoken/token.go`, `internal/http/tracking_redirect.go` | Signed token with purpose separation, no open redirect |
| Segments to SQL | mailquilt `packages/db/src/helpers/segment-compiler.ts` | Typed predicates to Drizzle `sql`, org id in every subquery, raw SQL only from constants |
| Journeys | mailquilt ADR 0026 for structure, Notifuse for execution, Mautic for timing | Immutable versions, unique step rows, contact timezone windows, no-action paths |
| Lead scoring | Mautic `PointBundle` | The only real implementation in this set. No decay in it |
| Email editor | `@mailquilt/*` 1.0.0 on npm | MIT, headless core, renderer, checks, importers, and it is a web component so React can host it |
| Form logic | formbricks `packages/surveys/src/lib/block-flow.ts` (MIT) | Skips hidden blocks, drops hidden answers |
| Partial responses | formbricks `response-queue.ts`, `offline-storage.ts` (MIT) | IndexedDB queue with ordered replay |
| Chat form engine | typebot `packages/bot-engine` (FSL) | Server-side session, walks until input is needed |
| Short codes | shlink `ShortCodeUniquenessHelper.php` (MIT) | Random code, uniqueness check with lock, retry |
| Click counters | shlink `ShortUrlVisitsCountTracker.php` (MIT) | About 100 random slots per link, so no hot row |
| Redirect rules | shlink `RedirectRule/Entity/RedirectCondition.php` (MIT) | 11 condition types |
| Conversion attribution | dub `lib/api/conversions/track-lead.ts`, `track-sale.ts` | Click id to lead to sale with idempotency keys |
| Provider adapters in TS | novu `packages/providers/src/lib/{email,sms,chat,push}` (MIT) | About 20 email and 30+ SMS providers |
| Slots | cal.com `packages/features/schedules/lib/` (MIT) | Handles DST, travel, overrides, half-hour zones, with tests |

## 3. Port list and build specs

### Ranked list

Copy or port (permissive):

1. cal.com `date-ranges.ts`, `slots.ts`, aggregated availability and their tests. Change types and drop Prisma.
2. `@mailquilt/editor`, `core`, `renderer` as pinned npm dependencies, after a trial.
3. Novu email providers: webhook verification and event mapping. **Change missing-key behaviour to reject.** Add time windows and bounce classes.
4. shlink redirect conditions, sharded counters and IP matching, rewritten in TS.
5. formbricks `packages/surveys/src/lib/{response-queue,response-queue-state,response-queue-errors,offline-storage,block-flow}.ts`. Every import from `@formbricks/types` must be replaced with our own code.
6. cal.com limits, booking window and busy times.
7. Novu timed digest.
8. cal.com round robin.

Build from spec (copyleft or restricted source):

1. Recipient snapshot, claim, slot and window: section (a).
2. Webhook intake and suppression: section (b).
3. Signed links, one-click unsubscribe and machine flags: section (c).
4. Segment compiler: section (d).
5. Journey engine: section (e).
6. Adaptive limiter and breaker: section (a).
7. Click, lead and sale attribution: section (h).
8. Form logic comparison and chat engine: section (g).
9. Scoring ledger: section (e).


### (a) Bulk send engine

Tables:

- `campaign_recipients`: org_id, campaign_id, contact_id, email, batch_no, is_sample, status, claimed_at, provider_message_id, error. **Unique (campaign_id, contact_id).** Status is queued, sending, sent, failed, skipped or unknown.
- `send_slots`: sender_id primary key, next_at.
- `campaigns`: status, next_dispatch_batch, pause_reason.

Flow:

1. **Snapshot.** Freeze the audience into `campaign_recipients` in id-ordered chunks while status is `preparing`. Later signups are excluded. Dedupe by normalised email as well as contact id.
2. **Enqueue in the same transaction** as the status change, using pg-boss on the app's own connection. A crash between commit and enqueue otherwise leaves a campaign "sending" with no job.
3. **Sliding window.** Queue 4 batches of 100 per campaign. Each finished batch queues the next. Do not insert every batch at the start: one large campaign would block all other tenants.
4. **Queues.** `send-transactional`, `send-automation`, `send-campaign`, each with its own worker concurrency.
5. **Take a slot before claiming.** One upsert sets the slot to the later of `next_at` and now, then moves `next_at` on by one interval. If the claim came first, a long wait would make it look abandoned.
6. **Claim.** One UPDATE moves queued to sending, only if the campaign is still sending, the org is not suspended, and the contact still has consent and no suppression. Lock rows in contact id order to avoid deadlocks.
7. **Send, then record at once.** Post-send work such as counters and events must never throw into the send path, or a retry could mail again.
8. **Stale claims.** A row in `sending` for longer than the send timeout plus margin is marked `unknown` and never re-sent. mailquilt uses 2 minutes, Plunk 10 minutes. Show "unknown" as its own count.
9. **Pause.** Checked at every claim. Resume re-queues batches that still have queued rows. Cancel leaves the rest unsent.

Which provider errors may be retried:

| Reply | Meaning | Action |
|---|---|---|
| 429, 503, throttling or limit errors | Not accepted | Put back to queued, no attempt used |
| 500, 502, 504, timeout after the body was sent | May have been accepted | Mark unknown, do not retry |
| Other 4xx | This email refused | Failed |
| 401, 403, account suspended, sending paused, MAIL FROM not verified | The whole connection is broken | Pause the campaign, stop the batch |

Sender rate rules:

- Default to the provider limit. For SES read GetSendQuota `MaxSendRate`. Plunk falls back to 14 per second.
- On throttle multiply by 0.75, floor at 10% of the configured rate. Recover 5% of the configured rate every 10 seconds after an accepted send.
- Cut once per burst. Notifuse uses a generation counter so that 10 parallel refusals count as one.
- Breaker: 5 provider errors opens it for 1 minute, then one probe email. Recipient errors never count.
- Optional: cap per recipient domain per window, as phpList does, for cold sending domains.

Guardrails (mailquilt values):

- Pause at complaints of 0.2% or hard bounces of 5%, after at least 100 sent.
- For audiences of 200 or more, send a 5% sample first (clamped 100 to 1000), wait 30 minutes, then decide. Only when the sender has working bounce feedback.
- Start batch 0 with a single email, so bad credentials fail one row and not a full window.

Counters: do not increment one campaign row per email. Plunk measured the hot row slowing its throughput. Use sharded counters or periodic COUNT, then reconcile at the end.

### (b) Bounces and complaints

Every provider event becomes `{provider, event_id, message_id, recipient, kind, reason, at}`. Kind is delivered, hard, soft, soft_ignored, complaint, open, click or unsubscribe.

Webhook checks:

| Provider | Signature | Notes |
|---|---|---|
| SES through SNS | RSA over the canonical string. SignatureVersion 1 is SHA1, 2 is SHA256. Field order for Notification: Message, MessageId, Subject if present, Timestamp, TopicArn, Type. Confirmation messages use Message, MessageId, SubscribeURL, Timestamp, Token, TopicArn, Type | Cert host must match `sns.<region>.amazonaws.com` (also `.com.cn`), HTTPS, no redirects. **A valid signature only proves AWS sent it.** Also check the topic account or ARN, or put a signed token in the URL |
| SendGrid | ECDSA P-256 with SHA-256 over timestamp + raw body. Headers `X-Twilio-Email-Event-Webhook-Signature` and `-Timestamp` | Needs raw bytes. Body is an array. Dedupe on `sg_event_id`. Trim the suffix after the first dot of `sg_message_id` |
| Mailgun | HMAC-SHA256 hex over timestamp + token | Signature is in the body, not a header. Allow 15 minutes of skew. Remember tokens |
| Postmark | No signature. Use basic auth or a custom secret header, compared in constant time | Dedupe on `ID` |
| Resend | Svix headers `svix-id`, `svix-timestamp`, `svix-signature`. `svix` verifies the raw body | Events are `email.sent, delivered, delivery_delayed, bounced, complained, opened, clicked, failed, scheduled` |
| Own SMTP | HMAC over `timestamp.rawBody` | Up to 100 events, 256 KB cap |

Use one URL pattern for all: `/webhooks/<provider>/<signed token>`, where the token names org and connection. Answer 200 for unknown message ids. Keep event ids for at least 24 hours.

Classification:

| Provider | Hard | Soft, counted | Ignored |
|---|---|---|---|
| SES | Permanent. Transient with 5.4.4. Transient General with 4.4.7 or "message expired" | Other Transient, Undetermined | MessageTooLarge, ContentRejected, AttachmentRejected |
| SendGrid | `bounce` with a 5.x status. `dropped` only when the reason is an invalid or bounced address | `bounce` type blocked or 4.x, `deferred` | `dropped` for unsubscribed, spam content |
| Mailgun | `failed` with severity permanent | `failed` with severity temporary | |
| Postmark | HardBounce, BadEmailAddress, ManuallyDeactivated | SoftBounce, Transient, DnsError, Blocked | Auto replies, notices |
| Resend | Read `data.bounce.type` (field unverified in these repos) | `delivery_delayed` | |

Rules:

- Hard or complaint: suppress at once. Soft: suppress after 5 in a row, with a setting from 1 to 20. A delivery resets the count.
- SES `OnAccountSuppressionList` suppresses the contact but does not count toward the bounce rate.
- Status only moves up: sent, delivered, opened, clicked, bounced, complained. SNS delivery is unordered.
- A replayed old event must not undo a later re-subscribe. Compare event time with consent time.
- Exclude SES simulator addresses from rates.

SMTP replies during the send:

- Hard: 5.1.1, 5.1.2, 5.1.3, 5.1.6, 5.1.10. Soft: 5.2.2, 5.3.1. A 5.7.x is a policy problem and says nothing about the address.
- Match the enhanced code only directly after a 5xx code, so IP addresses do not match.
- With no enhanced code, accept only fixed phrases such as "user unknown" or "no such user" on 550, 551, 553.

DSN mailbox (RFC 3464, RFC 5965). Suggested patterns, written fresh:

```
status:     /^Status:\s*([245])\.(\d{1,3})\.(\d{1,3})/im
action:     /^Action:\s*(failed|delayed|delivered|relayed|expanded)/im
recipient:  /^Final-Recipient:\s*(?:rfc822|utf-8)\s*;\s*<?([^\s<>]+)>?/im
diagnostic: /^Diagnostic-Code:\s*[^;]+;\s*((?:.|\r?\n[ \t])*)/im
arf:        /^Feedback-Type:\s*(abuse|fraud)/im
```

- Accept only `multipart/report`. Cap at 1 MiB, depth 8, 64 parts.
- The first block of `message/delivery-status` is per message. Recipient blocks follow and there can be several.
- Only `Action: failed` counts. Treat 5.6.x (content) and 5.7.x (policy) as soft.
- Match in order: VERP address, signed feedback header, then Message-ID. Then require Final-Recipient to equal the recorded recipient, or an alias bounce suppresses the wrong person.
- Read IMAP with EXAMINE and BODY.PEEK. listmonk deletes scanned messages even when parsing failed.

### (c) Unsubscribe and tracking

One-click (RFC 8058):

- Headers: `List-Unsubscribe: <https://...>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. Both must be covered by the DKIM signature. Override them only as a pair.
- POST acts at once and returns 200, with no redirect, login, cookie or CSRF check. Return 200 for unknown ids too.
- **GET must not unsubscribe.** Scanners open links. GET shows a page with a button.
- Token: org, contact, campaign and list ids plus HMAC, no expiry. Put the campaign id in it for attribution.
- Bulk mail also gets `Precedence: bulk` and `X-Auto-Response-Suppress: All`.

Links:

- Rewrite at render time to `/c/<token>`. The token holds message id, link id, issue time and a truncated HMAC. Derive one key per purpose with HKDF.
- Never redirect to a URL taken from the query string. For old or broken tokens show a page with the destination, not a redirect.
- Allow only http and https. Decode `&amp;` before storing. Skip mailto, tel, anchors and the unsubscribe link.
- Redirect with `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`.
- Pixel is always a 200 GIF with no-store, placed before the last `</body>`.

Machine events. Store every event with a `machine` flag and leave flagged events out of rates and triggers. Do not delete them.

| Signal | Rule |
|---|---|
| Time | Within 2 seconds of send (mailquilt, Mautic) or 7 seconds (Notifuse). Use 5 as our default |
| User agent | `isbot`, plus safelinks, proofpoint, mimecast, barracuda, headless, empty |
| Image proxies | GoogleImageProxy, YahooMailProxy, bare `Mozilla/5.0`: machine open |
| Method | HEAD is never a click |
| Provider flag | SES `isBotEvent` of "Likely" |
| Burst | Several different links of one message within a second. Our own addition, not seen in the repos |

Prefer clicks over opens in journeys and scoring. Apple Mail Privacy Protection makes opens unreliable.

### (d) Segments

Rule tree: groups `{op: "and" | "or", children}` and leaves `{field, operator, value}`. Leaf sources are contact field, custom field, tag, list membership, consent, event count in a window, email activity, score, and another segment.

Compiler rules:

- A registry maps each field to a type, allowed operators and a builder that returns Drizzle `sql`. Unknown fields are rejected on save, not ignored at run time.
- Values are always bound. Column and table names come only from constants. Custom field paths are bound as parameters.
- Every subquery repeats `org_id`, even with RLS on.
- Use `EXISTS` for related tables. `not equals` and `does not have` compile to `NOT EXISTS`, so contacts with no row match.
- "0 times" and "fewer than N" need `NOT EXISTS` or a left join. A plain grouped count misses contacts with no events.
- Escape `%`, `_` and `\` in LIKE.
- Cast custom values inside `CASE WHEN pg_input_is_valid(...)`. SQL does not promise that `AND` runs left to right.
- Limit depth, leaf count and segment nesting. Detect segment cycles. Postgres allows 65,535 binds and Plunk met a 32,767 limit, so pass long lists as one array.
- Relative dates use the workspace timezone.
- Mautic also stores manually added and manually removed flags per member. Keep both, so a rule refresh does not undo a manual choice.
- Run one test suite against both the SQL compiler and any in-memory evaluator, as Plunk does.

### (e) Journeys and scoring

Structure:

- `journeys`, `journey_versions` (immutable), `journey_runs` (pinned to a version), `journey_run_steps` with **unique (run_id, step_id)**.
- Graph is acyclic. This guarantees an end, and a contact cannot get one email step twice in a run.
- Steps: trigger, send, wait for time, wait for event with timeout, branch, A/B split, tag, list, field, score, webhook, exit.
- Re-entry: once (default), when not active, or always with a cap of 10 active runs.

Execution:

1. An event row is written in the same transaction as the change. A job matches it to triggers. Notifuse builds Postgres triggers from user conditions instead. Avoid that: a bad condition can block all writes.
2. The worker claims due runs with `FOR UPDATE SKIP LOCKED` and a lease, then runs instant steps in a bounded loop. It saves after every step and only while the run is still active.
3. Waits set `due_at` and queue a delayed job. A one-minute sweep picks up any lost job.
4. Retry a failed step 3 times with growing delay, then mark the run failed and show it.
5. Pause freezes runs. Re-check exit conditions and consent again just before each send.
6. Limit chains between journeys to 5 hops, so tag loops stop.

Timing rules from Mautic that a simple build misses:

- A wait can carry an exact hour, an hour window and allowed weekdays, all in the **contact's timezone** with workspace fallback.
- Past the window end moves to the next day's start, then weekdays are applied. When the day moves, reset to the chosen hour.
- "Did not open" is its own path. A scheduled pass finds contacts whose decision time has passed without the event.
- Choose what a pause does to waits: count all time, restart on resume, or count only active time.
- Send-time optimisation uses the last 60 days, needs at least 5 interactions, and defaults to 9 to 12 on Tuesday, Monday and Thursday.
- Manual removal blocks automatic re-entry, but not manual re-entry.
- Mautic keys its log on event, contact and rotation. A run id does the same job more simply.

Lead scoring:

- Rules: event type, filter, points, repeatable or once, score group. Mautic's actions are email open, email send, form submit, page hit, URL hit and asset download.
- Write a ledger row per change (rule id, event id, delta) with unique (rule_id, event_id). The total is a cached sum.
- Thresholds fire actions once per contact when the total reaches N.
- Add decay ourselves. Mautic has a tip about decay but no code for it. Suggested: a nightly job applying a half-life per rule.
- Never score machine opens or clicks.

### (f) Email editor

Use `@mailquilt/editor`, `core` and `renderer`, pinned to exactly 1.0.0.

- Document format `v7` is JSON: email, rows, columns, blocks. Blocks are text, heading, button, image, divider, spacer, social, menu, video, table, HTML and custom.
- `loadDocument()` refuses bad data and does not repair it. Never overwrite a saved email after a refusal.
- Edits are validated commands with undo, so our AI writer can edit through the same API.
- `renderEmail` and `renderText` run in Node without a DOM. `checkEmail()` gives pre-send checks.
- Built in: dark mode preview, phone overrides, locks, synced rows, conditions, loops, 8 UI languages, RTL.
- `@mailquilt/importers` reads Unlayer, Beefree, MJML and HTML.

Risks: the first npm release was 2026-11-17 and it has one named copyright holder. Vendor the tarballs, store the rendered HTML beside the JSON, and wrap the editor in one React component. We have not run it. Do a one-day trial before committing.

Fallback is `@usewaypoint/email-builder`: a flat map of block id to `{type, data}` with Zod schemas. listmonk ships it in production. It has fewer features and is still version 0.0.x.

Rendering pipeline: JSON, then HTML once per version, then merge tags per contact, then tracking rewrite, then footer. Precompile the merge positions and the links once. Escape values in HTML. Strip CR and LF from subject values. Limit render time and output size, and expose no environment or network functions to templates.

### (g) Forms and conversational forms

Data model:

- `forms`, `form_versions` (immutable), `form_responses` (finished flag, data, variables, ending, timing, meta, single_use_id, score), unique (form_id, single_use_id).
- One schema drives both layouts. Classic shows a block per page. Chat shows one element per turn.
- Logic per block: ordered rules with conditions and actions (jump, require, calculate, preselect, mark low quality), plus a fallback jump.

Logic rules worth copying in behaviour:

- The first rule that jumps wins, but later rules still run their calculations.
- Hidden blocks are passed over with their logic run as unanswered. Answers of hidden questions are dropped at submit.
- For show-if, a condition on an unanswered question is false, including "does not equal". Otherwise questions flash and vanish.
- Compare options by id, never by label. Labels change with language.
- A condition that names a deleted option never matches.
- Hold jumps to later blocks only, or detect cycles on save.
- Evaluate again on the server. Client results are hints.

Partial responses:

- Create the response on the first answer, then update it by id. Mark it finished at the ending.
- Queue updates in order, in IndexedDB. Back off 1, 2, 4 seconds. Drop on a permanent 4xx, keep on network failure.
- The second page may be queued before the first returns an id. formbricks hands the new id to the next queued page.
- typebot marks a result started after the first answer, completed when no input is pending, and deletes the session at completion.

Chat engine (own code):

- Session JSON holds current block, variables, answers and a queue for nested forms.
- Each turn validates the reply, saves the answer, then walks until an input or a client action is needed.
- Cap steps and time per turn. Pin the form version in the session.
- Save result and session in one transaction. Lock the session, so a double tap does not run twice.

Spam defence, cheapest first: honeypot field, minimum fill time, signed form token with issue time, rate limit per IP and form, ALTCHA, then optional Turnstile or reCAPTCHA. If a captcha is on but its keys are missing, reject. Save suspected spam as flagged and let the user review it. formbricks and typebot showed no honeypot in what was searched.

### (h) Links

Codes:

- `nanoid` over 62 characters, length 7. Insert against a unique index on (domain_id, code) and retry on conflict. Raise the length after 3 conflicts. Do not check first and insert after, as dub does.
- Case: choose per domain when the domain is created. dub is case-insensitive by default and works around case-sensitive domains with an encoded key and a hardcoded list.
- Block reserved words, codes ending in `+`, and `.php`. Reject links that point to our own short domains (YOURLS loop check).

Redirect:

- Use 302 with no-store. A cached 301 loses clicks and later edits.
- Order: disabled, expired, password, rules, A/B, default URL.
- Rules take the first match. All conditions in a rule must match. Types: device, browser, language, query param (exact, any value, no value), IP or CIDR, country, city, before date, after date. Read Accept-Language with quality of at least 0.9.
- Pass query params through, with incoming values winning. Remove our own control params.
- Recording must never delay or fail the redirect.

Clicks:

- Skip or flag bots, HEAD, prefetch headers (`Sec-Purpose: prefetch`, our addition) and a no-track param.
- Dedupe with a SHA-256 of a daily salt, IP and user agent, one unique click per link per hour. Keep the raw total too.
- Store an anonymised IP by default, as shlink does. dub skips the IP for EU visitors.
- Counters: `(link_id, is_bot, slot 0..99)` with upsert, summed on read.
- Mark QR scans with `?qr=1`, removed before the redirect.

Attribution:

1. Create `click_id` and add it to the destination as a query param, only on links with conversion tracking.
2. The site script stores it as a first-party cookie. Forms and bookings pass it on.
3. Lead: `(click_id, event_name, customer_external_id)` accepted once. dub remembers it for a week. Use a unique constraint and keep it for good.
4. Sale: customer, amount in minor units, currency, invoice id. Unique (org_id, invoice_id). dub keeps this only in Redis.
5. Link the customer to the first click. Check that the link belongs to the same org. For Stripe links pass the id in `client_reference_id`.
6. Store UTM values on the click. Offer templates and lower-case them on save.

### (i) Booking slots

Port from cal.com, all MIT. Keep its copyright notice in the ported files.

| File | Action |
|---|---|
| `packages/features/schedules/lib/date-ranges.ts` and test | Port. Has working hours, overrides, DST, travel, `intersect`, `subtract`. Replace Prisma types |
| `packages/features/schedules/lib/slots.ts` and test | Port. Drop Sentry wrapper and out-of-office labels |
| `packages/features/availability/lib/getAggregatedAvailability/` and tests | Port. Collective, round robin and grouped hosts |
| `packages/features/busyTimes/services/getBusyTimes.ts` | Simplify. Keep buffers, seats and reschedule rules |
| `packages/features/busyTimes/lib/getBusyTimesFromLimits.ts`, `packages/lib/intervalLimits/` | Port. Day, week, month, year limits by count or minutes |
| `packages/lib/isOutOfBounds.tsx` and timezone test | Port. Rolling and fixed booking windows |
| `packages/features/bookings/lib/getLuckyUser.ts` | Port later. Priority, weights and calibration for new hosts |
| `packages/trpc/server/routers/viewer/slots/util.ts` (1435 lines) | Do not port. Write our own 150-line version |

Order: availability to ranges, subtract busy times with buffers, combine hosts, make slots, remove held slots, apply the booking window.

Edge cases:

- Buffers cross over. A new event's after-buffer extends the block *before* an existing booking.
- 23:59 as an end time means midnight.
- Round slot starts in the local zone, not in UTC, or half-hour zones shift.
- A zero-length override blocks the whole day, so filter it after merging.
- Rolling windows use the booker's timezone. Fixed date ranges use the organiser's.
- When rescheduling, ignore the booking being moved, including its calendar copy.
- If a calendar cannot be read, show an error. Treating it as free causes double bookings.
- No fixed host free means no slots. An empty list must not drop the constraint.

Holds: 5 minutes per slot, keyed by a visitor id. In an iframe the cookie needs `SameSite=None; Secure`, so also pass the id in the request.

Double booking: cal.com relies on a unique key built from exact start, end and host, set only for accepted bookings. Overlaps with other times, and pending bookings, are not covered by it. Use Postgres instead:

```sql
create extension if not exists btree_gist;
alter table bookings add constraint no_overlap
  exclude using gist (host_id with =, tstzrange(starts_at, ends_at) with &&)
  where (status in ('accepted', 'pending') and not is_seated);
```

### Notifications

- Port from Novu `packages/providers/src/lib` one file at a time: `email/{resend,mailgun,postmark,sendgrid,ses}`, `sms/{twilio,telnyx}`, `chat/{slack,discord,telegram,whatsapp-business}`, `push/{fcm,expo}`. Remove `BaseProvider` and call the HTTP API directly.
- Digest: the first event opens a window, later ones merge into it. Backoff mode sends the first at once and groups the rest. Back it with a unique partial index on (user, workflow, key) where open. For schedules port `libs/application-generic/src/services/calculate-delay/timed-digest-delay.service.ts` with `rrule`.
- Preferences: workflow default, then user global, then user per workflow. Critical messages ignore opt-outs.
- ntfy: `POST /<topic>`, topic `[-_A-Za-z0-9]{1,64}`, headers Title, Priority, Tags, Click, Actions, Delay. Body limit 4096 bytes. Delay 10 seconds to 3 days.
- gotify: `POST /message` with an application token.
- Body limits from Apprise: Discord 2000, Telegram 4096, ntfy 7800. Slack about 1.2 requests per second.

## 4. What the READMEs do not tell you

Licences:

- Notifuse is no longer AGPL. v40 moved to BUSL-1.1, and a paid key is needed for more than 3 workspaces, SSO, audit log and white label. Its files also ask AI tools to tell the user about the licence before porting.
- cal.com's root licence is now MIT. Older advice that treats it as AGPL is out of date for this commit.
- typebot is FSL, not AGPL. Releases more than two years old become Apache-2.0, but earlier code had other terms, so check any old tag first.
- formbricks `packages/surveys` is MIT, is marked private, and depends on AGPL `packages/types`. Copying it whole pulls in AGPL code.
- ua-parser-js 2.x is AGPL. A plain `npm install ua-parser-js` gets it.

Bugs and gaps:

- **Double sends.** listmonk re-sends after a crash and would double send with two instances. Notifuse gives each queued email a random id with no unique (broadcast, contact), so a crash between enqueue and cursor save can repeat a batch.
- **Novu webhooks fail open.** With no signing key or secret set, the Resend, Mailgun, SendGrid and Postmark checks return success.
- **Notifuse provider events** were not signature-checked in the code read. They rely on a known message id.
- **dub `detectBot` returns too early.** The user agent object is always present, so the referrer, IP and CIDR checks below it look unreachable.
- **dub click ids** depend on Redis. In failover, clicks are not recorded.
- **listmonk SNS** checks SHA1 signatures only. Its SendGrid handler ignores `spamreport` and has no time window.
- **mailquilt SendGrid** treats every `dropped` event as a hard bounce. Drops for unsubscribed contacts would be suppressed for good.
- **Mautic bot filter** needs 2 of 3 signals at its default 0.6. A known bot agent alone still counts as an open.
- **cal.com** counts limits only for bookings fully inside the period, and its own comment says so. Slot holds for team events use the event's users, not the hosts, also noted in a comment.
- **shlink** labels two query-param rules with the wrong field in the text output. Matching is correct.
- **YOURLS** codes are sequential, so anyone can list all links.
- **SendDock** frees stuck jobs only when it restarts.
- **mailchimp-mcp-server** has no source at all.

Not covered:

- Resend bounce subtypes, and Mailgun and Postmark payloads against live accounts.
- `@mailquilt/editor` was checked through its npm files and README, not by running it.
- Provider limits and prices change. Check current docs before launch.
