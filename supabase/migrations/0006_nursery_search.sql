-- Nursery search fixes (TODO 94, 95).
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- 94: what's typed in the search box is plain text. Before, % and _ were
--     wildcards ("_" or "%" matched every listing, "my_plant" matched
--     "myXplant"); now \, % and _ only match themselves.
-- 95: sorting, filtering and counting use only each listing's id, rarity,
--     date and owned flags. The drawings (up to 200 KB each) are fetched for
--     the one page of cards being shown, not carried through the sort for
--     every matching listing, which would slow down (and could hit Supabase's
--     time limit) with thousands of listings.
--
-- Same arguments and same answer as before (0003_nursery.sql), so the game
-- needs no change. Pages with the same date now always keep the same order
-- (id breaks ties), so a card can't show up on two pages.

create or replace function public.nursery_page(search text, sort text, show text, page_index integer, per_page integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  -- The search box as plain text: \, % and _ match only themselves.
  pattern as (
    select coalesce(search, '') = '' as everything,
      '%' || replace(replace(replace(coalesce(search, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' as term
  ),
  -- Only what sorting, filtering and counting need (no drawings).
  matches as (
    select l.id, l.rarity, l.donated_at,
      coalesce(l.artist = (select id from me), false) as mine,
      exists (
        select 1 from public.copies c
        where c.listing_id = l.id and c.owner = (select id from me) and c.deleted_at is null
      ) as copied
    from public.listings l
    join public.profiles p on p.id = l.artist
    where (select everything from pattern)
      or l.name ilike (select term from pattern) escape '\'
      or p.username ilike (select term from pattern) escape '\'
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
    select s.id, s.mine, s.copied, row_number() over (
      order by
        case when sort = 'rarity' then rr.rank end desc nulls last,
        case when sort = 'oldest' then s.donated_at end asc,
        s.donated_at desc,
        s.id
    ) - 1 as position
    from shown s join rarity_rank rr on rr.rarity = s.rarity
  ),
  -- The one page of cards being shown: only these fetch their drawings.
  on_page as (
    select o.* from ordered o
    where o.position >= (select page from current_page) * (select n from size)
      and o.position < ((select page from current_page) + 1) * (select n from size)
  )
  select jsonb_build_object(
    'total', (select total from counted),
    'page', (select page from current_page),
    'pageCount', (select last from last_page) + 1,
    'isEmpty', not exists (select 1 from public.listings),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'name', l.name,
        'drawing', l.drawing,
        'bounds', l.bounds,
        'rarity', l.rarity,
        'artist', case when o.mine then null else p.username end,
        'signature', p.signature,
        'sourcePlantId', l.plant_id,
        'donatedAt', (extract(epoch from l.donated_at) * 1000)::bigint,
        'owned', o.mine or o.copied
      ) order by o.position)
      from on_page o
      join public.listings l on l.id = o.id
      join public.profiles p on p.id = l.artist
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.nursery_page(text, text, text, integer, integer) to anon, authenticated;
