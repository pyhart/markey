# Social publishing research

Method: source reading only at each clone's HEAD (November to December 2026). Nothing was run, and no network API was called. "Seen in" names the repo a fact comes from. Facts marked (check) are inferred or disputed and need a check against vendor docs before launch.


| Short name | Clone |
|---|---|
| trypost | `trypostit__trypost` |
| postiz | `gitroomhq__postiz-app` |
| social0 | `indiefleet__social0-oss` |
| postbase | `postbasehq__postbase` |
| mixpost | `inovector__mixpost` |
| postmill | `postmill-ai__postmill-app` |
| postsider | `lumizone__postsider` |
| post0 | `KittichoteKamalapirat__post0` |
| activepieces | `activepieces__activepieces`, piece paths relative to `packages/pieces/community/` |

## 1. Verdict table

| Repo | Licence of useful part | State of the code | Verdict | Reason |
|---|---|---|---|---|
| activepieces social pieces | MIT outside `ee` | Real. Bluesky, LinkedIn, Facebook, Instagram, Mastodon, Pinterest, Reddit, X, YouTube, Discord, Telegram. Few tests on publishing paths. No TikTok piece, no Threads piece | **Reuse code** | The only permissively licensed publishing code in the set. Single-shot actions: no checkpoints, no idempotency |
| trypost | AGPL-3.0 (`LICENSE.md`) | Most mature publisher. Laravel. `app/Jobs/PublishToSocialPlatform.php`, `app/Support/Social/*`, 541 feature/app tests. No Reddit | **Learn behaviour only** | Best crash safety, error classification, limits table |
| postiz | AGPL-3.0 | Real, widest network list. `libraries/nestjs-libraries/src/integrations/social/*.provider.ts`, Temporal in `apps/orchestrator/src/workflows/post-workflows/` (v1.1.3 newest) | **Learn behaviour only** | Best error string catalogue, Reddit, TikTok file upload, pending/check/finalize contract |
| social0 | AGPL-3.0; `social0-cli/`, `social0-mcp/` MIT | Real. TypeScript, Drizzle, Bun. Tests in `backend/server/src/tests`, `backend/background-worker/src/tests` | **Learn behaviour only** (backend); MIT CLI/MCP are thin API clients, optional | Closest stack to ours. Good schema (`backend/shared/src/db/schema.ts`), lease and API idempotency. LinkedIn and Graph calls are old |
| postbase | AGPL-3.0 | Real, compact. `lib/publish/{run,adapters,save-post,cancel,repeat}.ts`, `lib/platforms/*`, tests in `tests/`. No Pinterest, Reddit, Telegram, Discord | **Learn behaviour only** | Simplest complete publish loop. Best refresh lease (`lib/platforms/token-refresh.ts`) |
| mixpost | AGPL-3.0 (`LICENSE.md`) | Real but only Bluesky, Mastodon, Meta Pages, Pixelfed, X. Tests include PublishingReliabilityTest, MetaApiVersionTest | **Learn behaviour only** | Only repo with a full Bluesky DPoP OAuth client (`src/SocialProviders/Bluesky/`) |
| postmill | AGPL-3.0 | Postiz fork split into `libraries/providers/<net>/src/v1/social.adapter.ts`, about 100 packages, many specs. Inngest, not Temporal | **Learn behaviour only** | Versioned adapter layout, Telegram update reader. Graph v20.0 is old |
| postsider | AGPL-3.0 | Older postiz fork, more specs, SSRF spec for custom instances, API idempotency service | **Skip** except as test case ideas | Superseded by postiz. Graph v20.0. No Reddit provider |
| post0 | AGPL-3.0 | Postiz fork plus billing gate in `post.workflow.post0.v1.1.2.ts` | **Skip** | The workflow diff is an access check before each send and a "safe failure" prefix |

## 2. Best of breed per capability

| Capability | Best source | Why |
|---|---|---|
| Crash-safe publishing | trypost `app/Jobs/PublishToSocialPlatform.php`, `app/Support/Social/PublishCheckpoint.php` | Records intent before the mutating call, separates "failed" from "unconfirmed" |
| Slow media jobs | postiz `post.workflow.v1.1.3.ts` | Pending, check (read only), finalize (mutation) are three separate steps |
| Claim and lease on Postgres | social0 schema and worker; postbase `lib/publish/run.ts` | Same database style as ours |
| Refresh locking | postbase `lib/platforms/token-refresh.ts` | Lease column on the channel row; lost login and temporary outage are distinct errors |
| Error classification | trypost by numeric code; postiz for message text | Numeric codes survive wording changes. Postiz fills gaps where a network returns only text |
| Limits per network | trypost `Platform.php`, `ContentType.php` | One table for text, media, aspect, duration |
| Bluesky compose | activepieces `bluesky/src/lib/common/compose.ts` | MIT, tested, handles facets, cards, quotes, replies |
| Bluesky video | trypost | Uses the video service with service auth. Activepieces sends video through uploadBlob |
| Bluesky OAuth | mixpost `src/SocialProviders/Bluesky/` | PAR, PKCE, DPoP nonce retry, private_key_jwt |
| LinkedIn media | trypost | Follows `uploadInstructions` part by part |
| Reddit | postiz `reddit.provider.ts` | Handles media lease, missing id, flair, rules |
| TikTok bytes upload | postiz `tiktok.provider.ts` | FILE_UPLOAD avoids domain verification |
| X, link billing | postbase, social0 | Meter link posts, which cost more |
| API Idempotency-Key | social0 `backend/server/src/lib/api-idempotency.ts` | Body fingerprint, in-flight lock, refuses start without a store |
| Queue slots, approvals, share links | social0 schema | Small and close to what we need |
| Telegram connect | postmill `telegram/src/v1/update-reader.ts` | One reader per bot, never loses updates |

