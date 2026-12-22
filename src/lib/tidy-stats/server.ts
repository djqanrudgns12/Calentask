import 'server-only';
import { canUserViewStats, requireStatsUser as requireSharedStatsUser } from '../posthog-stats/auth';
import { createStatsEngine, type Schedule } from './engine';
import { type StatsData, type StatsInput } from './model';
import { createReleaseSource } from './releases';
import { runQuery, StatsError } from './transport';

export { canUserViewStats as canUserViewTidyStats };

export async function requireStatsUser() {
  return requireSharedStatsUser('Tidy Task 통계');
}

const engine = createStatsEngine({ run: runQuery });
const releases = createReleaseSource();

export async function getStats(input: StatsInput, schedule?: Schedule): Promise<StatsData> {
  const key = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const project = process.env.POSTHOG_PROJECT_ID?.trim();
  if (!key || !project || !/^\d+$/.test(project)) {
    throw new StatsError('SETUP_REQUIRED', 'PostHog 연결 설정이 필요합니다. POSTHOG_PERSONAL_API_KEY와 POSTHOG_PROJECT_ID를 등록해 주세요.', 503);
  }
  // GitHub 내려받기 수는 PostHog 집계와 별개로 동시에 받는다. 실패해도 통계 전체를 막지 않는다.
  const [data, downloads] = await Promise.all([
    engine.getSnapshot({ key, project }, input, schedule),
    // 보조 섹션 하나만 다시 부를 때는 GitHub 보관값을 그대로 쓴다.
    releases.getWithFallback(input.mode === 'force' && !input.retrySections),
  ]);
  return { ...data, releases: downloads.stats, releasesError: downloads.error };
}
