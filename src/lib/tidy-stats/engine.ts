import { createPosthogStatsEngine, type Config, type Runner, type Schedule } from '../posthog-stats/engine';
import { assembleStats, type StatsData, type StatsInput } from './model';
import { buildQueries } from './queries';

export type { Config, Runner, Schedule };

export function createStatsEngine({
  run,
  now = Date.now,
  sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)),
  random = Math.random,
}: {
  run: Runner;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}) {
  return createPosthogStatsEngine<StatsInput, ReturnType<typeof buildQueries>['queries'], ReturnType<typeof buildQueries>['bounds'], StatsData, 'site'>({
    run,
    buildQueries,
    assemble: assembleStats,
    // 홈페이지 유입(site)은 보조 섹션이다. 실패해도 앱 지표 스냅샷은 그대로 주고, 사이트만 오류로 표시한다.
    optionalKeys: ['site'],
    // 브라우저는 stale 응답을 받으면 바로 다시 조회한다. 계속 실패하는 사이트 섹션이 무한 재조회를 만들지 않도록
    // stale은 실제 집계 신선도만 뜻하게 한다(사이트 재시도는 5분 자동 갱신 주기에 맡긴다).
    sectionErrorsMarkStale: false,
    now,
    sleep,
    random,
  });
}
