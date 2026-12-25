# AI orchestration, MCP, ads and web research

Method: source read from bare clones with git. Nothing was checked out, installed or run, so "tested" means the repo contains tests, not that they were executed here. API lifetimes were checked against the vendor pages on 2026-12-24. Repo HEADs are listed at the end. Paths are relative to each repo. Depth varied: LibreChat (MCP, OAuth, approval, cost) and mcp-ads were read closely; rows marked (light) were checked by file tree, grep and one or two files only.

## Decisions first

1. **Do not port LibreChat's MCP client or OAuth handler.** `@ai-sdk/mcp` 2.0.122, already in our `package.json`, has Streamable HTTP and SSE, OAuth with discovery, dynamic registration, issuer binding, callback `iss` check, `transport.fetch`, `redirect: 'error'`, `listTools` and `toolsFromDefinitions`. Port only what it leaves to the host: Postgres storage, refresh lease, connection pool, circuit breaker, tool cache and SSRF rules.
2. **Approvals are rows in Postgres.** AI SDK 7.1.20 emits `tool-approval-request` and stops. It keeps no state: persist the messages, then resume with a `tool-approval-response`. Add an approvals table with compare-and-set claims. No LangGraph or Workflow DevKit is needed.
3. **Every write goes through one server-side gate.** No ads MCP repo here has one. mcp-ads relies on prompt text plus a role check.
4. **Build Google and Meta natively, with versions in config.** mcp-ads pins Meta v22.0. Meta lists Marketing API v22.0 as expired on 2026-02-19; current is v27.0 (2026-11-04).
5. **models.dev JSON (MIT) is the model catalogue.** It has limits, modalities and price in one source. Snapshot it into the repo. Unknown price stays unknown, never a default number.
6. **RAG is one table with pgvector, full text and rank fusion.** Our compose file uses `postgres:17-alpine`, which does not include pgvector. Change the image (for example `pgvector/pgvector:pg17`) first.
7. **Crawler is about 300 lines of our own** on `safeFetch`, `robots-parser` and `cheerio`, all already installed. Crawlee and Firecrawl are too heavy for a site audit.

### Defects found in our own `server/lib/net.ts`

These came from comparing it with LibreChat. The address results were checked against the installed `ipaddr.js` 2.5.0.

| Gap | Why it matters | Fix |
|---|---|---|
| The allow list is evaluated on every redirect hop | A public server can redirect to an allow-listed private host and reach it | Allow list applies to hop 0 only |
| Cross-origin redirect strips only `authorization`, `cookie`, `x-api-key` | `developer-token`, `x-goog-api-key` and custom MCP headers leak | Strip every caller-supplied header except a safe list (`accept`, `content-type`, `user-agent`) |
| 307 and 308 replay the body cross-origin | OAuth client secrets and refresh tokens are in the body | Refuse redirects for OAuth and tool calls |
| `168.63.129.16` (Azure platform), `::7f00:1` (IPv4-compatible) and ISATAP forms return `unicast` | Treated as public | Add the rules from LibreChat `auth/ip.ts` |
| No response size cap | One large body exhausts memory | Cap by caller: 5 MiB pages, 16 MiB MCP |

## 1. Verdict table

