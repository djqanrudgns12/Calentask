-- P0 보안 하드닝 (반드시 P0 코드 배포 완료 후 실행)
-- S1: public.users 민감 토큰/채널 컬럼 열 단위 권한 차단
-- S4: public.activity_category_map 타인 카테고리 결합 차단
-- 멱등: 반복 실행해도 오류가 나지 않는다.

do $$
declare
  sel text;
  upd text;
  deny text[] := array[
    'google_refresh_token',
    'google_sync_token',
    'google_channels',
    'google_channel_id',
    'google_resource_id',
    'google_channel_expiration',
    'sync_lock_at',
    'sync_rerun_requested'
  ];
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into sel
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'users'
    and column_name <> all (deny);

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into upd
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'users'
    and column_name <> all (deny || array[
      'id',
      'is_google_linked',
      'google_email',
      'google_name',
      'google_avatar_url',
      'created_at'
    ]);

  execute 'revoke select, update on public.users from public, anon, authenticated';

  if sel is not null then
    execute format('grant select (%s) on public.users to authenticated', sel);
  end if;

  if upd is not null then
    execute format('grant update (%s) on public.users to authenticated', upd);
  end if;
end $$;

-- S4: activity_category_map RLS 소유권 이중 검증 (activities & categories 모두 본인 소유)
drop policy if exists "Users can manage own activity tags." on public.activity_category_map;
create policy "Users can manage own activity tags."
  on public.activity_category_map
  for all
  to authenticated
  using (
    exists (
      select 1 from public.activities a
      where a.id = activity_id and a.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.categories c
      where c.id = category_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.activities a
      where a.id = activity_id and a.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.categories c
      where c.id = category_id and c.user_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
