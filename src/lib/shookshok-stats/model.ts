import {
  FETCH_MODES,
  FRESH_MS,
  STALE_MAX_MS,
  type FetchMode,
  type SnapshotMeta,
} from '../posthog-stats/engine';
import {
  ARCH_LABELS,
  CHANNEL_LABELS,
  SHOOKSHOK_EVENTS,
  SHOOKSHOK_TOOL_CATALOG,
  SHOOKSHOK_TOOL_NAMES,
} from './catalog';

export {
  ARCH_LABELS,
  CHANNEL_LABELS,
  FETCH_MODES,
  FRESH_MS,
  SHOOKSHOK_TOOL_NAMES,
  STALE_MAX_MS,
  type FetchMode,
  type SnapshotMeta,
};

/**
 * 조회 기간. 숫자는 오늘(KST)을 마지막 날로 한 최근 N일, `'all'`은 전체 기간이다.
 * 전체 기간을 숫자 0으로 두지 않는다(거짓 값이라 `days || 7` 같은 기본값 처리에 먹힌다).
 */
export const PERIODS = [1, 7, 30, 90, 'all'] as const;
export type Period = typeof PERIODS[number];

/** 전체 기간의 시작일(KST). 운영 앱 이벤트의 첫 KST 날짜다(사이트 이벤트는 2026-12-08부터지만 같은 상수를 쓴다). */
export const ALL_TIME_START_KST = '2026-12-01';
/** 안내 사이트 방문 통계의 첫 KST 날짜. 이전 기간 비교는 이 날짜 뒤에서만 한다. */
export const SITE_START_KST = '2026-12-08';

/** 기간 일수가 이 값 이하면 일 단위, 넘으면 KST ISO 주(월요일 시작) 단위로 그래프·표를 묶는다. */
export const DAILY_GRANULARITY_MAX_DAYS = 92;
export type TrendGranularity = 'day' | 'week';

export const periodLabel = (period: Period) => (period === 'all' ? '전체' : period === 1 ? '오늘' : `${period}일`);

/** URL 쿼리 값(`days=7`, `days=all`)을 기간으로 바꾼다. 빈 값·0·목록 밖 값은 null(기본값 유지). */
export function parsePeriodParam(raw: string | null | undefined): Period | null {
  if (raw === 'all') return 'all';
  if (!raw || !/^\d{1,3}$/.test(raw)) return null;
  const n = Number(raw);
  return PERIODS.includes(n as Period) ? (n as Period) : null;
}

export const CHANNELS = ['all', 'win-store', 'win-nsis', 'win-portable', 'mac-app'] as const;
export type ChannelFilter = typeof CHANNELS[number];

export const OS_FILTERS = ['all', 'windows', 'macos'] as const;
export type OsFilter = typeof OS_FILTERS[number];

export const ARCH_FILTERS = ['all', 'x86_64', 'aarch64'] as const;
export type ArchFilter = typeof ARCH_FILTERS[number];

export const ENV_FILTERS = ['production', 'test'] as const;
export type EnvFilter = typeof ENV_FILTERS[number];

export const isValidShookshokVersion = (version: string) =>
  /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-zA-Z0-9.-]{1,20})?$/.test(version);

export const OPTIONAL_SECTIONS = ['hourly', 'workflowDetails', 'uxAndRelease', 'site', 'audience'] as const;
export type OptionalSectionId = typeof OPTIONAL_SECTIONS[number];
export type SectionId = 'core' | OptionalSectionId;

export const BREAKDOWN_LIMIT = 500;
export const DETAIL_LIMIT = 600;
export const UX_RELEASE_LIMIT = 800;
export const SITE_LIMIT = 400;
export const AUDIENCE_LIMIT = 100;

export type ShookshokStatsInput = {
  days: Period;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  arch: ArchFilter;
  environment: EnvFilter;
  mode: FetchMode;
  retrySections?: OptionalSectionId[];
};

export type ShookshokDaily = {
  date: string;
  dau: number | null;
  alive?: number | null;
  minutes: number | null;
  sessions: number | null;
  appStarted: number;
  errors: number;
  events: number;
};

