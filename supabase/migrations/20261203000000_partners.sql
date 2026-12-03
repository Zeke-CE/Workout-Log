-- Training partners and sent workouts.
-- A partnership is two rows: each person adds the other (adding someone who already added you accepts their request).
-- Only partners can send each other saved workouts; a sent workout waits in the recipient's inbox until they accept it
-- (the page copies it into their own saved workouts) or dismiss it. Either way the row is deleted.

create table public.partners (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  partner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, partner_id),
  check (user_id <> partner_id)
);
create index partners_partner on public.partners (partner_id);

alter table public.partners enable row level security;
create policy "you see requests from and to you" on public.partners for select to authenticated
  using (user_id = (select auth.uid()) or partner_id = (select auth.uid()));
create policy "you add partners as yourself" on public.partners for insert to authenticated
  with check (user_id = (select auth.uid()));
-- Either side can end it: withdraw your own request, decline theirs, or remove a partner.
create policy "you remove requests from or to you" on public.partners for delete to authenticated
  using (user_id = (select auth.uid()) or partner_id = (select auth.uid()));

-- A sent workout: the same shape as one saved workout (name + items, as workout_items stores them). id is made by the
-- page, so a retried request never sends it twice.
create table public.shared_workouts (
  id text primary key check (id ~ '^[a-z0-9]{8,40}$'),
  from_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  to_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40), -- [{ ex, sets, tech }]
  note text not null default '' check (length(note) <= 280),
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create index shared_workouts_to on public.shared_workouts (to_id, created_at);
create index shared_workouts_from on public.shared_workouts (from_id, to_id);

alter table public.shared_workouts enable row level security;
create policy "you see what you sent and what you were sent" on public.shared_workouts for select to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));
-- Both rows of the partnership must exist. Both are visible to the sender under the partners select policy.
create policy "you send only to partners" on public.shared_workouts for insert to authenticated
  with check (from_id = (select auth.uid())
    and exists (select 1 from public.partners p where p.user_id = (select auth.uid()) and p.partner_id = to_id)
    and exists (select 1 from public.partners p where p.user_id = to_id and p.partner_id = (select auth.uid())));
create policy "you withdraw, accept or dismiss" on public.shared_workouts for delete to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));

-- Revoke first so the local stack (which grants new tables to everyone) matches hosted projects (which grant nothing).
revoke all on public.partners, public.shared_workouts from anon, authenticated;
grant select, insert, delete on public.partners, public.shared_workouts to authenticated;
grant all on public.partners, public.shared_workouts to service_role;
