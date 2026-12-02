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

export const PERIODS = [1, 7, 30, 90] as const;
export type Period = typeof PERIODS[number];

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

export const OPTIONAL_SECTIONS = ['hourly', 'workflowDetails', 'uxAndRelease'] as const;
export type OptionalSectionId = typeof OPTIONAL_SECTIONS[number];
export type SectionId = 'core' | OptionalSectionId;

export const BREAKDOWN_LIMIT = 500;
export const DETAIL_LIMIT = 600;
export const UX_RELEASE_LIMIT = 800;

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

export type ShookshokStatsData = SnapshotMeta & {
  days: Period;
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
  };
  sections: {
    hourly: 'ok' | 'stale' | 'error';
    workflowDetails: 'ok' | 'stale' | 'error';
    uxAndRelease: 'ok' | 'stale' | 'error';
  };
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
  versionUpgrades: ShookshokUpgradeRow[];
  featureAdoptions: ShookshokFeatureAdoptions | null;
  eventCoverage: ShookshokEventCoverageRow[];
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
      appStarted: r ? numeric(r[4]) : 0,
      errors: r ? numeric(r[5]) : 0,
      events: r ? numeric(r[6]) : 0,
    };
  });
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

export function splitUxAndRelease(rows: unknown[][] | null) {
  const observedMap = new Map<string, { count: number; installDays: number; lastSeenAt: string | null }>();
  const onboardingSteps: ShookshokOnboardingStepRow[] = [];
  const uiSurfaces: ShookshokSurfaceRow[] = [];
  const settingsActions: ShookshokSettingRow[] = [];
  const shortcutActions: ShookshokShortcutRow[] = [];
  const updateActions: ShookshokUpdateRow[] = [];
  const versionUpgrades: ShookshokUpgradeRow[] = [];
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
        const existing = updateActions.find(
          u => u.action === itemKey && u.updateChannel === updateChannel && u.errorCode === errorCode,
        );
        if (existing) {
          existing.count += cnt;
          existing.installDays += idays;
        } else {
          updateActions.push({
            action: itemKey,
            updateChannel,
            errorCode,
            count: cnt,
            installDays: idays,
          });
        }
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
    versionUpgrades: versionUpgrades.sort((a, b) => b.count - a.count),
    featureAdoptions,
    eventCoverage,
  };
}

export function assembleShookshokStats(
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'arch' | 'environment'>,
  bounds: ReturnType<typeof periodBounds>,
  results: {
    summary: unknown[][];
    daily: unknown[][];
    breakdown: unknown[][];
    hourly: unknown[][] | null;
    workflowDetails: unknown[][] | null;
    uxAndRelease: unknown[][] | null;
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

  const daily = fillShookshokDays(bounds.from, input.days, results.daily);
  const peakDau = daily.reduce((max, d) => Math.max(max, d.dau ?? 0), 0);
  const observedDays = daily.filter(d => (d.dau ?? 0) > 0).length;
  const avgDau = observedDays > 0 ? Math.round((activeInstallDays / observedDays) * 10) / 10 : 0;
  const prevAvgDau = prevObservedDays > 0 ? Math.round((prevInstallDays / prevObservedDays) * 10) / 10 : 0;

  const bd = splitShookshokBreakdown(results.breakdown);
  const wf = splitShookshokToolDetails(results.workflowDetails);
  const ux = splitUxAndRelease(results.uxAndRelease);

  const errMap = meta.sectionErrors ?? {};
  const sectionStatus = (name: OptionalSectionId, hasData: boolean): 'ok' | 'stale' | 'error' => {
    const e = errMap[name];
    if (e?.staleServed) return 'stale';
    if (e || !hasData) return 'error';
    return 'ok';
  };

  const truncated =
    bd.truncated || wf.truncated || ux.truncated
      ? {
          ...(bd.truncated ? { breakdown: true } : {}),
          ...(wf.truncated ? { workflowDetails: true } : {}),
          ...(ux.truncated ? { uxAndRelease: true } : {}),
        }
      : undefined;

  return {
    days: input.days,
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
    versionUpgrades: ux.versionUpgrades,
    featureAdoptions: ux.featureAdoptions,
    eventCoverage: ux.eventCoverage,
  };
}
