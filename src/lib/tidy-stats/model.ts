export const PERIODS = [1, 7, 30, 90] as const;
export type Period = typeof PERIODS[number];
/** swr: 오래된 캐시라도 즉시 응답하고 뒤에서 재집계. fresh: 신선한 집계까지 대기. force: 캐시 무시하고 재집계. */
export const FETCH_MODES = ['swr', 'fresh', 'force'] as const;
export type FetchMode = typeof FETCH_MODES[number];
export type StatsInput = { days: Period; version: string; mode: FetchMode };
/** 이 시간 안의 집계는 최신으로 본다. 자동 갱신 주기와 같다. */
export const FRESH_MS = 5 * 60_000;
/** swr 조회에서 즉시 보여 줄 수 있는 가장 오래된 집계. SQL이 날짜별로 달라 실제로는 당일 집계만 해당한다. */
export const STALE_MAX_MS = 6 * 3600_000;
/** 도구·버전·기능·오류 통합 집계의 최대 행 수. 이 값에 닿으면 잘린 결과로 보고 실패 처리한다. */
export const BREAKDOWN_LIMIT = 1000;
export const TOOL_NAMES: Record<string, string> = {
  tidy_task: '할 일', tiny_note: '작은 메모', toolkit: '도구 모음', roster: '학급 명렬표',
  noticeboard: '알림판', picker: '뽑기', tournament: '토너먼트', focus_bell: '집중 신호',
  dice: '주사위', clock: '시계', thermometer: '소음 온도계', vote: '투표', seating: '자리 배치',
  scoreboard: '점수판', meal: '급식', meal_search: '급식 검색', meal_settings: '급식 설정',
  settings: '환경설정', timer_digital: '디지털 타이머', timer_analog: '아날로그 타이머',
  timer_hourglass: '모래시계', timer_stopwatch: '스톱워치', other: '기타·이전 버전 미분류',
};
export const ACTIONS = [
  ['todo_created', '할 일 생성', '개', false, true], ['todo_completed', '할 일 완료', '개', false, true],
  ['dice_rolled', '주사위 굴리기', '회', true, false], ['timer_started', '타이머 시작', '회', true, false],
  ['timer_completed', '타이머 완료', '회', true, false], ['vote_created', '투표 생성', '회', true, false],
  ['vote_counting_started', '개표 시작', '회', true, false], ['vote_completed', '투표 완료', '회', true, false],
  ['note_archived', '메모 보관', '회', false, false], ['meal_navigated', '급식 날짜 탐색', '회', false, false],
  ['update_install_started', '업데이트 설치 시작', '회', false, false],
  ['update_install_failed', '업데이트 설치 실패', '회', false, false],
] as const;
/**
 * 공식 홈페이지(GitHub Pages, djqanrudgns12.github.io/Tidy-Task-Local) 방문 이벤트.
 * 앱 지표 쿼리는 이 이벤트를 빼고, 사이트 지표는 이 이벤트만 읽는다.
 */
export const SITE_EVENTS = ['site_pageview', 'site_download_click'] as const;
export const TIDY_SITE_URL = 'https://djqanrudgns12.github.io/Tidy-Task-Local/';
/**
 * 사이트 분류별 표시 상한. 쿼리는 상한+1행을 읽어 상한을 넘었는지 판별하고(잘림 표시), 화면에는 상한까지만 보여 준다.
 * 순서가 곧 쿼리의 UNION 순서다.
 */
