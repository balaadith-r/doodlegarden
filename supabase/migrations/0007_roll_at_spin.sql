-- TODO 102: a new plant's rarity is rolled at its reveal's SPIN, not at Create.
-- Run once in Supabase: SQL Editor -> New query -> paste all of this -> Run.
--
-- Rolled at Create, the rarity was already saved (and readable by the player)
-- before the reveal, so a lucky pick could be kept for bad rolls. Now Create
-- saves the plant with no rarity, and the roll (with or without a pick, chosen
-- first) fills it in once. The check still allows only real tiers, or null.
alter table public.plants alter column rarity drop not null;

comment on column public.plants.rarity is 'Null until rolled at the reveal (app/_inventory/plant-actions.ts rollPlant).';
comment on column public.player_state.last_roll is 'The latest roll and the counters from before it, so the reveal shows those until the pointer lands.';