export type ShookshokHourly = {
  hour: number;
  installDays: number;
  minutes: number;
  sessions: number;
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
  arch: string;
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

export type ShookshokCaptureFunnel = {
  started: number;
  completed: number;
  cancelled: number;
  restored: number;
  cancelBuckets: { bucket: string; hadAnnot: boolean; count: number }[];
};

export type ShookshokOnboardingStepRow = {
  step: string;
  count: number;
  installDays: number;
};

export type ShookshokSurfaceRow = {
  surface: string;
  key: string;
  count: number;
  installDays: number;
};

export type ShookshokSettingRow = {
  action: string;
  settingKey: string;
  count: number;
  installDays: number;
};

export type ShookshokShortcutRow = {
  event: string;
  detail: string;
  count: number;
  installDays: number;
};

export type ShookshokUpdateRow = {
  action: string;
  updateChannel: string;
  errorCode: string;
  count: number;
  installDays: number;
};

export type ShookshokUpdateMetrics = {
  launched: number;
  launchedV2: number;
  launchedLegacy: number;
  verified: number;
  failed: number;
  verifiedRate: number | null;
  failedRate: number | null;
  prefetchReady: number;
  deferReasons: { reason: string; count: number; installDays: number }[];
  resumeWaits: { bucket: string; count: number; installDays: number }[];
  storeActions: { action: string; count: number; installDays: number }[];
};

export type ShookshokCoverageStats = {
  totalEvents: number;
  v2Events: number;
  pct: number | null;
  legacyPct: number | null;
  partial: boolean;
};

export type ShookshokReturnKey =
  | 'fresh'
  | 'consecutive'
  | 'weekly'
  | 'monthly'
  | 'dormant'
  | 'long_dormant'
  | 'upgrade'
  | 'reset';

export type ShookshokAudienceStats = {
  hasV2Data: boolean;
  uniqueActive: number | null;
  coverage: ShookshokCoverageStats;
  origins: { fresh: number; upgrade: number; reset: number };
  clockSkewExcluded: number;
  calendarWeek: { weekStart: string; uniqueActive: number | null; coverage: ShookshokCoverageStats };
  calendarMonth: { monthStart: string; uniqueActive: number | null; coverage: ShookshokCoverageStats };
  rolling7Unique: number | null;
  stickiness: {
    todayActive: number;
    todayTotal: number;
    rolling28Unique: number | null;
    pct: number | null;
    coverage28: ShookshokCoverageStats;
  };
  alive: {
    hasData: boolean;
    uniqueDevices: number | null;
    totalEvents: number;
    v2Events: number;
    coverage: ShookshokCoverageStats;
    origins: { fresh: number; upgrade: number; reset: number };
    calendarWeekUnique: number | null;
    calendarMonthUnique: number | null;
    rolling28Unique: number | null;
    todayAlive: number;
  };
  returnBreakdown: { key: ShookshokReturnKey; count: number }[];
  retention: { day: number; cohortSize: number | null; retained: number | null; rate: number | null }[];
  frequency: {
    l7: { days: number; count: number }[];
    l28: { days: number; count: number }[];
    matureSampleCount: number;
    warmingSampleCount: number;
  };
};

export type ShookshokUpgradeRow = {
  prevVersion: string;
  appVersion: string;
  count: number;
  installDays: number;
};

export type ShookshokFeatureAdoptions = {
  captureAnnotated: number;
  captureMosaic: number;
  captureScale1x: number;
  captureMagnetOff: number;
  drawKept: number;
  drawShapeAuto: number;
  drawSuggestAccepted: number;
  drawSuggestRejected: number;
  zoomToDraw: number;
  zoomLocked: number;
  zoomMinimapOn: number;
  boardSwitchedTemplates: number;
  boardReturnedToScreen: number;
  boardAvgPages: number;
};

export type ShookshokEventCoverageRow = {
  event: string;
  category: string;
  toolId: string | null;
  label: string;
  description: string;
  count: number;
  installDays: number;
  lastSeenAt: string | null;
  observed: boolean;
};

export type ShookshokSiteDaily = {
  date: string;
  /** 그날 사이트 이벤트가 하나도 없으면 null(미관측). */
  pageviews: number | null;
  visits: number | null;
  downloadClicks: number | null;
  downloadVisits: number | null;
};

export type ShookshokSiteRow = {
  key: string;
  count: number;
  visits: number;
};

export type ShookshokSiteCampaignRow = {
  source: string;
  medium: string;
  campaign: string;
  count: number;
  visits: number;
};

export type ShookshokSiteStats = {
  /** 페이지 조회 수(site_pageview 횟수) */
  pageviews: number;
  /** 방문 수(브라우저 탭마다 새로 만드는 임시 ID의 고유 수) */
  visits: number;
  /** 내려받기 단추 클릭 수 */
  downloadClicks: number;
  /** 내려받기 단추를 한 번 이상 누른 방문 수 */
  downloadVisits: number;
  /** 이전 동일 기간(같은 경과 시점까지)의 조회·방문 수. 전체 기간처럼 이전 기간이 없으면 null(비교 없음, 0 아님). */
  prevPageviews: number | null;
  prevVisits: number | null;
  observedDays: number;
  firstObservedDay: string | null;
  daily: ShookshokSiteDaily[];
  pages: ShookshokSiteRow[];
  referrers: ShookshokSiteRow[];
  campaigns: ShookshokSiteCampaignRow[];
  devices: ShookshokSiteRow[];
  downloadTargets: ShookshokSiteRow[];
  downloadPlacements: ShookshokSiteRow[];
  truncated: boolean;
};

export type ShookshokStatsData = SnapshotMeta & {
  days: Period;
  /** 기간 일수(시작일~오늘 KST). 숫자 기간은 days와 같고, 전체 기간은 ALL_TIME_START_KST부터 센다. */
  dayCount: number;
  /** 그래프·표 묶음 단위. 기간 일수가 DAILY_GRANULARITY_MAX_DAYS를 넘으면 'week'. daily 배열 자체는 늘 일 단위다. */
  granularity: TrendGranularity;
  /** 이전 동일 기간 비교가 있는지. 전체 기간이거나 이전 기간이 수집 시작 전과 겹치면 false이고 비교값은 null이다. */
  comparable: boolean;
  version: string;
  channel: ChannelFilter;
  os: OsFilter;
  arch: ArchFilter;
  environment: EnvFilter;
  from: string;
  through: string;
  usingFallbackKey?: boolean;
  truncated?: {
    breakdown?: boolean;
    workflowDetails?: boolean;
    uxAndRelease?: boolean;
    site?: boolean;
    audience?: boolean;
  };
  sections: {
    hourly: 'ok' | 'stale' | 'error';
    workflowDetails: 'ok' | 'stale' | 'error';
    uxAndRelease: 'ok' | 'stale' | 'error';
    site: 'ok' | 'stale' | 'error';
    audience: 'ok' | 'stale' | 'error';
  };
  summary: {
    todayDau: number;
    avgDau: number;
    peakDau: number;
    activeInstallDays: number;
    /** 이전 동일 기간 일평균 DAU. 이전 관측이 없으면 0, 전체 기간처럼 이전 기간 자체가 없으면 null(비교 없음). */
    prevAvgDau: number | null;
    minutes: number;
    sessions: number;
    versionSeen: number;
    errors: number;
    events: number;
    lastEvent: string | null;
    appStarted: number;
    appAutostart: number;
    appActiveDays: number;
  };
  daily: ShookshokDaily[];
  hourly: ShookshokHourly[];
  versions: ShookshokBreakdown[];
  channels: ShookshokChannelRow[];
  tools: ShookshokBreakdown[];
  observedToolsCount: number;
  errors: ShookshokErrorRow[];
  toolDetails: ShookshokToolDetailRow[];
  captureFunnel: ShookshokCaptureFunnel;
  onboardingSteps: ShookshokOnboardingStepRow[];
  uiSurfaces: ShookshokSurfaceRow[];
  settingsActions: ShookshokSettingRow[];
  shortcutActions: ShookshokShortcutRow[];
  updateActions: ShookshokUpdateRow[];
  updateMetrics: ShookshokUpdateMetrics;
  versionUpgrades: ShookshokUpgradeRow[];
  featureAdoptions: ShookshokFeatureAdoptions | null;
  eventCoverage: ShookshokEventCoverageRow[];
  /** shookshok.link 방문 지표. 섹션 조회에 실패하면 null(0으로 바꾸지 않는다). 앱 필터는 적용하지 않는다. */
  site: ShookshokSiteStats | null;
  /** v2 집계 계약 기반 고유 이용자·설치 기반·재방문·유지율·L7/L28 지표. 섹션 조회 실패 시 null. */
  audience: ShookshokAudienceStats | null;
};

const ALLOWED_KEYS = new Set(['days', 'version', 'channel', 'os', 'arch', 'environment', 'mode', 'retrySections']);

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
  const arch = v.arch ?? 'all';
  const environment = v.environment ?? 'production';
  const mode = v.mode ?? 'fresh';
  const retrySections = v.retrySections;

  if (
    !PERIODS.includes(days as Period) ||
    typeof version !== 'string' ||
    (version !== 'all' && !isValidShookshokVersion(version)) ||
    !CHANNELS.includes(channel as ChannelFilter) ||
    !OS_FILTERS.includes(os as OsFilter) ||
    !ARCH_FILTERS.includes(arch as ArchFilter) ||
    !ENV_FILTERS.includes(environment as EnvFilter) ||
    !FETCH_MODES.includes(mode as FetchMode)
  ) {
    throw new Error('지원하지 않는 조회 조건입니다.');
  }

  let parsedRetry: OptionalSectionId[] | undefined;
  if (retrySections !== undefined) {
    if (
      !Array.isArray(retrySections) ||
      retrySections.some(s => typeof s !== 'string' || !OPTIONAL_SECTIONS.includes(s as OptionalSectionId))
    ) {
      throw new Error('재시도할 섹션 지정이 올바르지 않습니다.');
    }
    parsedRetry = [...new Set(retrySections)] as OptionalSectionId[];
  }

  return {
    days: days as Period,
    version,
    channel: channel as ChannelFilter,
    os: os as OsFilter,
    arch: arch as ArchFilter,
    environment: environment as EnvFilter,
    mode: mode as FetchMode,
    ...(parsedRetry?.length ? { retrySections: parsedRetry } : {}),
  };
}

