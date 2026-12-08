-- Leaderboards (TODO 17), the Nursery's Leaderboards tab.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- Plants, copies and listings' owners stay private. This one function hands
-- out only each ranked player's name, score and place on one board. Anyone,
-- guests too, can call it straight from the browser (no server function).
--
-- Boards:
--   popular   copies other players took of your donated plants (TODO 54)
--   rarest    your 25 best own plants (a full 5x5 garden), placed or
--             stashed, not deleted: Common 1, Rare 2, Mythic 4,
--             Legendary 6, Ultra Legendary 25 (Abysmal 0)
--   planted   plants you've made (deleted ones too: they were still made)
--   generous  plants you've donated to the Nursery
--
-- No ties: equal scores rank by who reached that score first, so overtaking
-- is the only way past someone. A score of 0 isn't ranked. Signed in, `me` is
-- your own place (null place when unranked), wherever it is on the board.
-- The Users tab needs nothing new: profiles are already public.

create or replace function public.leaderboard(board text, start_index integer, row_count integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  points as (
    select owner, created_at,
      case rarity when 'common' then 1 when 'rare' then 2 when 'mythic' then 4 when 'legendary' then 6 when 'ultra-legendary' then 25 else 0 end as points
    from public.plants
    where board = 'rarest' and deleted_at is null and rarity is not null
  ),
  best as (
    select owner, created_at, points,
      row_number() over (partition by owner order by points desc, created_at) as n
    from points
    where points > 0
  ),
  -- Each player's score, and when they reached it (the newest thing counted).
  scores as (
    select l.artist as id, count(*)::integer as score, max(c.created_at) as reached_at
    from public.copies c join public.listings l on l.id = c.listing_id
    where board = 'popular' and c.deleted_at is null and c.owner <> l.artist
    group by l.artist
    union all
    select owner, sum(points)::integer, max(created_at)
    from best
    where n <= 25
    group by owner
    union all
    select owner, count(*)::integer, max(created_at)
    from public.plants
    where board = 'planted' and rarity is not null
    group by owner
    union all
    select artist, count(*)::integer, max(donated_at)
    from public.listings
    where board = 'generous'
    group by artist
  ),
  ranked as (
    select s.id, p.username, s.score,
      row_number() over (order by s.score desc, s.reached_at, p.username_key)::integer as place
    from scores s join public.profiles p on p.id = s.id
    where s.score > 0
  ),
  span as (
    select greatest(coalesce(start_index, 0), 0) as skip, greatest(1, least(coalesce(row_count, 50), 100)) as n
  )
  select jsonb_build_object(
    'total', (select count(*) from ranked),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('place', r.place, 'username', r.username, 'score', r.score, 'me', r.id = (select id from me)) order by r.place)
      from ranked r
      where r.place > (select skip from span) and r.place <= (select skip + n from span)
    ), '[]'::jsonb),
    'me', case when (select id from me) is null then null else coalesce(
      (select jsonb_build_object('place', r.place, 'score', r.score) from ranked r where r.id = (select id from me)),
      jsonb_build_object('place', null, 'score', 0)
    ) end
  );
$$;

revoke execute on function public.leaderboard(text, integer, integer) from public;
grant execute on function public.leaderboard(text, integer, integer) to anon, authenticated;
