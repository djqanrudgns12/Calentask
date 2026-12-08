import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clipEventsToKstDate,
  computeAdjustedTimeRange,
  evaluateInstructorAudit,
  resolveAuditPeriodRange,
  suggestSafeAlternatives,
  type AuditCalendarEventInput,
  type AuditLinkedSessionInput,
  type AuditTemplateInfo,
} from '@/lib/instructorAudit'

const TEMPLATES: AuditTemplateInfo[] = [
  {
    id: 'tpl-a',
    title: 'AI 이음',
    hex_color: '#3b74d4',
    duration_minutes: 80,
    custom_unit_enabled: true,
    custom_unit_minutes: 40,
    category_ids: ['cat-club'],
  },
  {
    id: 'tpl-b',
    title: 'AI 정보과학',
    hex_color: '#2e8b6e',
    duration_minutes: 100,
    custom_unit_enabled: true,
    custom_unit_minutes: 50,
    category_ids: ['cat-club'],
  },
  {
    id: 'tpl-default',
    title: '미설정 템플릿',
    hex_color: '#c97a2b',
    duration_minutes: 60,
    custom_unit_enabled: false,
    custom_unit_minutes: 40,
    category_ids: ['cat-club'],
  },
]

const kst = (date: string, hhmm: string) => `${date}T${hhmm}:00+09:00`

test('1. 복무 시간 직접 겹침 시 danger와 정확한 겹침 분을 계산한다', () => {
  const sessions: AuditLinkedSessionInput[] = [
    {
      activityId: 'act-1',
      templateId: 'tpl-a',
      title: 'AI 이음 1차',
      start_time: kst('2026-05-07', '15:30'),
      end_time: kst('2026-05-07', '16:50'),
      is_all_day: false,
      linkType: 'direct',
    },
  ]
  const events: AuditCalendarEventInput[] = [
    {
      id: 'leave-1',
      title: '교육청 협의회',
      start_time: kst('2026-05-07', '14:00'),
      end_time: kst('2026-05-07', '16:10'),
      is_all_day: false,
      categoryNames: ['출장'],
    },
  ]

  const res = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: sessions,
    calendarEvents: events,
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  assert.equal(res.length, 1)
  assert.equal(res[0].severity, 'danger')
  assert.equal(res[0].reasons[0].overlapMinutes, 40)
  assert.equal(res[0].chasiLabel, '1~2차시')
})

test('2. 다일 연속 출장 중간일은 00:00–24:00으로 클리핑되고 전날 00:00 종료는 다음날로 이월되지 않는다', () => {
  const events: AuditCalendarEventInput[] = [
    {
      id: 'multi-trip',
      title: '선도학교 워크숍',
      start_time: kst('2026-04-16', '09:00'),
      end_time: kst('2026-04-18', '17:30'),
      is_all_day: false,
      categoryNames: ['출장'],
    },
    {
      id: 'prev-midnight',
      title: '전일 연가',
      start_time: kst('2026-04-19', '00:00'),
      end_time: kst('2026-04-20', '00:00'),
      is_all_day: true,
      categoryNames: ['근무상황'],
    },
  ]
  const dutySet = new Set(['출장', '근무상황'])

  const day16 = clipEventsToKstDate('2026-04-16', events, dutySet)
  const day17 = clipEventsToKstDate('2026-04-17', events, dutySet)
  const day18 = clipEventsToKstDate('2026-04-18', events, dutySet)
  const day19 = clipEventsToKstDate('2026-04-19', events, dutySet)
  const day20 = clipEventsToKstDate('2026-04-20', events, dutySet)

  assert.equal(day16[0].startLabel, '09:00')
  assert.equal(day16[0].endLabel, '24:00')
  assert.equal(day17[0].startLabel, '00:00')
  assert.equal(day17[0].endLabel, '24:00')
  assert.equal(day18[0].startLabel, '00:00')
  assert.equal(day18[0].endLabel, '17:30')
  assert.equal(day19.length, 1)
  assert.equal(day20.length, 0)
})

