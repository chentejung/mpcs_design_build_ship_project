-- Lets the server ask whether the signed-in auditor may prepare an engagement (upload, map, classify, run).
create function public.can_prepare(p_engagement_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_prepare(p_engagement_id)
$$;

revoke execute on function public.can_prepare(uuid) from public, anon;
grant execute on function public.can_prepare(uuid) to authenticated;
