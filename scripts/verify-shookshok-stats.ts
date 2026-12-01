/** 실제 서버 환경변수로 슉쇽 PostHog 4개 쿼리·5대 불변식·캐시·기간/필터를 검증한다. */
import { loadEnvConfig } from '@next/env';
import { createPosthogStatsEngine } from '../src/lib/posthog-stats/engine';
import { runQuery } from '../src/lib/posthog-stats/transport';
import {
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
  const allowed = process.env.TIDY_STATS_ALLOWED_USER_IDS?.split(',').filter(v => v.trim());
  if (!allowed?.length) {
    throw new Error('TIDY_STATS_ALLOWED_USER_IDS 설정이 필요합니다.');
  }
  const config = { key, project };

  const past = new Date(Date.now() - 2 * 86400_000);
  const envArg = process.argv.includes('--test') ? 'test' : 'production';
  const input = parseShookshokInput({ days: 30, environment: envArg });
  const { bounds, queries } = buildShookshokQueries(input, past);

  const results: Record<string, unknown[][]> = {};
  for (const [name, sql] of Object.entries(queries)) {
    const started = performance.now();
    const result = await runQuery(config, sql, 'force_blocking', AbortSignal.timeout(40_000), undefined, 'Calentask 슉쇽 통계');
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
      toolDetails: results.toolDetails,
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
    tools: data.tools.length,
    versions: data.versions.length,
    channels: data.channels.length,
    details: data.toolDetails.length,
  });

  const topVer = data.versions.find(v => /^\d+\.\d+\.\d+/.test(v.key));
  if (topVer) {
    const filtered = buildShookshokQueries(parseShookshokInput({ days: 30, version: topVer.key, environment: envArg }), past);
    const verSummary = await runQuery(config, filtered.queries.summary, 'force_blocking', AbortSignal.timeout(40_000));
    const verBreakdown = splitShookshokBreakdown(
      (await runQuery(config, filtered.queries.breakdown, 'force_blocking', AbortSignal.timeout(40_000))).results,
    );
    check(Number(verSummary.results[0][4]) === topVer.minutes, '선택 버전 활동 분 일치');
    check(verBreakdown.versions.length === data.versions.length, '버전 필터 적용 시에도 버전 목록 유지');
    console.log('버전 필터 검증 정상');
  }

  let started = performance.now();
  const probed = await runQuery(config, queries.summary, 'force_cache', AbortSignal.timeout(10_000));
  if (probed) console.log(`공유 캐시 확인 정상 (${ms(started)})`);
  else console.warn('경고: force_cache가 미스를 반환했습니다.');

  const engine = createPosthogStatsEngine<
    ShookshokStatsInput,
    ReturnType<typeof buildShookshokQueries>['queries'],
    ReturnType<typeof buildShookshokQueries>['bounds'],
    ShookshokStatsData
  >({
    run: (cfg, sql, refresh, signal) => runQuery(cfg, sql, refresh, signal, undefined, 'Calentask 슉쇽 통계'),
    buildQueries: buildShookshokQueries,
    assemble: assembleShookshokStats,
  });
  for (const days of [1, 7, 30, 90] as const) {
    started = performance.now();
    const snap = await engine.getSnapshot(config, parseShookshokInput({ days, environment: envArg, mode: 'fresh' }));
    check(snap.days === days && snap.daily.length === days, `${days}일 조회 범위 일치`);
    console.log(`실행기 ${days}일: 정상 (${ms(started)})`);
  }
  const forced = await engine.getSnapshot(config, parseShookshokInput({ days: 7, environment: envArg, mode: 'force' }));
  check(!forced.stale && !forced.revalidating, '수동 갱신 완료');
  console.log('슉쇽 PostHog 4쿼리 · 5불변식 · 캐시 · 필터 검증 완료');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : '검증 실패');
  process.exitCode = 1;
});