| Repo | Licence of the useful part | State of the code | Verdict | Reason |
|---|---|---|---|---|
| danny-avila/LibreChat | MIT | Real, about 100 spec files around MCP | Reuse code (selected) | `packages/api/src/auth/ip.ts`, `auth/agent.ts`, `mcp/ConnectionsRepository.ts`, `agents/hitl/*`, `stream/ApprovalLifecycle.ts`, `data-schemas/src/methods/tx.ts`. Core files are 70 to 130 KB and tied to Mongo and Redis: port logic, not files |
| langgenius/dify | Modified Apache-2.0. Running a multi-tenant service from its source needs written permission; frontend logo must stay | Real | Learn behaviour only | We are multi-tenant. Good quota reservation (`api/core/app/llm/quota.py`) and key cooldown (`api/core/model_manager.py`) |
| FlowiseAI/Flowise | Apache-2.0, except `packages/server/src/enterprise` and files with their own notice (commercial) | Real | Learn behaviour only | `packages/components/models.json` has prices but models.dev is broader. `nodes/agentflow/HumanInput` has proceed or reject only |
| langflow-ai/langflow | MIT | Real, pause and resume have tests | Reuse ideas | `src/backend/base/langflow/api/v2/hitl.py`: suspended job, permission checked again on resume |
| open-webui/open-webui | Open WebUI License: branding may not be removed above 50 users in 30 days. Older parts keep earlier terms | Real | Learn behaviour only | `backend/open_webui/retrieval/vector/dbs/pgvector.py` has the most careful pgvector handling |
| ollama/ollama (light) | MIT | Real | Optional external connector | Reach it through `@ai-sdk/openai-compatible` at `/v1`; list models from `/api/tags`, details from `/api/show` |
| langchain-ai/langchain | MIT | Real | Reuse logic | `libs/langchain_v1/langchain/agents/middleware/*`, `libs/model-profiles` |
| run-llama/llama_index | MIT (one Uptrain callback package is AGPL) | Real | Reuse logic | Sentence splitter, fusion retriever, Postgres store |
| microsoft/autogen (light) | Code MIT (`LICENSE-CODE`), docs CC-BY-4.0 | Real | Skip | Saves team state, but adds nothing beyond a messages table for us |
| crewAIInc/crewAI | MIT | Real | Learn behaviour only | `flow/async_feedback/types.py` lists what a paused run must store; `utilities/planning_types.py` is a small plan model |
| Significant-Gravitas/AutoGPT | `autogpt_platform/` is PolyForm Shield 1.0.0 (no competing use); the rest MIT | Real | Learn behaviour only | `backend/data/human_review.py` is the best Postgres approval design here. Do not copy |
| OpenHands/OpenHands (light) | MIT | Now mostly a TypeScript UI; the agent runs elsewhere | Skip | Only the confirm buttons are here, calling an external agent server |
| modelcontextprotocol/servers | MIT moving to Apache-2.0; fetch is MIT | Real | Reuse logic | `src/fetch/src/mcp_server_fetch/server.py`: strongest robots and SSRF handling of the set |
| punkpeye/awesome-mcp-servers | MIT | A list, no code | Skip | Discovery only. Listing is not vetting |
| Discret-Digital/mautic-mcp | **No licence file: all rights reserved** | One `index.js`, 19 tools, no tests | Skip | Thin REST wrapper; its OAuth page asks the user to paste an API key |
| toffu-ai/toffu-mcp | MIT | Client only | Optional external connector | Every manifest points to `https://mcp.toffu.ai/mcp`. No ads code in the repo |
| supermetrics-public/supermetrics-mcp | MIT | Client only, plus real calculators | Reuse calculators; connector optional | Points to `https://mcp.supermetrics.com/mcp`. Python in `skills/*/scripts` runs offline on CSV |
| RoyAzran/mcp-ads | MIT | Mixed: real core, many stubs, 2 test files | Reuse logic (selected) | See 2.4 and section 4 |
| open-strategy-partners/osp_marketing_tools | CC-BY-SA-4.0 | 5 markdown files behind file readers | Learn ideas only | Share-alike would attach to adapted prompt text |
| browser-use/browser-use (light) | MIT | Real, Python | Skip for now | No current feature needs an agent-driven browser. Domain limits are a good rule if one does |
| firecrawl/firecrawl | Core AGPL-3.0; SDKs in `apps/*-sdk` MIT | Real, well tested | Optional external connector | Use its hosted API or MIT SDK. Never copy the core |
| apify/crawlee | Apache-2.0 | Real, v4.0.2 | Reuse code (two files) | `packages/utils/src/internals/robots.ts` and `sitemap.ts` |
| microsoft/playwright (light) | Apache-2.0 | Real | npm dependency, later | Only when the audit must render JavaScript |
| scrapy/scrapy | BSD | Real | Reuse logic | `scrapy/extensions/throttle.py`, `downloadermiddlewares/robotstxt.py` |

## 2. Best of breed

### 2.1 MCP client management: LibreChat rules on top of `@ai-sdk/mcp`

