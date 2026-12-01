import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseMasterActivityId,
  truncateBefore,
  applyRemainingCountIfPresent,
  expandOccurrencesKst,
  isSimpleRRule,
  describeRRuleKo,
} from '@/lib/sync/rrule'
import { expandActivities } from '@/lib/expandActivities'
import { parseIcsBundle } from '@/lib/caldav/icsCore'
import type { Activity } from '@/app/actions/calendar'

function makeActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    user_id: 'user-1',
    title: '반복 회의',
    start_time: '2026-08-01T00:00:00+09:00',
    end_time: '2026-08-01T01:00:00+09:00',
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
    ...overrides,
  }
}

test('parseMasterActivityId는 합성 인스턴스 ID에서 마스터 UUID만 정확히 파싱한다', () => {
  const uuid = '12345678-90ab-4cde-8123-abcdef012345'
  assert.equal(parseMasterActivityId(`${uuid}_1780000000000`), uuid)
  assert.equal(parseMasterActivityId(uuid), uuid)
})

test('truncateBefore는 COUNT를 제거하고 종일/시간별 정확한 UNTIL을 산출하며 남은 COUNT를 계산한다', () => {
  // 종일 일정: 2026-09-14 회차부터 분할 → 기존 UNTIL은 KST 전날 20260913
  const allDayTruncated = truncateBefore(
    'FREQ=WEEKLY;COUNT=5;BYDAY=MO',
    '2026-09-13T15:00:00.000Z', // 2026-09-14 00:00 KST
    true
  )
  assert.equal(/COUNT=/i.test(allDayTruncated), false)
  assert.match(allDayTruncated, /UNTIL=20260913(?:$|;)/)

  // 시간 일정: 2026-09-14T01:00:00Z 직전(-1초)까지 자름
  const timedTruncated = truncateBefore(
    'FREQ=WEEKLY;COUNT=5;BYDAY=MO',
    '2026-09-14T01:00:00.000Z',
    false
  )
  assert.equal(/COUNT=/i.test(timedTruncated), false)
  assert.match(timedTruncated, /UNTIL=20260914T005959Z/)

  // 9/7, 9/14, 9/21, 9/28, 10/5 (COUNT=5)에서 9/21 분할 → 남은 횟수 3
  const remaining = applyRemainingCountIfPresent(
    'FREQ=WEEKLY;COUNT=5;BYDAY=MO',
    'FREQ=WEEKLY;COUNT=5;BYDAY=MO',
    '2026-09-07T01:00:00.000Z',
    '2026-09-21T01:00:00.000Z',
    false
  )
  assert.match(remaining, /COUNT=3/)
})

test('KST 월초(00:00~08:59)·월말(15:00~23:59) 경계에서도 반복 회차가 누락되지 않는다', () => {
  // 2026-08-01 00:30 KST (= 2026-07-31T15:30:00Z), 2026-08-31 23:30 KST (= 2026-08-31T14:30:00Z)
  const rangeStart = new Date('2026-07-31T15:00:00.000Z') // 8월 1일 00:00 KST
  const rangeEnd = new Date('2026-08-31T14:59:59.999Z')   // 8월 31일 23:59:59 KST

  const earlyMorning = expandOccurrencesKst(
    '2026-07-31T15:30:00.000Z',
    'FREQ=DAILY',
    rangeStart,
    rangeEnd
  )
  assert.equal(earlyMorning.length, 31)
  assert.equal(earlyMorning[0].toISOString(), '2026-07-31T15:30:00.000Z')
  assert.equal(earlyMorning[30].toISOString(), '2026-08-30T15:30:00.000Z')

  const lateNight = expandOccurrencesKst(
    '2026-08-01T14:30:00.000Z',
    'FREQ=DAILY',
    rangeStart,
    rangeEnd
  )
  assert.equal(lateNight.length, 31)
  assert.equal(lateNight[30].toISOString(), '2026-08-31T14:30:00.000Z')
})

test('expandActivities는 EXDATE가 override를 이기며, 종일 OccKey 매칭 및 고아 자식 숨김을 지킨다', () => {
  const masterId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
  const master = makeActivity({
    id: masterId,
    title: '종일 주간 일정',
    start_time: '2026-08-02T15:00:00.000Z', // 2026-08-03 KST
    end_time: '2026-08-03T14:59:59.000Z',
    is_all_day: true,
    recurrence_rule: 'FREQ=WEEKLY;UNTIL=20260824',
  })

  // 8/10은 override로 수정, 8/17은 exdate + 중복 override 동시 존재 시 exdate 승리
  const override10 = makeActivity({
    id: 'ov-10',
    title: '8/10 개별 수정',
    parent_activity_id: masterId,
    original_start_time: '2026-08-09T15:00:00.000Z', // KST 2026-08-10
    start_time: '2026-08-09T15:00:00.000Z',
    end_time: '2026-08-10T14:59:59.000Z',
    is_all_day: true,
  })
  const staleOverride17 = makeActivity({
    id: 'ov-17',
    title: '지워져야 할 8/17',
    parent_activity_id: masterId,
    original_start_time: '2026-08-16T15:00:00.000Z',
    start_time: '2026-08-16T15:00:00.000Z',
    end_time: '2026-08-17T14:59:59.000Z',
    is_all_day: true,
  })
  const orphanChild = makeActivity({
    id: 'orphan-1',
    title: '고아 자식',
    parent_activity_id: 'missing-master-uuid',
    original_start_time: '2026-08-09T15:00:00.000Z',
  })

  const expanded = expandActivities(
    [master, override10, staleOverride17, orphanChild],
    '2026-08-01T00:00:00+09:00',
    '2026-08-31T23:59:59+09:00',
    [{ activity_id: masterId, original_start_time: '2026-08-16T15:00:00.000Z' }]
  )

  const titles = expanded.map((a) => a.title)
  assert.equal(titles.includes('8/10 개별 수정'), true)
  assert.equal(titles.includes('지워져야 할 8/17'), false)
  assert.equal(titles.includes('고아 자식'), false)
  assert.equal(expanded.length, 3) // 8/3, 8/10(수정), 8/24 (8/17 제외)
})

test('복합 RRULE 감지와 RANGE=THISANDFUTURE 보호를 검증한다', () => {
  assert.equal(isSimpleRRule('FREQ=WEEKLY'), true)
  assert.equal(isSimpleRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'), false)
  assert.match(describeRRuleKo('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'), /2주/)

  const icsWithRange = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//EN',
    'BEGIN:VEVENT',
    'UID:range-future-uid',
    'DTSTART;TZID=Asia/Seoul:20260901T090000',
    'DTEND;TZID=Asia/Seoul:20260901T100000',
    'RRULE:FREQ=WEEKLY',
    'SUMMARY:원본',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:range-future-uid',
    'RECURRENCE-ID;TZID=Asia/Seoul;RANGE=THISANDFUTURE:20260915T090000',
    'DTSTART;TZID=Asia/Seoul:20260915T110000',
    'DTEND;TZID=Asia/Seoul:20260915T120000',
    'SUMMARY:이 회차 이후 변경',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  const parsed = parseIcsBundle(icsWithRange, {
    remoteEventId: '/caldav/u/cal/range.ics',
    remoteCalendarKey: '/caldav/u/cal/',
    readOnly: false,
  })
  assert.ok(parsed)
  assert.equal(parsed.unsupportedRangeFuture, true)
})
