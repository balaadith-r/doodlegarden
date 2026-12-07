-- Public gardens (TODO 16, 69, 79): anyone, guests too, can look at a
-- player's garden. Run once in Supabase: SQL Editor -> New query -> paste all
-- of this -> Run.
--
-- Gardens and plants stay private tables (each player reads only their own).
-- This one function hands out just what a visitor sees: the garden's layout
-- and the plants standing in it (name, drawing, rarity, artist). Nothing
-- else about the player, and no stashed or deleted plants. The browser calls
-- it directly, so a visit costs no server function.

create or replace function public.public_garden(name text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with owner as (
    select id, username from public.profiles where username_key = lower(name)
  ),
  placed as (
    select p->>'plantId' as plant_id, p->'tile' as tile
    from owner o
    join public.player_state s on s.id = o.id
    cross join lateral jsonb_array_elements(s.garden) as p
  ),
  plants as (
    -- Their own drawings: no artist ("Original").
    select pl.id::text as id, pl.name, pl.drawing, pl.bounds, pl.rarity, null::text as artist
    from owner o
    join public.plants pl on pl.owner = o.id and pl.deleted_at is null
    where pl.id::text in (select plant_id from placed)
    union all
    -- Copies from the Nursery: the artist's latest name.
    select c.id::text, l.name, l.drawing, l.bounds, l.rarity, a.username
    from owner o
    join public.copies c on c.owner = o.id and c.deleted_at is null
    join public.listings l on l.id = c.listing_id
    join public.profiles a on a.id = l.artist
    where c.id::text in (select plant_id from placed)
  )
  select case when not exists (select 1 from owner) then null else jsonb_build_object(
    'username', (select username from owner),
    'placements', coalesce((
      select jsonb_agg(jsonb_build_object('plantId', placed.plant_id, 'tile', placed.tile))
      from placed where placed.plant_id in (select id from plants)
    ), '[]'::jsonb),
    'plants', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'drawing', drawing, 'bounds', bounds, 'rarity', rarity, 'artist', artist))
      from plants
    ), '[]'::jsonb)
  ) end;
$$;

revoke execute on function public.public_garden(text) from public;
grant execute on function public.public_garden(text) to anon, authenticated;
