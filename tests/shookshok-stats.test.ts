import assert from 'node:assert/strict';
import test from 'node:test';
import { createPosthogStatsEngine } from '../src/lib/posthog-stats/engine';
import { StatsError, runQuery } from '../src/lib/posthog-stats/transport';
import {
  BREAKDOWN_LIMIT,
  DETAIL_LIMIT,
  assembleShookshokStats,
  fillShookshokDays,
  parseShookshokInput,
  periodBounds,
  splitShookshokBreakdown,
  splitShookshokToolDetails,
  type ShookshokStatsData,
  type ShookshokStatsInput,
} from '../src/lib/shookshok-stats/model';
import { buildShookshokQueries } from '../src/lib/shookshok-stats/queries';

test('KST 자정 경계와 연도 경계가 일치한다', () => {
  assert.equal(periodBounds(1, new Date('2026-09-27T14:59:59Z')).through, '2026-09-27');
  assert.equal(periodBounds(1, new Date('2026-09-27T15:00:00Z')).from, '2026-09-27T15:00:00.000Z');
  assert.equal(periodBounds(7, new Date('2026-01-01T01:00:00Z')).from, '2025-12-25T15:00:00.000Z');
});

test('SQL 삽입·미허용 채널/OS/환경·알 수 없는 필드를 거부한다', () => {
  for (const bad of [
    { days: 365 },
    { version: "1.7.0' OR 1=1 --" },
    { channel: 'unknown' },
    { os: 'linux' },
    { environment: 'staging' },
    { mode: 'force_blocking' },
    { extra: true },
    [],
  ]) {
    assert.throws(() => parseShookshokInput(bad));
  }
  assert.deepEqual(
    parseShookshokInput({
      days: 30,
      version: '1.7.0',
      channel: 'win-store',
      os: 'windows',
      environment: 'test',
      mode: 'force',
    }),
    {
      days: 30,
      version: '1.7.0',
      channel: 'win-store',
      os: 'windows',
      environment: 'test',
      mode: 'force',
    },
  );
  assert.deepEqual(parseShookshokInput({}), {
    days: 7,
    version: 'all',
    channel: 'all',
    os: 'all',
    environment: 'production',
    mode: 'fresh',
  });
});

test('미관측 날짜는 null, 관측된 0은 숫자로 유지한다', () => {
  const rows = fillShookshokDays('2026-09-26T15:00:00Z', 7, [['2026-09-28', 0, 0, 0, 2]]);
  assert.equal(rows[0].dau, null);
  assert.equal(rows[1].dau, 0);
  assert.equal(rows.length, 7);
  assert.equal(rows[6].date, '2026-10-03');
});

test('buildShookshokQueries는 4개 bounded HogQL 쿼리와 필터 경계를 생성한다', () => {
  const input = parseShookshokInput({
    days: 30,
    version: '1.7.0',
    channel: 'win-nsis',
    os: 'windows',
    environment: 'production',
  });
  const { queries } = buildShookshokQueries(input, new Date('2026-12-01T05:00:00Z'));
  assert.deepEqual(Object.keys(queries), ['summary', 'daily', 'breakdown', 'toolDetails']);

  for (const sql of Object.values(queries)) {
    assert.match(sql, /properties\.environment = 'production'/);
    assert.match(sql, /\{filters\}/);
    assert.match(sql, /toDateTime\(now\(\)\)/);
    assert.match(sql, /Asia\/Seoul/);
  }
  assert.match(queries.daily, /LIMIT 90$/);
  assert.match(queries.breakdown, new RegExp(`LIMIT ${BREAKDOWN_LIMIT}$`));
  assert.match(queries.toolDetails, new RegExp(`LIMIT ${DETAIL_LIMIT}$`));
  assert.match(queries.toolDetails, /capture_completed/);
  assert.match(queries.toolDetails, /JSONExtract\(coalesce\(nullIf\(toString\(properties\.tools\), ''\), '\[\]'\), 'Array\(String\)'\)/);
  assert.match(queries.toolDetails, /draw_session_finished/);
  assert.match(queries.toolDetails, /update_action/);
});

