import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { rrulestr } from 'rrule'
import {
  clearRRuleParseCacheForTest,
  expandOccurrencesKst,
  formatCompactUtc,
  getRRuleParseCacheSizeForTest,
  SEOUL_OFFSET_MS,
  stripRRulePrefix,
} from '@/lib/sync/rrule'
import * as occKeyModule from '@/lib/sync/occKey'
import * as syncTypesModule from '@/lib/sync/types'
import { toZonedYmd, zonedYmdToUtcIso } from '@/lib/google/eventTime'

function expandReferenceWithRruler(
  dtstartIso: string,
  rruleBody: string,
  rangeStart: Date,
  rangeEnd: Date,
): string[] {
  const startMs = Date.parse(dtstartIso)
  const fakeDtstart = new Date(startMs + SEOUL_OFFSET_MS)
  const fakeRangeStart = new Date(rangeStart.getTime() + SEOUL_OFFSET_MS)
  const fakeRangeEnd = new Date(rangeEnd.getTime() + SEOUL_OFFSET_MS)

  const adjustedParts = stripRRulePrefix(rruleBody)
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf('=')
      if (eq === -1) return part
      const key = part.slice(0, eq).toUpperCase()
      const val = part.slice(eq + 1).trim()
      if (key !== 'UNTIL') return part
      const mDate = /^(\d{4})(\d{2})(\d{2})$/.exec(val)
      if (mDate) return `UNTIL=${mDate[1]}${mDate[2]}${mDate[3]}T235959Z`
      const mUtc = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i.exec(val)
      if (mUtc) {
        const ms = Date.UTC(+mUtc[1], +mUtc[2] - 1, +mUtc[3], +mUtc[4], +mUtc[5], +mUtc[6])
        return `UNTIL=${formatCompactUtc(new Date(ms + SEOUL_OFFSET_MS))}`
      }
      const mFloat = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/i.exec(val)
      if (mFloat) return `UNTIL=${mFloat[1]}${mFloat[2]}${mFloat[3]}T${mFloat[4]}${mFloat[5]}${mFloat[6]}Z`
      return part
    })
    .join(';')

  const rule = rrulestr(`DTSTART:${formatCompactUtc(fakeDtstart)}\nRRULE:${adjustedParts}`)
  return rule
    .between(fakeRangeStart, fakeRangeEnd, true)
    .map((d) => new Date(d.getTime() - SEOUL_OFFSET_MS).toISOString())
}

test('occKey 모듈은 node:crypto 없이 동작하고 types.ts 재내보내기와 완전히 일치한다', () => {
  const occKeySource = fs.readFileSync(path.join(process.cwd(), 'src/lib/sync/occKey.ts'), 'utf8')
  const expandSource = fs.readFileSync(path.join(process.cwd(), 'src/lib/expandActivities.ts'), 'utf8')
  assert.equal(occKeySource.includes('node:crypto'), false)
  assert.equal(expandSource.includes("@/lib/sync/types"), false)
  assert.equal(expandSource.includes("@/lib/sync/occKey"), true)

  assert.equal(occKeyModule.toOccKey, syncTypesModule.toOccKey)
  assert.equal(occKeyModule.occKeyToUtcIso, syncTypesModule.occKeyToUtcIso)
  assert.equal(occKeyModule.normalizeKstAllDayMidnight, syncTypesModule.normalizeKstAllDayMidnight)
  assert.equal(occKeyModule.toOccKey('2026-08-25T15:00:00.000Z', true), '2026-08-26')
  assert.equal(occKeyModule.toOccKey('2026-08-25T15:00:00.999Z', false), '2026-08-25T15:00:00Z')
  assert.equal(
    occKeyModule.occKeyToUtcIso('2026-08-26', true),
    zonedYmdToUtcIso('2026-08-26', 'start', 'Asia/Seoul'),
  )
  assert.equal(
    occKeyModule.normalizeKstAllDayMidnight('2026-08-25T16:30:00.000Z'),
    zonedYmdToUtcIso(toZonedYmd('2026-08-25T16:30:00.000Z', 'Asia/Seoul'), 'start', 'Asia/Seoul'),
  )
})

