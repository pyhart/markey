-- Added after reading the source repositories.
create table touches (id bigint generated always as identity primary key, contact_id uuid not null references contacts on delete cascade, channel text not null, source text, medium text, utm_campaign text, campaign_id uuid, content text, term text, click_id text, referrer text, landing text, ref_type text, ref_id text, created_at timestamptz not null default now()); select ws('touches'); create index on touches (contact_id, created_at);
create table deal_stage_history (id bigint generated always as identity primary key, deal_id uuid not null references deals on delete cascade, from_stage uuid, to_stage uuid not null, seconds bigint, actor text, created_at timestamptz not null default now()); select ws('deal_stage_history');
create table saved_views (id uuid primary key default gen_random_uuid(), entity text not null, name text not null, filter jsonb not null default '{}', sort text, layout text not null default 'table', owner_id text, shared boolean not null default true, created_at timestamptz not null default now()); select ws('saved_views');
create table merges (id bigint generated always as identity primary key, winner_id uuid not null, loser jsonb not null, actor text, created_at timestamptz not null default now()); select ws('merges');
create table score_log (id bigint generated always as identity primary key, contact_id uuid not null references contacts on delete cascade, event_type text not null, points int not null, created_at timestamptz not null default now()); select ws('score_log'); create index on score_log (contact_id, created_at);
create table web_salts (day date primary key, salt bytea not null); -- random daily salts, deleted after two days
revoke all on web_salts from app_rls;
alter table conversations add column waiting_since timestamptz;
create table webhook_receipts (provider text not null, delivery_id text not null, created_at timestamptz not null default now(), primary key (provider, delivery_id));
revoke all on webhook_receipts from app_rls;
grant select, insert, update, delete on touches, deal_stage_history, saved_views, merges, score_log to app_rls;
grant usage on all sequences in schema public to app_rls;
create table oauth_states (id text primary key, workspace_id uuid not null, user_id text not null, provider text not null, verifier text, params jsonb not null default '{}', accounts bytea, expires_at timestamptz not null default now() + interval '20 minutes');
revoke all on oauth_states from app_rls;
create table connector_store (connection_id uuid, scope text not null, key text not null, value jsonb); select ws('connector_store'); create unique index on connector_store (workspace_id, scope, key);
grant select, insert, update, delete on connector_store to app_rls;
alter table email_messages drop constraint email_messages_status_check, add constraint email_messages_status_check check (status in ('queued','sending','sent','delivered','bounced','complained','failed','skipped','unknown'));
create table sender_slots (sender_id uuid primary key references email_senders on delete cascade, last_at timestamptz not null default now(), factor real not null default 1, sent_today int not null default 0, day date not null default current_date, paused_until timestamptz, errors int not null default 0);
revoke all on sender_slots from app_rls;
create index on email_messages (status, claimed_at) where status = 'sending';
create index on suppressions (address);
grant update (contact_id) on consent_log to app_rls; -- merging contacts moves the history, nothing else may change it
