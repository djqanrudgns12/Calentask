/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import { createAdminClient, createClient } from '@/lib/supabase/server'
import { requireUserId } from '@/lib/supabase/auth'
import { after } from 'next/server'
import { syncActivityToGoogle, deleteActivityFromGoogle } from '@/lib/google-calendar'
import type { GoogleEventHint } from '@/lib/google-calendar'
import { isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { hasActivitiesLocationColumn, stripLocationIfUnsupported } from '@/lib/sync/schemaCompat'
import {
  applyRemainingCountIfPresent,
  normalizeRRuleString,
  parseMasterActivityId,
  truncateBefore,
} from '@/lib/sync/rrule'
import { zonedYmdToUtcIso } from '@/lib/google/eventTime'
import { toOccKey } from '@/lib/sync/types'
import { getUserSyncEngineInfo, kickUserConnections } from '@/lib/sync/worker'

/**
 * 외부 캘린더 반영을 응답 이후로 미룬다.
 * - v2 Google 연결 활성 유저는 DB 트리거가 Outbox에 적재하므로 v1 단건 호출을 건너뛰어 이중 push를 막고 v2 워커를 킥한다.
 * - v1 Google(또는 v2 off)이면 v1Task를 실행하고, 활성 v2 연결(예: Naver)이 있으면 함께 킥한다.
 */
function afterHybridSync(
  userId: string,
  label: string,
  v1Task?: () => Promise<unknown>
) {
  after(async () => {
    try {
      if (!isSyncV2Enabled()) {
        if (v1Task) await v1Task()
        return
      }
      const admin = createAdminClient()
      const engine = await getUserSyncEngineInfo(admin, userId)
      if (!engine.hasGoogleV2 && v1Task) {
        await v1Task()
      }
      if (engine.hasAnyActiveV2) {
        await kickUserConnections(userId, 'write')
      }
    } catch (e) {
      console.error(`Hybrid Sync Error (${label}):`, e)
    }
  })
}

async function removeCategoryFromConnectionRoutes(userId: string, categoryId: string) {
  if (!isSyncV2Enabled()) return
  try {
    const admin = createAdminClient()
    const { data: conns, error } = await admin
      .from('calendar_connections')
      .select('id, settings')
      .eq('user_id', userId)

    if (error) {
      if (isMissingRelationError(error)) return
      throw new Error(error.message)
    }

    for (const conn of conns || []) {
      const settings = (conn.settings || {}) as Record<string, unknown>
      const routes = Array.isArray(settings.routes)
        ? (settings.routes as Array<{ categoryId?: string }>)
        : null
      if (!routes || !routes.some((r) => r.categoryId === categoryId)) continue

      const nextRoutes = routes.filter((r) => r.categoryId !== categoryId)
      await admin
        .from('calendar_connections')
        .update({ settings: { ...settings, routes: nextRoutes } })
        .eq('id', conn.id)
    }
  } catch (err) {
    console.warn('[deleteCategory] removeCategoryFromConnectionRoutes skipped:', err)
  }
}

/**
 * 색상/프라이버시/그룹 매핑 계산에 필요한 카테고리 객체를 조회한다.
 *
 * after() 안에서 실행되므로 요청 스코프 클라이언트(쿠키 기반)를 쓰면 안 된다.
 * 응답이 끝난 뒤에는 세션이 유효하지 않을 수 있고, 그러면 RLS에 걸려 빈 배열이 돌아온다.
 * 카테고리가 비면 그룹 라우팅이 통째로 무시되어 모든 일정이 기본 캘린더로 몰린다.
 */
async function loadCategoryObjects(userId: string, categoryIds: string[]): Promise<any[]> {
  if (categoryIds.length === 0) return []
  const { createAdminClient } = await import('@/lib/supabase/server')
  const { data } = await createAdminClient()
    .from('categories')
    .select('id, name, hex_color')
    .eq('user_id', userId)
    .in('id', categoryIds)
  return data || []
}

/**
 * 활동에 **현재 붙어 있는** 카테고리를 DB에서 직접 읽는다.
 *
 * 부분 수정(시각만 변경 등)에서 호출자가 카테고리 목록을 넘기지 않았을 때 쓴다.
 * 이걸 빈 배열로 두면 그룹 라우팅이 근거를 잃고 일정이 기본 캘린더로 끌려간다.
 */
async function loadActivityCategoryObjects(userId: string, activityId: string): Promise<any[]> {
  const { createAdminClient } = await import('@/lib/supabase/server')
  const { data } = await createAdminClient()
    .from('activity_category_map')
    .select('categories(id, name, hex_color)')
    .eq('activity_id', activityId)
  return (data || []).map((row: any) => row.categories).filter(Boolean)
}

/**
 * 주어진 마스터 activity를 다시 조회해 Google에 재push한다(카테고리 포함).
 * 반복 스코프 편집/삭제 후 부모 마스터의 변경(UNTIL/EXDATE)을 Google에 반영하기 위함.
 */
async function resyncMasterToGoogle(userId: string, activityId: string) {
  try {
    const admin = createAdminClient()
    const { data: activity } = await admin.from('activities').select('*').eq('id', activityId).maybeSingle()
    if (!activity) return
    const { data: catMaps } = await admin
      .from('activity_category_map')
      .select('categories(id, name, hex_color)')
      .eq('activity_id', activityId)
    const categoryObjects = catMaps?.map((m: any) => m.categories).filter(Boolean) || []
    await syncActivityToGoogle(userId, activity, categoryObjects)
  } catch (e) {
    console.error('Google resync (master) error:', e)
  }
}

export type Activity = {
  id: string
  user_id: string
  title: string
  start_time: string
  end_time: string
  is_all_day: boolean
  memo: string | null
  location?: string | null
  type: 'EVENT' | 'TASK'
  hex_color: string | null
  template_id: string | null
  deleted_at: string | null
  categories: Category[]
  attachments: any[]
  reminders?: any[] | null
  recurrence_rule: string | null
  parent_activity_id: string | null
  original_start_time: string | null
  master_start_time?: string | null
  google_event_id?: string | null
  calendar_source?: 'activity' | 'agenda' | 'anniversary' | 'academic'
  calendar_entity_id?: string
  calendar_is_summary?: boolean
  calendar_detail_error?: boolean
  exdate_times?: string[]
  isReadOnly?: boolean
  sourceProvider?: 'google' | 'naver_caldav'
  sourceCalendarName?: string
  overrideCount?: number
  exdateCount?: number
}

export type Category = {
  id: string
  user_id: string
  name: string
  hex_color: string
  is_default: boolean
}

export type CategoryPreset = {
  id: string
  user_id: string
  name: string
  category_ids: string[]
}

// 카테고리 가져오기
export async function getCategories() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return data as Category[]
}

// 카테고리 생성
export async function createCategory(name: string, hexColor: string) {
  const { supabase, userId } = await requireUserId()

  const { data, error } = await supabase
    .from('categories')
    .insert([
      { user_id: userId, name, hex_color: hexColor }
    ])
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as Category
}

// 카테고리 삭제
export async function deleteCategory(id: string) {
  const { supabase, userId } = await requireUserId()

  // DELETE 전에 routes 배열에서 먼저 제거해 고아 라우트 생성 방지
  await removeCategoryFromConnectionRoutes(userId, id)

  const { error } = await supabase
    .from('categories')
    .delete()
    .eq('id', id)
    .eq('user_id', userId) // 본인 것만 삭제 가능
    .eq('is_default', false) // 기본은 삭제 불가

  if (error) throw new Error(error.message)

  afterHybridSync(userId, 'DeleteCategory')
  return true
}

