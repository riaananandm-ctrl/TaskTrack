-- YouTube Shorts offer from 31 Dec 2026: the first 10 new sign-ups get Pro (shown as
-- Premium in the app) free for 3 months. New campaign, so all 10 places are fresh; the
-- 8 students from 'yt-first10-2026-12' keep the 1 month they were given.
create or replace function public.tasktrack_giveaway_pro()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_campaign constant text := 'shorts-first10-3mo-2026-12';
  v_slots constant integer := 10;
  v_plan text;
begin
  perform pg_advisory_xact_lock(hashtext('tasktrack_giveaway_pro'));
  if (select count(*) from giveaway_pro_awards where campaign = v_campaign) >= v_slots then
    return new;
  end if;
  select p.plan into v_plan from profiles p where p.id = new.id;
  if v_plan in ('pro', 'max') then
    return new;
  end if;
  insert into giveaway_pro_awards (user_id, campaign) values (new.id, v_campaign) on conflict do nothing;
  if not found then
    return new;
  end if;
  update profiles set plan = 'pro', plan_expires_at = now() + interval '3 months' where id = new.id;
  insert into reminders (user_id, title, message, reminder_type, scheduled_for, dedupe_key)
  values (
    new.id,
    'You got free Pro!',
    'You''re one of the first 10 students from our giveaway, so you have Pro (called Premium in the app) free for 3 months. Welcome to TaskTrack!',
    'announcement',
    now(),
    'giveaway-pro'
  );
  return new;
exception when others then
  -- Never block a sign-up because of a promo.
  return new;
end;
$function$;
