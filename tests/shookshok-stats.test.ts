import assert from 'node:assert/strict';
import test from 'node:test';
import { createPosthogStatsEngine } from '../src/lib/posthog-stats/engine';
import { StatsError, runQuery } from '../src/lib/posthog-stats/transport';
import {
  SHOOKSHOK_EVENTS,
  SHOOKSHOK_TOOL_CATALOG,
  formatShookshokDetailLabel,
} from '../src/lib/shookshok-stats/catalog';
import {
  BREAKDOWN_LIMIT,
  DETAIL_LIMIT,
  OPTIONAL_SECTIONS,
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

test('SQL 삽입·미허용 채널/OS/Arch/환경·알 수 없는 필드를 거부한다', () => {
  for (const bad of [
    { days: 365 },
    { version: "1.7.0' OR 1=1 --" },
    { channel: 'unknown' },
    { os: 'linux' },
    { arch: 'mips' },
    { environment: 'staging' },
    { mode: 'force_blocking' },
    { retrySections: ['summary'] },
    { extra: true },
    [],
  ]) {
    assert.throws(() => parseShookshokInput(bad));
  }
  assert.deepEqual(
    parseShookshokInput({
      days: 30,
      version: '1.8.4',
      channel: 'win-store',
      os: 'windows',
      arch: 'x86_64',
      environment: 'test',
      mode: 'force',
      retrySections: ['workflowDetails', 'workflowDetails'],
    }),
    {
      days: 30,
      version: '1.8.4',
      channel: 'win-store',
      os: 'windows',
      arch: 'x86_64',
      environment: 'test',
      mode: 'force',
      retrySections: ['workflowDetails'],
    },
  );
  assert.deepEqual(parseShookshokInput({}), {
    days: 7,
    version: 'all',
    channel: 'all',
    os: 'all',
    arch: 'all',
    environment: 'production',
    mode: 'fresh',
  });
});

test('미관측 날짜는 null, 관측된 0은 숫자로 유지한다', () => {
  const rows = fillShookshokDays('2026-09-26T15:00:00Z', 7, [['2026-09-28', 0, 0, 0, 1, 0, 2]]);
  assert.equal(rows[0].dau, null);
  assert.equal(rows[1].dau, 0);
  assert.equal(rows[1].appStarted, 1);
  assert.equal(rows.length, 7);
  assert.equal(rows[6].date, '2026-10-03');
});

test('36종 표준 이벤트와 12대 도구 카탈로그가 누락 없이 정의되어 있고 한글 라벨 번역이 동작한다', () => {
  assert.equal(SHOOKSHOK_EVENTS.length, 36);
  assert.equal(new Set(SHOOKSHOK_EVENTS.map(e => e.name)).size, 36);
  assert.equal(SHOOKSHOK_TOOL_CATALOG.length, 12);
  assert.equal(formatShookshokDetailLabel('capture', 'region:copy:png').label, '범위 캡처 · 클립보드 복사 (PNG)');
  assert.equal(formatShookshokDetailLabel('capture', 'quick:screen').label, '빠른 캡처 · 전체 화면');
  assert.equal(formatShookshokDetailLabel('board', 'tpl:white-dot').label, '칠판 · 도트 백지');
});

test('buildShookshokQueries는 6개 타입 안전 HogQL 쿼리를 생성하고 raw boolean 비교를 쓰지 않는다', () => {
  const input = parseShookshokInput({
    days: 30,
    version: '1.8.4',
    channel: 'win-nsis',
    os: 'windows',
    arch: 'x86_64',
    environment: 'production',
  });
  const { queries } = buildShookshokQueries(input, new Date('2026-12-01T05:00:00Z'));
  assert.deepEqual(Object.keys(queries), ['summary', 'daily', 'breakdown', 'hourly', 'workflowDetails', 'uxAndRelease']);

  for (const sql of Object.values(queries)) {
    assert.match(sql, /toString\(properties\.environment\).*production/);
    assert.match(sql, /toDateTime\(now\(\)\)/);
    assert.match(sql, /Asia\/Seoul/);
    // NO_COMMON_TYPE 유발하는 raw boolean 비교 금지
    assert.doesNotMatch(sql, /properties\.[a-zA-Z0-9_]+\s*=\s*(true|false)/);
    // win-nsis 선택 시 레거시 win-exe 호환 포함
    assert.match(sql, /IN \('win-nsis', 'win-exe'\)/);
    // production 스모크 win_exe 제외
    assert.match(sql, /!= 'win_exe'/);
  }
  assert.match(queries.daily, /LIMIT 90$/);
  assert.match(queries.hourly, /LIMIT 24$/);
  assert.match(queries.breakdown, new RegExp(`LIMIT ${BREAKDOWN_LIMIT}$`));
  assert.match(queries.workflowDetails, new RegExp(`LIMIT ${DETAIL_LIMIT}$`));
  assert.match(queries.workflowDetails, /arraySort\(JSONExtract/);
  assert.match(queries.workflowDetails, /capture_toast_action/);
  assert.match(queries.workflowDetails, /topmost_action/);
  assert.match(queries.workflowDetails, /'win-exe', 'win-nsis'/);
  assert.match(queries.breakdown, /'win-exe', 'win-nsis'/);
  assert.match(queries.breakdown, /'x64', 'x86_64'/);
  assert.match(queries.uxAndRelease, /'win-exe', 'win-nsis'/);
  assert.match(queries.uxAndRelease, /countIf\(event = 'board_session_finished'\) > 0/);
  assert.match(queries.uxAndRelease, /onboarding_step/);
  assert.match(queries.uxAndRelease, /settings_action/);
});

test('assembleShookshokStats는 5대 불변식·12대 도구·레거시 win-exe 정규화·36종 커버리지를 정확히 조립한다', () => {
  const input = parseShookshokInput({ days: 7, environment: 'production' });
  const now = new Date('2026-12-01T05:00:00Z');
  const bounds = periodBounds(7, now);

  const dailyRows = [
    ['2026-11-28', 4, 20, 6, 3, 0, 40],
    ['2026-11-30', 7, 35, 9, 5, 1, 70],
    ['2026-12-01', 5, 25, 7, 4, 1, 50],
  ];
  const breakdownRows = [
    ['ver', '1.8.4', 60, 12],
    ['ver', '1.8.1', 20, 4],
    ['ch', 'win-store:windows:x86_64', 45, 9],
    ['ch', 'win-nsis:windows:x86_64', 20, 4],
    ['ch', 'win-exe:windows:x86_64', 5, 1],
    ['ch', 'mac-app:macos:aarch64', 10, 2],
    ['tool', 'capture_region', 32, 11],
    ['tool', 'draw', 28, 8],
    ['err', 'updater:sha256_mismatch', 2, 2],
  ];
  const detailRows = [
    ['capture', 'region:copy:png', 19, 9],
    ['draw', 'draw:strokes=6-20:suggest_ok', 12, 7],
    ['update', 'popup_shown:win-nsis', 5, 4],
  ];
  const uxRows = [
    ['ev_cov', 'active_minute', 80, 16, '2026-12-01T04:55:00Z'],
    ['ev_cov', 'capture_completed', 19, 9, '2026-12-01T04:50:00Z'],
    ['onb', 'welcome', 3, 3, ''],
    ['onb', 'completed', 2, 2, ''],
    ['set', 'board.defaultTemplate', 4, 2, 'updated'],
    ['upd', 'popup_shown', 3, 2, 'win-nsis:'],
    ['upd', 'popup_shown', 2, 2, 'win-exe:'],
    ['upg', '1.8.4', 5, 4, '1.8.1'],
    ['cap_f', 'capture_started', 25, 9, ':plain'],
    ['cap_f', 'capture_completed', 19, 9, ':plain'],
  ];

  const data = assembleShookshokStats(
    input,
    bounds,
    {
      summary: [[5, 16, 8, 2, 80, 22, 14, 2, 160, '2026-12-01T04:55:00Z', 12, 10, 11]],
      daily: dailyRows,
      breakdown: breakdownRows,
      hourly: [[9, 4, 25, 6]],
      workflowDetails: detailRows,
      uxAndRelease: uxRows,
    },
    { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false },
  );

  const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  assert.equal(sum(data.daily.map(d => d.minutes)), data.summary.minutes);
  assert.equal(sum(data.daily.map(d => d.dau)), data.summary.activeInstallDays);
  assert.equal(Math.max(0, ...data.daily.map(d => d.dau ?? 0)), data.summary.peakDau);
  assert.equal(sum(data.versions.map(v => v.minutes)), data.summary.minutes);
  assert.equal(sum(data.channels.map(c => c.minutes)), data.summary.minutes);

  assert.equal(data.tools.length, 12);
  assert.equal(data.observedToolsCount, 2);
  // win-exe 레거시가 win-nsis로 병합 합산됨
  const winNsis = data.channels.find(c => c.channel === 'win-nsis');
  assert.equal(winNsis?.minutes, 25);
  assert.equal(data.updateActions.length, 1);
  assert.equal(data.updateActions[0]?.updateChannel, 'win-nsis');
  assert.equal(data.updateActions[0]?.count, 5);
  assert.equal(data.captureFunnel.started, 25);
  assert.equal(data.captureFunnel.completed, 19);
  assert.equal(data.eventCoverage.length, 36);
  assert.equal(data.eventCoverage.filter(e => e.observed).length, 2);
  assert.equal(data.hourly[9].minutes, 25);
  assert.equal(data.sections.workflowDetails, 'ok');
});

test('행 상한 소프트 클램핑, Tier 2 부분 실패 격리, 400 비재시도 분류가 동작한다', async () => {
  const bd = splitShookshokBreakdown(Array.from({ length: BREAKDOWN_LIMIT }, (_, i) => ['tool', `t_${i}`, 1, 1]));
  assert.equal(bd.truncated, true);
  const wf = splitShookshokToolDetails(Array.from({ length: DETAIL_LIMIT }, (_, i) => ['draw', `m_${i}`, 1, 1]));
  assert.equal(wf.truncated, true);

  let clock = Date.parse('2026-12-01T05:00:00Z');
  let forceCalls = 0;
  const engine = createPosthogStatsEngine<
    ShookshokStatsInput,
    ReturnType<typeof buildShookshokQueries>['queries'],
    ReturnType<typeof buildShookshokQueries>['bounds'],
    ShookshokStatsData,
    typeof OPTIONAL_SECTIONS[number]
  >({
    now: () => clock,
    buildQueries: buildShookshokQueries,
    assemble: assembleShookshokStats,
    optionalKeys: OPTIONAL_SECTIONS,
    staleIfError: true,
    runSection: async (_cfg, sql, refresh, _signal, section) => {
      if (refresh === 'force_cache') return null;
      forceCalls += 1;
      if (section === 'workflowDetails') {
        throw new StatsError('POSTHOG_QUERY_INVALID', 'bad sql', 502, false, undefined, {
          section: 'workflowDetails',
          upstreamStatus: 400,
        });
      }
      if (section === 'breakdown') {
        return { results: [['ver', '1.8.4', 10, 2], ['ch', 'win-store:windows:x86_64', 10, 2]], last_refresh: new Date(clock).toISOString() };
      }
      if (section === 'daily') {
        return { results: [['2026-12-01', 2, 10, 3, 2, 0, 20]], last_refresh: new Date(clock).toISOString() };
      }
      if (section === 'hourly') {
        return { results: [[10, 2, 10, 3]], last_refresh: new Date(clock).toISOString() };
      }
      if (section === 'uxAndRelease') {
        return { results: [], last_refresh: new Date(clock).toISOString() };
      }
      return { results: [[2, 2, 0, 0, 10, 3, 1, 0, 20, new Date(clock).toISOString(), 2, 1, 2]], last_refresh: new Date(clock).toISOString() };
    },
  });

  const cfg = { key: 'k', project: '999999' };
  const input = parseShookshokInput({ days: 7 });
  const partial = await engine.getSnapshot(cfg, input);
  assert.equal(partial.degraded, true);
  assert.equal(partial.summary.minutes, 10);
  assert.equal(partial.sections.workflowDetails, 'error');
  assert.equal(partial.sections.hourly, 'ok');
  assert.equal(partial.sectionErrors?.workflowDetails?.code, 'POSTHOG_QUERY_INVALID');
  assert.equal(forceCalls, 6);

  // HTTP 400 응답은 POSTHOG_QUERY_INVALID + retryable=false 로 분류된다
  await assert.rejects(
    () =>
      runQuery(
        cfg,
        'SELECT 1',
        'force_blocking',
        new AbortController().signal,
        (async () =>
          new Response(JSON.stringify({ type: 'validation_error', detail: 'NO_COMMON_TYPE' }), { status: 400 })) as typeof fetch,
        { queryName: 'Calentask 슉쇽 통계', filterTestAccounts: false, section: 'workflowDetails' },
      ),
    (err: unknown) =>
      err instanceof StatsError &&
      err.code === 'POSTHOG_QUERY_INVALID' &&
      err.retryable === false &&
      err.diagnostic?.upstreamStatus === 400 &&
      err.diagnostic?.section === 'workflowDetails',
  );
});

test('computeConcurrency: 6 옵션은 6개 쿼리를 동시에 실행한다', async () => {
  let active = 0;
  let peak = 0;
  const concurrentEngine = createPosthogStatsEngine<
    ShookshokStatsInput,
    ReturnType<typeof buildShookshokQueries>['queries'],
    ReturnType<typeof buildShookshokQueries>['bounds'],
    ShookshokStatsData,
    typeof OPTIONAL_SECTIONS[number]
  >({
    computeConcurrency: 6,
    buildQueries: buildShookshokQueries,
    assemble: assembleShookshokStats,
    optionalKeys: OPTIONAL_SECTIONS,
    runSection: async (_cfg, _sql, refresh, _signal, section) => {
      if (refresh === 'force_cache') return null;
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 20));
      active -= 1;
      if (section === 'daily') return { results: [], last_refresh: '2026-12-01T05:00:00Z' };
      if (section === 'breakdown') return { results: [], last_refresh: '2026-12-01T05:00:00Z' };
      if (section === 'hourly' || section === 'workflowDetails' || section === 'uxAndRelease') {
        return { results: [], last_refresh: '2026-12-01T05:00:00Z' };
      }
      return { results: [[0, 0, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 0]], last_refresh: '2026-12-01T05:00:00Z' };
    },
  });
  await concurrentEngine.getSnapshot({ key: 'k', project: '999999' }, parseShookshokInput({ days: 7, mode: 'force' }));
  assert.equal(peak, 6);
});
