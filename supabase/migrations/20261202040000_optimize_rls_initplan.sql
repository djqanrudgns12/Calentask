-- Wave 2: RLS 정책의 행 단위 auth.uid() 재평가를 (select auth.uid()) initplan으로 전환 (36건)
-- 각 정책의 이름·역할·USING/WITH CHECK 계약을 그대로 유지한다.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER POLICY "Users can manage own academic events." ON public.academic_events
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own academic exclusion rules." ON public.academic_exclusion_rules
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own academic sources." ON public.academic_sources
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own activities." ON public.activities
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can delete own activity templates." ON public.activity_templates
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can insert own activity templates." ON public.activity_templates
  WITH CHECK ((select auth.uid()) = user_id);

ALTER POLICY "Users can update own activity templates." ON public.activity_templates
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can view own activity templates." ON public.activity_templates
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own agenda subtasks" ON public.agenda_subtasks
  USING (
    EXISTS (
      SELECT 1
      FROM public.agenda_tasks
      WHERE agenda_tasks.id = agenda_subtasks.task_id
        AND agenda_tasks.user_id = (select auth.uid())
    )
  );

ALTER POLICY "Users can manage their own agenda tasks" ON public.agenda_tasks
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own anniversaries" ON public.anniversaries
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own archive tabs" ON public.archive_tabs
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own categories." ON public.categories
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can delete their own category presets" ON public.category_presets
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can insert their own category presets" ON public.category_presets
  WITH CHECK ((select auth.uid()) = user_id);

ALTER POLICY "Users can update their own category presets" ON public.category_presets
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can view their own category presets" ON public.category_presets
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can view own sync jobs." ON public.google_sync_jobs
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own link_lounge_bookmarks" ON public.link_lounge_bookmarks
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own link_lounge_categories" ON public.link_lounge_categories
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own notes" ON public.notes
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own session metadata" ON public.session_metadata
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can delete their own sync history" ON public.sync_history
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can insert their own sync history" ON public.sync_history
  WITH CHECK ((select auth.uid()) = user_id);

ALTER POLICY "Users can view their own sync history" ON public.sync_history
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage own template links" ON public.template_activity_links
  USING (
    EXISTS (
      SELECT 1
      FROM public.activity_templates
      WHERE activity_templates.id = template_activity_links.template_id
        AND activity_templates.user_id = (select auth.uid())
    )
  );

ALTER POLICY "Users can manage their own template category maps" ON public.template_category_map
  USING (
    template_id IN (
      SELECT activity_templates.id
      FROM public.activity_templates
      WHERE activity_templates.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    template_id IN (
      SELECT activity_templates.id
      FROM public.activity_templates
      WHERE activity_templates.user_id = (select auth.uid())
    )
  );

ALTER POLICY "Users can delete their own upload history" ON public.upload_history
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can insert their own upload history" ON public.upload_history
  WITH CHECK ((select auth.uid()) = user_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'upload_history'
      AND policyname = 'Users can update their own upload history'
  ) THEN
    CREATE POLICY "Users can update their own upload history" ON public.upload_history
      FOR UPDATE
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  ELSE
    ALTER POLICY "Users can update their own upload history" ON public.upload_history
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;
END $$;

ALTER POLICY "Users can view their own upload history" ON public.upload_history
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can manage their own security pin" ON public.user_security_pin
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can update own settings." ON public.user_settings
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can view own settings." ON public.user_settings
  USING ((select auth.uid()) = user_id);

ALTER POLICY "Users can update own profile." ON public.users
  USING ((select auth.uid()) = id);

ALTER POLICY "Users can view own profile." ON public.users
  USING ((select auth.uid()) = id);

COMMIT;