export const SITE_DIMENSIONS = {
  page: 60, ref: 40, utm: 40, dev: 10, dl: 20, dlp: 20, rel: 30,
} as const;
export type SiteDimension = keyof typeof SITE_DIMENSIONS;
/** sum 1행 + 일별 최대 90행 + 분류별 (상한+1)행. 바깥 LIMIT은 이 값보다 커서 바깥에서 잘리는 일은 없다. */
export const SITE_LIMIT = 1 + 90 + Object.values(SITE_DIMENSIONS).reduce((a, b) => a + b + 1, 0) + 1;
export type SiteRow = { key: string; count: number; visits: number };
export type SiteCampaign = { source: string; medium: string; campaign: string; count: number; visits: number };
export type SiteDaily = {
  date: string;
  /** 그날 사이트 이벤트가 하나도 없으면 null(기록 없음). 조회 0과 구분한다. */
  pageviews: number | null; visits: number | null; downloadClicks: number | null; downloadVisits: number | null;
};
export type SiteStats = {
  /** 페이지 조회 = site_pageview 횟수 */
  pageviews: number;
  /** 방문 = 브라우저 탭마다 새로 만드는 임시 ID의 고유 수. 사람 수가 아니다. */
  visits: number;
  /** 내려받기 단추 누름 = site_download_click 횟수. 실제 파일 내려받기 완료가 아니다. */
  downloadClicks: number;
  /** 내려받기 단추를 한 번 이상 누른 방문 수 */
  downloadVisits: number;
  /** 이전 동일 경과 기간의 조회·방문 */
  previousPageviews: number; previousVisits: number;
  observedDays: number; firstObservedDay: string | null;
  daily: SiteDaily[];
  pages: SiteRow[]; referrers: SiteRow[]; campaigns: SiteCampaign[]; devices: SiteRow[];
  downloadTargets: SiteRow[]; downloadPlacements: SiteRow[]; downloadReleases: SiteRow[];
  /** 표시 상한을 넘어 일부만 보여 주는 분류 */
  truncated: SiteDimension[];
};
/** GitHub 릴리스 설치 파일(-setup.exe)의 누적 내려받기 수. 기간 필터와 무관하고 앱 안 업데이트로 받은 횟수도 포함한다. */
export type ReleaseDownloads = {
  tag: string; publishedAt: string | null; prerelease: boolean; downloads: number; assets: number;
};
export type ReleaseStats = {
  /** GitHub에서 실제로 받아 온 시각 */
  fetchedAt: string;
  total: number;
  releases: ReleaseDownloads[];
};
export type Daily = { date: string; active: number | null; firstSeen: number | null; minutes: number | null; events: number };
export type Breakdown = { key: string; installs: number; minutes: number };
export type StatsData = {
  days: Period; version: string; from: string; through: string;
  /** queriedAt: 서버 응답 시각. calculatedAt: 가장 오래된 부분 집계의 계산 시각. ageMs: 응답 시점의 집계 경과 시간. */
  queriedAt: string; calculatedAt: string; ageMs: number;
  /** cached: 일부라도 저장된 집계. stale: 최신 기준(5분)을 넘긴 집계. revalidating: 서버가 뒤에서 재집계 중. */
  cached: boolean; stale: boolean; revalidating: boolean;
  summary: { active: number; previousActive: number; firstSeen: number; minutes: number; sessions: number; errors: number; events: number; supportedInstalls: number; lastEvent: string | null };
  daily: Daily[]; tools: Breakdown[]; versions: Breakdown[];
  actions: { event: string; count: number; items: number; installs: number }[];
  errors: { code: string; count: number; installs: number }[];
  /** 공식 홈페이지 유입. 조회 실패·응답 형식 오류는 null + siteError(0으로 바꾸지 않는다). 버전 필터와 무관하다. */
  site: SiteStats | null;
  siteError: string | null;
  /** GitHub 설치 파일 누적 내려받기. 실패는 null + releasesError. */
  releases: ReleaseStats | null;
  releasesError: string | null;
  /** 보조 섹션(site) 일부 실패 여부. 앱 지표는 정상이다. */
  degraded?: boolean;
};
export type SnapshotMeta = Pick<StatsData, 'queriedAt' | 'calculatedAt' | 'ageMs' | 'cached' | 'stale' | 'revalidating'> & {
  degraded?: boolean;
  sectionErrors?: Record<string, { code: string; message: string }>;
};

