import assert from 'node:assert/strict';
import test from 'node:test';
import { shookshokStatsKey } from '../src/components/shookshok-stats/useShookshokStats';
import {
  ALL_TIME_START_KST,
  DAILY_GRANULARITY_MAX_DAYS,
  PERIODS,
  assembleShookshokStats,
  comparePct,
  fillShookshokDays,
  formatPeriodRange,
  parsePeriodParam,
  parseShookshokInput,
  periodBounds,
  periodLabel,
  shookshokSnapshotCacheArgs,
  splitShookshokSite,
  toShookshokSiteTrend,
  toShookshokTrend,
} from '../src/lib/shookshok-stats/model';
import { buildShookshokQueries } from '../src/lib/shookshok-stats/queries';

// KST 2026-12-09 14:00
const NOW = new Date('2026-12-09T05:00:00Z');
const META = { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false };
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

test('기간 목록: 오늘·7일·30일·90일·전체 순서이고 전체는 숫자 0이 아닌 all이다', () => {
  assert.deepEqual([...PERIODS], [1, 7, 30, 90, 'all']);
  assert.deepEqual(PERIODS.map(periodLabel), ['오늘', '7일', '30일', '90일', '전체']);
  assert.equal(ALL_TIME_START_KST, '2026-12-01');
  assert.equal(DAILY_GRANULARITY_MAX_DAYS, 92);
  assert.equal((PERIODS as readonly unknown[]).includes(0), false);
});

test("periodBounds('all'): 2026-12-01 KST 자정부터 오늘(KST)까지, 이전 기간은 없다", () => {
  const b = periodBounds('all', NOW);
  assert.equal(b.from, '2026-11-30T15:00:00.000Z');
  assert.equal(b.through, '2026-12-09');
  assert.equal(b.until, '2026-12-09T15:00:00.000Z');
  assert.equal(b.dayCount, 9);
  assert.equal(b.previousFrom, null);
  assert.equal(b.granularity, 'day');
  // KST 자정 경계
  assert.equal(periodBounds('all', new Date('2026-12-09T14:59:59Z')).dayCount, 9);
  assert.equal(periodBounds('all', new Date('2026-12-09T15:00:00Z')).dayCount, 10);
  // 숫자 기간은 기존 경계 그대로이고 일수·이전 기간을 함께 준다
  const w = periodBounds(7, NOW);
  assert.equal(w.from, '2026-12-02T15:00:00.000Z');
  assert.equal(w.previousFrom, '2026-11-25T15:00:00.000Z');
  assert.equal(w.dayCount, 7);
  assert.equal(w.granularity, 'day');
  assert.equal(periodBounds(90, NOW).granularity, 'day');
});

test('입력 검증과 URL 복원: all은 받고 0·문자열 숫자·대소문자 변형은 거부한다', () => {
  assert.equal(parseShookshokInput({ days: 'all' }).days, 'all');
  assert.equal(parseShookshokInput({ days: 90 }).days, 90);
  for (const bad of [0, '0', '7', 'ALL', 'All', '', false, 365, -1, 92]) {
    assert.throws(() => parseShookshokInput({ days: bad }), `days=${String(bad)}`);
  }
  assert.equal(parsePeriodParam('all'), 'all');
  assert.equal(parsePeriodParam('30'), 30);
  assert.equal(parsePeriodParam('1'), 1);
  for (const raw of [null, undefined, '', '0', '365', 'ALL', '7.0', ' 7', '-7']) {
    assert.equal(parsePeriodParam(raw), null, `raw=${String(raw)}`);
  }
});

test("'all' 조회문: 이전 기간 조건은 항상 거짓, 시작은 2026-12-01 KST, 일별 상한은 기간 일수", () => {
  const { bounds, queries } = buildShookshokQueries(parseShookshokInput({ days: 'all' }), NOW);
  assert.equal(bounds.dayCount, 9);
  for (const [name, sql] of Object.entries(queries)) {
    // 이전 기간 비교식(now() - INTERVAL N DAY)을 만들지 않는다
    assert.doesNotMatch(sql, /INTERVAL/, name);
    // 기간 길이를 가정한 고정 상한(LIMIT 90)이 남아 있지 않다
    assert.doesNotMatch(sql, /LIMIT 90\b/, name);
  }
  assert.match(queries.summary, /timestamp >= toDateTime\('2026-11-30 15:00:00', 'UTC'\)/);
  assert.match(queries.summary, /event = 'active_minute' AND 1 = 0\)/);
  assert.match(queries.daily, /LIMIT 9$/);
  assert.match(queries.site, /AND 1 = 0\)/);
  assert.match(queries.site, /ORDER BY 2\s+LIMIT 9\s/);

  // 숫자 기간: 일별 상한은 기간 일수, 이전 기간 비교식은 유지
  const q30 = buildShookshokQueries(parseShookshokInput({ days: 30 }), NOW).queries;
  assert.match(q30.daily, /LIMIT 30$/);
  assert.match(q30.summary, /INTERVAL 30 DAY/);
  assert.match(buildShookshokQueries(parseShookshokInput({ days: 90 }), NOW).queries.daily, /LIMIT 90$/);

  // 기간이 길어지면 상한도 함께 늘어난다(183일)
  const long = buildShookshokQueries(parseShookshokInput({ days: 'all' }), new Date('2027-06-01T05:00:00Z'));
  assert.equal(long.bounds.dayCount, 183);
  assert.match(long.queries.daily, /LIMIT 183$/);
  assert.match(long.queries.site, /ORDER BY 2\s+LIMIT 183\s/);
});

