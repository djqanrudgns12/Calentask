import { createPosthogStatsEngine, type Config, type Runner, type Schedule } from '../posthog-stats/engine';
import { OPTIONAL_SECTIONS, assembleStats, type OptionalSection, type StatsData, type StatsInput } from './model';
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
  return createPosthogStatsEngine<StatsInput, ReturnType<typeof buildQueries>['queries'], ReturnType<typeof buildQueries>['bounds'], StatsData, OptionalSection>({
    run,
    buildQueries,
    assemble: assembleStats,
    // 보조 섹션은 실패해도 앱 지표 스냅샷을 그대로 주고, 그 섹션만 오류로 표시한다. 화면에서 하나씩 다시 부를 수 있다.
    optionalKeys: OPTIONAL_SECTIONS,
    // 브라우저는 stale 응답을 받으면 바로 다시 조회한다. 계속 실패하는 보조 섹션이 무한 재조회를 만들지 않도록
    // stale은 실제 집계 신선도만 뜻하게 한다(보조 섹션 재시도는 5분 자동 갱신 주기나 [다시 시도] 단추에 맡긴다).
    sectionErrorsMarkStale: false,
    now,
    sleep,
    random,
  });
}