## 3. Port list

### 3.1 Permissive code to port (ranked)

1. `bluesky/src/lib/common/{compose,download,client,refs}.ts` (MIT). Port nearly whole; depends on `@atproto/api`. Changes: video through the video service (3.4), sessions stored per channel, our storage instead of piece files. `download.ts` is a bounded, SSRF-aware downloader worth using for every remote media fetch.
2. `linkedin/src/lib/common/index.ts` (590 lines). Post body, org listing, `x-restli-id`, error mapping. Changes: escape backslash first in little text, use `/rest/images` with PUT, add multiImage, video, document.
3. `instagram-business/src/lib/common/index.ts` and `actions/publishing/publish-carousel.ts`. Container create, wait, publish. Changes: Graph v23.0 to the pinned version, poll as a job rather than in-process, add checkpoints, 20 children.
4. `facebook-pages/src/lib/common/common.ts`. Page tokens and cursors. Changes: version, form encoding for feed posts with media, add reels and stories.
5. `mastodon/src/lib/common/client.ts` (569) and `actions/{post-status,upload-media,create-status}.ts`. Link header paging, error text, compose body, v2 media, optional `Idempotency-Key`. Change: always send the key.
6. `pinterest/src/lib/common/operations.ts` (454). Pin create, `media_source` builder, length assertions. Add the video flow.
7. `reddit/src/lib/common/client.ts` (207). Form requests, `json.errors` check, fullname helpers. Add media lease and permalink lookup.
8. `discord`, `telegram-bot`, `youtube`, `twitter` pieces: endpoint reference only. The X piece is thin (425 lines), so write X fresh.

TikTok and Threads have no permissive source here. Write them from this spec.

### 3.2 Pinned API versions: where repos disagree

| API | Seen | Use |
|---|---|---|
| Meta Graph | mixpost default v27.0 (selectable v21.0 to v27.0); trypost Facebook v27.0, Instagram v25.0; post0 v26.0 Facebook, v25.0 others; postiz v25.0; postbase v25.0 by env; activepieces v23.0; social0 v21.0 with some v18.0; postsider and postmill v20.0 | v27.0 Facebook; v25.0 Instagram (the highest version with an Instagram publisher behind it). One constant each |
| LinkedIn-Version header | 202611: trypost, postiz, postmill, activepieces; post0 202610; postbase 202609; postsider 202601; postiz comments call still 202306 | 202611, one constant, calendar reminder: versions are retired |
| LinkedIn endpoints | social0: legacy `/v2/assets` and ugc style; all others `/rest/*` | `/rest/*` |
| X host | `api.x.com/2`: trypost, postiz; `api.twitter.com/2`: postbase, postmill, part of social0; `upload.twitter.com/1.1` in social0 for OAuth 1.0a | `api.x.com/2` and v2 media only |
| Threads | v1.0 everywhere. Authorize host is `threads.net` or `www.threads.net` | `www.threads.net` (majority) |
| Mastodon media | v2: mixpost, postbase, activepieces; v1: postsider, postmill, post0 | `/api/v2/media` |
| TikTok, YouTube, Pinterest, Discord | v2, v3, v5, v10 | same |

| Limit | Disagreement | Use |
|---|---|---|
| Instagram carousel | 20: trypost, postiz; 10: social0, postsider, postmill | 20 |
| Instagram feed aspect floor | 0.75 trypost ("accepted live"); postiz message says 4:5 (0.8) | 0.75 (check) |
| Instagram daily posts | trypost caps at 50; postiz message says 25 | Read `content_publishing_limit` |
| Facebook text | 63206 API; trypost caps itself at 10000 | 63206 hard, soft warning |
| TikTok caption | 2200 trypost; 2000 postiz family | 2200 |
| Pinterest description | 800 trypost; 500 postiz family | 800 (check) |
| X long posts | 25000 trypost; 4000 postiz | 25000 for Premium only |
| Discord | 2000 trypost; 1980 postiz family (safety margin) | 2000 |
| Bluesky video | 300,000,000 bytes trypost (video service); 50 MiB social0, activepieces | 300 MB through the video service |
| Bluesky image | 976,560 to 1,000,000 bytes in all; a trypost comment says the limit is now 2 MB | Compress below 976,560 |

