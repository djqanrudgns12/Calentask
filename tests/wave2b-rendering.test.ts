import assert from 'node:assert/strict'
import test from 'node:test'
import type { Activity } from '@/app/actions/calendar'
import { fastDateKey, getSemesterGridRange } from '@/lib/calendarUtils'
import { buildGraphCrosslinks, type CrosslinkSatelliteInput } from '@/lib/graphCrosslinks'
import { filterAndSortHomeEvents } from '@/lib/homeEvents'
import { createHoverTooltipStore } from '@/lib/hoverTooltipStore'

function createMulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function naiveCrosslinksReference(satellites: readonly CrosslinkSatelliteInput[]) {
  const links: Array<{
    source: string
    target: string
    value: number
    type: 'crosslink'
    commonWords: string[]
  }> = []

  for (let i = 0; i < satellites.length; i++) {
    const satA = satellites[i]
    const uniqueA = Array.from(new Set(satA.keywords.filter(Boolean)))
    for (let j = i + 1; j < satellites.length; j++) {
      const satB = satellites[j]
      if (satA.boardId === satB.boardId) continue
      const commonWords = uniqueA.filter((k) => satB.keywords.includes(k))
      if (commonWords.length > 0) {
        links.push({
          source: satA.id,
          target: satB.id,
          value: 0.1,
          type: 'crosslink',
          commonWords,
        })
      }
    }
  }
  return links
}

function makeActivity(
  id: string,
  startIso: string,
  endIso: string,
): Activity {
  return {
    id,
    user_id: 'u1',
    title: id,
    start_time: startIso,
    end_time: endIso,
    is_all_day: false,
    memo: null,
    type: 'EVENT',
    hex_color: null,
    template_id: null,
    deleted_at: null,
    categories: [],
    attachments: [],
    reminders: null,
    recurrence_rule: null,
    parent_activity_id: null,
    original_start_time: null,
    google_event_id: null,
  }
}

test('buildGraphCrosslinks는 무작위 다중 보드 60건에서 이중 루프 참조와 100% 동등하고 400노드도 빠르게 처리한다', () => {
  const rand = createMulberry32(20261202)
  const vocab = Array.from({ length: 28 }, (_, i) => `키워드${i}`)
  const boards = ['board-a', 'board-b', 'board-c', 'board-d']

  const sample60: CrosslinkSatelliteInput[] = Array.from({ length: 60 }, (_, idx) => {
    const wordCount = 2 + Math.floor(rand() * 6)
    const keywords: string[] = []
    for (let w = 0; w < wordCount; w++) {
      keywords.push(vocab[Math.floor(rand() * vocab.length)])
    }
    // 의도적으로 동일 키워드 중복도 포함
    if (idx % 5 === 0 && keywords.length > 0) keywords.push(keywords[0])
    return {
      id: `sat-${idx}`,
      boardId: boards[Math.floor(rand() * boards.length)],
      keywords,
    }
  })

  const normalize = (list: ReturnType<typeof naiveCrosslinksReference>) =>
    list.map((link) => ({
      ...link,
      commonWords: [...link.commonWords].sort(),
    }))

  const actual = buildGraphCrosslinks(sample60)
  const expected = naiveCrosslinksReference(sample60)
  assert.deepEqual(normalize(actual), normalize(expected))

  // 같은 보드만 있으면 교차 링크 0건
  assert.deepEqual(
    buildGraphCrosslinks([
      { id: 'sat-1', boardId: 'same', keywords: ['공통'] },
      { id: 'sat-2', boardId: 'same', keywords: ['공통'] },
    ]),
    [],
  )

  // 400노드 스케일 확인
  const sample400: CrosslinkSatelliteInput[] = Array.from({ length: 400 }, (_, idx) => ({
    id: `node-${idx}`,
    boardId: boards[idx % boards.length],
    keywords: [vocab[idx % vocab.length], vocab[(idx * 3 + 1) % vocab.length], vocab[(idx * 7 + 2) % vocab.length]],
  }))
  const started = performance.now()
  const scaleLinks = buildGraphCrosslinks(sample400)
  const elapsedMs = performance.now() - started
  assert.ok(scaleLinks.length > 0)
  assert.ok(elapsedMs < 1000, `elapsedMs=${elapsedMs}`)
})