export function parseInput(value: unknown): StatsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('조회 조건을 확인해 주세요.');
  const v = value as Record<string, unknown>;
  const days = v.days ?? 30;
  const version = v.version ?? 'all';
  const mode = v.mode ?? 'fresh';
  if (Object.keys(v).some(k => k !== 'days' && k !== 'version' && k !== 'mode') ||
    !PERIODS.includes(days as Period) || typeof version !== 'string' ||
    (version !== 'all' && !/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-zA-Z0-9.-]{1,20})?$/.test(version)) ||
    !FETCH_MODES.includes(mode as FetchMode)) throw new Error('지원하지 않는 조회 조건입니다.');
  return { days: days as Period, version, mode: mode as FetchMode };
}
export const TIDY_STATS_OWNER_USERNAME = 'rudgnswh12';
export function isAllowedUser(
  id: string,
  list: string | undefined,
  username: string | null = TIDY_STATS_OWNER_USERNAME,
) {
  if (!id || username?.trim() !== TIDY_STATS_OWNER_USERNAME) return false;
  return !!list?.split(',').map(s => s.trim()).filter(Boolean).includes(id);
}
export function periodBounds(days: Period, now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const midnight = new Date(`${kst}T00:00:00+09:00`).getTime();
  const start = midnight - (days - 1) * 86400_000;
  return { from: new Date(start).toISOString(), through: kst,
    previousFrom: new Date(start - days * 86400_000).toISOString(),
    until: new Date(midnight + 86400_000).toISOString() };
}
/** 기간 시작(UTC ISO)에서 i일 뒤의 한국 날짜(YYYY-MM-DD). */
const dayKey = (from: string, i: number) => new Date(new Date(from).getTime() + i * 86400_000 + 9 * 3600_000).toISOString().slice(0, 10);
export function fillDays(from: string, days: Period, rows: unknown[][]): Daily[] {
  const map = new Map(rows.map(row => [String(row[0]), row]));
  return Array.from({ length: days }, (_, i) => {
    const date = dayKey(from, i);
    const r = map.get(date);
    return { date, active: r ? numeric(r[1]) : null, firstSeen: r ? numeric(r[2]) : null,
      minutes: r ? numeric(r[3]) : null, events: r ? numeric(r[4]) : 0 };
  });
}
export function numeric(value: unknown): number {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n) || n < 0) throw new Error('집계 응답 형식이 올바르지 않습니다.');
  return n;
}

const byInstalls = (a: Breakdown, b: Breakdown) => b.installs - a.installs || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
/**
 * 통합 집계 행 [event, key, count, installs, items]을 패널별 목록으로 나눈다.
 * 각 목록의 정렬·개수 상한은 분리 쿼리 시절(버전·도구 100, 기능 30, 오류 50)과 같다.
 */
export function splitBreakdown(rows: unknown[][]) {
  if (rows.length >= BREAKDOWN_LIMIT) throw new Error('통합 집계가 행 상한에 닿았습니다.');
  const tools: Breakdown[] = [], versions: Breakdown[] = [];
  const actions: StatsData['actions'] = [], errors: StatsData['errors'] = [];
  for (const row of rows) {
    const event = String(row[0]), key = String(row[1]);
    const count = numeric(row[2]), installs = numeric(row[3]);
    if (event === 'active_minute') versions.push({ key, installs, minutes: count });
    else if (event === 'tool_active_minute') tools.push({ key, installs, minutes: count });
    else if (event === 'app_error') errors.push({ code: key, count, installs });
    else actions.push({ event, count, items: numeric(row[4]), installs });
  }
  return {
    versions: versions.sort(byInstalls).slice(0, 100), tools: tools.sort(byInstalls).slice(0, 100),
    actions: actions.sort((a, b) => (a.event < b.event ? -1 : 1)).slice(0, 30),
    errors: errors.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)).slice(0, 50),
  };
}

const bySiteCount = (a: SiteRow, b: SiteRow) => b.count - a.count || b.visits - a.visits || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * site 쿼리 행 [kind, key, c1, c2, c3, c4, c5, c6]을 조립한다.
 * - sum: c1 조회, c2 방문, c3 내려받기 누름, c4 누른 방문, c5 이전 기간 조회, c6 이전 기간 방문
 * - day: c1 조회, c2 방문, c3 누름, c4 누른 방문
 * - 분류(page·ref·utm·dev·dl·dlp·rel): c1 횟수, c2 방문. utm은 key가 'source|medium|campaign'
 * 종합 행이 없거나 형식이 다르면 예외를 던진다(호출하는 쪽에서 섹션 오류로 표시).
 */