test('assembleShookshokStats는 5대 불변식과 12대 도구·세부 지표를 정확히 조립한다', () => {
  const input = parseShookshokInput({ days: 7, environment: 'production' });
  const now = new Date('2026-12-01T05:00:00Z');
  const bounds = periodBounds(7, now);

  const dailyRows = [
    ['2026-11-28', 4, 20, 6, 40],
    ['2026-11-30', 7, 35, 9, 70],
    ['2026-12-01', 5, 25, 7, 50],
  ];
  const breakdownRows = [
    ['ver', '1.7.0', 60, 12],
    ['ver', '1.6.1', 20, 4],
    ['ch', 'win-store:windows', 45, 9],
    ['ch', 'win-nsis:windows', 25, 5],
    ['ch', 'mac-app:macos', 10, 2],
    ['tool', 'capture_region', 32, 11],
    ['tool', 'draw', 28, 8],
    ['err', 'updater:sha256_mismatch', 2, 2],
  ];
  const detailRows = [
    ['capture', 'region:clipboard:png', 19, 9],
    ['draw', 'draw:strokes=6-20:suggest_ok', 12, 7],
    ['update', 'popup_shown:win-nsis', 5, 4],
  ];

  const data = assembleShookshokStats(
    input,
    bounds,
    {
      summary: [[5, 16, 8, 2, 80, 22, 14, 2, 160, '2026-12-01T04:55:00Z']],
      daily: dailyRows,
      breakdown: breakdownRows,
      toolDetails: detailRows,
    },
    { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false },
  );

  const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  // 5대 불변식 확인
  assert.equal(sum(data.daily.map(d => d.minutes)), data.summary.minutes);
  assert.equal(sum(data.daily.map(d => d.dau)), data.summary.activeInstallDays);
  assert.equal(Math.max(0, ...data.daily.map(d => d.dau ?? 0)), data.summary.peakDau);
  assert.equal(sum(data.versions.map(v => v.minutes)), data.summary.minutes);
  assert.equal(sum(data.channels.map(c => c.minutes)), data.summary.minutes);

  assert.equal(data.summary.todayDau, 5);
  assert.equal(data.summary.peakDau, 7);
  assert.equal(data.summary.avgDau, 5.3);
  assert.equal(data.summary.prevAvgDau, 4);
  assert.equal(data.channels[0].channel, 'win-store');
  assert.equal(data.channels[0].os, 'windows');
  assert.equal(data.tools[0].key, 'capture_region');
  assert.equal(data.errors[0].code, 'updater:sha256_mismatch');
  assert.equal(data.toolDetails.length, 3);
});

test('행 상한·형식 오류를 차단하고 공용 실행기가 SWR 및 INVALID_RESULT 캐시 무효화를 처리한다', async () => {
  assert.throws(() =>
    splitShookshokBreakdown(Array.from({ length: BREAKDOWN_LIMIT }, () => ['tool', 'draw', 1, 1])),
  );
  assert.throws(() =>
    splitShookshokToolDetails(Array.from({ length: DETAIL_LIMIT }, () => ['draw', 'x', 1, 1])),
  );

  let clock = Date.parse('2026-12-01T05:00:00Z');
  let forceCalls = 0;
  const engine = createPosthogStatsEngine<
    ShookshokStatsInput,
    ReturnType<typeof buildShookshokQueries>['queries'],
    ReturnType<typeof buildShookshokQueries>['bounds'],
    ShookshokStatsData
  >({
    now: () => clock,
    buildQueries: buildShookshokQueries,
    assemble: assembleShookshokStats,
    run: async (_cfg, sql, refresh) => {
      if (refresh === 'force_cache') return null;
      forceCalls += 1;
      if (sql.includes('UNION ALL')) {
        return { results: [['ver', '1.7.0', 10, 2], ['ch', 'win-store:windows', 10, 2]], last_refresh: new Date(clock).toISOString() };
      }
      if (sql.includes('capture_completed')) {
        return { results: [], last_refresh: new Date(clock).toISOString() };
      }
      if (sql.includes('ORDER BY 1')) {
        return { results: [['2026-12-01', 2, 10, 3, 20]], last_refresh: new Date(clock).toISOString() };
      }
      return { results: [[2, 2, 0, 0, 10, 3, 1, 0, 20, new Date(clock).toISOString()]], last_refresh: new Date(clock).toISOString() };
    },
  });

  const cfg = { key: 'k', project: '999999' };
  const input = parseShookshokInput({ days: 7 });
  const first = await engine.getSnapshot(cfg, input);
  assert.equal(first.summary.minutes, 10);
  assert.equal(forceCalls, 4);

  const second = await engine.getSnapshot(cfg, input);
  assert.equal(second.cached, true);
  assert.equal(forceCalls, 4);

  // 권한 오류는 즉시 실패하며 runQuery는 쿼리 이름을 body.name에 포함한다
  await assert.rejects(
    () =>
      runQuery(
        cfg,
        'SELECT 1',
        'force_blocking',
        new AbortController().signal,
        (async (_u, init) => {
          assert.equal(JSON.parse(String(init?.body)).name, 'Calentask 슉쇽 통계');
          return new Response('', { status: 403 });
        }) as typeof fetch,
        'Calentask 슉쇽 통계',
      ),
    (err: unknown) => err instanceof StatsError && err.code === 'POSTHOG_ACCESS',
  );
});
