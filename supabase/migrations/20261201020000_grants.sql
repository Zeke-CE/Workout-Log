-- Table privileges, written out instead of relying on the platform's defaults. The local stack grants everything to
-- anon and authenticated by default, but hosted projects created since 2026 grant nothing, so a signed-in person got
-- "permission denied for table profiles". Revoking first makes the local stack match, so tests/db catches a missing
-- grant. Row-level security still decides which rows each person sees and changes; these only allow the statements.

revoke all on all tables in schema public from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (handle) on public.profiles to authenticated; -- never plan

grant select, insert, delete on public.lifts, public.body_weight, public.workout_items to authenticated;
grant select, insert, update, delete on public.exercises, public.posts to authenticated;
grant select, insert, delete on public.reactions, public.comments to authenticated;

-- The account function (deleting a person) and the tests' admin client.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