- **Pool shape:** `packages/api/src/mcp/ConnectionsRepository.ts` (14 KB) is the cleanest. One pool per owner, lazy connect, a serial queue per server, and recreate when the config `updatedAt` is newer than the connection. Better than `UserConnectionManager.ts` (71 KB) for our size.
- **Lifetimes** (`mcpConfig.ts`, `connection.ts`):

| Item | Value |
|---|---|
| Parallel connects | 3 |
| Idle disconnect | 15 min |
| Tool call timeout / initialize timeout | 60 s / 30 s |
| Reconnect | 3 attempts, 1 s doubling to 30 s, up to 1 s jitter |
| Stop reconnecting | On 429 and when OAuth is required |
| Connect-cycle breaker | 7 cycles in 45 s, then 15 s cooldown |
| Failure breaker | 3 failed rounds in 120 s, then 30 s doubling to 300 s |
| Response cap / SSE line cap | 16 MiB / 5 MiB |
| `tools/list` limits | 50 pages, 1000 tools, 5 MiB, 30 s |

- **Health check:** ping. If ping returns -32601 or -32602, fall back to `listTools`; many servers do not implement ping.
- **Tool cache:** key is server, user (or none) and capability profile. Stamp is connection time plus tool-list version. Never cache empty or partial lists. Stop when a cursor repeats.
- **In-flight safety:** an evicted connection is closed only after its last borrower finishes.
- **User-supplied servers:** `packages/data-provider/src/mcp.ts` (`MCPServerUserInputSchema`) refuses stdio. Do the same: stdio from a tenant is remote code execution. We should also refuse WebSocket, leaving HTTP and SSE.
- **SSRF:** `auth/agent.ts` checks at connect time, which defeats DNS rebinding. IP literals never reach `lookup`, so they need a separate check. Our `net.ts` has this shape already.
- **OAuth:** what `@ai-sdk/mcp` does not do is coordinate refresh across processes. LibreChat `mcp/oauth/tokens.ts` shows the rule: take a lease, re-read the row, adopt a token another process already rotated, and only then refresh. Replaying a used refresh token can revoke the whole grant.

### 2.2 Models, routing, cost and context

- **Provider layer:** AI SDK. None of the repos improves on it for TypeScript.
- **Capability table:** LangChain `libs/model-profiles/langchain_model_profiles/cli.py` generates profiles from `https://models.dev/api.json` with local overrides, then commits them. Best design: reviewable, offline and correctable. Its mapper drops cost, so ours must keep it.
- **Fallback:** LangChain `middleware/model_fallback.py`. It takes an ordered list, falls back on errors that match `fallback_on` (default is every exception, too wide), and strips provider-specific cache settings before switching.
- **Several keys for one provider:** dify pattern. Round robin, 60 s cooldown on rate limit, 10 s on auth or connection failure, other errors raised at once.
- **Cost:** LibreChat `data-schemas/src/methods/tx.ts` and `packages/api/src/agents/transactions.ts`. It has rates per 1M tokens, separate cache read and write rates, long-context tiers, and the rate saved on each row. Its weakness is a silent default rate of 6 for unknown models.
- **Budget:** dify pattern: reserved, then committed or released exactly once. Reserve before the call so parallel runs cannot pass the cap together.
- **Units:** integer micro-dollars, as AutoGPT `backend/data/platform_cost.py` does.
- **Context window:** LangChain `middleware/summarization.py`. It triggers on a fraction of the model limit (examples use 0.8), keeps the last 20 messages, and moves the cut so a tool call is never separated from its result.
- **Loop limits:** LangChain `model_call_limit.py` and `tool_call_limit.py`, per run and per thread.

### 2.3 Approval and plan-then-execute

- **Policy:** LibreChat `agents/hitl/policy.ts`. Deny beats ask, ask beats allow. Tool globs match by segment, so a wildcard cannot cross servers.
- **State machine:** LibreChat `stream/ApprovalLifecycle.ts`: running, requires action, then running or aborted, using compare-and-set on action id and creation time.
- **Postgres mechanics:** AutoGPT `human_review.py` (behaviour only). Lock per run, decide all, resume only when none is waiting, then claim each approval once with a conditional update.
- **Edits:** LangChain `middleware/human_in_the_loop.py` pins the tool name so an edit cannot switch tools. It also tells the model that a person changed the call, which stops it from repeating the original.
- **Authority drift:** LibreChat `mcp/approval.ts` hashes server config, principal and target. Approval dies if any changes.
- **Permission drift:** langflow checks permission again on resume, since access may have been revoked during the pause.
- **Unattended runs:** LibreChat `agents/hitl/unattended.ts` treats "ask" as deny.
- **Plan model:** crewAI `planning_types.py`: step number, description, tool, depends_on, status, result. Note that it treats a failed dependency as satisfied. For ad changes we must not.