### 3.3 Limits table

Text and media counts:

| Network | Text | Media per post | Mixed image and video | Text only | Alt text max |
|---|---|---|---|---|---|
| Bluesky | 300 graphemes | 4 images or 1 video | no | yes | 2000 |
| Mastodon | 500 default, instance may differ; content warning counts | 4 | (check per instance) | yes | 1500 |
| X | 280; 25000 Premium | 4 | yes | yes | 1000 |
| LinkedIn | 3000 | 10 images, 1 video or 1 PDF | no | yes | 4086 |
| Facebook | 63206 | 10 | (check) | yes | 1000 |
| Instagram | 2200; trypost enforces 5 hashtags | feed 20, reel 1, story 1 | yes in carousel | no | 1000 |
| Threads | 500 | 10 | yes | yes | 1000 |
| TikTok | 2200 | 1 video or 35 photos | no | no | none |
| YouTube | title 100; description 5000 bytes; tags 500 total | 1 | n/a | no | none |
| Pinterest | title 100; description 800 | 1, or carousel 2 to 5 images | no | no | 500 |
| Reddit | title 300; text 10000 (postiz cap) | 1 (postiz) | no | yes | none |
| Telegram | 4096; caption 1024 | 10 | yes | yes | none |
| Discord | 2000 | 10 | yes | yes | 1024 |

Media sizes and durations (trypost values):

| Network | Image | Video | Max seconds |
|---|---|---|---|
| Instagram | 8 MB | feed and story 100 MB, reel 300 MB | feed 60, reel 900, story 60 |
| Facebook | 4 MB post, 10 MB story | 10 GB post, 1 GB reel and story | post 14400, reel 90, story 60 |
| LinkedIn | 5 MB, 36,152,320 pixels | 5 GB; PDF 100 MB | 600 |
| X | 5 MB | 8 GB | 1200 (account dependent) |
| Threads | 8 MB | 1 GB | 300 |
| TikTok | 20 MB | 4 GB | 600, lowered by creator_info |
| YouTube | n/a | 256 GB | Short 180 |
| Pinterest | 20 MB | 2 GB | 900 |
| Bluesky | 976,560 bytes | 300,000,000 bytes | 600 |
| Mastodon | 10 MB | 40 MB | instance |
| Discord | 20 MB | 20 MB | none |
| Telegram by URL | 5 MB | 20 MB | none |

Aspect ratios: Instagram feed image 0.75 to 1.91; Instagram reel 0.01 to 10; story video 0.1 to 10; Facebook reel and story 0.5 to 0.6; YouTube Short 1 or less; Threads image 0.1 to 10; Telegram up to 20:1 with width plus height at most 10000.

Image preparation: JPEG, target width 1440 Instagram and Threads, 2048 Facebook, X, LinkedIn, Bluesky, 1080 TikTok, 1000 Pinterest. When over the byte limit, trypost shrinks dimensions in 10 percent steps instead of quality. GIF is accepted on X, Bluesky, Mastodon, Discord, Telegram, LinkedIn.

### 3.4 Per-network specification

"Dead" = ask the user to reconnect. "Retry" = safe to try again. "Content" = the user must change the post.

#### Bluesky
- **Auth, simple**: handle plus app password. `POST {pds}/xrpc/com.atproto.server.createSession {identifier,password}`, default service `https://bsky.social`. Access JWT about 2 h. Refresh: `POST com.atproto.server.refreshSession` with the refresh JWT as bearer and no body; single use. Fall back to the app password. Sign-in limit 30 per 5 min and 300 per day, so cache sessions: postbase signs in on every call and can hit this.
- **Auth, OAuth**: read `{server}/.well-known/oauth-authorization-server`; pushed authorization request with PKCE S256, scope `atproto transition:generic`, `client_id` = URL of our client metadata JSON, `private_key_jwt` assertion (ES256) and a DPoP proof. Redirect with `client_id` and `request_uri`. Token `sub` is the DID. API calls use `Authorization: DPoP` plus a proof (`htm`, `htu`, `jti`, `iat`, `nonce`, `ath`). Keep separate nonces for the auth server and the PDS; retry once on `use_dpop_nonce`. Store the DPoP key per channel, encrypted.
- **Post**: `com.atproto.repo.createRecord`, collection `app.bsky.feed.post`, fields `text`, `createdAt`, `facets`, `embed`, `langs`, `reply {root,parent}` each with uri and cid. Facets use UTF-8 byte offsets. The link card is built by the client (`app.bsky.embed.external`).
- **Images**: `com.atproto.repo.uploadBlob`, then `app.bsky.embed.images`.
- **Video**: find the PDS from the DID document (plc.directory or did:web). `getServiceAuth` twice: audience `did:web:{pds host}` with lxm `com.atproto.repo.uploadBlob`, and audience `did:web:video.bsky.app` with lxm `app.bsky.video.getJobStatus`. POST bytes to `https://video.bsky.app/xrpc/app.bsky.video.uploadVideo?did=&name=`; HTTP 409 means the job already exists. Poll `getJobStatus` until `JOB_STATE_COMPLETED` or `JOB_STATE_FAILED`, 2 s growing to 30 s, about 420 s total.
- **URL**: `https://bsky.app/profile/{handle}/post/{rkey}`, rkey = last segment of the at-uri.
- **Metrics**: `app.bsky.feed.getPosts?uris=`: like, reply, repost, quote counts. No impressions.
- **Errors**: `ExpiredToken`, `InvalidToken` refresh then dead; `BlobTooLarge` or 413 content; `InvalidRequest` content; 429 retry; `unconfirmed_email` user action.

