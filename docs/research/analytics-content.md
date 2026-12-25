# Analytics, BI, CMS, commerce and UI patterns

How this was checked: source read from the bare clones with `git show`, `git grep` and `git ls-tree`. No repo was installed, built or run, and no test suite was executed; "has tests" means test files are present. Facts marked [docs] come from official vendor documentation on the web, not from a clone. Facts marked [unverified] are flagged where they matter.

Paths are relative to the root of the repo named in the row or heading.

---

## 1. Verdict table

| Repo | Licence of the useful part | State of the code | Verdict | Reason |
|---|---|---|---|---|
| umami-software/umami | MIT, whole repo | Active (v3.5.1), Postgres through Prisma, unit tests beside the lib and tracker files | **Reuse code** | Only product here that is both permissive and Postgres native. `src/tracker/index.ts`, `src/app/api/send/route.ts`, `src/lib/collection-session.ts`, `src/lib/date.ts`, `src/queries/sql/**`. Skip its attribution and channel code |
| PostHog/posthog | MIT outside `ee/` | Very active, broad tests. ClickHouse and HogQL, so the SQL does not transfer | **Reuse code** (rules, data, algorithms) | Best channel rules `posthog/hogql/database/schema/channel_type.py`, best attribution `products/marketing_analytics/backend/hogql_queries/attribution_weights.py`, best palette spec `frontend/src/lib/components/CommandKSearch/COMMAND_K_SEARCH_UX.md`, Shopify and WooCommerce sources |
| plausible/analytics | AGPL-3.0 server and dashboard. `tracker/` is MIT (`tracker/LICENSE.md` points to `npm_package/LICENSE.md`). `extra/` is separate | Active, Elixir and ClickHouse | **Learn behaviour only**, except the tracker | Best salt handling (`lib/plausible/session/salts.ex`), best comparison and time label contract (`lib/plausible/stats/comparisons.ex`, `query/result.ex`), best period control |
| rybbit-io/rybbit | AGPL-3.0 | Active, ClickHouse | **Learn behaviour only** | `server/src/services/tracker/botBlocking/*`, `server/src/api/analytics/utils/sessionAttribution.ts`, filter chips and install empty state |
| Openpanel-dev/openpanel | AGPL-3.0 core, MIT `packages/sdks/*` | Active, ClickHouse | **Learn behaviour only** | `packages/core/src/modules/ingest/src/bots/suspicion.ts`: flag instead of block |
| swetrix/swetrix | AGPL-3.0, MIT `packages/tracker-js` | Active | **Learn behaviour only** | `utils/clickIdSources.ts` click id inference; `bot-detection.service.ts`. Revenue adapters exist only under `backend/apps/cloud` |
| matomo-org/matomo | GPL-3.0 | Mature PHP and MySQL | **Learn behaviour only** | `plugins/Referrers/Columns/Base.php` referrer order. Attribution is a paid plugin, not in the repo |
| metabase/metabase | AGPL plus commercial terms for enterprise | Active, Clojure | **Optional external connector** | Result contract `frontend/src/metabase-types/api/dataset.ts` is worth learning. Too large to embed |
| apache/superset | Apache-2.0 | Active, Python and React | **Learn behaviour** (copying allowed) | `superset/charts/schemas.py` response fields; staged filter bar. Python backend, antd UI |
| getredash/redash | BSD-2-Clause; `redash/utils/ssrf` is Apache-2.0 | Maintained | **Learn behaviour**, port the SSRF idea | `redash/query_runner/__init__.py` typed columns; `redash/utils/ssrf/__init__.py` |
| payloadcms/payload | MIT | Active. Clone is 4.0.0-beta.15, npm latest is 3.97.0 | **Reuse code** (content model and converters) | `templates/website/src/collections/Pages/index.ts`, `templates/website/src/blocks/*`, `packages/richtext-lexical/src/features/converters/*`. The editor itself is tied to Payload admin |
| directus/directus | **MSCL-1.0-GPL (Monospace, 2026)**, forbids competing use, has licence key limits | Active, Vue | **Skip** | Not a permissive licence. Editor is Editor.js inside Vue |
| strapi/strapi | MIT outside `ee/` | Active | **Skip** | Blocks editor under `packages/core/content-manager/admin/src/pages/EditView/components/FormInputs/BlocksInput/` is wired into its admin. Nothing better than Payload |
| TryGhost/Ghost | MIT | Active. Koenig now lives in the same repo under `koenig/` | **Use as npm dependency** for Ghost conversion, plus **connector** | `@tryghost/kg-lexical-html-renderer`, `@tryghost/kg-html-to-lexical`, webhook signing, Admin API auth |
| WordPress/WordPress | GPL-2.0-or-later | Mature | **Optional external connector** | REST API and application password handoff in `wp-admin/authorize-application.php` |
| medusajs/medusa | MIT except `packages/modules/rbac/`, `packages/modules/providers/auth-oidc/`, `packages/modules/audit/` | Active, TypeScript | **Connector**, reuse some admin UI | Events in `packages/core/utils/src/core-flows/events.ts`; admin search and filter components. No outbound webhooks |
| saleor/saleor | BSD-3-Clause | Active, Python GraphQL | **Connector** | `saleor/webhook/transport/*` is clear and complete |

---

## 2. Best of breed per capability

### 2.1 Collection and tracker: Umami

Files: `src/tracker/index.ts`, `errors.ts`, `error-utils.ts`, tests `index.test.ts` and `popstate-hash.test.ts`; build `rollup.tracker.config.js`.

