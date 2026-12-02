-- Pages of YouTube Shorts for the Premium/Max Shorts feed, cached so scrolling
-- doesn't use up the shared YouTube quota. Only the find-video function (service role) reads it.
create table if not exists public.shorts_lookup_cache (
  cache_key text primary key,
  videos jsonb not null default '[]'::jsonb,
  next_page_token text,
  fetched_at timestamptz not null default now()
);

alter table public.shorts_lookup_cache enable row level security;
revoke all on public.shorts_lookup_cache from anon, authenticated;
