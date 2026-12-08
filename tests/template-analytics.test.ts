import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeMonthCalendarAndWeeks,
  computeTemplateKpi,
  computeYearlyMonthlySeries,
  formatChartValue,
  formatDurationKo,
  getKstDateParts,
  shiftYearMonth,
  type TemplateLinkedActivityItem,
} from '@/lib/templateAnalytics'

function makeItem(
  id: string,
  startTime: string,
  durationMinutes: number,
  linkType: 'direct' | 'manual' = 'direct',
): TemplateLinkedActivityItem {
  const endTime = new Date(Date.parse(startTime) + durationMinutes * 60000).toISOString()
  return {
    id,
    title: `활동 ${id}`,
    startTime,
    endTime,
    isAllDay: false,
    durationMinutes,
    linkType,
  }
}

test('KST 자정 경계 UTC 타임스탬프를 한국 시간 달력 날짜로 정확히 분류한다', () => {
  // 2026-11-30T15:30:00Z == 2026-12-01 00:30 KST (화요일)
  const kstDec1 = getKstDateParts('2026-11-30T15:30:00.000Z')
  assert.equal(kstDec1.year, 2026)
  assert.equal(kstDec1.month, 12)
  assert.equal(kstDec1.day, 1)
  assert.equal(kstDec1.dateKey, '2026-12-01')
  assert.equal(kstDec1.dayOfWeek, 2)

  // 2026-11-30T14:59:59Z == 2026-11-30 23:59:59 KST (월요일)
  const kstNov30 = getKstDateParts('2026-11-30T14:59:59.000Z')
  assert.equal(kstNov30.year, 2026)
  assert.equal(kstNov30.month, 11)
  assert.equal(kstNov30.day, 30)
  assert.equal(kstNov30.dateKey, '2026-11-30')
})

test('shiftYearMonth는 연도 경계(1월 ↔ 전년도 12월)를 정확히 이동한다', () => {
  assert.deepEqual(shiftYearMonth(2026, 1, -1), { year: 2025, month: 12 })
  assert.deepEqual(shiftYearMonth(2026, 12, 1), { year: 2027, month: 1 })
  assert.deepEqual(shiftYearMonth(2026, 6, -2), { year: 2026, month: 4 })
})

test('computeMonthCalendarAndWeeks는 일/월 시작 설정에 따라 1주차~N주차와 캘린더 행을 1:1 일치시킨다', () => {
  // 2026년 12월: 12월 1일은 화요일(dow=2), 31일은 목요일
  const items: TemplateLinkedActivityItem[] = [
    makeItem('a1', '2026-11-30T15:30:00.000Z', 40), // KST 2026-12-01 (화) -> 1주차
    makeItem('a2', '2026-12-05T01:00:00.000Z', 80), // KST 2026-12-05 (토) -> 1주차
    makeItem('a3', '2026-12-06T01:00:00.000Z', 40), // KST 2026-12-06 (일) -> 일요일 시작: 2주차 / 월요일 시작: 1주차
    makeItem('a4', '2026-12-31T02:00:00.000Z', 120), // KST 2026-12-31 (목) -> 5주차
  ]

  // 1) 일요일 시작 (weekStartsOn: 0): leadingEmpty = 2, 1주차 12.1~12.5, 2주차 12.6~12.12 ... 5주차 12.27~12.31
  const sunResult = computeMonthCalendarAndWeeks(items, 2026, 12, {
    weekStartsOn: 0,
    customUnitEnabled: true,
    customUnitMinutes: 40,
    todayDateKey: '2026-12-08',
  })
  assert.equal(sunResult.leadingEmpty, 2)
  assert.equal(sunResult.totalDays, 31)
  assert.equal(sunResult.totalWeeks, 5)
  assert.deepEqual(
    sunResult.weeks.map((w) => [w.label, w.rangeLabel, w.chartValue, w.count]),
    [
      ['1주차', '12.1~12.5', 3, 2],
      ['2주차', '12.6~12.12', 1, 1],
      ['3주차', '12.13~12.19', 0, 0],
      ['4주차', '12.20~12.26', 0, 0],
      ['5주차', '12.27~12.31', 3, 1],
    ],
  )
  assert.equal(sunResult.days[5]?.weekNumber, 2) // 12월 6일(일) == 2주차
  assert.equal(sunResult.days[7]?.isToday, true) // 12월 8일
  assert.equal(sunResult.performedDayCount, 4)
  assert.equal(sunResult.hasMonthData, true)
  assert.equal(sunResult.weeklyAverage, 1.4) // (3+1+0+0+3)/5 = 1.4

  // 2) 월요일 시작 (weekStartsOn: 1): leadingEmpty = 1, 1주차 12.1~12.6, 5주차 12.28~12.31
  const monResult = computeMonthCalendarAndWeeks(items, 2026, 12, {
    weekStartsOn: 1,
    customUnitEnabled: true,
    customUnitMinutes: 40,
    todayDateKey: '2026-12-08',
  })
  assert.equal(monResult.leadingEmpty, 1)
  assert.equal(monResult.weeks[0]?.rangeLabel, '12.1~12.6')
  assert.equal(monResult.weeks[0]?.chartValue, 4) // 1일(1)+5일(2)+6일(1)
  assert.equal(monResult.weeks[1]?.chartValue, 0)
  assert.equal(monResult.days[5]?.weekNumber, 1) // 12월 6일(일) == 1주차
})