// 카테고리 수정 (색상 변경 시 연관 일정/템플릿도 동기화)
export async function updateCategory(id: string, name: string, hexColor: string) {
  const { supabase, userId } = await requireUserId()

  // 1. 기존 카테고리의 색상 조회 (변경 전 색상 기억)
  const { data: oldCategory } = await supabase
    .from('categories')
    .select('hex_color')
    .eq('id', id)
    .eq('user_id', userId)
    .single()

  const oldColor = oldCategory?.hex_color

  // 2. 카테고리 업데이트
  const { data, error } = await supabase
    .from('categories')
    .update({ name, hex_color: hexColor })
    .eq('id', id)
    .eq('user_id', userId) // 본인 것만 수정 가능 (기본 카테고리도 포함)
    .select()
    .single()

  if (error) throw new Error(error.message)

  // 3. 색상이 실제로 변경된 경우에만 연관 일정 동기화
  if (oldColor && oldColor !== hexColor) {
    // 이 카테고리에 연결된 모든 일정 ID 조회
    const { data: linkedActivities } = await supabase
      .from('activity_category_map')
      .select('activity_id')
      .eq('category_id', id)

    if (linkedActivities && linkedActivities.length > 0) {
      const activityIds = linkedActivities.map(a => a.activity_id)

      // 기존 카테고리 색과 동일한 hex_color를 가진 일정만 null로 초기화
      // → null이 되면 eventColor.ts에서 카테고리의 최신 색상을 런타임 참조
      // → 사용자가 직접 다른 색을 선택한 일정은 영향 받지 않음
      await supabase
        .from('activities')
        .update({ hex_color: null })
        .in('id', activityIds)
        .eq('hex_color', oldColor)

      // hex_color가 이미 null인 일정은 이미 카테고리 색을 따르므로 추가 작업 불필요
    }

    // 4. 연관 템플릿의 색상도 동기화 (첫 번째 매핑 카테고리 또는 매핑이 없는 레거시 category_id가 일치할 때만 초기화)
    const [{ data: mappedTemplates }, { data: legacyTemplates }] = await Promise.all([
      supabase
        .from('template_category_map')
        .select('template_id')
        .eq('category_id', id),
      supabase
        .from('activity_templates')
        .select('id')
        .eq('user_id', userId)
        .eq('category_id', id),
    ])

    const candidateIds = Array.from(
      new Set([
        ...(mappedTemplates ?? []).map((t) => t.template_id),
        ...(legacyTemplates ?? []).map((t) => t.id),
      ]),
    )

    if (candidateIds.length > 0) {
      const { data: allMaps } = await supabase
        .from('template_category_map')
        .select('template_id, category_id')
        .in('template_id', candidateIds)

      const firstCategoryByTemplate = new Map<string, string>()
      for (const m of allMaps ?? []) {
        if (!firstCategoryByTemplate.has(m.template_id)) {
          firstCategoryByTemplate.set(m.template_id, m.category_id)
        }
      }

      const legacyIdSet = new Set((legacyTemplates ?? []).map((t) => t.id))
      const primaryTemplateIds = candidateIds.filter((tid) => {
        const primaryCatId = firstCategoryByTemplate.get(tid)
        if (primaryCatId !== undefined) return primaryCatId === id
        return legacyIdSet.has(tid)
      })

      if (primaryTemplateIds.length > 0) {
        await supabase
          .from('activity_templates')
          .update({ hex_color: null })
          .in('id', primaryTemplateIds)
          .eq('user_id', userId)
          .eq('hex_color', oldColor)
      }
    }

    afterHybridSync(userId, 'UpdateCategoryColor')
  }

  return data as Category
}

// 카테고리 프리셋 가져오기
export async function getCategoryPresets() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('category_presets')
    .select('*')
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return data as CategoryPreset[]
}

// 카테고리 프리셋 생성
export async function createCategoryPreset(name: string, categoryIds: string[]) {
  const { supabase, userId } = await requireUserId()

  const { data, error } = await supabase
    .from('category_presets')
    .insert([{ user_id: userId, name, category_ids: categoryIds }])
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as CategoryPreset
}

// 카테고리 프리셋 수정
export async function updateCategoryPreset(id: string, name: string) {
  const { supabase, userId } = await requireUserId()

  const { data, error } = await supabase
    .from('category_presets')
    .update({ name })
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as CategoryPreset
}

// 카테고리 프리셋 삭제
export async function deleteCategoryPreset(id: string) {
  const { supabase, userId } = await requireUserId()

  const { error } = await supabase
    .from('category_presets')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)

  if (error) throw new Error(error.message)
  return true
}

// 일정 가져오기 (해당 월 기준 필터링을 위해 start, end 파라미터 사용)
export async function getActivities(startDate: string, endDate: string) {
  const { supabase, userId } = await requireUserId()

  // 날짜가 .or() 필터 문자열에 직접 보간되므로 형식을 사전 검증 (호출원은 모두 toISOString() 사용)
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate)) {
    throw new Error('Invalid date range')
  }

  const EXDATE_BUFFER_MS = 24 * 60 * 60 * 1000
  const rangeStartMs = Date.parse(startDate)
  const rangeEndMs = Date.parse(endDate)
  const paddedStartMs = rangeStartMs - EXDATE_BUFFER_MS
  const paddedEndMs = rangeEndMs + EXDATE_BUFFER_MS
  const paddedStartIso = new Date(paddedStartMs).toISOString()
  const paddedEndIso = new Date(paddedEndMs).toISOString()

  const [actRes, exRes, linkRes, academic] = await Promise.all([
    supabase
      .from('activities')
      .select(`
        id, title, start_time, end_time, is_all_day, memo, type, hex_color,
        template_id, deleted_at, recurrence_rule, parent_activity_id,
        original_start_time, google_event_id, attachments, reminders, content_updated_at, updated_at,
        activity_category_map(
          categories(id, name, hex_color, is_default, user_id)
        )
      `)
      // RLS 위에 이중 방어로 user_id를 명시 필터
      .eq('user_id', userId)
      // 반복(rrule) 마스터·예외 일정은 클라이언트 전개에 항상 필요하므로 날짜 범위와 무관하게 조회 (의도된 동작)
      .or(`and(start_time.lte.${endDate},end_time.gte.${startDate},deleted_at.is.null),and(recurrence_rule.not.is.null,deleted_at.is.null),and(parent_activity_id.not.is.null,deleted_at.is.null)`),
    supabase
      .from('activity_exdates')
      .select('activity_id, original_start_time')
      .eq('user_id', userId)
      .gte('original_start_time', paddedStartIso)
      .lte('original_start_time', paddedEndIso),
    isSyncV2Enabled()
      ? supabase
          .from('calendar_event_links')
          .select('activity_id, read_only')
          .eq('user_id', userId)
          .eq('read_only', true)
      : Promise.resolve({ data: [] as Array<{ activity_id: string; read_only: boolean }>, error: null }),
    getAcademicEventsForCalendar(supabase, startDate, endDate),
  ])

  let data: any[] | null = actRes.data as any[] | null
  if (actRes.error && isMissingRelationError(actRes.error)) {
    const legacyRes = await supabase
      .from('activities')
      .select(`
        id, title, start_time, end_time, is_all_day, memo, type, hex_color,
        template_id, deleted_at, recurrence_rule, parent_activity_id,
        original_start_time, google_event_id, attachments, reminders,
        activity_category_map(
          categories(id, name, hex_color, is_default, user_id)
        )
      `)
      .eq('user_id', userId)
      .or(`and(start_time.lte.${endDate},end_time.gte.${startDate},deleted_at.is.null),and(recurrence_rule.not.is.null,deleted_at.is.null),and(parent_activity_id.not.is.null,deleted_at.is.null)`)
    if (legacyRes.error) throw new Error(legacyRes.error.message)
    data = legacyRes.data as any[] | null
  } else if (actRes.error) {
    throw new Error(actRes.error.message)
  }

  const exdatesByMaster = new Map<string, string[]>()
  const seenExdates = new Set<string>()
  const pushExdateRow = (row: { activity_id: string; original_start_time: string }) => {
    const key = `${row.activity_id}:${row.original_start_time}`
    if (seenExdates.has(key)) return
    seenExdates.add(key)
    const list = exdatesByMaster.get(row.activity_id) ?? []
    list.push(row.original_start_time)
    exdatesByMaster.set(row.activity_id, list)
  }

  if (!exRes.error && exRes.data) {
    for (const row of exRes.data as Array<{ activity_id: string; original_start_time: string }>) {
      pushExdateRow(row)
    }
  } else if (exRes.error && !isMissingRelationError(exRes.error)) {
    console.warn('[getActivities] activity_exdates query error:', exRes.error.message)
  }

  const outOfWindowMasterIds = Array.from(
    new Set(
      (data || [])
        .filter((row: any) => {
          if (!row.parent_activity_id || !row.original_start_time) return false
          const exStartMs = Date.parse(row.start_time)
          const exEndMs = Date.parse(row.end_time)
          if (Number.isFinite(exStartMs) && Number.isFinite(exEndMs)) {
            if (exStartMs > rangeEndMs || exEndMs < rangeStartMs) return false
          }
          const origMs = Date.parse(row.original_start_time)
          return !Number.isFinite(origMs) || origMs < paddedStartMs || origMs > paddedEndMs
        })
        .map((row: any) => row.parent_activity_id as string),
    ),
  )

  if (outOfWindowMasterIds.length > 0 && !exRes.error) {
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
    for (const res of extraResults) {
      if (res.error) {
        if (!isMissingRelationError(res.error)) {
          console.warn('[getActivities] extra activity_exdates query error:', res.error.message)
        }
        continue
      }
      if (res.data) {
        for (const row of res.data as Array<{ activity_id: string; original_start_time: string }>) {
          pushExdateRow(row)
        }
      }
    }
  }

  const readOnlyIds = new Set<string>()
  if (!linkRes.error && linkRes.data) {
    for (const row of linkRes.data as Array<{ activity_id: string; read_only: boolean }>) {
      if (row.read_only) readOnlyIds.add(row.activity_id)
    }
  } else if (linkRes.error && !isMissingRelationError(linkRes.error)) {
    console.warn('[getActivities] read_only links query error:', linkRes.error.message)
  }

  // 매핑 테이블 구조를 평탄화 (Flatten) + exdates/readOnly 첨부
  const activities: Activity[] = (data || []).map((item: any) => ({
    ...item,
    exdate_times: exdatesByMaster.get(item.id),
    isReadOnly: readOnlyIds.has(item.parent_activity_id || item.id) || undefined,
    categories: (item.activity_category_map || [])
      .map((mapItem: any) => mapItem.categories)
      .filter(Boolean),
  }))

  return [...activities, ...academic]
}