export function splitSite(from: string, days: number, rows: unknown[][]): SiteStats {
  if (rows.length >= SITE_LIMIT) throw new Error('사이트 집계가 행 상한에 닿았습니다.');
  let sum: number[] | null = null;
  const dayMap = new Map<string, number[]>();
  const groups = Object.fromEntries(Object.keys(SITE_DIMENSIONS).map(k => [k, [] as SiteRow[]])) as Record<SiteDimension, SiteRow[]>;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 8) throw new Error('사이트 집계 행 형식이 올바르지 않습니다.');
    const kind = String(row[0]), key = String(row[1]);
    const values = row.slice(2).map(numeric);
    if (kind === 'sum') { if (sum) throw new Error('사이트 종합 행이 중복되었습니다.'); sum = values; }
    else if (kind === 'day') dayMap.set(key, values);
    else if (kind in SITE_DIMENSIONS) groups[kind as SiteDimension].push({ key, count: values[0], visits: values[1] });
    else throw new Error('알 수 없는 사이트 집계 행입니다.');
  }
  if (!sum) throw new Error('사이트 종합 행이 없습니다.');
  const truncated: SiteDimension[] = [];
  const pick = (kind: SiteDimension) => {
    const list = groups[kind].sort(bySiteCount);
    if (list.length > SITE_DIMENSIONS[kind]) truncated.push(kind);
    return list.slice(0, SITE_DIMENSIONS[kind]);
  };
  const daily: SiteDaily[] = Array.from({ length: days }, (_, i) => {
    const date = dayKey(from, i);
    const d = dayMap.get(date);
    return { date, pageviews: d ? d[0] : null, visits: d ? d[1] : null, downloadClicks: d ? d[2] : null, downloadVisits: d ? d[3] : null };
  });
  const observed = daily.filter(d => d.pageviews !== null);
  const campaigns = pick('utm').map(({ key, count, visits }) => {
    // 수집 스크립트가 utm 값에 '|'를 허용하지 않으므로 그대로 나눌 수 있다.
    const [source = '', medium = '', campaign = ''] = key.split('|');
    return { source, medium, campaign, count, visits };
  });
  return {
    pageviews: sum[0], visits: sum[1], downloadClicks: sum[2], downloadVisits: sum[3],
    previousPageviews: sum[4], previousVisits: sum[5],
    observedDays: observed.length, firstObservedDay: observed[0]?.date ?? null, daily,
    pages: pick('page'), referrers: pick('ref'), campaigns, devices: pick('dev'),
    downloadTargets: pick('dl'), downloadPlacements: pick('dlp'), downloadReleases: pick('rel'),
    truncated,
  };
}

export function assembleStats(input: Pick<StatsInput, 'days' | 'version'>, bounds: ReturnType<typeof periodBounds>,
  results: { summary: unknown[][]; daily: unknown[][]; breakdown: unknown[][]; site?: unknown[][] | null }, meta: SnapshotMeta): StatsData {
  const r = results.summary[0];
  if (!r || r.length !== 9) throw new Error('종합 집계 응답 형식이 올바르지 않습니다.');
  const events = numeric(r[6]);
  // 사이트는 보조 섹션이다. 실패·형식 오류는 사이트만 오류로 두고 앱 지표는 그대로 보여 준다.
  let site: SiteStats | null = null;
  let siteError: string | null = meta.sectionErrors?.site?.message ?? '홈페이지 유입 통계를 불러오지 못했습니다.';
  if (results.site) {
    try { site = splitSite(bounds.from, input.days, results.site); }
    catch { siteError = '홈페이지 집계 응답 형식을 확인하지 못했습니다.'; }
  }
  const { sectionErrors: _omit, ...publicMeta } = meta;
  void _omit;
  return {
    days: input.days, version: input.version, from: bounds.from, through: bounds.through, ...publicMeta,
    summary: { active: numeric(r[0]), previousActive: numeric(r[1]), firstSeen: numeric(r[2]), minutes: numeric(r[3]),
      sessions: numeric(r[4]), errors: numeric(r[5]), events, supportedInstalls: numeric(r[7]), lastEvent: events > 0 ? String(r[8]) : null },
    daily: fillDays(bounds.from, input.days, results.daily),
    ...splitBreakdown(results.breakdown),
    site, siteError: site ? null : siteError,
    // GitHub 내려받기는 서버(server.ts)가 엔진 밖에서 따로 붙인다.
    releases: null, releasesError: null,
    degraded: !!meta.degraded || !site,
  };
}