test('윤년 2월 및 기록 없는 빈 월을 안전하게 처리한다', () => {
  // 2024년 2월 (윤년 29일, 목요일 시작 -> 일요일 시작 기준 5주)
  const leapEmpty = computeMonthCalendarAndWeeks([], 2024, 2, {
    weekStartsOn: 0,
    todayDateKey: '2026-12-08',
  })
  assert.equal(leapEmpty.totalDays, 29)
  assert.equal(leapEmpty.totalWeeks, 5)
  assert.equal(leapEmpty.hasMonthData, false)
  assert.equal(leapEmpty.weeklyAverage, 0)
  assert.equal(leapEmpty.performedDayCount, 0)

  // 2026년 8월 (토요일 시작 31일 -> 일요일 시작 시 leadingEmpty=6 -> 6주차까지 존재)
  const sixWeeks = computeMonthCalendarAndWeeks([], 2026, 8, {
    weekStartsOn: 0,
    todayDateKey: '2026-12-08',
  })
  assert.equal(sixWeeks.totalWeeks, 6)
  assert.equal(sixWeeks.weeks[5]?.label, '6주차')
  assert.equal(sixWeeks.weeks[5]?.rangeLabel, '8.30~8.31')
})

test('computeTemplateKpi와 computeYearlyMonthlySeries는 차시 및 시간 집계를 일관되게 계산한다', () => {
  const items: TemplateLinkedActivityItem[] = [
    makeItem('1', '2026-04-28T05:00:00.000Z', 80), // 2차시
    makeItem('2', '2026-05-10T05:00:00.000Z', 70), // floor(70/40) = 1차시
    makeItem('3', '2026-12-03T05:00:00.000Z', 40), // 1차시
    makeItem('4', '2025-12-01T05:00:00.000Z', 120), // 작년 데이터
  ]

  const kpi = computeTemplateKpi(items, {
    customUnitEnabled: true,
    customUnitMinutes: 40,
    selectedYear: 2026,
    selectedMonth: 12,
  })
  assert.equal(kpi.totalMinutes, 310)
  assert.equal(kpi.totalCount, 4)
  assert.equal(kpi.totalUnits, 7) // floor(80/40)=2 + floor(70/40)=1 + floor(40/40)=1 + floor(120/40)=3
  assert.equal(kpi.avgSessionMinutes, 78)
  assert.equal(kpi.firstPerformedAt, '2025-12-01T05:00:00.000Z')
  assert.equal(kpi.selectedMonthMinutes, 40)
  assert.equal(kpi.selectedMonthUnits, 1)
  assert.equal(kpi.selectedMonthCount, 1)

  const series2026 = computeYearlyMonthlySeries(items, 2026, {
    customUnitEnabled: true,
    customUnitMinutes: 40,
  })
  assert.equal(series2026.length, 12)
  assert.equal(series2026[3]?.label, '4월')
  assert.equal(series2026[3]?.chartValue, 2)
  assert.equal(series2026[4]?.label, '5월')
  assert.equal(series2026[4]?.chartValue, 1.8) // 70/40 = 1.75 -> 1.8
  assert.equal(series2026[11]?.label, '12월')
  assert.equal(series2026[11]?.chartValue, 1)
})

test('포맷 헬퍼는 한국어 시간 및 정수/소수 차트 값을 깔끔히 반환한다', () => {
  assert.equal(formatDurationKo(0), '0분')
  assert.equal(formatDurationKo(40), '40분')
  assert.equal(formatDurationKo(120), '2시간')
  assert.equal(formatDurationKo(1010), '16시간 50분')
  assert.equal(formatChartValue(2), '2')
  assert.equal(formatChartValue(2.0), '2')
  assert.equal(formatChartValue(1.5), '1.5')
})
