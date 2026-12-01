import 'server-only';
import { requireStatsUser as requireSharedStatsUser } from '../posthog-stats/auth';
import { createPosthogStatsEngine, type Schedule } from '../posthog-stats/engine';
import { runQuery, StatsError } from '../posthog-stats/transport';
import { assembleShookshokStats, type ShookshokStatsData, type ShookshokStatsInput } from './model';
import { buildShookshokQueries } from './queries';

export async function requireShookshokStatsUser() {
  return requireSharedStatsUser('슉쇽 통계');
}

const engine = createPosthogStatsEngine<
  ShookshokStatsInput,
  ReturnType<typeof buildShookshokQueries>['queries'],
  ReturnType<typeof buildShookshokQueries>['bounds'],
  ShookshokStatsData
>({
  run: (config, sql, refresh, signal) => runQuery(config, sql, refresh, signal, undefined, 'Calentask 슉쇽 통계'),
  buildQueries: buildShookshokQueries,
  assemble: assembleShookshokStats,
});

export async function getShookshokStats(input: ShookshokStatsInput, schedule?: Schedule): Promise<ShookshokStatsData> {
  const key =
    process.env.SHOOKSHOK_POSTHOG_PERSONAL_API_KEY?.trim() ||
    process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const project = process.env.SHOOKSHOK_POSTHOG_PROJECT_ID?.trim();
  if (!key || !project || !/^\d+$/.test(project)) {
    throw new StatsError(
      'SETUP_REQUIRED',
      '슉쇽 PostHog 연결 설정이 필요합니다. SHOOKSHOK_POSTHOG_PROJECT_ID와 PostHog 개인 API 키를 등록해 주세요.',
      503,
    );
  }
  return engine.getSnapshot({ key, project }, input, schedule);
}
