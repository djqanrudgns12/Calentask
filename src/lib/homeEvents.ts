import type { Activity } from '@/app/actions/calendar'

/**
 * 홈 대시보드의 기간별 일정 목록을 필터링하고 시작 시각 오름차순으로 정렬한다.
 * - 날짜 문자열 파싱은 항목마다 한 번씩만 수행한다.
 * - 자정(00:00) 종료 종일 일정은 다음 날로 넘어오지 않게 `endMs > rangeStartMs`로 판정하고,
 *   시작과 끝이 같은 0분 마감 일정만 `startMs >= rangeStartMs`를 허용한다.
 */
export function filterAndSortHomeEvents(
  activities: Activity[] | undefined,
  anniversaries: unknown[] | undefined,
  agendaEvents: Activity[],
  rangeStartIso: string,
  rangeEndIso: string,
): Activity[] {
  const rangeStartMs = Date.parse(rangeStartIso)
  const rangeEndMs = Date.parse(rangeEndIso)
  if (!Number.isFinite(rangeStartMs) || !Number.isFinite(rangeEndMs)) {
    return []
  }

  const combined = [
    ...(activities || []),
    ...((anniversaries || []) as Activity[]),
    ...agendaEvents,
  ]

  const matched: Array<{ event: Activity; startMs: number }> = []
  for (const event of combined) {
    const startMs = Date.parse(event.start_time)
    if (!Number.isFinite(startMs) || startMs > rangeEndMs) continue

    const parsedEndMs = event.end_time ? Date.parse(event.end_time) : startMs
    const endMs = Number.isFinite(parsedEndMs) ? parsedEndMs : startMs

    const overlaps = endMs === startMs ? startMs >= rangeStartMs : endMs > rangeStartMs
    if (overlaps) {
      matched.push({ event, startMs })
    }
  }

  matched.sort((a, b) => a.startMs - b.startMs)
  return matched.map((entry) => entry.event)
}
