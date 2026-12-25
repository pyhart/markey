# Unified inbox, messaging channels, CRM

Method: source read with `git show` / `git grep` on the shallow clones. Nothing was run, so test counts are file counts, not pass results. Paths are relative to each repo. Provider limits below are what the code encodes; check them against current Meta docs before shipping.

## 1. Verdict table

| Repo | Licence of useful part | State of relevant code | Verdict | Reason |
|---|---|---|---|---|
| chatwoot/chatwoot | MIT outside `enterprise/` | Active (Dec 2026). 1184 spec files, 168 on our channels and rules | **Reuse code (port Ruby to TS)** | Best full inbox: `app/services/whatsapp`, `app/services/instagram`, `app/services/imap`, `app/mailboxes`, `app/services/automation_rules`, `app/services/auto_assignment` |
| zammad/zammad | AGPL-3.0 | Active, 76 matching WhatsApp/mail spec files | Learn behaviour only | Best mail filter chain (`app/models/channel/filter`), media limits, window reminder, SLA (`lib/escalation*`) |
| freescout-helpdesk/freescout | AGPL-3.0 | Active | Learn behaviour only | Best real world reply separation and anti hijack threading (`app/Console/Commands/FetchEmails.php`, `app/Misc/Mail.php`) |
| opensupports/opensupports | GPL-3.0 | Last commit June 2022 | Skip | Basic ticketing, nothing Chatwoot lacks |
| papercups-io/papercups | MIT | Last commit May 2022, Elixir | Skip | Abandoned. Gmail thread sync in `lib/chat_api/google` is the only idea of note |
| RocketChat/Rocket.Chat | MIT outside `ee/` and `apps/meteor/ee/` | Active, TypeScript, tests beside code | **Reuse code (selected files)** | Already TS: `ContactMerger.ts`, Preact widget in `packages/livechat` |
| mattermost/mattermost | `webapp/`, `server/public`, `server/templates`, `server/i18n` Apache-2.0; rest of server AGPL or commercial | Active | Learn behaviour only | Team chat, not customer inbox. Useful UX: `webapp/channels/src/components/quick_switch_modal`, `keyboard_shortcuts` |
| zulip/zulip | Apache-2.0 | Active | Reuse code (small parts) | `zerver/lib/email_mirror.py`: recipient detection, attached mail, subject cleanup |
| WhiskeySockets/Baileys | MIT | Active, now a monorepo, v7.3.0 | Optional external connector, off by default | Unofficial protocol. README disclaims affiliation and discourages bulk or automated messaging |
| pedroslopez/whatsapp-web.js | Apache-2.0 | Active, v1.34.8 | Skip | Puppeteer browser per number. README says accounts can be blocked |
| wppconnect-team/wppconnect | LGPL-3.0 | Active, v2.4.8 | Skip | Same model as above with a worse licence |
| twentyhq/twenty | Server and front AGPL-3.0, 905 server files commercial. `twenty-shared`, `twenty-ui`, `twenty-sdk` MIT | Active, TypeScript | **Reuse MIT packages, learn the rest** | Filter engine in `packages/twenty-shared/src/utils/filter`; best metadata, view and merge design |
| espocrm/espocrm | AGPL-3.0 | Active | Learn behaviour only | Best lead conversion, lead capture and campaign log |
| krayin/laravel-crm | MIT | Active, Playwright e2e tests, thin unit tests | **Reuse code (schema and small logic)** | Clean pipeline, stage and activity schema. Several weak spots, see section 4 |
| SuiteCRM/SuiteCRM | AGPL-3.0 | Active, legacy PHP | Skip (one idea) | `modules/CampaignLog` links target, hits and created record. No lead scoring found |
| frappe/crm | AGPL-3.0 | Active, good tests | Learn behaviour only | Stage change log, engagement scoring, follow up inbox, one record per WhatsApp chat |
| horilla/horilla-crm | LGPL-2.1 | Active, scoring and duplicate tests are 5 line stubs | Learn behaviour only | Good rule UI model, partly fake matching |
| odoo/odoo (crm, utm, mass_mailing, link_tracker) | LGPL-3.0 | Active, dedicated tests (`test_crm_pls.py`, `test_crm_lead_merge.py`) | Learn behaviour only | Only real predictive scoring here; best UTM model |
| frappe/erpnext (crm) | GPL-3.0 | Active | Skip (one idea) | Day offset campaign schedule in `email_campaign.py`; UTM links on Lead and Opportunity |

