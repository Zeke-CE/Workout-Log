-- Security Advisor cleanup.

-- rls_auto_enable() is Supabase's own function, added to public when "Enable RLS on new tables automatically" was
-- turned on. It runs as an event trigger and nobody needs to call it, but in public it was callable by anon and
-- authenticated through /rest/v1/rpc. The local stack doesn't have it, so only revoke where it exists.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'rls_auto_enable'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- The remaining "security definer" warnings are expected. Each function below is security definer on purpose and
-- returns or changes only what its comment says.
comment on function public.handle_available(text) is
  'Security definer so sign-up can check a profile name before the person has an account (anon) without reading profiles. Returns only true/false. Linter warning expected.';
comment on function public.feed_sets(text[]) is
  'Security definer because sets are private under RLS; called by the feed function with the user''s JWT. Returns only the sets of shared sessions (notes only when the post shares them). Linter warning expected.';
comment on function public.feed_week(date) is
  'Security definer to count this week''s training across everyone for the Feed header; called with the user''s JWT. Returns three counts, no rows. Linter warning expected.';
comment on function public.move_replies(text, text) is
  'Security definer because other people''s reactions and comments can''t be changed under RLS; called by the sync function with the user''s JWT. Checks that both posts belong to the caller first. Linter warning expected.';
