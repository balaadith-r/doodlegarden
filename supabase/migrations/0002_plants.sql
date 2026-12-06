-- Stage 2 of the backend (TODO 16): plants, luck, the daily limit and the garden.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- Only for signed-in players: guests keep everything in their browser, and it
-- never carries over (TODO 75). Players can read their own rows; nobody can
-- write through the public API. The game's server writes, with the secret key
-- (app/_inventory/plant-actions.ts), after rolling and checking.

-- Every plant a player made. Never edited after it's made, except its rarity
-- by a lucky pick on its reveal (decided by the server), and being deleted.
create table public.plants (
  id uuid primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 20),
  -- Packed strokes (app/_drawing/packed.ts), never SVG.
  drawing text not null check (length(drawing) between 2 and 200000),
  -- Where the ink is in the drawing box, worked out by the server.
  bounds jsonb not null,
  rarity text not null check (rarity in ('abysmal', 'common', 'rare', 'mythic', 'legendary', 'ultra-legendary')),
  -- A lucky pick's three rolls, in the order they went off.
  lucky_rolls text[] check (lucky_rolls is null or cardinality(lucky_rolls) = 3),
  created_at timestamptz not null default now(),
  -- Deleting keeps the row (marked), so the daily limit can't be reset by
  -- deleting, and copies in other gardens can still point to it later.
  deleted_at timestamptz
);

create index plants_owner on public.plants (owner) where deleted_at is null;

alter table public.plants enable row level security;
grant select on public.plants to authenticated;
create policy "Players read their own plants" on public.plants
  for select to authenticated using (owner = (select auth.uid()) and deleted_at is null);
grant select, insert, update, delete on public.plants to service_role;

-- One row per player: luck between rolls, today's plants, and the garden.
create table public.player_state (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Rolls since the last Legendary or better (pity at 25).
  since_pity integer not null default 0 check (since_pity >= 0),
  -- Abysmals kept and not yet spent on lucky picks.
  abysmals integer not null default 0 check (abysmals >= 0),
  -- The latest roll, until it's revealed (a lucky pick re-rolls from it).
  last_roll jsonb,
  -- When each plant of the last 24 hours was made (milliseconds), for the daily limit.
  plant_times bigint[] not null default '{}',
  -- Which plant stands on which tile: [{ plantId, tile: { column, row } }].
  garden jsonb not null default '[]',
  -- Goes up on every save, so two saves at once can't both use the same counters.
  version integer not null default 0
);

alter table public.player_state enable row level security;
grant select on public.player_state to authenticated;
create policy "Players read their own state" on public.player_state
  for select to authenticated using (id = (select auth.uid()));
grant select, insert, update, delete on public.player_state to service_role;
