-- Security pass (docs/security-pass.md):
--  1. Every table gets an explicit grant of only what its policies allow. Supabase grants ALL on
--     new tables to anon and authenticated by default; row-level security filters rows, but it
--     doesn't stop TRUNCATE, and a missing policy shouldn't be the only thing in the way.
--  2. The suggestions cache holds the model's answers, so only the server (service role) writes it.
--  3. Each auditor may make 30 model calls an hour (claim_suggestion_call).
--  4. No stored object may exceed the 4 MB an upload is limited to.

---------------------------------------------------------------------------- explicit grants

revoke all on all tables in schema public from anon, authenticated;
-- Tables created later get no access until their migration grants it.
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select on public.firms to authenticated;

grant select, insert on public.clients to authenticated;

grant select on public.engagements to authenticated;
grant update (currency, presentation_unit, performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount, is_group)
  on public.engagements to authenticated;

grant select, insert, delete on public.engagement_members to authenticated;

grant select on public.file_versions to authenticated;

grant select, insert, update, delete on public.column_maps to authenticated;
grant select, insert, update, delete on public.account_maps to authenticated;

grant select, insert, update on public.classifications to authenticated;

grant select on public.runs to authenticated;

grant select, insert on public.dispositions to authenticated;

grant select on public.suggestions to authenticated;

grant select, insert, update on public.step_confirmations to authenticated;

grant select, insert, update on public.engagement_cycles to authenticated;

---------------------------------------------------------------------------- suggestions cache

drop policy "Preparers cache suggestions on an open engagement" on public.suggestions;

---------------------------------------------------------------------------- model rate limit

create table private.suggestion_calls (
  user_id uuid not null references auth.users (id) on delete cascade,
  called_at timestamptz not null default now()
);

create index suggestion_calls_by_user on private.suggestion_calls (user_id, called_at);

revoke all on private.suggestion_calls from public, anon, authenticated;

-- Records one model call for the signed-in auditor, or returns false once they have made 30 in the
-- last hour. Cached answers don't call the model, so they don't count.
create function public.claim_suggestion_call() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_recent integer;
begin
  if v_user is null then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtext('suggestion-calls' || v_user::text));
  delete from private.suggestion_calls where user_id = v_user and called_at < now() - interval '1 hour';
  select count(*) into v_recent from private.suggestion_calls where user_id = v_user;
  if v_recent >= 30 then
    return false;
  end if;
  insert into private.suggestion_calls (user_id) values (v_user);
  return true;
end;
$$;

revoke execute on function public.claim_suggestion_call() from public, anon;
grant execute on function public.claim_suggestion_call() to authenticated;

---------------------------------------------------------------------------- upload size

update storage.buckets set file_size_limit = 4194304 where id = 'engagement-files';
