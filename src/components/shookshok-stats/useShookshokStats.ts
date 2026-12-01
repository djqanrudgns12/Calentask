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
  FRESH_MS,
  type ChannelFilter,
  type EnvFilter,
  type FetchMode,
  type OsFilter,
  type Period,
  type ShookshokStatsData,
} from '@/lib/shookshok-stats/model';
import { DashboardError, type RefreshState } from '../tidy-stats/useTidyStats';

type ShookshokKey = readonly ['shookshok-stats', Period, string, ChannelFilter, OsFilter, EnvFilter];

const FATAL = new Set(['UNAUTHENTICATED', 'FORBIDDEN', 'SETUP_REQUIRED', 'POSTHOG_ACCESS', 'BAD_INPUT', 'ORIGIN']);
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
  environment: EnvFilter,
): ShookshokKey => ['shookshok-stats', days, version, channel, os, environment];

const keyId = (key: ShookshokKey) => key.join('|');

const prefs: {
  days: Period;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  environment: EnvFilter;
  automatic: boolean;
} = {
  days: 7,
  version: 'all',
  channel: 'all',
  os: 'all',
  environment: 'production',
  automatic: true,
};

const forced = new Set<string>();
const failureBaseline = new Map<string, number>();

async function fetchShookshokStats(
  days: Period,
  version: string,
  channel: ChannelFilter,
  os: OsFilter,
  environment: EnvFilter,
  mode: FetchMode,
  signal: AbortSignal,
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
        body: JSON.stringify({ days, version, channel, os, environment, mode }),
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
  environment: EnvFilter,
) {
  return queryOptions<ShookshokStatsData, DashboardError, ShookshokStatsData, ShookshokKey>({
    queryKey: shookshokStatsKey(days, version, channel, os, environment),
    queryFn: async ({ signal, client, queryKey }) => {
      const id = keyId(queryKey);
      const mode: FetchMode = forced.has(id) ? 'force' : client.getQueryData(queryKey) ? 'fresh' : 'swr';
      const data = await fetchShookshokStats(days, version, channel, os, environment, mode, signal);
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
      shookshokStatsOptions(prefs.days, prefs.version, prefs.channel, prefs.os, prefs.environment),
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
  JSON.stringify([d.summary, d.daily, d.tools, d.versions, d.channels, d.errors, d.toolDetails]);

export function useShookshokStats() {
  const client = useQueryClient();
  const [days, setDaysState] = useState<Period>(prefs.days);
  const [version, setVersionState] = useState<string>(prefs.version);
  const [channel, setChannelState] = useState<ChannelFilter>(prefs.channel);
  const [os, setOsState] = useState<OsFilter>(prefs.os);
  const [environment, setEnvironmentState] = useState<EnvFilter>(prefs.environment);
  const [automatic, setAutomatic] = useState(prefs.automatic);
  const [notice, setNotice] = useState('');
  const [refreshState, setRefreshState] = useState<RefreshState>('idle');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const visible = useSyncExternalStore(subscribeFocus, () => focusManager.isFocused(), () => true);
  const online = useSyncExternalStore(subscribeOnline, () => onlineManager.isOnline(), () => true);

  const query = useQuery({
    ...shookshokStatsOptions(days, version, channel, os, environment),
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
    if (status !== 'success' || isPlaceholderData || isFetching || !rawData?.stale || followed.current === dataUpdatedAt) return;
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

  const refresh = useCallback(async () => {
    if (refreshState === 'running') return;
    if (Date.now() < cooldownUntil) {
      setNotice(`${Math.ceil((cooldownUntil - Date.now()) / 1000)}초 후 다시 갱신할 수 있습니다.`);
      return;
    }
    const key = shookshokStatsKey(days, version, channel, os, environment);
    const id = keyId(key);
    const before = client.getQueryData<ShookshokStatsData>(key);
    setCooldownUntil(Date.now() + COOLDOWN_MS);
    setNotice('');
    setRefreshState('running');
    forced.add(id);
    try {
      const result = await refetch({ cancelRefetch: true });
      if (result.isError || !result.data) {
        setRefreshState('failed');
        return;
      }
      const changed = !before || signature(before) !== signature(result.data);
      setRefreshState(changed ? 'done' : 'unchanged');
      setNotice(changed ? '최신 집계를 반영했습니다.' : '최신 집계를 확인했습니다 · 변동 없음');
    } finally {
      forced.delete(id);
    }
  }, [channel, client, cooldownUntil, days, environment, os, refreshState, refetch, version]);

  const prefetch = useCallback(
    (d: Period, v: string, c: ChannelFilter, o: OsFilter, env: EnvFilter) => {
      void client.prefetchQuery(shookshokStatsOptions(d, v, c, o, env));
    },
    [client],
  );

  const intentTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const intent = useCallback(
    (d: Period, v: string, c: ChannelFilter, o: OsFilter, env: EnvFilter) => ({
      onPointerEnter: () => {
        clearTimeout(intentTimer.current);
        intentTimer.current = setTimeout(() => prefetch(d, v, c, o, env), INTENT_DELAY_MS);
      },
      onPointerLeave: () => clearTimeout(intentTimer.current),
      onFocus: () => prefetch(d, v, c, o, env),
    }),
    [prefetch],
  );
  useEffect(() => () => clearTimeout(intentTimer.current), []);

  const currentKey = shookshokStatsKey(days, version, channel, os, environment);
  const delay =
    automatic && !isFetching
      ? pollDelay(client.getQueryState<ShookshokStatsData, DashboardError>(currentKey), currentKey)
      : false;
  const settledAt = Math.max(dataUpdatedAt, query.errorUpdatedAt);

  return {
    days,
    version,
    channel,
    os,
    environment,
    automatic,
    visible,
    online,
    data,
    query,
    refresh,
    intent,
    refreshState,
    cooldownUntil,
    notice,
    fatal: FATAL.has(error?.code ?? ''),
    isPlaceholder: !!data && isPlaceholderData,
    isRevalidating: !!data?.revalidating || (!!data && !isPlaceholderData && isFetching),
    nextRefreshAt: typeof delay === 'number' && settledAt > 0 ? settledAt + delay : null,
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