## 2. Best of breed per capability

| Capability | Winner | Exact source | Why |
|---|---|---|---|
| Conversation model | Chatwoot | `db/schema.rb`, `app/models/{conversation,message,contact_inbox}.rb` | `contact_inboxes` separates person from channel address |
| WhatsApp Cloud in and out | Chatwoot | `app/services/whatsapp/*`, `app/jobs/webhooks/whatsapp_events_job.rb` | Covers BSUID, coexistence echoes, Flows, templates, health |
| WhatsApp media limits, window reminder | Zammad | `lib/validations/ticket_article_validator/whatsapp_message.rb`, `app/jobs/scheduled_whatsapp_reminder_job.rb` | Chatwoot has neither reminder nor strict one file validation |
| Messenger, Instagram | Chatwoot | `lib/integrations/facebook/*`, `app/services/{facebook,instagram}/*` | Echo handling, reauth, human agent window |
| Email fetch and threading | Chatwoot base, FreeScout rules | `app/services/imap/*`, `app/mailboxes/*`; FreeScout `FetchEmails.php` | Port the first, add behaviour of the second |
| Auto reply, bounce, loop detection | Zammad | `app/models/channel/filter/*` | One small rule per file, clear order |
| Widget protocol | Chatwoot | `app/controllers/api/v1/widget/*`, `app/javascript/sdk/IFrameHelper.js` | JWT visitor token and HMAC identity |
| Widget UI | Rocket.Chat | `packages/livechat/src` | MIT, Preact, TypeScript |
| Rules engine | Chatwoot | `app/services/automation_rules/*`, `lib/filters/filter_keys.yml` | One condition engine for filters, segments and rules; delayed runs done properly |
| Assignment | Chatwoot MIT v2 | `app/services/auto_assignment/*` | Fair limits, SKIP LOCKED, one job per inbox |
| SLA | Zammad and Chatwoot enterprise | `lib/escalation.rb`; `enterprise/` | Copyleft and commercial, so behaviour only |
| Filter engine | Twenty shared | `packages/twenty-shared/src/utils/filter/computeRecordGqlOperationFilter.ts` | MIT TypeScript, nested groups, relative dates, tests |
| Views | Twenty | `packages/twenty-server/src/engine/metadata-modules/view*` | One view record drives table, kanban, calendar, list |
| Contact merge | Twenty design, Rocket.Chat code | `common-merge-many-query-runner.service.ts`; `ContactMerger.ts` | Preview merge plus stored conflicts |
| Pipelines and activities | Krayin | `packages/Webkul/{Lead,Activity}` | MIT, minimal |
| Lead scoring | Odoo (predictive), Frappe and Horilla (rules) | `addons/crm/models/crm_lead.py`; `crm/automation/scoring.py`; `horilla_crm/scoring_rules` | Two scores: explainable points and learned probability |
| Lead conversion | EspoCRM | `application/Espo/Modules/Crm/Tools/Lead/ConvertService.php` | Prefilled forms, duplicate check, links kept |
| Attribution | Odoo utm, EspoCRM campaign log | `addons/utm`, `addons/link_tracker`; `CampaignLogRecord` | Origin fields plus event log |

## 3. Port list

### 3.1 Conversation core (Chatwoot, MIT) - rank 1

Tables to create, all with `tenant_id` and RLS:

- `contacts`: names, email, phone (E.164), identifier (external id), type visitor/lead/customer, blocked, company_id, last_activity_at, `additional_attributes`, `custom_attributes`, `verified_attributes`. Unique per tenant on lower(email) and identifier. Trigram index on name, email, phone.
- `contact_inboxes`: contact_id, inbox_id, `source_id` (phone, BSUID, PSID, IGSID, email or uuid), hmac_verified, random `pubsub_token`. Unique (inbox_id, source_id). One contact may hold several source_ids in one inbox; these are aliases.
- `conversations`: display_id per tenant, uuid, status open/resolved/pending/snoozed, priority, assignee_id, team_id, bot assignee, campaign_id, `waiting_since`, `first_reply_created_at`, `contact_last_seen_at`, `agent_last_seen_at`, snoozed_until, last_activity_at.
- `messages`: type incoming/outgoing/activity/template, content_type, private, status sent/delivered/read/failed, source_id, polymorphic sender, content_attributes, processed content without quotes. Cap 150,000 characters, 15 attachments.
- `inboxes` plus one channel table per provider. Encrypt tokens.

Rules to keep (`app/models/message.rb`, `conversation.rb`, `app/services/messages/status_update_service.rb`):

1. Incoming message reopens snoozed and resolved conversations. Resolved goes to pending if a bot is active. Muted stays closed.
2. `waiting_since` is set by the first unanswered incoming message and cleared by a human reply. Automation and campaign messages do not clear it.
3. `first_reply_created_at` is set only by the first public human reply.
4. Status moves forward only, except that failed is always accepted. Error text is kept only for failed.
5. A blocked contact produces a resolved conversation.
6. Limit messages per conversation per minute. This stops automation loops.
7. Never send if the message is private or already has a source_id.
8. Tab counts (mine, unassigned, all) come from one query with `COUNT(*) FILTER` (`app/finders/conversation_finder.rb`).

Change: Chatwoot does not make `messages.source_id` unique. Use a partial unique index on (inbox_id, source_id) and `ON CONFLICT DO NOTHING`.

### 3.2 WhatsApp Cloud API (Chatwoot, MIT) - rank 1

**Webhook** (`app/controllers/webhooks/whatsapp_controller.rb`, `concerns/meta_token_verify_concern.rb`)
- GET: compare `hub.verify_token`, echo `hub.challenge`.
- POST: `X-Hub-Signature-256` is `sha256=` plus HMAC-SHA256 of the raw body with the app secret, compared in constant time. Return 200 fast and queue.
- Find the channel by phone_number_id and display number together (`webhook_channel_finder_service.rb`).
- Change: refuse unsigned requests always, and loop over every entry, change, message and status.

**Incoming** (`incoming_message_base_service.rb` and helpers)
- Lock per inbox and sender (30 s). Dedupe by message id in Redis (1 day) and in the database.
- Types: text, button, interactive button_reply / list_reply / nfm_reply (Flow JSON), image, sticker, audio, voice, video, document, location, contacts, system, unsupported (131060). Reaction, ephemeral and request_welcome are skipped; we should store reactions.
- `referral` holds the click to WhatsApp ad data. Save it as an attribution touch.
- `context.id` is the reply target.
- Field `smb_message_echoes` carries messages sent from the phone app. Store as outgoing echo.
- Media: GET media id, read `url`, download with the bearer token. 401 means reauthorise.
- `system` events change the number or user id. Move the alias, do not create a contact.

**Identity**
- Business scoped user id matches `^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$`. Send it in `recipient` with `recipient_type` individual, not in `to`; Chatwoot notes that `to` returns 200 and silently drops the message.
- Authentication templates cannot go to a BSUID.
- Try number variants before creating a contact: Brazil with or without the 9, Argentina 549 and 54, Mexico 521 and 52 (`phone_normalizers`).