- Config by `data-*` attributes or `window.umamiConfig`: website-id, host-url, auto-track, auto-pageview, do-not-track, exclude-search, exclude-hash, domains, tag, distinct-id, salt, salt-rotation, before-send, errors, performance, fetch-credentials.
- Sends `{type, payload}` by `fetch` with `keepalive`, credentials omitted. Headers `x-umami-website-id`, `x-umami-hostname`, `x-umami-cache`. Response `{cache, sessionId, visitId, disabled?}`. The cache token stays in memory, so there is no cookie and no storage write.
- Hooks `pushState`, `replaceState`, `popstate`; ignores hash-only popstate; waits 300 ms after a route change so the title settles.
- Declarative clicks: `data-umami-event` plus `data-umami-event-*`. With an async before-send it holds same-tab link navigation until the event is sent.
- API `track(name | object | fn, data)` and `identify(id, data)`. Opt out through localStorage `umami.disabled`.
- Web vitals (TTFB, FCP, LCP, CLS by session window, INP p98) sent once, at 10 s, on hidden, or on pagehide.

What to add, because Umami lacks it:

- **Engagement time.** Umami visit time is last event minus first event, so a one page visit is always 0 s. Plausible's MIT `tracker/src/engagement.js` sends an engagement event on hide, blur and SPA navigation, with max scroll depth and visible, focused time, only when scroll grew or at least 3 s passed.
- **Capture the URL when the route changes**, not when the 300 ms timer fires. As written, two navigations inside 300 ms report the last URL twice.

### 2.2 Collect endpoint: Umami

Files: `src/app/api/send/route.ts`, `request-schema.ts`, `src/app/api/batch/route.ts`, `src/lib/detect.ts`, `src/lib/ip.ts`.

Order of work: parse with zod; verify the `x-umami-cache` JWT (type `cache`, same website) to skip the website lookup and session insert; read client info; bot check; IP, CIDR and ASN ignore lists; resolve session; insert session with `on conflict do nothing`; save the event.

- Exactly one of website, link or pixel. Types: event, identify, performance, error.
- Names and tags may not start with `=`, `+`, `-`, `@`, tab or CR (CSV formula injection). Event data depth max 32, number below 1e15, revenue below 1e14.
- Bots (`isbot` on the user agent) get HTTP 200 with a dummy body. Ignored IP or ASN gets 403.
- Batch: array max 500, processed in sequence through the same handler.
- Stores five UTM fields and gclid, fbclid, msclkid, ttclid, li_fat_id, twclid. Self referrals are dropped.
- Geo from edge headers (Cloudflare, Vercel, CloudFront, EdgeOne), then a MaxMind GeoLite2 file. `src/lib/ip.ts` walks the trusted proxy chain right to left and parses RFC 7239.
- Short links `src/app/(collect)/q/[slug]/route.ts` and pixels `(collect)/p/[slug]/route.ts` reuse the same handler. Cheap way to get link tracking and email open pixels in one pipeline.

**Security change needed:** the payload can override `ip` and `userAgent` with no auth. Accept those fields only with a server API key.

### 2.3 Sessions and salts: Plausible's design on Umami's code

| | Umami | Plausible | Take |
|---|---|---|---|
| Salt | Deterministic hash of the period start and app secret | Random 16 bytes, stored | Random, stored |
| Rotation | Monthly by default (day, week, month or fixed) | Daily | Daily |
| Deletion | Never; anyone with the app secret can recompute it and brute force IPs | After 48 h | After 48 h |
| Boundary | Visitor id changes at the boundary | Looks up with current, then previous salt, so midnight does not split a session | Current then previous |
| Session window | 30 min from token issue, which is not refreshed, so it is measured from visit start | 30 min idle | 30 min idle |

- Umami ids: `sessionId` is a uuidv5 over a sha512 of source id, IP, user agent, salt, distinct id and secret. `visitId` is a uuidv5 of session id and hour. So Umami's `session` table means "visitor in this month" and `visit_id` is the real session. Rename when porting: `visitor` and `session`.
- Identity: `src/queries/sql/sessions/tryClaimAnonymousSession.ts` uses `pg_advisory_xact_lock` plus a `session_link` table so two known people never share one anonymous session. Port this.
- Consequence to show honestly in the product: with daily salts, unique visitors over more than one day is a sum of daily uniques unless visitors are identified. Retention, multi-day attribution and lookback only work for identified people. Our CRM contact id should be the distinct id (from form submit, email click token, login).

### 2.4 Bot filtering: layered score, record rather than drop

Umami only has `isbot`. Better behaviour, all from AGPL repos, so write our own:

- Rybbit: five layers (UA pattern, header heuristics, client signals sent by the tracker, bot ASN, rate anomaly). Detection is separate from enforcement. Rules can run in shadow. API key ingestion bypasses the layers.
- OpenPanel: mark as suspicious only when at least two different categories agree (for example datacentre ASN and header anomaly). Store the reasons on the event. Strip client-supplied versions of those fields.
- Plausible: named drop reasons (bot, spam referrer, datacentre IP, threat IP, site blocklists, hostname allowlist). 200 ms cap on UA parsing, with a cache.
- Swetrix: probe paths such as `/.env` and `/.git` as a signal; per project IP allowlist.

Recommendation: `isbot` match drops the event and increments a counter by reason. Everything else sets `bot_score` and `bot_reasons`, and reports exclude flagged rows by default.

### 2.5 Schema and indexes: Umami shape, changed for our scale

Source: `prisma/schema.prisma`.

- `website_event` carries visit id, url path and query, referrer, five UTM, click ids, event type, event name, tag, hostname, web vitals.
- `event_data` and `session_data` are key/value rows with typed columns (string, number, date).
- `revenue` has event id, currency, numeric(19,4).
- `segment` holds saved segments and cohorts as JSON parameters; `annotation` holds chart notes.