### 2.4 Ads and analytics: mcp-ads, selectively

| Area | Endpoint and version in code | Auth | Real? |
|---|---|---|---|
| Google Ads | `google-ads>=24` Python client, API version not pinned | OAuth refresh token, scope `adwords`, developer token, `login-customer-id` | `tools/google_ads.py` (56 tools) is real, reads and writes |
| Google Ads, `gads_*` | Same | Same | Mostly not. 299 are hidden in `tool_registry.py` |
| Meta Ads | `graph.facebook.com/v22.0`, hardcoded; one path uses v21.0 | User or page token sent as `access_token` | Real, reads and writes, but the version has expired |
| GA4 reports | `analyticsdata v1beta`: `runReport`, `runRealtimeReport`, `getMetadata` | `analytics.readonly`, `analytics.edit` | Real |
| GA4 admin | `analyticsadmin v1beta`; audiences only in `v1alpha` | Same | Real |
| Search Console | `searchconsole v1`: search analytics, sitemaps; `POST /v1/urlInspection/index:inspect` | `webmasters` | `tools/gsc.py` mostly real; `tools/gsc_advanced.py` mostly misleading |
| Microsoft Ads | REST v13, three hosts | OAuth plus developer token | Real request shapes, sent through Pipedream or a local token |
| LinkedIn, TikTok, Snapchat ads | LinkedIn `/v2/*V2`, TikTok `v1.3`, Snapchat `v1` | Same | Real calls. LinkedIn uses legacy unversioned paths: check against current docs before use |

Current versions from vendor pages:

- **Google Ads:** v26 is current (v26.3, 2026-12-09), sunset November 2027. v23 ends February 2027, v24 May 2027, v25 August 2027. Major versions now arrive every quarter and last about 13 months.
- **Meta:** v27.0 is current. Marketing API v24.0 expired 2026-10-06. Meta also describes a version auto-upgrade for the Marketing API, so an expired call may be moved to a newer version rather than refused. I did not test which happens.

Best logic to take:

- **Manager accounts** (`tools/google_ads.py`): list accessible customers, query `customer_client` under each manager, and send the manager id as `login-customer-id`. Cache for 1 hour.
- **Safe targeting edits** (`tools/meta_ads.py`, `_merge_targeting`): Meta replaces the targeting object. Read, merge, write; refuse if the read fails.
- **Honest empty results** (`_explain_empty_insights`): paused, wrong dates, or wrong account, instead of "connection broken".
- **Useful write errors** (`_explain_adset_edit`): detects campaign budget, special ad category, Advantage+ and dynamic creative.
- **Small tool surface** (`slim_mcp.py`): one dispatcher per platform plus `list_actions`.

### 2.5 OSP content

Five guides: editing codes, writing guide, meta information, on-page SEO, and product value map (taglines, positions, personas, value cases, features). About 26 KB in total. Useful facts: meta title 50 to 60 characters, description 155 to 160, H1 worded differently from the title.

**Licence effect:** shipping the text, or a prompt adapted from it, requires attribution and the same licence on that adapted text. It does not reach our separate code. Ideas, checklists and number ranges are free to use. Decision: write our own brand and SEO prompts from scratch and do not paste theirs. This is a reading of the licence, not legal advice.

### 2.6 Crawling, extraction and SEO audit

