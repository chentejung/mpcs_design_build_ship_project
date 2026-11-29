-- File versions, carried-forward mappings, classifications, runs and dispositions.
-- Everything belongs to one engagement team; nothing here is ever overwritten.

alter table public.engagements add column closing jsonb;

create function private.can_prepare(p_engagement uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engagement_members m join public.engagements e on e.id = m.engagement_id
    where m.engagement_id = p_engagement and m.user_id = (select auth.uid())
      and m.role in ('manager', 'preparer') and e.status = 'open'
  )
$$;

create function private.can_prepare_for_client(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engagement_members m join public.engagements e on e.id = m.engagement_id
    where e.client_id = p_client and m.user_id = (select auth.uid())
      and m.role in ('manager', 'preparer') and e.status = 'open'
  )
$$;

-- The engagement id is the first folder of every stored file's path.
create function private.path_engagement(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(p_name, '/', 1)::uuid end
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- Stamps who did something and when, so the browser can't claim otherwise.
create function private.stamp_confirmation() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.confirmed_by := (select auth.uid());
  new.confirmed_at := now();
  return new;
end;
$$;

---------------------------------------------------------------------------- file versions

create table public.file_versions (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id),
  slot text not null check (slot ~ '^[A-Za-z0-9-]+$'),
  version integer not null,
  files jsonb not null check (jsonb_typeof(files) = 'array'),
  uploaded_by uuid not null references public.profiles (id),
  uploaded_at timestamptz not null default now(),
  unique (engagement_id, slot, version)
);

create function private.next_file_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.engagement_id::text || new.slot));
  select coalesce(max(version), 0) + 1 into new.version
    from public.file_versions where engagement_id = new.engagement_id and slot = new.slot;
  new.uploaded_by := (select auth.uid());
  new.uploaded_at := now();
  return new;
end;
$$;

create trigger number_file_version before insert on public.file_versions
  for each row execute function private.next_file_version();

alter table public.file_versions enable row level security;

create policy "The team reads its file versions"
  on public.file_versions for select to authenticated
  using (private.is_member(engagement_id));

create policy "Preparers add file versions to an open engagement"
  on public.file_versions for insert to authenticated
  with check (private.can_prepare(engagement_id));

revoke update, delete on public.file_versions from authenticated;

insert into storage.buckets (id, name, public) values ('engagement-files', 'engagement-files', false)
  on conflict (id) do nothing;

create policy "The team reads its engagement's files"
  on storage.objects for select to authenticated
  using (bucket_id = 'engagement-files' and private.is_member(private.path_engagement(name)));

create policy "Preparers upload files to an open engagement"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'engagement-files' and private.can_prepare(private.path_engagement(name)));

---------------------------------------------------------------------------- mappings (per client)

create table public.column_maps (
  client_id uuid not null references public.clients (id),
  slot text not null,
  header text not null,
  field text not null,
  source text not null check (source in ('rule', 'ai', 'manual')),
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  primary key (client_id, slot, header)
);

create table public.account_maps (
  client_id uuid not null references public.clients (id),
  account text not null,
  account_name text not null default '',
  statement_line text not null,
  component text check (component in ('gross', 'loss-allowance')),
  source text not null check (source in ('rule', 'ai', 'manual')),
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  primary key (client_id, account)
);

create trigger stamp_column_map before insert or update on public.column_maps
  for each row execute function private.stamp_confirmation();
create trigger stamp_account_map before insert or update on public.account_maps
  for each row execute function private.stamp_confirmation();

alter table public.column_maps enable row level security;
alter table public.account_maps enable row level security;

create policy "The client's teams read its column mappings"
  on public.column_maps for select to authenticated using (private.is_member_of_client(client_id));
create policy "Preparers confirm column mappings"
  on public.column_maps for insert to authenticated with check (private.can_prepare_for_client(client_id));
create policy "Preparers change column mappings"
  on public.column_maps for update to authenticated
  using (private.can_prepare_for_client(client_id)) with check (private.can_prepare_for_client(client_id));
create policy "Preparers remove column mappings"
  on public.column_maps for delete to authenticated using (private.can_prepare_for_client(client_id));

create policy "The client's teams read its account mappings"
  on public.account_maps for select to authenticated using (private.is_member_of_client(client_id));
create policy "Preparers confirm account mappings"
  on public.account_maps for insert to authenticated with check (private.can_prepare_for_client(client_id));
create policy "Preparers change account mappings"
  on public.account_maps for update to authenticated
  using (private.can_prepare_for_client(client_id)) with check (private.can_prepare_for_client(client_id));