Changes:

1. `workspace_id` first on every table and index, with RLS.
2. Range partition events by month on `created_at`. Umami has no partitioning.
3. Umami puts 14 indexes on the event table. Keep `(workspace_id, site_id, created_at)`, `(site_id, session_id, created_at)`, `(site_id, visitor_id, created_at)` and a partial index on `event_name` for custom events. Serve dashboards from daily rollups.
4. Store `channel`, `source` and `medium` on the session at ingest. Umami computes channels at query time.
5. Use `jsonb` for event properties, with a GIN index only if needed, in place of the key/value tables.

### 2.6 Report SQL: Umami

All under `src/queries/sql/`.

| Report | File | Notes |
|---|---|---|
| Totals | `getWebsiteStats.ts` | Bounce is one pageview and no custom event |
| Series | `pageviews/getPageviewStats.ts` | `{x, y}` rows |
| Breakdown | `pageviews/getPageviewMetrics.ts` | `getPageviewExpandedMetrics.ts` returns bounces and total time hard coded to 0 on the Postgres path. Compute them |
| Funnel | `funnels/getFunnel.ts` | Window in minutes, strict next-event mode, wildcard steps, per step property filters, median step time by `percentile_disc`, breakdown by device, browser, OS, country (top 10). Returns NaN with zero entries |
| Journeys | `journeys/getJourney.ts` | `row_number` per visit pivoted to seven steps, limit 100, optional start and end step |
| Retention | `retention/getRetention.ts` | Daily cohort, day 0 to 31. Breaks at the salt boundary |
| UTM | `utm/getUTM.ts` | `{utm, views}`, limit 50 |
| Revenue | `revenue/*.ts`, `events/saveRevenue.ts` | Sum, count, average, unique, ARPU in one currency. No conversion. Refunds ignored: rows need revenue above 0 |
| Heatmap, replay, vitals | `heatmap/*`, `replays/*`, `performance/*` | Working code; leave for later |

The builder `src/lib/prisma.ts` (with tests) turns `{{param::type}}` into bound parameters and builds date, filter, cohort and property SQL. It interpolates `orderBy`, unit and timezone directly. If ported, whitelist all three. With Drizzle, port the SQL and drop the builder.

### 2.7 Channel classification: PostHog

| | PostHog | Plausible | Matomo | Umami |
|---|---|---|---|---|
| Licence | MIT | AGPL | GPL | MIT |
| Lookup data | 1,559 rows: 1,533 sources, 26 mediums | GA4 CSV of 819 domains plus about 29 | Search engine and social lists | Short domain lists |
| Paid versus organic | Yes, for search, social, video, shopping | Yes, close to GA4 | No, types only | Yes, but faulty |
| AI assistants | 46 sources | Yes | Yes, checked first | Partial |
| Custom rules per team | Yes, evaluated first | No | No | No |
| Tests | Yes | Yes | Yes | Yes (`getChannelMetrics.test.ts`), but the rules are still wrong |

**Use PostHog.** Files: `posthog/hogql/database/schema/channel_type.py`, `posthog/models/channel_type/channel_definitions.json`, `posthog/models/channel_type/ai_sources.py`, tests `posthog/hogql/database/schema/test/test_channel_type.py`.

Rule order to port:

1. Custom rules. Fields: utm_source, utm_medium, utm_campaign, url, hostname, pathname, referring domain. Operators: exact, is_not, is_set, is_not_set, icontains, not_icontains, regex, not_regex. AND or OR.
2. Campaign contains `cross-network`: Cross Network.
3. **Paid** if medium is cpc, cpm, cpv, cpa, ppc, retargeting or starts with `paid`, or a gclid or gad_source exists. Then: source lookup; shopping campaign pattern; medium lookup; referrer lookup; `gad_source=1` is Paid Search; video campaign; fbclid is Paid Social; otherwise Paid Unknown.
4. **Direct** when there is no referrer, source, medium or click id.
5. **Organic**: source; shopping; medium; referrer; video; medium ending in `push`; fbclid is Organic Social; Referral; Unknown.

Improve with behaviour from the others (write our own code):

- Plausible trusts gclid only when the source is Google, and msclkid only when Bing. It also canonicalises aliases (`ig` to Instagram) and lets utm_source beat the referrer.
- Swetrix infers source and medium from click ids when UTMs are missing. Ids seen: gclid, gbraid, wbraid, dclid, msclkid, yclid, fbclid, ttclid, twclid, li_fat_id, epik, rdt_cid, scclid, mc_cid. An explicit UTM always wins.
- Rybbit uses the first non-empty attribution in the session, not only the landing event, and adds an Internal channel for same-site traffic.
- fbclid is on organic Facebook links too. It is never proof of paid.

Known bug, do not copy: in PostHog custom rules, several values under `is_not` are combined with OR, so the condition is nearly always true. Combine with AND.

Do not use Umami's `getChannelMetrics.ts`: `utm_medium LIKE 'p%'` counts push, podcast, print and post as paid; `utm_source=google` is always paid; `t.co` is matched as a substring.

### 2.8 Attribution: PostHog

Files in `products/marketing_analytics/backend/hogql_queries/`: `attribution_weights.py`, `attribution_base.py`, `attribution_table_query_runner.py`, `attribution_paths_query_runner.py`, `session_breakdown_base.py`. Window setting: `posthog/models/team/team_marketing_analytics_config.py`.

