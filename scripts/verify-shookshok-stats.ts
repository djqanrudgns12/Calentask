/** 실제 서버 환경변수로 슉쇽 PostHog 7개 쿼리(앱 6 + 안내 사이트 1)·불변식·부분 격리·필터 조합을 검증한다. */
import { loadEnvConfig } from '@next/env';
import { createPosthogStatsEngine } from '../src/lib/posthog-stats/engine';
import { runQuery } from '../src/lib/posthog-stats/transport';
import {
  OPTIONAL_SECTIONS,
  PERIODS,
  assembleShookshokStats,
  parseShookshokInput,
  splitShookshokBreakdown,
  type ShookshokStatsData,
  type ShookshokStatsInput,
} from '../src/lib/shookshok-stats/model';
import { buildShookshokQueries } from '../src/lib/shookshok-stats/queries';

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`검증 실패: ${message}`);
}

const ms = (from: number) => `${Math.round(performance.now() - from)}ms`;

async function main() {
  loadEnvConfig(process.cwd());
  const key =
    process.env.SHOOKSHOK_POSTHOG_PERSONAL_API_KEY?.trim() ||
    process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const project = process.env.SHOOKSHOK_POSTHOG_PROJECT_ID?.trim();
  if (!key || !project || !/^\d+$/.test(project)) {
    throw new Error('SHOOKSHOK_POSTHOG_PROJECT_ID 및 PostHog 개인 API 키 환경변수가 필요합니다.');
  }
  const allowed = (
    process.env.SHOOKSHOK_STATS_ALLOWED_USER_IDS ||
    process.env.STATS_ALLOWED_USER_IDS ||
    process.env.TIDY_STATS_ALLOWED_USER_IDS
  )
    ?.split(',')
    .filter(v => v.trim());
  if (!allowed?.length) {
    throw new Error('SHOOKSHOK_STATS_ALLOWED_USER_IDS 또는 TIDY_STATS_ALLOWED_USER_IDS 설정이 필요합니다.');
  }
  const config = { key, project };

  const past = new Date(Date.now() - 2 * 86400_000);
  const envArg = process.argv.includes('--test') ? 'test' : 'production';
  const input = parseShookshokInput({ days: 30, environment: envArg });
  const { bounds, queries } = buildShookshokQueries(input, past);

  const results: Record<string, unknown[][]> = {};
  for (const [name, sql] of Object.entries(queries)) {
    const started = performance.now();
    const result = await runQuery(config, sql, 'force_blocking', AbortSignal.timeout(40_000), undefined, {
      queryName: 'Calentask 슉쇽 통계',
      filterTestAccounts: false,
      section: name,
    });
    results[name] = result.results;
    console.log(`${name}: 정상 (${result.results.length}행, ${ms(started)})`);
  }

  const data = assembleShookshokStats(
    input,
    bounds,
    {
      summary: results.summary,
      daily: results.daily,
      breakdown: results.breakdown,
      hourly: results.hourly,
      workflowDetails: results.workflowDetails,
      uxAndRelease: results.uxAndRelease,
      site: results.site,
    },
    { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false },
  );

  const sum = (values: (number | null)[]) => values.reduce<number>((a, v) => a + (v ?? 0), 0);
  check(sum(data.daily.map(d => d.minutes)) === data.summary.minutes, '일별 활동 분 합계 = 종합 활동 분');
  check(sum(data.daily.map(d => d.dau)) === data.summary.activeInstallDays, '일별 DAU 합계 = 활성 설치·일');
  check(Math.max(0, ...data.daily.map(d => d.dau ?? 0)) === data.summary.peakDau, '일별 최대 DAU = 최고 DAU');
  check(sum(data.versions.map(v => v.minutes)) === data.summary.minutes, '버전별 활동 분 합계 = 종합 활동 분');
  check(sum(data.channels.map(c => c.minutes)) === data.summary.minutes, '채널별 활동 분 합계 = 종합 활동 분');
  console.log('5대 불변식 정상:', {
    environment: envArg,
    todayDau: data.summary.todayDau,
    avgDau: data.summary.avgDau,
    peakDau: data.summary.peakDau,
    activeInstallDays: data.summary.activeInstallDays,
    minutes: data.summary.minutes,
    observedTools: data.observedToolsCount,
    versions: data.versions.length,
    channels: data.channels.length,
    details: data.toolDetails.length,
    observedEvents: data.eventCoverage.filter(e => e.observed).length,
  });

  check(data.site !== null, '사이트 섹션 조립 성공');
  const site = data.site!;
  check(sum(site.daily.map(d => d.pageviews)) === site.pageviews, '사이트 일별 조회 합계 = 종합 조회');
  check(sum(site.daily.map(d => d.downloadClicks)) === site.downloadClicks, '사이트 일별 내려받기 클릭 합계 = 종합 클릭');
  check(sum(site.pages.map(p => p.count)) === site.pageviews || site.pages.length >= 60, '페이지별 조회 합계 = 종합 조회');
  check(sum(site.downloadTargets.map(t => t.count)) === site.downloadClicks || site.downloadTargets.length >= 20, '설치본별 클릭 합계 = 종합 클릭');
  check(!data.eventCoverage.some(e => e.event.startsWith('site_')), '앱 커버리지에 사이트 이벤트 미포함');
  console.log('사이트 불변식 정상:', {
    pageviews: site.pageviews,
    visits: site.visits,
    downloadClicks: site.downloadClicks,
    observedDays: site.observedDays,
    firstObservedDay: site.firstObservedDay,
  });

  const topVer = data.versions.find(v => /^\d+\.\d+\.\d+/.test(v.key));
  if (topVer) {
    const filtered = buildShookshokQueries(parseShookshokInput({ days: 30, version: topVer.key, environment: envArg }), past);
    const verSummary = await runQuery(config, filtered.queries.summary, 'force_blocking', AbortSignal.timeout(40_000), undefined, {
      filterTestAccounts: false,
    });
    const verBreakdown = splitShookshokBreakdown(
      (await runQuery(config, filtered.queries.breakdown, 'force_blocking', AbortSignal.timeout(40_000), undefined, {
        filterTestAccounts: false,
      })).results,
    );
    check(Number(verSummary.results[0][4]) === topVer.minutes, '선택 버전 활동 분 일치');
    check(verBreakdown.versions.length === data.versions.length, '버전 필터 적용 시에도 버전 목록 유지');
    console.log('버전 필터 검증 정상');
  }

  const engine = createPosthogStatsEngine<
    ShookshokStatsInput,
    ReturnType<typeof buildShookshokQueries>['queries'],
    ReturnType<typeof buildShookshokQueries>['bounds'],
    ShookshokStatsData,
    typeof OPTIONAL_SECTIONS[number]
  >({
    runSection: (cfg, sql, refresh, signal, section) =>
      runQuery(cfg, sql, refresh, signal, undefined, {
        queryName: 'Calentask 슉쇽 통계',
        filterTestAccounts: false,
        section,
      }),
    buildQueries: buildShookshokQueries,
    assemble: assembleShookshokStats,
    optionalKeys: OPTIONAL_SECTIONS,
    staleIfError: true,
    computeConcurrency: 6,
  });
  for (const days of PERIODS) {
    const started = performance.now();
    const snap = await engine.getSnapshot(config, parseShookshokInput({ days, environment: envArg, mode: 'fresh' }));
    check(snap.days === days && snap.daily.length === snap.dayCount, `${days} 조회 범위 일치`);
    check(days !== 'all' || (snap.comparable === false && snap.summary.prevAvgDau === null), '전체 기간 비교 없음');
    check(!snap.degraded, `${days} 조회 부분 실패 0건`);
    console.log(`실행기 ${days}(${snap.dayCount}일, ${snap.granularity}): 정상 (${ms(started)})`);
  }
  console.log('슉쇽 PostHog 7쿼리 · 앱 5불변식 · 사이트 불변식 · 부분 격리 · 필터 검증 완료');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : '검증 실패');
  process.exitCode = 1;
});
