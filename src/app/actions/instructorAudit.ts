'use server'

import { requireUserId } from '@/lib/supabase/auth'
import { readAllQueryRows } from '@/lib/readAllQueryRows'
import {
  buildAuditYearOptions,
  countSessionsByYearBasis,
  isValidYmd,
  type AuditCalendarEventInput,
  type AuditCategoryInfo,
  type AuditLinkedSessionInput,
  type AuditTemplateInfo,
  type AuditYearSessionCounts,
} from '@/lib/instructorAudit'

export interface InstructorAuditDataResponse {
  templates: AuditTemplateInfo[]
  categories: AuditCategoryInfo[]
  linkedSessions: AuditLinkedSessionInput[]
  calendarEvents: AuditCalendarEventInput[]
  availableAcademicYears: number[]
  yearSessionCounts: AuditYearSessionCounts
}

interface RawTemplateRow {
  id: string
  title: string
  category_id: string | null
  duration_minutes: number
  hex_color: string | null
  default_start_time: string | null
  custom_unit_enabled: boolean | null
  custom_unit_minutes: number | null
  template_category_map: Array<{
    category_id: string
    categories: { hex_color: string } | null
  }> | null
}

interface RawActivityCategory {
  id: string
  name: string
  hex_color: string
}

interface RawActivityRow {
  id: string
  title: string
  start_time: string
  end_time: string
  is_all_day: boolean | null
  memo: string | null
  template_id: string | null
  activity_category_map: Array<{
    categories: RawActivityCategory | RawActivityCategory[] | null
  }> | null
}

interface RawLinkRow {
  template_id: string
  activity_id: string
  activities:
    | {
        id: string
        title: string
        start_time: string
        end_time: string
        is_all_day: boolean | null
        memo: string | null
      }
    | Array<{
        id: string
        title: string
        start_time: string
        end_time: string
        is_all_day: boolean | null
        memo: string | null
      }>
    | null
}

interface RawSessionDateRow {
  id: string
  template_id: string | null
  start_time: string
}

interface RawLinkDateRow {
  template_id: string
  activity_id: string
  activities:
    | {
        id: string
        start_time: string
      }
    | Array<{
        id: string
        start_time: string
      }>
    | null
}