export type PeriodBounds = {
  /** 기간 시작 시각(KST 자정, ISO UTC) */
  from: string;
  /** 기간 마지막 날(오늘, KST 날짜) */
  through: string;
  /** 직전 같은 길이 기간의 시작 시각. 전체 기간은 이전 기간이 없어 null. */
  previousFrom: string | null;
  /** 기간 끝(내일 KST 자정, ISO UTC, 미포함) */
  until: string;
  /** 시작일~오늘 KST 일수 */
  dayCount: number;
  granularity: TrendGranularity;
};

/** KST 기간 경계. 숫자 기간은 오늘(KST)을 마지막 날로 N일, 전체 기간은 ALL_TIME_START_KST부터 오늘까지. */
export function periodBounds(days: Period, now = new Date()): PeriodBounds {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const midnight = new Date(`${kst}T00:00:00+09:00`).getTime();
  if (days === 'all') {
    // 시작일보다 이른 '오늘'(시험용 시각 등)은 오늘 하루로 본다.
    const start = Math.min(new Date(`${ALL_TIME_START_KST}T00:00:00+09:00`).getTime(), midnight);
    const dayCount = Math.round((midnight - start) / 86400_000) + 1;
    return {
      from: new Date(start).toISOString(),
      through: kst,
      previousFrom: null,
      until: new Date(midnight + 86400_000).toISOString(),
      dayCount,
      granularity: dayCount > DAILY_GRANULARITY_MAX_DAYS ? 'week' : 'day',
    };
  }
  const start = midnight - (days - 1) * 86400_000;
  return {
    from: new Date(start).toISOString(),
    through: kst,
    previousFrom: new Date(start - days * 86400_000).toISOString(),
    until: new Date(midnight + 86400_000).toISOString(),
    dayCount: days,
    granularity: days > DAILY_GRANULARITY_MAX_DAYS ? 'week' : 'day',
  };
}

/** ISO UTC 시각의 KST 날짜(YYYY-MM-DD). */
export const kstDateOf = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
export const addKstDays = (ymd: string, n: number) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export const kstMidnightMs = (ymd: string) => Date.parse(`${ymd}T00:00:00+09:00`);

/** 내보내기·화면의 '조회 기간' 표기(KST 날짜). 예: 2026-12-01 ~ 2026-12-09 */
export const formatPeriodRange = (from: string, through: string) => `${kstDateOf(from)} ~ ${through}`;

/**
 * 이전 기간 대비 증감(%). 비교할 이전 기간이 없거나(null, 전체 기간) 이전 값이 0이면 null(비교 없음)이다.
 * 0%로 바꾸지 않는다.
 */
export function comparePct(current: number, previous: number | null): number | null {
  if (previous === null || !(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * L2 분산 캐시(unstable_cache) 인자. 기간(days)을 그대로 넣어 'all'과 숫자 기간의 스냅샷이 서로 덮지 않게 하고,
 * 오늘(KST)을 넣어 날짜가 바뀌면 새로 집계한다.
 */
export function shookshokSnapshotCacheArgs(
  project: string,
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'arch' | 'environment'>,
  now = new Date(),
) {
  return [
    project,
    input.days,
    periodBounds(input.days, now).through,
    input.version,
    input.channel,
    input.os,
    input.arch,
    input.environment,
  ] as const;
}

export function numeric(value: unknown): number {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n) || n < 0) {
    throw new Error('집계 응답 형식이 올바르지 않습니다.');
  }
  return n;
}

export function fillShookshokDays(from: string, dayCount: number, rows: unknown[][]): ShookshokDaily[] {
  const map = new Map(rows.map(row => [String(row[0]), row]));
  return Array.from({ length: dayCount }, (_, i) => {
    const date = new Date(new Date(from).getTime() + i * 86400_000 + 9 * 3600_000).toISOString().slice(0, 10);
    const r = map.get(date);
    return {
      date,
      dau: r ? numeric(r[1]) : null,
      alive: r && r.length >= 8 ? numeric(r[7]) : null,
      minutes: r ? numeric(r[2]) : null,
      sessions: r ? numeric(r[3]) : null,
      appStarted: r ? numeric(r[4]) : 0,
      errors: r ? numeric(r[5]) : 0,
      events: r ? numeric(r[6]) : 0,
    };
  });
}

/** 그래프·표 한 점의 범위. 일 단위는 하루, 주 단위는 KST ISO 주(월요일 시작) 중 기간 안에 든 날들이다. */
export type TrendBucket = {
  /** 묶음 키. 일 단위는 그날, 주 단위는 그 주의 월요일(KST)이라 기간 시작 전 날짜일 수 있다. */
  date: string;
  /** 기간 안 첫날(KST) */
  start: string;
  /** 기간 안 마지막 날(KST) */
  until: string;
  /** 기간 안 일수(첫·마지막 주는 7일보다 짧을 수 있다) */
  spanDays: number;
};
export type ShookshokTrendPoint = ShookshokDaily & TrendBucket;
export type ShookshokSiteTrendPoint = ShookshokSiteDaily & TrendBucket;

/** KST 날짜(YYYY-MM-DD)가 속한 ISO 주의 월요일(KST 날짜). */
export function isoWeekMonday(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  const offset = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - offset * 86400_000).toISOString().slice(0, 10);
}

