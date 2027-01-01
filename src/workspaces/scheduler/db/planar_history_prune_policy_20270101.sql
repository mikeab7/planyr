-- B2671488 — let the schedule version-history prune actually run.
--
-- The client keeps the newest 120 snapshots per key (main.jsx `_prune`). planar_history has
-- only INSERT + SELECT policies, so the client's DELETE matched 0 rows under RLS, PostgREST
-- reported no error, and retention never ran (database +14 MB/month, planar_history 132 MB).
--
-- ⛔ HELD: applying this turns retention ON. The first save after it is live prunes every
-- over-limit key down to 120 versions, a PERMANENT delete of the piled-up history (3,412 rows
-- on 2027-01-01, incl. legacy 'hs-v1'). Do NOT apply without Michael's explicit go-ahead on
-- which rows to keep (newest 120 each / keep all / keep pre-September).
--
-- Shape: a signed-in user may delete ONLY their own rows (user_id = auth.uid(), same owner
-- test as the select/insert policies), and NEVER one of the newest 120 of its key, so even a
-- buggy or hostile client cannot wipe recent history. anon has no grant. No errcode 40001/40P01.
-- A policy may not select from its own table (Postgres: infinite recursion), so the "is this one of
-- the newest 120 of its key" question lives in a SECURITY DEFINER helper that reads past RLS but is
-- scoped to the caller (auth.uid()), so it reveals nothing about anyone else.
create or replace function public.planar_history_is_recent(p_key text, p_id bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_id in (
    select h.id from public.planar_history h
    where h.key = p_key and h.user_id = (select auth.uid())
    order by h.created_at desc, h.id desc
    limit 120
  )
$$;
revoke all on function public.planar_history_is_recent(text, bigint) from public, anon;
grant execute on function public.planar_history_is_recent(text, bigint) to authenticated;

drop policy if exists "prune own old schedule history" on public.planar_history;
create policy "prune own old schedule history" on public.planar_history
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and not public.planar_history_is_recent(key, id)
  );

grant delete on public.planar_history to authenticated;
create index if not exists planar_history_key_created_idx
  on public.planar_history (key, created_at desc);