- A touchpoint is a **session**, deduplicated, not a pageview.
- Five models: first, last, linear, time decay (half life is a quarter of the window, at least one day, normalised), position based (40/20/40; two touches 50/50; one touch 100).
- Weights per conversion always sum to 1.
- Lookback 1 to 90 days. Touchpoints are read from range start minus lookback.
- Find converters first, then load only their touchpoints.
- Cap 500 touchpoints and 500 conversions per person, keeping the latest. The exact conversion total is counted separately so the cap never changes headline numbers.
- "Exclude direct" and "exclude unattributed" run **before** weighting, so credit moves to the remaining touches.
- The table shows all models side by side, plus influenced conversions and a footer "attributed N of M".

Umami `attribution/getAttribution.ts` is not usable: first and last click only, no lookback, no revenue credit, last click takes the last event of any kind (usually with no UTM), and single event conversions drop out. Plausible has no multi-touch model. Matomo's is a paid plugin.

Also useful: `services/utm_audit.py` compares campaigns that spent money with UTM values actually seen and lists spend at risk. Strong feature for a marketing product and simple to build once ad spend is synced.

### 2.9 Query result shapes

What each repo returns:

- Umami stats: `{pageviews, visitors, visits, bounces, totaltime, comparison:{...same}}`. Series: `{pageviews:[{x,y}], sessions:[{x,y}], startDate, endDate, compare:{...}}`. Breakdown: `[{x,y}]`.
- Plausible: `{results:[{dimensions, metrics}], comparison_results, meta, query}`. Meta has `time_labels`, `comparison_time_labels`, `partial_time_labels`, `present_index`, `total_rows`, metric warnings.
- Metabase: `data.cols` (name, display name, base and semantic type) with `data.rows` as arrays, `rows_truncated`, `results_timezone`, `running_time`.
- Redash: `{columns:[{name, friendly_name, type}], rows:[{...}]}`; six types: integer, float, boolean, string, datetime, date.
- Superset: `data`, `colnames`, `coltypes`, `rowcount`, `is_cached`, `cached_dttm`, `applied_filters`, `rejected_filters`, `detected_currency`, `warning`.

Recommended single contract for every chart, table and AI answer:

```ts
type QueryResult = {
  columns: { key: string; label: string; type: 'string' | 'number' | 'date' | 'percent' | 'duration' | 'currency'; currency?: string }[];
  rows: Record<string, string | number | null>[];
  totals?: Record<string, number | null>;
  comparison?: { from: string; to: string; rows: Record<string, string | number | null>[]; totals?: Record<string, number | null> };
  meta: {
    from: string; to: string; timezone: string;
    interval?: 'minute' | 'hour' | 'day' | 'week' | 'month';
    partial?: string[];          // buckets not finished yet
    totalRows: number; truncated: boolean; computedAt: string;
    warnings?: { metric: string; code: string }[];
  };
};
```

Rules: comparison rows line up by bucket index; unfinished buckets are listed so charts dash them; `null` means not computable and is never shown as 0.

Dates: port Umami `src/lib/date.ts` (tests exist). It has range strings (`7day`, `0month`, `range:start:end`), previous and year-over-year offsets that compare only elapsed whole hours of an unfinished period, `generateTimeSeries` gap fill and `alignCompareSeries`.

### 2.10 Content model and editor

**Page model: Payload website template (MIT).** `Pages` has title, a `hero` group, `layout` as an ordered list of typed blocks (CallToAction, Content, MediaBlock, Archive, FormBlock), a `meta` group (title, description, image), `publishedAt`, `slug`. Versions: drafts, autosave, scheduled publish, max 50 versions per document. Content block columns take a width of one third, half, two thirds or full. The link field is either an internal reference or a URL. Keep these ideas: a fixed block list, a zod schema per block, one renderer component per block (`RenderBlocks.tsx`).

**Editor options:**

| Option | Licence | Finding |
|---|---|---|
| `@tiptap/core` and `@tiptap/react` | MIT (npm 3.35.3) | PostHog runs 3.20.6 in production (`frontend/package.json`) for text cards, comments and Markdown editing. Headless, so it takes our own UI. `@tiptap/markdown` and `@tiptap/static-renderer` exist |
| `@tryghost/koenig-lexical` 2.5.6 | MIT | A finished editor with image, gallery, bookmark, embed, callout, toggle, product, signup and email cards. 13.7 MB unpacked. Pinned to Lexical 0.13.1. Brings its own Tailwind styles under `.koenig-lexical`. React is external but **not declared as a peer dependency**. Host must supply upload and embed fetching through `cardConfig`. Signup, paywall and member visibility cards assume Ghost |
| `@payloadcms/richtext-lexical` | MIT | Not standalone. Peer dependency on `payload`, dependency on `@payloadcms/ui`, features registered through Payload config. The converters are small and easy to port |
| Directus block editor | MSCL | Not allowed |
| Strapi blocks editor | MIT | Tied to the Strapi admin; no package |
| `@blocknote/core` | MPL-2.0 | Outside the approved licence list |
| `@puckeditor/core` 0.24.3 | MIT | Visual page builder. Not in this repo set. Licence checked on npm only; code not read |

**Decision:** store pages as our own typed block JSON. Use **Tiptap** for rich text inside blocks and for blog posts. Render HTML on the server, and send HTML to every external CMS. Do not embed Koenig: old Lexical pin, large bundle, foreign styling. Use `@tryghost/kg-html-to-lexical` only if a Ghost post must arrive as native editable cards.

### 2.11 Webhook receiving

Best references: Saleor for a full signing and retry design, PostHog's WooCommerce source for real store edge cases. Specs are in 3.3.

### 2.12 UI patterns

**Date range control (Plausible, Umami, PostHog)**

