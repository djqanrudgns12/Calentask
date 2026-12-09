'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  focusManager,
  keepPreviousData,
  onlineManager,
  queryOptions,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryState,
} from '@tanstack/react-query';
import {
  ARCH_FILTERS,
  CHANNELS,
  ENV_FILTERS,
  FRESH_MS,
  OS_FILTERS,
  isValidShookshokVersion,
  parsePeriodParam,
  type ArchFilter,
  type ChannelFilter,
  type EnvFilter,
  type FetchMode,
  type OptionalSectionId,
  type OsFilter,
  type Period,
  type ShookshokStatsData,
} from '@/lib/shookshok-stats/model';
import { DashboardError, type RefreshState } from '../analytics-kit/clientTypes';

type ShookshokKey = readonly ['shookshok-stats', Period, string, ChannelFilter, OsFilter, ArchFilter, EnvFilter];

/** 다시 시도해도 결과가 같은 결정적 오류 — 무한 재시도/폴링 즉시 중단 */
const FATAL = new Set([
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'SETUP_REQUIRED',
  'POSTHOG_ACCESS',
  'POSTHOG_PROJECT_NOT_FOUND',
  'POSTHOG_QUERY_INVALID',
  'BAD_INPUT',
  'ORIGIN',
]);
const HIDE_DATA = new Set(['UNAUTHENTICATED', 'FORBIDDEN']);
const TRANSIENT = new Set(['NETWORK', 'RATE_LIMIT', 'POSTHOG_ERROR', 'INCOMPLETE', 'UNAVAILABLE', 'TIMEOUT']);
const CLIENT_TIMEOUT_MS = 65_000;
const MIN_POLL_MS = 30_000;
const MAX_BACKOFF_MS = 15 * 60_000;
const COOLDOWN_MS = 15_000;
const INTENT_DELAY_MS = 150;

export const shookshokStatsKey = (
  days: Period,
  version: string,
  channel: ChannelFilter,
  os: OsFilter,
  arch: ArchFilter,
  environment: EnvFilter,
): ShookshokKey => ['shookshok-stats', days, version, channel, os, arch, environment];

const keyId = (key: ShookshokKey) => key.join('|');

const prefs: {
  days: Period;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  arch: ArchFilter;
  environment: EnvFilter;
  automatic: boolean;
} = {
  days: 7,
  version: 'all',
  channel: 'all',
  os: 'all',
  arch: 'all',
  environment: 'production',
  automatic: true,
};

const forced = new Set<string>();
const forcedSections = new Map<string, OptionalSectionId[]>();
const failureBaseline = new Map<string, number>();