| Concern | Best source | Why |
|---|---|---|
| robots.txt status | Crawlee `robots.ts` | 4xx allows all, 5xx disallows all, as RFC 9309 says. Firecrawl treats every failure as "no rules" and crawls |
| robots.txt on redirects | MCP `fetch/server.py` | Checks each hop against that host's own file; blocks if any spelling of the path is disallowed |
| Sitemaps | Crawlee `sitemap.ts` | Streaming, gzip by content rather than name, namespaces, nested indexes, same-host filter, loop guard |
| Politeness | Scrapy `throttle.py` | Delay follows latency; error responses never shorten it |
| Main content | Firecrawl core (AGPL, behaviour only) | Notices when stripping removed too much and falls back |
| Metadata | Firecrawl core (AGPL, behaviour only) | Bounded counts for headings, alternates and JSON-LD |

### 2.7 RAG

- **Storage and search:** open-webui `pgvector.py` (behaviour) and llama_index `llama_index/vector_stores/postgres/base.py` (MIT). Both pair vectors with `tsvector`.
- **Fusion:** reciprocal rank fusion with constant 60, in both llama_index `core/retrievers/fusion_retriever.py` and open-webui.
- **Re-indexing:** LangChain `libs/core/langchain_core/indexing/api.py` (MIT): hash each chunk, skip unchanged, delete stale ones per source.

## 3. Port list, ranked

### P1. Outbound safety
From LibreChat `auth/ip.ts` and `mcp/connection.ts` (`createFetchFunction`). Merge into `server/lib/net.ts` and fix the five defects above. Pass `safeFetch` as `transport.fetch` for every MCP client. Keep the MIT notice.

### P2. Approval gate
Table `ai_approvals`: id, workspace_id, run_id, tool_call_id, tool, args, args_hash, authority_hash, summary, before and after preview, allowed_decisions, status (`waiting`, `approved`, `rejected`, `expired`), decided_by, decided_at, expires_at, executed_at, result, error. Unique on (run_id, tool_call_id).

1. On `tool-approval-request`, save messages and approvals in one transaction, before showing anything. End the job.
2. A decision takes a transaction lock on the run. Refuse unknown or foreign ids. A repeat of the same decision succeeds; a different one returns 409.
3. When nothing is waiting, enqueue the resume job.
4. Before running, check role, connection, authority hash and expiry again. Claim with an update that matches only `approved` and `executed_at is null`. One row means run; zero means stop.
5. If the process dies after the claim, the outcome is unknown. Read the provider's state; never retry blindly.
6. Expiry default 24 h. Expired means rejected. Scheduled runs with nobody present reject.
7. "Always allow" is scoped to one tool in one run, and never covers spend, publish, send or delete.

Trust our own tool classification. MCP `readOnlyHint` is a claim by a third-party server: use it to tighten, never to skip approval.

### P3. Plan then execute
Table `ai_plan_steps`: run_id, position, title, tool, args, depends_on, status, result, idempotency_key. The model writes the plan and the person approves it. A pg-boss worker runs one step per job and saves before enqueuing the next. A failed step blocks its dependents. Writes still pass P2 if their arguments differ from the approved plan.

### P4. MCP connections
Tables `mcp_servers` and `mcp_credentials` (encrypted with `vault.ts`). Implement the SDK's `OAuthClientProvider` over Postgres:

- State is single use, 15 minutes, bound to user, workspace and server.
- Refresh inside a row lock, re-read first, refresh about 60 s before expiry.
- `invalidateCredentials` must delete only the token generation it was given.
- Set `issuer` on pre-registered clients, implement `isClientInformationDynamicallyRegistered`, pass `iss` from the callback.
- Set `redirect: 'error'`.
- Three error kinds: sign in again, temporarily unavailable, storage failure. Only the first asks the user to act.
- Leave `maxRetries` at 0 except for tools we classify as read-only.

Pool in memory per process, using the table in 2.1. Cache definitions in Postgres and rebuild tools with `toolsFromDefinitions`. If a tool's schema or description changes, require a new review before it runs.

### P5. Usage and cost
Table `ai_usage`: workspace, user, run, provider, model, input, output, cache read, cache write, cost_micros (nullable), rates used, created_at. Null cost shows as "Price unknown". Reserve against the monthly cap, then commit or release. Store failed and aborted calls when the provider reports usage.

### P6. Model catalogue and fallback
A script writes `shared/models.json` from models.dev plus `models.override.json`. Match exact ids, not substrings: LibreChat's longest-substring match can price a new model as an old one. Fall back on 408, 429, 5xx and network errors only. Do not fall back on 400, 401, 403 or content refusals, nor after a tool has written something in the same step.