- One button opens a grouped preset list. Plausible gives each preset a one letter key: D today, E yesterday, R realtime, H 24 h, W 7 days, F 28 days, T 30 days, N 91 days, M month to date, P last month, Y year to date, S 6 months, L 12 months, A all time, C custom, X compare on or off.
- Shortcuts are ignored while typing, during IME input, or with Ctrl, Alt or Cmd held.
- Previous and next arrows appear only for periods that can step. Plausible shows them for day, month and year. Umami shows them for any preset, not for custom or all time. Next is disabled when the range reaches today.
- Left and right arrow keys step the period, except when the calendar is open.
- A custom range of one day becomes a "day" period, so it can still be stepped.
- After stepping, the button shows real dates, not "Last 7 days".
- The last chosen preset is remembered per site.
- Changing the range clears offset, interval and page number.
- PostHog has a rolling input: "In the last [- 30 +] days", editable inline.
- Interval choices depend on the range: 7 days allows hour or day; 28 and 30 days allow day or week; 91 days and longer allow day, week or month. With a custom comparison, use the coarser set of the two ranges.

**Comparison**

- Modes: off, previous period, year over year, custom. Plausible adds "match day of week", on by default, and hides it for custom.
- The mode is remembered separately, so toggling back on restores the last one.
- Disabled for all time, and PostHog states the reason on the control.
- Rybbit puts the control at the bottom of the date panel and prints the resolved dates beside it. This keeps the toolbar small.
- PostHog waits 500 ms before applying a typed custom offset.
- For metrics where lower is better (bounce rate, cost per lead), reverse the colour. Umami `MetricCard` has `reverseColors`.
- Do not copy: Umami shows 100% when the previous value was 0. Show "new" or a dash.

**Filter builder**

- Rybbit chip: dimension, operator, value and remove are four joined buttons. Each part opens its own popover, so a filter is edited in place. The value part disappears for operators that need none.
- Closing the "add filter" popover commits a complete pending filter. Actions that close it for another reason discard the half-built one.
- Medusa (MIT): adding a filter creates the chip and opens its value picker at once, and only filters not yet used are listed. Filters are read from the URL on load. Files: `packages/admin/dashboard/src/components/table/data-table/data-table-filter/*`.
- All state lives in the URL. Removing a chip pushes history, so Back restores it.
- "Save as segment" shows on the bar only when filters are active. Escape clears all filters when no dialog is open.
- Clicking a row in any breakdown adds it as a filter.
- Superset stages filter changes behind Apply. Use that only for slow dashboards, otherwise apply at once.

**Command palette**

- Best spec anywhere in this set: PostHog `COMMAND_K_SEARCH_UX.md` (MIT). Rules worth adopting exactly:
  1. Fixed section order. A late source never pushes visible rows down.
  2. Keep the previous results on screen while loading, dimmed after 150 ms. Never blank.
  3. The highlight follows the item, not the index.
  4. One line rows of equal height.
  5. Local lists filter on each keystroke. Remote search waits 50 to 150 ms, aborts the older request, and gives up after 3 s.
  6. Empty input shows recents, starred and products with no network call.
  7. Cmd or Ctrl plus Enter opens in a new tab. Tab completes a filter such as `is:campaign`.
- Typo allowance in `commandKRanking.ts`: none below 5 letters, 1 below 9, otherwise 2.
- Simplest build: Medusa `packages/admin/dashboard/src/components/search/search.tsx` (MIT) with `cmdk` and `match-sorter`. Shows 3 results per group, then "Show more" narrows to that group and loads 20 at a time. Closes on route change.

**Empty states**

- Medusa separates **no records** (icon, short title, one create button) from **no results** (filters matched nothing). Files: `packages/admin/dashboard/src/components/common/empty-table-content/`.
- Rybbit's no-data screen shows the install snippet with platform tabs (12 common ones, the rest behind "Show all"), listens for the first pageview, and switches to a live "first visitor" card by itself.
- Given our own rule of no description under headers: title and one button, nothing else.

**Metric cards**

- Umami `src/components/metrics/MetricCard.tsx`: the card is the chart selector (`role=button`, `aria-pressed`, Enter and Space). Number animation is skipped when the user prefers reduced motion.

---

## 3. Port list, ranked

### 3.1 Code to port (permissive)

| # | Take | From | Change |
|---|---|---|---|
| 1 | Channel classifier and lookup data | PostHog `channel_type.py`, `channel_definitions.json`, `ai_sources.py`, and test cases | Pure TS function with a JSON map, run at ingest, result stored on the session. Fix the `is_not` bug. Keep the MIT notice |
| 2 | Tracker | Umami `src/tracker/index.ts` and tests | Rename globals and attributes. Capture the URL at navigation. Add engagement events (Plausible MIT `tracker/src/engagement.js`) |
| 3 | Collect endpoint and validation | Umami `src/app/api/send/route.ts`, `request-schema.ts`, `batch/route.ts`, `src/lib/ip.ts`, `src/lib/detect.ts` | Hono handler. `ip` and `userAgent` override only with an API key. Buffer inserts in batches |
| 4 | Session identity | Umami `src/lib/collection-session.ts`, `src/lib/crypto.ts`, `tryClaimAnonymousSession.ts` | Random daily salts in a table, current and previous kept, deleted after 48 h by pg-boss. 30 min idle window |
| 5 | Date ranges and comparison | Umami `src/lib/date.ts` and tests | Add match day of week. Return the list of partial buckets |
| 6 | Report SQL | Umami `getWebsiteStats.ts`, `getPageviewStats.ts`, `getPageviewMetrics.ts`, `getFunnel.ts`, `getJourney.ts`, `getRetention.ts`, `revenue/*` | Drizzle `sql`. Workspace id in every predicate. Real bounces and time in breakdowns. Guard divide by zero. Refund rows |
| 7 | Attribution weights and rules | PostHog `attribution_weights.py`, `attribution_base.py` | Weights as a TS function. Touchpoints by Postgres SQL. Run as a job and store the results |
| 8 | Block page model | Payload `templates/website/src/collections/Pages/index.ts`, `src/blocks/*`, `RenderBlocks.tsx` | zod schema per block, JSON column, versions table |
| 9 | Filter chips and command palette | Medusa admin `data-table-filter/*`, `search/search.tsx` | Our own components. Apply PostHog's stability rules |
| 10 | Commerce sync | PostHog `products/warehouse_sources/sources/{shopify,woocommerce}/` | TS port of queries, throttling and webhook setup |
| 11 | SSRF guard | Redash `redash/utils/ssrf` (Apache-2.0) | Behaviour in TS: resolve, reject private ranges, connect to the checked address. Needed for any URL a customer types |
| 12 | UTM audit | PostHog `services/utm_audit.py`, `utm_matching.py` | After ad spend sync exists |

