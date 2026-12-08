-- More leaderboards (TODO 17): ten boards in place of four.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
-- Replaces leaderboard() from 0008_leaderboards.sql (same arguments).
--
-- Boards:
--   rarest            your 25 rarest own plants, summed: Common 1, Rare 2,
--                     Mythic 4, Legendary 6, Ultra Legendary 25 (Abysmal 0)
--   plants            your own plants (was "planted": deleted ones no longer count)
--   donated           plants you've donated to the Nursery (was "generous")
--   popular           copies other players took of your donated plants
--   ultra-legendary, legendary, mythic, rare, common, abysmal
--                     your own plants of that rarity
--
-- "Own plants" everywhere means ones you drew, still have (not deleted) and
-- have spun; Nursery copies never count. No ties: equal scores rank by who
-- reached that score first. A score of 0 isn't ranked. Signed in, `me` is
-- your own place (null place when unranked), wherever it is on the board.

create or replace function public.leaderboard(board text, start_index integer, row_count integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  own as (
    select owner, rarity, created_at
    from public.plants
    where deleted_at is null and rarity is not null
  ),
  points as (
    select owner, created_at,
      case rarity when 'common' then 1 when 'rare' then 2 when 'mythic' then 4 when 'legendary' then 6 when 'ultra-legendary' then 25 else 0 end as points
    from own
    where board = 'rarest'
  ),
  best as (
    select owner, created_at, points,
      row_number() over (partition by owner order by points desc, created_at) as n
    from points
    where points > 0
  ),
  -- Each player's score, and when they reached it (the newest thing counted).
  scores as (
    select owner as id, sum(points)::integer as score, max(created_at) as reached_at
    from best
    where n <= 25
    group by owner
    union all
    -- Most plants, or one rarity's board.
    select owner, count(*)::integer, max(created_at)
    from own
    where board = 'plants' or rarity = board
    group by owner
    union all
    select artist, count(*)::integer, max(donated_at)
    from public.listings
    where board = 'donated'
    group by artist
    union all
    select l.artist, count(*)::integer, max(c.created_at)
    from public.copies c join public.listings l on l.id = c.listing_id
    where board = 'popular' and c.deleted_at is null and c.owner <> l.artist
    group by l.artist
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
