-- A video can have any size. "out" is what the finished file should be, "more" are the same video in other sizes.
alter table videos drop constraint if exists videos_ratio_check;
alter table videos add constraint videos_ratio_check check (ratio ~ '^[0-9]{1,2}:[0-9]{1,2}$');
alter table videos add column out jsonb;
alter table videos add column more jsonb not null default '[]';
