import type { StatsDiagnostic } from '@/lib/posthog-stats/transport';

export type RefreshState = 'idle' | 'running' | 'done' | 'unchanged' | 'failed';

export class DashboardError extends Error {
  constructor(
    message: string,
    public code: string,
    public retryAfterMs?: number,
    public diagnostic?: StatsDiagnostic,
  ) {
    super(message);
  }
}