test('전체 기간 조립: 이전 기간 비교는 null(비교 없음), 평균 DAU는 다른 기간과 같은 관측일 기준', () => {
  const bounds = periodBounds('all', NOW);
  const data = assembleShookshokStats(
    parseShookshokInput({ days: 'all' }),
    bounds,
    {
      summary: [[5, 16, 0, 0, 80, 22, 14, 2, 160, '2026-12-09T04:55:00Z', 12, 10, 11]],
      daily: [
        ['2026-12-01', 4, 20, 6, 3, 0, 40],
        ['2026-12-05', 7, 35, 9, 5, 1, 70],
        ['2026-12-09', 5, 25, 7, 4, 1, 50],
      ],
      breakdown: [],
      hourly: null,
      workflowDetails: null,
      uxAndRelease: null,
      site: [['sum', '', 3, 2, '1,1,0,0'], ['day', '2026-12-08', 3, 2, '1,1']],
    },
    META,
  );
  assert.equal(data.days, 'all');
  assert.equal(data.dayCount, 9);
  assert.equal(data.granularity, 'day');
  assert.equal(data.comparable, false);
  assert.equal(data.daily.length, 9);
  assert.equal(data.daily[0].date, '2026-12-01');
  assert.equal(data.daily.at(-1)?.date, '2026-12-09');
  assert.equal(data.daily[1].dau, null); // 미관측은 0이 아니라 null
  assert.equal(data.summary.prevAvgDau, null);
  assert.equal(data.summary.avgDau, 5.3); // 16 설치·일 / 관측 3일
  assert.equal(sum(data.daily.map(d => d.dau)), data.summary.activeInstallDays);
  assert.equal(data.site?.prevPageviews, null);
  assert.equal(data.site?.prevVisits, null);
  assert.equal(data.site?.daily.length, 9);
  assert.equal(comparePct(data.summary.avgDau, data.summary.prevAvgDau), null);
  assert.equal(formatPeriodRange(data.from, data.through), '2026-12-01 ~ 2026-12-09');

  // 이전 기간이 모두 수집 시작 뒤면 비교값이 숫자로 남는다(이전 관측이 없으면 0 → 증감 표시 없음)
  const weekAt = (now: Date) => assembleShookshokStats(
    parseShookshokInput({ days: 7 }),
    periodBounds(7, now),
    {
      summary: [[5, 16, 8, 2, 80, 22, 14, 2, 160, '2026-12-09T04:55:00Z', 12, 10, 11]],
      daily: [['2026-12-22', 16, 80, 22, 12, 2, 160]],
      breakdown: [],
      hourly: null,
      workflowDetails: null,
      uxAndRelease: null,
      site: [['sum', '', 3, 2, '1,1,10,8']],
    },
    META,
  );
  const week = weekAt(new Date('2026-12-22T05:00:00Z'));
  assert.equal(week.comparable, true);
  assert.equal(week.dayCount, 7);
  assert.equal(week.summary.prevAvgDau, 4);
  assert.equal(week.site?.prevPageviews, 10);
  assert.equal(comparePct(week.summary.avgDau, week.summary.prevAvgDau), 300);
  assert.equal(comparePct(5, 0), null);
  assert.equal(formatPeriodRange(week.from, week.through), '2026-12-16 ~ 2026-12-22');
  // 이전 기간이 수집 시작(앱 12/1, 사이트 12/8) 전과 겹치면 며칠치와 비교하지 않는다.
  const early = weekAt(NOW);
  assert.deepEqual([early.comparable, early.summary.prevAvgDau, early.site?.prevPageviews], [false, null, null]);
  const appOnly = weekAt(new Date('2026-12-14T05:00:00Z'));   // 이전 기간 12/1~7
  assert.deepEqual([appOnly.comparable, appOnly.summary.prevAvgDau, appOnly.site?.prevPageviews], [true, 4, null]);
});

