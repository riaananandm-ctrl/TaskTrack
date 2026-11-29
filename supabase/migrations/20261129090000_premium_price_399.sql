-- Premium (3 months) price drop: ₹499 -> ₹399 (29 Nov 2026). ₹149/month and Max ₹999 are unchanged.
create or replace function public.request_premium(p_utr text, p_plan text default 'pro', p_months integer default 3)
returns table(ok boolean, code text, request_id uuid)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_utr text := upper(regexp_replace(coalesce(p_utr, ''), '\s', '', 'g'));
  v_plan text := lower(coalesce(p_plan, 'pro'));
  v_months integer := coalesce(p_months, 3);
  v_amount integer;
  v_id uuid;
begin
  if v_user is null then
    return query select false, 'auth', null::uuid; return;
  end if;
  -- Prices: Premium ₹149 for 1 month or ₹399 for 3; Max ₹999 for 3.
  v_amount := case
    when v_plan = 'pro' and v_months = 1 then 149
    when v_plan = 'pro' and v_months = 3 then 399
    when v_plan = 'max' and v_months = 3 then 999
  end;
  if v_amount is null then
    return query select false, 'bad_plan', null::uuid; return;
  end if;
  if v_utr !~ '^[0-9A-Z]{6,35}$' then
    return query select false, 'bad_utr', null::uuid; return;
  end if;
  if exists (select 1 from premium_requests where utr = v_utr) then
    return query select false, 'duplicate', null::uuid; return;
  end if;
  if exists (select 1 from premium_requests where user_id = v_user and status = 'pending') then
    return query select false, 'already_pending', null::uuid; return;
  end if;
  if (select count(*) from premium_requests where user_id = v_user and created_at > now() - interval '1 day') >= 5 then
    return query select false, 'too_many', null::uuid; return;
  end if;
  insert into premium_requests (user_id, utr, plan, amount_inr, months)
    values (v_user, v_utr, v_plan, v_amount, v_months)
    returning id into v_id;
  return query select true, 'ok', v_id;
end;
$$;
revoke execute on function public.request_premium(text, text, integer) from public, anon;
grant execute on function public.request_premium(text, text, integer) to authenticated;
