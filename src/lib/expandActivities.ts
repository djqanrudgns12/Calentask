import type { Activity } from '@/app/actions/calendar'
import { expandOccurrencesKst } from '@/lib/sync/rrule'
import { toOccKey, type OccKey } from '@/lib/sync/occKey'

export interface ActivityExdateRow {
  activity_id: string
  original_start_time: string
}

function pickContentTimestamp(act: Activity): number {
  const row = act as Activity & { content_updated_at?: string | null; updated_at?: string | null }
  const ts = Date.parse(row.content_updated_at || row.updated_at || '')
  return Number.isFinite(ts) ? ts : 0
}

/**
 * 요청 범위 안에서 반복 마스터와 예외·EXDATE를 실제 캘린더 인스턴스로 전개한다.
 * - KST(+09:00) 부동 시각 전개 (월초/월말 00:00~08:59 경계 포함)
 * - `activity_exdates ∪ 삭제된 자식` 합집합 제외 (EXDATE가 override를 이긴다)
 * - 종일 일정은 KST 날짜(`OccKey`) 기준으로 예외/EXDATE를 매칭한다
 * - 부모가 조회 집합에 없는 고아 자식은 단독 일정으로 그리지 않는다
 */
export function expandActivities(
  activities: Activity[],
  startDate: string,
  endDate: string,
  exdateRows: ActivityExdateRow[] = []
): Activity[] {
  const expandedActivities: Activity[] = []
  const exceptionsByParentKey = new Map<string, Map<OccKey, Activity>>()
  const exdatesByParentKey = new Map<string, Set<OccKey>>()
  const activeMasterIds = new Set<string>()
  const masterAllDayById = new Map<string, boolean>()
  const addedExceptionIds = new Set<string>()

  const rangeStart = new Date(startDate)
  const rangeEnd = new Date(endDate)

  // 1) 마스터 목록 등록(고아 자식 판별 & 종일 여부 확인) & 마스터에 첨부된 exdate_times 적재
  const addExdateKey = (masterId: string, isoOrDate: string, isAllDay: boolean) => {
    const key = toOccKey(isoOrDate, isAllDay)
    let set = exdatesByParentKey.get(masterId)
    if (!set) {
      set = new Set<OccKey>()
      exdatesByParentKey.set(masterId, set)
    }
    set.add(key)
  }

  for (const activity of activities) {
    if (!activity.parent_activity_id) {
      if (activity.recurrence_rule && !activity.deleted_at) {
        activeMasterIds.add(activity.id)
      }
      const isAllDay = Boolean(activity.is_all_day)
      masterAllDayById.set(activity.id, isAllDay)
      if (Array.isArray(activity.exdate_times)) {
        for (const exIso of activity.exdate_times) {
          addExdateKey(activity.id, exIso, isAllDay)
        }
      }
    }
  }

  // 2) 별도 전달된 EXDATE 테이블 행 적재 (최우선 제외)
  for (const row of exdateRows) {
    const isAllDay = masterAllDayById.get(row.activity_id) ?? false
    addExdateKey(row.activity_id, row.original_start_time, isAllDay)
  }

  // 3) 자식 override 및 레거시 삭제 마커 적재
  for (const activity of activities) {
    if (!activity.parent_activity_id || !activity.original_start_time) continue
    const masterId = activity.parent_activity_id
    const isAllDay = masterAllDayById.get(masterId) ?? Boolean(activity.is_all_day)
    const key = toOccKey(activity.original_start_time, isAllDay)

    if (activity.deleted_at) {
      // 레거시 삭제 마커는 P5 전까지 합집합 EXDATE로 취급한다.
      let set = exdatesByParentKey.get(masterId)
      if (!set) {
        set = new Set<OccKey>()
        exdatesByParentKey.set(masterId, set)
      }
      set.add(key)
      continue
    }

    let map = exceptionsByParentKey.get(masterId)
    if (!map) {
      map = new Map<OccKey, Activity>()
      exceptionsByParentKey.set(masterId, map)
    }
    const existing = map.get(key)
    if (!existing || pickContentTimestamp(activity) >= pickContentTimestamp(existing)) {
      map.set(key, activity)
    }
  }

  // 4) 마스터 전개
  for (const activity of activities) {
    if (activity.parent_activity_id) continue

    if (!activity.recurrence_rule) {
      expandedActivities.push(activity)
      continue
    }

    try {
      const startsAt = new Date(activity.start_time)
      const durationMs = new Date(activity.end_time).getTime() - startsAt.getTime()
      const occurrences = expandOccurrencesKst(
        activity.start_time,
        activity.recurrence_rule,
        rangeStart,
        rangeEnd
      )

      const isAllDay = Boolean(activity.is_all_day)
      const exSet = exdatesByParentKey.get(activity.id)
      const ovMap = exceptionsByParentKey.get(activity.id)

      for (const occurrence of occurrences) {
        const occIso = occurrence.toISOString()
        const key = toOccKey(occIso, isAllDay)

        // EXDATE가 활성 override를 항상 이긴다
        if (exSet?.has(key)) {
          const shadowed = ovMap?.get(key)
          if (shadowed) addedExceptionIds.add(shadowed.id)
          continue
        }

        const exception = ovMap?.get(key)
        if (exception) {
          addedExceptionIds.add(exception.id)
          if (!exception.deleted_at) expandedActivities.push(exception)
          continue
        }

        expandedActivities.push({
          ...activity,
          id: `${activity.id}_${occurrence.getTime()}`,
          start_time: occIso,
          end_time: new Date(occurrence.getTime() + durationMs).toISOString(),
          original_start_time: occIso,
        })
      }
    } catch (error) {
      console.error('Failed to parse rrule for activity:', activity.id, error)
      expandedActivities.push(activity)
    }
  }

  // 5) 날짜가 범위 밖에서 안쪽으로 옮겨진 예외 포함(단 부모 마스터가 살아있는 활성 반복일 때만 — 고아 숨김)
  for (const activity of activities) {
    if (!activity.parent_activity_id) continue
    if (activity.deleted_at) continue
    if (addedExceptionIds.has(activity.id)) continue
    if (!activeMasterIds.has(activity.parent_activity_id)) continue

    const isAllDay = masterAllDayById.get(activity.parent_activity_id) ?? Boolean(activity.is_all_day)
    if (activity.original_start_time) {
      const key = toOccKey(activity.original_start_time, isAllDay)
      if (exdatesByParentKey.get(activity.parent_activity_id)?.has(key)) continue
    }

    expandedActivities.push(activity)
  }

  return expandedActivities
}