create policy "Preparers remove account mappings"
  on public.account_maps for delete to authenticated using (private.can_prepare_for_client(client_id));

---------------------------------------------------------------------------- classifications

create table public.classifications (
  engagement_id uuid not null references public.engagements (id),
  line_id text not null,
  category text not null,
  source text not null check (source in ('rule', 'ai', 'manual')),
  reasoning text,
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  primary key (engagement_id, line_id)
);

create trigger stamp_classification before insert or update on public.classifications
  for each row execute function private.stamp_confirmation();

alter table public.classifications enable row level security;

create policy "The team reads its classifications"
  on public.classifications for select to authenticated using (private.is_member(engagement_id));
create policy "Preparers confirm classifications"
  on public.classifications for insert to authenticated with check (private.can_prepare(engagement_id));
create policy "Preparers change classifications"
  on public.classifications for update to authenticated
  using (private.can_prepare(engagement_id)) with check (private.can_prepare(engagement_id));

---------------------------------------------------------------------------- runs

-- Written only by the server (service role) after it runs the engine; never changed afterwards.
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id),
  number integer not null,
  started_by uuid not null references public.profiles (id),
  started_at timestamptz not null default now(),
  file_version_ids uuid[] not null,
  settings jsonb not null,
  preparation jsonb not null,
  outcome text not null check (outcome in ('stopped', 'statements-examined', 'refused')),
  result jsonb not null,
  unique (engagement_id, number)
);

create function private.next_run_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('run' || new.engagement_id::text));
  select coalesce(max(number), 0) + 1 into new.number from public.runs where engagement_id = new.engagement_id;
  return new;
end;
$$;

create trigger number_run before insert on public.runs for each row execute function private.next_run_number();

create function private.runs_are_permanent() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Runs are never changed or deleted' using errcode = '42501';
end;
$$;

create trigger runs_are_permanent before update or delete on public.runs
  for each row execute function private.runs_are_permanent();

alter table public.runs enable row level security;

create policy "The team reads its runs"
  on public.runs for select to authenticated using (private.is_member(engagement_id));

revoke insert, update, delete on public.runs from authenticated;

---------------------------------------------------------------------------- dispositions

create table public.dispositions (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id),
  run_id uuid not null references public.runs (id),
  flag_key text not null,
  outcome text not null check (outcome in ('corrected-by-client', 'explained', 'possible-misstatement')),
  note text not null check (length(trim(note)) > 0),
  source text,
  author uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);

create function private.stamp_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author := (select auth.uid());
  new.created_at := now();
  if not exists (select 1 from public.runs where id = new.run_id and engagement_id = new.engagement_id) then
    raise exception 'The run belongs to another engagement' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger stamp_disposition before insert on public.dispositions
  for each row execute function private.stamp_author();

alter table public.dispositions enable row level security;

create policy "The team reads its dispositions"
  on public.dispositions for select to authenticated using (private.is_member(engagement_id));
create policy "Preparers record dispositions on an open engagement"
  on public.dispositions for insert to authenticated with check (private.can_prepare(engagement_id));

revoke update, delete on public.dispositions from authenticated;

---------------------------------------------------------------------------- last year's position

-- The prior year's published closing balances, for this year's team only; null while pending.
create function public.prior_year_position(p_engagement_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_closing jsonb;
begin
  if not private.is_member(p_engagement_id) then
    raise exception 'Only the engagement team can read last year''s position' using errcode = '42501';
  end if;
  select prior.closing into v_closing
    from public.engagements e
    join public.engagements prior on prior.client_id = e.client_id and prior.reporting_year = e.reporting_year - 1
   where e.id = p_engagement_id and prior.status = 'completed';
  return v_closing;
end;
$$;

revoke execute on function public.prior_year_position(uuid) from public, anon;
grant execute on function public.prior_year_position(uuid) to authenticated;

-- Completing an engagement now also publishes the latest run's closing balances.
create or replace function public.complete_engagement(p_engagement_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager(p_engagement_id) then
    raise exception 'Only the engagement manager can complete the engagement' using errcode = '42501';
  end if;
  update public.engagements
     set status = 'completed', completed_at = now(), completed_by = (select auth.uid()),
         closing = (select r.result -> 'closingBalances' from public.runs r
                     where r.engagement_id = p_engagement_id order by r.number desc limit 1)
   where id = p_engagement_id and status = 'open';
  if not found then
    raise exception 'The engagement is already completed' using errcode = '22023';
  end if;
end;
$$;