test('filterAndSortHomeEvents는 자정 종료 미이월, 0분 마감 경계, 범위 밖·NaN 방어 및 시작 시각 정렬을 지킨다', () => {
  const rangeStart = '2026-12-02T00:00:00.000Z'
  const rangeEnd = '2026-12-02T23:59:59.999Z'

  const yesterdayAllDay = makeActivity('prev-allday', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z')
  const zeroMinAtStart = makeActivity('zero-start', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z')
  const zeroMinBefore = makeActivity('zero-before', '2026-12-01T23:59:59.999Z', '2026-12-01T23:59:59.999Z')
  const spanning = makeActivity('spanning', '2026-12-01T10:00:00.000Z', '2026-12-03T10:00:00.000Z')
  const afternoon = makeActivity('afternoon', '2026-12-02T14:00:00.000Z', '2026-12-02T15:00:00.000Z')
  const futureOut = makeActivity('future', '2026-12-03T00:00:00.000Z', '2026-12-03T01:00:00.000Z')
  const invalid = makeActivity('invalid', 'not-a-date', '2026-12-02T01:00:00.000Z')
  const agenda = makeActivity('agenda-morning', '2026-12-02T09:00:00.000Z', '2026-12-02T10:00:00.000Z')

  const result = filterAndSortHomeEvents(
    [afternoon, yesterdayAllDay, invalid, zeroMinAtStart, zeroMinBefore, futureOut],
    [spanning],
    [agenda],
    rangeStart,
    rangeEnd,
  )

  assert.deepEqual(
    result.map((e) => e.id),
    ['spanning', 'zero-start', 'agenda-morning', 'afternoon'],
  )
  assert.deepEqual(filterAndSortHomeEvents([], [], [], 'invalid', rangeEnd), [])
})

test('createHoverTooltipStore는 show, hideIf, clear 및 동일 참조 알림 억제를 정확히 처리한다', () => {
  type Tip = { id: string }
  const store = createHoverTooltipStore<Tip>()
  let notifications = 0
  const unsubscribe = store.subscribe(() => {
    notifications += 1
  })

  assert.equal(store.getSnapshot(), null)

  const tipA: Tip = { id: 'a' }
  store.show(tipA)
  assert.equal(store.getSnapshot(), tipA)
  assert.equal(notifications, 1)

  // 동일 참조 show는 리스너를 다시 부르지 않는다.
  store.show(tipA)
  assert.equal(notifications, 1)

  // 조건 불일치 hideIf는 유지
  store.hideIf((cur) => cur.id === 'b')
  assert.equal(store.getSnapshot(), tipA)
  assert.equal(notifications, 1)

  // 조건 일치 hideIf는 해제
  store.hideIf((cur) => cur.id === 'a')
  assert.equal(store.getSnapshot(), null)
  assert.equal(notifications, 2)

  // 이미 null이면 clear는 무동작
  store.clear()
  assert.equal(notifications, 2)

  const tipB: Tip = { id: 'b' }
  store.show(tipB)
  assert.equal(notifications, 3)
  store.clear()
  assert.equal(store.getSnapshot(), null)
  assert.equal(notifications, 4)

  unsubscribe()
  store.show(tipA)
  assert.equal(notifications, 4)
})

test('getSemesterGridRange는 1·2학기 연도 경계, 윤년 2월 29일 및 주 시작 요일을 정확히 계산한다', () => {
  // 2026년 1학기: 3월 ~ 8월
  const term1 = getSemesterGridRange(2026, 1, 0)
  assert.equal(term1.months.length, 6)
  assert.equal(term1.months[0].monthDate.getMonth(), 2)
  assert.equal(term1.months[5].monthDate.getMonth(), 7)
  assert.deepEqual(term1.years, [2026])
  assert.ok(term1.rangeStart.getTime() < term1.rangeEnd.getTime())

  // 2026년 2학기: 2026년 9월 ~ 2027년 2월(익년 1~2월 공휴일 연도 포함)
  const term2MonStart = getSemesterGridRange(2026, 2, 1)
  assert.equal(term2MonStart.months.length, 6)
  assert.equal(term2MonStart.months[0].monthDate.getMonth(), 8)
  assert.equal(term2MonStart.months[5].monthDate.getFullYear(), 2027)
  assert.equal(term2MonStart.months[5].monthDate.getMonth(), 1)
  assert.deepEqual(term2MonStart.years, [2026, 2027])
  assert.equal(term2MonStart.months[0].days[0].getDay(), 1)

  // 2023년 2학기: 2024년 2월 윤년(2월 29일) 포함
  const leapTerm2 = getSemesterGridRange(2023, 2, 0)
  const feb2024Keys = leapTerm2.months[5].days.map((d) => fastDateKey(d))
  assert.equal(feb2024Keys.includes('2024-02-29'), true)
})