// getActivities 내부 헬퍼: 소스에 카테고리가 지정된 학사일정 이벤트를 Activity 형태로 변환
async function getAcademicEventsForCalendar(supabase: any, startDate: string, endDate: string): Promise<Activity[]> {
  const fromYmd = startDate.slice(0, 10)
  const toYmd = endDate.slice(0, 10)
  const { data, error } = await supabase
    .from('academic_events')
    .select('id, event_date, title, academic_sources!inner(category_id, categories:category_id(id, name, hex_color, is_default, user_id))')
    .gte('event_date', fromYmd)
    .lte('event_date', toYmd)
    .not('academic_sources.category_id', 'is', null)

  if (error || !data) return []

  return data.map((r: any) => {
    const cat = r.academic_sources?.categories
    return {
      id: `academic:${r.id}`,
      user_id: '',
      title: r.title,
      start_time: `${r.event_date}T00:00:00`,
      end_time: `${r.event_date}T23:59:59`,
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
    } as Activity
  })
}

// 일정 생성
export async function createActivity(
  payload: Omit<Activity, 'id' | 'user_id' | 'deleted_at' | 'categories'>,
  categoryIds: string[]
) {
  const { supabase, userId } = await requireUserId()

  const admin = createAdminClient()
  const locationSupported = await hasActivitiesLocationColumn(admin)
  const insertRow = stripLocationIfUnsupported(
    { ...payload, user_id: userId } as Record<string, unknown>,
    locationSupported
  )

  // 1. 일정(Activity) 생성 (location 컬럼 미배포 과도기 자동 폴백)
  let { data: activity, error: activityError } = await supabase
    .from('activities')
    .insert([insertRow])
    .select()
    .single()

  if (activityError && isMissingRelationError(activityError) && 'location' in insertRow) {
    const retry = await supabase
      .from('activities')
      .insert([stripLocationIfUnsupported(insertRow, false)])
      .select()
      .single()
    activity = retry.data
    activityError = retry.error
  }

  if (activityError) throw new Error(activityError.message)

  // 2. 카테고리 매핑 생성
  if (categoryIds.length > 0) {
    const mappings = categoryIds.map(categoryId => ({
      activity_id: activity.id,
      category_id: categoryId
    }))
    const { error: mappingError } = await supabase
      .from('activity_category_map')
      .insert(mappings)

    if (mappingError) throw new Error(mappingError.message)
  }

  // Google/Naver 동기화는 응답 이후에 수행 (등록 체감 속도 확보)
  afterHybridSync(userId, 'Create', async () => {
    const categoryObjects = await loadCategoryObjects(userId, categoryIds)
    await syncActivityToGoogle(userId, activity, categoryObjects)
  })

  return activity
}

/**
 * 일정 수정.
 *
 * ★ `categoryIds`의 의미를 반드시 구분한다 ★
 *  - `undefined` (인자 생략) → "카테고리는 건드리지 않는다". 기존 매핑을 그대로 두고,
 *    구글 push에도 **DB에 저장된 현재 카테고리**를 다시 읽어서 쓴다.
 *  - `[]` (빈 배열)          → "카테고리를 전부 해제한다"는 명시적 의도.
 *
 * 예전에는 이 둘을 구분하지 않아서, 시각만 바꾸는 경로(달력 드래그 이동 등)가
 * 빈 배열을 넘기면 (1) 일정의 카테고리가 통째로 사라지고
 * (2) 그룹 라우팅이 근거를 잃어 구글 이벤트가 기본 캘린더로 `events.move` 되었다.
 * 외부 미러(네이버 등)에는 그 이동이 "삭제 후 재생성"으로 보여 일정이 사라진다.
 */
export async function updateActivity(
  id: string,
  payload: Partial<Omit<Activity, 'id' | 'user_id' | 'deleted_at' | 'categories'>>,
  categoryIds?: string[]
) {
  const { supabase, userId } = await requireUserId()

  const admin = createAdminClient()
  const locationSupported = await hasActivitiesLocationColumn(admin)
  const updateRow = stripLocationIfUnsupported(payload as Record<string, unknown>, locationSupported)

  // 1. 일정(Activity) 업데이트 (location 컬럼 미배포 과도기 자동 폴백)
  let { data: activity, error: activityError } = await supabase
    .from('activities')
    .update(updateRow)
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single()

  if (activityError && isMissingRelationError(activityError) && 'location' in updateRow) {
    const retry = await supabase
      .from('activities')
      .update(stripLocationIfUnsupported(updateRow, false))
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single()
    activity = retry.data
    activityError = retry.error
  }

  if (activityError) throw new Error(activityError.message)

  // 2~3. 카테고리 매핑 교체 — 호출자가 목록을 넘겼을 때만 손댄다.
  if (categoryIds !== undefined) {
    const { error: deleteError } = await supabase
      .from('activity_category_map')
      .delete()
      .eq('activity_id', id)

    if (deleteError) throw new Error(deleteError.message)

    if (categoryIds.length > 0) {
      const mappings = categoryIds.map(categoryId => ({
        activity_id: id,
        category_id: categoryId
      }))
      const { error: mappingError } = await supabase
        .from('activity_category_map')
        .insert(mappings)

      if (mappingError) throw new Error(mappingError.message)
    }
  }

  // Google/Naver 동기화는 응답 이후에 수행 (수정 체감 속도 확보)
  afterHybridSync(userId, 'Update', async () => {
    // 카테고리를 넘기지 않았다면 DB의 현재 상태를 읽어 라우팅 근거를 잃지 않게 한다.
    const categoryObjects = categoryIds === undefined
      ? await loadActivityCategoryObjects(userId, id)
      : await loadCategoryObjects(userId, categoryIds)
    await syncActivityToGoogle(userId, activity, categoryObjects)
  })

  return activity
}