**24 hour window** (`app/services/conversations/message_window_service.rb`), counted from the last incoming message:

| Channel | Window |
|---|---|
| WhatsApp Cloud, Twilio WhatsApp | 24 h, then templates only |
| Messenger, Instagram | 24 h, or 7 days with the human agent tag enabled |
| TikTok | 48 h |
| API channel | configurable |
| Email, widget | none |

No incoming message ever means the window is closed. Check on the server at send time, not only in the composer.

**Outgoing** (`providers/whatsapp_cloud_service.rb`)
- POST `/{phone_number_id}/messages`. Upload media first and send by id; link sending hit error 131053.
- No caption on audio or sticker. Set filename on documents. `voice: true` for ogg audio.
- Up to 3 choices without descriptions become reply buttons, otherwise a list.
- Render markdown to WhatsApp style (`messages/markdown_renderers/whats_app_renderer.rb`).
- Change: use one Graph version constant. The Ruby code mixes v13, v14, v22 and v24. Send every attachment; Chatwoot sends only the first.

**Templates** (`cloud_template_sync_service.rb`, `template_processor_service.rb`, `populate_template_parameters_service.rb`)
- Page through `/{waba}/message_templates` with `paging.cursors.after`. Subcode 2388339 means wrong account id.
- Match on name, language and approved. Support named and numbered parameters.
- Text 1000, coupon code 15, URL 2000 characters. Skip a recipient if a variable renders blank.

**Setup and health** (`embedded_signup_service.rb`, `webhook_setup_service.rb`, `health_service.rb`)
- Code exchange, phone info, register with 6 digit pin (skip for coexistence), subscribe the WABA, then set a per number callback override.
- Poll quality_rating, messaging limit, status, throughput and name_status. Warn on yellow or red, pause campaigns on banned, restricted, rate limited or flagged.

**Campaign send** (`oneoff_campaign_service.rb`, `jobs/campaigns/send_whatsapp_batch_job.rb`): cursor batches of 100. I saw no throttle or opt out check in this path, so we must add both.

### 3.3 Automation, macros, canned replies (Chatwoot, MIT) - rank 1

- Condition: `{attribute_key, filter_operator, values, query_operator, custom_attribute_type}`. Allowed attributes and operators come from `lib/filters/filter_keys.yml`. SQL is parameterised.
- Events: conversation created, updated, opened, resolved; message created. `attribute_changed` checks from and to.
- Actions: message, labels, assign agent or team, status, priority, webhook, note, transcript, attachment, WhatsApp template.
- Loop control: ignore events caused by automation, activity messages and auto reply mail. One failed action does not stop the others.
- Delayed rules (`automation_rule_pending_execution.rb`): 10 to 43,200 minutes, unique on (rule, conversation, episode_key). The episode key names the state being waited on, for example `awaiting_agent:<time>`. At run time recheck rule, episode and conditions. Expire after 3 days. Maps cleanly to pg-boss with a singleton key.
- Macros use the same action service, personal or global.
- Canned replies: short code, "/" trigger, ranked starts with, contains, content; variables.
- Change: use the nested filter groups from 3.7 instead of the flat AND/OR list.

### 3.4 Assignment and SLA

Port (MIT): online agents only; order by earliest created or longest waiting; limit per agent per window (default 100 per 3600 s); skip conversations older than 168 h; claim with `FOR UPDATE SKIP LOCKED`; one job per inbox; run on open, resolve, snooze and every 30 minutes. Rocket.Chat `Users.getNextAgent` shows least busy selection as one atomic update (MIT).

SLA behaviour spec (write our own):
- Policy: first response, next response, resolution, in seconds, with a business hours flag.
- First response due from creation. Next response due from `waiting_since`, only after the first reply. Resolution due from creation.
- Walk open windows in the inbox time zone. Zammad also removes time spent in paused states and recalculates when the policy or calendar changes.
- Store the next due time on the conversation so the list can sort by it. One miss event per type, and per unanswered message for next response.
- On resolve: hit if no misses, else missed. Notify assignee, participants and admins.

