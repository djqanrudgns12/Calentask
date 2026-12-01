-- W1-SEC: 호출자 0건이며 auth.uid() 검증 및 search_path 고정 없이 anon/authenticated에게 열려 있던
-- 미인증 SECURITY DEFINER 죽은 RPC 2건(get_activity_insights, delete_old_trash_agenda_tasks)을 영구 차단한다.
-- 멱등: 반복 실행해도 오류가 나지 않는다.

BEGIN;

SET LOCAL lock_timeout = '5s';

DROP FUNCTION IF EXISTS public.get_activity_insights(uuid, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.delete_old_trash_agenda_tasks();

NOTIFY pgrst, 'reload schema';

COMMIT;
