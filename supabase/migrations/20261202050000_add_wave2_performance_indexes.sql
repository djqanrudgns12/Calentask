-- Wave 2: 핵심 조회 경로의 누락 보조 인덱스 및 커버링/부분 인덱스 12건 추가

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS idx_notes_tab_updated_active
  ON public.notes (tab_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notes_user_updated_active
  ON public.notes (user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_archive_tabs_user_position_active
  ON public.archive_tabs (user_id, position)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_categories_user_created
  ON public.categories (user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_agenda_tasks_user_created
  ON public.agenda_tasks (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_agenda_subtasks_task_id
  ON public.agenda_subtasks (task_id);

CREATE INDEX IF NOT EXISTS idx_activity_category_map_category_activity
  ON public.activity_category_map (category_id, activity_id);

CREATE INDEX IF NOT EXISTS idx_academic_sources_user_category
  ON public.academic_sources (user_id, category_id);

CREATE INDEX IF NOT EXISTS idx_activity_exdates_user_original_start
  ON public.activity_exdates (user_id, original_start_time)
  INCLUDE (activity_id);

CREATE INDEX IF NOT EXISTS idx_calendar_event_links_user_activity_readonly
  ON public.calendar_event_links (user_id, activity_id)
  WHERE read_only = true;

CREATE INDEX IF NOT EXISTS idx_calendar_event_links_user_origin_active
  ON public.calendar_event_links (user_id, activity_id)
  WHERE is_origin = true AND sync_state NOT IN ('detached', 'remote_deleted');

CREATE INDEX IF NOT EXISTS idx_activities_user_deleted_at
  ON public.activities (user_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;

COMMIT;
