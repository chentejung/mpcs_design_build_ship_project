-- Completing publishes the latest run's closing balances as next year's opening balances, so it is
-- refused until there is a run that produced them: none exist before the first run, and a run that
-- stopped or was refused has none (its result holds a JSON null, not an object).
create or replace function public.complete_engagement(p_engagement_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_closing jsonb;
begin
  if not private.is_manager(p_engagement_id) then
    raise exception 'Only the engagement manager can complete the engagement' using errcode = '42501';
  end if;
  if not private.is_open(p_engagement_id) then
    raise exception 'The engagement is already completed' using errcode = '22023';
  end if;

  select r.result -> 'closingBalances' into v_closing
    from public.runs r
   where r.engagement_id = p_engagement_id
   order by r.number desc
   limit 1;
  if v_closing is null or jsonb_typeof(v_closing) <> 'object' then
    raise exception 'The latest run has no closing balances to carry forward to next year. Run the examination until it passes the stop rule, then complete the engagement.'
      using errcode = '22023';
  end if;

  update public.engagements
     set status = 'completed', completed_at = now(), completed_by = (select auth.uid()), closing = v_closing
   where id = p_engagement_id and status = 'open';
  if not found then
    raise exception 'The engagement is already completed' using errcode = '22023';
  end if;
end;
$$;
