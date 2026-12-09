import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';
import { requireShookshokStatsUser as requireDedicatedShookshokUser } from '../posthog-stats/auth';
import { createPosthogStatsEngine, type Schedule } from '../posthog-stats/engine';
import { runQuery, StatsError } from '../posthog-stats/transport';
import {
  FRESH_MS,
  OPTIONAL_SECTIONS,
  assembleShookshokStats,
  shookshokSnapshotCacheArgs,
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
  computeConcurrency: 6,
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
    through: string,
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
  // v3: 사이트(site) 섹션 추가로 응답 형태가 바뀌어 이전 L2 캐시를 쓰지 않는다.
  // v4: 전체 기간('all')과 dayCount·granularity·comparable 필드 추가, 비교값 null 허용으로 응답 형태가 바뀌었다.
  // v5: 고유 이용자(audience)·설치 기반(alive)·업데이트 관측 지표(updateMetrics) 추가로 응답 형태가 바뀌었다.
  ['shookshok-stats-snapshot-v5'],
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

  // L2 분산 캐시(Vercel Data Cache): 초기 swr 조회 시 멀티 인스턴스 간 3분 공유 (fresh 재조회는 직접 실행)
  if (input.mode === 'swr' && !input.retrySections?.length) {
    try {
      // 기간(days)·오늘(KST)이 캐시 인자에 들어가 'all'과 숫자 기간의 스냅샷이 서로 덮지 않는다.
      const cached = await getCachedSnapshot(...shookshokSnapshotCacheArgs(config.project, input));
      const nowMs = Date.now();
      const calculatedMs = Date.parse(cached.calculatedAt);
      const queriedMs = Date.parse(cached.queriedAt);
      const ageMs = Number.isFinite(calculatedMs) ? Math.max(0, nowMs - calculatedMs) : cached.ageMs;
      const wasL2Hit = Number.isFinite(queriedMs) && nowMs - queriedMs > 1_500;
      const snap: ShookshokStatsData = {
        ...cached,
        ageMs,
        cached: wasL2Hit || cached.cached,
        stale: ageMs >= FRESH_MS,
      };
      return usingFallbackKey ? { ...snap, usingFallbackKey } : snap;
    } catch (err) {
      if (err instanceof StatsError) throw err;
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
