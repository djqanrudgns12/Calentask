import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateOverlays,
  getSolarDateFromLunar,
  type Anniversary,
} from '@/utils/anniversaryCalculator'

function makeAnniversary(overrides: Partial<Anniversary> = {}): Anniversary {
  return {
    id: 'anniv-1',
    user_id: 'user-1',
    preset_type: 'LUNAR_BIRTHDAY',
    title: '음력 생일',
    base_date: '1990-02-30',
    is_lunar: true,
    calculation_rule: {
      type: 'RECURRENCE',
      interval: 1,
      unit: 'LUNAR_YEAR',
    },
    ...overrides,
  }
}

test('음력 작은달(29일)에서 30일 입력은 예외 없이 해당 월 말일(29일)로 보정한다', () => {
  // 2025년 음력 2월은 29일까지 있음 (양력 2025-03-28)
  const solar = getSolarDateFromLunar('1990-02-30', 2025)
  assert.equal(solar.getFullYear(), 2025)
  assert.equal(solar.getMonth(), 2) // March (0-indexed)
  assert.equal(solar.getDate(), 28)
})

test('음력 큰달(30일)에서 30일 입력은 30일 그대로 변환한다', () => {
  // 2025년 음력 1월은 30일까지 있음 (양력 2025-02-27)
  const solar30 = getSolarDateFromLunar('1990-01-30', 2025)
  const solar29 = getSolarDateFromLunar('1990-01-29', 2025)
  assert.equal(solar30.getTime() - solar29.getTime() > 0, true)
  assert.equal(solar30.getFullYear(), 2025)
  assert.equal(solar30.getMonth(), 1) // February
  assert.equal(solar30.getDate(), 27)
})

test('음력 30일 기념일이 작은달인 2025년 3월 조회에서 크래시 없이 이벤트를 반환한다', () => {
  const ann = makeAnniversary({ base_date: '2000-02-30' })
  const overlays = calculateOverlays(
    ann,
    new Date(2025, 2, 1),
    new Date(2025, 2, 31, 23, 59, 59, 999),
  )
  assert.equal(overlays.length, 1)
  assert.equal(overlays[0].id, 'anniv-1-20250328-')
  assert.equal(overlays[0].title, '음력 생일')
})

test('전년도 음력 12월 생일이 다음 양력 해 1월 조회 범위에 정확히 포함된다', () => {
  // 음력 2024년 12월 15일 = 양력 2025-01-14
  const ann = makeAnniversary({ id: 'anniv-dec', base_date: '1995-12-15' })
  const overlays = calculateOverlays(
    ann,
    new Date(2025, 0, 1),
    new Date(2025, 0, 31, 23, 59, 59, 999),
  )
  assert.equal(overlays.some(o => o.id === 'anniv-dec-20250114-'), true)
})

test('잘못된 base_date·interval·역전된 범위가 주어져도 예외나 무한 루프 없이 안전하게 반환한다', () => {
  assert.deepEqual(
    calculateOverlays(makeAnniversary({ base_date: 'invalid-date' }), new Date(2025, 0, 1), new Date(2025, 11, 31)),
    [],
  )
  assert.deepEqual(
    calculateOverlays(makeAnniversary(), new Date(2025, 5, 10), new Date(2025, 5, 1)),
    [],
  )
  const zeroInterval = calculateOverlays(
    makeAnniversary({
      is_lunar: false,
      preset_type: 'CUSTOM',
      base_date: '2025-03-01',
      calculation_rule: { type: 'RECURRENCE', interval: 0, unit: 'DAY' },
    }),
    new Date(2025, 2, 1),
    new Date(2025, 2, 5, 23, 59, 59, 999),
  )
  assert.equal(zeroInterval.length, 5)
})

test('DAYS_COUNT 365일 중복 생략, PAYDAY 주말 회피, show_in_calendar=false, D_DAY를 정확히 계산한다', () => {
  const hidden = calculateOverlays(
    makeAnniversary({
      is_lunar: false,
      preset_type: 'COUPLE',
      base_date: '2025-01-01',
      calculation_rule: { type: 'DAYS_COUNT', options: { show_in_calendar: false } },
    }),
    new Date(2025, 0, 1),
    new Date(2026, 11, 31),
  )
  assert.equal(hidden.length, 0)

  const payday = calculateOverlays(
    makeAnniversary({
      id: 'pay',
      is_lunar: false,
      preset_type: 'PAYDAY',
      title: '월급날',
      base_date: '2025-05-25', // 2025-05-25는 일요일 -> 금요일(2025-05-23)로 회피
      calculation_rule: { type: 'RECURRENCE', interval: 1, unit: 'MONTH', options: { avoid_weekends: true } },
    }),
    new Date(2025, 4, 1),
    new Date(2025, 4, 31, 23, 59, 59, 999),
  )
  assert.equal(payday.length, 1)
  assert.equal(payday[0].id, 'pay-20250523-')

  const couple = calculateOverlays(
    makeAnniversary({
      id: 'couple',
      is_lunar: false,
      preset_type: 'COUPLE',
      title: '기념일',
      base_date: '2025-01-01',
      calculation_rule: { type: 'DAYS_COUNT', options: { show_100_days: true, show_years: true } },
    }),
    new Date(2025, 0, 1),
    new Date(2026, 0, 10, 23, 59, 59, 999),
  )
  assert.equal(couple.some(e => e.id === 'couple-20260101-1주년'), true)
  // 365일은 1주년과 겹치므로 생략
  assert.equal(couple.some(e => e.title.includes('365일')), false)
  // 100일은 base_date=1일이므로 2025-04-10
  assert.equal(couple.some(e => e.id === 'couple-20250410-100일'), true)
})