#### Mastodon
- **Auth**: register per instance `POST /api/v1/apps`, cache client id and secret by instance and redirect URI. `{instance}/oauth/authorize`, `/oauth/token`. No PKCE. Scopes `read:accounts read:statuses write:statuses write:media` (postbase uses broader `read write`). Tokens do not expire. Revoke at `/oauth/revoke`.
- **SSRF**: the instance URL is user input. Require https, no port or credentials, public DNS answers, no redirects.
- **Media**: `POST /api/v2/media` multipart. `url` null means still processing: poll `GET /api/v1/media/{id}`, 206 pending, 200 ready.
- **Post**: `POST /api/v1/statuses` with `status`, `media_ids`, `visibility`, `spoiler_text`, `poll`, `in_reply_to_id`, and header `Idempotency-Key` = target id plus segment index. Kept about 1 h, so a resend inside that window is safe.
- **URL**: `url` in the response. **Metrics**: `GET /api/v1/statuses/{id}`: favourites, reblogs, replies.
- **Limits**: about 300 requests per 5 min, 30 media uploads per 30 min.
- **Errors**: 401 dead; 403 permission; 413, 422 content; 429, 503 retry.

#### X
- **Auth**: OAuth 2 with PKCE S256; authorize `https://x.com/i/oauth2/authorize`, token `POST https://api.x.com/2/oauth2/token` with Basic auth. Scopes `tweet.read tweet.write users.read media.write offline.access`. Access 2 h; refresh token rotates and is single use, so the refresh lock is mandatory.
- **Media**: image `POST /2/media/upload`. Chunked: `/2/media/upload/initialize {media_type,total_bytes,media_category}`, `/{id}/append` multipart with `segment_index` (1 MB parts), `/{id}/finalize`, then `GET /2/media/upload?command=STATUS&media_id=`. States `pending`, `in_progress`, `succeeded`, `failed`; obey `check_after_secs`. Alt text `POST /2/media/metadata`.
- **Post**: `POST /2/tweets` with `text`, `media.media_ids`, `reply.in_reply_to_tweet_id`, `poll`, `made_with_ai`, `reply_settings`. Poll 2 to 4 options of 25 characters, 5 to 10080 min.
- **URL**: `https://x.com/{username}/status/{id}`.
- **Metrics**: `GET /2/tweets?ids=&tweet.fields=public_metrics`; `non_public_metrics` only for posts under 30 days old.
- **Cost**: billed per request, posts with links cost more. Meter per tenant and consider tenant-owned app credentials (social0 `x_app_credentials`).
- **Errors**: "not allowed to create a Tweet" and `duplicate-rules` = duplicate content; `usage-capped`, `credits-depleted` = our account or plan; `user-suspended`, `client-forbidden` stop; one cashtag maximum; crypto addresses blocked in the first 7 days; 429 wait for `x-rate-limit-reset` or `x-user-limit-24hour-reset`. There is no idempotency key: a lost reply is unconfirmed.

