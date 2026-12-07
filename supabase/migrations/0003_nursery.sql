-- Stage 3 of the backend (TODO 16): the Nursery.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- Anyone (guests too, TODO 76) can browse listings. Donating and adding a
-- copy need an account and go through the game's server, which checks the
-- rules (own originals only, once each, 5 donations a day, one copy each).

create extension if not exists pg_trgm;

-- Test artists made by the dev-only admin bar (no one can sign in as them).
-- "Clear test listings" deletes them and everything they own.
alter table public.profiles add column test boolean not null default false;

-- Searching artist names.
create index profiles_username_search on public.profiles using gin (username gin_trgm_ops);

-- A donated plant. Donating keeps the plant in the artist's inventory; the
-- listing is its own copy of the drawing, so it never changes afterwards.
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  -- The original it was donated from (each can be donated once). Test
  -- listings have none.
  plant_id uuid unique references public.plants (id) on delete set null,
  artist uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 20),
  drawing text not null check (length(drawing) between 2 and 200000),
  bounds jsonb not null,
  rarity text not null check (rarity in ('abysmal', 'common', 'rare', 'mythic', 'legendary', 'ultra-legendary')),
  donated_at timestamptz not null default now()
);

create index listings_donated_at on public.listings (donated_at desc);
create index listings_artist on public.listings (artist);
create index listings_name_search on public.listings using gin (name gin_trgm_ops);

alter table public.listings enable row level security;
grant select on public.listings to anon, authenticated;
create policy "Listings are public" on public.listings
  for select to anon, authenticated using (true);
grant select, insert, update, delete on public.listings to service_role;

-- A copy of a listing in a player's inventory. Points at the listing (and so
-- its artist), so it always shows the artist's latest name and signature.
create table public.copies (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- One copy of each listing per player.
  unique (owner, listing_id)
);

alter table public.copies enable row level security;
grant select on public.copies to authenticated;
create policy "Players read their own copies" on public.copies
  for select to authenticated using (owner = (select auth.uid()));
grant select, insert, update, delete on public.copies to service_role;

-- Donations in the last 24 hours (milliseconds), for the 5-a-day limit.
alter table public.player_state add column donation_times bigint[] not null default '{}';

-- One page of the Nursery: search (plant or artist name), sort, show (all,
-- mine, unowned) and page. Runs as whoever asks, so "mine" and "owned" are
-- theirs (a guest owns nothing). The browser calls it directly, so a search
-- costs no server function.
create or replace function public.nursery_page(search text, sort text, show text, page_index integer, per_page integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  matches as (
    select l.*, p.username, p.signature,
      coalesce(l.artist = (select id from me), false) as mine,
      exists (
        select 1 from public.copies c
        where c.listing_id = l.id and c.owner = (select id from me) and c.deleted_at is null
      ) as copied
    from public.listings l
    join public.profiles p on p.id = l.artist
    where coalesce(search, '') = ''
      or l.name ilike '%' || search || '%'
      or p.username ilike '%' || search || '%'
  ),
  shown as (
    select * from matches
    where case show
      when 'mine' then mine
      when 'unowned' then not mine and not copied
      else true
    end
  ),
  size as (select greatest(1, least(coalesce(per_page, 6), 60)) as n),
  counted as (select count(*)::integer as total from shown),
  last_page as (select greatest(0, ceil(total::numeric / (select n from size))::integer - 1) as last from counted),
  current_page as (select least(greatest(coalesce(page_index, 0), 0), (select last from last_page)) as page),
  rarity_rank as (
    select * from (values ('abysmal', 0), ('common', 1), ('rare', 2), ('mythic', 3), ('legendary', 4), ('ultra-legendary', 5)) as r(rarity, rank)
  ),
  ordered as (
    select s.*, row_number() over (
      order by
        case when sort = 'rarity' then rr.rank end desc nulls last,
        case when sort = 'oldest' then s.donated_at end asc,
        s.donated_at desc
    ) - 1 as position
    from shown s join rarity_rank rr on rr.rarity = s.rarity
  )
  select jsonb_build_object(
    'total', (select total from counted),
    'page', (select page from current_page),
    'pageCount', (select last from last_page) + 1,
    'isEmpty', not exists (select 1 from public.listings),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'drawing', o.drawing,
        'bounds', o.bounds,
        'rarity', o.rarity,
        'artist', case when o.mine then null else o.username end,
        'signature', o.signature,
        'sourcePlantId', o.plant_id,
        'donatedAt', (extract(epoch from o.donated_at) * 1000)::bigint,
        'owned', o.mine or o.copied
      ) order by o.position)
      from ordered o
      where o.position >= (select page from current_page) * (select n from size)
        and o.position < ((select page from current_page) + 1) * (select n from size)
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.nursery_page(text, text, text, integer, integer) to anon, authenticated;