### P7. Google and Meta connectors

**Google Ads (REST, version in config, start at v26):**
- Report with GAQL. Money is in micros.
- Create paused. Set `contains_eu_political_advertising` on new campaigns.
- Responsive search ads: 3 to 15 headlines of 30 characters, 2 to 4 descriptions of 90, paths of 15.
- Send `validateOnly` first and show the result in the approval. mcp-ads does not do this.
- Performance Max terms are absent from `search_term_view`. Use `campaign_search_term_insight` with one campaign filter; it has no cost.
- Auction Insights is not available to normal accounts. Offer impression share.
- Changing RSA text replaces the whole list: read first, then write.

**Meta (start at v27.0):**
- Send the token in the `Authorization` header. mcp-ads puts it in the query string on reads.
- Merge targeting before writing.
- Purchases can appear under several action types at once. mcp-ads adds `omni_purchase`, `purchase` and the pixel type together, which can count one sale more than once. Pick one, preferring `omni_purchase`.
- Use async report runs for long ranges, follow cursors, and back off using usage headers. mcp-ads does none of these for normal insights.

**GA4:** `runReport` on v1beta. Use `getMetadata` to validate field names.

**Search Console:** search analytics, sitemaps and URL inspection. Label URL inspection as index data, not a live test.

### P8. Knowledge base
Table `knowledge_chunks`: id, workspace_id, source_id, position, heading, content, content_hash, embedding_model, `embedding`, `tsv` (stored generated column).

- Split by heading and paragraph, near 500 tokens with 50 overlap. Prefix title and heading when embedding. This size is my recommendation for short brand documents; llama_index and open-webui both default near 1024.
- Below roughly 10,000 chunks per workspace, use an exact scan filtered by workspace. It is accurate and needs no index. Add HNSW (m 16, ef_construction 64) later.
- With HNSW, a workspace filter can return too few rows. Set `hnsw.iterative_scan` (pgvector 0.8 or newer).
- `vector` indexes stop at 2000 dimensions. Use 1536 or `halfvec`.
- Take 20 rows from each search, fuse with constant 60, return 8.
- Use the `simple` text configuration unless the workspace language is known. Join words with OR for recall.
- Changing the embedding model means re-embedding. Never mix models in one query.
- **Brand voice and rules do not belong in RAG.** Keep them in one short record that goes into every prompt.
- Retrieved text is data. Never let it choose tools.

### P9. Crawler and technical audit
Port Crawlee `sitemap.ts` and the status rule from `robots.ts` (Apache-2.0, keep notice, note changes). Replace its HTTP client with `safeFetch`.

**Crawl rules:**
- A named user agent with a contact URL. No fake browser headers, no proxies, no bot-check bypass.
- robots.txt: 4xx allow, 5xx or network error stop, cached for up to 24 h, checked on every redirect hop.
- One request at a time per host, 1 s minimum delay, crawl-delay honoured up to 30 s, `Retry-After` honoured.
- 500 pages, depth 10, 5 MiB per page, 15 s timeout, HTML only.
- Sitemaps: 50 MB unpacked, 50,000 URLs, nesting depth 3. Crawlee sets no size or depth limit by default, so these must be added.
- Queue in Postgres, so a restart continues.
- Full audits only for domains the workspace has verified. Competitor pages: single fetches only.

**Audit checks:**
- Fetch: status, redirect chains and loops, HTTPS, mixed content, response time, size.
- Index: robots block, `noindex` in meta and `X-Robots-Tag`, canonical missing, conflicting or broken.
- Sitemap: missing, non-200 entries, blocked or `noindex` entries, orphan pages.
- Page: title, description, H1, heading order, duplicates, thin content, `lang`, viewport.
- Links: broken internal and external, depth from home, missing anchor text.
- Media and data: missing `alt`, image dimensions, invalid JSON-LD, Open Graph, hreflang return links.
- Performance: PageSpeed Insights or CrUX API only. Do not infer Core Web Vitals from a fetch.