function groupByIsoWeek<T extends { date: string }>(rows: T[]): T[][] {
  const groups: T[][] = [];
  let key = '';
  for (const row of rows) {
    const week = isoWeekMonday(row.date);
    if (!groups.length || week !== key) {
      groups.push([]);
      key = week;
    }
    groups[groups.length - 1].push(row);
  }
  return groups;
}

/** 미관측(null)만 있으면 null을 유지한다(0으로 바꾸지 않는다). */
const sumOrNull = (values: (number | null)[]) =>
  values.some(v => v !== null) ? values.reduce<number>((acc, v) => acc + (v ?? 0), 0) : null;
const sumNumbers = (values: number[]) => values.reduce((acc, v) => acc + v, 0);
const bucketRange = <T extends { date: string }>(days: T[]): TrendBucket => ({
  date: isoWeekMonday(days[0].date),
  start: days[0].date,
  until: days[days.length - 1].date,
  spanDays: days.length,
});

/**
 * 일별 추이를 그래프·표 단위로 묶는다. 주 단위에서 DAU는 '주 평균 DAU'로, 기간 평균 DAU와 같은 정의
 * (설치·일 ÷ DAU가 관측된 날 수)다. 횟수·분은 주 합계다.
 */
export function toShookshokTrend(daily: ShookshokDaily[], granularity: TrendGranularity): ShookshokTrendPoint[] {
  if (granularity === 'day') return daily.map(d => ({ ...d, start: d.date, until: d.date, spanDays: 1 }));
  return groupByIsoWeek(daily).map(days => {
    const withDau = days.filter(d => d.dau !== null);
    const observed = withDau.filter(d => (d.dau ?? 0) > 0);
    const installDays = sumNumbers(observed.map(d => d.dau ?? 0));
    const aliveDays = days.map(d => d.alive ?? null);
    return {
      ...bucketRange(days),
      dau: withDau.length === 0 ? null : observed.length > 0 ? Math.round((installDays / observed.length) * 10) / 10 : 0,
      alive: sumOrNull(aliveDays),
      minutes: sumOrNull(days.map(d => d.minutes)),
      sessions: sumOrNull(days.map(d => d.sessions)),
      appStarted: sumNumbers(days.map(d => d.appStarted)),
      errors: sumNumbers(days.map(d => d.errors)),
      events: sumNumbers(days.map(d => d.events)),
    };
  });
}

/** 사이트 일별 추이를 그래프·표 단위로 묶는다. 주 단위 값은 일별 값의 합(방문은 일별 방문의 합)이다. */
export function toShookshokSiteTrend(daily: ShookshokSiteDaily[], granularity: TrendGranularity): ShookshokSiteTrendPoint[] {
  if (granularity === 'day') return daily.map(d => ({ ...d, start: d.date, until: d.date, spanDays: 1 }));
  return groupByIsoWeek(daily).map(days => ({
    ...bucketRange(days),
    pageviews: sumOrNull(days.map(d => d.pageviews)),
    visits: sumOrNull(days.map(d => d.visits)),
    downloadClicks: sumOrNull(days.map(d => d.downloadClicks)),
    downloadVisits: sumOrNull(days.map(d => d.downloadVisits)),
  }));
}

export function fillShookshokHours(rows: unknown[][] | null): ShookshokHourly[] {
  const map = new Map<number, unknown[]>();
  if (rows) {
    for (const row of rows) {
      const h = Math.trunc(Number(row[0]));
      if (Number.isFinite(h) && h >= 0 && h <= 23) map.set(h, row);
    }
  }
  return Array.from({ length: 24 }, (_, hour) => {
    const r = map.get(hour);
    return {
      hour,
      installDays: r ? numeric(r[1]) : 0,
      minutes: r ? numeric(r[2]) : 0,
      sessions: r ? numeric(r[3]) : 0,
    };
  });
}

const byMinutesThenInstallDays = <T extends { minutes: number; installDays: number; key: string }>(a: T, b: T) =>
  b.minutes - a.minutes || b.installDays - a.installDays || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function splitShookshokBreakdown(rows: unknown[][]) {
  const truncated = rows.length >= BREAKDOWN_LIMIT;
  const versions: ShookshokBreakdown[] = [];
  const channels: ShookshokChannelRow[] = [];
  const rawToolMap = new Map<string, ShookshokBreakdown>();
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
      const parts = key.split(':');
      const rawCh = parts[0] || 'unknown';
      const channel = rawCh === 'win-exe' ? 'win-nsis' : rawCh;
      const os = parts[1] || 'unknown';
      const rawArch = parts[2] || 'unknown';
      const arch = rawArch === 'x64' ? 'x86_64' : rawArch;
      const existing = channels.find(c => c.channel === channel && c.os === os && c.arch === arch);
      if (existing) {
        existing.minutes += count;
        existing.installDays += installDays;
      } else {
        channels.push({ key: `${channel}:${os}:${arch}`, channel, os, arch, minutes: count, installDays });
      }
    } else if (kind === 'tool') {
      rawToolMap.set(key, { key, minutes: count, installDays });
    } else if (kind === 'err') {
      errors.push({ code: key, count, installDays });
    }
  }

  // 12대 도구 마스터 목록 기준으로 미관측 도구도 0분으로 보완 (관측 도구 수는 별도 반환)
  const observedToolsCount = SHOOKSHOK_TOOL_CATALOG.filter(t => (rawToolMap.get(t.id)?.minutes ?? 0) > 0).length;
  const mergedTools = SHOOKSHOK_TOOL_CATALOG.map(t => rawToolMap.get(t.id) ?? { key: t.id, minutes: 0, installDays: 0 });
  for (const [key, item] of rawToolMap) {
    if (!SHOOKSHOK_TOOL_CATALOG.some(t => t.id === key)) {
      mergedTools.push(item);
    }
  }

  return {
    truncated,
    versions: versions.sort(byMinutesThenInstallDays).slice(0, 100),
    channels: channels.sort(byMinutesThenInstallDays).slice(0, 100),
    tools: mergedTools.sort(byMinutesThenInstallDays).slice(0, 50),
    observedToolsCount,
    errors: errors.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)).slice(0, 50),
  };
}

export function splitShookshokToolDetails(rows: unknown[][] | null) {
  if (!rows) return { truncated: false, rows: [] as ShookshokToolDetailRow[] };
  const truncated = rows.length >= DETAIL_LIMIT;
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
  return {
    truncated,
    rows: details.sort((a, b) => b.count - a.count || (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : 0)),
  };
}