// 일정 소프트 삭제 (휴지통)
export async function deleteActivity(id: string) {
  const { supabase, userId } = await requireUserId()

  const { error } = await supabase
    .from('activities')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)

  if (error) throw new Error(error.message)

  // 휴지통으로 이동 시 외부 캘린더에서는 완전 삭제 (정책 반영)
  afterHybridSync(userId, 'Soft Delete', () => deleteActivityFromGoogle(userId, id))

  return true
}

// 휴지통 항목 가져오기 (D1: 루트 일정만 노출해 EXDATE 마커 오삭제 차단)
export async function getDeletedActivities() {
  const { supabase, userId } = await requireUserId()

  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('user_id', userId)
    .is('parent_activity_id', null)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })

  if (error) throw new Error(error.message)
  return data as Activity[]
}

// 휴지통 항목 복구하기
export async function restoreActivity(id: string) {
  const { supabase, userId } = await requireUserId()

  const { data: activity, error } = await supabase
    .from('activities')
    .update({ deleted_at: null })
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single()

  if (error) throw new Error(error.message)

  // 휴지통 복구 시 외부 캘린더에 재생성 (정책 반영)
  afterHybridSync(userId, 'Restore', async () => {
    const admin = createAdminClient()
    const { data: catMaps } = await admin
      .from('activity_category_map')
      .select('categories(id, name, hex_color)')
      .eq('activity_id', id)
    const categoryObjects = catMaps?.map((m: any) => m.categories).filter(Boolean) || []
    await syncActivityToGoogle(userId, activity, categoryObjects)
  })

  return true
}

// 휴지통 영구 삭제
export async function hardDeleteActivity(id: string) {
  const { supabase, userId } = await requireUserId()

  const { data: link } = await supabase
    .from('activities')
    .select('google_event_id, google_calendar_id, google_ical_uid')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()

  const { error } = await supabase
    .from('activities')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)

  if (error) throw new Error(error.message)

  // 영구 삭제 시 외부 캘린더에서도 삭제 확인 사살
  const hint: GoogleEventHint = {
    googleEventId: link?.google_event_id ?? null,
    googleCalendarId: link?.google_calendar_id ?? null,
    googleICalUid: link?.google_ical_uid ?? null,
  }
  afterHybridSync(userId, 'Hard Delete', () => deleteActivityFromGoogle(userId, id, hint))

  return true
}

// 휴지통 비우기 (전체 삭제, D1: 루트 휴지통만 삭제 + Google 삭제 확인 사살 + v2 킥)
export async function emptyTrash() {
  const { supabase, userId } = await requireUserId()

  const { data: trashRoots, error: fetchErr } = await supabase
    .from('activities')
    .select('id, google_event_id, google_calendar_id, google_ical_uid')
    .eq('user_id', userId)
    .is('parent_activity_id', null)
    .not('deleted_at', 'is', null)

  if (fetchErr) throw new Error(fetchErr.message)

  if (!trashRoots || trashRoots.length === 0) {
    return true
  }

  const trashIds = trashRoots.map((r) => r.id)
  const { error } = await supabase
    .from('activities')
    .delete()
    .eq('user_id', userId)
    .is('parent_activity_id', null)
    .in('id', trashIds)

  if (error) throw new Error(error.message)

  afterHybridSync(userId, 'Empty Trash', async () => {
    for (const item of trashRoots) {
      await deleteActivityFromGoogle(userId, item.id, {
        googleEventId: item.google_event_id ?? null,
        googleCalendarId: item.google_calendar_id ?? null,
        googleICalUid: item.google_ical_uid ?? null,
      })
    }
  })

  return true
}

// 통합 검색 (Spotlight Search)을 위한 전역 일정 검색
export async function searchActivities(query: string) {
  const { supabase, userId } = await requireUserId()

  if (!query || query.trim() === '') return []

  const { data, error } = await supabase
    .from('activities')
    .select(`
      *,
      activity_category_map(
        categories(*)
      )
    `)
    .eq('user_id', userId)
    .is('deleted_at', null)
    .or(`title.ilike.%${query}%,memo.ilike.%${query}%`)
    .order('start_time', { ascending: false })
    .limit(20)

  if (error) throw new Error(error.message)

  const activities: Activity[] = data.map((item: any) => ({
    ...item,
    categories: item.activity_category_map
      .map((mapItem: any) => mapItem.categories)
      .filter(Boolean)
  }))

  return activities
}

export async function hardDeleteAllActivities() {
  const { supabase, userId } = await requireUserId()

  // Hard delete all activities
  const { error: actError } = await supabase
    .from('activities')
    .delete()
    .eq('user_id', userId)

  if (actError) throw new Error(actError.message)

  // Hard delete upload history as well to completely reset
  const { error: histError } = await supabase
    .from('upload_history')
    .delete()
    .eq('user_id', userId)

  if (histError) throw new Error(histError.message)
}

