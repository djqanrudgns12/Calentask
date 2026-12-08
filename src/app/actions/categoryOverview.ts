'use server'

import type { Activity, Category } from '@/app/actions/calendar'
import {
  buildCategoryOverviewSnapshot,
  getKstMonthBounds,
  type CategoryOverviewAnniversaryRow,
  type CategoryOverviewSnapshot,
} from '@/lib/categoryOverview'
import type { ActivityExdateRow } from '@/lib/expandActivities'
import { readAllQueryRows } from '@/lib/readAllQueryRows'
import { requireUserId } from '@/lib/supabase/auth'
import { isMissingRelationError } from '@/lib/sync/flags'

const ACTIVITY_SELECT = `
  id, user_id, title, start_time, end_time, is_all_day, memo, type, hex_color,
  template_id, deleted_at, recurrence_rule, parent_activity_id,
  original_start_time, google_event_id, attachments, reminders, content_updated_at, updated_at,
  activity_category_map(
    categories(id, name, hex_color, is_default, user_id)
  )
`

const ACTIVITY_LEGACY_SELECT = `
  id, user_id, title, start_time, end_time, is_all_day, memo, type, hex_color,
  template_id, deleted_at, recurrence_rule, parent_activity_id,
  original_start_time, google_event_id, attachments, reminders,
  activity_category_map(
    categories(id, name, hex_color, is_default, user_id)
  )
`

type RawActivityRow = Omit<Activity, 'categories'> & {
  activity_category_map?: Array<{ categories: Category | null }>
}

type AcademicSourceRel = {
  category_id?: string | null
  categories?: Category | Category[] | null
}

type RawAcademicRow = {
  id: string
  event_date: string
  title: string
  academic_sources?: AcademicSourceRel | AcademicSourceRel[] | null
}

function flattenActivityRow(row: RawActivityRow): Activity {
  return {
    ...row,
    categories: (row.activity_category_map ?? [])
      .map((item) => item.categories)
      .filter((cat): cat is Category => Boolean(cat)),
  }
}