const ONBOARDING_ORDER = ['welcome', 'capture', 'tools', 'teach', 'shortcuts', 'ready', 'practice_capture', 'completed'];
const WAITED_BUCKET_ORDER = ['lt1m', '1_10m', '10_60m', '1_6h', '6hp'];
const STORE_UPDATE_ACTIONS = [
  'store_update_available',
  'store_install_started',
  'store_install_succeeded',
  'store_install_failed',
  'store_opened',
];

export function splitUxAndRelease(rows: unknown[][] | null) {
  const observedMap = new Map<string, { count: number; installDays: number; lastSeenAt: string | null }>();
  const onboardingSteps: ShookshokOnboardingStepRow[] = [];
  const uiSurfaces: ShookshokSurfaceRow[] = [];
  const settingsActions: ShookshokSettingRow[] = [];
  const shortcutActions: ShookshokShortcutRow[] = [];
  const updateActions: ShookshokUpdateRow[] = [];
  const versionUpgrades: ShookshokUpgradeRow[] = [];
  const deferMap = new Map<string, { count: number; installDays: number }>();
  const resumeMap = new Map<string, { count: number; installDays: number }>();
  const storeActionMap = new Map<string, { count: number; installDays: number }>();
  let launchedV2 = 0;
  let launchedLegacy = 0;
  let verified = 0;
  let failed = 0;
  let prefetchReady = 0;

  const captureFunnel: ShookshokCaptureFunnel = {
    started: 0,
    completed: 0,
    cancelled: 0,
    restored: 0,
    cancelBuckets: [],
  };
  let featureAdoptions: ShookshokFeatureAdoptions | null = null;

  const truncated = !!rows && rows.length >= UX_RELEASE_LIMIT;

  if (rows) {
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const kind = String(row[0]);
      const itemKey = String(row[1]);
      const cnt = numeric(row[2]);
      const idays = numeric(row[3]);
      const extra = String(row[4] ?? '');

      if (kind === 'ev_cov') {
        observedMap.set(itemKey, { count: cnt, installDays: idays, lastSeenAt: extra || null });
      } else if (kind === 'onb') {
        onboardingSteps.push({ step: itemKey, count: cnt, installDays: idays });
      } else if (kind === 'surf') {
        uiSurfaces.push({ surface: extra || 'unknown', key: itemKey, count: cnt, installDays: idays });
      } else if (kind === 'set') {
        settingsActions.push({ action: extra || 'updated', settingKey: itemKey, count: cnt, installDays: idays });
      } else if (kind === 'key') {
        shortcutActions.push({ event: extra || 'shortcut_changed', detail: itemKey, count: cnt, installDays: idays });
      } else if (kind === 'upd') {
        const idx = extra.indexOf(':');
        const rawChannel = idx >= 0 ? extra.slice(0, idx) : extra;
        const updateChannel = rawChannel === 'win-exe' ? 'win-nsis' : rawChannel || 'unknown';
        const errorCode = idx >= 0 ? extra.slice(idx + 1) : '';

        if (itemKey === 'install_launched') launchedV2 += cnt;
        else if (itemKey === 'install_succeeded') launchedLegacy += cnt;
        else if (itemKey === 'install_verified') verified += cnt;
        else if (itemKey === 'install_failed') failed += cnt;
        else if (itemKey === 'prefetch_ready') prefetchReady += cnt;
        else if (STORE_UPDATE_ACTIONS.includes(itemKey)) {
          const prev = storeActionMap.get(itemKey) ?? { count: 0, installDays: 0 };
          prev.count += cnt;
          prev.installDays += idays;
          storeActionMap.set(itemKey, prev);
        }

        const normAction = itemKey === 'install_succeeded' ? 'install_launched' : itemKey;
        const existing = updateActions.find(
          u => u.action === normAction && u.updateChannel === updateChannel && u.errorCode === errorCode,
        );
        if (existing) {
          existing.count += cnt;
          existing.installDays += idays;
        } else {
          updateActions.push({
            action: normAction,
            updateChannel,
            errorCode,
            count: cnt,
            installDays: idays,
          });
        }
      } else if (kind === 'upd_def') {
        const prev = deferMap.get(itemKey) ?? { count: 0, installDays: 0 };
        prev.count += cnt;
        prev.installDays += idays;
        deferMap.set(itemKey, prev);
      } else if (kind === 'upd_res') {
        const prev = resumeMap.get(itemKey) ?? { count: 0, installDays: 0 };
        prev.count += cnt;
        prev.installDays += idays;
        resumeMap.set(itemKey, prev);
      } else if (kind === 'upg') {
        versionUpgrades.push({
          prevVersion: extra || '(신규 설치)',
          appVersion: itemKey,
          count: cnt,
          installDays: idays,
        });
      } else if (kind === 'cap_f') {
        if (itemKey === 'capture_started') captureFunnel.started += cnt;
        else if (itemKey === 'capture_completed') captureFunnel.completed += cnt;
        else if (itemKey === 'capture_cancelled') {
          captureFunnel.cancelled += cnt;
          const [bucket = 'unknown', annotTag = 'plain'] = extra.split(':');
          captureFunnel.cancelBuckets.push({ bucket, hadAnnot: annotTag === 'annot', count: cnt });
        } else if (itemKey === 'capture_restored') captureFunnel.restored += cnt;
      } else if (kind === 'attr') {
        const nums = extra.split(',').map(v => {
          const n = Number(v);
          return Number.isFinite(n) && n >= 0 ? n : 0;
        });
        featureAdoptions = {
          captureAnnotated: cnt,
          captureMosaic: idays,
          captureScale1x: nums[0] ?? 0,
          captureMagnetOff: nums[1] ?? 0,
          drawKept: nums[2] ?? 0,
          drawShapeAuto: nums[3] ?? 0,
          drawSuggestAccepted: nums[4] ?? 0,
          drawSuggestRejected: nums[5] ?? 0,
          zoomToDraw: nums[6] ?? 0,
          zoomLocked: nums[7] ?? 0,
          zoomMinimapOn: nums[8] ?? 0,
          boardSwitchedTemplates: nums[9] ?? 0,
          boardReturnedToScreen: nums[10] ?? 0,
          boardAvgPages: nums[11] ?? 0,
        };
      }
    }
  }

  onboardingSteps.sort((a, b) => {
    const ia = ONBOARDING_ORDER.indexOf(a.step);
    const ib = ONBOARDING_ORDER.indexOf(b.step);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return b.count - a.count;
  });

  const launched = launchedV2 + launchedLegacy;
  const verifiedRate =
    launched > 0 && (launchedV2 > 0 || verified > 0) ? Math.min(100, Math.round((verified / launched) * 1000) / 10) : null;
  const failedRate = launched > 0 ? Math.min(100, Math.round((failed / launched) * 1000) / 10) : null;

  const updateMetrics: ShookshokUpdateMetrics = {
    launched,
    launchedV2,
    launchedLegacy,
    verified,
    failed,
    verifiedRate,
    failedRate,
    prefetchReady,
    deferReasons: [...deferMap.entries()]
      .map(([reason, v]) => ({ reason, count: v.count, installDays: v.installDays }))
      .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1)),
    resumeWaits: [...resumeMap.entries()]
      .map(([bucket, v]) => ({ bucket, count: v.count, installDays: v.installDays }))
      .sort((a, b) => {
        const ia = WAITED_BUCKET_ORDER.indexOf(a.bucket);
        const ib = WAITED_BUCKET_ORDER.indexOf(b.bucket);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || b.count - a.count;
      }),
    storeActions: STORE_UPDATE_ACTIONS.filter(act => storeActionMap.has(act)).map(action => ({
      action,
      ...(storeActionMap.get(action) ?? { count: 0, installDays: 0 }),
    })),
  };

  const eventCoverage: ShookshokEventCoverageRow[] = SHOOKSHOK_EVENTS.map(spec => {
    const hit = observedMap.get(spec.name);
    return {
      event: spec.name,
      category: spec.category,
      toolId: spec.toolId,
      label: spec.label,
      description: spec.description,
      count: hit?.count ?? 0,
      installDays: hit?.installDays ?? 0,
      lastSeenAt: hit?.lastSeenAt ?? null,
      observed: (hit?.count ?? 0) > 0,
    };
  });

  return {
    truncated,
    captureFunnel,
    onboardingSteps,
    uiSurfaces: uiSurfaces.sort((a, b) => b.count - a.count),
    settingsActions: settingsActions.sort((a, b) => b.count - a.count),
    shortcutActions: shortcutActions.sort((a, b) => b.count - a.count),
    updateActions: updateActions.sort((a, b) => b.count - a.count),
    updateMetrics,
    versionUpgrades: versionUpgrades.sort((a, b) => b.count - a.count),
    featureAdoptions,
    eventCoverage,
  };
}