export async function getInstructorAuditData(params: {
  rangeStart: string
  rangeEnd: string
  countStart: string
}): Promise<InstructorAuditDataResponse> {
  const { rangeStart, rangeEnd, countStart } = params
  if (!isValidYmd(rangeStart) || !isValidYmd(rangeEnd) || !isValidYmd(countStart)) {
    throw new Error('조회 날짜 형식이 올바르지 않습니다.')
  }
  if (rangeStart > rangeEnd) {
    throw new Error('시작일이 종료일보다 늦을 수 없습니다.')
  }

  const { supabase, userId } = await requireUserId('로그인이 필요합니다.')

  const effectiveCountStart = countStart <= rangeStart ? countStart : rangeStart
  const countStartIso = `${effectiveCountStart}T00:00:00+09:00`
  const rangeStartMs = Date.parse(`${rangeStart}T00:00:00+09:00`)
  const rangeEndMs = Date.parse(`${rangeEnd}T23:59:59.999+09:00`)
  const rangeEndIso = `${rangeEnd}T23:59:59.999+09:00`

  const [
    { data: rawTemplates, error: tplError },
    { data: rawCategories, error: catError },
    rawActivities,
    rawLinks,
    rawDirectSessionDates,
    rawManualSessionDates,
  ] = await Promise.all([
    supabase
      .from('activity_templates')
      .select(
        `
        id,
        title,
        category_id,
        duration_minutes,
        hex_color,
        default_start_time,
        custom_unit_enabled,
        custom_unit_minutes,
        template_category_map ( category_id, categories ( hex_color ) )
      `,
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('categories')
      .select('id, name, hex_color')
      .eq('user_id', userId)
      .order('name', { ascending: true }),
    readAllQueryRows<RawActivityRow>((from, to) =>
      supabase
        .from('activities')
        .select(
          `
          id,
          title,
          start_time,
          end_time,
          is_all_day,
          memo,
          template_id,
          activity_category_map ( categories ( id, name, hex_color ) )
        `,
        )
        .eq('user_id', userId)
        .eq('type', 'EVENT')
        .is('deleted_at', null)
        .lte('start_time', rangeEndIso)
        .gte('end_time', countStartIso)
        .order('id')
        .range(from, to),
    ),
    readAllQueryRows<RawLinkRow>((from, to) =>
      supabase
        .from('template_activity_links')
        .select(
          `
          template_id,
          activity_id,
          activity_templates!inner(user_id),
          activities!inner(id, user_id, title, start_time, end_time, is_all_day, memo, deleted_at)
        `,
        )
        .eq('activity_templates.user_id', userId)
        .eq('activities.user_id', userId)
        .is('activities.deleted_at', null)
        .lte('activities.start_time', rangeEndIso)
        .gte('activities.end_time', countStartIso)
        .order('id')
        .range(from, to),
    ),
    // 연도 목록은 전체 캘린더 일정이 아니라 실제 강사 활동(템플릿 연결 일정) 기준으로만 집계한다.
    readAllQueryRows<RawSessionDateRow>((from, to) =>
      supabase
        .from('activities')
        .select('id, template_id, start_time')
        .eq('user_id', userId)
        .eq('type', 'EVENT')
        .is('deleted_at', null)
        .not('template_id', 'is', null)
        .order('id')
        .range(from, to),
    ),
    readAllQueryRows<RawLinkDateRow>((from, to) =>
      supabase
        .from('template_activity_links')
        .select(
          `
          template_id,
          activity_id,
          activity_templates!inner(user_id),
          activities!inner(id, user_id, start_time, deleted_at)
        `,
        )
        .eq('activity_templates.user_id', userId)
        .eq('activities.user_id', userId)
        .is('activities.deleted_at', null)
        .order('id')
        .range(from, to),
    ),
  ])

  if (tplError) throw new Error(tplError.message)
  if (catError) throw new Error(catError.message)

  const templates: AuditTemplateInfo[] = ((rawTemplates || []) as unknown as RawTemplateRow[]).map(
    (t) => {
      const maps = t.template_category_map || []
      const mappedCategoryIds = maps.map((m) => m.category_id)
      const categoryIds =
        mappedCategoryIds.length > 0 ? mappedCategoryIds : t.category_id ? [t.category_id] : []
      const firstCatColor = maps.length > 0 ? maps[0].categories?.hex_color : undefined

      return {
        id: t.id,
        title: t.title,
        hex_color: t.hex_color || firstCatColor || '#3b74d4',
        duration_minutes: t.duration_minutes,
        default_start_time: t.default_start_time ? t.default_start_time.slice(0, 5) : null,
        custom_unit_enabled: Boolean(t.custom_unit_enabled),
        custom_unit_minutes: t.custom_unit_minutes ?? 60,
        category_ids: categoryIds,
      }
    },
  )

  const categories: AuditCategoryInfo[] = (rawCategories || []).map((c) => ({
    id: c.id,
    name: c.name,
    hex_color: c.hex_color,
  }))

  const linkedSessions: AuditLinkedSessionInput[] = []
  const seenPairs = new Set<string>()
  const calendarEvents: AuditCalendarEventInput[] = []

  for (const act of rawActivities) {
    const categoryNames = (act.activity_category_map || [])
      .map((m) => (Array.isArray(m.categories) ? m.categories[0]?.name : m.categories?.name))
      .filter((name): name is string => Boolean(name))

    if (act.template_id) {
      const key = `${act.template_id}:${act.id}`
      if (!seenPairs.has(key)) {
        seenPairs.add(key)
        linkedSessions.push({
          activityId: act.id,
          templateId: act.template_id,
          title: act.title,
          start_time: act.start_time,
          end_time: act.end_time,
          is_all_day: Boolean(act.is_all_day),
          memo: act.memo,
          linkType: 'direct',
        })
      }
    }

    const sMs = Date.parse(act.start_time)
    const eMs = Date.parse(act.end_time)
    if (Number.isFinite(sMs) && Number.isFinite(eMs) && sMs <= rangeEndMs && eMs >= rangeStartMs) {
      calendarEvents.push({
        id: act.id,
        title: act.title,
        start_time: act.start_time,
        end_time: act.end_time,
        is_all_day: Boolean(act.is_all_day),
        categoryNames,
      })
    }
  }

  for (const link of rawLinks) {
    const act = Array.isArray(link.activities) ? link.activities[0] : link.activities
    if (!act) continue
    const key = `${link.template_id}:${act.id}`
    if (seenPairs.has(key)) continue
    seenPairs.add(key)
    linkedSessions.push({
      activityId: act.id,
      templateId: link.template_id,
      title: act.title,
      start_time: act.start_time,
      end_time: act.end_time,
      is_all_day: Boolean(act.is_all_day),
      memo: act.memo,
      linkType: 'manual',
    })
  }

  const validTemplateIds = new Set(templates.map((t) => t.id))
  const uniqueSessionStartByActivity = new Map<string, string>()

  for (const row of rawDirectSessionDates) {
    if (!row.template_id || !validTemplateIds.has(row.template_id)) continue
    if (!uniqueSessionStartByActivity.has(row.id)) {
      uniqueSessionStartByActivity.set(row.id, row.start_time)
    }
  }
  for (const link of rawManualSessionDates) {
    if (!validTemplateIds.has(link.template_id)) continue
    const act = Array.isArray(link.activities) ? link.activities[0] : link.activities
    if (!act?.id || !act.start_time) continue
    if (!uniqueSessionStartByActivity.has(act.id)) {
      uniqueSessionStartByActivity.set(act.id, act.start_time)
    }
  }

  const yearSessionCounts = countSessionsByYearBasis(
    Array.from(uniqueSessionStartByActivity.values()),
  )
  const availableAcademicYears = buildAuditYearOptions({
    yearCounts: yearSessionCounts.academic,
    basis: 'academic',
  }).map((opt) => opt.year)

  return {
    templates,
    categories,
    linkedSessions,
    calendarEvents,
    availableAcademicYears,
    yearSessionCounts,
  }
}
