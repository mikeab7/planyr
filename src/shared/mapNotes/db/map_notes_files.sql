-- Map notes carry attached files (NEW-1, 2026-12-16, owner-picked option A). Run once in the
-- Supabase SQL editor AFTER map_notes.sql and site_plan_overlays_raster_rls.sql. Idempotent.
--
-- Owner: "I need to be able to add documents to … where I log a note … here I've got a site plan I
-- want to add, but I can't add it." A note now lists its files in ONE place, this column, read and
-- written with the rest of the note (shared/mapNotes/lib/mapNotes.js normalizeNoteFiles). Each entry:
--   { id, key, name, size, type, addedAt }
-- The BYTES live in the existing private `doc-review-files` bucket at
-- `<uploader uid>/map-notes/<file id>/<file name>` — uid FIRST, so the bucket's own-folder policies
-- (upload / read / delete your own folder) cover the owner unchanged; nothing new is granted to them.
--
-- ⛔ APPLY BEFORE THE APP DEPLOYS: mapNotesStore.SELECT_COLS reads `files`, so a deploy without this
-- column makes every note fail to load (loudly, via the map's "Notes couldn't load" line).

alter table public.map_notes add column if not exists files jsonb not null default '[]'::jsonb;

alter table public.map_notes drop constraint if exists map_notes_files_is_array;
alter table public.map_notes add constraint map_notes_files_is_array check (jsonb_typeof(files) = 'array');

-- TEAM READ of a team-shared note's files — the site-plan-raster pattern
-- (site_plan_overlays_raster_rls.sql): "can see the note" and "can open its files" must never
-- disagree. A narrow read policy keyed on the SAME predicate the note's own SELECT policy uses, and
-- only for a key the note actually lists. Writes and deletes stay own-folder only.
create or replace function public.can_read_shared_map_note_file(p_name text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.map_notes n
    where n.team_id is not null
      and n.deleted_at is null
      and public.is_team_member(n.team_id)
      and n.files @> jsonb_build_array(jsonb_build_object('key', p_name))
  );
$$;
revoke all on function public.can_read_shared_map_note_file(text) from public;
revoke all on function public.can_read_shared_map_note_file(text) from anon;
grant execute on function public.can_read_shared_map_note_file(text) to authenticated;

drop policy if exists "Team reads shared map note files" on storage.objects;
create policy "Team reads shared map note files" on storage.objects
  for select to authenticated
  using ( bucket_id = 'doc-review-files' and public.can_read_shared_map_note_file(name) );

-- Verify (read-only; safe to run any time) ------------------------------------------------------
--   select column_name, data_type, column_default from information_schema.columns
--     where table_schema = 'public' and table_name = 'map_notes' and column_name = 'files';  -- jsonb, '[]'
--   select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
--     and policyname = 'Team reads shared map note files';                                    -- 1 row