test('단순 DAILY/WEEKLY 산술 고속 경로는 장기 반복·UNTIL·WKST·밀리초 경계까지 원본 rrulestr과 100% 일치한다', () => {
  clearRRuleParseCacheForTest()

  const cases: Array<{
    name: string
    dtstart: string
    rrule: string
    start: Date
    end: Date
  }> = [
    {
      name: '5년 전 시작 매일 반복 (한 달 조회)',
      dtstart: '2021-03-14T23:30:00.000Z',
      rrule: 'FREQ=DAILY',
      start: new Date('2026-11-30T15:00:00.000Z'),
      end: new Date('2026-12-31T14:59:59.999Z'),
    },
    {
      name: 'INTERVAL=3 DAILY + WKST=MO + 날짜 UNTIL',
      dtstart: '2024-01-01T15:00:00.000Z',
      rrule: 'FREQ=DAILY;INTERVAL=3;UNTIL=20261215;WKST=MO',
      start: new Date('2026-11-29T15:00:00.000Z'),
      end: new Date('2027-01-02T14:59:59.999Z'),
    },
    {
      name: 'INTERVAL=2 WEEKLY + 시각 UNTIL + KST 경계',
      dtstart: '2025-05-03T16:00:00.000Z',
      rrule: 'FREQ=WEEKLY;INTERVAL=2;UNTIL=20261220T160000Z',
      start: new Date('2026-11-01T00:00:00.000Z'),
      end: new Date('2027-01-10T23:59:59.999Z'),
    },
    {
      name: '밀리초 포함 dtstart와 동일 시각 rangeStart 경계',
      dtstart: '2026-08-01T00:00:00.800Z',
      rrule: 'FREQ=DAILY',
      start: new Date('2026-08-01T00:00:00.800Z'),
      end: new Date('2026-08-05T00:00:00.000Z'),
    },
    {
      name: 'rangeStart === dtstart (초 단위 정렬)',
      dtstart: '2026-08-01T00:00:00.000Z',
      rrule: 'FREQ=WEEKLY',
      start: new Date('2026-08-01T00:00:00.000Z'),
      end: new Date('2026-08-29T00:00:00.000Z'),
    },
    {
      name: 'rangeEnd < dtstart 빈 결과',
      dtstart: '2026-09-10T00:00:00.000Z',
      rrule: 'FREQ=DAILY',
      start: new Date('2026-08-01T00:00:00.000Z'),
      end: new Date('2026-09-09T23:59:59.999Z'),
    },
    {
      name: '역전된 range 빈 결과',
      dtstart: '2026-08-01T00:00:00.000Z',
      rrule: 'FREQ=DAILY',
      start: new Date('2026-09-01T00:00:00.000Z'),
      end: new Date('2026-08-01T00:00:00.000Z'),
    },
  ]

  for (const tc of cases) {
    const actual = expandOccurrencesKst(tc.dtstart, tc.rrule, tc.start, tc.end).map((d) =>
      d.toISOString(),
    )
    const expected = expandReferenceWithRruler(tc.dtstart, tc.rrule, tc.start, tc.end)
    assert.deepEqual(actual, expected, tc.name)
  }

  // 단순 DAILY/WEEKLY 고속 경로는 LRU 캐시를 점유하지 않는다.
  assert.equal(getRRuleParseCacheSizeForTest(), 0)
})

test('복합 RRULE은 LRU 캐시(상한 256)를 통해 원본 rrulestr과 동일하게 전개된다', () => {
  clearRRuleParseCacheForTest()

  const complexCases = [
    {
      dtstart: '2024-01-30T15:00:00.000Z',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=31,15',
      start: new Date('2026-01-01T00:00:00.000Z'),
      end: new Date('2026-06-30T23:59:59.999Z'),
    },
    {
      dtstart: '2025-03-03T01:00:00.000Z',
      rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=20',
      start: new Date('2025-03-10T00:00:00.000Z'),
      end: new Date('2025-06-01T00:00:00.000Z'),
    },
    {
      dtstart: '2022-02-28T15:00:00.000Z',
      rrule: 'FREQ=YEARLY;BYMONTH=3;BYDAY=1MO',
      start: new Date('2023-01-01T00:00:00.000Z'),
      end: new Date('2028-12-31T23:59:59.999Z'),
    },
    {
      dtstart: '2026-08-01T00:00:00.000Z',
      rrule: 'FREQ=DAILY;COUNT=10',
      start: new Date('2026-08-03T00:00:00.000Z'),
      end: new Date('2026-08-20T00:00:00.000Z'),
    },
  ]

  for (const tc of complexCases) {
    const first = expandOccurrencesKst(tc.dtstart, tc.rrule, tc.start, tc.end).map((d) =>
      d.toISOString(),
    )
    const second = expandOccurrencesKst(tc.dtstart, tc.rrule, tc.start, tc.end).map((d) =>
      d.toISOString(),
    )
    const expected = expandReferenceWithRruler(tc.dtstart, tc.rrule, tc.start, tc.end)
    assert.deepEqual(first, expected)
    assert.deepEqual(second, expected)
  }

  assert.equal(getRRuleParseCacheSizeForTest(), complexCases.length)

  // 256건 상한 초과 시 가장 오래된 항목이 밀려나며 캐시 크기가 256을 넘지 않는다.
  for (let i = 0; i < 300; i++) {
    const dtstart = new Date(Date.UTC(2026, 0, 1 + (i % 28), 1, i % 60, 0)).toISOString()
    expandOccurrencesKst(
      dtstart,
      `FREQ=MONTHLY;COUNT=${(i % 10) + 2};BYDAY=MO`,
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-04-01T00:00:00.000Z'),
    )
  }
  assert.equal(getRRuleParseCacheSizeForTest(), 256)
  clearRRuleParseCacheForTest()
})

test('dtstart에 밀리초가 있고 rangeEnd와 같은 초 안이면 rrulestr과 동일하게 1건을 반환한다', () => {
  clearRRuleParseCacheForTest()

  const dtstart = '2026-03-01T00:00:00.500Z'
  const start = new Date('2026-03-01T00:00:00.000Z')
  const end = new Date('2026-03-01T00:00:00.200Z')

  // 1) 단순 DAILY 고속 경로
  const fastActual = expandOccurrencesKst(dtstart, 'FREQ=DAILY', start, end).map((d) =>
    d.toISOString(),
  )
  const fastExpected = expandReferenceWithRruler(dtstart, 'FREQ=DAILY', start, end)
  assert.deepEqual(fastActual, fastExpected)
  assert.equal(fastActual.length, 1)

  // 2) 복합 RRULE 경로
  const complexActual = expandOccurrencesKst(
    dtstart,
    'FREQ=MONTHLY;BYMONTHDAY=1',
    start,
    end,
  ).map((d) => d.toISOString())
  const complexExpected = expandReferenceWithRruler(
    dtstart,
    'FREQ=MONTHLY;BYMONTHDAY=1',
    start,
    end,
  )
  assert.deepEqual(complexActual, complexExpected)
  assert.equal(complexActual.length, 1)

  clearRRuleParseCacheForTest()
})