npm packages: `isbot` (Unlicense), `@tiptap/*` (MIT), `cmdk`, `match-sorter`. **Do not install `ua-parser-js` 2.x: npm lists 2.0.11 as AGPL-3.0-or-later.** Pin 1.0.42 (MIT). Umami itself depends on `^2.0.10`.

### 3.2 Publishing connectors

**WordPress** (`/wp-json/wp/v2`)

- Auth: application passwords over HTTP Basic. Available only over HTTPS, or when the environment type is `local` (`wp-includes/user.php`). Plugins and hosts can disable them.
- **One click connect:** send the user to `/wp-admin/authorize-application.php?app_name=&app_id=&success_url=`. `app_id` must be a UUID. `success_url` must be HTTPS, except loopback or local. After approval WordPress redirects with `site_url`, `user_login` and `password` in the **query string**. Exchange it at once, encrypt it, redirect to a clean URL, and keep it out of logs and referrers.
- The page refuses sites that sit behind their own Basic auth.
- Posts: `POST /posts`, `POST /posts/{id}`, same for `/pages`. Fields: title, content, excerpt, slug, status, date_gmt, categories, tags, featured_media, meta.
- Status: publish, future, draft, pending, private. Scheduling is `future` with a future `date_gmt`. Publishing without permission returns `rest_cannot_publish`.
- Categories and tags are ids, so look them up or create them first.
- Media: `POST /media` with the raw file, `Content-Type`, and `Content-Disposition: attachment; filename="x.png"`. Errors include `rest_upload_no_content_disposition`, `rest_upload_file_too_big`, `rest_upload_hash_mismatch` (optional Content-MD5 check).
- Users without `unfiltered_html` have scripts, iframes and similar tags stripped. Read the post back after saving and warn if it changed.
- Custom meta must be registered with `show_in_rest`. SEO plugin fields usually are not writable this way.

**Ghost** (`/ghost/api/admin/`)

- Key format `id:secret`. The secret is hex and must be decoded to bytes. JWT HS256, header `kid` is the id, `aud` is `/admin/`, max age 5 minutes. Send `Authorization: Ghost <token>`. Sign a new token per request. Source: `ghost/core/server/auth/api-key/admin.ts`.
- Error codes: `INVALID_AUTH_HEADER`, `INVALID_JWT`, `MISSING_ADMIN_API_KID`, `UNKNOWN_ADMIN_API_KEY`, `INVALID_API_KEY_TYPE`. Hosted plans can limit custom integrations.
- Send `Accept-Version: v{major}.{minor}` [docs].
- `POST /posts/?source=html` with `{posts:[{title, html, status, tags, feature_image, published_at}]}`. The html is converted only when `source=html` is set (`ghost/core/server/api/endpoints/utils/serializers/input/posts.js`).
- Edit: `PUT /posts/{id}/` must include the latest `updated_at`. A stale value gives an update collision ("Someone else is editing this post"). The check lives in the external package `@tryghost/bookshelf-plugins`, which is not in the clone. Read, merge, retry once.
- Schedule: `status: scheduled` and `published_at` at least 2 minutes ahead (configurable).
- Email: `newsletter` and `email_segment` are query options on edit, not body fields. **Never send them by default**, because they email the member list.
- Images: `POST /images/upload/` multipart [docs].
- Webhooks: `X-Ghost-Signature: sha256=<hex>, t=<ms>`. HMAC-SHA256 over the **body followed directly by the timestamp**. Timeout 2 s. HTTP 410 deletes the webhook. No retry was seen in the trigger. Events cover post, page, tag and member. Source: `ghost/core/server/services/webhooks/webhook-trigger.js`, `listen.js`.

**Payload** (`/api/{collection}`)

- Auth: `Authorization: {auth-collection-slug} API-Key {key}`, for example `users API-Key abc`. API keys must be enabled on that collection. Source: `packages/payload/src/auth/strategies/apiKey.ts`.
- `POST /api/posts`, `PATCH /api/posts/{id}`, `GET` with `where`. Drafts through `_status` and `draft=true` [unverified here].
- Every install has its own schema. The user must map our fields to theirs. Rich text needs Lexical JSON, so convert from HTML. Offer this connector last.

**Shopify** (Admin GraphQL `https://{shop}.myshopify.com/admin/api/{version}/graphql.json`)