const bySiteCount = <T extends { count: number; visits: number }>(a: T, b: T) => b.count - a.count || b.visits - a.visits;

/**
 * `site` 섹션 행(kind, item_key, cnt, visits, extra)을 조립한다.
 * 섹션 조회 실패(null)나 종합 행 누락은 null로 돌려 섹션 오류로 표시한다(0으로 채우지 않는다).
 */
export function splitShookshokSite(
  from: string,
  dayCount: number,
  rows: unknown[][] | null,
  /** 이전 동일 기간 비교가 있는지. false(전체 기간)면 이전 조회·방문은 null(비교 없음)이다. */
  comparable = true,
): ShookshokSiteStats | null {
  if (!rows) return null;
  let sum: { pageviews: number; visits: number; extra: string } | null = null;
  const dayMap = new Map<string, { pageviews: number; visits: number; clicks: number; clickVisits: number }>();
  const pages: ShookshokSiteRow[] = [];
  const referrers: ShookshokSiteRow[] = [];
  const campaigns: ShookshokSiteCampaignRow[] = [];
  const devices: ShookshokSiteRow[] = [];
  const downloadTargets: ShookshokSiteRow[] = [];
  const downloadPlacements: ShookshokSiteRow[] = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) {
      throw new Error('사이트 집계 행 형식이 올바르지 않습니다.');
    }
    const kind = String(row[0]);
    const key = String(row[1]);
    const count = numeric(row[2]);
    const visits = numeric(row[3]);
    const extra = String(row[4] ?? '');
    if (kind === 'sum') {
      sum = { pageviews: count, visits, extra };
    } else if (kind === 'day') {
      const [clicks = 0, clickVisits = 0] = extra.split(',').map(v => numeric(v));
      dayMap.set(key, { pageviews: count, visits, clicks, clickVisits });
    } else if (kind === 'page') {
      pages.push({ key, count, visits });
    } else if (kind === 'ref') {
      referrers.push({ key, count, visits });
    } else if (kind === 'utm') {
      // 프록시가 utm 값을 [문자·숫자·/_.:+-]로만 받으므로 '|'는 값 안에 나오지 않는다.
      const [medium = '', campaign = ''] = extra.split('|');
      campaigns.push({ source: key, medium, campaign, count, visits });
    } else if (kind === 'dev') {
      devices.push({ key, count, visits });
    } else if (kind === 'dl') {
      downloadTargets.push({ key, count, visits });
    } else if (kind === 'dlp') {
      downloadPlacements.push({ key, count, visits });
    }
  }

  if (!sum) return null;
  const [downloadClicks = 0, downloadVisits = 0, prevPageviews = 0, prevVisits = 0] = sum.extra
    .split(',')
    .map(v => numeric(v));

  const daily: ShookshokSiteDaily[] = Array.from({ length: dayCount }, (_, i) => {
    const date = new Date(new Date(from).getTime() + i * 86400_000 + 9 * 3600_000).toISOString().slice(0, 10);
    const d = dayMap.get(date);
    return {
      date,
      pageviews: d ? d.pageviews : null,
      visits: d ? d.visits : null,
      downloadClicks: d ? d.clicks : null,
      downloadVisits: d ? d.clickVisits : null,
    };
  });
  const observed = daily.filter(d => d.pageviews !== null);

  return {
    pageviews: sum.pageviews,
    visits: sum.visits,
    downloadClicks,
    downloadVisits,
    prevPageviews: comparable ? prevPageviews : null,
    prevVisits: comparable ? prevVisits : null,
    observedDays: observed.length,
    firstObservedDay: observed[0]?.date ?? null,
    daily,
    pages: pages.sort(bySiteCount),
    referrers: referrers.sort(bySiteCount),
    campaigns: campaigns.sort(bySiteCount),
    devices: devices.sort(bySiteCount),
    downloadTargets: downloadTargets.sort(bySiteCount),
    downloadPlacements: downloadPlacements.sort(bySiteCount),
    truncated: rows.length >= SITE_LIMIT,
  };
}