**Main content (own design, behaviour learned from Firecrawl):** prefer `main` or `article`; otherwise remove site header, footer, navigation, sidebars, dialogs, cookie notices, ads and share blocks. Keep headers inside `main` and `article`. If a page has more than about 2,000 characters of text and under about 35 percent survives, treat it as a wrong strip and remove landmarks only. Always run SEO checks on the full HTML, never on the stripped copy.

### P10. Marketing calculators
From supermetrics `skills/*/scripts` (MIT): ad fatigue, budget pacing, budget reallocation, ROAS anomaly, wasted search terms, blended ROAS. Rewrite as pure SQL or TypeScript with tests. Show the numbers and threshold behind each finding.

## 4. Things the READMEs do not tell you

**mcp-ads**
- About 312 actions are hidden as broken, 299 of them `gads_*`. Its own comments say many were generated from one placeholder query that ignores its arguments and reports success. Any tool count that includes them is inflated.
- Some "writes" ran only a SELECT and returned success. The author found this when a removed label was still there.
- `gsc_core_web_vitals` returns top pages, `gsc_links` returns top pages, `gsc_rich_results` guesses from position and CTR. These are hidden. `gsc_crawl_errors` in `tools/gsc.py` returns top pages too, though its output admits the API has no crawl errors.
- "Confirm before you run" is prompt text. The server checks only viewer, editor or admin.
- The multi-tenant backend is not in the repo. The open version reads one set of credentials from the environment and stores them in plain text unless a key is set.
- `tools/google_ads_transparency.py` calls undocumented Google endpoints with a browser user agent. Off by default for self-hosting. Do not use.
- Two test files (JS SDK client, private-import check). Neither tests an ads tool.

**LibreChat**
- Policy layers for `agent` and `skills` are declared but not wired.
- With an in-memory checkpointer, resume after approval breaks silently.
- `resolveHostnameSSRF` allows on DNS errors; the connect-time check is the real protection.
- Tokens with no expiry data are treated as valid for 365 days.

**Firecrawl**
- Single scrapes check robots.txt only if a flag is on. Crawls check it, but fail open.
- Main-content rules carry site-specific exceptions, so results on ordinary sites differ from the impression its examples give.

**Crawlee**
- `respectRobotsTxtFile` defaults to false.
- Crawl-delay and `Retry-After` are honoured only when a pacing request manager covers the domain. Otherwise it logs a warning and continues.
- If the robots.txt request throws, the page is crawled.

**LangChain**
- The approval `when` rule runs again on resume. If its answer changes to false, a rejected call still runs. Store the decision; never recompute it.

**AI SDK**
- Approval state is only in the messages. If messages come from the browser, an approval can be forged. Load them from our database, and also set `experimental_toolApprovalSecret`.
- Provider-executed tools bypass `toolApproval`. Do not enable provider-side MCP for writes.

**llama_index**
- With `use_halfvec`, the index defaults to L2 operators, not cosine. An index that does not match the query operator is not used.

**toffu and supermetrics**
- Both send account data to a paid third party. Offer them only as connectors a workspace adds itself.

## Not established

- No repo code or test was executed.
- Meta behaviour after version expiry, and LinkedIn legacy path status, need a live call or doc check at build time.
- Rate limits and access levels (Google developer token tier, Meta app review, LinkedIn partner access) were not tested. They need applications with lead time.
- The chunk size, 10,000 row threshold, crawl limits and refresh margin are recommendations, not measured values.

## HEADs read

LibreChat f88d259, dify e805f882, Flowise 9291856, langflow b5ba8b0, open-webui 8f8ff29, ollama e26e8ad, langchain 5abfa68, llama_index 84453fa, autogen 8390985, crewAI d5bde8b, AutoGPT 1bad57d0, OpenHands 1c8c6af, mcp servers 27190e1, awesome-mcp-servers 27d0c81, mautic-mcp 8d1e7f3, toffu-mcp dce49a9, supermetrics-mcp 2f85afe, mcp-ads d4ad32e, OSP 83f5519, browser-use 68dd14f, firecrawl 25528c1, crawlee 07d8153, playwright 2f0ecd6, scrapy 5a327c2.

Vendor pages: developers.google.com/google-ads/api/docs/sunset-dates, developers.facebook.com/docs/graph-api/changelog and its versions page, models.dev LICENSE.