// 반복 일정 수정 전용 액션
export async function updateRecurringActivity(
  originalActivityId: string,
  payload: Partial<Omit<Activity, 'id' | 'user_id' | 'deleted_at' | 'categories'>>,
  // `undefined` = 카테고리를 건드리지 않음 (updateActivity와 같은 규칙).
  // 새 일정을 만드는 분기에서는 원본의 카테고리를 그대로 물려받는다.
  categoryIds: string[] | undefined,
  editMode: 'THIS_EVENT' | 'THIS_AND_FOLLOWING' | 'ALL_EVENTS',
  originalStartTime: string
) {
  const { supabase, userId } = await requireUserId()

  const targetId = parseMasterActivityId(originalActivityId)
  const { data: originalActivity, error: fetchErr } = await supabase
    .from('activities')
    .select('*')
    .eq('id', targetId)
    .eq('user_id', userId)
    .single()

  if (fetchErr || !originalActivity) throw new Error(fetchErr?.message || 'Activity not found')

  const parentId = originalActivity.parent_activity_id || originalActivity.id
  const masterActivity = originalActivity.parent_activity_id
    ? (await supabase.from('activities').select('*').eq('id', parentId).eq('user_id', userId).maybeSingle()).data || originalActivity
    : originalActivity

  const masterIsAllDay = Boolean(masterActivity.is_all_day)
  const nextAllDay = payload.is_all_day !== undefined ? Boolean(payload.is_all_day) : masterIsAllDay

  /** 새 일정을 만들 때 쓸 카테고리. 지정되지 않았으면 원본의 것을 그대로 이어받는다. */
  const inheritCategoryIds = async (): Promise<string[]> => {
    if (categoryIds !== undefined) return categoryIds
    const { data } = await supabase
      .from('activity_category_map')
      .select('category_id')
      .eq('activity_id', parentId)
    return (data || []).map((row: any) => row.category_id)
  }

  // N11: 첫 회차에 대한 THIS_AND_FOLLOWING은 ALL_EVENTS로 자동 승격
  let effectiveMode = editMode
  if (editMode === 'THIS_AND_FOLLOWING' && masterActivity.start_time) {
    const firstKey = toOccKey(masterActivity.start_time, masterIsAllDay)
    const occKey = toOccKey(originalStartTime, masterIsAllDay)
    if (firstKey === occKey) {
      effectiveMode = 'ALL_EVENTS'
    }
  }

  const normalizedPayloadRRule =
    payload.recurrence_rule !== undefined
      ? normalizeRRuleString(payload.recurrence_rule, nextAllDay)
      : undefined

  const isPatternOrTimeChanged = () => {
    if (payload.recurrence_rule !== undefined) {
      const prevNorm = normalizeRRuleString(masterActivity.recurrence_rule, masterIsAllDay)
      if (normalizedPayloadRRule !== prevNorm) return true
    }
    if (payload.is_all_day !== undefined && payload.is_all_day !== masterIsAllDay) return true
    if (payload.start_time !== undefined) {
      if (effectiveMode === 'ALL_EVENTS') {
        const masterTime = masterActivity.start_time
        const nextTime = payload.start_time
        const masterKey = toOccKey(masterTime, masterIsAllDay)
        const clickedKey = toOccKey(originalStartTime, masterIsAllDay)
        const nextKey = toOccKey(nextTime, nextAllDay)
        // 2번째 이후 회차를 열어 제목/메모만 고친 경우(날짜만 클릭 회차)를 제외하고 시각·기간 변경 시에만 형태 변경으로 간주
        const hmFmt = (iso: string) => new Date(Date.parse(iso) + 9 * 60 * 60 * 1000).toISOString().slice(11, 16)
        const masterDur = Date.parse(masterActivity.end_time) - Date.parse(masterTime)
        const nextDur = payload.end_time ? Date.parse(payload.end_time) - Date.parse(nextTime) : masterDur
        if (!nextAllDay && (hmFmt(masterTime) !== hmFmt(nextTime) || Math.abs(masterDur - nextDur) > 1000)) {
          return true
        }
        if (nextKey !== masterKey && nextKey !== clickedKey) {
          return true
        }
      } else if (toOccKey(payload.start_time, nextAllDay) !== toOccKey(originalStartTime, masterIsAllDay)) {
        return true
      }
    }
    return false
  }

  if (effectiveMode === 'THIS_EVENT') {
    const locationSupported = await hasActivitiesLocationColumn(createAdminClient())
    const patchPayload = stripLocationIfUnsupported(
      { ...payload, recurrence_rule: null } as Record<string, unknown>,
      locationSupported
    )
    const { data: rpcId, error: rpcErr } = await supabase.rpc('recurrence_edit_occurrence', {
      p_master_or_item: targetId,
      p_occ: originalStartTime,
      p_patch: patchPayload as any,
      p_category_ids: categoryIds ?? null,
    })

    if (!rpcErr) {
      afterHybridSync(userId, 'RecurrenceEditOcc', () => resyncMasterToGoogle(userId, parentId))
      const { data: ov } = await supabase.from('activities').select('*').eq('id', rpcId).maybeSingle()
      return ov
    }

    if (!isMissingRelationError(rpcErr)) {
      throw new Error(rpcErr.message)
    }

    // RPC 미배포(P0/P1 과도기) 폴백: 기존 override가 있으면 UPDATE, 없으면 마스터 필드를 상속해 INSERT
    const startMs = Date.parse(masterActivity.start_time)
    const endMs = Date.parse(masterActivity.end_time)
    const durMs = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 3600_000
    const occIso = masterIsAllDay
      ? zonedYmdToUtcIso(toOccKey(originalStartTime, true), 'start', 'Asia/Seoul')
      : originalStartTime
    const inheritedCats = await inheritCategoryIds()

    const { data: existingSiblings } = await supabase
      .from('activities')
      .select('id, original_start_time')
      .eq('parent_activity_id', parentId)
      .eq('user_id', userId)
      .is('deleted_at', null)

    const targetOccKey = toOccKey(originalStartTime, masterIsAllDay)
    const matchedOv = (existingSiblings || []).find(
      (row) => row.original_start_time && toOccKey(row.original_start_time, masterIsAllDay) === targetOccKey
    )

    if (matchedOv) {
      return await updateActivity(matchedOv.id, { ...patchPayload, recurrence_rule: null } as any, categoryIds)
    }

    return await createActivity(
      stripLocationIfUnsupported(
        {
          title: payload.title ?? masterActivity.title,
          memo: payload.memo !== undefined ? payload.memo : masterActivity.memo,
          location: payload.location !== undefined ? payload.location : masterActivity.location ?? null,
          start_time: payload.start_time ?? occIso,
          end_time: payload.end_time ?? new Date(Date.parse(occIso) + durMs).toISOString(),
          is_all_day: payload.is_all_day ?? masterActivity.is_all_day ?? false,
          reminders: payload.reminders ?? masterActivity.reminders ?? [],
          attachments: payload.attachments ?? masterActivity.attachments ?? [],
          hex_color: payload.hex_color !== undefined ? payload.hex_color : masterActivity.hex_color,
          type: masterActivity.type || 'EVENT',
          recurrence_rule: null,
          parent_activity_id: parentId,
          original_start_time: occIso,
        },
        locationSupported
      ) as any,
      inheritedCats
    )
  }

  if (effectiveMode === 'ALL_EVENTS') {
    const updatePayload = {
      ...payload,
      ...(normalizedPayloadRRule !== undefined ? { recurrence_rule: normalizedPayloadRRule } : {}),
    }

    // 반복 형태가 바뀌면 기존 예외/EXDATE 정리 (제목/메모/색상/카테고리 수정만이면 보존)
    if (isPatternOrTimeChanged()) {
      await supabase
        .from('activities')
        .update({ deleted_at: new Date().toISOString() })
        .eq('parent_activity_id', parentId)
        .eq('user_id', userId)
        .is('deleted_at', null)

      const { error: exDelErr } = await supabase
        .from('activity_exdates')
        .delete()
        .eq('activity_id', parentId)
        .eq('user_id', userId)
      if (exDelErr && !isMissingRelationError(exDelErr)) {
        console.warn('[ALL_EVENTS] activity_exdates cleanup warn:', exDelErr.message)
      }
    }

    return await updateActivity(parentId, updatePayload, categoryIds)
  }

  // THIS_AND_FOLLOWING
  const parentRRule = masterActivity.recurrence_rule || ''
  const newParentRRule = parentRRule
    ? truncateBefore(parentRRule, originalStartTime, masterIsAllDay)
    : ''
  const nextChildRuleBase =
    normalizedPayloadRRule !== undefined
      ? normalizedPayloadRRule
      : normalizeRRuleString(parentRRule, nextAllDay)
  const adjustedNewRRule =
    nextChildRuleBase && parentRRule
      ? applyRemainingCountIfPresent(
          nextChildRuleBase,
          parentRRule,
          masterActivity.start_time,
          originalStartTime,
          nextAllDay
        )
      : nextChildRuleBase

  const locationSupported = await hasActivitiesLocationColumn(createAdminClient())
  const shapeChanged = isPatternOrTimeChanged()
  const newMasterPayload = stripLocationIfUnsupported(
    {
      ...payload,
      recurrence_rule: adjustedNewRRule ?? null,
      parent_activity_id: null,
      original_start_time: null,
    } as Record<string, unknown>,
    locationSupported
  )

  const { data: newMasterId, error: splitErr } = await supabase.rpc('recurrence_split_series', {
    p_master_or_item: targetId,
    p_occ: originalStartTime,
    p_old_rrule: newParentRRule,
    p_new_master: newMasterPayload as any,
    p_category_ids: categoryIds ?? null,
    p_shape_changed: shapeChanged,
  })

  if (!splitErr && newMasterId) {
    afterHybridSync(userId, 'RecurrenceSplit', async () => {
      await resyncMasterToGoogle(userId, parentId)
      const admin = createAdminClient()
      const { data: created } = await admin.from('activities').select('*').eq('id', newMasterId).maybeSingle()
      if (created) {
        const cats = await loadActivityCategoryObjects(userId, newMasterId)
        await syncActivityToGoogle(userId, created, cats)
      }
    })
    const { data: createdRow } = await supabase.from('activities').select('*').eq('id', newMasterId).maybeSingle()
    return createdRow
  }

  if (splitErr && !isMissingRelationError(splitErr)) {
    throw new Error(splitErr.message)
  }

  // RPC 미배포(P0/P1 과도기) 폴백: 새 마스터 생성 성공을 먼저 확인한 뒤 기존 마스터를 절단한다
  const splitStartMs = Date.parse(masterActivity.start_time)
  const splitEndMs = Date.parse(masterActivity.end_time)
  const splitDurMs =
    Number.isFinite(splitStartMs) && Number.isFinite(splitEndMs)
      ? Math.max(0, splitEndMs - splitStartMs)
      : 3600_000
  const splitOccIso = masterIsAllDay
    ? zonedYmdToUtcIso(toOccKey(originalStartTime, true), 'start', 'Asia/Seoul')
    : originalStartTime

  const createdSeries = await createActivity(
    stripLocationIfUnsupported(
      {
        title: payload.title ?? masterActivity.title,
        memo: payload.memo !== undefined ? payload.memo : masterActivity.memo,
        location: payload.location !== undefined ? payload.location : masterActivity.location ?? null,
        start_time: payload.start_time ?? splitOccIso,
        end_time: payload.end_time ?? new Date(Date.parse(splitOccIso) + splitDurMs).toISOString(),
        is_all_day: payload.is_all_day ?? masterActivity.is_all_day ?? false,
        reminders: payload.reminders ?? masterActivity.reminders ?? [],
        attachments: payload.attachments ?? masterActivity.attachments ?? [],
        hex_color: payload.hex_color !== undefined ? payload.hex_color : masterActivity.hex_color,
        type: masterActivity.type || 'EVENT',
        recurrence_rule: adjustedNewRRule ?? null,
        parent_activity_id: null,
        original_start_time: null,
      },
      locationSupported
    ) as any,
    await inheritCategoryIds()
  )

  await supabase
    .from('activities')
    .update({ recurrence_rule: newParentRRule })
    .eq('id', parentId)
    .eq('user_id', userId)

  afterHybridSync(userId, 'SplitTruncateMaster', () => resyncMasterToGoogle(userId, parentId))
  return createdSeries
}

