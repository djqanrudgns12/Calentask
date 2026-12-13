import pLimit from 'p-limit';
import { StatsError, type Config, type QueryResult, type RefreshMode, type StatsDiagnostic } from './transport';

export type { Config };
export type Runner = (config: Config, sql: string, refresh: RefreshMode, signal: AbortSignal) => Promise<QueryResult | null>;
export type SectionRunner = (
  config: Config,
  sql: string,
  refresh: RefreshMode,
  signal: AbortSignal,
  section?: string,
) => Promise<QueryResult | null>;
/** 백그라운드 작업을 응답 이후까지 유지한다. 라우트에서는 next/server의 after를 넘긴다. */
export type Schedule = (task: Promise<unknown>) => void;
/** swr: 오래된 캐시라도 즉시 응답하고 뒤에서 재집계. fresh: 신선한 집계까지 대기. force: 캐시 무시하고 재집계. */
export const FETCH_MODES = ['swr', 'fresh', 'force'] as const;
export type FetchMode = typeof FETCH_MODES[number];
export const FRESH_MS = 5 * 60_000;
export const STALE_MAX_MS = 6 * 3600_000;
export const STALE_ERROR_FALLBACK_MS = 24 * 3600_000;

export type SectionErrorInfo = {
  code: string;
  message: string;
  retryable: boolean;
  staleServed?: boolean;
  diagnostic?: StatsDiagnostic;
};

export type SnapshotMeta = {
  queriedAt: string;
  calculatedAt: string;
  ageMs: number;
  cached: boolean;
  stale: boolean;
  revalidating: boolean;
  degraded?: boolean;
  sectionErrors?: Record<string, SectionErrorInfo>;
  queryTimings?: Record<string, number>;
};

type Entry = { result: QueryResult; refreshedAt: number };
type Resolved = {
  entry: Entry | null;
  cached: boolean;
  revalidating: boolean;
  durationMs: number;
  error?: SectionErrorInfo;
};

const REQUEST_BUDGET_MS = 45_000;
const BACKGROUND_BUDGET_MS = 50_000;
const PROBE_TIMEOUT_MS = 8_000;
const MAX_ENTRIES = 96;
const MAX_RETRY_WAIT_MS = 5_000;
const timeout = (section?: string) =>
  new StatsError('TIMEOUT', '통계 집계 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.', 504, false, undefined, { section });

const FATAL_CODES = new Set(['POSTHOG_ACCESS', 'POSTHOG_PROJECT_NOT_FOUND', 'POSTHOG_QUERY_INVALID']);

/**
 * PostHog 집계 공용 실행기. 인스턴스 단위 L1 캐시(SQL별 LRU), 진행 중 계산 공유, 선택 쿼리 부분 격리를 제공한다.
 */
export function createPosthogStatsEngine<
  TInput extends { mode: FetchMode; retrySections?: readonly string[] },
  TQueries extends Record<string, string>,
  TBounds,
  TData,
  TOptional extends keyof TQueries = never,
