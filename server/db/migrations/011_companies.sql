-- The developer of the platform can invite companies, hold or restrict a person or a company for a while, and send notices.
-- level 'view': can look, cannot change. level 'none': no access. The idea of a reason and an end date comes from better-auth's admin plugin (MIT).
create table holds (id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('person','company')), about text not null, level text not null check (level in ('view','none')), reason text not null default '', until timestamptz, stopped jsonb not null default '{}', made_by text not null, created_at timestamptz not null default now(), unique (kind, about));
insert into holds (kind, about, level, made_by, created_at) select 'person', user_id, 'none', blocked_by, created_at from blocked_users;
drop table blocked_users;
create view blocked_users as select about as user_id, reason, until, made_by as blocked_by, created_at from holds where kind = 'person' and level = 'none' and (until is null or until > now());
-- Set while a company has no access, so nothing of it runs or shows in public.
alter table workspaces add column held boolean not null default false;
create table org_invites (id uuid primary key default gen_random_uuid(), email text not null, company text not null default '', org_id uuid references orgs on delete cascade, role text not null default 'owner' check (role in ('owner','admin')), credits int not null default 0, token_hash text not null unique, invited_by text not null, expires_at timestamptz not null, accepted_at timestamptz, created_at timestamptz not null default now());
create index on org_invites (lower(email));
create table notices (id uuid primary key default gen_random_uuid(), user_id text, org_id uuid references orgs on delete cascade, body text not null, made_by text not null, created_at timestamptz not null default now());
create table notice_reads (notice_id uuid not null references notices on delete cascade, user_id text not null, read_at timestamptz not null default now(), primary key (notice_id, user_id));
-- Someone who signed up while sign-up is on request. They can start a company once the developer accepts.
create table join_requests (user_id text primary key, status text not null default 'waiting' check (status in ('waiting','declined')), created_at timestamptz not null default now());
revoke all on join_requests, holds, blocked_users, org_invites, notices, notice_reads from app_rls;
