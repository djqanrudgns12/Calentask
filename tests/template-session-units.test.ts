import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SESSION_UNIT_OPTIONS,
  formatSessionUnitSummary,
  getMatchedSessionUnitCount,
  getSessionDurationMinutes,
  getTemplateSessionUnitMinutes,
  resolveLinkedSessionUnitMinutes,
} from '@/lib/templateSessionUnits'

test('getTemplateSessionUnitMinutes는 차시 기준이 활성화된 유효 분 수만 반환한다', () => {
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: true, custom_unit_minutes: 40 }),
    40,
  )
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: true, custom_unit_minutes: 45.8 }),
    45,
  )
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: false, custom_unit_minutes: 40 }),
    null,
  )
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: true, custom_unit_minutes: 0 }),
    null,
  )
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: true, custom_unit_minutes: -10 }),
    null,
  )
  assert.equal(
    getTemplateSessionUnitMinutes({ custom_unit_enabled: true, custom_unit_minutes: Number.NaN }),
    null,
  )
  assert.equal(getTemplateSessionUnitMinutes(null), null)
})

test('resolveLinkedSessionUnitMinutes는 연동된 templateId의 차시 기준 분 수만 찾는다', () => {
  const templates = [
    { id: 'tmpl-40', custom_unit_enabled: true, custom_unit_minutes: 40 },
    { id: 'tmpl-50', custom_unit_enabled: true, custom_unit_minutes: 50 },
    { id: 'tmpl-off', custom_unit_enabled: false, custom_unit_minutes: 40 },
  ]

  assert.equal(resolveLinkedSessionUnitMinutes('tmpl-40', templates), 40)
  assert.equal(resolveLinkedSessionUnitMinutes('tmpl-50', templates), 50)
  assert.equal(resolveLinkedSessionUnitMinutes('tmpl-off', templates), null)
  assert.equal(resolveLinkedSessionUnitMinutes('tmpl-deleted', templates), null)
  assert.equal(resolveLinkedSessionUnitMinutes(null, templates), null)
  assert.equal(resolveLinkedSessionUnitMinutes(undefined, templates), null)
})

test('getSessionDurationMinutes와 getMatchedSessionUnitCount는 1~4차시 소요시간을 정확히 왕복 계산한다', () => {
  assert.deepEqual([...SESSION_UNIT_OPTIONS], [1, 2, 3, 4])

  // 40분 기준: 1~4차시 = 40, 80, 120, 160분
  assert.deepEqual(
    SESSION_UNIT_OPTIONS.map((count) => getSessionDurationMinutes(40, count)),
    [40, 80, 120, 160],
  )
  assert.equal(getMatchedSessionUnitCount(40, 40), 1)
  assert.equal(getMatchedSessionUnitCount(80, 40), 2)
  assert.equal(getMatchedSessionUnitCount(120, 40), 3)
  assert.equal(getMatchedSessionUnitCount(160, 40), 4)

  // 범위 밖(5차시) 또는 배수가 아닌 분 수, 비정상 값은 미일치(null)
  assert.equal(getMatchedSessionUnitCount(200, 40), null)
  assert.equal(getMatchedSessionUnitCount(60, 40), null)
  assert.equal(getMatchedSessionUnitCount(0, 40), null)
  assert.equal(getMatchedSessionUnitCount(Number.NaN, 40), null)

  // 50분 기준: 1~4차시 = 50, 100, 150, 200분
  assert.equal(getSessionDurationMinutes(50, 3), 150)
  assert.equal(getMatchedSessionUnitCount(150, 50), 3)
})

test('formatSessionUnitSummary는 기준 시간과 선택 차시의 총 분 수를 간결하게 포맷한다', () => {
  assert.equal(formatSessionUnitSummary(40, null), '40분/1차시')
  assert.equal(formatSessionUnitSummary(40, 1), '40분/1차시 · 40분')
  assert.equal(formatSessionUnitSummary(40, 2), '40분/1차시 · 80분')
  assert.equal(formatSessionUnitSummary(45, 3), '45분/1차시 · 135분')
  assert.equal(formatSessionUnitSummary(0, 1), '')
})