### 3.5 Messenger and Instagram (Chatwoot, MIT) - rank 2

- Messenger fields: messages, message_deliveries, message_echoes, message_reads, standby, messaging_handovers, messaging_postbacks.
- Delay echoes 2 s so our own send is saved first. Ignore echoes with our app id. Echoes from other apps are outgoing messages.
- Lock per sender and recipient.
- Profile lookup may fail (Messenger 2018218; Instagram 230, 9010, 100). Create the contact with a fallback name.
- Instagram: accept `messaging` and `standby`; handle deleted, unsupported, story reply, story mention, reel, post and share. Echo swaps sender and recipient.
- Instagram token: refresh when at least 24 h old and under 10 days from expiry, with compare and swap under a lock. Error 190 means reauthorise.
- Send text and each attachment as separate calls. Keep every returned id; Chatwoot keeps only the last.
- After repeated auth errors mark the channel, email the admin and stop processing (`app/models/concerns/reauthorizable.rb`).

### 3.6 Email - rank 1

**Port from Chatwoot (MIT)**: OAuth IMAP and SMTP for Google and Microsoft, headers first in batches of 500, full body with PEEK, 60 s per mail, skip a mail after 3 failures in 6 h, advisory lock on (inbox, message id), `cid:` image replacement. Outgoing Message-ID carries conversation uuid and message id. Set In-Reply-To and rebuilt References.

**Change**: track UID and UIDVALIDITY instead of searching since yesterday. Accept mail with no Message-ID by making a stable hash. Verify SMTP certificates; the default there is none.

**Threading order**: signed reply address, In-Reply-To, References, then new conversation. Stay inside the inbox unless the signed address matched.

**Behaviour to add from FreeScout (AGPL, write our own)**
- Sign outgoing Message-IDs with an HMAC. Accept an unsigned match only if the sender already takes part in the conversation. Without this, anyone who has seen a Message-ID can enter the thread.
- Put a hidden marker with the message id in the body, because some providers rewrite Message-ID.
- Same Message-ID with a different Date header is a new mail.
- One mail to several of our mailboxes makes one conversation in each.
- Skip our own reply when it returns through a CC address.
- Reply cutting: test all known client separators (Gmail, Outlook, Yahoo, Proton, QQ, Apple cite, own marker), ignore any that leave no text, keep the shortest result. Do not cut Gmail inline answers or forwarded mail.
- Retry search without a charset for Microsoft servers. Skip folders that cannot be selected. Add a small delay between mailboxes. A single unreadable mail must not end paging.

**Behaviour to add from Zammad (AGPL, write our own)**
- No auto reply if any of these is present: List-Unsubscribe, X-Loop yes, Precedence bulk/list/junk, Auto-Submitted generated or replied, X-Auto-Response-Suppress all, or a Message-ID from our own domain.
- Out of office has its own flag, separate from auto reply.
- Bounce: read the attached original, find its Message-ID, attach the bounce to that conversation. Status 5.1.1 marks the address as undeliverable, but only when the message had one recipient.
- Closed conversation policy per inbox: reopen, always new, or new after a set time.

**Zulip (Apache-2.0, may port)**: recipient header order X-Gm-Original-To, Delivered-To, Envelope-To, Resent-To, Resent-CC, To, CC; subject prefix stripping (RE, AW, SV, FWD); decoding of attached mail; use "." not "+" in token addresses because Google Groups drops "+". It relies on the Python `talon` library for quotes, so that part does not port.

### 3.7 Filters and views - rank 1

**Reuse** `packages/twenty-shared/src/utils/filter` and `src/types/{ViewFilterOperand,FieldMetadataType,RecordGqlOperationFilter}.ts` (MIT). Copy the needed files rather than adding the package, since it brings `ai`, `typescript`, `esbuild` and `react-router-dom`. Replace the last step so it outputs Drizzle SQL. Exclude the five `RowLevelPermissionPredicate*` files marked Enterprise. `utils/email/isWorkDomain.ts` has a free mail provider list, useful for company matching.