test('3. 종일 복무(is_all_day)는 당일 강사 활동을 danger로 판정한다', () => {
  const res = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'a1',
        templateId: 'tpl-a',
        title: 'AI 이음',
        start_time: kst('2026-05-04', '16:00'),
        end_time: kst('2026-05-04', '16:40'),
        is_all_day: false,
        linkType: 'direct',
      },
    ],
    calendarEvents: [
      {
        id: 'all-day-duty',
        title: '연가',
        start_time: kst('2026-05-04', '09:00'),
        end_time: kst('2026-05-04', '10:00'),
        is_all_day: true,
        categoryNames: ['근무상황'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  assert.equal(res[0].severity, 'danger')
  assert.equal(res[0].reasons[0].tag, '전일 복무 겹침')
})

test('4. 이동 여유시간 설정에 따라 여유 부족 경고와 일반 당일 복무를 구분한다', () => {
  const baseInput = {
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'a1',
        templateId: 'tpl-a',
        title: 'AI 이음',
        start_time: kst('2026-05-19', '15:20'),
        end_time: kst('2026-05-19', '16:40'),
        is_all_day: false,
        linkType: 'direct' as const,
      },
    ],
    calendarEvents: [
      {
        id: 'd1',
        title: '정보화 연수',
        start_time: kst('2026-05-19', '13:00'),
        end_time: kst('2026-05-19', '15:10'),
        is_all_day: false,
        categoryNames: ['출장'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    strictEarlyLeave: false,
  }

  const with20 = evaluateInstructorAudit({ ...baseInput, bufferMinutes: 20 })
  assert.equal(with20[0].severity, 'warning')
  assert.equal(with20[0].reasons[0].tag, '여유 10분')

  const with0 = evaluateInstructorAudit({ ...baseInput, bufferMinutes: 0 })
  assert.equal(with0[0].severity, 'warning')
  assert.equal(with0[0].reasons[0].tag, '당일 출장')
})

test('5. 조퇴·연가 뒤 활동은 strictEarlyLeave 옵션에 따라 warning 또는 danger로 분류된다', () => {
  const baseInput = {
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'a1',
        templateId: 'tpl-b',
        title: 'AI 정보과학',
        start_time: kst('2026-05-12', '16:30'),
        end_time: kst('2026-05-12', '18:10'),
        is_all_day: false,
        linkType: 'direct' as const,
      },
    ],
    calendarEvents: [
      {
        id: 'early-1',
        title: '조퇴 (개인사유)',
        start_time: kst('2026-05-12', '14:30'),
        end_time: kst('2026-05-12', '16:30'),
        is_all_day: false,
        categoryNames: ['근무상황'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
  }

  const normal = evaluateInstructorAudit({ ...baseInput, strictEarlyLeave: false })
  assert.equal(normal[0].severity, 'warning')
  assert.equal(normal[0].reasons[0].tag, '조퇴·연가 뒤 활동')

  const strict = evaluateInstructorAudit({ ...baseInput, strictEarlyLeave: true })
  assert.equal(strict[0].severity, 'danger')
})

test('6. 서로 다른 강사 활동 시간 중복은 danger이고, 동일 activityId 다중 연결은 자기 충돌로 오탐하지 않는다', () => {
  const res = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'same-id',
        templateId: 'tpl-a',
        title: '공통 활동',
        start_time: kst('2026-05-21', '15:00'),
        end_time: kst('2026-05-21', '16:20'),
        is_all_day: false,
        linkType: 'direct',
      },
      {
        activityId: 'same-id',
        templateId: 'tpl-b',
        title: '공통 활동',
        start_time: kst('2026-05-21', '15:00'),
        end_time: kst('2026-05-21', '16:20'),
        is_all_day: false,
        linkType: 'manual',
      },
      {
        activityId: 'other-id',
        templateId: 'tpl-b',
        title: '겹치는 활동',
        start_time: kst('2026-05-21', '15:30'),
        end_time: kst('2026-05-21', '17:10'),
        is_all_day: false,
        linkType: 'direct',
      },
    ],
    calendarEvents: [
      {
        id: 'same-id',
        title: '공통 활동',
        start_time: kst('2026-05-21', '15:00'),
        end_time: kst('2026-05-21', '16:20'),
        is_all_day: false,
        categoryNames: ['동아리'],
      },
      {
        id: 'other-id',
        title: '겹치는 활동',
        start_time: kst('2026-05-21', '15:30'),
        end_time: kst('2026-05-21', '17:10'),
        is_all_day: false,
        categoryNames: ['동아리'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  // 자기 자신과는 충돌하지 않고, other-id와만 50분 중복되어야 한다.
  assert.equal(res.length, 3)
  assert.equal(res[0].reasons.length, 1)
  assert.equal(res[0].reasons[0].tag, '활동 중복')
  assert.equal(res[0].reasons[0].overlapMinutes, 50)
})

test('7. 복무 외 일반 일정과 시간 겹침은 warning으로 분류하고, 미설정 템플릿은 60분 기본 단위를 사용한다', () => {
  const res = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'a1',
        templateId: 'tpl-default',
        title: '방과후 수업',
        start_time: kst('2026-05-22', '15:00'),
        end_time: kst('2026-05-22', '16:00'),
        is_all_day: false,
        linkType: 'direct',
      },
    ],
    calendarEvents: [
      {
        id: 'meeting',
        title: '교직원 회의',
        start_time: kst('2026-05-22', '15:20'),
        end_time: kst('2026-05-22', '16:10'),
        is_all_day: false,
        categoryNames: ['업무'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  assert.equal(res[0].isUnitConfigured, false)
  assert.equal(res[0].unitMinutes, 60)
  assert.equal(res[0].units, 1)
  assert.equal(res[0].severity, 'warning')
  assert.equal(res[0].reasons[0].tag, '타 일정 겹침')
})

test('8. 스마트 차시 시간 조정과 자정 경계 클램핑이 정확히 동작한다', () => {
  const endAdjusted = computeAdjustedTimeRange('15:30', '16:50', 3, 40, 'adjustEnd')
  assert.equal(endAdjusted.start, '15:30')
  assert.equal(endAdjusted.end, '17:30')
  assert.equal(endAdjusted.durationMinutes, 120)
  assert.equal(endAdjusted.clamped, false)

  const startAdjusted = computeAdjustedTimeRange('15:30', '16:50', 3, 40, 'adjustStart')
  assert.equal(startAdjusted.start, '14:50')
  assert.equal(startAdjusted.end, '16:50')
  assert.equal(startAdjusted.clamped, false)

  const midnightClamped = computeAdjustedTimeRange('23:00', '23:40', 3, 40, 'adjustEnd')
  assert.equal(midnightClamped.end, '23:50')
  assert.equal(midnightClamped.clamped, true)
})

test('9. 기간 필터(윤년 2월 포함)와 기간별 vs 누적 차시 순번 계산이 정확하다', () => {
  const leapYear = resolveAuditPeriodRange({
    academicYear: 2023,
    scope: 'year',
    selectedMonth: '2023-05',
    customStart: '',
    customEnd: '',
    numberingMode: 'period',
  })
  assert.equal(leapYear.rangeStart, '2023-03-01')
  assert.equal(leapYear.rangeEnd, '2024-02-29')

  const sessions: AuditLinkedSessionInput[] = [
    {
      activityId: 'apr',
      templateId: 'tpl-a',
      title: '4월 수업',
      start_time: kst('2026-04-10', '15:30'),
      end_time: kst('2026-04-10', '16:50'),
      is_all_day: false,
      linkType: 'direct',
    },
    {
      activityId: 'may',
      templateId: 'tpl-a',
      title: '5월 수업',
      start_time: kst('2026-05-14', '15:30'),
      end_time: kst('2026-05-14', '16:50'),
      is_all_day: false,
      linkType: 'direct',
    },
  ]

  const periodMode = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: sessions,
    calendarEvents: [],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })
  assert.equal(periodMode.length, 1)
  assert.equal(periodMode[0].chasiLabel, '1~2차시')

  const cumulativeMode = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: sessions,
    calendarEvents: [],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-03-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })
  assert.equal(cumulativeMode.length, 1)
  assert.equal(cumulativeMode[0].chasiLabel, '3~4차시')
})

test('10. 안전 추천 날짜는 조회 범위(rangeStart~rangeEnd) 밖을 오추천하지 않는다', () => {
  const sessions = evaluateInstructorAudit({
    templates: TEMPLATES,
    linkedSessions: [
      {
        activityId: 'a1',
        templateId: 'tpl-a',
        title: 'AI 이음',
        start_time: kst('2026-05-31', '15:30'),
        end_time: kst('2026-05-31', '16:50'),
        is_all_day: false,
        linkType: 'direct',
      },
    ],
    calendarEvents: [
      {
        id: 'd1',
        title: '출장',
        start_time: kst('2026-05-31', '14:00'),
        end_time: kst('2026-05-31', '17:00'),
        is_all_day: false,
        categoryNames: ['출장'],
      },
    ],
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    countStart: '2026-05-01',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  const alt = suggestSafeAlternatives({
    session: sessions[0],
    calendarEvents: [],
    allSessions: sessions,
    rangeStart: '2026-05-01',
    rangeEnd: '2026-05-31',
    dutyCategoryNames: ['출장', '근무상황'],
    bufferMinutes: 20,
    strictEarlyLeave: false,
  })

  assert.ok(alt.safeDates.length > 0)
  for (const d of alt.safeDates) {
    assert.ok(d >= '2026-05-01' && d <= '2026-05-31', `out of range: ${d}`)
  }
})
