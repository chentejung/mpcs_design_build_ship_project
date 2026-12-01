-- Three changes to preparation:
--  1. The auditor chooses which cycles to examine (engagement_cycles), confirmed like a step.
--  2. A group engagement (consolidated financial statements) is an engagement setting.
--  3. Before a run, an upload replaces the slot's latest file version instead of adding one: only
--     the file versions a run used are kept as history. Additional resources still accumulate.

---------------------------------------------------------------------------- chosen cycles

create table public.engagement_cycles (
  engagement_id uuid primary key references public.engagements (id),
  cycles text[] not null check (cardinality(cycles) > 0 and array_position(cycles, null) is null),
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz
);

-- Who chose and when come from the server, never from the browser.
create trigger stamp_engagement_cycles before insert or update on public.engagement_cycles
  for each row execute function private.stamp_confirmation();

alter table public.engagement_cycles enable row level security;

create policy "The team reads its chosen cycles"
  on public.engagement_cycles for select to authenticated using (private.is_member(engagement_id));
create policy "Preparers choose the cycles of an open engagement"
  on public.engagement_cycles for insert to authenticated with check (private.can_prepare(engagement_id));
create policy "Preparers change the cycles of an open engagement"
  on public.engagement_cycles for update to authenticated
  using (private.can_prepare(engagement_id)) with check (private.can_prepare(engagement_id));

revoke delete on public.engagement_cycles from authenticated;

---------------------------------------------------------------------------- group engagements

alter table public.engagements add column is_group boolean not null default false;

-- The manager may switch it while the engagement is open (the update policy of 0003 applies).
grant update (is_group) on public.engagements to authenticated;

create or replace function public.open_engagement(
  p_client_id uuid,
  p_reporting_year integer,
  p_manager_id uuid,
  p_settings jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid;
  v_id uuid;
begin
  select firm_id into v_firm from public.clients where id = p_client_id;
  if v_firm is null or not private.is_firm_admin_of(v_firm) then
    raise exception 'Only the firm admin can open an engagement for this client' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_manager_id and firm_id = v_firm) then
    raise exception 'The engagement manager must belong to the firm' using errcode = '22023';
  end if;

  insert into public.engagements (
    client_id, reporting_year, period_start, year_end, framework, currency, presentation_unit,
    performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount, is_group
  ) values (
    p_client_id, p_reporting_year,
    (p_settings ->> 'period_start')::date, (p_settings ->> 'year_end')::date,
    p_settings ->> 'framework', p_settings ->> 'currency', (p_settings ->> 'presentation_unit')::integer,
    (p_settings ->> 'performance_materiality')::numeric, (p_settings ->> 'clearly_trivial')::numeric,
    (p_settings ->> 'fluctuation_percent')::numeric, (p_settings ->> 'fluctuation_amount')::numeric,
    coalesce((p_settings ->> 'is_group')::boolean, false)
  ) returning id into v_id;

  insert into public.engagement_members (engagement_id, user_id, role) values (v_id, p_manager_id, 'manager');
  return v_id;
end;
$$;

---------------------------------------------------------------------------- uploads replace until a run

-- Whether any run of the engagement used a file version (runs are permanent, so once true always true).
create function private.version_used(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.runs r where p_version = any (r.file_version_ids))
$$;

-- Whether a stored object is one of a file version's files.
create function private.object_held(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.file_versions v
     where v.engagement_id = private.path_engagement(p_name)
       and v.files @> jsonb_build_array(jsonb_build_object('path', p_name))
  )
$$;

revoke execute on function private.version_used(uuid) from public, anon;
revoke execute on function private.object_held(text) from public, anon;
grant execute on function private.version_used(uuid) to authenticated;
grant execute on function private.object_held(text) to authenticated;

-- Stores an upload (files already in Storage under the engagement's folder) as the slot's file
-- version. When the slot's latest version hasn't been used by any run, it is replaced: its row is
-- removed and the new version takes its number (with a new id, so confirmations made against the
-- old one go stale), and the replaced files are returned for the caller to remove from Storage.
-- Once a run has used the latest version, the upload becomes the next version. Additional resources
-- are reference files that accumulate, so they are never replaced.
create function public.store_file_version(p_engagement_id uuid, p_slot text, p_files jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_latest public.file_versions;
  v_new public.file_versions;
  v_replaced jsonb := null;
begin
  if not private.can_prepare(p_engagement_id) then
    raise exception 'Only the engagement''s preparers can upload, and only while it is open' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) = 0 then
    raise exception 'An upload needs at least one file' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_files) f
     where private.path_engagement(f ->> 'path') is distinct from p_engagement_id
  ) then
    raise exception 'Every file must be stored under the engagement''s folder' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_engagement_id::text || p_slot));
  select * into v_latest from public.file_versions
   where engagement_id = p_engagement_id and slot = p_slot
   order by version desc limit 1;

  if found and p_slot <> 'additional' and not private.version_used(v_latest.id) then
    delete from public.file_versions where id = v_latest.id;
    v_replaced := v_latest.files;
  end if;

  insert into public.file_versions (engagement_id, slot, files)
  values (p_engagement_id, p_slot, p_files)
  returning * into v_new;

  return jsonb_build_object('id', v_new.id, 'version', v_new.version, 'replaced', v_replaced);
end;
$$;

revoke execute on function public.store_file_version(uuid, text, jsonb) from public, anon;
grant execute on function public.store_file_version(uuid, text, jsonb) to authenticated;

-- Uploads go through store_file_version only, so the replace-or-version rule always applies.
drop policy "Preparers add file versions to an open engagement" on public.file_versions;
revoke insert on public.file_versions from authenticated;

-- A preparer may remove a stored object only once no file version holds it (a replaced upload, or
-- an upload whose version was never recorded); files of versions, and so of every version a run
-- used, stay.
create policy "Preparers remove files no version holds"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'engagement-files'
    and private.can_prepare(private.path_engagement(name))
    and not private.object_held(name)
  );