#### LinkedIn (member and organisation)
- **Auth**: `https://www.linkedin.com/oauth/v2/authorization` and `/accessToken`. No PKCE. Member scopes `openid profile email w_member_social`. Organisation scopes `w_organization_social r_organization_social rw_organization_admin`. Many apps get no refresh token, so support "expires on" warnings. Refresh returns the same refresh token.
- **Identity**: `/v2/userinfo` gives `urn:li:person:{sub}`. Organisations: `/rest/organizationAcls?q=roleAssignee`; accept `ADMINISTRATOR`, `CONTENT_ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER` with state `APPROVED`.
- **Headers**: `LinkedIn-Version: 202611`, `X-Restli-Protocol-Version: 2.0.0`.
- **Post**: `POST /rest/posts` with `author`, `commentary`, `visibility`, `distribution`, `lifecycleState`, `content`. The id is in response header `x-restli-id`, not the body.
- **Little text**: escape `\ | { } @ [ ] ( ) < > # * _ ~`, backslash first. Leave real hashtags unescaped. Mention: `@[Name](urn:li:organization:id)`. An unescaped bracket can silently cut the text.
- **Images**: `/rest/images?action=initializeUpload`, PUT, poll to `AVAILABLE`. Two or more use `multiImage`.
- **Video**: `/rest/videos?action=initializeUpload` with `fileSizeBytes`; PUT each byte range to its own instruction URL, collect ETags, `finalizeUpload`, poll to `AVAILABLE` or `PROCESSING_FAILED`.
- **Document**: `/rest/documents`, single PUT, PDF. Postiz builds carousels by turning images into a PDF.
- **Link post**: `article` with `source`, title under 400, description, thumbnail image urn. No automatic scraping.
- **First comment**: `POST /v2/socialActions/{urn}/comments` (trypost) or `/rest/socialActions/...` (postiz). 404 "Unable to obtain activity" just after posting: retry.
- **URL**: `https://www.linkedin.com/feed/update/{urn}`.
- **Metrics**: trypost has none for LinkedIn. Treat member analytics as unavailable; organisation statistics need their own design (check).

#### Facebook Pages
- **Auth**: Facebook Login, `auth_type=rerequest`, no PKCE. Scopes `pages_show_list pages_read_engagement pages_manage_posts read_insights business_management`, plus `pages_read_user_content pages_manage_engagement` for comments. Exchange for a long-lived user token, then `/me/accounts` page tokens, which have no expiry. Also walk `owned_pages` and `client_pages` per business, or agency pages are missing. A page without `access_token` cannot be published to.
- **Feed**: `POST /{page}/feed`, form encoded. JSON silently drops `attached_media[*]`. Photos: `POST /{page}/photos published=false`, then `attached_media`.
- **Video**: `POST /{page}/videos` with `file_url`.
- **Reel**: `/{page}/video_reels` start, upload to `rupload.facebook.com` with a `file_url` header, poll `fields=status`, finish with `video_state=PUBLISHED`.
- **Stories**: `/{page}/photo_stories`, `/{page}/video_stories`.
- **URLs**: `facebook.com/{postId}`, `/{pageId}/videos/{id}`, `/reel/{id}`, `/stories/{pageId}/{id}`.
- **Metrics**: `post_media_view`, `post_total_media_view_unique`, `post_reactions_like_total`, `post_clicks` (lifetime); reels through `/{video}/video_insights`; counts through `reactions.limit(0).summary(total_count)`, `shares`, `comments`.
- **Dead**: code 190 (subcodes 458, 460, 463, 464, 467), "must be granted before impersonating". Subcode 459 is a security check and 492 a lost page role: tell the user which.
- **Rate**: 4, 17, 32, 341, 613, 80001 to 80014. Use `estimated_time_to_regain_access` in `X-Business-Use-Case-Usage`.
- **Transient**: 1, 2, 1390008. **Permission**: 10, 200 to 299. **Gone**: 100 with subcode 33.
- **Content**: 506 duplicate; 1366046 photo over 4 MB; 1366051 already posted; 1346003 abusive; 1404102 standards; 2061006 bad URL; 1609005 and 1500 link rejected (repost without the link); 1363019 to 1363045 video; 4854002 identity confirmation.

#### Instagram
- **Path A, Instagram Login**: `https://www.instagram.com/oauth/authorize`; `POST https://api.instagram.com/oauth/access_token`; exchange with `graph.instagram.com/access_token?grant_type=ig_exchange_token`; refresh `/refresh_access_token?grant_type=ig_refresh_token`. 60 days. Cannot be refreshed after expiry. Scopes `instagram_business_basic`, `_content_publish`, `_manage_insights`, `_manage_comments`.
- **Path B, via Facebook Page**: `instagram_basic instagram_content_publish instagram_manage_insights instagram_manage_comments pages_show_list pages_read_engagement business_management`; page token, host `graph.facebook.com`.
- **Flow**: (1) `POST /{ig}/media`: `image_url`; or `video_url` with `media_type=REELS`; or `STORIES`; for carousels one container per child with `is_carousel_item=true`, then a parent with `media_type=CAROUSEL` and `children`. (2) Poll `GET /{container}?fields=status_code,status`: `IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED`. Poll images too, or publishing returns 9007/2207027. (3) `POST /{ig}/media_publish creation_id`. (4) `GET /{media}?fields=permalink`.
- **Options**: up to 3 `collaborators`; `cover_url` or `thumb_offset`; `trial_params.graduation_strategy` `MANUAL` or `SS_PERFORMANCE`; `is_ai_generated` (postiz uses v27.0 for it); first comment `POST /{media}/comments`.
- **Media must be a public URL.** Use signed links that outlive the poll window.
- **After an error on media_publish** (2207032, 2207051): the post may be live. Read the container status and the newest media before deciding.
- **Quota**: `GET /{ig}/content_publishing_limit`.
- **Retry**: 2207027, 2207052, 2207082. **Server side, new container**: 2207001, 2207003, 2207006, 2207008, 2207020, 2207032, 2207053. Postiz differs: it treats 2207001 as spam and stops, and stops on most of this group. Allow one new container at most.
- **Content**: 2207004 too large, 2207005 format, 2207009 and 36003 aspect, 2207010 caption, 2207018 collaborator, 2207023 media type, 2207026 video format, 2207028 carousel, 2207040 tags, 2207057 thumb offset, 2207081 no trial reels, 2207099 audio volume 0.
- **Account**: 2207042 daily limit, 2207050 restricted, 2207051 blocked, 2207078 trial reel limit.
- **Metrics**: `/{media}/insights`: reach, views, likes, comments, shares, saved.

