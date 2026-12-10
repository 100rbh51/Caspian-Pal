alter table public.posts
  add column if not exists music_title text,
  add column if not exists music_artist text,
  add column if not exists music_cover text,
  add column if not exists music_preview_url text,
  add column if not exists music_start_sec integer default 0,
  add column if not exists music_duration integer default 30,
  add column if not exists media_edits jsonb default '{}'::jsonb;

alter table public.stories
  add column if not exists music_title text,
  add column if not exists music_artist text,
  add column if not exists music_cover text,
  add column if not exists music_preview_url text,
  add column if not exists music_start_sec integer default 0,
  add column if not exists music_duration integer default 30,
  add column if not exists media_edits jsonb default '{}'::jsonb;

alter table public.reels
  add column if not exists music_title text,
  add column if not exists music_artist text,
  add column if not exists music_cover text,
  add column if not exists music_preview_url text,
  add column if not exists music_start_sec integer default 0,
  add column if not exists music_duration integer default 30,
  add column if not exists media_edits jsonb default '{}'::jsonb;
