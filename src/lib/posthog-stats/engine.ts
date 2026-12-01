import pLimit from 'p-limit';
import { StatsError, type Config, type QueryResult, type RefreshMode } from './transport';

export type { Config };
export type Runner = (config: Config, sql: string, refresh: RefreshMode, signal: AbortSignal) => Promise<QueryResult | null>;
/** 백그라운드 작업을 응답 이후까지 유지한다. 라우트에서는 next/server의 after를 넘긴다. */
export type Schedule = (task: Promise<unknown>) => void;
/** swr: 오래된 캐시라도 즉시 응답하고 뒤에서 재집계. fresh: 신선한 집계까지 대기. force: 캐시 무시하고 재집계. */
export const FETCH_MODES = ['swr', 'fresh', 'force'] as const;
export type FetchMode = typeof FETCH_MODES[number];
export const FRESH_MS = 5 * 60_000;
export const STALE_MAX_MS = 6 * 3600_000;

export type SnapshotMeta = {
  queriedAt: string;
  calculatedAt: string;
  ageMs: number;
  cached: boolean;
  stale: boolean;
  revalidating: boolean;
};

type Entry = { result: QueryResult; refreshedAt: number };
type Resolved = { entry: Entry; cached: boolean; revalidating: boolean };

const REQUEST_BUDGET_MS = 45_000;
const BACKGROUND_BUDGET_MS = 50_000;
const PROBE_TIMEOUT_MS = 8_000;
const MAX_ENTRIES = 64;
const MAX_RETRY_WAIT_MS = 5_000;
const timeout = () => new StatsError('TIMEOUT', '통계 집계 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.', 504);

/**
 * PostHog 집계 공용 실행기. 인스턴스 단위 L1 캐시(SQL별 LRU)와 진행 중 계산을 공유한다.
 */
export function createPosthogStatsEngine<
  TInput extends { mode: FetchMode },
  TQueries extends Record<string, string>,
  TBounds,
  TData,
