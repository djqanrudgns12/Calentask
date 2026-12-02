export type StatsDiagnostic = {
  section?: string;
  upstreamStatus?: number;
  posthogType?: string;
  hint?: string;
};

export class StatsError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 502,
    public retryable = false,
    public retryAfterMs?: number,
    public diagnostic?: StatsDiagnostic,
  ) {
    super(message);
  }
}

export type QueryResult = { results: unknown[][]; is_cached?: boolean; last_refresh?: string };
export type Config = { key: string; project: string };
/** force_blocking: 항상 재집계. force_cache: PostHog 캐시만 확인하고 계산하지 않는다(미스면 null). */
export type RefreshMode = 'force_blocking' | 'force_cache';

export type RunQueryOptions = {
  queryName?: string;
  filterTestAccounts?: boolean;
  section?: string;
};

function sanitizeDiagnosticDetail(raw: string, apiKey: string): string {
  const scrubbed = apiKey ? raw.split(apiKey).join('[REDACTED]') : raw;
  return scrubbed.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export async function runQuery(
  config: Config,
  sql: string,
  refresh: 'force_blocking',
  signal: AbortSignal,
  request?: typeof fetch,
  options?: string | RunQueryOptions,
): Promise<QueryResult>;
export async function runQuery(
  config: Config,
  sql: string,
  refresh: RefreshMode,
  signal: AbortSignal,
  request?: typeof fetch,
  options?: string | RunQueryOptions,
): Promise<QueryResult | null>;
export async function runQuery(
  config: Config,
  sql: string,
  refresh: RefreshMode,
  signal: AbortSignal,
  request: typeof fetch = fetch,
  options: string | RunQueryOptions = 'Calentask PostHog 통계',
): Promise<QueryResult | null> {
  const opts = typeof options === 'string' ? { queryName: options } : options;
  const queryName = opts.queryName ?? 'Calentask PostHog 통계';
  const filterTestAccounts = opts.filterTestAccounts ?? true;
  const section = opts.section;

  let response: Response;
  try {
    response = await request(`https://us.posthog.com/api/projects/${config.project}/query/`, {
      method: 'POST',
      cache: 'no-store',
      signal,
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      // 날짜는 검증된 SQL에서 한 번만 제한한다. 기본 7일 필터가 비교 기간을 자르지 않게 all을 지정한다.
      body: JSON.stringify({
        query: { kind: 'HogQLQuery', query: sql, filters: { dateRange: { date_from: 'all' }, filterTestAccounts } },
        refresh,
        name: queryName,
      }),
    });
  } catch {
    if (signal.aborted) {
      throw new StatsError('TIMEOUT', '통계 집계 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.', 504, false, undefined, {
        section,
      });
    }
    throw new StatsError('NETWORK', 'PostHog 연결이 일시적으로 끊겼습니다. 잠시 후 다시 시도해 주세요.', 503, true, undefined, {
      section,
    });
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new StatsError(
        'POSTHOG_ACCESS',
        'PostHog 키와 프로젝트 접근 권한, Query의 Read 권한을 확인해 주세요.',
        502,
        false,
        undefined,
        { section, upstreamStatus: response.status },
      );
    }
    if (response.status === 404) {
      throw new StatsError(
        'POSTHOG_PROJECT_NOT_FOUND',
        'PostHog 프로젝트 ID를 찾을 수 없습니다. 프로젝트 설정을 확인해 주세요.',
        502,
        false,
        undefined,
        { section, upstreamStatus: 404 },
      );
    }
    if (response.status === 429) {
      throw new StatsError(
        'RATE_LIMIT',
        '조회 요청이 많습니다. 잠시 후 다시 갱신해 주세요.',
        429,
        true,
        retryAfter(response.headers.get('retry-after')),
        { section, upstreamStatus: 429 },
      );
    }

    let posthogType: string | undefined;
    let hint: string | undefined;
    try {
      const rawText = await response.text();
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as { type?: unknown; detail?: unknown; error?: unknown };
          if (typeof parsed.type === 'string') posthogType = parsed.type;
          const detailRaw =
            typeof parsed.detail === 'string'
              ? parsed.detail
              : typeof parsed.error === 'string'
                ? parsed.error
                : rawText;
          hint = sanitizeDiagnosticDetail(detailRaw, config.key);
        } catch {
          hint = sanitizeDiagnosticDetail(rawText, config.key);
        }
      }
    } catch {
      // 응답 본문 읽기 실패는 무시
    }

    console.error('[posthog-stats] query failed', {
      queryName,
      section: section ?? 'unknown',
      project: config.project,
      upstreamStatus: response.status,
      posthogType,
      hint,
    });

    if (response.status === 400) {
      throw new StatsError(
        'POSTHOG_QUERY_INVALID',
        '일부 통계 쿼리 구문 또는 속성 타입이 PostHog 스키마와 맞지 않습니다.',
        502,
        false,
        undefined,
        { section, upstreamStatus: 400, posthogType, hint },
      );
    }

    throw new StatsError(
      'POSTHOG_ERROR',
      'PostHog에서 통계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      502,
      response.status === 502 || response.status === 503 || response.status === 504,
      undefined,
      { section, upstreamStatus: response.status, posthogType, hint },
    );
  }

  const result = await response.json().catch(() => null);
  if (isComplete(result)) return result;
  if (refresh === 'force_cache') return null;
  throw new StatsError('INCOMPLETE', '집계가 아직 완료되지 않았거나 결과가 불완전합니다. 잠시 후 다시 갱신해 주세요.', 502, false, undefined, {
    section,
  });
}

function isComplete(result: unknown): result is QueryResult {
  if (!result || typeof result !== 'object') return false;
  const r = result as { error?: unknown; query_status?: { error?: unknown; complete?: boolean } | null; hasMore?: boolean; results?: unknown };
  return !r.error && !r.query_status?.error && r.query_status?.complete !== false && r.hasMore !== true &&
    Array.isArray(r.results) && r.results.every(row => Array.isArray(row));
}

/** Retry-After(초 또는 HTTP 날짜)를 밀리초로 바꾼다. 해석할 수 없으면 undefined. */
export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 15 * 60_000) : undefined;
}