test('92일 이하는 일 단위, 92일 초과는 KST ISO 주(월요일 시작) 단위로 묶는다', () => {
  const day92 = periodBounds('all', new Date('2027-03-02T05:00:00Z'));
  assert.equal(day92.dayCount, 92);
  assert.equal(day92.granularity, 'day');
  const b = periodBounds('all', new Date('2027-03-03T05:00:00Z'));
  assert.equal(b.dayCount, 93);
  assert.equal(b.granularity, 'week');

  const daily = fillShookshokDays(b.from, b.dayCount, [
    ['2026-12-01', 4, 20, 6, 3, 0, 40], // 화
    ['2026-12-06', 2, 10, 2, 1, 0, 10], // 일 — 같은 주
    ['2026-12-07', 6, 30, 5, 2, 1, 30], // 월 — 새 주
    ['2027-03-03', 3, 9, 3, 1, 0, 12], // 수 — 마지막 날
  ]);
  assert.equal(daily.length, 93);
  assert.equal(toShookshokTrend(daily, 'day').length, 93);

  const weeks = toShookshokTrend(daily, 'week');
  assert.equal(weeks.length, 14);
  assert.equal(weeks[0].date, '2026-11-30'); // ISO 주의 월요일
  assert.equal(weeks[0].start, '2026-12-01'); // 기간 안 첫날
  assert.equal(weeks[0].until, '2026-12-06');
  assert.equal(weeks[0].spanDays, 6);
  assert.equal(weeks[0].dau, 3); // 주 평균 DAU = 6 설치·일 / 관측 2일
  assert.equal(weeks[0].minutes, 30);
  assert.equal(weeks[0].events, 50);
  assert.equal(weeks[1].date, '2026-12-07');
  assert.equal(weeks[1].spanDays, 7);
  assert.equal(weeks[2].dau, null); // 관측 없는 주는 0이 아니라 null
  assert.equal(weeks[2].minutes, null);
  assert.equal(weeks[2].events, 0);
  const last = weeks.at(-1)!;
  assert.equal(last.date, '2027-03-01');
  assert.equal(last.until, '2027-03-03');
  assert.equal(last.spanDays, 3);
  assert.equal(sum(weeks.map(w => w.spanDays)), 93);
  assert.equal(sum(weeks.map(w => w.minutes)), sum(daily.map(d => d.minutes)));
  assert.equal(sum(weeks.map(w => w.sessions)), sum(daily.map(d => d.sessions)));

  const site = splitShookshokSite(b.from, b.dayCount, [
    ['sum', '', 9, 7, '2,2,0,0'],
    ['day', '2026-12-08', 4, 3, '1,1'],
    ['day', '2026-12-10', 5, 4, '1,1'],
  ], false);
  assert.ok(site);
  assert.equal(site.prevPageviews, null);
  const siteWeeks = toShookshokSiteTrend(site.daily, 'week');
  assert.equal(siteWeeks.length, 14);
  assert.equal(siteWeeks[0].pageviews, null);
  assert.equal(siteWeeks[1].date, '2026-12-07');
  assert.equal(siteWeeks[1].pageviews, 9);
  assert.equal(siteWeeks[1].downloadClicks, 2);
  assert.equal(toShookshokSiteTrend(site.daily, 'day').length, 93);
});

test("캐시 키는 기간별로 분리된다: SWR 키·L2 캐시 인자는 'all'과 숫자 기간이 다르다", () => {
  const base = ['all', 'all', 'all', 'all', 'production'] as const;
  const swrAll = shookshokStatsKey('all', ...base);
  const swr90 = shookshokStatsKey(90, ...base);
  assert.notDeepEqual(swrAll, swr90);
  assert.equal(swrAll[1], 'all');

  const l2All = shookshokSnapshotCacheArgs('780610', parseShookshokInput({ days: 'all' }), NOW);
  const l2Ninety = shookshokSnapshotCacheArgs('780610', parseShookshokInput({ days: 90 }), NOW);
  assert.notDeepEqual(l2All, l2Ninety);
  assert.equal(l2All[1], 'all');
  assert.equal(l2All[2], '2026-12-09');

  // 전체 기간이 30일이 되는 날에도 비교식이 다른 summary·site 조회문(L1·PostHog 캐시 키)은 서로 다르다
  const sameLength = new Date('2026-12-30T05:00:00Z');
  const qa = buildShookshokQueries(parseShookshokInput({ days: 'all' }), sameLength);
  const q30 = buildShookshokQueries(parseShookshokInput({ days: 30 }), sameLength);
  assert.equal(qa.bounds.dayCount, 30);
  assert.equal(qa.bounds.from, q30.bounds.from);
  assert.notEqual(qa.queries.summary, q30.queries.summary);
  assert.notEqual(qa.queries.site, q30.queries.site);
  assert.notDeepEqual(
    shookshokSnapshotCacheArgs('780610', parseShookshokInput({ days: 'all' }), sameLength),
    shookshokSnapshotCacheArgs('780610', parseShookshokInput({ days: 30 }), sameLength),
  );
});
