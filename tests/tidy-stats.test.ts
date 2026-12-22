import assert from 'node:assert/strict';
import test from 'node:test';
import { buildQueries } from '../src/lib/tidy-stats/queries';
import {
  ACTIONS, ALL_TIME_START_KST, AUDIENCE_COLUMNS, BREAKDOWN_LIMIT, FRESH_MS, OPTIONAL_SECTIONS, RELEASE_LIMIT, SITE_DIMENSIONS, assembleStats, comparePct, fillDays, isAllowedUser,
  parseInput, periodBounds, siteCollection, siteLimit, splitAudience, splitBreakdown, splitHourly, splitRelease, splitSite, summarizeDaily, supportsSince, toTrend, averageHourly,
} from '../src/lib/tidy-stats/model';
import { buildSheets, toCsv } from '../src/components/tidy-stats/exportTidyReport';
import { createReleaseSource, parseReleases } from '../src/lib/tidy-stats/releases';
import { retryAfter, runQuery, StatsError, type QueryResult, type RefreshMode } from '../src/lib/tidy-stats/transport';
import { createStatsEngine, type Runner } from '../src/lib/tidy-stats/engine';

test('한국 자정 경계와 연도 경계에서 기간이 일치한다', () => {
  assert.equal(periodBounds(1, new Date('2026-09-27T14:59:59Z')).through, '2026-09-27');
  assert.equal(periodBounds(1, new Date('2026-09-27T15:00:00Z')).from, '2026-09-27T15:00:00.000Z');
  assert.equal(periodBounds(7, new Date('2026-01-01T01:00:00Z')).from, '2025-12-25T15:00:00.000Z');
});
test('기간 확장·SQL 삽입·잘못된 조회 방식·알 수 없는 필드는 거부한다', () => {
  for (const v of [{ days: 3650 }, { days: '30' }, { version: "5.6.3' OR 1=1 --" }, { mode: 'force_blocking' }, { refresh: true }, []]) assert.throws(() => parseInput(v));
  assert.deepEqual(parseInput({ days: 7, version: '5.6.3', mode: 'force' }), { days: 7, version: '5.6.3', mode: 'force' });
  assert.deepEqual(parseInput({}), { days: 30, version: 'all', mode: 'fresh' });
});
test('허용 계정은 정확히 일치해야 하고 빈 설정 및 rudgnswh12 외 계정은 차단한다', () => {
  assert.equal(isAllowedUser('owner', undefined), false);
  assert.equal(isAllowedUser('own', 'owner'), false);
  assert.equal(isAllowedUser('owner', ' one, owner '), true);
  assert.equal(isAllowedUser('owner', ' one, owner ', 'rudgnswh12'), true);
  assert.equal(isAllowedUser('owner', ' one, owner ', 'other_user'), false);
  assert.equal(isAllowedUser('owner', ' one, owner ', null), false);
});
test('미관측 날짜는 null로 유지하고 관측된 0과 구분한다', () => {
  const rows = fillDays('2026-09-26T15:00:00Z', 7, [['2026-09-28', 0, 1, 0, 3, 0, 2]]);
  assert.equal(rows[0].active, null); assert.equal(rows[1].active, 0);
  assert.equal(rows[0].sessions, null); assert.equal(rows[1].sessions, 0); assert.equal(rows[0].errors, null); assert.equal(rows[1].errors, 2);
  assert.equal(rows.length, 7); assert.equal(rows[6].date, '2026-10-03');
});
test('모든 집계에 운영 필터와 시간 상한·하한이 있고 도구 집계는 window_used를 쓰지 않는다', () => {
  const { queries } = buildQueries(parseInput({ days: 30, version: '5.6.3' }));
  assert.deepEqual(Object.keys(queries), ['summary', 'daily', 'breakdown', 'site', 'hourly', 'audience', 'release']);
  for (const sql of Object.values(queries)) {
    assert.match(sql, /properties.environment = 'production'/);
    assert.match(sql, /\{filters\}/);
    assert.match(sql, /timestamp >=/); assert.match(sql, /timestamp </);
    assert.match(sql, /timestamp <= toDateTime\(now\(\)\)/);
    assert.doesNotMatch(sql, /timestamp <= now\(\)/);
    assert.doesNotMatch(sql, /window_used/);
  }
  assert.match(queries.summary, /uniqExactIf\(distinct_id/);
  assert.match(queries.summary, /timestamp <= toDateTime\(now\(\)\) - INTERVAL 30 DAY/);
  // 이전 기간은 active_minute만 읽는다.
  assert.match(queries.summary, /AND \(timestamp >= toDateTime\('[^']+', 'UTC'\) OR event = 'active_minute'\)$/);
  assert.match(queries.daily, /Asia\/Seoul/);
  assert.match(queries.breakdown, /tool_active_minute/);
  assert.match(queries.breakdown, /sumIf\(coalesce\(toFloat\(properties.count\), 0\), event IN \('todo_created'/);
  assert.match(queries.breakdown, new RegExp(`LIMIT ${BREAKDOWN_LIMIT}$`));
  // 버전 분포(active_minute)는 버전 필터 밖, 나머지 이벤트는 버전 필터 안에 있다.
  assert.match(queries.breakdown, /\(event = 'active_minute' OR \(event IN \('tool_active_minute', 'app_error', [^)]+\) AND properties.app_version = '5\.6\.3'\)\)/);
  assert.doesNotMatch(buildQueries(parseInput({ days: 30 })).queries.breakdown, /app_version = /);
});
test('통합 집계를 패널별로 나누고 분리 쿼리 시절의 정렬을 유지한다', () => {
  const split = splitBreakdown([
    ['active_minute', '5.6.2', 50, 3, 0], ['active_minute', '5.6.3', 80, 9, 0], ['active_minute', '미확인', 5, 9, 0],
    ['tool_active_minute', 'dice', 12, 2, 0], ['tool_active_minute', 'tidy_task', 90, 7, 0],
    ['todo_created', '', 4, 2, 11], ['dice_rolled', '', 9, 3, 0],
    ['app_error', 'E2', 1, 1, 0], ['app_error', 'E1', 5, 2, 0],
  ]);
  assert.deepEqual(split.versions.map(v => v.key), ['5.6.3', '미확인', '5.6.2']);
  assert.deepEqual(split.tools.map(t => [t.key, t.minutes]), [['tidy_task', 90], ['dice', 12]]);
  assert.deepEqual(split.actions, [{ event: 'dice_rolled', count: 9, items: 0, installs: 3 }, { event: 'todo_created', count: 4, items: 11, installs: 2 }]);
  assert.deepEqual(split.errors.map(e => e.code), ['E1', 'E2']);
  assert.throws(() => splitBreakdown(Array.from({ length: BREAKDOWN_LIMIT }, () => ['active_minute', 'x', 1, 1, 0])));
  assert.throws(() => splitBreakdown([['active_minute', 'x', null, 1, 0]]));
});

const config = { key: 'test-secret', project: '615314' };
const signal = () => new AbortController().signal;
test('재집계는 force_blocking, 캐시 확인은 force_cache이고 토큰은 인증 헤더에만 넣는다', async () => {
  for (const mode of ['force_blocking', 'force_cache'] as RefreshMode[]) {
    await runQuery(config, 'SELECT 1', mode, signal(), (async (url, init) => {
      assert.equal(url, 'https://us.posthog.com/api/projects/615314/query/');
      assert.equal(init?.cache, 'no-store');
      assert.equal(JSON.parse(String(init?.body)).refresh, mode);
      assert.deepEqual(JSON.parse(String(init?.body)).query.filters, { dateRange: { date_from: 'all' }, filterTestAccounts: true });
      assert.doesNotMatch(String(init?.body), /test-secret/);
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-secret');
      return Response.json({ results: [[1]] });
    }) as typeof fetch);
  }
});
test('캐시 미스는 null, 재집계의 미완료는 오류로 구분한다', async () => {
  const reply = (body: unknown) => (async () => Response.json(body)) as typeof fetch;
  assert.equal(await runQuery(config, 'SELECT 1', 'force_cache', signal(), reply({ cache_key: 'k', query_status: null })), null);
  assert.equal(await runQuery(config, 'SELECT 1', 'force_cache', signal(), reply({ results: [[1]], query_status: { complete: false } })), null);
  await assert.rejects(() => runQuery(config, 'SELECT 1', 'force_blocking', signal(), reply({ cache_key: 'k' })), { code: 'INCOMPLETE' });
});
test('실패·미완료 응답을 빈 통계로 바꾸지 않고 원본 오류/키를 노출하지 않는다', async () => {
  for (const status of [401, 403, 429, 500, 502]) {
    await assert.rejects(() => runQuery(config, 'SELECT 1', 'force_blocking', signal(),
      (async () => new Response('test-secret upstream stack', { status })) as typeof fetch),
      (e: unknown) => e instanceof StatsError && !e.message.includes('test-secret'));
  }
  for (const body of [{ query_status: { complete: false } }, { results: [], error: 'oops' }, { results: [], hasMore: true }, { results: [3] }]) {
    await assert.rejects(() => runQuery(config, 'SELECT 1', 'force_blocking', signal(), (async () => Response.json(body)) as typeof fetch));
  }
});
test('일시 오류만 재시도 대상이고 Retry-After를 해석한다', async () => {
  const fail = (f: typeof fetch, s = signal()) => runQuery(config, 'SELECT 1', 'force_blocking', s, f).then(() => assert.fail('실패해야 합니다'), (e: StatsError) => e);
  const limited = await fail((async () => new Response('', { status: 429, headers: { 'retry-after': '3' } })) as typeof fetch);
  assert.equal(limited.retryable, true); assert.equal(limited.retryAfterMs, 3000);
  const network = await fail((async () => { throw new TypeError('fetch failed test-secret'); }) as typeof fetch);
  assert.equal(network.code, 'NETWORK'); assert.equal(network.retryable, true); assert.doesNotMatch(network.message, /test-secret/);
  const aborted = new AbortController(); aborted.abort();
  const timeout = await fail((async () => { throw new DOMException('aborted', 'AbortError'); }) as typeof fetch, aborted.signal);
  assert.equal(timeout.code, 'TIMEOUT'); assert.equal(timeout.retryable, false);
  assert.equal((await fail((async () => new Response('', { status: 401 })) as typeof fetch)).retryable, false);
  assert.equal(retryAfter('Wed, 21 Oct 2015 07:28:05 GMT', Date.parse('Wed, 21 Oct 2015 07:28:00 GMT')), 5000);
  assert.equal(retryAfter('abc'), undefined);
});

// ── 실행기: 가짜 PostHog로 캐시·중복 제거·백그라운드 재집계를 확인한다 ──
const kind = (sql: string) => sql.includes("'sum' AS kind") ? 'site' : sql.includes("'cov' AS kind") ? 'release' : sql.includes('AS ages') ? 'audience' : sql.includes('toDayOfWeek') ? 'hourly'
  : sql.includes('GROUP BY 1, 2') ? 'breakdown' : sql.includes("'Asia/Seoul'") ? 'daily' : 'summary';
const audienceRow = (values: Record<string, number>) => AUDIENCE_COLUMNS.map(name => values[name] ?? 0);
const rows = {
  summary: [[5, 3, 1, 100, 10, 0, 500, 2, '2026-09-28T01:00:00Z']],
  daily: [['2026-09-28', 5, 1, 100, 500, 10, 0]],
  breakdown: [['active_minute', '5.6.3', 100, 5, 0], ['tool_active_minute', 'dice', 10, 2, 0], ['todo_created', '', 3, 2, 7], ['app_error', 'E1', 1, 1, 0]],
  site: [['sum', '', 12, 4, 2, 1, 6, 3], ['last', '', 12, 1790564400, 12, 0, 0, 0], ['day', '2026-09-28', 12, 4, 2, 1, 1, 0], ['page', '/', 9, 4, 0, 0, 0, 0]],
  hourly: [[1, 9, 60, 6, 5], [1, 10, 40, 4, 3]],
  audience: [audienceRow({ total: 5, today: 5, week: 5, month: 5, installDays28: 9, recency0: 5, cohort1: 4, onDay1: 2, since1: 3, l7_1: 5, l28_1: 5 })],
  release: [['cur', '5.6.3', 5, 5, 0, 0], ['upd', '', 2, 1, 1, 0], ['fail', 'check_failed', 1, 1, 0, 0], ['cov', 'active_minute', 100, 5, 100, 1790564400]],
};
function fakePostHog(start = Date.parse('2026-09-28T03:00:00Z')) {
  let clock = start;
  const calls: { kind: string; mode: RefreshMode }[] = [];
  const shared = new Map<string, QueryResult>();   // PostHog 공유 캐시
  const failures = new Map<string, StatsError[]>();
  const gates: (() => void)[] = [];
  let hold = false;
  const run: Runner = async (_config, sql, mode) => {
    calls.push({ kind: kind(sql), mode });
    if (mode === 'force_cache') return shared.get(sql) ?? null;
    const queued = failures.get(kind(sql))?.shift();
    if (queued) throw queued;
    if (hold) await new Promise<void>(r => gates.push(r));
    const result = { results: rows[kind(sql) as keyof typeof rows], last_refresh: new Date(clock).toISOString() };
    shared.set(sql, result);
    return result;
  };
  const scheduled: Promise<unknown>[] = [];
  const engine = createStatsEngine({ run, now: () => clock, sleep: async () => {}, random: () => 0.5 });
  return {
    engine, calls, shared, failures, scheduled, schedule: (t: Promise<unknown>) => { scheduled.push(t); },
    tick: (ms: number) => { clock += ms; },
    hold: () => { hold = true; }, release: () => { hold = false; gates.splice(0).forEach(g => g()); },
    computes: () => calls.filter(c => c.mode === 'force_blocking').length,
    probes: () => calls.filter(c => c.mode === 'force_cache').length,
  };
}
const input = (mode: 'swr' | 'fresh' | 'force', days: 1 | 7 = 7, version = 'all') => parseInput({ days, version, mode });

test('동시에 들어온 같은 조회는 쿼리마다 한 번만 계산한다', async () => {
  const p = fakePostHog();
  const [a, b] = await Promise.all([p.engine.getSnapshot(config, input('fresh')), p.engine.getSnapshot(config, input('fresh'))]);
  assert.equal(p.computes(), 7);
  assert.deepEqual(a.summary, b.summary);
  assert.equal(a.site?.pageviews, 12); assert.deepEqual(a.problems, {}); assert.equal(a.degraded, false);
  assert.equal(a.audience?.total, 5); assert.equal(a.release?.updateStarted, 2); assert.equal(a.hourly?.length, 168);
  assert.equal(a.summary.active, 5); assert.equal(a.tools[0].key, 'dice'); assert.equal(a.actions[0].items, 7);
  assert.equal(a.stale, false); assert.equal(a.revalidating, false);
});
test('5분 안의 재조회는 인스턴스 캐시로 응답하고, 지나면 공유 캐시를 확인한 뒤 재집계한다', async () => {
  const p = fakePostHog();
  await p.engine.getSnapshot(config, input('fresh'));
  const before = p.calls.length;
  p.tick(FRESH_MS - 1_000);
  const cached = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(p.calls.length, before); assert.equal(cached.cached, true); assert.equal(cached.ageMs, FRESH_MS - 1_000);
  p.tick(2_000);
  const refreshed = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(p.probes(), 14); assert.equal(p.computes(), 14);   // 첫 조회·만료 후 조회 모두 공유 캐시를 먼저 본다
  assert.equal(refreshed.ageMs, 0); assert.equal(refreshed.stale, false);
});
test('다른 인스턴스가 계산한 최신 결과는 공유 캐시에서 계산 없이 받는다', async () => {
  const other = fakePostHog();
  await other.engine.getSnapshot(config, input('fresh'));
  const p = fakePostHog();
  for (const [sql, result] of other.shared) p.shared.set(sql, result);
  p.tick(60_000);
  const data = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(p.computes(), 0); assert.equal(p.probes(), 7);
  assert.equal(data.cached, true); assert.equal(data.ageMs, 60_000);
});
test('swr은 오래된 집계를 즉시 주고 뒤에서 재집계하며, 이어진 fresh 조회는 그 계산에 합류한다', async () => {
  const p = fakePostHog();
  await p.engine.getSnapshot(config, input('fresh'));
  p.tick(FRESH_MS + 60_000);
  p.hold();
  const stale = await p.engine.getSnapshot(config, input('swr'), p.schedule);
  assert.equal(stale.stale, true); assert.equal(stale.revalidating, true); assert.equal(stale.ageMs, FRESH_MS + 60_000);
  assert.equal(p.scheduled.length, 7);
  const follow = p.engine.getSnapshot(config, input('fresh'));
  p.release();
  const fresh = await follow;
  await Promise.all(p.scheduled);
  assert.equal(p.computes(), 14);   // 첫 계산 7 + 백그라운드 7. 후속 조회는 새로 계산하지 않는다.
  assert.equal(fresh.stale, false); assert.equal(fresh.ageMs, 0);
});
test('캐시가 없으면 swr도 계산을 기다리고, 수동 갱신은 최신 캐시가 있어도 재집계한다', async () => {
  const p = fakePostHog();
  const first = await p.engine.getSnapshot(config, input('swr'), p.schedule);
  assert.equal(first.revalidating, false); assert.equal(p.scheduled.length, 0); assert.equal(p.computes(), 7);
  p.tick(10_000);
  const forced = await p.engine.getSnapshot(config, input('force'));
  assert.equal(p.computes(), 14); assert.equal(forced.cached, false); assert.equal(forced.ageMs, 0);
});
test('일부 쿼리 실패는 스냅샷 전체 실패이며, 재시도는 실패한 쿼리만 다시 계산한다', async () => {
  const p = fakePostHog();
  p.failures.set('daily', [new StatsError('POSTHOG_ERROR', 'x')]);
  await assert.rejects(() => p.engine.getSnapshot(config, input('fresh')), { code: 'POSTHOG_ERROR' });
  const retried = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(p.computes(), 8); assert.equal(retried.summary.active, 5);
});
test('429·네트워크 오류는 제한된 횟수만 재시도하고 권한 오류는 즉시 실패한다', async () => {
  const p = fakePostHog();
  p.failures.set('summary', [new StatsError('RATE_LIMIT', 'x', 429, true, 1_000), new StatsError('NETWORK', 'x', 503, true)]);
  await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(p.calls.filter(c => c.kind === 'summary' && c.mode === 'force_blocking').length, 3);
  const q = fakePostHog();
  q.failures.set('summary', Array.from({ length: 3 }, () => new StatsError('NETWORK', 'x', 503, true)));
  await assert.rejects(() => q.engine.getSnapshot(config, input('fresh', 1)), { code: 'NETWORK' });
  const r = fakePostHog();
  r.failures.set('summary', [new StatsError('RATE_LIMIT', 'x', 429, true, 60_000)]);
  await assert.rejects(() => r.engine.getSnapshot(config, input('fresh')), { code: 'RATE_LIMIT' });   // 대기가 너무 길면 바로 알린다
  const s = fakePostHog();
  s.failures.set('summary', [new StatsError('POSTHOG_ACCESS', 'x')]);
  await assert.rejects(() => s.engine.getSnapshot(config, input('fresh')), { code: 'POSTHOG_ACCESS' });
  assert.equal(s.calls.filter(c => c.kind === 'summary' && c.mode === 'force_blocking').length, 1);
});
test('버전별 조회는 서로 다른 캐시 항목을 쓰고, 같은 조건 재조회는 계산하지 않는다', async () => {
  const p = fakePostHog();
  await p.engine.getSnapshot(config, input('fresh', 7, 'all'));
  await p.engine.getSnapshot(config, input('fresh', 7, '5.6.3'));
  // 버전 필터는 앱 쿼리 4개(종합·일별·통합·시간대)에만 들어가므로 새로 4개. 홈페이지·이용자·업데이트는 버전과 무관해 캐시를 함께 쓴다.
  assert.equal(p.computes(), 11);
  await p.engine.getSnapshot(config, input('fresh', 7, '5.6.3'));
  assert.equal(p.computes(), 11);
});

// ── 공식 홈페이지 유입(site)·GitHub 설치 파일 내려받기 ──
test('앱 지표는 홈페이지 이벤트를 빼고, 홈페이지 쿼리는 운영·내부 계정 제외·기간을 지키되 버전 필터는 쓰지 않는다', () => {
  const { queries } = buildQueries(parseInput({ days: 30, version: '5.6.3' }));
  for (const name of ['summary', 'daily', 'breakdown'] as const) {
    assert.match(queries[name], /event NOT IN \('site_pageview', 'site_download_click'\)/, name);
  }
  assert.match(queries.site, /event IN \('site_pageview', 'site_download_click'\)/);
  assert.doesNotMatch(queries.site, /NOT IN/);
  assert.doesNotMatch(queries.site, /app_version/);
  // 이전 기간은 같은 경과 시점까지만 센다.
  assert.match(queries.site, /timestamp <= toDateTime\(now\(\)\) - INTERVAL 30 DAY/);
  assert.match(queries.site, /toTimeZone\(timestamp, 'Asia\/Seoul'\)/);
  // 분류마다 상한+1행을 읽어 잘림을 판별하고, 바깥 LIMIT은 모든 분기의 합보다 크다.
  for (const [kind, limit] of Object.entries(SITE_DIMENSIONS)) {
    assert.match(queries.site, new RegExp(`'${kind}' AS kind[\\s\\S]*?LIMIT ${limit + 1}\\)`), kind);
  }
  assert.match(queries.site, new RegExp(`LIMIT ${siteLimit(30)}$`));
  for (const days of [1, 90, 400]) assert.ok(siteLimit(days) > 2 + days + Object.values(SITE_DIMENSIONS).reduce((a, b) => a + b + 1, 0));
});
test('홈페이지 집계: 기록 없는 날은 null, 상한을 넘은 분류는 잘림으로 표시하고 상한까지만 보여 준다', () => {
  const pages = Array.from({ length: SITE_DIMENSIONS.page + 1 }, (_, i) => ['page', `/p${i}/`, 100 - i, 1, 0, 0, 0, 0]);
  const site = splitSite('2026-09-26T15:00:00Z', 3, [
    ['sum', '', 20, 8, 3, 2, 10, 5],
    ['last', '', 23, 1790564400, 0, 0, 0, 0],
    ['day', '2026-09-28', 20, 8, 3, 2, 1, 1],
    ['utm', 'kakao|social|winter', 4, 2, 0, 0, 0, 0],
    ['dl', 'win-exe', 3, 2, 0, 0, 0, 0],
    ...pages,
  ]);
  assert.deepEqual(site.daily.map(d => [d.date, d.pageviews]), [['2026-09-27', null], ['2026-09-28', 20], ['2026-09-29', null]]);
  // 누름은 종류별로 나뉘고 합이 전체와 같다. 기록 없는 날은 종류별 값도 null이다.
  assert.deepEqual(site.daily.map(d => [d.exeClicks, d.storeClicks, d.otherClicks]), [[null, null, null], [1, 1, 1], [null, null, null]]);
  assert.deepEqual([site.received, site.lastEvent, site.recent48h], [23, '2026-09-28T03:00:00.000Z', 0]);
  assert.equal(site.observedDays, 1); assert.equal(site.firstObservedDay, '2026-09-28');
  assert.deepEqual([site.pageviews, site.visits, site.downloadClicks, site.downloadVisits, site.previousPageviews, site.previousVisits], [20, 8, 3, 2, 10, 5]);
  assert.deepEqual(site.campaigns, [{ source: 'kakao', medium: 'social', campaign: 'winter', count: 4, visits: 2 }]);
  assert.equal(site.pages.length, SITE_DIMENSIONS.page); assert.deepEqual(site.truncated, ['page']);
  assert.equal(site.pages[0].key, '/p0/');
  // 종합 행 누락·중복, 열 개수 오류, 알 수 없는 행, 음수·NULL은 0으로 넘기지 않고 실패한다.
  const last = ['last', '', 0, 0, 0, 0, 0, 0];
  assert.equal(splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 0, 0, 0, 0, 0, 0], last]).lastEvent, null);
  assert.equal(splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 0, 0, 0, 0], last], false).previousVisits, null);
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['page', '/', 1, 1, 0, 0, 0, 0], last]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 0, 0, 0, 0]]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 1, 1, 0, 0], last, ['day', '2026-09-28', 1, 1, 1, 1, 1, 1]]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 0, 0, 0, 0], ['sum', '', 1, 1, 0, 0, 0, 0], last]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 0, 0], last]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', 1, 1, 0, 0, 0, 0], last, ['zzz', '', 1, 1, 0, 0, 0, 0]]));
  assert.throws(() => splitSite('2026-09-26T15:00:00Z', 3, [['sum', '', null, 1, 0, 0, 0, 0], last]));
});
test('홈페이지 섹션이 실패하거나 형식이 틀려도 앱 지표는 그대로 주고 사이트만 오류로 둔다', () => {
  const bounds = periodBounds(7, new Date('2026-09-28T03:00:00Z'));
  const meta = { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false };
  const failed = assembleStats({ days: 7, version: 'all' }, bounds, { summary: rows.summary, daily: rows.daily, breakdown: rows.breakdown, site: null },
    { ...meta, degraded: true, sectionErrors: { site: { code: 'POSTHOG_ERROR', message: '조회 실패' } } });
  assert.equal(failed.summary.active, 5); assert.equal(failed.site, null); assert.equal(failed.problems.site, '조회 실패'); assert.equal(failed.degraded, true);
  assert.equal('sectionErrors' in failed, false);   // 원본 진단 정보는 응답에 싣지 않는다
  const malformed = assembleStats({ days: 7, version: 'all' }, bounds, { summary: rows.summary, daily: rows.daily, breakdown: rows.breakdown, site: [['sum', '']] }, meta);
  assert.equal(malformed.summary.active, 5); assert.equal(malformed.site, null); assert.match(malformed.problems.site ?? '', /형식/);
});
test('홈페이지 쿼리만 실패하면 스냅샷은 성공하고 stale이 아니어서 무한 재조회를 만들지 않으며, 다음 조회에서 사이트만 다시 계산한다', async () => {
  const p = fakePostHog();
  p.failures.set('site', [new StatsError('POSTHOG_ERROR', '사이트 조회 실패')]);
  const first = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(first.summary.active, 5); assert.equal(first.site, null); assert.deepEqual(first.problems, { site: '사이트 조회 실패' }); assert.equal(first.audience?.total, 5);
  assert.equal(first.stale, false); assert.equal(first.degraded, true);
  const next = await p.engine.getSnapshot(config, input('fresh'));
  assert.equal(next.site?.pageviews, 12); assert.equal(next.degraded, false);
  assert.equal(p.computes(), 8);   // 첫 조회 7 + 사이트 재계산 1. 나머지 쿼리는 캐시를 쓴다.
});

