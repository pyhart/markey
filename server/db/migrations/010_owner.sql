-- What the owner of the platform sees: who came and went, what the owner changed, and errors of the server. Nothing here holds what customers write.
create table platform_log (id bigint generated always as identity primary key, kind text not null check (kind in ('account','owner','error')), action text not null, user_id text, workspace_id uuid, detail jsonb not null default '{}', ip text, times int not null default 1, created_at timestamptz not null default now(), last_at timestamptz not null default now());
create index on platform_log (last_at desc); create index on platform_log (user_id, last_at desc);
-- A blocked person cannot sign in, and keys they made stop working.
create table blocked_users (user_id text primary key, blocked_by text not null, created_at timestamptz not null default now());
revoke all on platform_log, blocked_users from app_rls;