- Latest version 2026-10 [docs]. Quarterly versions: keep one version constant, as PostHog does.
- `articleCreate` and `pageCreate` need `write_content` or `write_online_store_pages` [docs].
- Article required fields: `title` and `author`. Optional: blogId, body (HTML), handle, image, isPublished, publishDate, summary, tags, metafields, templateSuffix [docs].
- Scheduling: `isPublished: false` with a future `publishDate`. Sending `true` with a future date returns `INVALID_PUBLISH_DATE`. Sending both `blog` and `blogId` returns `AMBIGUOUS_BLOG` [docs].
- Errors come back as HTTP 200 with `userErrors` or top level `errors`. Check both.
- Client credentials tokens last 24 h and work only when app and store are in the same Shopify organisation. Client stores need the authorization code grant or token exchange [docs].

### 3.3 Commerce sync and webhook verification

**Data worth syncing**

| Object | Fields | Used for |
|---|---|---|
| Customer | external id, email, phone, marketing consent and its timestamp, tags, order count, total spent, created | Segments, lifecycle |
| Order | external id, number, customer, status, financial status, currency, subtotal, discount, tax, shipping, total, **refunded**, created, updated, discount codes, landing page, referrer, UTM | Revenue, attribution |
| Line item | product, variant, sku, title, quantity, price | Product segments, recommendations |
| Checkout or cart | token, email, items, total, recovery URL, updated, completed | Abandoned cart flow |
| Product | id, title, handle, image, price, stock | Email blocks, feeds |

Store money as decimal plus currency. Upsert on `(workspace_id, connection_id, external_id)`, and only when the incoming `updated_at` is newer. First visit and last visit with UTM come free from Shopify order `customerJourneySummary` (PostHog `shopify/queries/orders.py`), which gives order attribution even without our tracker.

**Signature rules**

| Platform | Header | Algorithm | Encoding | Signed content |
|---|---|---|---|---|
| Shopify [docs] | `X-Shopify-Hmac-Sha256` | HMAC-SHA256, app client secret | base64 | Raw body |
| WooCommerce | `X-WC-Webhook-Signature` | HMAC-SHA256, webhook secret | base64 | Raw body |
| Saleor, no secret set | `Saleor-Signature` | JWS RS256, detached payload, `kid`, `crit: ["b64"]` | JWS | Raw body, key from `/.well-known/jwks.json` |
| Saleor, legacy secret | `Saleor-Signature` | HMAC-SHA256 | **hex** | Raw body |
| Ghost | `X-Ghost-Signature` | HMAC-SHA256 | hex | Body then timestamp |
| Medusa | none | No outbound webhooks exist | | |

Common receiver: read raw bytes before any JSON parsing; compare in constant time; store the delivery id with a unique constraint; answer 200; process in pg-boss.

**Shopify** [docs unless noted]

- 1 s to connect and 5 s in total. Only 200 range counts, redirects fail. 8 retries over 4 hours, then subscriptions made through the Admin API are **deleted**. Check subscriptions daily and recreate them.
- Deduplicate on `X-Shopify-Webhook-Id`. `X-Shopify-Event-Id` only groups deliveries.
- After rotating the secret, accept old and new for an hour.
- Mandatory for public apps: `customers/data_request`, `customers/redact`, `shop/redact`. Return 401 on a bad signature. Act within 30 days. `shop/redact` arrives 48 hours after uninstall.
- `read_orders` covers the last 60 days only. Older orders need `read_all_orders`, which needs approval.
- Protected customer data: name, email, phone and address are requested one by one. Unapproved fields return HTTP 200 with errors or nulls, so detect this and tell the user.
- Abandoned carts: query `abandonedCheckouts` with `read_orders` and the `manage_abandoned_checkouts` permission. Filters include `status`, `recovery_state`, `created_at`, `updated_at`. `abandonedCheckoutUrl` needs all four protected fields: since 1 December 2026 for public apps, from 1 January 2027 for custom apps. Topics `checkouts/create` and `checkouts/update`; since API 2026-04 they carry `token`, not `id`.
- Cost limits (PostHog source): a query above 1,000 points is rejected; page max 250; start orders at page size 20 and grow from the reported cost; on throttle wait using the restore rate, capped at 60 s.
- An unknown search field is **ignored and returns every row**. Whitelist filter fields.

**WooCommerce** (`/wp-json/wc/v3`; facts from PostHog source unless noted)

- Consumer key and secret over HTTPS. Many hosts strip the `Authorization` header or a JWT plugin rejects it, so PostHog sends the keys as query parameters. Try Basic first and fall back, and redact URLs in logs.
- One webhook per topic. Register product, order, coupon and customer, each created and updated, with one shared secret and one URL. If any registration fails, remove the ones just made.
- The secret must not contain HTML entities. Use url-safe base64.
- The first ping has no signature. Rejecting it with 400 is harmless.
- Type is in `X-WC-Webhook-Resource`, action in `X-WC-Webhook-Event`. Deleted payloads contain only the id: mark as deleted, never merge.
- Disabled after 5 failed deliveries, default setting [docs]. Poll webhook status and reactivate. Deleting a webhook needs `force=true`.
- Incremental pull: `modified_after` with `dates_are_gmt=true` works for orders, products and coupons (WooCommerce 5.8 and later). Customers need a full refresh. Page max 100; stop on `X-WP-TotalPages`.
- No core abandoned cart topic or endpoint in the list above. Needs our tracker (cart and checkout events with an identified email) or a plugin.

**Saleor** (`saleor/webhook/transport/`)

- Headers `Saleor-Event`, `Saleor-Domain`, `Saleor-Signature`, `Saleor-Api-Url`. The `X-` versions are deprecated for removal in 4.0.
- Read timeout 18 s. Retries: base 10 s doubling, max 5. Status 300 to 499 is **not retried**, so return 5xx for our own temporary faults. Redirects are not followed.
- Subscribe to `order_created`, `order_paid`, `order_fully_paid`, `order_refunded`, `order_cancelled`, `order_fulfilled`, `customer_created`, `customer_updated`, `customer_deleted`, `checkout_created`, `checkout_updated`, `product_updated`, `product_variant_back_in_stock`.
- No abandoned checkout event. Derive it: checkout has an email, `last_change` older than the delay, no order made.
- Cache JWKS by URL, refetch once on an unknown `kid`, and accept only the domain saved at install so a forged header cannot choose the key.

