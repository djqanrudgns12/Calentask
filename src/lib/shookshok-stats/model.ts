import { FETCH_MODES, FRESH_MS, STALE_MAX_MS, type FetchMode, type SnapshotMeta } from '../posthog-stats/engine';

export { FETCH_MODES, FRESH_MS, STALE_MAX_MS, type FetchMode, type SnapshotMeta };

export const PERIODS = [1, 7, 30, 90] as const;
export type Period = typeof PERIODS[number];

export const CHANNELS = ['all', 'win-store', 'win-nsis', 'win-portable', 'mac-app'] as const;
export type ChannelFilter = typeof CHANNELS[number];

export const OS_FILTERS = ['all', 'windows', 'macos'] as const;
export type OsFilter = typeof OS_FILTERS[number];

export const ENV_FILTERS = ['production', 'test'] as const;
export type EnvFilter = typeof ENV_FILTERS[number];

export const BREAKDOWN_LIMIT = 1000;
export const DETAIL_LIMIT = 1000;

export const SHOOKSHOK_TOOL_NAMES: Record<string, string> = {
  capture_region: '스마트 캡처',
  capture_quick: '빠른·창 캡처',
  capture_annotate: '캡처 주석',
  capture_toast: '결과 카드',
  record: '화면 녹화',
  draw: '화면 판서',
  board: '칠판',
  live_zoom: '실시간 확대',
  pin: '화면 고정(핀)',
  topmost: '창 항상 위',
  timer: '교실 타이머',
  system_ui: '설정·도움말·업데이트',
};

export const CHANNEL_LABELS: Record<string, string> = {
  'win-store': 'Microsoft Store',
  'win-nsis': 'Windows 설치형 (.exe)',
  'win-portable': 'Windows 포터블 (.zip)',
  'mac-app': 'macOS 앱',
  unknown: '미확인',
};

export type ShookshokStatsInput = {
  days: Period;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  environment: EnvFilter;
  mode: FetchMode;
};

export type ShookshokDaily = {
  date: string;
  dau: number | null;
  minutes: number | null;
  sessions: number | null;
  events: number;
};

export type ShookshokBreakdown = {
  key: string;
  minutes: number;
  installDays: number;
};

export type ShookshokChannelRow = {
  key: string;
  channel: string;
  os: string;
  minutes: number;
  installDays: number;
};

export type ShookshokErrorRow = {
  code: string;
  count: number;
  installDays: number;
};

export type ShookshokToolDetailRow = {
  category: string;
  metric: string;
  count: number;
  installDays: number;
};

export type ShookshokStatsData = SnapshotMeta & {
  days: Period;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  environment: EnvFilter;
  from: string;
  through: string;
  summary: {
    todayDau: number;
    avgDau: number;
    peakDau: number;
    activeInstallDays: number;
    prevAvgDau: number;
    minutes: number;
    sessions: number;
    versionSeen: number;
    errors: number;
    events: number;
    lastEvent: string | null;
  };
  daily: ShookshokDaily[];
  versions: ShookshokBreakdown[];
  channels: ShookshokChannelRow[];
  tools: ShookshokBreakdown[];
  errors: ShookshokErrorRow[];
  toolDetails: ShookshokToolDetailRow[];
};

const ALLOWED_KEYS = new Set(['days', 'version', 'channel', 'os', 'environment', 'mode']);

export function parseShookshokInput(value: unknown): ShookshokStatsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('조회 조건을 확인해 주세요.');
  }
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(k => !ALLOWED_KEYS.has(k))) {
    throw new Error('지원하지 않는 조회 조건입니다.');
  }
  const days = v.days ?? 7;
  const version = v.version ?? 'all';
  const channel = v.channel ?? 'all';
  const os = v.os ?? 'all';
  const environment = v.environment ?? 'production';
  const mode = v.mode ?? 'fresh';

  if (
    !PERIODS.includes(days as Period) ||
    typeof version !== 'string' ||
    (version !== 'all' && !/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-zA-Z0-9.-]{1,20})?$/.test(version)) ||
    !CHANNELS.includes(channel as ChannelFilter) ||
    !OS_FILTERS.includes(os as OsFilter) ||
    !ENV_FILTERS.includes(environment as EnvFilter) ||
    !FETCH_MODES.includes(mode as FetchMode)
  ) {
    throw new Error('지원하지 않는 조회 조건입니다.');
  }
  return {
    days: days as Period,
    version,
    channel: channel as ChannelFilter,
    os: os as OsFilter,
    environment: environment as EnvFilter,
    mode: mode as FetchMode,
  };
}

export function periodBounds(days: Period, now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const midnight = new Date(`${kst}T00:00:00+09:00`).getTime();
  const start = midnight - (days - 1) * 86400_000;
  return {
    from: new Date(start).toISOString(),
    through: kst,
    previousFrom: new Date(start - days * 86400_000).toISOString(),
    until: new Date(midnight + 86400_000).toISOString(),
  };
}

export function numeric(value: unknown): number {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n) || n < 0) {
    throw new Error('집계 응답 형식이 올바르지 않습니다.');
  }
  return n;
}

