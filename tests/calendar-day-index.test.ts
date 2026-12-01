import assert from 'node:assert/strict'
import test from 'node:test'
import { eachDayOfInterval, format } from 'date-fns'
import type { Activity } from '@/app/actions/calendar'
import { fastDateKey, indexEventsByDay, isEventOnDay } from '@/lib/calendarUtils'

function makeEvent(id: string, start: string, end: string): Activity {
  return {
    id,
    user_id: 'u1',
    title: `일정-${id}`,
    start_time: start,
    end_time: end,
    is_all_day: false,
    memo: null,
    type: 'EVENT',
    hex_color: '#4f46e5',
    template_id: null,
    deleted_at: null,
    categories: [],
    attachments: [],
    reminders: [],
    recurrence_rule: null,
    parent_activity_id: null,
    original_start_time: null,
  }
}

test('fastDateKey는 date-fns format(d, yyyy-MM-dd)와 항상 일치한다', () => {
  const samples = [
    new Date(2025, 0, 1),
    new Date(2025, 8, 9),
    new Date(2025, 9, 10),
    new Date(2025, 11, 31, 23, 59, 59, 999),
    new Date(2024, 1, 29),
  ]
  for (const d of samples) {
    assert.equal(fastDateKey(d), format(d, 'yyyy-MM-dd'))
  }
})

test('indexEventsByDay는 자정 종료, 0분 일정, 역전 시간, NaN, 장기 일정 클램핑에서 isEventOnDay와 완전히 일치한다', () => {
  const rangeStart = new Date(2025, 2, 1) // 2025-03-01 (DST 전환 2025-03-09 포함)
  const rangeEnd = new Date(2025, 2, 31)
  const days = eachDayOfInterval({ start: rangeStart, end: rangeEnd })

  const events: Activity[] = [
    // 1. 자정 종료 (다음 날 이월 금지)
    makeEvent(
      'midnight-end',
      new Date(2025, 2, 5, 0, 0, 0, 0).toISOString(),
      new Date(2025, 2, 6, 0, 0, 0, 0).toISOString(),
    ),
    // 2. 00:00:00.001 종료 (다음 날 포함)
    makeEvent(
      'midnight-plus-1ms',
      new Date(2025, 2, 7, 10, 0, 0, 0).toISOString(),
      new Date(2025, 2, 8, 0, 0, 0, 1).toISOString(),
    ),
    // 3. 자정 0분 일정 (0일)
    makeEvent(
      'zero-at-midnight',
      new Date(2025, 2, 10, 0, 0, 0, 0).toISOString(),
      new Date(2025, 2, 10, 0, 0, 0, 0).toISOString(),
    ),
    // 4. 비자정 0분 일정 (당일 포함)
    makeEvent(
      'zero-midday',
      new Date(2025, 2, 10, 12, 0, 0, 0).toISOString(),
      new Date(2025, 2, 10, 12, 0, 0, 0).toISOString(),
    ),
    // 5. 같은 날 역전 (15:00 -> 14:00, 당일 포함)
    makeEvent(
      'same-day-reversed',
      new Date(2025, 2, 12, 15, 0, 0, 0).toISOString(),
      new Date(2025, 2, 12, 14, 0, 0, 0).toISOString(),
    ),
    // 6. 같은 날 end=00:00 역전 (0일)
    makeEvent(
      'same-day-reversed-midnight',
      new Date(2025, 2, 13, 15, 0, 0, 0).toISOString(),
      new Date(2025, 2, 13, 0, 0, 0, 0).toISOString(),
    ),
    // 7. 다른 날 역전 (0일)
    makeEvent(
      'cross-day-reversed',
      new Date(2025, 2, 15, 10, 0, 0, 0).toISOString(),
      new Date(2025, 2, 14, 18, 0, 0, 0).toISOString(),
    ),
    // 8. 잘못된 날짜 (NaN)
    makeEvent('bad-date', 'not-a-date', new Date(2025, 2, 16, 10, 0).toISOString()),
    // 9. 범위 밖 100년 장기 일정 (그리드 범위로 클램핑 + DST 2025-03-09 관통)
    makeEvent(
      'century-span',
      new Date(1990, 0, 1, 0, 0, 0, 0).toISOString(),
      new Date(2090, 0, 1, 0, 0, 0, 0).toISOString(),
    ),
    // 10. DST 전환 직후 종일 일정
    makeEvent(
      'dst-span',
      new Date(2025, 2, 8, 9, 0, 0, 0).toISOString(),
      new Date(2025, 2, 11, 0, 0, 0, 0).toISOString(),
    ),
  ]

  const indexed = indexEventsByDay(events, rangeStart, rangeEnd)
  for (const day of days) {
    const key = fastDateKey(day)
    const gotIds = (indexed.get(key) ?? []).map(e => e.id)
    const expectedIds = events.filter(e => isEventOnDay(e, day)).map(e => e.id)
    assert.deepEqual(gotIds, expectedIds, `불일치 날짜: ${key}`)
  }
})

test('시드 고정 무작위 200건 일정에 대해 연말·연초 및 DST 구간에서 isEventOnDay와 100% 일치한다', () => {
  // LCG PRNG for deterministic fuzzing across timezones
  let seed = 42
  const nextInt = (max: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed % max
  }

  const baseMs = Date.UTC(2025, 10, 1) // 2025-11-01 ~ 2026-01-20 (America/New_York fall-back DST + 연도 경계 포함)
  const events: Activity[] = []
  for (let i = 0; i < 200; i++) {
    const offsetHours = nextInt(24 * 90)
    const durationMode = nextInt(5)
    const startMs = baseMs + offsetHours * 3600 * 1000
    let endMs = startMs
    if (durationMode === 0) endMs = startMs // 0분
    else if (durationMode === 1) endMs = startMs + nextInt(10) * 86400 * 1000 // 정확히 N일 뒤 (자정 여부 랜덤)
    else if (durationMode === 2) endMs = startMs + (nextInt(72) + 1) * 3600 * 1000
    else if (durationMode === 3) endMs = startMs - nextInt(48) * 3600 * 1000 // 역전 일정 포함
    else endMs = startMs + nextInt(30) * 60 * 1000
    events.push(makeEvent(`fuzz-${i}`, new Date(startMs).toISOString(), new Date(endMs).toISOString()))
  }

  const rangeStart = new Date(2025, 10, 1)
  const rangeEnd = new Date(2026, 0, 20)
  const indexed = indexEventsByDay(events, rangeStart, rangeEnd)
  for (const day of eachDayOfInterval({ start: rangeStart, end: rangeEnd })) {
    const key = fastDateKey(day)
    const gotIds = (indexed.get(key) ?? []).map(e => e.id)
    const expectedIds = events.filter(e => isEventOnDay(e, day)).map(e => e.id)
    assert.deepEqual(gotIds, expectedIds, `퍼징 불일치: ${key}`)
  }
})