>({
  run,
  runSection,
  buildQueries,
  assemble,
  optionalKeys,
  staleIfError = false,
  sectionErrorsMarkStale = true,
  computeConcurrency = 3,
  now = Date.now,
  sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)),
  random = Math.random,
}: {
  run?: Runner;
  runSection?: SectionRunner;
  buildQueries: (input: TInput, at: Date) => { bounds: TBounds; queries: TQueries };
  assemble: (
    input: TInput,
    bounds: TBounds,
    results: { [K in keyof TQueries]: K extends TOptional ? unknown[][] | null : unknown[][] },
    meta: SnapshotMeta,
  ) => TData;
  optionalKeys?: readonly TOptional[];
  staleIfError?: boolean;
  /**
   * 선택 섹션 오류가 있으면 스냅샷 전체를 stale로 표시할지. 기본 true(슉쇽).
   * false면 stale은 실제 집계 신선도만 뜻하고, 섹션 오류는 degraded·sectionErrors로만 알린다.
   * (Tidy처럼 브라우저가 stale을 받으면 곧바로 다시 조회하는 화면에서, 계속 실패하는 보조 섹션이 무한 재조회를 만들지 않게 한다.)
   */
  sectionErrorsMarkStale?: boolean;
  computeConcurrency?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}) {
  const cache = new Map<string, Entry>();
  const computing = new Map<string, Promise<Entry>>();
  const computeLimit = pLimit(Math.max(1, Math.min(8, Math.trunc(computeConcurrency))));
  const probeLimit = pLimit(6);
  const optionalSet = new Set<keyof TQueries>(optionalKeys ?? []);
  const invokeRun: SectionRunner =
    runSection ??
    (run
      ? (config, sql, refresh, signal) => run(config, sql, refresh, signal)
      : () => {
          throw new StatsError('SETUP_REQUIRED', 'PostHog 쿼리 실행기가 설정되지 않았습니다.', 500, false);
        });

  const age = (entry: Entry) => Math.max(0, now() - entry.refreshedAt);
  const isFresh = (entry: Entry | undefined): entry is Entry => !!entry && age(entry) < FRESH_MS;
  const isUsable = (entry: Entry | undefined): entry is Entry => !!entry && age(entry) <= STALE_MAX_MS;
  const isErrorFallbackUsable = (entry: Entry | undefined): entry is Entry =>
    staleIfError && !!entry && age(entry) <= STALE_ERROR_FALLBACK_MS;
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

  function compute(config: Config, key: string, sql: string, deadline: number, section?: string): Promise<Entry> {
    const running = computing.get(key);
    if (running) return running;
    const task = withRetry(
      () =>
        computeLimit(async () => {
          const remaining = deadline - now();
          if (remaining <= 0) throw timeout(section);
          const result = await invokeRun(config, sql, 'force_blocking', AbortSignal.timeout(remaining), section);
          if (!result) {
            throw new StatsError(
              'INCOMPLETE',
              '집계가 아직 완료되지 않았거나 결과가 불완전합니다. 잠시 후 다시 갱신해 주세요.',
              502,
              false,
              undefined,
              { section },
            );
          }
          return result;
        }),
      deadline,
    )
      .then(result => remember(key, toEntry(result)))
      .finally(() => computing.delete(key));
    computing.set(key, task);
    return task;
  }

  async function probe(config: Config, key: string, sql: string, section?: string): Promise<Entry | undefined> {
    try {
      const result = await probeLimit(() =>
        invokeRun(config, sql, 'force_cache', AbortSignal.timeout(PROBE_TIMEOUT_MS), section),
      );
      return result ? remember(key, toEntry(result)) : undefined;
    } catch (error) {
      if (error instanceof StatsError && FATAL_CODES.has(error.code)) throw error;
      return undefined;
    }
  }

  async function resolveCore(
    config: Config,
    sql: string,
    mode: FetchMode,
    deadline: number,
    section: string,
    schedule?: Schedule,
  ): Promise<Resolved> {
    const started = now();
    const key = keyOf(config, sql);
    if (mode === 'force') {
      const entry = await compute(config, key, sql, deadline, section);
      return { entry, cached: false, revalidating: false, durationMs: Math.max(0, now() - started) };
    }
    let entry = recall(key);
    if (isFresh(entry)) {
      return { entry, cached: true, revalidating: false, durationMs: Math.max(0, now() - started) };
    }
    const running = computing.get(key);
    if (running) {
      if (mode === 'swr' && isUsable(entry)) {
        return { entry, cached: true, revalidating: true, durationMs: Math.max(0, now() - started) };
      }
      const awaited = await running;
      return { entry: awaited, cached: false, revalidating: false, durationMs: Math.max(0, now() - started) };
    }
    entry = (await probe(config, key, sql, section)) ?? entry;
    if (isFresh(entry)) {
      return { entry, cached: true, revalidating: false, durationMs: Math.max(0, now() - started) };
    }
    if (mode === 'swr' && isUsable(entry) && schedule) {
      const background = computing.get(key) ?? compute(config, key, sql, now() + BACKGROUND_BUDGET_MS, section);
      schedule(background.catch(() => undefined));
      return { entry, cached: true, revalidating: true, durationMs: Math.max(0, now() - started) };
    }
    const computed = await compute(config, key, sql, deadline, section);
    return { entry: computed, cached: false, revalidating: false, durationMs: Math.max(0, now() - started) };
  }

  function toSectionError(error: unknown, section: string, staleServed = false): SectionErrorInfo {
    if (error instanceof StatsError) {
      return {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
        ...(staleServed ? { staleServed: true } : {}),
        ...(error.diagnostic ? { diagnostic: error.diagnostic } : {}),
      };
    }
    return {
      code: 'UNAVAILABLE',
      message: '일부 통계를 불러오지 못했습니다.',
      retryable: true,
      ...(staleServed ? { staleServed: true } : {}),
      diagnostic: { section },
    };
  }

  async function resolveKey(
    config: Config,
    sectionKey: keyof TQueries,
    sql: string,
    effectiveMode: FetchMode,
    deadline: number,
    schedule?: Schedule,
  ): Promise<Resolved> {
    const section = String(sectionKey);
    const isOptional = optionalSet.has(sectionKey);
    const fallbackEntry = recall(keyOf(config, sql));
    const started = now();
    try {
      return await resolveCore(config, sql, effectiveMode, deadline, section, schedule);
    } catch (error) {
      if (error instanceof StatsError && (error.code === 'POSTHOG_ACCESS' || error.code === 'POSTHOG_PROJECT_NOT_FOUND')) {
        throw error;
      }
      if (effectiveMode !== 'force' && isErrorFallbackUsable(fallbackEntry)) {
        return {
          entry: fallbackEntry,
          cached: true,
          revalidating: false,
          durationMs: Math.max(0, now() - started),
          error: toSectionError(error, section, true),
        };
      }
      if (!isOptional) throw error;
      return {
        entry: null,
        cached: false,
        revalidating: false,
        durationMs: Math.max(0, now() - started),
        error: toSectionError(error, section, false),
      };
    }
  }

  async function getSnapshot(config: Config, input: TInput, schedule?: Schedule): Promise<TData> {
    const { bounds, queries } = buildQueries(input, new Date(now()));
    const deadline = now() + REQUEST_BUDGET_MS;
    const keys = Object.keys(queries) as (keyof TQueries)[];
    const sqls = keys.map(k => queries[k]);
    const retryFilter = input.retrySections?.length ? new Set(input.retrySections) : null;

    const parts = await Promise.all(
      keys.map((k, idx) => {
        const modeForKey: FetchMode =
          input.mode === 'force' && retryFilter && !retryFilter.has(String(k)) ? 'fresh' : input.mode;
        return resolveKey(config, k, sqls[idx], modeForKey, deadline, schedule);
      }),
    );

    const at = now();
    const validEntries = parts.map(p => p.entry).filter((e): e is Entry => e !== null);
    const oldest = validEntries.length ? Math.min(...validEntries.map(e => e.refreshedAt)) : at;

    const results = {} as { [K in keyof TQueries]: K extends TOptional ? unknown[][] | null : unknown[][] };
    const sectionErrors: Record<string, SectionErrorInfo> = {};
    const queryTimings: Record<string, number> = {};

    keys.forEach((k, idx) => {
      const part = parts[idx];
      const name = String(k);
      queryTimings[name] = part.durationMs;
      if (part.error) {
        sectionErrors[name] = part.error;
      }
      if (part.entry) {
        (results as Record<string, unknown[][] | null>)[name] = part.entry.result.results;
      } else {
        (results as Record<string, unknown[][] | null>)[name] = null;
      }
    });

    const hasErrors = Object.keys(sectionErrors).length > 0;

    try {
      return assemble(input, bounds, results, {
        queriedAt: new Date(at).toISOString(),
        calculatedAt: new Date(oldest).toISOString(),
        ageMs: Math.max(0, at - oldest),
        cached: parts.some(p => p.entry !== null && (p.cached || p.entry.result.is_cached === true)),
        stale: validEntries.some(e => !isFresh(e)) || (sectionErrorsMarkStale && hasErrors),
        revalidating: parts.some(p => p.revalidating),
        ...(hasErrors ? { degraded: true, sectionErrors } : {}),
        ...(optionalSet.size > 0 ? { queryTimings } : {}),
      });
    } catch {
      for (const sql of sqls) cache.delete(keyOf(config, sql));
      throw new StatsError('INVALID_RESULT', '통계 응답을 확인하지 못했습니다. 다시 조회해 주세요.');
    }
  }

  return { getSnapshot };
}