async function fetchShookshokStats(
  days: Period,
  version: string,
  channel: ChannelFilter,
  os: OsFilter,
  arch: ArchFilter,
  environment: EnvFilter,
  mode: FetchMode,
  signal: AbortSignal,
  retrySections?: OptionalSectionId[],
): Promise<ShookshokStatsData> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, CLIENT_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch('/api/shookshok-stats', {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          days,
          version,
          channel,
          os,
          arch,
          environment,
          mode,
          ...(retrySections?.length ? { retrySections } : {}),
        }),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw controller.signal.aborted
        ? new DashboardError('응답이 늦어 조회를 중단했습니다. 잠시 후 다시 시도합니다.', 'TIMEOUT')
        : new DashboardError('네트워크 연결을 확인해 주세요.', 'NETWORK');
    }
    if (response.redirected || response.headers.get('content-type')?.includes('text/html')) {
      throw new DashboardError('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'UNAUTHENTICATED');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const wait = Number(response.headers.get('retry-after'));
      throw new DashboardError(
        result?.error || '통계를 불러오지 못했습니다.',
        result?.code || 'UNAVAILABLE',
        Number.isFinite(wait) && wait > 0 ? wait * 1000 : undefined,
        result?.diagnostic,
      );
    }
    return result as ShookshokStatsData;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

const freshFor = (data: ShookshokStatsData | undefined) => (!data || data.stale ? 0 : Math.max(0, FRESH_MS - data.ageMs));

export function shookshokStatsOptions(
  days: Period,
  version: string,
  channel: ChannelFilter,
  os: OsFilter,
  arch: ArchFilter,
  environment: EnvFilter,
) {
  return queryOptions<ShookshokStatsData, DashboardError, ShookshokStatsData, ShookshokKey>({
    queryKey: shookshokStatsKey(days, version, channel, os, arch, environment),
    queryFn: async ({ signal, client, queryKey }) => {
      const id = keyId(queryKey);
      const isForced = forced.has(id);
      const retrySecs = forcedSections.get(id);
      const mode: FetchMode = isForced ? 'force' : client.getQueryData(queryKey) ? 'fresh' : 'swr';
      const data = await fetchShookshokStats(
        days,
        version,
        channel,
        os,
        arch,
        environment,
        mode,
        signal,
        retrySecs,
      );
      failureBaseline.set(id, client.getQueryState(queryKey)?.errorUpdateCount ?? 0);
      return data;
    },
    staleTime: query => freshFor(query.state.data),
    gcTime: 30 * 60_000,
    retry: (count, error) => count < 2 && TRANSIENT.has(error.code),
    retryDelay: (count, error) => error.retryAfterMs ?? Math.min(8_000, 1_000 * 2 ** count) * (0.5 + Math.random()),
  });
}

function pollDelay(state: QueryState<ShookshokStatsData, DashboardError> | undefined, key: ShookshokKey): number | false {
  if (!state) return false;
  const { status, data, error, errorUpdateCount, errorUpdatedAt } = state;
  if (status === 'error') {
    if (!error || FATAL.has(error.code)) return false;
    const failures = Math.max(1, errorUpdateCount - (failureBaseline.get(keyId(key)) ?? 0));
    const jitter = 0.8 + (errorUpdatedAt % 1000) / 2500;
    return Math.max(error.retryAfterMs ?? 0, Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (failures - 1)) * jitter);
  }
  if (!data || data.stale) return false;
  return Math.max(MIN_POLL_MS, freshFor(data) + 1_000);
}

export function shookshokStatsWarmup(client: QueryClient, loadView: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const warm = () => {
    clearTimeout(timer);
    void loadView();
    void client.prefetchQuery(
      shookshokStatsOptions(prefs.days, prefs.version, prefs.channel, prefs.os, prefs.arch, prefs.environment),
    );
  };
  return {
    warm,
    handlers: {
      onPointerEnter: () => {
        clearTimeout(timer);
        timer = setTimeout(warm, INTENT_DELAY_MS);
      },
      onPointerLeave: () => clearTimeout(timer),
      onFocus: warm,
      onTouchStart: warm,
    },
  };
}

const subscribeFocus = (cb: () => void) => focusManager.subscribe(cb);
const subscribeOnline = (cb: () => void) => onlineManager.subscribe(cb);
const signature = (d: ShookshokStatsData) =>
  JSON.stringify([d.summary, d.daily, d.hourly, d.tools, d.versions, d.channels, d.errors, d.toolDetails, d.sections, d.degraded, d.site]);

