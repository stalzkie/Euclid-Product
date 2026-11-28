/*
  Mark a board as demonstration data, so the code can stop guessing.

  WHY

  `supabase/seed.sql` exists so a fresh database renders with something in it,
  and on 2026-11-28 it turned out those rows were on production. One of them —
  the Driftnote board — was used by a stranger to make this deployment send a
  magic-link email to an address they had read out of the public repo. The
  endpoint refuses demo boards now, but it recognised them from a hardcoded
  list of three public ids in `src/server/public-board.ts`, because adding a
  column to a live database was not the thing to do that afternoon.

  This is the column. `isDemoBoard` prefers it and keeps the id list as a
  fallback, so the behaviour is identical before and after this is applied —
  which means applying it is safe at any time, and so is not applying it.

  WHAT IT DOES NOT DO

  It does not decide that demo data belongs on production; it only makes the
  answer legible where it already is. Deleting the seeded workspace is the
  better end state and is a separate, destructive decision.
*/

alter table boards
  add column if not exists is_demo boolean not null default false;

comment on column boards.is_demo is
  'Seeded demonstration data. No mail is ever sent on such a board''s behalf.';

-- The three boards seed.sql writes. Matched by public id because that is what
-- the seed pins and what the widget snippet carries.
update boards
   set is_demo = true
 where public_id in ('brd_8f2k1x', 'brd_bugs01', 'brd_integr1');

-- Finding them is a one-row-in-a-thousand lookup on a column that is false for
-- every real board, so a partial index is the whole index.
create index if not exists boards_is_demo_idx on boards (is_demo) where is_demo;
