'use server'

import { requireUserId } from '@/lib/supabase/auth'
import { expandActivities, type ActivityExdateRow } from '@/lib/expandActivities'
import { getCalendarMonthRange, sortCalendarEventSummaries } from '@/lib/calendarMonth'
import { getSpecialDaysForYear } from '@/lib/specialDays.server'
import { calculateOverlays, type Anniversary } from '@/utils/anniversaryCalculator'
import { updateActivity, updateRecurringActivity, type Activity, type Category } from '@/app/actions/calendar'
import { updateAgendaTask } from '@/app/actions/agenda'
import { isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import type {
  CalendarEventSource,
  CalendarEventSummary,
  CalendarMonthKey,
  CalendarMonthSnapshot,
  MoveCalendarEventCommand,
} from '@/types/calendarMonth'

const ACTIVITY_SUMMARY_SELECT = `
  id, user_id, title, start_time, end_time, is_all_day, type, hex_color,
  template_id, deleted_at, recurrence_rule, parent_activity_id,
  original_start_time, google_event_id, content_updated_at, updated_at,
  activity_category_map(categories(id, name, hex_color, is_default, user_id))
`

const ACTIVITY_SUMMARY_LEGACY_SELECT = `
  id, user_id, title, start_time, end_time, is_all_day, type, hex_color,
  template_id, deleted_at, recurrence_rule, parent_activity_id,
  original_start_time, google_event_id,
  activity_category_map(categories(id, name, hex_color, is_default, user_id))
`

const SEOUL_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const SEOUL_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

type ActivitySummaryRow = Activity & {
  activity_category_map?: Array<{ categories: Category | null }>
}

type AgendaSummaryRow = {
  id: string
  title: string
  deadline: string
  categories: Pick<Category, 'id' | 'name' | 'hex_color'> | Array<Pick<Category, 'id' | 'name' | 'hex_color'>> | null
}

type AcademicSummaryRow = {
  id: string
  event_date: string
  title: string
  academic_sources?: {
    categories?: Pick<Category, 'id' | 'name' | 'hex_color'> | null
  } | null
}

function dateKeyInSeoul(value: string | Date) {
  const parts = SEOUL_DATE_FORMATTER.formatToParts(typeof value === 'string' ? new Date(value) : value)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function addDateKeyDays(dateKey: string, amount: number) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + amount))
  return date.toISOString().slice(0, 10)
}

function toActivity(row: ActivitySummaryRow): Activity {
  return {
    ...row,
    memo: null,
    categories: (row.activity_category_map ?? [])
      .map(mapping => mapping.categories)
      .filter((category): category is Category => Boolean(category)),
    attachments: [],
    reminders: [],
  }
}

function normalizeActivityDates(activity: Activity) {
  if (!activity.is_all_day) return { start: activity.start_time, end: activity.end_time }

  const start = dateKeyInSeoul(activity.start_time)
  const rawEnd = new Date(activity.end_time)
  const seoulTime = SEOUL_TIME_FORMATTER.format(rawEnd)
  const endDateKey = dateKeyInSeoul(rawEnd)
  const end = seoulTime === '00:00:00' && endDateKey > start ? endDateKey : addDateKeyDays(endDateKey, 1)
  return { start, end: end > start ? end : addDateKeyDays(start, 1) }
}

function categorySummary(categories: Category[]) {
  return categories.map(category => ({
    id: category.id,
    name: category.name,
    hexColor: category.hex_color,
  }))
}

function activityEntityId(activity: Activity) {
  if (activity.parent_activity_id) return activity.id
  if (activity.recurrence_rule && activity.id.includes('_')) return parseMasterActivityId(activity.id)
  return activity.id
}