#### Threads
- **Auth**: `https://www.threads.net/oauth/authorize`; `graph.threads.net/oauth/access_token`; `th_exchange_token`; `th_refresh_token`. 60 days, refresh before expiry. Scopes `threads_basic threads_content_publish threads_manage_insights threads_manage_replies`.
- **Flow**: `POST /v1.0/{user}/threads` form body, `media_type` `TEXT`, `IMAGE`, `VIDEO`, `CAROUSEL`; poll `fields=status,error_message`; `POST /{user}/threads_publish`. Container lives 24 h. Publishing a published container returns the same id, so that call is safe to repeat.
- **Replies**: `reply_to_id`, strictly in order.
- Error 24 with subcode 4279009: recreate the container, at most 3 times. Handle ids as strings; they exceed JS safe integers.
- **URL**: `permalink`. **Metrics**: views, likes, replies, reposts, quotes.

#### TikTok
- **Auth**: `https://www.tiktok.com/v2/auth/authorize/` with `client_key` and comma-separated scopes; token `https://open.tiktokapis.com/v2/oauth/token/`. Scopes `user.info.basic user.info.profile user.info.stats video.publish video.upload video.list`. The web flow in these repos sends no usable PKCE challenge. Access token 24 h (postiz refreshes after 2 h); refresh rotates.
- **Before composing**: `POST /v2/post/publish/creator_info/query/`, cache 5 min. The UI must offer only returned `privacy_level_options`, honour the comment, duet and stitch flags, enforce `max_video_post_duration_sec`, and show the music usage and branded content text.
- **Post**: `/v2/post/publish/video/init/`, `/content/init/` for photos (`DIRECT_POST` or `MEDIA_UPLOAD`), `/inbox/video/init/` for drafts.
- **Source**: `PULL_FROM_URL` needs a verified domain. `FILE_UPLOAD`: one chunk up to 64 MB, else 10 MB chunks, `total_chunk_count = floor(size/chunk)`, last chunk takes the remainder, PUT with `Content-Range`. Use FILE_UPLOAD for video. Photos need URLs, so verify the domain anyway.
- **Status**: `/v2/post/publish/status/fetch/` until `PUBLISH_COMPLETE`, `SEND_TO_USER_INBOX` (draft delivered, also final) or `FAILED`. Read `publicaly_available_post_id` (their spelling) from raw text; int64 breaks JSON numbers.
- **URL**: `https://www.tiktok.com/@{user}/video/{id}` or `/photo/{id}`. May be missing for private posts.
- **Errors**: creator info errors can arrive with HTTP 200, so always read `error.code`. Stop: `spam_risk_user_banned_from_posting`, `scope_permission_missed`. Wait: `spam_risk_too_many_posts`, `reached_active_user_cap`, `rate_limit_exceeded`, `spam_risk_too_many_pending_share` (5 drafts per 24 h). Content: `spam_risk_text`, `picture_size_check_failed`, `invalid_file_upload`.
- **Metrics**: `/v2/video/query/`, `/v2/user/info/`.
- Unaudited apps can only post privately (check current policy).

#### YouTube
- **Auth**: Google OAuth, `access_type=offline prompt=consent`. Scopes `youtube.upload youtube.readonly yt-analytics.readonly`; `youtube.force-ssl` only for comments. Access 1 h; refresh token not rotated.
- **Upload**: `POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`; store the `Location` URL before sending bytes; PUT 8 to 10 MB chunks; 308 plus `Range` gives the offset. On 500, 502, 503, 504 or a dropped link, probe with `Content-Range: bytes */{total}` and continue. The stored session URL lets a restarted worker resume without a second video.
- **Rules**: title 100 and no `<` or `>`; tags with spaces count two extra characters. Set the thumbnail after the upload.
- **URL**: `/shorts/{id}` when vertical and up to 180 s, else `/watch?v={id}`.
- **Errors**: `quotaExceeded`, `uploadLimitExceeded`, `defaultVideoInsertPerDayPerProject` wait to next day; `rateLimitExceeded` retry; `youtubeSignupRequired` no channel; `invalid_rapt` Workspace session policy, reconnect; `authenticatedUserAccountSuspended` stop.
- **Metrics**: `videos?part=statistics`, youtubeAnalytics reports.