**Medusa**

- Events are internal only: `order.placed`, `order.completed`, `order.canceled`, `order.updated`, `order.fulfillment_created`, `cart.created`, `cart.updated`, `customer.created`, `customer.updated`, `payment.captured`, `payment.refunded`, `shipment.created`. The only webhook code found is inbound payment webhooks.
- Offer two paths: polling the admin API with `updated_at`, or a small Medusa subscriber we publish that signs and posts events to us.
- Secret API keys use **HTTP Basic**. Sending one as Bearer is rejected with a hint.
- Abandoned cart: `email` set, `completed_at` null, `updated_at` older than the delay. No built-in flow. There is no admin carts route in the listing checked, so carts need the subscriber path.

**Abandoned cart rules for our flow engine**

- Default delay 1 hour. Reset when the cart changes. Cancel on an order with the same token or email.
- One active flow per person. Check consent just before each send.
- Check again that no order exists at send time, since webhooks arrive late and out of order.

### 3.4 Behaviour specs from copyleft repos

1. **Salt service** (Plausible): random 16 bytes daily; keep two; delete at 48 h; hash covers salt, user agent, IP, site domain and the registrable root domain; look up with current, then previous.
2. **Comparison** (Plausible): previous period has equal length; today and last 24 h shift by exactly 24 h, or 7 days when matching weekday; year over year shifts by a year and then to the nearest matching weekday; breakdown comparison returns only rows shown in the main table.
3. **Session attribution** (Rybbit): referrer, channel and UTM are the first non-empty value in the session.
4. **Bot layers** (Rybbit, OpenPanel): see 2.4.
5. **Referrer order** (Matomo): AI assistant, campaign, direct, search, social, website. Support an `ignore_referrer` flag for return trips from payment pages. Read campaign parameters from the query, then from the fragment.

---

## 4. Things the READMEs do not tell you

**Fake, stubbed or missing**

- Umami payment importers (Stripe, Paddle, Shopify and others) are not in the repo. Only the event names they produce appear in `revenue/importedRevenue.ts`.
- Umami expanded metrics on Postgres always show bounce and time as 0.
- Umami "attribution" loses credit for most last clicks (see 2.8).
- Swetrix revenue adapters exist only in the cloud app folder.
- Matomo multi-channel attribution is only advertised in core.
- Medusa has no outbound webhooks and no abandoned cart feature. Saleor's only abandoned checkout code found releases held payments.

**Licence traps**

- Directus changed to a non-open licence in 2026. Older articles calling it GPL or BSL are out of date.
- Medusa RBAC, SSO and audit modules are commercial since this version, though the surrounding code is MIT.
- `@blocknote/core` is MPL-2.0.
- `ua-parser-js` 2.x is AGPL. Porting Umami's `src/lib/detect.ts` pulls this package in, so swap or pin it.
- Plausible's tracker is MIT inside an AGPL repo. OpenPanel and Swetrix SDKs are MIT too.
- Payload in the clone is a 4.0 beta. npm latest is 3.97.0. Check file paths against the version you target.

**Hidden gems**

- PostHog's `channel_definitions.json` is the most complete permissive source list found here.
- PostHog's command palette spec reads like acceptance criteria. Use it for QA.
- PostHog's WooCommerce source documents real host faults that the official docs leave out.
- WordPress has a built-in connect screen, so users never need to copy an application password by hand.
- Umami short links and pixels share one collect path.
- Superset reports `rejected_filters`, so the UI can say a filter did not apply. Worth copying.

**Gotchas**

- Umami: SameSite and consent are not a concern for the tracker since it sets no cookie, but an IP and user agent hash may still count as personal data. Get legal advice before claiming "no consent needed".
- Umami `orderBy`, unit and timezone reach SQL unescaped by design.
- Koenig needs React from the host but does not say so in `peerDependencies`. It also includes a plugin that turns double hyphens into en and em dashes, which breaks our no em dash rule.
- Shopify returns 200 for failures. Saleor never retries a 4xx. WooCommerce turns webhooks off without telling the receiver. Every connector needs a health check job.

**Not checked**

- No runtime or load test of any code. Postgres event volume limits are untested.
- Payload draft parameters and the Ghost collision rule were not confirmed in source.
- Whether Shopify's 60 day order limit also applies to abandoned checkouts is not documented in what I read. Test on a development store.
- Metabase, Superset and Redash were read only for result shapes, filters and licence.

---

## Sources outside the clones

- https://shopify.dev/docs/api/admin-graphql/latest/mutations/articleCreate
- https://shopify.dev/docs/api/admin-graphql/latest/input-objects/ArticleCreateInput
- https://shopify.dev/docs/api/admin-graphql/latest/mutations/pageCreate
- https://shopify.dev/docs/api/admin-graphql/latest/queries/abandonedCheckouts
- https://shopify.dev/docs/apps/build/webhooks/subscribe/https
- https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance
- https://shopify.dev/docs/apps/launch/protected-customer-data
- https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/client-credentials-grant
- https://shopify.dev/docs/api/usage/access-scopes
- https://shopify.dev/changelog/posts/removed-checkout-id-from-checkouts-and-orders-webhooks
- https://developer.woocommerce.com/docs/best-practices/urls-and-routing/webhooks/
- https://docs.ghost.org/admin-api/
- npm registry (versions and licences of editor packages)
