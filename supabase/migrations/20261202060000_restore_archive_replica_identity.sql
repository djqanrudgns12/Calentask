-- Wave 2: 대용량 JSONB를 포함한 아카이브 테이블의 Realtime WAL 복제 부하 완화
-- (postgres_changes 구독자가 payload.old를 참조하지 않음을 확인 후 DEFAULT 복원)

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.notes REPLICA IDENTITY DEFAULT;
ALTER TABLE public.archive_tabs REPLICA IDENTITY DEFAULT;

COMMIT;