#### Pinterest
- **Auth**: `https://www.pinterest.com/oauth/`; `POST https://api.pinterest.com/v5/oauth/token` Basic auth. Scopes `boards:read boards:write pins:read pins:write user_accounts:read`. Access 30 days.
- **Post**: `POST /v5/pins` with `board_id`, `title`, `description`, `link`, `alt_text`, `media_source`: `image_url`, `image_base64`, `multiple_image_urls` (2 to 5), or `video_id` with a cover.
- **Video**: `POST /v5/media`, multipart upload to the returned URL with its fields, poll `GET /v5/media/{id}`.
- **URL**: `https://www.pinterest.com/pin/{id}`. **Metrics**: `/v5/pins/{id}/analytics`.
- HTTP 400 code 1 on save is transient: 120 s, up to 5 times. Trial apps use `api-sandbox.pinterest.com`.

#### Reddit
- **Auth**: `https://www.reddit.com/api/v1/authorize` with `duration=permanent`; `https://www.reddit.com/api/v1/access_token` Basic auth; no PKCE. Scopes `identity read submit flair history`. The refresh token is permanent and not returned again: keep the old one. API host `https://oauth.reddit.com`, custom User-Agent.
- **Before composing**: `/r/{sub}/about`, `/api/v1/{sub}/post_requirements`, `/r/{sub}/api/link_flair_v2`.
- **Media**: `POST /api/media/asset` (filepath, mimetype), then a form POST to the returned S3 action; `Location` in the XML is the URL. Video needs a poster image.
- **Post**: `POST /api/submit` form with `api_type=json`, `sr`, `title`, `kind` (`self`, `link`, `image`, `video`, `videogif`), `text` or `url`, `flair_id`. Image and video replies carry no id: search `/user/{name}/submitted?sort=new` by subreddit, title and time.
- **Errors**: HTTP 200 can hold failures in `json.errors`; `RATELIMIT` = wait. One request at a time. No idempotency key.
- **Metrics**: `/api/info?id=t3_{id}`: score, num_comments, upvote_ratio.

#### Telegram
- **Connect**: shared or tenant bot. Show a one-time code, user posts `/connect {code}` in the channel, bot reads the update. Reject private chats, or posts go to the user's own chat. A bot allows a webhook or `getUpdates`, not both. One bot has one update queue, so use a single reader.
- **Post**: `sendMessage`, `sendPhoto`, `sendVideo`, `sendDocument`, `sendMediaGroup` (2 to 10), `parse_mode=HTML`. Text over 1024 with media: send media, then text as a reply.
- **URL**: `t.me/{username}/{id}`, private `t.me/c/{id without -100}/{id}`.
- **Errors**: 401 token; 403 bot is not admin; 429 `parameters.retry_after`. No metrics through the bot API in any repo.

#### Discord
- **Connect**: `https://discord.com/api/oauth2/authorize`, scopes `bot identify guilds`, permissions 248832; the token response contains the guild. Posting uses our bot token.
- **Post**: `POST /api/v10/channels/{id}/messages`, channel types 0 and 5. Send `allowed_mentions: {parse: []}` unless the user opts in. Check on every send that the channel belongs to the connected guild, because the bot token reaches all tenants' servers.
- **URL**: `https://discord.com/channels/{guild}/{channel}/{message}`.
- **Errors**: 50001 no access, 50013 permission, 10003 channel gone, 40005 too large, 401, 429.

### 3.5 Engine design for our stack

**Tables** (all with `org_id` and RLS):
- `posts`: base content, media ids, status (`draft`, `in_review`, `scheduled`, `publishing`, `published`, `partial`, `failed`), `scheduled_at`, recurrence.
- `post_targets`: one row per post and channel, unique `(post_id, channel_id)`. Fields: `variant` JSON (nullable text, media, content type, network options; null inherits the base), `status` (`pending`, `publishing`, `waiting`, `published`, `failed`, `unconfirmed`), `claimed_at`, `heartbeat_at`, `attempts`, `next_attempt_at`, `checkpoint` JSON, `external_id`, `external_url`, `error_code`, `error_text`. Unique `(channel_id, external_id)` where not null.
- `publish_attempts`: append only.
- `channels`: encrypted tokens, `token_expires_at`, `refresh_lock_until`, `status`.
- `queue_slots`: channel, weekday, minute, in the workspace timezone.
- `post_approvals`: hashed token, status, reviewer name, comment.

