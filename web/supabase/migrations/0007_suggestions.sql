-- The AI's earlier answers per engagement and question, so the same question doesn't call the model twice.
create table public.suggestions (
  engagement_id uuid not null references public.engagements (id),
  question_key text not null,
  answer jsonb not null,
  created_at timestamptz not null default now(),
  primary key (engagement_id, question_key)
);

alter table public.suggestions enable row level security;

create policy "The team reads its cached suggestions"
  on public.suggestions for select to authenticated using (private.is_member(engagement_id));

create policy "Preparers cache suggestions on an open engagement"
  on public.suggestions for insert to authenticated with check (private.can_prepare(engagement_id));

revoke update, delete on public.suggestions from authenticated;
