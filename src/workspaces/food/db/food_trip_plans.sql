-- ── food_trip_plans + food_trip_plan_items: TRIP PLANS ON THE FOOD MAP (owner 2027-01-01: "I kind of
-- want to like be able to like plan a trip and start marking stuff ... have all the trips you've
-- offered and just be able to deselect it for while I'm planning that trip. But like, you know, I don't
-- want to delete like a potential trip entirely. I just want it to not show as I'm trying to plan this
-- current one.").
--
-- REQUIRES db/food_experiences.sql (the items reference food_experiences). Apply that file first.
--
-- A PLAN is a name. Its ITEMS say two things about it, and nothing else in the app is touched:
--   role 'marked'  this place is part of the plan: an experience, a restaurant (place_id) or a manual pin
--   role 'hidden'  this EXPERIENCE is not drawn on the map WHILE THIS PLAN IS OPEN. Nothing is deleted,
--                  the experience row is never changed, and every other plan still sees it.
-- One row per (plan, thing): a thing is either marked or hidden in a plan, never both, so "hide" on a
-- marked experience is an UPDATE of role, not a second row.
--
-- Ownership is a COMPOSITE foreign key on both sides, the same device food_list_items uses: an FK check
-- bypasses RLS, so user B can neither hang an item on user A's plan nor point one at user A's experience.
-- Deleting a plan cascades to its item rows ONLY. Deleting an experience removes its item rows.
-- Owner-only RLS, `to authenticated`, no anon policy: identical shape to food_visits / food_lists.
create table if not exists public.food_trip_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint food_trip_plans_name_nonblank check (length(btrim(name)) > 0),
  constraint food_trip_plans_id_user_key unique (id, user_id)
);

-- Names are unique per user, case-insensitively.
create unique index if not exists food_trip_plans_user_name_uidx
  on public.food_trip_plans (user_id, lower(btrim(name)));
create index if not exists food_trip_plans_user_idx on public.food_trip_plans (user_id);

alter table public.food_trip_plans enable row level security;

drop policy if exists "Users select own food_trip_plans" on public.food_trip_plans;
drop policy if exists "Users insert own food_trip_plans" on public.food_trip_plans;
drop policy if exists "Users update own food_trip_plans" on public.food_trip_plans;
drop policy if exists "Users delete own food_trip_plans" on public.food_trip_plans;

create policy "Users select own food_trip_plans" on public.food_trip_plans
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own food_trip_plans" on public.food_trip_plans
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own food_trip_plans" on public.food_trip_plans
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own food_trip_plans" on public.food_trip_plans
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists food_trip_plans_touch on public.food_trip_plans;
create trigger food_trip_plans_touch before update on public.food_trip_plans
  for each row execute function public.food_visits_touch_updated_at(); -- the existing generic updated_at trigger

create table if not exists public.food_trip_plan_items (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  plan_id        uuid not null,
  role           text not null default 'marked',
  experience_id  uuid,
  place_id       text references public.food_places(id) on delete cascade,
  custom_name    text,
  custom_lat     double precision,
  custom_lon     double precision,
  created_at     timestamptz not null default now(),
  constraint food_trip_plan_items_plan_fk foreign key (plan_id, user_id)
    references public.food_trip_plans (id, user_id) on delete cascade,
  constraint food_trip_plan_items_experience_fk foreign key (experience_id, user_id)
    references public.food_experiences (id, user_id) on delete cascade,
  constraint food_trip_plan_items_user_fk foreign key (user_id) references auth.users(id) on delete cascade,
  constraint food_trip_plan_items_role_known check (role in ('marked', 'hidden')),
  -- exactly one identity: an experience, a snapshot place, or a manual pin
  constraint food_trip_plan_items_one_identity check (
    (experience_id is not null and place_id is null and custom_name is null)
    or (experience_id is null and place_id is not null and custom_name is null)
    or (experience_id is null and place_id is null and custom_name is not null and custom_lat is not null and custom_lon is not null)
  ),
  -- only an experience can be hidden (restaurants are never hidden by a plan)
  constraint food_trip_plan_items_hidden_is_experience check (role <> 'hidden' or experience_id is not null)
);

create unique index if not exists food_trip_plan_items_plan_experience_uidx
  on public.food_trip_plan_items (user_id, plan_id, experience_id) where experience_id is not null;
create unique index if not exists food_trip_plan_items_plan_place_uidx
  on public.food_trip_plan_items (user_id, plan_id, place_id) where place_id is not null;
create unique index if not exists food_trip_plan_items_plan_manual_uidx
  on public.food_trip_plan_items (user_id, plan_id, custom_name, round(custom_lat::numeric, 4), round(custom_lon::numeric, 4))
  where custom_name is not null;
create index if not exists food_trip_plan_items_plan_idx on public.food_trip_plan_items (plan_id);
create index if not exists food_trip_plan_items_user_idx on public.food_trip_plan_items (user_id);
create index if not exists food_trip_plan_items_experience_idx on public.food_trip_plan_items (experience_id) where experience_id is not null;

alter table public.food_trip_plan_items enable row level security;

drop policy if exists "Users select own food_trip_plan_items" on public.food_trip_plan_items;
drop policy if exists "Users insert own food_trip_plan_items" on public.food_trip_plan_items;
drop policy if exists "Users update own food_trip_plan_items" on public.food_trip_plan_items;
drop policy if exists "Users delete own food_trip_plan_items" on public.food_trip_plan_items;

create policy "Users select own food_trip_plan_items" on public.food_trip_plan_items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own food_trip_plan_items" on public.food_trip_plan_items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own food_trip_plan_items" on public.food_trip_plan_items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own food_trip_plan_items" on public.food_trip_plan_items
  for delete to authenticated using ((select auth.uid()) = user_id);
-- No anon policy at all -> a signed-out request sees zero rows.

-- Verify (read-only; safe to run any time) -----------------------------------
--   select relname, relrowsecurity from pg_class where oid in ('public.food_trip_plans'::regclass, 'public.food_trip_plan_items'::regclass); -- both true
--   select polrelid::regclass, polname from pg_policy where polrelid in ('public.food_trip_plans'::regclass, 'public.food_trip_plan_items'::regclass); -- 4 + 4 owner-only, no anon
