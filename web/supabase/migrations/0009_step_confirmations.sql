-- The auditor's confirmation of each preparation step (column mapping, account mapping,
-- classification). A step is done only once someone who can prepare the engagement confirms it,
-- even when the rules resolved everything. The basis is the newest file versions the step was
-- confirmed against: a new version, or a later confirmation of an earlier step, makes it stale.

create table public.step_confirmations (
  engagement_id uuid not null references public.engagements (id),
  step text not null check (step in ('columns', 'accounts', 'classification')),
  basis uuid[] not null,
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  primary key (engagement_id, step)
);

-- Who confirmed and when come from the server, never from the browser.
create trigger stamp_step_confirmation before insert or update on public.step_confirmations
  for each row execute function private.stamp_confirmation();

-- The basis may only name file versions of the same engagement.
create function private.check_confirmation_basis() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(new.basis) as b(id)
     where not exists (select 1 from public.file_versions v where v.id = b.id and v.engagement_id = new.engagement_id)
  ) then
    raise exception 'The basis names a file version of another engagement' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_confirmation_basis() from public, anon;

create trigger check_step_confirmation_basis before insert or update on public.step_confirmations
  for each row execute function private.check_confirmation_basis();

alter table public.step_confirmations enable row level security;

create policy "The team reads its step confirmations"
  on public.step_confirmations for select to authenticated using (private.is_member(engagement_id));
create policy "Preparers confirm steps on an open engagement"
  on public.step_confirmations for insert to authenticated with check (private.can_prepare(engagement_id));
create policy "Preparers reconfirm steps on an open engagement"
  on public.step_confirmations for update to authenticated
  using (private.can_prepare(engagement_id)) with check (private.can_prepare(engagement_id));

revoke delete on public.step_confirmations from authenticated;
