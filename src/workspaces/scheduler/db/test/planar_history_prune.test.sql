-- B2671488 proof: the prune policy deletes only the caller's own rows beyond the newest 120 of a key.
-- Self-rolling-back DO block; read the report from the error message. Run after the migration.
do $$
declare
  ua uuid := '00000000-0000-4000-8000-00000000f001';
  ub uuid := '00000000-0000-4000-8000-00000000f002';
  n int; rep text := ''; failed int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','hist-a@test.invalid',now(),now()),
         (ub,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','hist-b@test.invalid',now(),now());
  insert into public.planar_history (key, value, user_id, created_at)
    select 'zz-a-big', '{}'::jsonb, ua, now() - (g || ' minutes')::interval from generate_series(1,150) g;
  insert into public.planar_history (key, value, user_id, created_at)
    select 'zz-a-small', '{}'::jsonb, ua, now() - (g || ' minutes')::interval from generate_series(1,50) g;
  insert into public.planar_history (key, value, user_id, created_at)
    select 'zz-b-big', '{}'::jsonb, ub, now() - (g || ' minutes')::interval from generate_series(1,150) g;

  -- A prunes own big key with a blanket delete (worst case client)
  execute 'set local role authenticated';
  execute format('set local request.jwt.claims = %L', json_build_object('sub', ua, 'role','authenticated')::text);
  delete from public.planar_history where key = 'zz-a-big';
  get diagnostics n = row_count;
  execute 'reset role'; execute 'set local request.jwt.claims = default';
  if n = 30 then rep := rep || 'PASS 1: A blanket delete removed exactly the 30 over-limit rows.'||E'\n';
  else failed := failed+1; rep := rep || format('FAIL 1: removed %s, expected 30.',n)||E'\n'; end if;
  select count(*) into n from public.planar_history where key='zz-a-big';
  if n = 120 then rep := rep || 'PASS 2: newest 120 remain.'||E'\n'; else failed:=failed+1; rep := rep||format('FAIL 2: %s remain.',n)||E'\n'; end if;
  -- the survivors are the newest
  select count(*) into n from public.planar_history where key='zz-a-big' and created_at < now() - interval '121 minutes';
  if n = 0 then rep := rep || 'PASS 3: none of the survivors is older than the 120th.'||E'\n'; else failed:=failed+1; rep:=rep||'FAIL 3: an old row survived.'||E'\n'; end if;

  -- reverse: under-limit key loses nothing
  execute 'set local role authenticated';
  execute format('set local request.jwt.claims = %L', json_build_object('sub', ua, 'role','authenticated')::text);
  delete from public.planar_history where key = 'zz-a-small';
  get diagnostics n = row_count;
  execute 'reset role'; execute 'set local request.jwt.claims = default';
  if n = 0 then rep := rep||'PASS 4: a key with 50 rows loses nothing.'||E'\n'; else failed:=failed+1; rep:=rep||format('FAIL 4: %s deleted.',n)||E'\n'; end if;

  -- other user's rows untouched by A, even targeted
  execute 'set local role authenticated';
  execute format('set local request.jwt.claims = %L', json_build_object('sub', ua, 'role','authenticated')::text);
  delete from public.planar_history where key = 'zz-b-big';
  get diagnostics n = row_count;
  execute 'reset role'; execute 'set local request.jwt.claims = default';
  if n = 0 then rep := rep||'PASS 5: A cannot delete B''s rows.'||E'\n'; else failed:=failed+1; rep:=rep||format('FAIL 5: A deleted %s of B.',n)||E'\n'; end if;

  -- anon cannot delete
  begin
    execute 'set local role anon'; execute 'set local request.jwt.claims = default';
    delete from public.planar_history where key='zz-b-big';
    execute 'reset role'; failed:=failed+1; rep:=rep||'FAIL 6: anon delete succeeded.'||E'\n';
  exception when others then execute 'reset role'; rep:=rep||'PASS 6: anon cannot delete.'||E'\n'; end;

  -- B's own prune still works and leaves A alone
  execute 'set local role authenticated';
  execute format('set local request.jwt.claims = %L', json_build_object('sub', ub, 'role','authenticated')::text);
  delete from public.planar_history where key in ('zz-b-big','zz-a-big');
  get diagnostics n = row_count;
  execute 'reset role'; execute 'set local request.jwt.claims = default';
  if n = 30 then rep:=rep||'PASS 7: B prunes own 30, A''s 120 untouched.'||E'\n'; else failed:=failed+1; rep:=rep||format('FAIL 7: B deleted %s.',n)||E'\n'; end if;

  -- restore path: select by id of a surviving row still works for owner
  execute 'set local role authenticated';
  execute format('set local request.jwt.claims = %L', json_build_object('sub', ua, 'role','authenticated')::text);
  select count(*) into n from public.planar_history where key='zz-a-big';
  execute 'reset role'; execute 'set local request.jwt.claims = default';
  if n = 120 then rep:=rep||'PASS 8: owner still reads the 120 kept versions.'||E'\n'; else failed:=failed+1; rep:=rep||format('FAIL 8: reads %s.',n)||E'\n'; end if;

  raise exception E'planar_history prune report (failed=%):\n%', failed, rep;
end $$;