// ── 고도화: 전체 기간·추이 묶기·시간대·이용자·업데이트·섹션 재시도·내보내기 ──
test('이전 기간이 수집 시작 전과 겹치면 비교하지 않는다(90일 화면의 +579% 재발 방지)', () => {
  const now = new Date('2026-12-23T03:00:00Z');
  assert.equal(periodBounds(90, now).previousFrom, null);   // 이전 90일 가운데 기록은 엿새뿐
  assert.equal(periodBounds(30, now).previousFrom, '2026-10-24T15:00:00.000Z');
  // 시작일에 딱 맞으면 비교하고, 하루라도 모자라면 비교하지 않는다.
  assert.equal(periodBounds(7, new Date('2026-10-01T03:00:00Z')).previousFrom, '2026-09-17T15:00:00.000Z');
  assert.equal(periodBounds(7, new Date('2026-09-30T03:00:00Z')).previousFrom, null);
  const meta = { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false };
  const at = (days: 7 | 90, iso: string) => assembleStats({ days, version: 'all' }, periodBounds(days, new Date(iso)), rows, meta);
  assert.equal(at(90, '2026-12-23T03:00:00Z').summary.previousActive, null);
  assert.notEqual(at(7, '2026-12-23T03:00:00Z').summary.previousActive, null);
  // 홈페이지는 이전 기간이 누락 구간(12/21~22)과 겹치지 않을 때부터 비교한다.
  assert.equal(at(7, '2026-12-23T03:00:00Z').site?.previousPageviews, null);
  assert.equal(at(7, '2027-01-04T03:00:00Z').site?.previousPageviews, null);      // 이전 기간 12/22~28
  assert.equal(at(7, '2027-01-05T03:00:00Z').site?.previousPageviews, 6);         // 이전 기간 12/23~29
});
test('최근 7일·28일은 모든 탭이 한국 자정 기준 같은 구간을 쓰고, 이전 구간은 같은 경과 시점까지만 센다', () => {
  const { queries } = buildQueries({ days: 7, version: 'all' }, new Date('2026-12-22T03:00:00Z'));
  const week = "toDateTime('2026-12-15 15:00:00', 'UTC')", before = "toDateTime('2026-12-08 15:00:00', 'UTC')", elapsed = 'timestamp <= toDateTime(now()) - INTERVAL 7 DAY';
  assert.ok(queries.release.includes(`countIf(seen >= ${week})`));
  assert.doesNotMatch(queries.release, /INTERVAL 7 DAY/);
  assert.ok(queries.audience.includes(`countIf(timestamp >= ${before} AND timestamp < ${week} AND ${elapsed}) AS before7`));
  for (const part of [`timestamp >= ${week}`, `timestamp < ${week} AND ${elapsed}`, `timestamp >= ${before}`]) assert.ok(queries.summary.includes(part), part);
});
test('평균에서 집계 중인 오늘을 빼고, 요일별 횟수가 다른 기간은 하루 평균으로 비교한다', () => {
  const daily = fillDays('2026-12-20T15:00:00Z', 3, [['2026-12-21', 40, 0, 90, 9, 9, 0], ['2026-12-22', 44, 0, 90, 9, 9, 0], ['2026-12-23', 1, 0, 1, 1, 1, 0]]);
  assert.equal(summarizeDaily(daily).averageActive, 42);
  assert.equal(summarizeDaily(daily.slice(2)).averageActive, 1);   // 오늘뿐이면 오늘 값
  assert.equal(toTrend(daily, 'week', ['active'] as const, ['active'], '2026-12-23')[0].active, 42);
  assert.equal(toTrend(daily, 'week', ['active', 'minutes'] as const, ['active'], '2026-12-23')[0].minutes, 181);   // 합계에는 오늘도 넣는다
  // 월요일 두 번·화요일 한 번: 합계는 월요일이 크지만 하루 평균은 화요일이 크다.
  const span = fillDays('2026-12-13T15:00:00Z', 8, [['2026-12-14', 9, 0, 50, 9, 5, 0], ['2026-12-15', 9, 0, 80, 9, 8, 0], ['2026-12-21', 9, 0, 50, 9, 5, 0]]);
  const cells = averageHourly(splitHourly([[1, 9, 100, 10, 9], [2, 9, 80, 8, 9]]), span);
  assert.deepEqual([cells[9].minutes, cells[33].minutes, cells[9].sessions, cells[9].installs, cells[10].minutes], [50, 80, 5, 9, null]);
});
test('모든 쿼리는 PostHog(HogQL)에서 실제 실행이 확인된 함수만 쓴다', () => {
  // toUInt64는 HogQL이 지원하지 않아 홈페이지 섹션이 늘 실패했다. 새 함수를 쓰려면 PostHog에서 먼저 실행해 보고 여기에 더한다.
  const verified = new Set(['uniqExactIf', 'uniqExact', 'countIf', 'count', 'maxIf', 'minIf', 'max', 'sum', 'sumIf', 'argMax', 'toFloat', 'toInt', 'toString', 'toDate', 'toDateTime', 'toTimeZone', 'toUnixTimestamp',
    'toDayOfWeek', 'toHour', 'dateDiff', 'now', 'if', 'coalesce', 'nullIf', 'concat', 'has', 'groupUniqArray', 'arrayMax', 'arrayMin', 'arrayCount', 'arrayExists']);
  for (const days of [1, 90, 'all'] as const) {
    for (const [name, sql] of Object.entries(buildQueries({ days, version: '6.1.1' }).queries)) {
      const used = [...sql.replace(/'[^']*'/g, "''").matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\(/g)].map(m => m[1]);
      assert.deepEqual([...new Set(used)].filter(f => !verified.has(f)), [], `${name} (${days})`);
    }
  }
});
test('전체 기간은 수집 시작일부터 오늘까지이고, 이전 기간과 비교하지 않으며, 92일을 넘으면 주 단위로 묶는다', () => {
  const all = periodBounds('all', new Date('2026-12-22T03:00:00Z'));
  assert.deepEqual([all.from, all.through, all.previousFrom, all.dayCount, all.granularity], ['2026-09-17T15:00:00.000Z', '2026-12-22', null, 96, 'week']);
  assert.equal(periodBounds('all', new Date(`${ALL_TIME_START_KST}T03:00:00Z`)).dayCount, 1);
  assert.deepEqual([periodBounds(90).granularity, periodBounds(90).dayCount], ['day', 90]);
  const { queries } = buildQueries({ days: 'all', version: 'all' }, new Date('2026-12-22T03:00:00Z'));
  assert.doesNotMatch(queries.summary, /INTERVAL/);
  assert.match(queries.daily, /LIMIT 97$/);
  const meta = { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false };
  const data = assembleStats({ days: 'all', version: 'all' }, all, rows, meta);
  assert.equal(data.summary.previousActive, null); assert.equal(data.site?.previousPageviews, null); assert.equal(data.daily.length, 96);
  assert.equal(comparePct(5, null), null); assert.equal(comparePct(5, 0), null); assert.equal(comparePct(6, 4), 50);
});
test('주 단위 추이: 고유 설치는 기록 있는 날의 평균, 횟수는 합계, 미관측 주는 null, 첫·마지막 주는 기간 안 날짜만', () => {
  const daily = fillDays('2026-12-17T15:00:00Z', 12, [['2026-12-18', 4, 0, 10, 9, 2, 0], ['2026-12-21', 6, 0, 30, 9, 3, 0], ['2026-12-22', 3, 0, 5, 9, 1, 0]]);
  const week = toTrend(daily, 'week', ['active', 'minutes'] as const, ['active']);
  assert.deepEqual(week.map(w => [w.start, w.end, w.spanDays, w.active, w.minutes]), [
    ['2026-12-18', '2026-12-20', 3, 4, 10], ['2026-12-21', '2026-12-27', 7, 4.5, 35], ['2026-12-28', '2026-12-29', 2, null, null],
  ]);
  assert.equal(toTrend(daily, 'day', ['active'] as const, ['active']).length, 12);
  const facts = summarizeDaily(daily);
  assert.deepEqual([facts.averageActive, facts.peak, facts.usedDays, facts.today?.active], [4.3, { date: '2026-12-21', active: 6 }, 3, null]);
});
test('시간대 집계는 7×24칸이고 기록 없는 칸은 null이며, 잘못된 요일·시각은 실패한다', () => {
  const cells = splitHourly([[1, 9, 60, 6, 5], [7, 23, 0, 1, 0]]);
  assert.equal(cells.length, 168);
  assert.deepEqual(cells[9], { weekday: 1, hour: 9, minutes: 60, sessions: 6, installs: 5 });
  assert.equal(cells[167].minutes, 0); assert.equal(cells[0].minutes, null);
  for (const bad of [[0, 9, 1, 1, 1], [8, 9, 1, 1, 1], [1, 24, 1, 1, 1], [1, 9, 1, 1]]) assert.throws(() => splitHourly([bad]));
});
test('이용자 집계: 열 순서가 이름과 맞고, 아직 끝나지 않은 날은 유지율 분모에서 빠지며, 서로 맞지 않는 값은 실패한다', () => {
  const { queries } = buildQueries({ days: 7, version: '6.1.1' }, new Date('2026-12-22T03:00:00Z'));
  const columns = queries.audience.slice('SELECT '.length, queries.audience.indexOf('\n      FROM (')).split(/, (?=countIf|count\(|sum)/);
  assert.equal(columns.length, AUDIENCE_COLUMNS.length);
  assert.equal(columns[AUDIENCE_COLUMNS.indexOf('cohort7')], 'countIf(oldest > 7)');   // 오늘이 7일째인 설치는 제외
  assert.equal(columns[AUDIENCE_COLUMNS.indexOf('onDay7')], 'countIf(oldest > 7 AND has(ages, oldest - 7))');
  assert.equal(columns[AUDIENCE_COLUMNS.indexOf('l28_28')], 'countIf(used28 = 28)');
  assert.doesNotMatch(queries.audience, /app_version/);
  assert.equal(queries.audience, buildQueries({ days: 'all', version: 'all' }, new Date('2026-12-22T03:00:00Z')).queries.audience);   // 조건이 달라도 같은 캐시
  const a = splitAudience(rows.audience);
  assert.deepEqual(a.retention[0], { day: 1, cohort: 4, onDay: 2, since: 3 }); assert.equal(a.l28.length, 28); assert.equal(a.recency.length, 4);
  assert.throws(() => splitAudience([]));
  assert.throws(() => splitAudience([audienceRow({ total: 5 }).slice(1)]));
  assert.throws(() => splitAudience([audienceRow({ total: 5, cohort1: 1, onDay1: 2, since1: 2 })]));
  assert.throws(() => splitAudience([audienceRow({ total: 1, week: 3, month: 2 })]));
});
test('업데이트·수신 집계: 버전 필터 없이 읽고, 흐름이 맞지 않거나 알 수 없는 행이면 실패한다', () => {
  const { queries } = buildQueries({ days: 7, version: '6.1.1' });
  assert.doesNotMatch(queries.release, /app_version = /);
  assert.match(queries.release, new RegExp(`LIMIT ${RELEASE_LIMIT}$`));
  const r = splitRelease(rows.release);
  assert.deepEqual([r.updateStarted, r.updateSeen, r.updateFailed], [2, 1, 1]);
  assert.deepEqual(r.coverage, [{ event: 'active_minute', count: 100, installs: 5, total: 100, lastSeen: '2026-09-28T03:00:00.000Z' }]);
  assert.deepEqual(splitRelease([['upd', '', 0, 0, 0, 0], ['cur', '6.0.0', 3, 1, 0, 0], ['cur', '6.1.1', 3, 1, 0, 0]]).current.map(v => v.version), ['6.1.1', '6.0.0']);
  assert.throws(() => splitRelease([['cur', '6.1.1', 1, 1, 0, 0]]));
  assert.throws(() => splitRelease([['upd', '', 1, 2, 0, 0]]));
  assert.throws(() => splitRelease([['upd', '', 1, 1, 0, 0], ['zzz', '', 1, 1, 0, 0]]));
});
test('홈페이지 수집 상태: 최근 기록이 있으면 정상, 시행 이틀 안이면 대기, 그 뒤로 48시간 비면 중단 의심', () => {
  assert.equal(siteCollection({ recent48h: 1 }, '2026-12-30T00:00:00Z'), 'ok');
  assert.equal(siteCollection({ recent48h: 0 }, '2026-12-22T14:00:00Z'), 'waiting');
  assert.equal(siteCollection({ recent48h: 0 }, '2026-12-22T15:00:00Z'), 'stopped');
});
test('나중에 생긴 기능은 지원 버전이 관측됐을 때만 0으로 본다', () => {
  const versions = [{ key: '5.6.5', installs: 1, minutes: 1 }];
  assert.equal(supportsSince({ version: 'all', versions }, '5.6.3'), true);
  assert.equal(supportsSince({ version: 'all', versions }, '6.0.0'), false);
  assert.equal(supportsSince({ version: '6.10.0', versions }, '6.9.0'), true);
  assert.equal(supportsSince({ version: '5.6.2', versions }, '5.6.3'), false);
  assert.equal(supportsSince({ version: 'all', versions: [{ key: '미확인', installs: 1, minutes: 1 }] }, '5.6.3'), false);
});
test('섹션 재시도는 허용된 이름만 받고, 그 섹션만 다시 계산한다', async () => {
  assert.deepEqual(parseInput({ mode: 'force', retrySections: ['site'] }).retrySections, ['site']);
  for (const bad of [[], ['summary'], ['site', 'site'], 'site', [1], null]) assert.throws(() => parseInput({ retrySections: bad }), JSON.stringify(bad));
  const p = fakePostHog();
  p.failures.set('audience', [new StatsError('POSTHOG_ERROR', '이용자 조회 실패')]);
  const first = await p.engine.getSnapshot(config, input('fresh'));
  assert.deepEqual(first.problems, { audience: '이용자 조회 실패' }); assert.equal(first.audience, null); assert.equal(first.site?.pageviews, 12);
  const before = p.computes();
  const retried = await p.engine.getSnapshot(config, parseInput({ days: 7, mode: 'force', retrySections: ['audience'] }));
  assert.equal(p.computes(), before + 1); assert.equal(retried.audience?.total, 5); assert.deepEqual(retried.problems, {});
});
test('내보내기는 실패를 조회 실패로, 미관측을 빈 칸으로 적고 0으로 채우지 않는다', () => {
  const bounds = periodBounds(7, new Date('2026-09-28T03:00:00Z'));
  const meta = { queriedAt: '', calculatedAt: '2026-09-28T03:00:00Z', ageMs: 0, cached: false, stale: false, revalidating: false };
  const ok = assembleStats({ days: 7, version: 'all' }, bounds, rows, meta);
  const csv = toCsv(ok).split('\r\n');
  assert.equal(csv.length, 8); assert.match(csv[1], /^"2026-09-22","","","","","","기록 없음/); assert.match(csv[7], /^"2026-09-28","5","1","100","10","0","이벤트 관측","12","4","1","0","1","2"$/);
  const sheets = buildSheets(ok);
  assert.equal(new Set(sheets.map(s => s.name)).size, sheets.length);
  for (const { name } of sheets) assert.ok(name.length <= 31 && !/[:\\/?*[\]]/.test(name), name);
  assert.equal(sheets.find(s => s.name === '기능')!.rows.length, ACTIONS.length + 1);
  assert.ok(sheets.find(s => s.name === '기능')!.rows.some(row => row[2] === 'dday_created' && row[3] === '미관측'));
  const down = assembleStats({ days: 7, version: 'all' }, bounds, { ...rows, site: null, hourly: null, audience: null, release: null }, meta);
  assert.equal(Object.keys(down.problems).length, OPTIONAL_SECTIONS.length);
  assert.match(toCsv(down), /"조회 실패"/);
  for (const name of ['요일·시간대', '이용자', '업데이트', '홈페이지', '이벤트 수신']) assert.equal(buildSheets(down).find(s => s.name === name)!.rows[0][0], '조회 실패', name);
});

const release = (tag: string, at: string, assets: [string, number][], extra: Record<string, unknown> = {}) =>
  ({ tag_name: tag, published_at: at, draft: false, prerelease: false, assets: assets.map(([name, download_count]) => ({ name, download_count })), ...extra });
test('GitHub 내려받기는 설치 파일만 세고(latest.json·서명 제외) 초안은 빼며 형식이 틀리면 실패한다', () => {
  const list = parseReleases([
    release('v6.1.0', '2026-11-20T05:27:43Z', [['latest.json', 21], ['Tidy.Task_6.1.0_x64-setup.exe', 205], ['Tidy.Task_6.1.0_x64-setup.exe.sig', 9]]),
    release('v6.1.1', '2026-12-11T03:18:12Z', [['latest.json', 3], ['Tidy.Task_6.1.1_x64-setup.exe', 8]]),
    release('v7.0.0', '2026-12-20T00:00:00Z', [['Tidy.Task_7.0.0_x64-setup.exe', 1]], { draft: true }),
    release('v6.2.0-beta', '2026-12-12T00:00:00Z', [], { prerelease: true }),
  ]);
  assert.deepEqual(list.map(r => [r.tag, r.downloads, r.assets, r.prerelease]), [
    ['v6.2.0-beta', 0, 0, true], ['v6.1.1', 8, 1, false], ['v6.1.0', 205, 1, false],
  ]);
  assert.throws(() => parseReleases({ message: 'rate limited' }));
  assert.throws(() => parseReleases([release('v1', '2026-01-01T00:00:00Z', [['a.exe', -1]])]));
  assert.throws(() => parseReleases([{ tag_name: 'v1' }]));
});
test('GitHub 조회: 10분 보관, ETag 304 재사용, 한도 초과는 0이 아닌 오류이며 하루 안의 마지막 정상값을 함께 준다', async () => {
  let clock = Date.parse('2026-12-14T03:00:00Z');
  const calls: { url: string; etag: string | null; auth: string | null }[] = [];
  let next: () => Response = () => Response.json([release('v6.1.1', '2026-12-11T03:18:12Z', [['Tidy.Task_6.1.1_x64-setup.exe', 8]])], { headers: { etag: 'W/"1"' } });
  const source = createReleaseSource({
    now: () => clock, token: () => 'gh-token',
    request: (async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(url), etag: headers.get('if-none-match'), auth: headers.get('authorization') });
      return next();
    }) as typeof fetch,
  });
  const first = await source.get();
  assert.equal(first.total, 8); assert.equal(calls.length, 1);
  assert.match(calls[0].url, /repos\/djqanrudgns12\/Tidy-Task-Local\/releases\?per_page=100&page=1$/);
  assert.equal(calls[0].auth, 'Bearer gh-token');
  clock += 5 * 60_000;
  await source.get();
  assert.equal(calls.length, 1);   // 10분 안에는 다시 묻지 않는다
  next = () => new Response(null, { status: 304 });
  const revalidated = await source.get(true);
  assert.equal(calls.length, 2); assert.equal(calls[1].etag, 'W/"1"'); assert.equal(revalidated.total, 8);
  next = () => new Response('', { status: 403, headers: { 'x-ratelimit-reset': String(Math.floor(clock / 1000) + 600) } });
  clock += 11 * 60_000;
  const limited = await source.getWithFallback();
  assert.equal(limited.stats?.total, 8); assert.match(limited.error ?? '', /한도/);
  clock += 25 * 3600_000;
  const expired = await source.getWithFallback();
  assert.equal(expired.stats, null); assert.match(expired.error ?? '', /한도/);
});
