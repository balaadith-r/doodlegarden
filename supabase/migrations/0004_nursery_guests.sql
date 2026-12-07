-- Fix for stage 3: guests browsing the Nursery.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- nursery_page checks the asker's copies to grey out owned cards. Postgres
-- needs table access for that even when the answer is "none", so guests got
-- "permission denied" and no page at all. Row Level Security still lets them
-- see no rows (the only policy is for signed-in players' own copies).
grant select on public.copies to anon;