export async function getCategoryOverview(): Promise<CategoryOverviewSnapshot> {
  const { supabase, userId } = await requireUserId()
  const bounds = getKstMonthBounds()

  const loadActivitiesWithSelect = async (selectCols: string) => {
    const [topRows, childRows] = await Promise.all([
      readAllQueryRows<RawActivityRow>((from, to) =>
        supabase
          .from('activities')
          .select(selectCols)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .is('parent_activity_id', null)
          .order('id')
          .range(from, to)
          .returns<RawActivityRow[]>(),
      ),
      readAllQueryRows<RawActivityRow>((from, to) =>
        supabase
          .from('activities')
          .select(selectCols)
          .eq('user_id', userId)
          .not('parent_activity_id', 'is', null)
          .order('id')
          .range(from, to)
          .returns<RawActivityRow[]>(),
      ),
    ])
    return { topRows, childRows }
  }

  const loadExdates = async (): Promise<{ rows: ActivityExdateRow[]; supported: boolean }> => {
    try {
      const rows = await readAllQueryRows<ActivityExdateRow>((from, to) =>
        supabase
          .from('activity_exdates')
          .select('activity_id, original_start_time')
          .eq('user_id', userId)
          .gte('original_start_time', bounds.paddedStartIso)
          .lte('original_start_time', bounds.paddedEndIso)
          .order('id')
          .range(from, to),
      )
      return { rows, supported: true }
    } catch (error) {
      if (isMissingRelationError(error) || (error instanceof Error && isMissingRelationError({ message: error.message }))) {
        return { rows: [], supported: false }
      }
      console.warn('[getCategoryOverview] activity_exdates query error:', error)
      return { rows: [], supported: false }
    }
  }

  const loadAcademic = async (): Promise<RawAcademicRow[]> => {
    try {
      return await readAllQueryRows<RawAcademicRow>((from, to) =>
        supabase
          .from('academic_events')
          .select(
            'id, event_date, title, academic_sources!inner(category_id, categories:category_id(id, name, hex_color, is_default, user_id))',
          )
          .eq('user_id', userId)
          .not('academic_sources.category_id', 'is', null)
          .order('id')
          .range(from, to)
          .returns<RawAcademicRow[]>(),
      )
    } catch (error) {
      if (error instanceof Error && isMissingRelationError({ message: error.message })) {
        return []
      }
      throw error
    }
  }

  const loadAnniversaries = async (): Promise<CategoryOverviewAnniversaryRow[]> => {
    try {
      return await readAllQueryRows<CategoryOverviewAnniversaryRow>((from, to) =>
        supabase
          .from('anniversaries')
          .select('id, user_id, title, base_date, is_lunar')
          .eq('user_id', userId)
          .is('deleted_at', null)
          .order('id')
          .range(from, to),
      )
    } catch (error) {
      if (error instanceof Error && isMissingRelationError({ message: error.message })) {
        return []
      }
      throw error
    }
  }

  const [activitySets, exdateResult, academicRows, anniversaryRows] = await Promise.all([
    loadActivitiesWithSelect(ACTIVITY_SELECT).catch((error) => {
      if (error instanceof Error && isMissingRelationError({ message: error.message })) {
        return loadActivitiesWithSelect(ACTIVITY_LEGACY_SELECT)
      }
      throw error
    }),
    loadExdates(),
    loadAcademic(),
    loadAnniversaries(),
  ])

  const topLevelActivities = activitySets.topRows.map(flattenActivityRow)
  const childActivities = activitySets.childRows.map(flattenActivityRow)

  const monthExdates: ActivityExdateRow[] = []
  const seenExdates = new Set<string>()
  const pushExdate = (row: ActivityExdateRow) => {
    const key = `${row.activity_id}:${row.original_start_time}`
    if (seenExdates.has(key)) return
    seenExdates.add(key)
    monthExdates.push(row)
  }
  for (const row of exdateResult.rows) {
    pushExdate(row)
  }

  const paddedStartMs = Date.parse(bounds.paddedStartIso)
  const paddedEndMs = Date.parse(bounds.paddedEndIso)
  const outOfWindowMasterIds = Array.from(
    new Set(
      childActivities
        .filter((row) => {
          if (!row.parent_activity_id || !row.original_start_time) return false
          const exStartMs = Date.parse(row.start_time)
          const exEndMs = Date.parse(row.end_time)
          if (Number.isFinite(exStartMs) && Number.isFinite(exEndMs)) {
            if (exStartMs > bounds.endMs || exEndMs < bounds.startMs) return false
          }
          const origMs = Date.parse(row.original_start_time)
          return !Number.isFinite(origMs) || origMs < paddedStartMs || origMs > paddedEndMs
        })
        .map((row) => row.parent_activity_id as string),
    ),
  )

  if (outOfWindowMasterIds.length > 0 && exdateResult.supported) {
    const CHUNK_SIZE = 100
    const chunks: string[][] = []
    for (let i = 0; i < outOfWindowMasterIds.length; i += CHUNK_SIZE) {
      chunks.push(outOfWindowMasterIds.slice(i, i + CHUNK_SIZE))
    }
    const extraResults = await Promise.all(
      chunks.map((chunk) =>
        supabase
          .from('activity_exdates')
          .select('activity_id, original_start_time')
          .eq('user_id', userId)
          .in('activity_id', chunk),
      ),
    )
    for (const res of extraResults) {
      if (res.error) {
        if (!isMissingRelationError(res.error)) {
          console.warn('[getCategoryOverview] extra activity_exdates query error:', res.error.message)
        }
        continue
      }
      for (const row of (res.data ?? []) as ActivityExdateRow[]) {
        pushExdate(row)
      }
    }
  }

  const academicEvents: Activity[] = academicRows.map((r) => {
    const rawSource = Array.isArray(r.academic_sources)
      ? r.academic_sources[0]
      : r.academic_sources
    const rawCats = rawSource?.categories
    const cat = Array.isArray(rawCats) ? rawCats[0] : rawCats
    return {
      id: `academic:${r.id}`,
      user_id: userId,
      title: r.title,
      start_time: `${r.event_date}T00:00:00+09:00`,
      end_time: `${r.event_date}T23:59:59+09:00`,
      is_all_day: true,
      memo: null,
      type: 'EVENT',
      hex_color: cat?.hex_color || '#0EA5E9',
      template_id: null,
      deleted_at: null,
      categories: cat ? [cat] : [],
      attachments: [],
      reminders: null,
      recurrence_rule: null,
      parent_activity_id: null,
      original_start_time: null,
      google_event_id: null,
      calendar_source: 'academic',
      isReadOnly: true,
    }
  })

  const monthTopLevel = topLevelActivities.filter((act) => {
    if (act.recurrence_rule) return true
    const startMs = Date.parse(act.start_time)
    const endMs = Date.parse(act.end_time)
    return (
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      startMs < bounds.endMs &&
      endMs >= bounds.startMs
    )
  })

  return buildCategoryOverviewSnapshot({
    activities: topLevelActivities,
    monthActivities: [...monthTopLevel, ...childActivities],
    monthExdates,
    academicEvents,
    anniversaries: anniversaryRows,
  })
}
