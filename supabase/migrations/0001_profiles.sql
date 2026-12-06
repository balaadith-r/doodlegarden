-- Stage 1 of the backend (TODO 16): player profiles.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- One row per signed-in player (auth.users is Supabase's own sign-in table).
-- Anyone can read profiles (names and signatures show on public plants).
-- Nobody can write them through the public API: the game's server writes
-- them with the secret key (app/_account/account-actions.ts), after checking
-- the rules (username rules, 2 name changes ever, a real signature).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Letters, numbers and _, 3 to 20 long (same rules as account-rules.ts).
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  -- Names are unique ignoring case: "Sam" and "sam" can't both exist.
  username_key text generated always as (lower(username)) stored unique,
  -- Packed strokes (app/_drawing/packed.ts), never SVG.
  signature text not null check (length(signature) between 2 and 40000),
  name_changes_left smallint not null default 2 check (name_changes_left between 0 and 2),
  -- The profile's three pinned slots: a plant id, or null for an empty slot.
  pinned text[] not null default array[null, null, null]::text[] check (cardinality(pinned) = 3),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Reading: everyone, signed in or not.
grant select on public.profiles to anon, authenticated;
create policy "Profiles are public" on public.profiles
  for select to anon, authenticated using (true);

-- Writing: only the server's secret key (service_role skips RLS, but still
-- needs table access, since new tables aren't granted automatically).
grant select, insert, update, delete on public.profiles to service_role;