function calcCoverage(totalEvents: number, v2Events: number): ShookshokCoverageStats {
  if (totalEvents <= 0) {
    return { totalEvents: 0, v2Events: 0, pct: null, legacyPct: null, partial: false };
  }
  const boundedV2 = Math.min(totalEvents, v2Events);
  const pct = Math.min(100, Math.round((boundedV2 / totalEvents) * 1000) / 10);
  const legacyPct = Math.max(0, Math.round(((totalEvents - boundedV2) / totalEvents) * 100));
  return {
    totalEvents,
    v2Events: boundedV2,
    pct,
    legacyPct,
    partial: boundedV2 < totalEvents,
  };
}

const RETURN_GAP_ORDER: readonly ShookshokReturnKey[] = [
  'fresh',
  'consecutive',
  'weekly',
  'monthly',
  'dormant',
  'long_dormant',
  'upgrade',
  'reset',
];
const RETENTION_DAYS = [1, 2, 3, 7, 14, 30];

export function splitShookshokAudience(
  from: string,
  through: string,
  rows: unknown[][] | null | undefined,
): { data: ShookshokAudienceStats | null; truncated: boolean } {
  if (!rows) return { data: null, truncated: false };
  const truncated = rows.length >= AUDIENCE_LIMIT;

  let actSum: { total: number; vals: number[] } | null = null;
  let aliveSum: { total: number; vals: number[] } | null = null;
  const retGapMap = new Map<string, number>();
  const dnMap = new Map<number, { cohort: number; retained: number }>();
  const l7Map = new Map<number, number>();
  const l28Map = new Map<number, number>();
  let matureSampleCount = 0;
  let warmingSampleCount = 0;

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 4) {
      throw new Error('고유 이용자 집계 행 형식이 올바르지 않습니다.');
    }
    const kind = String(row[0]);
    const itemKey = String(row[1]);
    const cnt = numeric(row[2]);
    const extra = String(row[3] ?? '');

    if (kind === 'act_sum') {
      const vals = extra.split(',').map(v => numeric(v));
      if (vals.length < 18) throw new Error('고유 이용자 요약 형식이 올바르지 않습니다.');
      actSum = { total: cnt, vals };
    } else if (kind === 'alive_sum') {
      const vals = extra.split(',').map(v => numeric(v));
      if (vals.length < 9) throw new Error('설치 기반 요약 형식이 올바르지 않습니다.');
      aliveSum = { total: cnt, vals };
    } else if (kind === 'ret_gap') {
      retGapMap.set(itemKey, (retGapMap.get(itemKey) ?? 0) + cnt);
    } else if (kind === 'dn_ret') {
      for (const seg of extra.split('|').filter(Boolean)) {
        const [dRaw, cRaw, rRaw] = seg.split(':');
        const dayN = Number(dRaw);
        if (Number.isFinite(dayN)) {
          dnMap.set(dayN, { cohort: numeric(cRaw ?? 0), retained: numeric(rRaw ?? 0) });
        }
      }
    } else if (kind === 'l7') {
      const bucket = Number(itemKey);
      if (Number.isInteger(bucket) && bucket >= 1 && bucket <= 7) {
        l7Map.set(bucket, (l7Map.get(bucket) ?? 0) + cnt);
      }
    } else if (kind === 'l28') {
      const bucket = Number(itemKey);
      if (Number.isInteger(bucket) && bucket >= 1 && bucket <= 28) {
        l28Map.set(bucket, (l28Map.get(bucket) ?? 0) + cnt);
      }
    } else if (kind === 'l_meta') {
      matureSampleCount = cnt;
      warmingSampleCount = numeric(extra || '0');
    }
  }

  if (!actSum) return { data: null, truncated };

  const [
    v2Events,
    periodUnique,
    originFresh,
    originUpgrade,
    originReset,
    clockSkewExcluded,
    calWeekUnique,
    calWeekTotal,
    calWeekV2,
    calMonthUnique,
    calMonthTotal,
    calMonthV2,
    rolling28UniqueRaw,
    rolling28Total,
    rolling28V2,
    todayActiveV2,
    todayActiveTotal,
    rolling7UniqueRaw,
  ] = actSum.vals;

  const [
    v2AliveEvents = 0,
    alivePeriodUnique = 0,
    aliveFresh = 0,
    aliveUpgrade = 0,
    aliveReset = 0,
    aliveCalWeek = 0,
    aliveCalMonth = 0,
    aliveRolling28 = 0,
    todayAlive = 0,
  ] = aliveSum?.vals ?? [];
  const aliveTotalEvents = aliveSum?.total ?? 0;

  const hasV2Data = v2Events > 0 || v2AliveEvents > 0 || calWeekV2 > 0 || calMonthV2 > 0 || rolling28V2 > 0;
  const rolling28Unique = rolling28V2 > 0 ? rolling28UniqueRaw : null;
  const stickinessPct =
    rolling28Unique !== null && rolling28Unique > 0
      ? Math.min(100, Math.round((todayActiveV2 / rolling28Unique) * 1000) / 10)
      : null;

  const fromYmd = kstDateOf(from);
  const retention = RETENTION_DAYS.map(dayN => {
    const cohortEnd = addKstDays(through, -dayN);
    if (fromYmd > cohortEnd) {
      return { day: dayN, cohortSize: null, retained: null, rate: null };
    }
    const pair = dnMap.get(dayN) ?? { cohort: 0, retained: 0 };
    if (pair.cohort <= 0) {
      return { day: dayN, cohortSize: 0, retained: 0, rate: null };
    }
    return {
      day: dayN,
      cohortSize: pair.cohort,
      retained: pair.retained,
      rate: Math.min(100, Math.round((pair.retained / pair.cohort) * 1000) / 10),
    };
  });

  return {
    truncated,
    data: {
      hasV2Data,
      uniqueActive: v2Events > 0 ? periodUnique : null,
      coverage: calcCoverage(actSum.total, v2Events),
      origins: { fresh: originFresh, upgrade: originUpgrade, reset: originReset },
      clockSkewExcluded,
      calendarWeek: {
        weekStart: isoWeekMonday(through),
        uniqueActive: calWeekV2 > 0 ? calWeekUnique : null,
        coverage: calcCoverage(calWeekTotal, calWeekV2),
      },
      calendarMonth: {
        monthStart: `${through.slice(0, 8)}01`,
        uniqueActive: calMonthV2 > 0 ? calMonthUnique : null,
        coverage: calcCoverage(calMonthTotal, calMonthV2),
      },
      rolling7Unique: v2Events > 0 ? rolling7UniqueRaw : null,
      stickiness: {
        todayActive: todayActiveV2,
        todayTotal: todayActiveTotal,
        rolling28Unique,
        pct: stickinessPct,
        coverage28: calcCoverage(rolling28Total, rolling28V2),
      },
      alive: {
        hasData: v2AliveEvents > 0 || aliveTotalEvents > 0,
        uniqueDevices: v2AliveEvents > 0 ? alivePeriodUnique : null,
        totalEvents: aliveTotalEvents,
        v2Events: v2AliveEvents,
        coverage: calcCoverage(aliveTotalEvents, v2AliveEvents),
        origins: { fresh: aliveFresh, upgrade: aliveUpgrade, reset: aliveReset },
        calendarWeekUnique: v2AliveEvents > 0 ? aliveCalWeek : null,
        calendarMonthUnique: v2AliveEvents > 0 ? aliveCalMonth : null,
        rolling28Unique: rolling28V2 > 0 || v2AliveEvents > 0 ? aliveRolling28 : null,
        todayAlive,
      },
      returnBreakdown: RETURN_GAP_ORDER.map(key => ({ key, count: retGapMap.get(key) ?? 0 })),
      retention,
      frequency: {
        l7: Array.from({ length: 7 }, (_, i) => ({ days: i + 1, count: l7Map.get(i + 1) ?? 0 })),
        l28: Array.from({ length: 28 }, (_, i) => ({ days: i + 1, count: l28Map.get(i + 1) ?? 0 })),
        matureSampleCount,
        warmingSampleCount,
      },
    },
  };
}

