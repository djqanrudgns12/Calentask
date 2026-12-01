import { runQuery as runSharedQuery, StatsError, retryAfter, type Config, type QueryResult, type RefreshMode } from '../posthog-stats/transport';

export { StatsError, retryAfter, type Config, type QueryResult, type RefreshMode };

export async function runQuery(config: Config, sql: string, refresh: 'force_blocking', signal: AbortSignal, request?: typeof fetch): Promise<QueryResult>;
export async function runQuery(config: Config, sql: string, refresh: RefreshMode, signal: AbortSignal, request?: typeof fetch): Promise<QueryResult | null>;
export async function runQuery(
  config: Config,
  sql: string,
  refresh: RefreshMode,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<QueryResult | null> {
  return runSharedQuery(config, sql, refresh, signal, request, 'Calentask Tidy Task 통계');
}
