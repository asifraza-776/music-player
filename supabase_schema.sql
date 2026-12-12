-- Run this 1 query in your Supabase Dashboard -> SQL Editor -> New Query
create table if not exists public.user_libraries (
  user_id text primary key,
  liked_tracks jsonb not null default '[]'::jsonb,
  liked_albums jsonb not null default '[]'::jsonb,
  liked_playlists jsonb not null default '[]'::jsonb,
  custom_playlists jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Keep direct public anon table access locked; Express backend verifies users via service_role
alter table public.user_libraries enable row level security;
