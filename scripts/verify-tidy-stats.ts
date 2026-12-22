/** 실제 서버 환경변수로 읽기 전용 집계를 검증한다. 키·사용자 식별자·설치 ID는 출력하지 않는다. */
import { loadEnvConfig } from '@next/env';
import { buildQueries } from '../src/lib/tidy-stats/queries';
import { runQuery } from '../src/lib/tidy-stats/transport';
import { createStatsEngine } from '../src/lib/tidy-stats/engine';
import { assembleStats, parseInput, periodLabel, splitBreakdown } from '../src/lib/tidy-stats/model';

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`검증 실패: ${message}`);
}
const ms = (from: number) => `${Math.round(performance.now() - from)}ms`;

async function main() {
  loadEnvConfig(process.cwd());
  const key = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const project = process.env.POSTHOG_PROJECT_ID?.trim();
  if (!key || !project || !/^\d+$/.test(project)) throw new Error('PostHog 환경변수가 필요합니다.');
  const allowed = process.env.TIDY_STATS_ALLOWED_USER_IDS?.split(',').filter(v => v.trim());
  if (!allowed?.length) throw new Error('열람 허용 계정 설정이 필요합니다.');
  const config = { key, project };

  // 1) 쿼리 7개를 강제 재집계로 실행하고 형식을 확인한다. 불변식이 수집 중인 오늘 이벤트에 흔들리지 않게 이틀 전에 끝난 기간을 쓴다.
  const past = new Date(Date.now() - 2 * 86400_000);
  const input = parseInput({ days: 30 });
  const { bounds, queries } = buildQueries(input, past);
  const results: Record<string, unknown[][]> = {};
  for (const [name, sql] of Object.entries(queries)) {
    const started = performance.now();
    const result = await runQuery(config, sql, 'force_blocking', AbortSignal.timeout(40_000));
    results[name] = result.results;
    console.log(`${name}: 정상 (${result.results.length}행, ${ms(started)})`);
  }
  const data = assembleStats(input, bounds, { summary: results.summary, daily: results.daily, breakdown: results.breakdown, site: results.site,
    hourly: results.hourly, audience: results.audience, release: results.release },
    { queriedAt: '', calculatedAt: '', ageMs: 0, cached: false, stale: false, revalidating: false });

  // 2) 쿼리 사이의 불변식: 같은 조건의 합계는 서로 일치해야 한다.
  const sum = (values: (number | null)[]) => values.reduce<number>((a, v) => a + (v ?? 0), 0);
  check(sum(data.daily.map(d => d.minutes)) === data.summary.minutes, '일별 활동 분 합계 = 종합 활동 분');
  check(sum(data.daily.map(d => d.events)) === data.summary.events, '일별 이벤트 합계 = 종합 이벤트 수');
  check(sum(data.versions.map(v => v.minutes)) === data.summary.minutes, '버전별 활동 분 합계 = 종합 활동 분(전체 버전)');
  check(data.summary.active >= Math.max(0, ...data.daily.map(d => d.active ?? 0)), '기간 고유 설치 ≥ 하루 최대 고유 설치');
  // 홈페이지(site): 앱 지표와 분리돼 있고, 합계가 서로 맞아야 한다.
  check(!Object.keys(data.problems).length, `보조 섹션 조립 (${JSON.stringify(data.problems)})`);
  const site = data.site!;
  check(sum(site.daily.map(d => d.pageviews)) === site.pageviews, '일별 홈페이지 조회 합계 = 기간 조회');
  check(sum(site.daily.map(d => d.downloadClicks)) === site.downloadClicks, '일별 내려받기 누름 합계 = 기간 누름');
  check(site.daily.every(d => d.downloadClicks === null || (d.exeClicks ?? 0) + (d.storeClicks ?? 0) + (d.otherClicks ?? 0) === d.downloadClicks), '종류별 누름 합계 = 그날 전체 누름');
  if (!site.truncated.includes('page')) check(site.pages.reduce((a, r) => a + r.count, 0) === site.pageviews, '페이지별 조회 합계 = 기간 조회');
  if (!site.truncated.includes('dev')) check(site.devices.reduce((a, r) => a + r.count, 0) === site.pageviews, '기기별 조회 합계 = 기간 조회');
  if (!site.truncated.includes('dl')) check(site.downloadTargets.reduce((a, r) => a + r.count, 0) === site.downloadClicks, '대상별 누름 합계 = 기간 누름');
  check(site.visits >= Math.max(0, ...site.daily.map(d => d.visits ?? 0)), '기간 방문 ≥ 하루 최대 방문');
  // 조회 전송이 실패하고 누름만 도착한 탭이 있으면 어긋날 수 있어 경고만 한다.
  if (site.downloadVisits > site.visits) console.warn('경고: 누른 방문이 방문보다 많습니다(조회 이벤트 유실 가능성).');
  console.log('홈페이지 불변식 정상:', { pageviews: site.pageviews, visits: site.visits, downloadClicks: site.downloadClicks, truncated: site.truncated });

  // 요일·시간대, 이용자, 업데이트·수신 현황도 종합 지표와 맞아야 한다.
  check(sum(data.hourly!.map(c => c.minutes)) === data.summary.minutes, '요일·시간대 활동 분 합계 = 종합 활동 분');
  check(sum(data.hourly!.map(c => c.sessions)) === data.summary.sessions, '요일·시간대 세션 합계 = 종합 세션');
  const audience = data.audience!;
  check(audience.recency.reduce((a, b) => a + b.installs, 0) === audience.total, '마지막 사용 구간 합계 = 관측된 전체 설치');
  check(audience.l7.reduce((a, b) => a + b.installs, 0) === audience.week, '7일 사용일 분포 합계 = 최근 7일 설치');
  check(audience.l28.reduce((a, b) => a + b.installs, 0) === audience.month, '28일 사용일 분포 합계 = 최근 28일 설치');
  check(audience.l28.reduce((a, b) => a + b.installs * b.days, 0) === audience.installDays28, '28일 사용일 분포의 연인원 = 설치·일');
  // '최근 7일'은 종합(7일·모든 버전)·이용자·버전 탭에서 같은 값이어야 한다.
  check(data.release!.current.reduce((a, b) => a + b.recentInstalls, 0) === audience.week, '버전별 최근 7일 설치 합계 = 최근 7일 활성 설치');
  if (data.days === 7 && data.version === 'all') {
    check(data.summary.active === audience.week, '종합 7일 활성 설치 = 이용자 탭 최근 7일');
    check(data.summary.previousActive === audience.previousWeek, '종합 이전 기간 = 이용자 탭 이전 7일');
  }
  const minutes = data.release!.coverage.find(e => e.event === 'active_minute');
  check((minutes?.count ?? 0) === data.summary.minutes, '수신 현황의 활동 분 횟수 = 종합 활동 분');
  console.log('이용자·시간대·수신 불변식 정상:', { total: audience.total, week: audience.week, month: audience.month, events: data.release!.coverage.length });

  console.log('불변식 정상:', { activeInstalls: data.summary.active, observedMinutes: data.summary.minutes, tools: data.tools.length, versions: data.versions.length, actions: data.actions.length, errors: data.errors.length });

  // 3) 버전 필터: 버전 분포는 전체 버전을 유지하고 나머지는 선택 버전만 센다.
  const top = data.versions.find(v => /^\d+\.\d+\.\d+/.test(v.key));
  if (top) {
    const filtered = buildQueries(parseInput({ days: 30, version: top.key }), past);
    const summary = await runQuery(config, filtered.queries.summary, 'force_blocking', AbortSignal.timeout(40_000));
    const breakdown = splitBreakdown((await runQuery(config, filtered.queries.breakdown, 'force_blocking', AbortSignal.timeout(40_000))).results);
    check(Number(summary.results[0][3]) === top.minutes, '선택 버전 활동 분 = 버전 분포의 해당 버전 활동 분');
    check(breakdown.versions.length === data.versions.length, '버전 필터에서도 버전 분포는 전체 버전 유지');
    console.log('버전 필터 정상');
  }

  // 4) PostHog 공유 캐시 확인(force_cache): 방금 계산한 결과가 계산 없이 바로 돌아와야 빠른 경로가 동작한다.
  let started = performance.now();
  const probed = await runQuery(config, queries.summary, 'force_cache', AbortSignal.timeout(10_000));
  if (probed) console.log(`공유 캐시 확인 정상 (${ms(started)}, 계산 시각 ${probed.last_refresh ?? '없음'})`);
  else console.warn('경고: force_cache가 미스를 반환했습니다. 정확성에는 영향이 없지만 캐시 빠른 경로가 동작하지 않습니다.');

  // 5) 실행기 전체 경로: 첫 조회(캐시 활용)와 같은 조건 재조회(L1)의 소요 시간.
  const engine = createStatsEngine({ run: runQuery });
  for (const mode of ['swr', 'fresh', 'fresh'] as const) {
    started = performance.now();
    const snapshot = await engine.getSnapshot(config, parseInput({ days: 7, mode }), task => void task);
    console.log(`실행기 ${mode}: ${ms(started)} (저장 ${snapshot.cached}, 오래됨 ${snapshot.stale}, 경과 ${Math.round(snapshot.ageMs / 1000)}초)`);
  }
  // 기간 선택 및 수동 갱신에서도 날짜 비교 정밀도 오류가 재발하지 않아야 한다.
  for (const days of [1, 30, 90, 'all'] as const) {
    started = performance.now();
    const snapshot = await engine.getSnapshot(config, parseInput({ days, mode: 'fresh' }));
    check(snapshot.days === days && snapshot.daily.length === snapshot.dayCount && (days === 'all' || snapshot.dayCount === days), `${periodLabel(days)} 조회의 날짜 범위`);
    check(!Object.keys(snapshot.problems).length, `${periodLabel(days)} 보조 섹션 (${JSON.stringify(snapshot.problems)})`);
    console.log(`실행기 ${periodLabel(days)}: 정상 (${ms(started)})`);
  }
  started = performance.now();
  const forced = await engine.getSnapshot(config, parseInput({ days: 7, mode: 'force' }));
  check(!forced.stale && !forced.revalidating, '수동 갱신은 완료된 최신 집계를 반환');
  console.log(`실행기 수동 갱신: 정상 (${ms(started)})`);
  console.log('PostHog 실제 키·Query 권한·집계 7개·불변식·공유 캐시 검증 완료');
}
main().catch(error => { console.error(error instanceof Error ? error.message : '검증 실패'); process.exitCode = 1; });