**View record spec** (Twenty server is AGPL, write our own)
- View: object, name, icon, type (table, kanban, calendar, list), position, private or shared, owner, compact, open record in side panel or page, group by field, hide empty groups, column width, load limit per group, kanban total (operation and field).
- Children: fields (visible, width, order, footer total), filters (field, operator, value, group), filter groups (AND/OR, parent), sorts, groups (value, visible, order).
- Use the same filter JSON for saved views, contact segments, automation and reports.

### 3.8 CRM model - rank 1

| Table | Main fields | Taken from |
|---|---|---|
| people | first, last, primary email, extra emails, phones, title, company_id, owner_id, lifecycle, score, temperature, source fields | Twenty, Frappe |
| companies | name, primary domain (unique), size, revenue, address, owner_id | Twenty, Chatwoot |
| pipelines | name, is_default, rotten_days | Krayin |
| pipeline_stages | pipeline_id, name, position, probability, type open/won/lost, colour | Krayin, Frappe |
| deals | name, amount and currency, close date, pipeline, stage, probability, owner, company, lost reason, notes, closed_at | Krayin, Espo |
| deal_people | deal, person, role | Espo |
| deal_stage_history | from, to, entered, left, seconds, user | Frappe |
| activities | type call/meeting/note/task/system, title, body, start, end, done, assignee | Krayin |
| activity_targets | activity_id and person, company or deal | Twenty |
| timeline_events | happened_at, actor (user, automation, API, AI), type, target ids, linked record, cached name, diff | Twenty |
| custom_field_definitions | object, key, type, options, required, unique, regex, order | Chatwoot, Krayin |

Decisions:
- One `people` table with a lifecycle stage. No separate lead table. Twenty has none either; Espo, Odoo and Frappe pay for it with copy logic at conversion.
- Custom values in JSONB with definitions and expression indexes. Krayin EAV needs a row per value and joins to filter. Twenty creates real columns per workspace, which clashes with shared tables and RLS.
- Relate email and chat threads to several records through a target table, not one foreign key.

**Timeline behaviour** (Twenty): store only the diff. Merge into an existing event if record, actor, type and linked record match within 10 minutes. Take a lock first. Skip fields marked not audited.

**Rotting deals**: Krayin counts from creation, so an active old deal looks rotten. Count from the last stage change or last activity.

### 3.9 Duplicates and merge - rank 2

Detection spec:
- Person: email exact (any stored email), phone exact in E.164, LinkedIn URL, first and last name together. Company: domain, then name. Twenty ignores values under 3 characters.
- Odoo also matches company mail domain but drops any rule returning 21 or more records, because such a match says nothing. Keep this guard.
- Show up to 5 on create and let the user continue (Espo). Horilla adds allow or block per rule for create and edit.
- Fuzzy names: use `pg_trgm`. None of the assigned repos has working fuzzy matching.

Merge spec:
- 2 to 9 records, one winner, preview first (Twenty `dryRun`).
- Winner value stays if not empty, else first non empty. Union emails, phones, links and multi select.
- Move every relation in one transaction. If a move breaks a unique key, drop the duplicate child row.
- Refuse if a field the user cannot read would lose data.
- Soft delete the losers and keep a merge record. Odoo limits normal users to 5 at once and ranks the winner by stage, then probability.
- Move conversations, messages and channel aliases with `app/actions/contact_merge_action.rb` (Chatwoot, MIT).
- Port `apps/meteor/server/lib/omnichannel/contacts/ContactMerger.ts` and `resolveContactConflicts.ts` (MIT). Different values become stored conflicts for a person to resolve. `mergeContacts.ts` beside it is an empty stub; the real one is in `ee/`.

