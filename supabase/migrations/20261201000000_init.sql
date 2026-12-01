-- Workout Log database: one row per set, body weight, saved workout item, added exercise, Feed post, reaction and comment.
-- Every table has row-level security (RLS): a signed-in person reads and changes only their own training data. Feed
-- posts, reactions, comments, added exercises and profile names are readable by everyone signed in, as in the Sheet.
-- The limits repeat shared/validate.ts (the sync function checks first; these constraints are the backstop).

-- ---------- Profiles ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null check (handle ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$'), -- the public profile name
  plan text not null default 'free' check (plan in ('free', 'pro')),     -- set by billing later, never by the person
  created_at timestamptz not null default now()
);
create unique index profiles_handle_key on public.profiles (lower(handle));
alter table public.profiles enable row level security;
create policy "signed-in people see profile names" on public.profiles for select to authenticated using (true);
create policy "you can rename yourself" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (handle) on public.profiles to authenticated; -- not plan

/** Makes the profile when someone signs up. Their handle comes from the sign-up metadata. */
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, handle)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data ->> 'handle'), ''), 'user-' || substr(new.id::text, 1, 8)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Training data (private) ----------

-- A set. Same values as a lift row on the page: [date, workout, exercise, set, reps, weight, notes] (+ sub, technique,
-- rest_s, rom for a technique sub-set; + rir). row_key = the page's row as JSON, so sending a row twice stores it once.
create table public.lifts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  workout text not null default '' check (length(workout) <= 80),
  exercise text not null check (length(exercise) between 1 and 80),
  set_no smallint not null check (set_no between 1 and 99),
  reps integer not null check (reps between 1 and 9999),
  weight numeric not null check (weight between 0 and 99999),
  notes text not null default '' check (length(notes) <= 500),
  sub text check (sub ~ '^[1-9](\.[1-9]){0,2}$'),
  technique text check (technique in ('partial', 'myo', 'rest-pause', 'drop')),
  rest_s numeric check (rest_s between 0 and 3600),
  rom numeric check (rom between 0.01 and 1),
  rir text check (rir ~ '^(F|10|[0-9])(-(10|[0-9]))?$'),
  row_key text not null,
  created_at timestamptz not null default now(),
  check ((technique is null) = (sub is null)),
  unique (user_id, row_key)
);
create index lifts_user_date on public.lifts (user_id, date);
create index lifts_user_session on public.lifts (user_id, date, workout);

create table public.body_weight (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  weight numeric not null check (weight > 0 and weight <= 9999),
  row_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, row_key)
);
create index body_weight_user_date on public.body_weight (user_id, date);

-- One row per exercise in a saved workout. A 'workouts' change replaces all of a person's rows.
create table public.workout_items (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout text not null check (length(workout) between 1 and 80),
  position smallint not null check (position between 1 and 40),
  exercise text not null check (length(exercise) between 1 and 80),
  sets smallint not null check (sets between 1 and 10),
  techniques jsonb not null default '[]' -- planned sub-sets on the last set: [{ t, kids }]
);
create index workout_items_user on public.workout_items (user_id);