**Algorithm**
1. A pg-boss cron each minute finds due targets and enqueues one job per target with a singleton key. The row is the truth, the job is only a nudge.
2. The worker claims with one conditional UPDATE. Zero rows means another worker has it.
3. Heartbeat every 60 s while working. A sweep treats 15 min of silence as abandoned.
4. Upload media and create containers. Save every remote id to `checkpoint` at once.
5. Slow processing: status `waiting`, set `next_attempt_at`, end the job. Never hold a worker in a poll loop.
6. Write `publish_sent=true` in a committed transaction, then make the publish call.
7. On success, store id and URL, clear the checkpoint.
8. When all targets are final, compute the post status under a row lock and notify once.

**Outcome after `publish_sent`**

| Outcome | Action |
|---|---|
| Clear refusal (4xx with a known code) | Clear the flag, classify, retry or fail |
| Connection never opened (DNS failure, refused) | Safe to retry |
| Timeout, reset, 5xx, success without an id, worker died | `unconfirmed`. Never resend automatically |
| Network can answer or dedupe | Resolve it: Mastodon key, Threads republish, Instagram container status and newest media, TikTok publish id, YouTube session URL, Reddit submitted list |
| Network cannot answer (X, LinkedIn, Pinterest, Facebook feed, Discord, Telegram) | Ask the user to look, then offer "It is there" and "Post again" |

Sweep: abandoned with no `publish_sent` returns to `pending`; abandoned with it becomes `unconfirmed`.

**Retry ladder**: 401 = refresh, one retry. Transient before sending = 5, 15, 30, 60 min, then fail. Rate limit = the network's reset time, else 1, 2, 4 h, cap 24 h. Keep the time in `next_attempt_at`, not in a delayed job. Count each cause separately. Content and permission errors never retry.

**Threads and first comments**: checkpoint each posted segment with a hash of its text and media. Resume at the first missing one. A failed first comment is a warning on a published post, not a failure.

**Token refresh**: claim `refresh_lock_until` (30 s) by conditional UPDATE. Losers wait up to 10 s for a changed token. After claiming, reread the row; if the token changed, use it. Keep the old refresh token when none is returned, never store a blank, retry the save. Dead only on a definite `invalid_grant` after a reread; outages and bad app credentials are temporary errors. Proactive job: Instagram and Threads daily when under 7 days remain, X, TikTok and Bluesky shortly before use.

**Approval**: social0 approvals are advisory and never block publishing. Ours should gate: a post in review cannot be scheduled, and an edit after approval resets it. Public links use the newest token only; older ones return 410.

**API**: `Idempotency-Key` per org, method, path; SHA-256 of the canonical body; 24 h retention; 422 for a different body, 409 while in flight; do not store errors.

**Calendar**: store UTC plus the workspace timezone; step recurrences in local time so daylight saving does not shift them; create the next occurrence once through an atomic flag.

### 3.6 Build order

1. Engine with a fake network, crash tests at each step.
2. Bluesky, Mastodon, Telegram, Discord: no app review.
3. LinkedIn member, X, Pinterest, Reddit, YouTube.
4. Facebook, Instagram, Threads, TikTok, LinkedIn organisation: apply for app review now, since approval is outside our control.

## 4. Things the READMEs do not tell you

- **social0 "Trial reel" is not one.** It only sets `share_to_feed=false`. Real trial reels need `trial_params`.
- **social0 size caps**: LinkedIn, Pinterest and X video 40 MB, YouTube 512 MB. It also appends `#Shorts`.
- **social0 Facebook refresh** uses `grant_type=fb_refresh_token`, which no other repo uses and looks wrong.
- **social0 treats any failed refresh as "please reconnect"**, so an outage looks like a dead login. Postmill goes further and disconnects the channel.
- **postiz LinkedIn video bug**: all 2 MB parts go to the first instruction URL with an empty upload token. Do not copy that behaviour.
- **postiz X images** are re-encoded to GIF at width 1000, which costs quality.
- **postiz has no refresh lock.** After a failure it rereads the database 3 times for a token another worker rotated.
- **postiz retry safety**: mutation activities run at most once; a heartbeat timeout with no heartbeat details means "never started" and is safe to retry.
- **postbase drops the thread tail** when a channel has a variant body.
- **postbase Bluesky and Mastodon send no alt text**: Bluesky alt is always empty, Mastodon uploads carry no description.
- **postmill Telegram**: the browser's update offset used to acknowledge comment replies without saving them. Never let a client move the offset.
- **activepieces LinkedIn** does not escape backslashes. Its Instagram carousel has no idempotency.
- **activepieces Facebook** sends JSON, which is unsafe with `attached_media`.
- **postbase and postsider** both guard federated instance URLs against SSRF. This is easy to miss and serious on multi-tenant hosting.
- **Numbers as ids**: Threads and TikTok ids lose precision in `JSON.parse`. Keep them as text.
- **Trypost has no LinkedIn metrics.** Do not promise member post analytics.

Not verified: current vendor policies, prices and app review rules; anything marked (check); behaviour of any repo at runtime.