Automatic merge only on verified identity (`contact_identify_action.rb`): a different external id blocks it, and a phone match is blocked if emails differ.

### 3.10 Lead scoring - rank 2

**Points score** (Horilla, Frappe behaviour): rules hold criteria, criteria hold conditions and points to add or subtract. Recalculate on record change and when rules change. Frappe adds engagement changes under a row lock with minimum, maximum and a reason, and maps totals to cold, warm, hot. Its sample flow gives work email 15, known company 10, senior title 15, large company 10, warm at 25, hot at 45. Reply within 3 days adds 15, silence takes 10. Store every change with its reason so the user can see why.

**Win probability** (Odoo behaviour, small enough to write in SQL and TS)
- Table: tenant, team, field, value, won_count, lost_count.
- Default fields: phone quality, email quality, state, country, source, language, tags. Stage is always used.
- New rows start at real count plus 0.1, so no probability is zero.
- Won adds to every stage. Lost adds only to the current and earlier stages. Reopening subtracts.
- Score = P(won) times each P(value given won), the same for lost, then won / (won + lost). Clamp to 0.01 and 99.99.
- Ignore tags with under 50 closed deals. Use all data if the team has none. No score until there is at least one won and one lost.
- Per field ratio over 0.5 is a positive sign. Show these as reasons.
- Update counts on close, rebuild by a scheduled job. A manually set probability must not be overwritten.

### 3.11 Conversion and capture - rank 2

Behaviour (Espo): prefill company, contact and deal forms from matching fields plus an explicit map; the user picks which to create; check duplicates; keep links back to the origin; copy the activity. In our single table model this becomes: set lifecycle, link or create the company, create a deal, keep attribution.

Form capture (Espo `LeadCapture`): API key per form, allowed field list, captcha, duplicate check against leads and contacts, optional double opt in with expiry, target list, campaign log entry.

From mailbox sync (Twenty `contact-creation-manager`): skip own addresses and team members, group by email, create the company only for work domains, restore soft deleted people instead of duplicating, retry one by one after a unique conflict.

### 3.12 Attribution - rank 2

- UTM entities: campaign, medium, source, with case insensitive find or create (Odoo). Odoo keeps cookies 31 days and overwrites them when a parameter changes, so it is **last touch only**.
- Our design: `touches` (visitor or person, time, channel, campaign, source, medium, content, term, click ids, referrer, landing page, message or ad id). Save first and last touch on person and deal. Compute other models from touches.
- Event log per campaign (Espo): sent, opened, clicked, bounced, opted in, opted out, lead created. Revenue is the sum of won deals with that campaign.
- Short links (Odoo): code, target, UTM values, click rows; add UTM on redirect, with an option not to for external sites.
- Feed the WhatsApp `referral` object and form ids into the same table.

### 3.13 Widget - rank 2

Chatwoot protocol (MIT):
- Loader injects an iframe. Messages are prefixed strings with JSON, and the source window is checked.
- Visitor token: HS256 JWT with source_id and inbox_id, 180 days, sent in `X-Auth-Token` with the public website token.
- `allowed_domains` becomes CSP `frame-ancestors`.
- Known users: HMAC-SHA256 of the user id with an inbox secret, optional or required. Unverified visitors see only their own conversation.
- Realtime uses a random pubsub token per visitor. Client `echo_id` supports optimistic messages. Presence expires after 90 s for visitors and 20 s for agents.
- Offline visitors get an email digest after 2 minutes, at most once an hour, only if they have not seen the reply.

Take UI parts and trigger conditions (page URL, time on site, chat opened, registered) from Rocket.Chat `packages/livechat/src` (MIT). Change: create the contact on first message, not on page load.

### 3.14 UX patterns worth having

No subtitle or description under page headers, in line with the product rule.

