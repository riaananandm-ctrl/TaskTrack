-- One-off messages from the TaskTrack admin to a single student. They pop up the next
-- time that student opens TaskTrack and stay hidden once read. Admins add rows with SQL.
create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists admin_messages_unread_idx on public.admin_messages (user_id) where read_at is null;

alter table public.admin_messages enable row level security;
revoke all on public.admin_messages from anon, authenticated;
grant select on public.admin_messages to authenticated;

create policy "Students read their own admin messages"
  on public.admin_messages for select to authenticated
  using (user_id = auth.uid());

-- Students can only mark their own message as read; nothing else.
create or replace function public.mark_admin_message_read(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update admin_messages set read_at = coalesce(read_at, now())
  where id = p_id and user_id = auth.uid();
$$;
revoke all on function public.mark_admin_message_read(uuid) from public, anon;
grant execute on function public.mark_admin_message_read(uuid) to authenticated;