// 반복 일정 삭제 전용 액션
export async function deleteRecurringActivity(
  originalActivityId: string,
  editMode: 'THIS_EVENT' | 'THIS_AND_FOLLOWING' | 'ALL_EVENTS',
  originalStartTime: string
) {
  const { supabase, userId } = await requireUserId()

  const targetId = parseMasterActivityId(originalActivityId)
  const { data: originalActivity } = await supabase
    .from('activities')
    .select('*')
    .eq('id', targetId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!originalActivity) return

  const parentId = originalActivity.parent_activity_id || originalActivity.id
  const masterActivity = originalActivity.parent_activity_id
    ? (await supabase.from('activities').select('*').eq('id', parentId).eq('user_id', userId).maybeSingle()).data || originalActivity
    : originalActivity
  const masterIsAllDay = Boolean(masterActivity.is_all_day)

  let effectiveMode = editMode
  if (editMode === 'THIS_AND_FOLLOWING' && masterActivity.start_time) {
    if (toOccKey(masterActivity.start_time, masterIsAllDay) === toOccKey(originalStartTime, masterIsAllDay)) {
      effectiveMode = 'ALL_EVENTS'
    }
  }

  if (effectiveMode === 'THIS_EVENT') {
    const { error: delOccErr } = await supabase.rpc('recurrence_delete_occurrence', {
      p_master_or_item: targetId,
      p_occ: originalStartTime,
    })

    if (!delOccErr) {
      afterHybridSync(userId, 'RecurrenceDeleteOcc', () => resyncMasterToGoogle(userId, parentId))
      return
    }

    if (!isMissingRelationError(delOccErr)) {
      throw new Error(delOccErr.message)
    }

    // RPC 미배포 폴백 (N12: 링크 컬럼 null 보장)
    await supabase.from('activities').insert({
      user_id: userId,
      parent_activity_id: parentId,
      original_start_time: originalStartTime,
      title: masterActivity.title,
      start_time: originalStartTime,
      end_time: originalStartTime,
      is_all_day: masterIsAllDay,
      type: 'EVENT',
      recurrence_rule: null,
      google_event_id: null,
      google_calendar_id: null,
      google_ical_uid: null,
      deleted_at: new Date().toISOString(),
    })
    afterHybridSync(userId, 'RecurrenceDeleteOccLegacy', () => resyncMasterToGoogle(userId, parentId))
  } else if (effectiveMode === 'ALL_EVENTS') {
    await deleteActivity(parentId)
  } else if (effectiveMode === 'THIS_AND_FOLLOWING') {
    const parentRRule = masterActivity.recurrence_rule || ''
    const newParentRRule = parentRRule
      ? truncateBefore(parentRRule, originalStartTime, masterIsAllDay)
      : ''

    const { error: delFolErr } = await supabase.rpc('recurrence_delete_following', {
      p_master_or_item: targetId,
      p_occ: originalStartTime,
      p_old_rrule: newParentRRule,
    })

    if (!delFolErr) {
      afterHybridSync(userId, 'RecurrenceDeleteFollowing', () => resyncMasterToGoogle(userId, parentId))
    } else if (isMissingRelationError(delFolErr)) {
      await supabase
        .from('activities')
        .update({ recurrence_rule: newParentRRule })
        .eq('id', parentId)
        .eq('user_id', userId)
      afterHybridSync(userId, 'RecurrenceDeleteFollowingLegacy', () => resyncMasterToGoogle(userId, parentId))
    } else {
      throw new Error(delFolErr.message)
    }
  }
}

// 구글 캘린더 관련 액션
export async function getGoogleCalendarListAction() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) throw new Error('Not authenticated')

  const { fetchGoogleCalendars } = await import('@/lib/google-calendar')
  return await fetchGoogleCalendars(userData.user.id)
}

export async function startGoogleSyncAction(calendarId?: string, calendarName?: string) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) throw new Error('Not authenticated')
  
  if (calendarId && calendarName) {
    await supabase.from('users').update({
      google_sync_calendar_id: calendarId,
      google_sync_calendar_name: calendarName
    }).eq('id', userData.user.id)
  } else {
    // 간편 동기화의 경우 명시적으로 null 처리하여 Calentask 캘린더 생성 유도
    await supabase.from('users').update({
      google_sync_calendar_id: null,
      google_sync_calendar_name: null
    }).eq('id', userData.user.id)
  }

  // Watch API 활성화: 구글 캘린더 변경사항 실시간 수신 설정
  try {
    const { watchGoogleCalendar } = await import('@/lib/google-calendar')
    await watchGoogleCalendar(userData.user.id)
  } catch (watchError) {
    console.error('Failed to set up Google Calendar watch:', watchError)
    // Watch 실패해도 동기화 자체는 계속 진행
  }

  return { success: true }
}

export async function forceSyncNowAction() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) throw new Error('Not authenticated')

  // Pull (구글 변경점 가져오기) 작업
  try {
    const { watchGoogleCalendar } = await import('@/lib/google-calendar')

    // watchGoogleCalendar는 멱등하다: 누락/만료 임박 채널(기본+모든 그룹 매핑 캘린더)만
    // 재구독하고, 마지막에 pull 동기화(handleGoogleCalendarSync)까지 수행한다.
    // 따라서 "지금 동기화" 버튼 한 번으로 매핑 캘린더 watch 누락도 즉시 복구된다.
    await watchGoogleCalendar(userData.user.id)
  } catch (error) {
    console.error('Failed to handle google calendar pull sync:', error)
  }

  return { success: true }
}

