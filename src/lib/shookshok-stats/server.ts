import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';
import { requireShookshokStatsUser as requireDedicatedShookshokUser } from '../posthog-stats/auth';
import { createPosthogStatsEngine, type Schedule } from '../posthog-stats/engine';
import { runQuery, StatsError } from '../posthog-stats/transport';
import {
  OPTIONAL_SECTIONS,
  assembleShookshokStats,
  type ShookshokStatsData,
  type ShookshokStatsInput,
} from './model';
import { buildShookshokQueries } from './queries';

export async function requireShookshokStatsUser() {
  return requireDedicatedShookshokUser();
}

const SHOOKSHOK_CACHE_TAG = 'shookshok-stats';

const engine = createPosthogStatsEngine<
  ShookshokStatsInput,
  ReturnType<typeof buildShookshokQueries>['queries'],
  ReturnType<typeof buildShookshokQueries>['bounds'],
  ShookshokStatsData,
  typeof OPTIONAL_SECTIONS[number]
>({
  runSection: (config, sql, refresh, signal, section) =>
    runQuery(config, sql, refresh, signal, undefined, {
      queryName: 'Calentask 슉쇽 통계',
      filterTestAccounts: false,
      section,
    }),
  buildQueries: buildShookshokQueries,
  assemble: assembleShookshokStats,
  optionalKeys: OPTIONAL_SECTIONS,
  staleIfError: true,
});

function resolveConfig() {
  const dedicatedKey = process.env.SHOOKSHOK_POSTHOG_PERSONAL_API_KEY?.trim();
  const fallbackKey = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const key = dedicatedKey || fallbackKey;
  const project = process.env.SHOOKSHOK_POSTHOG_PROJECT_ID?.trim();
  if (!key || !project || !/^\d+$/.test(project)) {
    throw new StatsError(
      'SETUP_REQUIRED',
      '슉쇽 PostHog 연결 설정이 필요합니다. SHOOKSHOK_POSTHOG_PROJECT_ID와 SHOOKSHOK_POSTHOG_PERSONAL_API_KEY를 등록해 주세요.',
      503,
    );
  }
  return {
    config: { key, project },
    usingFallbackKey: !dedicatedKey && !!fallbackKey,
  };
}

const getCachedSnapshot = unstable_cache(
  async (
    project: string,
    days: ShookshokStatsInput['days'],
    version: string,
    channel: ShookshokStatsInput['channel'],
    os: ShookshokStatsInput['os'],
    arch: ShookshokStatsInput['arch'],
    environment: ShookshokStatsInput['environment'],
  ) => {
    const { config } = resolveConfig();
    const snap = await engine.getSnapshot(
      { key: config.key, project },
      { days, version, channel, os, arch, environment, mode: 'fresh' },
    );
    if (snap.degraded) {
      // 부분 실패 스냅샷이 3분간 L2 캐시에 고착되지 않도록 즉시 throw 없이 태그만 만료시킨다.
      throw Object.assign(new Error('DEGRADED_SNAPSHOT'), { snapshot: snap });
    }
    return snap;
  },
  ['shookshok-stats-snapshot-v1'],
  { revalidate: 180, tags: [SHOOKSHOK_CACHE_TAG] },
);

export async function getShookshokStats(input: ShookshokStatsInput, schedule?: Schedule): Promise<ShookshokStatsData> {
  const { config, usingFallbackKey } = resolveConfig();

  if (input.mode === 'force') {
    try {
      revalidateTag(SHOOKSHOK_CACHE_TAG, { expire: 0 });
    } catch {
      // 테스트/스크립트 컨텍스트에서는 무해 무시
    }
    const snap = await engine.getSnapshot(config, input, schedule);
    return usingFallbackKey ? { ...snap, usingFallbackKey } : snap;
  }

  // L2 분산 캐시(Vercel Data Cache): swr/fresh 조회 시 멀티 인스턴스 간 3분 공유
  if (!input.retrySections?.length) {
    try {
      const cached = await getCachedSnapshot(
        config.project,
        input.days,
        input.version,
        input.channel,
        input.os,
        input.arch,
        input.environment,
      );
      const ageMs = Math.max(0, Date.now() - Date.parse(cached.calculatedAt));
      const snap: ShookshokStatsData = {
        ...cached,
        ageMs,
        cached: true,
        stale: ageMs >= 180_000,
      };
      return usingFallbackKey ? { ...snap, usingFallbackKey } : snap;
    } catch (err) {
      if (err && typeof err === 'object' && 'snapshot' in err) {
        const snap = (err as { snapshot: ShookshokStatsData }).snapshot;
        return usingFallbackKey ? { ...snap, usingFallbackKey } : snap;
      }
      // unstable_cache가 지원되지 않는 컨텍스트(tsx CLI 등)에서는 L1 엔진으로 직행
    }
  }

  const snap = await engine.getSnapshot(config, input, schedule);
  return usingFallbackKey ? { ...snap, usingFallbackKey } : snap;
}
