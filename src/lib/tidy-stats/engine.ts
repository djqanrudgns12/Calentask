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
  return createPosthogStatsEngine<StatsInput, ReturnType<typeof buildQueries>['queries'], ReturnType<typeof buildQueries>['bounds'], StatsData>({
    run,
    buildQueries,
    assemble: assembleStats,
    now,
    sleep,
    random,
  });
}