export function useShookshokStats() {
  const client = useQueryClient();
  const [urlReady, setUrlReady] = useState(false);

  const [days, setDaysState] = useState<Period>(prefs.days);
  const [version, setVersionState] = useState<string>(prefs.version);
  const [channel, setChannelState] = useState<ChannelFilter>(prefs.channel);
  const [os, setOsState] = useState<OsFilter>(prefs.os);
  const [arch, setArchState] = useState<ArchFilter>(prefs.arch);
  const [environment, setEnvironmentState] = useState<EnvFilter>(prefs.environment);
  const [automatic, setAutomatic] = useState(prefs.automatic);
  const [notice, setNotice] = useState('');
  const [refreshState, setRefreshState] = useState<RefreshState>('idle');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const visible = useSyncExternalStore(subscribeFocus, () => focusManager.isFocused(), () => true);
  const online = useSyncExternalStore(subscribeOnline, () => onlineManager.isOnline(), () => true);

  // /shookshok-stats 단독 라우트에서는 SSR 일치 후 클라이언트 마운트 시 URL 쿼리를 1회 복원한다.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/shookshok-stats')) {
        const sp = new URLSearchParams(window.location.search);
        // days=7·days=all. 빈 값·0·목록 밖 값은 무시하고 기본 기간을 유지한다(0을 전체 기간으로 읽지 않는다).
        const d = parsePeriodParam(sp.get('days'));
        if (d !== null) {
          prefs.days = d;
          setDaysState(d);
        }
        const v = sp.get('version');
        if (v && (v === 'all' || isValidShookshokVersion(v))) {
          prefs.version = v;
          setVersionState(v);
        }
        const ch = sp.get('channel');
        if (ch && CHANNELS.includes(ch as ChannelFilter)) {
          prefs.channel = ch as ChannelFilter;
          setChannelState(ch as ChannelFilter);
        }
        const o = sp.get('os');
        if (o && OS_FILTERS.includes(o as OsFilter)) {
          prefs.os = o as OsFilter;
          setOsState(o as OsFilter);
        }
        const a = sp.get('arch');
        if (a && ARCH_FILTERS.includes(a as ArchFilter)) {
          prefs.arch = a as ArchFilter;
          setArchState(a as ArchFilter);
        }
        const env = sp.get('env');
        if (env && ENV_FILTERS.includes(env as EnvFilter)) {
          prefs.environment = env as EnvFilter;
          setEnvironmentState(env as EnvFilter);
        }
      }
      setUrlReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // /shookshok-stats 단독 라우트에서는 복원 완료 후 필터 상태를 URL 쿼리에 동기화
  useEffect(() => {
    if (!urlReady || typeof window === 'undefined' || !window.location.pathname.startsWith('/shookshok-stats')) return;
    const sp = new URLSearchParams(window.location.search);
    sp.set('days', String(days));
    if (version !== 'all') sp.set('version', version);
    else sp.delete('version');
    if (channel !== 'all') sp.set('channel', channel);
    else sp.delete('channel');
    if (os !== 'all') sp.set('os', os);
    else sp.delete('os');
    if (arch !== 'all') sp.set('arch', arch);
    else sp.delete('arch');
    if (environment !== 'production') sp.set('env', environment);
    else sp.delete('env');
    const qs = sp.toString();
    const target = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', target);
  }, [urlReady, days, version, channel, os, arch, environment]);

  const query = useQuery({
    ...shookshokStatsOptions(days, version, channel, os, arch, environment),
    enabled: urlReady,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: automatic,
    refetchOnReconnect: automatic,
    refetchIntervalInBackground: false,
    refetchInterval: q => (automatic ? pollDelay(q.state, q.queryKey) : false),
  });

  const { data: rawData, error, isFetching, isPlaceholderData, dataUpdatedAt, status, refetch } = query;
  const hidden = HIDE_DATA.has(error?.code ?? '');
  const data = hidden ? undefined : rawData;

  const followed = useRef(0);
  useEffect(() => {
    if (status !== 'success' || isPlaceholderData || isFetching || !rawData?.stale || rawData?.degraded || followed.current === dataUpdatedAt) return;
    followed.current = dataUpdatedAt;
    void refetch({ cancelRefetch: false });
  }, [status, isPlaceholderData, isFetching, rawData, dataUpdatedAt, refetch]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4_500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (refreshState === 'idle' || refreshState === 'running') return;
    const timer = setTimeout(() => setRefreshState('idle'), refreshState === 'failed' ? 2_600 : 2_000);
    return () => clearTimeout(timer);
  }, [refreshState]);

  const runForceRefresh = useCallback(
    async (sections?: OptionalSectionId[]) => {
      if (refreshState === 'running') return;
      if (!sections?.length && Date.now() < cooldownUntil) {
        setNotice(`${Math.ceil((cooldownUntil - Date.now()) / 1000)}초 후 다시 갱신할 수 있습니다.`);
        return;
      }
      const key = shookshokStatsKey(days, version, channel, os, arch, environment);
      const id = keyId(key);
      const before = client.getQueryData<ShookshokStatsData>(key);
      if (!sections?.length) setCooldownUntil(Date.now() + COOLDOWN_MS);
      setNotice('');
      setRefreshState('running');
      forced.add(id);
      if (sections?.length) forcedSections.set(id, sections);
      try {
        const result = await refetch({ cancelRefetch: true });
        if (result.isError || !result.data) {
          setRefreshState('failed');
          return;
        }
        const changed = !before || signature(before) !== signature(result.data);
        setRefreshState(changed ? 'done' : 'unchanged');
        setNotice(
          sections?.length
            ? '선택한 섹션을 다시 조회했습니다.'
            : changed
              ? '최신 집계를 반영했습니다.'
              : '최신 집계를 확인했습니다 · 변동 없음',
        );
      } finally {
        forced.delete(id);
        forcedSections.delete(id);
      }
    },
    [arch, channel, client, cooldownUntil, days, environment, os, refreshState, refetch, version],
  );

  const refresh = useCallback(() => runForceRefresh(), [runForceRefresh]);
  const retrySection = useCallback((section: OptionalSectionId) => runForceRefresh([section]), [runForceRefresh]);
  const retrySections = useCallback((sections: OptionalSectionId[]) => runForceRefresh(sections), [runForceRefresh]);

  const prefetch = useCallback(
    (d: Period, v: string, c: ChannelFilter, o: OsFilter, a: ArchFilter, env: EnvFilter) => {
      void client.prefetchQuery(shookshokStatsOptions(d, v, c, o, a, env));
    },
    [client],
  );

  const intentTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const intent = useCallback(
    (d: Period, v: string, c: ChannelFilter, o: OsFilter, a: ArchFilter, env: EnvFilter) => ({
      onPointerEnter: () => {
        clearTimeout(intentTimer.current);
        intentTimer.current = setTimeout(() => prefetch(d, v, c, o, a, env), INTENT_DELAY_MS);
      },
      onPointerLeave: () => clearTimeout(intentTimer.current),
      onFocus: () => prefetch(d, v, c, o, a, env),
    }),
    [prefetch],
  );
  useEffect(() => () => clearTimeout(intentTimer.current), []);

  const currentKey = shookshokStatsKey(days, version, channel, os, arch, environment);
  const delay =
    automatic && !isFetching
      ? pollDelay(client.getQueryState<ShookshokStatsData, DashboardError>(currentKey), currentKey)
      : false;
  const settledAt = Math.max(dataUpdatedAt, query.errorUpdatedAt);

  const activeFilterCount =
    (version !== 'all' ? 1 : 0) +
    (channel !== 'all' ? 1 : 0) +
    (os !== 'all' ? 1 : 0) +
    (arch !== 'all' ? 1 : 0) +
    (environment !== 'production' ? 1 : 0);

  return {
    days,
    version,
    channel,
    os,
    arch,
    environment,
    automatic,
    visible,
    online,
    data,
    query,
    refresh,
    retrySection,
    retrySections,
    intent,
    refreshState,
    cooldownUntil,
    notice,
    activeFilterCount,
    fatal: FATAL.has(error?.code ?? ''),
    isPlaceholder: !!data && isPlaceholderData,
    isRevalidating: !!data?.revalidating || (!!data && !isPlaceholderData && isFetching),
    nextRefreshAt: typeof delay === 'number' && settledAt > 0 ? settledAt + delay : null,
    resetFilters: () => {
      prefs.version = 'all';
      prefs.channel = 'all';
      prefs.os = 'all';
      prefs.arch = 'all';
      prefs.environment = 'production';
      setVersionState('all');
      setChannelState('all');
      setOsState('all');
      setArchState('all');
      setEnvironmentState('production');
    },
    setDays: (d: Period) => {
      prefs.days = d;
      setDaysState(d);
    },
    setVersion: (v: string) => {
      prefs.version = v;
      setVersionState(v);
    },
    setChannel: (c: ChannelFilter) => {
      prefs.channel = c;
      setChannelState(c);
    },
    setOs: (o: OsFilter) => {
      prefs.os = o;
      setOsState(o);
    },
    setArch: (a: ArchFilter) => {
      prefs.arch = a;
      setArchState(a);
    },
    setEnvironment: (env: EnvFilter) => {
      prefs.environment = env;
      setEnvironmentState(env);
    },
    toggleAutomatic: () => {
      prefs.automatic = !prefs.automatic;
      setAutomatic(prefs.automatic);
    },
  };
}