- **Inbox**: three panes. Tabs Mine, Unassigned, All with counts. Views for mentions, participating, unattended. List card shows channel, priority, labels, unread and SLA time.
- **Composer**: Reply and Note tabs, "/" canned replies, "@" mentions, variables, template picker that replaces the box when the window is closed, with the reason shown.
- **Contact panel**: details, previous conversations, deals, macros, merge.
- **Record page**: fields on the left, timeline, tasks, notes, emails and files in tabs. Open in a side panel from lists.
- **Kanban**: column total and count, drag to change stage, hidden columns, load more per column, card field settings, asks for a lost reason when dropped on lost.
- **Views**: tabs for saved views, unsaved change marker with Save or Save as new, private or shared.
- **Filters**: simple chips, plus an advanced builder with nested groups.
- **Merge**: columns side by side, choose the winner, live preview.
- **Follow up list** (Frappe `crm_inbox_item`): snooze until a time or until reply.
- **Keyboard**: Ctrl+K switcher and a shortcut sheet.

`twenty-ui` (MIT, React 19, Base UI) has good primitives but no table or kanban; those are in the AGPL front end.

## 4. Things READMEs do not tell you

**Chatwoot**
- WhatsApp processing reads only the first entry, change, message and status. Batched webhooks lose data. Zammad has the same fault.
- A manual WhatsApp channel without an app secret accepts unsigned webhooks and only logs a warning.
- Messenger read and delivery watermarks are milliseconds but are treated as seconds, so all sent messages get marked.
- The first widget load without a valid token creates a contact, even if the visitor never writes (`app/controllers/widgets_controller.rb`). Known crawlers are skipped. Stale contact removal jobs exist in `app/jobs/internal`.
- A signed JWT identity strategy with several keys exists in `app/services/contact_identity` but is not in the default list.
- SLA, capacity limits and balanced assignment are under `enterprise/`. Do not port that code.
- Saved filters are per user only. There is no automatic duplicate finder.

**Twenty**
- The MIT packages have MIT licence files, but `twenty-shared` still holds five files marked Enterprise. Check headers file by file.
- `probability` on opportunity is deprecated and I found no lead scoring. Stage is a select field, so there are no separate pipelines.

**Krayin**
- Marketing campaigns email every person with an address. There is no audience or unsubscribe check in `Marketing/src/Helpers/Campaign.php`, and a campaign with no event date is picked up again on each daily run. Do not port.
- References are matched with LIKE on JSON. No person merge found.
- A 2026 migration flattens email threads because nested replies had disappeared from view. Store a thread root id from the start.

**Horilla**
- "Phonetic" and "edit distance" exist only as choices. "Fuzzy" is a case insensitive contains.
- The `EmailActivityScoring` model is not used by the score calculation.

**Odoo**: scoring uses only leads created after a start date, set to 8 days before install. A new install has no useful probability until deals close.

**Frappe CRM**: a WhatsApp chat may belong to one lead or deal only. This avoids replies landing on two records; copy the rule.

**Zammad**: sends an optional reminder one hour before the WhatsApp window ends. Limits it encodes: image 5 MB, audio and video 16 MB, document 100 MB, sticker 500 KB, one attachment per message.

**Baileys**: now a monorepo with a Rust and WebAssembly core. Session state is large and changes often, so the file based store is a poor fit for multi tenant use. If offered at all: separate process, tenant opt in with a clear ban warning, no campaigns.

**Unofficial WhatsApp in general**: a ban hits the customer's own number. Cloud API coexistence echoes already cover the usual reason people want these libraries, which is keeping the phone app.

## 5. Suggested build order

1. Conversation tables, message lifecycle, email channel.
2. WhatsApp Cloud with templates and the window rule.
3. People, companies, deals, timeline, filter engine and views.
4. Automation, macros, canned replies, assignment.
5. Messenger, Instagram, widget.
6. Duplicates and merge, points score, attribution, SLA.
7. Win probability once tenants have closed deals.