function activityToSummary(activity: Activity): CalendarEventSummary {
  const dates = normalizeActivityDates(activity)
  const source: CalendarEventSource = activity.calendar_source === 'academic' ? 'academic' : 'activity'
  const categories = categorySummary(activity.categories ?? [])
  const isRecurring = Boolean(activity.recurrence_rule || activity.parent_activity_id || activity.original_start_time)

  return {
    instanceId: activity.id,
    entityId: source === 'academic' ? activity.id.replace(/^academic:/, '') : activityEntityId(activity),
    source,
    title: activity.title,
    start: dates.start,
    end: dates.end,
    allDay: activity.is_all_day,
    color: categories[0]?.hexColor ?? activity.hex_color ?? (source === 'academic' ? '#0EA5E9' : '#4F46E5'),
    categories,
    editable: source === 'activity',
    isReadOnly: activity.isReadOnly,
    isRecurring,
    recurrenceRule: activity.recurrence_rule,
    parentActivityId: activity.parent_activity_id,
    originalStartTime: activity.original_start_time,
  }
}

export async function getCalendarMonthSnapshot(monthKey: CalendarMonthKey): Promise<CalendarMonthSnapshot> {
  const range = getCalendarMonthRange(monthKey)
  const { supabase, userId } = await requireUserId('로그인이 필요합니다.')

  const EXDATE_BUFFER_MS = 24 * 60 * 60 * 1000
  const rangeStartMs = Date.parse(range.startIso)
  const rangeEndMs = Date.parse(range.endIso)
  const paddedStartMs = rangeStartMs - EXDATE_BUFFER_MS
  const paddedEndMs = rangeEndMs + EXDATE_BUFFER_MS
  const paddedStartIso = new Date(paddedStartMs).toISOString()
  const paddedEndIso = new Date(paddedEndMs).toISOString()

  const buildSnapshotActivityQueries = (selectCols: string) => ({
    overlapQuery: supabase
      .from('activities')
      .select(selectCols)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .lt('start_time', range.endIso)
      .gt('end_time', range.startIso),
    recurringMasterQuery: supabase
      .from('activities')
      .select(selectCols)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .not('recurrence_rule', 'is', null)
      .lt('start_time', range.endIso),
    exceptionOccurrenceQuery: supabase
      .from('activities')
      .select(selectCols)
      .eq('user_id', userId)
      .not('parent_activity_id', 'is', null)
      .gte('original_start_time', range.startIso)
      .lt('original_start_time', range.endIso),
    movedExceptionQuery: supabase
      .from('activities')
      .select(selectCols)
      .eq('user_id', userId)
      .not('parent_activity_id', 'is', null)
      .lt('start_time', range.endIso)
      .gt('end_time', range.startIso),
  })

  const { overlapQuery, recurringMasterQuery, exceptionOccurrenceQuery, movedExceptionQuery } =
    buildSnapshotActivityQueries(ACTIVITY_SUMMARY_SELECT)

  const exdatesQuery = supabase
    .from('activity_exdates')
    .select('activity_id, original_start_time')
    .eq('user_id', userId)
    .gte('original_start_time', paddedStartIso)
    .lte('original_start_time', paddedEndIso)

  const readOnlyLinksQuery = isSyncV2Enabled()
    ? supabase
        .from('calendar_event_links')
        .select('activity_id, read_only')
        .eq('user_id', userId)
        .eq('read_only', true)
    : Promise.resolve({ data: [] as Array<{ activity_id: string; read_only: boolean }>, error: null })

  const agendaQuery = supabase
    .from('agenda_tasks')
    .select('id, title, memo, deadline, category_id, is_important, status, categories:category_id(id, name, hex_color)')
    .eq('user_id', userId)
    .eq('is_calendar_registered', true)
    .is('deleted_at', null)
    .neq('status', 'trash')
    .gte('deadline', range.startIso)
    .lt('deadline', range.endIso)

  const academicQuery = supabase
    .from('academic_events')
    .select('id, event_date, title, academic_sources!inner(category_id, categories:category_id(id, name, hex_color, is_default, user_id))')
    .eq('user_id', userId)
    .gte('event_date', range.startDate)
    .lte('event_date', range.endDate)
    .not('academic_sources.category_id', 'is', null)

  const anniversaryQuery = supabase
    .from('anniversaries')
    .select('id, user_id, preset_type, title, base_date, is_lunar, calculation_rule')
    .eq('user_id', userId)
    .is('deleted_at', null)

  const years = Array.from(new Set([Number(range.startDate.slice(0, 4)), Number(range.endDate.slice(0, 4))]))
  const [
    initialOverlap,
    initialMasters,
    initialOccurrenceExceptions,
    initialMovedExceptions,
    exdatesRes,
    readOnlyLinksRes,
    agenda,
    academic,
    anniversaries,
    specialDaysByYear,
  ] = await Promise.all([
    overlapQuery,
    recurringMasterQuery,
    exceptionOccurrenceQuery,
    movedExceptionQuery,
    exdatesQuery,
    readOnlyLinksQuery,
    agendaQuery,
    academicQuery,
    anniversaryQuery,
    Promise.all(years.map(getSpecialDaysForYear)),
  ])

  let overlap = initialOverlap
  let masters = initialMasters
  let occurrenceExceptions = initialOccurrenceExceptions
  let movedExceptions = initialMovedExceptions

  const actErrs = [overlap.error, masters.error, occurrenceExceptions.error, movedExceptions.error].filter(Boolean)
  if (actErrs.some((e) => isMissingRelationError(e))) {
    const legacyQ = buildSnapshotActivityQueries(ACTIVITY_SUMMARY_LEGACY_SELECT)
    ;[overlap, masters, occurrenceExceptions, movedExceptions] = await Promise.all([
      legacyQ.overlapQuery,
      legacyQ.recurringMasterQuery,
      legacyQ.exceptionOccurrenceQuery,
      legacyQ.movedExceptionQuery,
    ])
  }

  const databaseErrors = [overlap.error, masters.error, occurrenceExceptions.error, movedExceptions.error, agenda.error, academic.error, anniversaries.error].filter(Boolean)
  if (databaseErrors.length) throw new Error(databaseErrors[0]?.message ?? '월간 캘린더를 불러오지 못했습니다.')

  const readOnlyIds = new Set<string>()
  if (!readOnlyLinksRes.error && readOnlyLinksRes.data) {
    for (const row of readOnlyLinksRes.data as Array<{ activity_id: string; read_only: boolean }>) {
      if (row.read_only) readOnlyIds.add(row.activity_id)
    }
  }

  const activityRows = new Map<string, ActivitySummaryRow>()
  ;[overlap.data, masters.data, occurrenceExceptions.data, movedExceptions.data].forEach(rows => {
    ;((rows ?? []) as unknown as ActivitySummaryRow[]).forEach(row => activityRows.set(row.id, row))
  })

  const exdateRows: ActivityExdateRow[] =
    !exdatesRes.error && exdatesRes.data
      ? (exdatesRes.data as ActivityExdateRow[])
      : []

  const outOfWindowMasterIds = Array.from(
    new Set(
      ((movedExceptions.data ?? []) as unknown as Array<{
        parent_activity_id?: string | null
        original_start_time?: string | null
      }>)
        .filter((row) => {
          if (!row.parent_activity_id || !row.original_start_time) return false
          const origMs = Date.parse(row.original_start_time)
          return !Number.isFinite(origMs) || origMs < paddedStartMs || origMs > paddedEndMs
        })
        .map((row) => row.parent_activity_id as string),
    ),
  )

  if (outOfWindowMasterIds.length > 0 && !exdatesRes.error) {
    const EXDATE_CHUNK_SIZE = 100
    const chunks: string[][] = []
    for (let i = 0; i < outOfWindowMasterIds.length; i += EXDATE_CHUNK_SIZE) {
      chunks.push(outOfWindowMasterIds.slice(i, i + EXDATE_CHUNK_SIZE))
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
    const seen = new Set(exdateRows.map((r) => `${r.activity_id}:${r.original_start_time}`))
    for (const res of extraResults) {
      if (res.error) {
        if (!isMissingRelationError(res.error)) {
          console.warn('[getCalendarMonthSnapshot] extra activity_exdates query error:', res.error.message)
        }
        continue
      }
      if (res.data) {
        for (const row of res.data as ActivityExdateRow[]) {
          const key = `${row.activity_id}:${row.original_start_time}`
          if (!seen.has(key)) {
            seen.add(key)
            exdateRows.push(row)
          }
        }
      }
    }
  }

  const activities = expandActivities(
    Array.from(activityRows.values()).map((row) => {
      const act = toActivity(row)
      if (readOnlyIds.has(act.parent_activity_id || act.id)) {
        act.isReadOnly = true
      }
      return act
    }),
    range.startIso,
    range.endIso,
    exdateRows,
  )
    .filter(activity => Date.parse(activity.start_time) < rangeEndMs && Date.parse(activity.end_time) > rangeStartMs)
    .map(activityToSummary)

  const agendaEvents: CalendarEventSummary[] = ((agenda.data ?? []) as unknown as AgendaSummaryRow[]).map(task => {
    const start = new Date(task.deadline)
    const category = Array.isArray(task.categories) ? task.categories[0] : task.categories
    const categories = category
      ? [{ id: category.id, name: category.name, hexColor: category.hex_color }]
      : [{ id: 'agenda-category', name: '아젠다', hexColor: '#3B82F6' }]

    return {
      instanceId: `agenda:${task.id}`,
      entityId: task.id,
      source: 'agenda',
      title: task.title,
      start: start.toISOString(),
      end: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
      allDay: false,
      color: categories[0].hexColor,
      categories,
      editable: true,
      recurrenceRule: null,
      parentActivityId: null,
      originalStartTime: null,
    }
  })

  const academicEvents: CalendarEventSummary[] = ((academic.data ?? []) as unknown as AcademicSummaryRow[]).map(event => {
    const category = event.academic_sources?.categories
    const categories = category ? [{ id: category.id, name: category.name, hexColor: category.hex_color }] : []
    return {
      instanceId: `academic:${event.id}`,
      entityId: event.id,
      source: 'academic',
      title: event.title,
      start: event.event_date,
      end: addDateKeyDays(event.event_date, 1),
      allDay: true,
      color: categories[0]?.hexColor ?? '#0EA5E9',
      categories,
      editable: false,
      recurrenceRule: null,
      parentActivityId: null,
      originalStartTime: null,
    }
  })

  const rangeStart = new Date(`${range.startDate}T00:00:00`)
  const rangeEnd = new Date(`${range.endDate}T23:59:59`)
  const anniversaryEvents: CalendarEventSummary[] = (anniversaries.data as Anniversary[] ?? []).flatMap(anniversary =>
    calculateOverlays(anniversary, rangeStart, rangeEnd).map(overlay => {
      const start = dateKeyInSeoul(overlay.start_time)
      return {
        instanceId: `anniversary:${overlay.id}`,
        entityId: anniversary.id,
        source: 'anniversary' as const,
        title: overlay.title,
        start,
        end: addDateKeyDays(start, 1),
        allDay: true,
        color: overlay.hex_color,
        categories: overlay.categories.map(category => ({ ...category, hexColor: category.hex_color })),
        editable: false,
        recurrenceRule: null,
        parentActivityId: null,
        originalStartTime: null,
      }
    }),
  )

  const specialDays = Object.assign({}, ...specialDaysByYear)
  const events = sortCalendarEventSummaries([...activities, ...agendaEvents, ...academicEvents, ...anniversaryEvents])

  return { monthKey, range, events, specialDays }
}

export async function getCalendarEventDetail(
  source: CalendarEventSource,
  entityId: string,
  instanceStart?: string,
): Promise<Activity | null> {
  const { supabase, userId } = await requireUserId('로그인이 필요합니다.')

  if (source === 'activity') {
    const cleanId = parseMasterActivityId(entityId)
    const { data, error } = await supabase
      .from('activities')
      .select(`*, activity_category_map(categories(*))`)
      .eq('id', cleanId)
      .eq('user_id', userId)
      .single()
    if (error || !data) return null

    const masterId = data.parent_activity_id || data.id
    const [ovCountRes, exCountRes, readOnlyRes, masterRowRes] = await Promise.all([
      supabase
        .from('activities')
        .select('id', { count: 'exact', head: true })
        .eq('parent_activity_id', masterId)
        .eq('user_id', userId)
        .is('deleted_at', null),
      supabase
        .from('activity_exdates')
        .select('id', { count: 'exact', head: true })
        .eq('activity_id', masterId)
        .eq('user_id', userId),
      isSyncV2Enabled()
        ? supabase
            .from('calendar_event_links')
            .select('read_only')
            .eq('activity_id', masterId)
            .eq('user_id', userId)
            .eq('read_only', true)
            .limit(1)
        : Promise.resolve({ data: [] as Array<{ read_only: boolean }>, error: null }),
      data.parent_activity_id
        ? supabase
            .from('activities')
            .select('start_time, recurrence_rule')
            .eq('id', data.parent_activity_id)
            .eq('user_id', userId)
            .maybeSingle()
        : Promise.resolve({ data: null as { start_time: string; recurrence_rule: string | null } | null, error: null }),
    ])

    const activity = {
      ...data,
      master_start_time: masterRowRes.data?.start_time ?? null,
      categories: ((data.activity_category_map ?? []) as Array<{ categories: Category | null }>)
        .map(mapping => mapping.categories)
        .filter((category): category is Category => Boolean(category)),
      overrideCount: ovCountRes.count ?? 0,
      exdateCount: !exCountRes.error ? (exCountRes.count ?? 0) : 0,
      isReadOnly: !readOnlyRes.error && (readOnlyRes.data?.length ?? 0) > 0,
    } as Activity
    if (!data.parent_activity_id && instanceStart && activity.recurrence_rule) {
      const duration = new Date(activity.end_time).getTime() - new Date(activity.start_time).getTime()
      activity.start_time = instanceStart
      activity.end_time = new Date(new Date(instanceStart).getTime() + duration).toISOString()
      activity.original_start_time = instanceStart
    }
    activity.calendar_source = source
    activity.calendar_entity_id = cleanId
    return activity
  }

  if (source === 'agenda') {
    const { data, error } = await supabase
      .from('agenda_tasks')
      .select('*')
      .eq('id', entityId)
      .eq('user_id', userId)
      .single()
    if (error || !data || !data.deadline) return null
    const start = new Date(data.deadline)
    return {
      id: `agenda:${data.id}`,
      user_id: data.user_id,
      title: data.title,
      start_time: start.toISOString(),
      end_time: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
      is_all_day: false,
      memo: data.memo,
      type: 'TASK',
      hex_color: '#3B82F6',
      template_id: null,
      deleted_at: data.deleted_at,
      categories: [],
      attachments: [],
      reminders: [],
      recurrence_rule: null,
      parent_activity_id: null,
      original_start_time: null,
      calendar_source: source,
      calendar_entity_id: entityId,
    }
  }

  return null
}

export async function moveCalendarEvent(command: MoveCalendarEventCommand) {
  const start = command.allDay ? new Date(`${command.start.slice(0, 10)}T00:00:00+09:00`).toISOString() : command.start
  const end = command.allDay ? new Date(`${command.end.slice(0, 10)}T00:00:00+09:00`).toISOString() : command.end
  if (command.source === 'agenda') {
    await updateAgendaTask(command.entityId, { deadline: start })
    return
  }

  // 시각만 옮기는 조작이다. categoryIds를 넘기지 않으면 기존 카테고리가 그대로 유지되고,
  // 그룹 라우팅도 근거를 잃지 않아 구글 캘린더가 바뀌지 않는다.
  const payload = { start_time: start, end_time: end, is_all_day: command.allDay }
  const recurring = Boolean(command.recurrenceRule || command.parentActivityId || command.originalStartTime)
  if (!recurring) {
    await updateActivity(command.entityId, payload, command.categoryIds)
    return
  }

  const scope = command.scope ?? 'THIS_EVENT'
  const fallbackOccStart = command.originalStartTime || start
  await updateRecurringActivity(
    command.parentActivityId || command.entityId,
    payload,
    command.categoryIds,
    scope,
    fallbackOccStart,
  )
}