>({
  run,
  buildQueries,
  assemble,
  now = Date.now,
  sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)),
  random = Math.random,
}: {
  run: Runner;
  buildQueries: (input: TInput, at: Date) => { bounds: TBounds; queries: TQueries };
  assemble: (
    input: TInput,
    bounds: TBounds,
    results: { [K in keyof TQueries]: unknown[][] },
    meta: SnapshotMeta,
  ) => TData;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}) {
  const cache = new Map<string, Entry>();
  const computing = new Map<string, Promise<Entry>>();
  const computeLimit = pLimit(2);
  const probeLimit = pLimit(4);

  const age = (entry: Entry) => Math.max(0, now() - entry.refreshedAt);
  const isFresh = (entry: Entry | undefined): entry is Entry => !!entry && age(entry) < FRESH_MS;
  const isUsable = (entry: Entry | undefined): entry is Entry => !!entry && age(entry) <= STALE_MAX_MS;
  const keyOf = (config: Config, sql: string) => `${config.project}\n${sql}`;

  function toEntry(result: QueryResult): Entry {
    const parsed = Date.parse(result.last_refresh ?? '');
    return { result, refreshedAt: Number.isFinite(parsed) ? Math.min(parsed, now()) : now() };
  }
  function recall(key: string) {
    const entry = cache.get(key);
    if (entry) {
      cache.delete(key);
      cache.set(key, entry);
    }
    return entry;
  }
  function remember(key: string, entry: Entry): Entry {
    const current = cache.get(key);
    const next = current && current.refreshedAt > entry.refreshedAt ? current : entry;
    cache.delete(key);
    cache.set(key, next);
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    return next;
  }

  async function withRetry<T>(attempt: () => Promise<T>, deadline: number, retries = 2): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof StatsError) || !error.retryable || i >= retries) throw error;
        const wait = Math.max(error.retryAfterMs ?? 0, 500 * 2 ** i * (0.5 + random()));
        if (wait > MAX_RETRY_WAIT_MS || now() + wait >= deadline - 1_000) throw error;
        await sleep(wait);
      }
    }
  }

  function compute(config: Config, key: string, sql: string, deadline: number): Promise<Entry> {
    const running = computing.get(key);
    if (running) return running;
    const task = withRetry(
      () =>
        computeLimit(async () => {
          const remaining = deadline - now();
          if (remaining <= 0) throw timeout();
          const result = await run(config, sql, 'force_blocking', AbortSignal.timeout(remaining));
          if (!result) throw new StatsError('INCOMPLETE', '집계가 아직 완료되지 않았거나 결과가 불완전합니다. 잠시 후 다시 갱신해 주세요.');
          return result;
        }),
      deadline,
    )
      .then(result => remember(key, toEntry(result)))
      .finally(() => computing.delete(key));
    computing.set(key, task);
    return task;
  }

  async function probe(config: Config, key: string, sql: string): Promise<Entry | undefined> {
    try {
      const result = await probeLimit(() => run(config, sql, 'force_cache', AbortSignal.timeout(PROBE_TIMEOUT_MS)));
      return result ? remember(key, toEntry(result)) : undefined;
    } catch (error) {
      if (error instanceof StatsError && error.code === 'POSTHOG_ACCESS') throw error;
      return undefined;
    }
  }

  async function resolve(config: Config, sql: string, mode: FetchMode, deadline: number, schedule?: Schedule): Promise<Resolved> {
    const key = keyOf(config, sql);
    if (mode === 'force') return { entry: await compute(config, key, sql, deadline), cached: false, revalidating: false };
    let entry = recall(key);
    if (isFresh(entry)) return { entry, cached: true, revalidating: false };
    const running = computing.get(key);
    if (running) {
      if (mode === 'swr' && isUsable(entry)) return { entry, cached: true, revalidating: true };
      return { entry: await running, cached: false, revalidating: false };
    }
    entry = (await probe(config, key, sql)) ?? entry;
    if (isFresh(entry)) return { entry, cached: true, revalidating: false };
    if (mode === 'swr' && isUsable(entry) && schedule) {
      const background = computing.get(key) ?? compute(config, key, sql, now() + BACKGROUND_BUDGET_MS);
      schedule(background.catch(() => undefined));
      return { entry, cached: true, revalidating: true };
    }
    return { entry: await compute(config, key, sql, deadline), cached: false, revalidating: false };
  }

  async function getSnapshot(config: Config, input: TInput, schedule?: Schedule): Promise<TData> {
    const { bounds, queries } = buildQueries(input, new Date(now()));
    const deadline = now() + REQUEST_BUDGET_MS;
    const keys = Object.keys(queries) as (keyof TQueries)[];
    const sqls = keys.map(k => queries[k]);
    const parts = await Promise.all(sqls.map(sql => resolve(config, sql, input.mode, deadline, schedule)));
    const at = now();
    const oldest = Math.min(...parts.map(p => p.entry.refreshedAt));
    const results = {} as { [K in keyof TQueries]: unknown[][] };
    keys.forEach((k, idx) => {
      results[k] = parts[idx].entry.result.results;
    });
    try {
      return assemble(input, bounds, results, {
        queriedAt: new Date(at).toISOString(),
        calculatedAt: new Date(oldest).toISOString(),
        ageMs: Math.max(0, at - oldest),
        cached: parts.some(p => p.cached || p.entry.result.is_cached === true),
        stale: parts.some(p => !isFresh(p.entry)),
        revalidating: parts.some(p => p.revalidating),
      });
    } catch {
      for (const sql of sqls) cache.delete(keyOf(config, sql));
      throw new StatsError('INVALID_RESULT', '통계 응답을 확인하지 못했습니다. 다시 조회해 주세요.');
    }
  }

  return { getSnapshot };
}
