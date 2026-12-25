-- Settings of whoever runs the platform. Every value is encrypted with the master key.
create table platform_settings (key text primary key, value bytea not null, updated_at timestamptz not null default now());
-- Outside apps that sign in to this platform, such as Claude or ChatGPT.
create table oauth_clients (id text primary key, name text not null, redirect_uris text[] not null, created_at timestamptz not null default now());
create table oauth_codes (code_hash text primary key, client_id text not null references oauth_clients on delete cascade, user_id text not null, workspace_id uuid not null references workspaces on delete cascade, permissions text[] not null, redirect_uri text not null, challenge text not null, resource text, expires_at timestamptz not null);
alter table api_keys add column client_id text;
-- Addresses that Zapier, Make and other software ask us to call. They stop working together with the key that made them.
alter table webhook_endpoints add column key_id uuid references api_keys on delete cascade;
revoke all on platform_settings, oauth_clients, oauth_codes from app_rls;