export function assembleShookshokStats(
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'arch' | 'environment'>,
  bounds: PeriodBounds,
  results: {
    summary: unknown[][];
    daily: unknown[][];
    breakdown: unknown[][];
    hourly: unknown[][] | null;
    workflowDetails: unknown[][] | null;
    uxAndRelease: unknown[][] | null;
    site: unknown[][] | null;
    audience?: unknown[][] | null;
  },
  meta: SnapshotMeta,
): ShookshokStatsData {
  const r = results.summary[0];
  if (!r || r.length < 13) {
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
  const appStarted = numeric(r[10]);
  const appAutostart = numeric(r[11]);
  const appActiveDays = numeric(r[12]);

  // 이전 기간 전체에 기록이 있을 때만 비교한다. 수집 시작 전과 겹치면 며칠치 기록과 비교하게 되어 증감이 크게 부풀려진다.
  const comparableSince = (startKst: string) => bounds.previousFrom !== null && Date.parse(bounds.previousFrom) >= kstMidnightMs(startKst);
  const comparable = comparableSince(ALL_TIME_START_KST);
  const daily = fillShookshokDays(bounds.from, bounds.dayCount, results.daily);
  const peakDau = daily.reduce((max, d) => Math.max(max, d.dau ?? 0), 0);
  // 평균 DAU의 분모는 모든 기간에서 같은 정의: 기간(시작일~오늘 KST) 안에서 DAU가 관측된 날 수.
  const observedDays = daily.filter(d => (d.dau ?? 0) > 0).length;
  const avgDau = observedDays > 0 ? Math.round((activeInstallDays / observedDays) * 10) / 10 : 0;
  // 전체 기간은 이전 기간이 없다: 조회문의 이전 기간 조건이 항상 거짓이라 0이 오지만 0으로 두지 않고 null(비교 없음).
  const prevAvgDau = !comparable
    ? null
    : prevObservedDays > 0
      ? Math.round((prevInstallDays / prevObservedDays) * 10) / 10
      : 0;

  const bd = splitShookshokBreakdown(results.breakdown);
  const wf = splitShookshokToolDetails(results.workflowDetails);
  const ux = splitUxAndRelease(results.uxAndRelease);
  let site: ShookshokSiteStats | null = null;
  try {
    site = splitShookshokSite(bounds.from, bounds.dayCount, results.site, comparableSince(SITE_START_KST));
  } catch {
    // 보조 섹션의 응답 형식 오류는 핵심 지표를 막지 않고 사이트 섹션 오류로만 표시한다.
    site = null;
  }

  let audience: ShookshokAudienceStats | null = null;
  let audienceTruncated = false;
  try {
    const parsedAudience = splitShookshokAudience(bounds.from, bounds.through, results.audience);
    audience = parsedAudience.data;
    audienceTruncated = parsedAudience.truncated;
  } catch {
    audience = null;
  }

  const errMap = meta.sectionErrors ?? {};
  const sectionStatus = (name: OptionalSectionId, hasData: boolean): 'ok' | 'stale' | 'error' => {
    const e = errMap[name];
    if (e?.staleServed) return 'stale';
    if (e || !hasData) return 'error';
    return 'ok';
  };

  const truncated =
    bd.truncated || wf.truncated || ux.truncated || site?.truncated || audienceTruncated
      ? {
          ...(bd.truncated ? { breakdown: true } : {}),
          ...(wf.truncated ? { workflowDetails: true } : {}),
          ...(ux.truncated ? { uxAndRelease: true } : {}),
          ...(site?.truncated ? { site: true } : {}),
          ...(audienceTruncated ? { audience: true } : {}),
        }
      : undefined;

  return {
    days: input.days,
    dayCount: bounds.dayCount,
    granularity: bounds.granularity,
    comparable,
    version: input.version,
    channel: input.channel,
    os: input.os,
    arch: input.arch,
    environment: input.environment,
    from: bounds.from,
    through: bounds.through,
    ...meta,
    ...(truncated ? { truncated } : {}),
    sections: {
      hourly: sectionStatus('hourly', results.hourly !== null),
      workflowDetails: sectionStatus('workflowDetails', results.workflowDetails !== null),
      uxAndRelease: sectionStatus('uxAndRelease', results.uxAndRelease !== null),
      site: sectionStatus('site', site !== null),
      audience: sectionStatus('audience', audience !== null),
    },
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
      appStarted,
      appAutostart,
      appActiveDays,
    },
    daily,
    hourly: fillShookshokHours(results.hourly),
    versions: bd.versions,
    channels: bd.channels,
    tools: bd.tools,
    observedToolsCount: bd.observedToolsCount,
    errors: bd.errors,
    toolDetails: wf.rows,
    captureFunnel: ux.captureFunnel,
    onboardingSteps: ux.onboardingSteps,
    uiSurfaces: ux.uiSurfaces,
    settingsActions: ux.settingsActions,
    shortcutActions: ux.shortcutActions,
    updateActions: ux.updateActions,
    updateMetrics: ux.updateMetrics,
    versionUpgrades: ux.versionUpgrades,
    featureAdoptions: ux.featureAdoptions,
    eventCoverage: ux.eventCoverage,
    site,
    audience,
  };
}
