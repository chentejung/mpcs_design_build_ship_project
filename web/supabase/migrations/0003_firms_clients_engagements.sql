-- Firms, clients, engagements and engagement teams. An auditor sees an engagement only
-- through its engagement team; the firm admin creates clients and opens engagements.

create table public.firms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column firm_id uuid references public.firms (id),
  add column is_firm_admin boolean not null default false;

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.engagements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  reporting_year integer not null check (reporting_year between 2000 and 2100),
  period_start date not null,
  year_end date not null check (year_end > period_start),
  framework text not null check (framework = 'IFRS'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  presentation_unit integer not null check (presentation_unit in (1, 1000)),
  performance_materiality numeric(18, 2) not null check (performance_materiality > 0),
  clearly_trivial numeric(18, 2) not null check (clearly_trivial >= 0),
  fluctuation_percent numeric(6, 2) not null check (fluctuation_percent >= 0),
  fluctuation_amount numeric(18, 2) not null check (fluctuation_amount >= 0),
  status text not null default 'open' check (status in ('open', 'completed')),
  completed_at timestamptz,
  completed_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (client_id, reporting_year),
  check (clearly_trivial <= performance_materiality)
);

create table public.engagement_members (
  engagement_id uuid not null references public.engagements (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  role text not null check (role in ('manager', 'preparer', 'reviewer')),
  added_at timestamptz not null default now(),
  primary key (engagement_id, user_id)
);

create unique index one_manager_per_engagement on public.engagement_members (engagement_id) where role = 'manager';

-- Helpers for the policies. They live outside the API-exposed schema and run as their owner,
-- so policies can consult membership without recursing through RLS.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.my_firm() returns uuid
language sql stable security definer set search_path = '' as $$
  select firm_id from public.profiles where id = (select auth.uid())
$$;

create function private.is_firm_admin_of(p_firm uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and is_firm_admin and firm_id = p_firm
  )
$$;

create function private.is_member(p_engagement uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engagement_members
    where engagement_id = p_engagement and user_id = (select auth.uid())
  )
$$;

create function private.is_member_of_client(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engagement_members m
    join public.engagements e on e.id = m.engagement_id
    where e.client_id = p_client and m.user_id = (select auth.uid())
  )
$$;

create function private.is_manager(p_engagement uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engagement_members
    where engagement_id = p_engagement and user_id = (select auth.uid()) and role = 'manager'
  )
$$;

create function private.is_open(p_engagement uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.engagements where id = p_engagement and status = 'open')
$$;

create function private.engagement_firm(p_engagement uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c.firm_id from public.engagements e join public.clients c on c.id = e.client_id
  where e.id = p_engagement
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

alter table public.firms enable row level security;
alter table public.clients enable row level security;
alter table public.engagements enable row level security;
alter table public.engagement_members enable row level security;

create policy "Members read their own firm"
  on public.firms for select to authenticated
  using (id = (select private.my_firm()));

create policy "Members read profiles in their firm"
  on public.profiles for select to authenticated
  using (firm_id = (select private.my_firm()));

create policy "Firm admins and engagement teams read clients"
  on public.clients for select to authenticated
  using (private.is_firm_admin_of(firm_id) or private.is_member_of_client(id));

create policy "Firm admins create clients in their firm"
  on public.clients for insert to authenticated
  with check (private.is_firm_admin_of(firm_id));

create policy "Firm admins and engagement teams read engagements"
  on public.engagements for select to authenticated
  using (private.is_member(id) or private.is_firm_admin_of(private.engagement_firm(id)));

create policy "Firm admins and engagement teams read engagement teams"
  on public.engagement_members for select to authenticated
  using (private.is_member(engagement_id) or private.is_firm_admin_of(private.engagement_firm(engagement_id)));

create policy "The manager adds preparers and reviewers from the firm"
  on public.engagement_members for insert to authenticated
  with check (
    private.is_manager(engagement_id)
    and private.is_open(engagement_id)
    and role in ('preparer', 'reviewer')
    and exists (select 1 from public.profiles p where p.id = user_id and p.firm_id = private.engagement_firm(engagement_id))
  );

create policy "The manager removes preparers and reviewers"
  on public.engagement_members for delete to authenticated
  using (private.is_manager(engagement_id) and private.is_open(engagement_id) and role in ('preparer', 'reviewer'));

-- The manager may change thresholds, currency and presentation unit while the engagement is open;
-- the client, year, period and framework are locked once created (no column grant).
revoke update on public.engagements from authenticated;
grant update (currency, presentation_unit, performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount)
  on public.engagements to authenticated;

create policy "The manager edits the settings of an open engagement"
  on public.engagements for update to authenticated
  using (private.is_manager(id) and status = 'open')
  with check (private.is_manager(id) and status = 'open');

-- A profile's firm and admin flag are set by the platform (invitations), never by the user.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- Opens a client's engagement for one reporting year and assigns its manager, in one step.
create function public.open_engagement(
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
    performance_materiality, clearly_trivial, fluctuation_percent, fluctuation_amount
  ) values (
    p_client_id, p_reporting_year,
    (p_settings ->> 'period_start')::date, (p_settings ->> 'year_end')::date,
    p_settings ->> 'framework', p_settings ->> 'currency', (p_settings ->> 'presentation_unit')::integer,
    (p_settings ->> 'performance_materiality')::numeric, (p_settings ->> 'clearly_trivial')::numeric,
    (p_settings ->> 'fluctuation_percent')::numeric, (p_settings ->> 'fluctuation_amount')::numeric
  ) returning id into v_id;

  insert into public.engagement_members (engagement_id, user_id, role) values (v_id, p_manager_id, 'manager');
  return v_id;
end;
$$;

revoke execute on function public.open_engagement(uuid, integer, uuid, jsonb) from public, anon;
grant execute on function public.open_engagement(uuid, integer, uuid, jsonb) to authenticated;

-- The manager completes the engagement: it becomes read-only for everyone.
create function public.complete_engagement(p_engagement_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager(p_engagement_id) then
    raise exception 'Only the engagement manager can complete the engagement' using errcode = '42501';
  end if;
  update public.engagements
     set status = 'completed', completed_at = now(), completed_by = (select auth.uid())
   where id = p_engagement_id and status = 'open';
  if not found then
    raise exception 'The engagement is already completed' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.complete_engagement(uuid) from public, anon;
grant execute on function public.complete_engagement(uuid) to authenticated;