export function fillShookshokDays(from: string, days: Period, rows: unknown[][]): ShookshokDaily[] {
  const map = new Map(rows.map(row => [String(row[0]), row]));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(new Date(from).getTime() + i * 86400_000 + 9 * 3600_000).toISOString().slice(0, 10);
    const r = map.get(date);
    return {
      date,
      dau: r ? numeric(r[1]) : null,
      minutes: r ? numeric(r[2]) : null,
      sessions: r ? numeric(r[3]) : null,
      events: r ? numeric(r[4]) : 0,
    };
  });
}

const byMinutesThenInstallDays = <T extends { minutes: number; installDays: number; key: string }>(a: T, b: T) =>
  b.minutes - a.minutes || b.installDays - a.installDays || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function splitShookshokBreakdown(rows: unknown[][]) {
  if (rows.length >= BREAKDOWN_LIMIT) {
    throw new Error('통합 집계가 행 상한에 닿았습니다.');
  }
  const versions: ShookshokBreakdown[] = [];
  const channels: ShookshokChannelRow[] = [];
  const tools: ShookshokBreakdown[] = [];
  const errors: ShookshokErrorRow[] = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 4) {
      throw new Error('통합 집계 행 형식이 올바르지 않습니다.');
    }
    const kind = String(row[0]);
    const key = String(row[1]);
    const count = numeric(row[2]);
    const installDays = numeric(row[3]);

    if (kind === 'ver') {
      versions.push({ key, minutes: count, installDays });
    } else if (kind === 'ch') {
      const idx = key.lastIndexOf(':');
      const channel = idx > 0 ? key.slice(0, idx) : key;
      const os = idx > 0 ? key.slice(idx + 1) : 'unknown';
      channels.push({ key, channel, os, minutes: count, installDays });
    } else if (kind === 'tool') {
      tools.push({ key, minutes: count, installDays });
    } else if (kind === 'err') {
      errors.push({ code: key, count, installDays });
    }
  }

  return {
    versions: versions.sort(byMinutesThenInstallDays).slice(0, 100),
    channels: channels.sort(byMinutesThenInstallDays).slice(0, 100),
    tools: tools.sort(byMinutesThenInstallDays).slice(0, 50),
    errors: errors.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)).slice(0, 50),
  };
}

export function splitShookshokToolDetails(rows: unknown[][]): ShookshokToolDetailRow[] {
  if (rows.length >= DETAIL_LIMIT) {
    throw new Error('도구 세부 집계가 행 상한에 닿았습니다.');
  }
  const details: ShookshokToolDetailRow[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 4) {
      throw new Error('도구 세부 집계 행 형식이 올바르지 않습니다.');
    }
    const category = String(row[0]);
    const metric = String(row[1]);
    if (!category || !metric) continue;
    details.push({
      category,
      metric,
      count: numeric(row[2]),
      installDays: numeric(row[3]),
    });
  }
  return details.sort((a, b) => b.count - a.count || (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : 0));
}

export function assembleShookshokStats(
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'environment'>,
  bounds: ReturnType<typeof periodBounds>,
  results: { summary: unknown[][]; daily: unknown[][]; breakdown: unknown[][]; toolDetails: unknown[][] },
  meta: SnapshotMeta,
): ShookshokStatsData {
  const r = results.summary[0];
  if (!r || r.length !== 10) {
    throw new Error('종합 집계 응답 형식이 올바르지 않습니다.');
  }

  const todayDau = numeric(r[0]);
  const activeInstallDays = numeric(r[1]);
  const prevInstallDays = numeric(r[2]);
  const prevObservedDays = numeric(r[3]);
  const minutes = numeric(r[4]);
  const sessions = numeric(r[5]);
  const versionSeen = numeric(r[6]);
  const errorsCount = numeric(r[7]);
  const events = numeric(r[8]);
  const lastEvent = events > 0 && r[9] ? String(r[9]) : null;

  const daily = fillShookshokDays(bounds.from, input.days, results.daily);
  const peakDau = daily.reduce((max, d) => Math.max(max, d.dau ?? 0), 0);
  const observedDays = daily.filter(d => (d.dau ?? 0) > 0).length;
  const avgDau = observedDays > 0 ? Math.round((activeInstallDays / observedDays) * 10) / 10 : 0;
  const prevAvgDau = prevObservedDays > 0 ? Math.round((prevInstallDays / prevObservedDays) * 10) / 10 : 0;

  return {
    days: input.days,
    version: input.version,
    channel: input.channel,
    os: input.os,
    environment: input.environment,
    from: bounds.from,
    through: bounds.through,
    ...meta,
    summary: {
      todayDau,
      avgDau,
      peakDau,
      activeInstallDays,
      prevAvgDau,
      minutes,
      sessions,
      versionSeen,
      errors: errorsCount,
      events,
      lastEvent,
    },
    daily,
    ...splitShookshokBreakdown(results.breakdown),
    toolDetails: splitShookshokToolDetails(results.toolDetails),
  };
}