do $$
declare t text;
begin
  foreach t in array array['lifts', 'body_weight', 'workout_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "only your own rows" on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- ---------- Added exercises (shared) ----------

-- An exercise someone added. Everyone signed in can use it; only the person who added it can change or remove it.
create table public.exercises (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 80),
  name_key text generated always as (lower(name)) stored, -- names are unique ignoring case
  primary_groups text[] not null check (cardinality(primary_groups) >= 1),
  secondary_groups text[] not null default '{}',
  equipment text not null default '', -- '' = none listed
  mechanic text not null default '' check (mechanic in ('', 'compound', 'isolation')),
  fine_primary text[] not null default '{}',   -- the exact (RepDB) muscles, when known
  fine_secondary text[] not null default '{}',
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index exercises_name_key on public.exercises (name_key);
alter table public.exercises enable row level security;
create policy "signed-in people see added exercises" on public.exercises for select to authenticated using (true);
create policy "you add exercises as yourself" on public.exercises for insert to authenticated with check (added_by = (select auth.uid()));
create policy "you change only your own" on public.exercises for update to authenticated
  using (added_by = (select auth.uid())) with check (added_by = (select auth.uid()));
create policy "you remove only your own" on public.exercises for delete to authenticated using (added_by = (select auth.uid()));

-- ---------- Feed (shared) ----------

-- A shared session: one per person, date and workout. id is made by the page, so a retried request never doubles it.
create table public.posts (
  id text primary key check (id ~ '^[a-z0-9]{8,40}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  workout text not null check (length(workout) <= 80),
  caption text not null default '' check (length(caption) <= 280),
  rpe smallint check (rpe between 1 and 10),
  notes_on boolean not null default false,
  stats jsonb not null, -- the page's summary when posting (checked by cleanStats)
  created_at timestamptz not null default now(),
  unique (user_id, date, workout)
);
create index posts_created on public.posts (created_at desc);

create table public.reactions (
  post_id text not null references public.posts (id) on delete cascade on update cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.comments (
  id text primary key check (id ~ '^[a-z0-9]{8,40}$'),
  post_id text not null references public.posts (id) on delete cascade on update cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null check (length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index comments_post on public.comments (post_id, created_at);

alter table public.posts enable row level security;
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
create policy "signed-in people see the Feed" on public.posts for select to authenticated using (true);
create policy "you post as yourself" on public.posts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "you edit your own posts" on public.posts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "you delete your own posts" on public.posts for delete to authenticated using (user_id = (select auth.uid()));

create policy "signed-in people see applause" on public.reactions for select to authenticated using (true);
create policy "you applaud as yourself" on public.reactions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "you take back your own applause" on public.reactions for delete to authenticated using (user_id = (select auth.uid()));

create policy "signed-in people see comments" on public.comments for select to authenticated using (true);
create policy "you comment as yourself" on public.comments for insert to authenticated with check (user_id = (select auth.uid()));
create policy "you delete your comments, or any on your post" on public.comments for delete to authenticated using (
  user_id = (select auth.uid())
  or exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid())));

-- Nothing is open to signed-out visitors.
revoke all on all tables in schema public from anon;

-- ---------- Feed reads that cross people ----------
-- Sets are private, except the ones in a shared session. These two functions read across people (security definer) but
-- return only that: the sets of the given posts (notes only when the post shares them), and this week's counts.

create function public.feed_sets(post_ids text[])
returns table (post_id text, date date, workout text, exercise text, set_no smallint, reps integer, weight numeric, notes text,
  sub text, technique text, rest_s numeric, rom numeric, rir text)
language sql stable security definer set search_path = '' as $$
  select p.id, l.date, l.workout, l.exercise, l.set_no, l.reps, l.weight, case when p.notes_on then l.notes else '' end,
    l.sub, l.technique, l.rest_s, l.rom, l.rir
  from public.posts p
  join public.lifts l on l.user_id = p.user_id and l.date = p.date and l.workout = p.workout
  where p.id = any (post_ids) and (select auth.uid()) is not null
  order by p.id, l.id
$$;

create function public.feed_week(week date)
returns table (trained bigint, sessions bigint, people bigint)
language sql stable security definer set search_path = '' as $$
  select count(distinct l.user_id), count(distinct (l.user_id, l.date)), (select count(*) from public.profiles)
  from public.lifts l
  where l.date >= week and (select auth.uid()) is not null
$$;

-- Moves the applause and comments of one of your posts to another of your posts (when two posts of one session merge).
-- Other people's replies can't be changed through RLS, so this does it, after checking both posts are yours.
create function public.move_replies(from_id text, to_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.posts where id in (from_id, to_id) and user_id = (select auth.uid())) <> 2 then
    raise exception 'Both posts must be yours.';
  end if;
  delete from public.reactions r where r.post_id = from_id
    and exists (select 1 from public.reactions k where k.post_id = to_id and k.user_id = r.user_id);
  update public.reactions set post_id = to_id where post_id = from_id;
  update public.comments set post_id = to_id where post_id = from_id;
end $$;
revoke execute on function public.move_replies(text, text) from public, anon;
grant execute on function public.move_replies(text, text) to authenticated;

revoke execute on function public.feed_sets(text[]) from public, anon;
revoke execute on function public.feed_week(date) from public, anon;
grant execute on function public.feed_sets(text[]) to authenticated;
grant execute on function public.feed_week(date) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
