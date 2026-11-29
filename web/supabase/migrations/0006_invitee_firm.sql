-- For the invitation handler (service role only): whether an email already has an account, and its firm.
create function public.invitee_firm(p_email text) returns table (user_id uuid, firm_id uuid)
language sql stable security definer set search_path = '' as $$
  select u.id, p.firm_id from auth.users u left join public.profiles p on p.id = u.id
  where lower(u.email) = lower(p_email)
$$;

revoke execute on function public.invitee_firm(text) from public, anon, authenticated;
grant execute on function public.invitee_firm(text) to service_role;
