-- Videos made straight from words, pictures or another video, without a template. What was asked for is kept in "ask".
alter table videos drop constraint if exists videos_engine_check;
alter table videos add constraint videos_engine_check check (engine in ('studio','fal','gemini','comfy','platform','premium'));
alter table videos alter column template drop not null;
alter table videos add column ask jsonb;
alter table videos add constraint videos_kind_check check (template is not null or ask is not null);