export async function verifyGoogleTokenAction() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) return { valid: false, reason: 'unauthenticated' }

  try {
    const { createAdminClient } = await import('@/lib/supabase/server')
    const { getGoogleAuthClient } = await import('@/lib/google-calendar')
    const { google } = await import('googleapis')
    
    const adminClient = createAdminClient()
    const auth = await getGoogleAuthClient(userData.user.id, adminClient)
    
    if (!auth) {
      return { valid: false, reason: 'missing_token' }
    }

    const calendar = google.calendar({ version: 'v3', auth })
    // 가벼운 API 호출로 토큰 유효성 검증
    await calendar.calendarList.list({ maxResults: 1 })

    return { valid: true }
  } catch (error: any) {
    console.error('verifyGoogleTokenAction error:', error.message)

    // D5: 토큰이 폐기되었더라도 사용자 설정/캘린더 매핑은 절대 지우지 않는다(재연결 후 복구 보장).
    if (error.message?.includes('invalid_grant') || error.message?.includes('invalid credentials')) {
      try {
        const adminClient = createAdminClient()
        await adminClient
          .from('users')
          .update({
            google_refresh_token: null,
            google_channel_id: null,
            google_resource_id: null,
            google_sync_token: null,
          })
          .eq('id', userData.user.id)

        if (isSyncV2Enabled()) {
          const { error: v2Err } = await adminClient
            .from('calendar_connections')
            .update({ status: 'needs_reauth', last_error: error.message })
            .eq('user_id', userData.user.id)
            .eq('provider', 'google')
          if (v2Err && !isMissingRelationError(v2Err)) {
            console.warn('[verifyGoogleTokenAction] v2 mark needs_reauth failed:', v2Err.message)
          }
        }
      } catch (e) {
        console.warn('[verifyGoogleTokenAction] safe revoke mark warning:', e)
      }

      return { valid: false, reason: 'revoked' }
    }

    return { valid: true, reason: 'transient_error' }
  }
}

export async function forceSyncActivityAction(activityId: string) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) throw new Error('Not authenticated')

  // 활동 상세 정보 조회
  const { data: activity, error } = await supabase
    .from('activities')
    .select(`
      *,
      activity_category_map(
        categories(id, name, hex_color)
      )
    `)
    .eq('id', activityId)
    .eq('user_id', userData.user.id)
    .single()

  if (error || !activity) throw new Error('Activity not found')

  const categories = activity.activity_category_map
    ?.map((m: any) => m.categories)
    .filter(Boolean) || []

  try {
    const { syncActivityToGoogle } = await import('@/lib/google-calendar')
    // 사용자가 명시적으로 누른 '다시 보내기'다. 내용이 그대로여도 구글이 변경으로
    // 인식하도록 강제해야 네이버 등 외부 캘린더가 이 일정을 다시 가져간다.
    await syncActivityToGoogle(userData.user.id, activity, categories, { force: true })
    return { success: true }
  } catch (e: any) {
    console.error('Manual Sync Error:', e)
    return { success: false, error: e.message }
  }
}

export async function getGoogleSyncSettingsAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data, error } = await supabase
    .from('users')
    .select('google_sync_settings')
    .eq('id', user.id)
    .single()

  if (error) throw error
  return data.google_sync_settings || {}
}

export async function updateGoogleSyncSettingsAction(settings: any) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { error } = await supabase
    .from('users')
    .update({ google_sync_settings: settings })
    .eq('id', user.id)

  if (error) throw error

  // 그룹 매핑이 변경되면 새로 매핑된 구글 캘린더에도 watch 채널을 등록해야
  // 해당 캘린더에서의 추가/수정이 Calentask로 실시간 역방향 동기화됩니다.
  // 동기화가 활성 상태일 때만(연동/동기화 캘린더 존재) 재등록합니다.
  try {
    const { createAdminClient } = await import('@/lib/supabase/server')
    const adminClient = createAdminClient()
    const { data: userRow } = await adminClient
      .from('users')
      .select('is_google_linked, google_sync_calendar_id, google_refresh_token')
      .eq('id', user.id)
      .single()

    if (userRow?.google_refresh_token && (userRow?.is_google_linked || userRow?.google_sync_calendar_id)) {
      const { watchGoogleCalendar } = await import('@/lib/google-calendar')
      await watchGoogleCalendar(user.id)
    }
  } catch (watchErr) {
    console.error('Failed to re-register watch after settings update:', watchErr)
    // watch 재등록 실패해도 설정 저장 자체는 성공 처리
  }

  return { success: true }
}

export async function clearGoogleSyncDataAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { clearSyncedActivitiesFromGoogle } = await import('@/lib/google-calendar')
  const result = await clearSyncedActivitiesFromGoogle(user.id)
  
  if (!result?.success) {
    throw new Error(result?.error || 'Failed to clear sync data')
  }
  
  return result
}

/**
 * 구글 캘린더에 흩어진 **중복 사본**을 실제로 지운다.
 *
 * 자동 동기화 경로는 절대 삭제하지 않는다(삭제와 재생성 사이의 공백을 네이버 같은
 * 외부 미러가 그대로 복제해 일정이 사라지기 때문). 그래서 삭제는 사용자가 이 버튼을
 * 눌렀을 때만, 그것도 상한 안에서만 수행한다.
 */
export async function reconcileGoogleDuplicatesAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { reconcileGoogleDuplicates } = await import('@/lib/google-calendar')
  return await reconcileGoogleDuplicates(user.id, { allowDelete: true })
}

export async function createGoogleCalendarAction(name: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { createGoogleCalendar } = await import('@/lib/google-calendar')
  const result = await createGoogleCalendar(user.id, name)

  if (!result) throw new Error('Failed to create Google Calendar')
  return result
}

export async function updateGoogleCalendarMetaAction(calendarId: string, summary?: string, backgroundColor?: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { updateGoogleCalendarMeta } = await import('@/lib/google-calendar')
  const result = await updateGoogleCalendarMeta(user.id, calendarId, summary, backgroundColor)
  
  if (!result) throw new Error('Failed to update Google Calendar meta')
  return { success: true }
}

export async function deleteGoogleCalendarAction(calendarId: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { deleteGoogleCalendar } = await import('@/lib/google-calendar')
  const result = await deleteGoogleCalendar(user.id, calendarId)
  
  if (!result) throw new Error('Failed to delete Google Calendar')
  return { success: true }
}

export async function migrateActivitiesBetweenCalendarsAction(categoryId: string, oldCalendarId: string, newCalendarId: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { migrateCategoryActivitiesToCalendar } = await import('@/lib/google-calendar')
  const result = await migrateCategoryActivitiesToCalendar(user.id, categoryId, oldCalendarId, newCalendarId)
  
  if (!result?.success) throw new Error('Failed to migrate activities')
  return result
}

export async function getSyncHistoryAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data, error } = await supabase
    .from('sync_history')
    .select('*')
    .eq('user_id', user.id)
    .order('synced_at', { ascending: false })
    .limit(500) // 500개 제한

  if (error) throw error
  return data
}

export async function clearSyncHistoryAction(ids?: string[]) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  let query = supabase.from('sync_history').delete().eq('user_id', user.id)
  if (ids && ids.length > 0) {
    query = query.in('id', ids)
  }

  const { error } = await query
  if (error) throw error
  return { success: true }
}

export async function cleanupSyncHistoryAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const sixMonthsAgo = new Date()
  sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180)

  const { error } = await supabase
    .from('sync_history')
    .delete()
    .eq('user_id', user.id)
    .lt('synced_at', sixMonthsAgo.toISOString())

  if (error) throw error
  return { success: true }
}

export async function deleteGoogleEventAction(activityId: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { deleteActivityFromGoogle } = await import('@/lib/google-calendar')
  await deleteActivityFromGoogle(user.id, activityId)
  return { success: true }
}

export async function unlinkGoogleEventAction(activityId: string) {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { error } = await supabase
    .from('activities')
    .update({ google_event_id: null })
    .eq('id', activityId)
    .eq('user_id', user.id)

  if (error) throw error
  return { success: true }
}

export async function getSyncedActivitiesTreeAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  // 1. Fetch user settings
  const { data: userData } = await supabase
    .from('users')
    .select('google_sync_calendar_id, google_sync_calendar_name, google_sync_settings')
    .eq('id', user.id)
    .single()

  if (!userData) throw new Error('User not found')

  const defaultCalId = userData.google_sync_calendar_id || 'primary'
  const defaultCalName = userData.google_sync_calendar_name || '기본 캘린더'
  const settings = userData.google_sync_settings || {}
  const groupMapping = settings.groupMapping || {}

  // 2. Fetch categories (2.D-1: color -> hex_color)
  const { data: categoriesData } = await supabase
    .from('categories')
    .select('id, name, hex_color')
    .eq('user_id', user.id)

  const categoryMap = new Map()
  if (categoriesData) {
    categoriesData.forEach(c => categoryMap.set(c.id, c))
  }

  // 3. Fetch activities with google_event_id NOT NULL and their category mappings
  const { data: activitiesData, error } = await supabase
    .from('activities')
    .select(`
      id, title, start_time, google_event_id,
      activity_category_map ( category_id )
    `)
    .eq('user_id', user.id)
    .not('google_event_id', 'is', null)
    .is('deleted_at', null)

  if (error) throw error

  // 4. Build Tree
  const tree: any = {}

  for (const act of (activitiesData || [])) {
    let catId = 'uncategorized'
    if (act.activity_category_map && act.activity_category_map.length > 0) {
      catId = act.activity_category_map[0].category_id
    }

    const calId = groupMapping[catId] || defaultCalId
    
    if (!tree[calId]) {
      // Find calendar name if possible (we don't have full calendar list here, so we use placeholder or default)
      // Ideally, we'd fetch calendar list, but for now we use default if it's the default cal.
      const calName = calId === defaultCalId ? defaultCalName : (calId.split('@')[0] || calId)
      tree[calId] = {
        calendarName: calName,
        calendarColor: '#2e8b6e', // Default color, can be mapped if stored
        categories: {}
      }
    }

    if (!tree[calId].categories[catId]) {
      const catInfo = categoryMap.get(catId)
      tree[calId].categories[catId] = {
        categoryName: catInfo ? catInfo.name : '미분류',
        activities: []
      }
    }

    tree[calId].categories[catId].activities.push({
      id: act.id,
      title: act.title,
      startTime: act.start_time,
      googleEventId: act.google_event_id
    })
  }

  return tree
}

export async function getCleanedSyncTimelineAction() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data, error } = await supabase
    .from('sync_history')
    .select('*')
    .eq('user_id', user.id)
    .order('synced_at', { ascending: false })
    .limit(200)

  if (error) throw error

  // 정제 로직
  return (data || []).map(log => {
    let title = log.activity_title || '동기화 이벤트'
    let icon = 'refresh'
    let type = 'UPDATE'
    let isError = log.action === 'ERROR' || log.action === 'FAILED'
    let message = log.error_message || ''

    if (log.action === 'BATCH_SYNC') {
      icon = 'sparkles'
      type = 'BATCH'
      title = '일괄 동기화 완료'
      const match = (log.activity_title || '').match(/(\d+)건 생성, (\d+)건 업데이트, (\d+)건 실패/)
      if (match) {
        const [_, created, updated, failed] = match
        message = `총 ${parseInt(created) + parseInt(updated)}건 정상 처리됨`
        if (parseInt(failed) > 0) {
          message += ` (${failed}건 실패)`
          isError = true
        }
      } else {
        message = log.activity_title
      }
    } else if (log.action === 'CREATED') {
      icon = 'plus'
      type = 'CREATE'
      title = `새로운 연동: ${log.activity_title}`
    } else if (log.action === 'DELETED') {
      icon = 'trash'
      type = 'DELETE'
      title = `연동 해제: ${log.activity_title}`
    } else if (isError) {
      icon = 'alert'
      title = `연동 실패: ${log.activity_title || '알 수 없는 오류'}`
    }

    return {
      id: log.id,
      syncedAt: log.synced_at,
      icon,
      type,
      title,
      message,
      isError,
      rawAction: log.action
    }
  })
}


// 분류 대기 중인 일정 가져오기 (루트 EVENT만, Google + Naver 외부 유입 포함)
export async function getPendingActivities() {
  const { supabase, userId } = await requireUserId()

  const pendingMeta = new Map<string, { sourceProvider?: 'google' | 'naver_caldav'; sourceCalendarName?: string; isReadOnly?: boolean }>()

  if (isSyncV2Enabled()) {
    const [linksRes, calsRes] = await Promise.all([
      supabase
        .from('calendar_event_links')
        .select('activity_id, connection_id, remote_calendar_key, read_only, calendar_connections!inner(provider)')
        .eq('user_id', userId)
        .eq('is_origin', true)
        .neq('sync_state', 'detached')
        .neq('sync_state', 'remote_deleted'),
      supabase
        .from('calendar_calendars')
        .select('connection_id, remote_key, display_name')
        .eq('user_id', userId),
    ])

    if (!linksRes.error && linksRes.data) {
      const calNameMap = new Map<string, string>()
      for (const c of calsRes.data || []) {
        calNameMap.set(`${c.connection_id}:${c.remote_key}`, c.display_name || c.remote_key)
      }
      for (const row of linksRes.data as any[]) {
        const provider = row.calendar_connections?.provider as 'google' | 'naver_caldav' | undefined
        if (!pendingMeta.has(row.activity_id)) {
          pendingMeta.set(row.activity_id, {
            sourceProvider: provider,
            sourceCalendarName: row.remote_calendar_key
              ? calNameMap.get(`${row.connection_id}:${row.remote_calendar_key}`) || row.remote_calendar_key
              : undefined,
            isReadOnly: Boolean(row.read_only),
          })
        }
      }
    } else if (linksRes.error && !isMissingRelationError(linksRes.error)) {
      console.warn('[getPendingActivities] v2 links warn:', linksRes.error.message)
    }
  }

  const locationSupported = await hasActivitiesLocationColumn(createAdminClient())
  const selectCols = locationSupported
    ? `
      id, title, start_time, end_time, is_all_day, memo, location, type, google_event_id,
      reminders, hex_color, recurrence_rule, attachments, template_id,
      activity_category_map(category_id)
    `
    : `
      id, title, start_time, end_time, is_all_day, memo, type, google_event_id,
      reminders, hex_color, recurrence_rule, attachments, template_id,
      activity_category_map(category_id)
    `

  const originIds = [...pendingMeta.keys()]
  const rows: any[] = []
  const pageSize = 1000

  for (let offset = 0; offset < 5000; offset += pageSize) {
    let query = supabase
      .from('activities')
      .select(selectCols)
      .eq('user_id', userId)
      .is('parent_activity_id', null)
      .is('deleted_at', null)
      .or('type.eq.EVENT,type.is.null')
      .order('start_time', { ascending: true })
      .range(offset, offset + pageSize - 1)

    if (originIds.length === 0) {
      query = query.not('google_event_id', 'is', null)
    }

    const { data, error } = await query
    if (error) throw new Error(error.message)
    const batch = (data || []) as any[]
    rows.push(...batch)
    if (batch.length < pageSize) break
  }

  // 카테고리가 없는 외부 유입 루트 일정만 필터링 (google_event_id 또는 v2 is_origin 링크 보유)
  const pending = rows
    .filter((item: any) => {
      if (item.activity_category_map && item.activity_category_map.length > 0) return false
      return Boolean(item.google_event_id) || pendingMeta.has(item.id)
    })
    .map((item: any) => {
      const meta = pendingMeta.get(item.id)
      return {
        ...item,
        sourceProvider: meta?.sourceProvider || (item.google_event_id ? 'google' : undefined),
        sourceCalendarName: meta?.sourceCalendarName,
        isReadOnly: meta?.isReadOnly,
      }
    })

  return pending as unknown as Activity[]
}

// 분류 대기 중인 일정에 카테고리 할당하기
export async function assignCategoryToPendingActivity(activityId: string, categoryId: string) {
  const { supabase, userId } = await requireUserId()

  const { error: mappingError } = await supabase
    .from('activity_category_map')
    .insert({ activity_id: activityId, category_id: categoryId })

  if (mappingError) throw new Error(mappingError.message)

  afterHybridSync(userId, 'AssignCategory', async () => {
    const admin = createAdminClient()
    const { data: activity } = await admin.from('activities').select('*').eq('id', activityId).eq('user_id', userId).maybeSingle()
    if (!activity) return
    const cats = await loadActivityCategoryObjects(userId, activityId)
    await syncActivityToGoogle(userId, activity, cats)
  })

  return true
}


