alter table runs add column restarts int not null default 0;
alter table workflows add column permissions text[] not null default '{}', add column trigger_error text, add column poll_failures int not null default 0;
create index on workflows (workspace_id, trigger_type) where enabled;
create index on runs ((wait->>'event'), contact_id) where status = 'waiting';
alter table conversations add column ai_draft text;
alter table ai_threads add column error text;
create index on ai_threads (status, lease_until);
