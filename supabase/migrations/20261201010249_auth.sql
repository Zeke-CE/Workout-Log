-- Sign-up with Supabase Auth: checking a profile name before creating the account.

/** true when no profile uses this name (ignoring case). Callable before signing in, so sign-up can say "taken" early. */
create function public.handle_available(handle text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles p where lower(p.handle) = lower(trim(handle_available.handle)))
$$;
revoke execute on function public.handle_available(text) from public;
grant execute on function public.handle_available(text) to anon, authenticated;
