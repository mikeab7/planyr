-- ── food_experiences + food_experience_photos: EXPERIENCES ON THE FOOD MAP (owner 2027-01-01:
-- trips, Jeep trails, hikes, bike rides; "maybe C, but for the photo card at the bottom, it should
-- maybe be like a bigger photo that takes up the whole phone screen, like width-wise ... where I can
-- like scroll through the photos"; "go ahead and ship it").
--
-- WHY A NEW TABLE. An experience is a place he is THINKING about or has done, with pictures. It is
-- not a food_places row (public reference data, service-role write only) and not a food_visits row
-- (every row there counts as a visit in every count and average). Same reasoning as food_wishlist.
--
-- STATUS is stored here (idea / going / been / pass) because nothing else can derive it: unlike a
-- restaurant there is no visit log to read "been" from.
--
-- PHOTOS live in a PRIVATE storage bucket, one folder per user (<user id>/<experience id>/<file>).
-- The row keeps the path plus the caption and the CREDIT (author and licence for a picture that came
-- off the web; a licence-required line, never dropped). This reverses the module's original
-- "no photo upload" scope for experiences only; restaurants still have no photos.
--
-- Ownership of a photo's EXPERIENCE is a COMPOSITE foreign key (experience_id, user_id), the same
-- device food_list_items uses: an FK check bypasses RLS, so user B cannot hang a photo on user A's
-- experience while naming themself as user_id. Deleting an experience cascades to its photo ROWS;
-- the client removes the stored files first (a file left behind is private and unreachable).
-- Owner-only RLS, `to authenticated`, no anon policy: identical shape to food_visits / food_lists.
create table if not exists public.food_experiences (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  name          text not null,
  kind          text not null default 'trip',
  status        text not null default 'idea',
  lat           double precision not null,
  lon           double precision not null,
  region        text,
  summary       text,
  best_time     text,
  cost_note     text,
  details       text,
  things_to_do  text[] not null default '{}',
  notes         text,
  source        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint food_experiences_name_nonblank check (length(btrim(name)) > 0),
  constraint food_experiences_kind_known check (kind in ('trip', 'hike', 'jeep', 'bike', 'water', 'view', 'other')),
  constraint food_experiences_status_known check (status in ('idea', 'going', 'been', 'pass')),
  constraint food_experiences_lat_range check (lat between -90 and 90),
  constraint food_experiences_lon_range check (lon between -180 and 180),
  constraint food_experiences_id_user_key unique (id, user_id)
);

create index if not exists food_experiences_user_idx on public.food_experiences (user_id);
-- An import can be run twice without doubling anything: one row per (user, source) when a source is named.
create unique index if not exists food_experiences_user_source_uidx
  on public.food_experiences (user_id, source) where source is not null;

alter table public.food_experiences enable row level security;

drop policy if exists "Users select own food_experiences" on public.food_experiences;
drop policy if exists "Users insert own food_experiences" on public.food_experiences;
drop policy if exists "Users update own food_experiences" on public.food_experiences;
drop policy if exists "Users delete own food_experiences" on public.food_experiences;

create policy "Users select own food_experiences" on public.food_experiences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own food_experiences" on public.food_experiences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own food_experiences" on public.food_experiences
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own food_experiences" on public.food_experiences
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists food_experiences_touch on public.food_experiences;
create trigger food_experiences_touch before update on public.food_experiences
  for each row execute function public.food_visits_touch_updated_at(); -- the existing generic updated_at trigger

create table if not exists public.food_experience_photos (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  experience_id  uuid not null,
  storage_path   text not null,
  caption        text,
  credit         text,
  position       integer not null default 0,
  width          integer,
  height         integer,
  created_at     timestamptz not null default now(),
  constraint food_experience_photos_experience_fk foreign key (experience_id, user_id)
    references public.food_experiences (id, user_id) on delete cascade,
  constraint food_experience_photos_user_fk foreign key (user_id) references auth.users(id) on delete cascade,
  constraint food_experience_photos_path_nonblank check (length(btrim(storage_path)) > 0),
  constraint food_experience_photos_path_key unique (storage_path)
);

create index if not exists food_experience_photos_experience_idx on public.food_experience_photos (experience_id, position);
create index if not exists food_experience_photos_user_idx on public.food_experience_photos (user_id);

alter table public.food_experience_photos enable row level security;

drop policy if exists "Users select own food_experience_photos" on public.food_experience_photos;
drop policy if exists "Users insert own food_experience_photos" on public.food_experience_photos;
drop policy if exists "Users update own food_experience_photos" on public.food_experience_photos;
drop policy if exists "Users delete own food_experience_photos" on public.food_experience_photos;

create policy "Users select own food_experience_photos" on public.food_experience_photos
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own food_experience_photos" on public.food_experience_photos
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own food_experience_photos" on public.food_experience_photos
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own food_experience_photos" on public.food_experience_photos
  for delete to authenticated using ((select auth.uid()) = user_id);
-- No anon policy at all -> a signed-out request sees zero rows.

-- ── The private bucket. Not public: a picture is only ever served through a short-lived signed link
-- made for its owner. 5 MB per file is far above what the app sends (it shrinks a picture first).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('food-experience-photos', 'food-experience-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "food_experience_photos own read" on storage.objects;
drop policy if exists "food_experience_photos own insert" on storage.objects;
drop policy if exists "food_experience_photos own update" on storage.objects;
drop policy if exists "food_experience_photos own delete" on storage.objects;

-- The first folder of the path is the owner's user id, and it must be the caller's.
create policy "food_experience_photos own read" on storage.objects
  for select to authenticated
  using (bucket_id = 'food-experience-photos' and (select auth.uid())::text = (storage.foldername(name))[1]);
create policy "food_experience_photos own insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'food-experience-photos' and (select auth.uid())::text = (storage.foldername(name))[1]);
create policy "food_experience_photos own update" on storage.objects
  for update to authenticated
  using (bucket_id = 'food-experience-photos' and (select auth.uid())::text = (storage.foldername(name))[1])
  with check (bucket_id = 'food-experience-photos' and (select auth.uid())::text = (storage.foldername(name))[1]);
create policy "food_experience_photos own delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'food-experience-photos' and (select auth.uid())::text = (storage.foldername(name))[1]);

-- Verify (read-only; safe to run any time) -----------------------------------
--   select relname, relrowsecurity from pg_class where oid in ('public.food_experiences'::regclass, 'public.food_experience_photos'::regclass); -- both true
--   select polrelid::regclass, polname from pg_policy where polrelid in ('public.food_experiences'::regclass, 'public.food_experience_photos'::regclass); -- 4 + 4 owner-only, no anon
--   select id, public from storage.buckets where id = 'food-experience-photos'; -- public = false
