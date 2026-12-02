-- Study material from trusted sites (e.g. a teacher's IB website), split into short
-- passages. The study AI searches these first and lists the ones it used as sources.
-- Admins load material with SQL or the ingest script; students only search it.
create table if not exists public.study_sources (
  id uuid primary key default gen_random_uuid(),
  site text not null check (char_length(site) between 1 and 120),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  title text not null check (char_length(title) between 1 and 200),
  subject text check (subject is null or char_length(subject) <= 60),
  content text not null check (char_length(content) between 1 and 4000),
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(subject, '')), 'B') ||
    setweight(to_tsvector('english', content), 'C')
  ) stored,
  added_at timestamptz not null default now()
);
create index if not exists study_sources_search_idx on public.study_sources using gin (search);

alter table public.study_sources enable row level security;
revoke all on public.study_sources from anon, authenticated;

-- The best-matching passages for a question. Any word may match; more matches rank higher.
create or replace function public.match_study_sources(p_query text, p_limit integer default 4)
returns table (id uuid, site text, url text, title text, content text)
language sql stable security definer set search_path = public as $$
  with q as (
    select to_tsquery('english', string_agg(w, ' | ')) as tsq
    from (
      select distinct lexeme as w
      from unnest(to_tsvector('english', left(coalesce(p_query, ''), 1000)))
      limit 30
    ) words
  )
  select s.id, s.site, s.url, s.title, s.content
  from study_sources s, q
  where q.tsq is not null and s.search @@ q.tsq
  order by ts_rank_cd(s.search, q.tsq) desc
  limit least(greatest(coalesce(p_limit, 4), 1), 6);
$$;
revoke all on function public.match_study_sources(text, integer) from public, anon;
grant execute on function public.match_study_sources(text, integer) to authenticated;

-- What each AI reply was based on, so the app can show it under the reply.
alter table public.study_session_messages add column if not exists sources jsonb;
