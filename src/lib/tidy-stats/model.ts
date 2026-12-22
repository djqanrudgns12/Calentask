export const PERIODS = [1, 7, 30, 90, 'all'] as const;
export type Period = typeof PERIODS[number];
export const periodLabel = (days: Period) => days === 'all' ? '전체' : days === 1 ? '오늘' : `${days}일`;
/** 앱 통계의 첫 기록일(한국 날짜, PostHog 615314). '전체' 기간과 이용자·수집 점검 집계의 시작이다. */
export const ALL_TIME_START_KST = '2026-09-18';
/** 홈페이지 방문 통계 시행일(한국 날짜). 이날 전은 기록이 없는 것이 정상이다. */
export const SITE_START_KST = '2026-12-21';
/** 시행 직후 배포 설정 오류로 방문이 기록되지 않은 날(한국 날짜). 되살릴 수 없어 화면에 알린다. */
export const SITE_KNOWN_GAP = { from: '2026-12-21', to: '2026-12-22', reason: '배포 설정 오류로 방문 대부분이 기록되지 않았습니다.' } as const;
/** 이 일수를 넘는 기간은 추이를 월요일 시작 주 단위로 묶는다. */
export const DAILY_GRANULARITY_MAX_DAYS = 92;
export type TrendGranularity = 'day' | 'week';
/** 실패해도 앱 핵심 지표(summary·daily·breakdown)를 막지 않는 보조 섹션. 하나씩 다시 불러올 수 있다. */
export const OPTIONAL_SECTIONS = ['site', 'hourly', 'audience', 'release'] as const;
export type OptionalSection = typeof OPTIONAL_SECTIONS[number];
export const SECTION_NAMES: Record<OptionalSection, string> = {
  site: '홈페이지 유입', hourly: '요일·시간대 사용', audience: '이용자·유지율', release: '업데이트·수집 점검',
};
/** swr: 오래된 캐시라도 즉시 응답하고 뒤에서 재집계. fresh: 신선한 집계까지 대기. force: 캐시 무시하고 재집계. */
export const FETCH_MODES = ['swr', 'fresh', 'force'] as const;
export type FetchMode = typeof FETCH_MODES[number];
export type StatsInput = { days: Period; version: string; mode: FetchMode; retrySections?: OptionalSection[] };
/** 이 시간 안의 집계는 최신으로 본다. 자동 갱신 주기와 같다. */
export const FRESH_MS = 5 * 60_000;
/** swr 조회에서 즉시 보여 줄 수 있는 가장 오래된 집계. SQL이 날짜별로 달라 실제로는 당일 집계만 해당한다. */
export const STALE_MAX_MS = 6 * 3600_000;
/** 도구·버전·기능·오류 통합 집계의 최대 행 수. 이 값에 닿으면 잘린 결과로 보고 실패 처리한다. */
export const BREAKDOWN_LIMIT = 1000;
export const TOOL_NAMES: Record<string, string> = {
  tidy_task: '할 일', tiny_note: '작은 메모', toolkit: '도구 모음', roster: '학급 명렬표',
  noticeboard: '알림판', picker: '뽑기', tournament: '토너먼트', focus_bell: '집중 신호',
  picker_group: '모둠 뽑기', dday: 'D-Day', archive: '보관함', reminder: '알림',
  dice: '주사위', clock: '시계', thermometer: '소음 온도계', vote: '투표', seating: '자리 배치',
  scoreboard: '점수판', meal: '급식', meal_search: '급식 검색', meal_settings: '급식 설정',
  settings: '환경설정', timer_digital: '디지털 타이머', timer_analog: '아날로그 타이머',
  timer_hourglass: '모래시계', timer_stopwatch: '스톱워치', other: '기타·이전 버전 미분류',
};
export const ACTION_GROUPS = ['할 일', '메모·D-Day', '수업 도구', '급식', '설정·업데이트'] as const;
export type ActionGroup = typeof ACTION_GROUPS[number];
/**
 * 기능 이벤트 [이벤트, 이름, 단위, 처음 지원한 버전, 항목 수로 셀지, 묶음].
 * 처음 지원한 버전이 있으면 그 버전이 관측되지 않은 기간의 0은 '실행 없음'이 아니라 '미관측'이다.
 * 항목 수로 세는 이벤트는 횟수가 아니라 properties.count 합계를 쓴다.
 */
export const ACTIONS: readonly (readonly [string, string, string, string | null, boolean, ActionGroup])[] = [
  ['todo_created', '할 일 생성', '개', null, true, '할 일'], ['todo_completed', '할 일 완료', '개', null, true, '할 일'],
  ['todos_archived', '한꺼번에 완료', '개', null, true, '할 일'], ['todo_restored', '할 일 되살리기', '개', null, true, '할 일'],
  ['todo_deleted', '할 일 삭제', '개', null, true, '할 일'], ['todos_imported', '파일에서 가져오기', '개', null, true, '할 일'],
  ['note_edited', '메모 편집', '회', null, false, '메모·D-Day'], ['note_archived', '메모 보관', '회', null, false, '메모·D-Day'],
  ['dday_created', 'D-Day 만들기', '회', '6.0.0', false, '메모·D-Day'], ['dday_completed', 'D-Day 완료', '개', '6.0.0', true, '메모·D-Day'],
  ['dice_rolled', '주사위 굴리기', '회', '5.6.3', false, '수업 도구'], ['group_picker_drawn', '모둠 뽑기', '회', '6.0.0', false, '수업 도구'],
  ['timer_started', '타이머 시작', '회', '5.6.3', false, '수업 도구'], ['timer_completed', '타이머 완료', '회', '5.6.3', false, '수업 도구'],
  ['vote_created', '투표 생성', '회', '5.6.3', false, '수업 도구'], ['vote_counting_started', '개표 시작', '회', '5.6.3', false, '수업 도구'],
  ['vote_completed', '투표 완료', '회', '5.6.3', false, '수업 도구'],
  ['meal_navigated', '급식 날짜 탐색', '회', null, false, '급식'], ['meal_copied', '급식 메뉴 복사', '회', null, false, '급식'],
  ['settings_applied', '설정 적용', '회', null, false, '설정·업데이트'], ['theme_changed', '테마 변경', '회', null, false, '설정·업데이트'],
  ['update_download_opened', '업데이트 직접 받기', '회', null, false, '설정·업데이트'],
  ['update_install_started', '업데이트 설치 시작', '회', null, false, '설정·업데이트'],
  ['update_install_failed', '업데이트 설치 실패', '회', null, false, '설정·업데이트'],
];
/** 수집 점검에서 수신 여부를 보여 줄 앱 이벤트 [이벤트, 이름]. 기능 이벤트(ACTIONS)는 화면에서 이어 붙인다. */
export const CORE_EVENTS: readonly (readonly [string, string])[] = [
  ['installation_first_seen', '설치 첫 관측'], ['app_version_seen', '새 버전 첫 관측'], ['app_started', '앱 시작'],
  ['session_started', '사용 세션'], ['app_active', '하루 사용 표시'], ['active_minute', '활동 분'],
  ['tool_active_minute', '도구별 활동 분'], ['app_error', '앱 오류'],
];
/** 업데이트 설치 실패 코드. 사용자가 취소한 경우는 앱이 보내지 않는다. */
export const UPDATE_FAILURES: Record<string, string> = {
  not_prepared: '설치 준비 안 됨', version_mismatch: '받은 버전 불일치', check_failed: '업데이트 확인 실패', download_failed: '내려받기 실패',
  bad_signature: '서명 확인 실패', editor_busy: '편집 중이라 중단', save_failed: '저장 실패', prepare_timeout: '준비 시간 초과',
  launch_failed: '설치 프로그램 실행 실패', unknown: '원인 미분류',
};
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
/** 종합·수신 상태 2행 + 일별 행 + 분류별 (상한+1)행. 바깥 LIMIT은 이 값보다 커서 바깥에서 잘리는 일은 없다. */
export const siteLimit = (dayCount: number) => 2 + dayCount + Object.values(SITE_DIMENSIONS).reduce((a, b) => a + b + 1, 0) + 1;
export type SiteRow = { key: string; count: number; visits: number };
export type SiteCampaign = { source: string; medium: string; campaign: string; count: number; visits: number };
export type SiteDaily = {
  date: string;
  /** 그날 사이트 이벤트가 하나도 없으면 null(기록 없음). 조회 0과 구분한다. */
  pageviews: number | null; visits: number | null; downloadClicks: number | null; downloadVisits: number | null;
  /** 누름의 종류별 횟수. exe: 설치 파일, store: Microsoft Store, other: 릴리스 목록 등 나머지. 합은 downloadClicks와 같다. */
  exeClicks: number | null; storeClicks: number | null; otherClicks: number | null;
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
  /** 이전 동일 경과 기간의 조회·방문. 이전 기간이 홈페이지 기록 시작 전이나 누락 구간과 겹치면 null */
  previousPageviews: number | null; previousVisits: number | null;
  /** 수신 상태(조회 기간과 무관, 시행일부터): 전체 이벤트 수, 마지막 이벤트 시각, 최근 48시간 이벤트 수 */
  received: number; lastEvent: string | null; recent48h: number;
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
export type Daily = {
  date: string; active: number | null; firstSeen: number | null; minutes: number | null;
  sessions: number | null; errors: number | null; events: number;
};
/** 요일(1=월 … 7=일)·시각(0~23) 한 칸. 기록이 없는 칸은 null(0과 구분). */
export type HourCell = { weekday: number; hour: number; minutes: number | null; sessions: number | null; installs: number | null };
/** 유지율을 재는 간격(일). 배열 순서가 화면 순서다. */
export const RETENTION_DAYS = [1, 7, 14, 28] as const;
/** 마지막 사용 뒤 지난 날 구간의 시작값. */
export const RECENCY_STARTS = [0, 7, 14, 28] as const;
/**
 * 이용자 집계 한 행의 열 이름. 설치마다 '며칠 전에 썼는지' 목록을 한 번만 만들고 모든 값을 countIf로 센다.
 * 순서가 곧 쿼리의 열 순서다(queries.ts의 식과 이름으로 맞춘다).
 */
export const AUDIENCE_COLUMNS: readonly string[] = [
  'total', 'today', 'yesterday', 'week', 'previousWeek', 'newInWeek', 'month', 'previousMonth', 'installDays28',
  ...RECENCY_STARTS.map(d => `recency${d}`),
  ...RETENTION_DAYS.flatMap(d => [`cohort${d}`, `onDay${d}`, `since${d}`]),
  ...Array.from({ length: 7 }, (_, i) => `l7_${i + 1}`), ...Array.from({ length: 28 }, (_, i) => `l28_${i + 1}`),
];
export type RetentionPoint = {
  day: number;
  /** 첫 사용 뒤 그 날짜가 이미 끝난 설치 수(분모) */
  cohort: number;
  /** 정확히 그날 쓴 설치 수 */
  onDay: number;
  /** 그날이나 그 뒤에 한 번이라도 쓴 설치 수 */
  since: number;
};
/** 고유 설치·유지율. 오늘 기준 고정 구간이라 화면의 기간·버전 선택과 무관하다. */
export type AudienceStats = {
  total: number; today: number; yesterday: number;
  week: number; previousWeek: number; newInWeek: number;
  month: number; previousMonth: number; installDays28: number;
  recency: { from: number; installs: number }[];
  retention: RetentionPoint[];
  l7: { days: number; installs: number }[]; l28: { days: number; installs: number }[];
};
export type EventCoverage = { event: string; count: number; installs: number; total: number; lastSeen: string | null };
/** 업데이트 흐름과 이벤트 수신 현황. 업데이트는 전후 버전이 달라 버전 필터를 적용하지 않는다. */
export type ReleaseHealth = {
  /** 최근 28일에 쓴 설치의 마지막 버전 */
  current: { version: string; installs: number; recentInstalls: number }[];
  /** 기간 안에 앱 안 업데이트를 시작한 설치, 그 뒤 새 버전이 관측된 설치, 실패를 겪은 설치 */
  updateStarted: number; updateSeen: number; updateFailed: number;
  failures: { code: string; count: number; installs: number }[];
  coverage: EventCoverage[];
};
export const RELEASE_LIMITS = { cur: 60, fail: 30, cov: 80 } as const;
export const RELEASE_LIMIT = 1 + Object.values(RELEASE_LIMITS).reduce((a, b) => a + b, 0) + 1;
export type Breakdown = { key: string; installs: number; minutes: number };
export type StatsData = {
  days: Period; version: string; from: string; through: string;
  /** 기간의 한국 날짜 수와 추이를 묶는 단위 */
  dayCount: number; granularity: TrendGranularity;
  /** queriedAt: 서버 응답 시각. calculatedAt: 가장 오래된 부분 집계의 계산 시각. ageMs: 응답 시점의 집계 경과 시간. */
  queriedAt: string; calculatedAt: string; ageMs: number;
  /** cached: 일부라도 저장된 집계. stale: 최신 기준(5분)을 넘긴 집계. revalidating: 서버가 뒤에서 재집계 중. */
  cached: boolean; stale: boolean; revalidating: boolean;
  summary: { active: number; previousActive: number | null; firstSeen: number; minutes: number; sessions: number; errors: number; events: number; supportedInstalls: number; lastEvent: string | null };
  daily: Daily[]; tools: Breakdown[]; versions: Breakdown[];
  actions: { event: string; count: number; items: number; installs: number }[];
  errors: { code: string; count: number; installs: number }[];
  /** 보조 섹션. 조회 실패·응답 형식 오류는 null + problems[섹션](0으로 바꾸지 않는다). */
  site: SiteStats | null; hourly: HourCell[] | null; audience: AudienceStats | null; release: ReleaseHealth | null;
  problems: Partial<Record<OptionalSection, string>>;
  /** GitHub 설치 파일 누적 내려받기. 실패는 null + releasesError. */
  releases: ReleaseStats | null;
  releasesError: string | null;
  /** 보조 섹션 일부 실패 여부. 앱 지표는 정상이다. */
  degraded?: boolean;
  /** 섹션별 서버 조회 시간(ms) */
  queryTimings?: Record<string, number>;
};
export type SnapshotMeta = Pick<StatsData, 'queriedAt' | 'calculatedAt' | 'ageMs' | 'cached' | 'stale' | 'revalidating'> & {
  degraded?: boolean;
  queryTimings?: Record<string, number>;
  sectionErrors?: Record<string, { code: string; message: string }>;
};

export function parseInput(value: unknown): StatsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('조회 조건을 확인해 주세요.');
  const v = value as Record<string, unknown>;
  const days = v.days ?? 30;
  const version = v.version ?? 'all';
  const mode = v.mode ?? 'fresh';
  const retry = v.retrySections;
  if (retry !== undefined && (!Array.isArray(retry) || !retry.length || new Set(retry).size !== retry.length ||
    retry.some(k => !OPTIONAL_SECTIONS.includes(k as OptionalSection)))) throw new Error('지원하지 않는 조회 조건입니다.');
  if (Object.keys(v).some(k => k !== 'days' && k !== 'version' && k !== 'mode' && k !== 'retrySections') ||
    !PERIODS.includes(days as Period) || typeof version !== 'string' ||
    (version !== 'all' && !/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-zA-Z0-9.-]{1,20})?$/.test(version)) ||
    !FETCH_MODES.includes(mode as FetchMode)) throw new Error('지원하지 않는 조회 조건입니다.');
  return { days: days as Period, version, mode: mode as FetchMode, ...(retry ? { retrySections: retry as OptionalSection[] } : {}) };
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
export type PeriodBounds = {
  /** 기간 시작(한국 자정, UTC ISO) */
  from: string;
  /** 오늘(한국 날짜) */
  through: string;
  /** 바로 앞 같은 길이 기간의 시작. 전체 기간이거나 그 기간이 수집 시작 전과 겹치면 비교할 수 없어 null */
  previousFrom: string | null;
  until: string; dayCount: number; granularity: TrendGranularity;
};
export const kstMidnight = (date: string) => new Date(`${date}T00:00:00+09:00`);
export const kstDateOf = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
export function periodBounds(days: Period, now = new Date()): PeriodBounds {
  const through = kstDateOf(now.toISOString());
  const midnight = kstMidnight(through).getTime();
  const start = days === 'all' ? Math.min(kstMidnight(ALL_TIME_START_KST).getTime(), midnight) : midnight - (days - 1) * 86400_000;
  const dayCount = Math.round((midnight - start) / 86400_000) + 1;
  // 이전 기간 전체에 기록이 있을 때만 비교한다. 수집 시작 전과 겹치면 며칠치 기록과 비교하게 되어 증감이 크게 부풀려진다.
  const previousStart = start - dayCount * 86400_000;
  const comparable = days !== 'all' && previousStart >= kstMidnight(ALL_TIME_START_KST).getTime();
  return { from: new Date(start).toISOString(), through,
    previousFrom: comparable ? new Date(previousStart).toISOString() : null,
    until: new Date(midnight + 86400_000).toISOString(),
    dayCount, granularity: dayCount > DAILY_GRANULARITY_MAX_DAYS ? 'week' : 'day' };
}
/** 기간 시작(UTC ISO)에서 i일 뒤의 한국 날짜(YYYY-MM-DD). */
const dayKey = (from: string, i: number) => new Date(new Date(from).getTime() + i * 86400_000 + 9 * 3600_000).toISOString().slice(0, 10);
/** daily 행 [날짜, 활성, 첫 관측, 활동 분, 전체 이벤트, 세션, 오류 횟수]. 기록 없는 날은 null로 남긴다. */
export function fillDays(from: string, dayCount: number, rows: unknown[][]): Daily[] {
  const map = new Map(rows.map(row => [String(row[0]), row]));
  return Array.from({ length: dayCount }, (_, i) => {
    const date = dayKey(from, i);
    const r = map.get(date);
    return { date, active: r ? numeric(r[1]) : null, firstSeen: r ? numeric(r[2]) : null,
      minutes: r ? numeric(r[3]) : null, sessions: r ? numeric(r[5]) : null, errors: r ? numeric(r[6]) : null,
      events: r ? numeric(r[4]) : 0 };
  });
}

/** 이전 기간 대비 증감(%). 비교할 기간이 없거나 이전 값이 0이면 null(0%로 바꾸지 않는다). */
export const comparePct = (now: number, before: number | null) => before !== null && before > 0 ? Math.round((now - before) / before * 100) : null;

/** 추이 한 점의 범위. 일 단위는 하루, 주 단위는 월요일에 시작하는 주 가운데 기간 안의 날들이다. */
export type TrendRange = { start: string; end: string; spanDays: number };
const sumOrNull = (values: (number | null)[]) => values.some(v => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
/**
 * 일별 행을 추이 단위로 묶는다. 주 단위에서 averaged 열은 '기록이 있는 날의 평균'(고유 수라 더할 수 없음), 나머지는 합계다.
 * 한 주가 전부 미관측이면 null을 유지한다. openDate(집계 중인 오늘)는 같은 주에 끝난 날이 있으면 평균에서 뺀다.
 */
export function toTrend<T extends { date: string }, K extends keyof T & string>(rows: T[], granularity: TrendGranularity, keys: readonly K[], averaged: readonly K[] = [], openDate = ''): (TrendRange & { date: string } & Record<K, number | null>)[] {
  const groups: T[][] = [];
  let week = '';
  for (const row of rows) {
    const at = Date.parse(`${row.date}T00:00:00Z`);
    const monday = new Date(at - (new Date(at).getUTCDay() + 6) % 7 * 86400_000).toISOString().slice(0, 10);
    if (granularity === 'day' || monday !== week || !groups.length) { groups.push([]); week = monday; }
    groups[groups.length - 1].push(row);
  }
  return groups.map(days => {
    const values = Object.fromEntries(keys.map(key => {
      const total = sumOrNull(days.map(d => d[key] as number | null));
      if (total === null || !averaged.includes(key) || days.length === 1) return [key, total];
      const observed = days.filter(d => d[key] !== null);
      const closed = observed.filter(d => d.date !== openDate);
      const base = closed.length ? closed : observed;
      return [key, Math.round(base.reduce((a, d) => a + (d[key] as number), 0) / base.length * 10) / 10];
    })) as Record<K, number | null>;
    return { date: days[0].date, start: days[0].date, end: days[days.length - 1].date, spanDays: days.length, ...values };
  });
}

/**
 * 요일·시간대 칸을 '그 요일 하루 평균'으로 바꾼다. 30일이면 어떤 요일은 5번, 어떤 요일은 4번 들어가 합계끼리는 비교할 수 없다.
 * 활성 설치는 기간 안 고유 수라 나누지 않는다. 나누는 수는 기록이 있는 날 수다.
 */
export function averageHourly(cells: HourCell[], daily: Pick<Daily, 'date' | 'events'>[]): HourCell[] {
  const times = Array<number>(7).fill(0);
  for (const d of daily) if (d.events > 0) times[(new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7]++;
  const per = (value: number | null, weekday: number) => value === null ? null : Math.round(value / Math.max(1, times[weekday - 1]) * 10) / 10;
  return cells.map(c => ({ ...c, minutes: per(c.minutes, c.weekday), sessions: per(c.sessions, c.weekday) }));
}

/** 일별 값에서 바로 계산하는 보조 지표. 평균에는 사용이 관측된 날(활성 1대 이상)만 넣고, 아직 끝나지 않은 오늘은 뺀다. */
export function summarizeDaily(daily: Daily[]) {
  const used = daily.filter(d => (d.active ?? 0) > 0);
  const closed = used.filter(d => d !== daily.at(-1));
  const base = closed.length ? closed : used;
  const peak = used.reduce<Daily | null>((best, d) => !best || (d.active ?? 0) > (best.active ?? 0) ? d : best, null);
  return {
    today: daily.at(-1) ?? null, usedDays: used.length,
    averageActive: base.length ? Math.round(base.reduce((a, d) => a + (d.active ?? 0), 0) / base.length * 10) / 10 : null,
    peak: peak ? { date: peak.date, active: peak.active ?? 0 } : null,
  };
}

const versionParts = (v: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number) ?? null;
/** a가 b 이상인 버전인지. 형식이 다르면 false. */
export function versionAtLeast(a: string, b: string) {
  const x = versionParts(a), y = versionParts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return true;
}
/** 그 기능을 지원하는 버전이 선택 조건에서 관측됐는지. 아니면 실행 0회가 아니라 미관측으로 표시한다. */
export function supportsSince(data: Pick<StatsData, 'version' | 'versions'>, since: string | null) {
  if (!since) return true;
  return data.version !== 'all' ? versionAtLeast(data.version, since) : data.versions.some(v => versionAtLeast(v.key, since));
}

export function numeric(value: unknown): number {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n) || n < 0) throw new Error('집계 응답 형식이 올바르지 않습니다.');
  return n;
}

const byInstalls = (a: Breakdown, b: Breakdown) => b.installs - a.installs || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
/**
 * 통합 집계 행 [event, key, count, installs, items]을 패널별 목록으로 나눈다.
 * 각 목록의 정렬은 분리 쿼리 시절과 같고 상한은 버전·도구 100, 기능 ACTIONS 개수, 오류 50이다.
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
    actions: actions.sort((a, b) => (a.event < b.event ? -1 : 1)).slice(0, ACTIONS.length),
    errors: errors.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)).slice(0, 50),
  };
}

const bySiteCount = (a: SiteRow, b: SiteRow) => b.count - a.count || b.visits - a.visits || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * site 쿼리 행 [kind, key, c1, c2, c3, c4, c5, c6]을 조립한다.
 * - sum: c1 조회, c2 방문, c3 내려받기 누름, c4 누른 방문, c5 이전 기간 조회, c6 이전 기간 방문
 * - last: c1 시행일부터 받은 이벤트 수, c2 마지막 이벤트(유닉스 초, 없으면 0), c3 최근 48시간 이벤트 수
 * - day: c1 조회, c2 방문, c3 누름, c4 누른 방문, c5 설치 파일 누름, c6 Store 누름
 * - 분류(page·ref·utm·dev·dl·dlp·rel): c1 횟수, c2 방문. utm은 key가 'source|medium|campaign'
 * 종합 행이 없거나 형식이 다르면 예외를 던진다(호출하는 쪽에서 섹션 오류로 표시).
 */
export function splitSite(from: string, dayCount: number, rows: unknown[][], hasPrevious = true): SiteStats {
  if (rows.length >= siteLimit(dayCount)) throw new Error('사이트 집계가 행 상한에 닿았습니다.');
  let sum: number[] | null = null, last: number[] | null = null;
  const dayMap = new Map<string, number[]>();
  const groups = Object.fromEntries(Object.keys(SITE_DIMENSIONS).map(k => [k, [] as SiteRow[]])) as Record<SiteDimension, SiteRow[]>;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 8) throw new Error('사이트 집계 행 형식이 올바르지 않습니다.');
    const kind = String(row[0]), key = String(row[1]);
    const values = row.slice(2).map(numeric);
    if (kind === 'sum') { if (sum) throw new Error('사이트 종합 행이 중복되었습니다.'); sum = values; }
    else if (kind === 'last') { if (last) throw new Error('사이트 수신 상태 행이 중복되었습니다.'); last = values; }
    else if (kind === 'day') dayMap.set(key, values);
    else if (kind in SITE_DIMENSIONS) groups[kind as SiteDimension].push({ key, count: values[0], visits: values[1] });
    else throw new Error('알 수 없는 사이트 집계 행입니다.');
  }
  if (!sum || !last) throw new Error('사이트 종합 행이 없습니다.');
  const truncated: SiteDimension[] = [];
  const pick = (kind: SiteDimension) => {
    const list = groups[kind].sort(bySiteCount);
    if (list.length > SITE_DIMENSIONS[kind]) truncated.push(kind);
    return list.slice(0, SITE_DIMENSIONS[kind]);
  };
  const daily: SiteDaily[] = Array.from({ length: dayCount }, (_, i) => {
    const date = dayKey(from, i);
    const d = dayMap.get(date);
    if (!d) return { date, pageviews: null, visits: null, downloadClicks: null, downloadVisits: null, exeClicks: null, storeClicks: null, otherClicks: null };
    if (d[4] + d[5] > d[2]) throw new Error('종류별 누름이 전체 누름보다 많습니다.');
    return { date, pageviews: d[0], visits: d[1], downloadClicks: d[2], downloadVisits: d[3], exeClicks: d[4], storeClicks: d[5], otherClicks: d[2] - d[4] - d[5] };
  });
  const observed = daily.filter(d => d.pageviews !== null);
  const campaigns = pick('utm').map(({ key, count, visits }) => {
    // 수집 스크립트가 utm 값에 '|'를 허용하지 않으므로 그대로 나눌 수 있다.
    const [source = '', medium = '', campaign = ''] = key.split('|');
    return { source, medium, campaign, count, visits };
  });
  return {
    pageviews: sum[0], visits: sum[1], downloadClicks: sum[2], downloadVisits: sum[3],
    previousPageviews: hasPrevious ? sum[4] : null, previousVisits: hasPrevious ? sum[5] : null,
    received: last[0], lastEvent: isoOf(last[1]), recent48h: last[2],
    observedDays: observed.length, firstObservedDay: observed[0]?.date ?? null, daily,
    pages: pick('page'), referrers: pick('ref'), campaigns, devices: pick('dev'),
    downloadTargets: pick('dl'), downloadPlacements: pick('dlp'), downloadReleases: pick('rel'),
    truncated,
  };
}

/** 유닉스 초 → ISO. 0은 기록 없음(null). */
const isoOf = (seconds: number) => seconds > 0 ? new Date(seconds * 1000).toISOString() : null;

/** hourly 행 [요일, 시각, 활동 분, 세션, 고유 설치] → 7×24칸. 행이 없는 칸은 null로 남긴다. */
export function splitHourly(rows: unknown[][]): HourCell[] {
  const map = new Map<number, number[]>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 5) throw new Error('시간대 집계 행 형식이 올바르지 않습니다.');
    const [weekday, hour, ...values] = row.map(numeric);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !Number.isInteger(hour) || hour > 23) throw new Error('시간대 집계의 요일·시각이 올바르지 않습니다.');
    map.set(weekday * 100 + hour, values);
  }
  return Array.from({ length: 7 * 24 }, (_, i) => {
    const weekday = Math.floor(i / 24) + 1, hour = i % 24;
    const v = map.get(weekday * 100 + hour);
    return { weekday, hour, minutes: v ? v[0] : null, sessions: v ? v[1] : null, installs: v ? v[2] : null };
  });
}

/** audience 한 행(AUDIENCE_COLUMNS 순서)을 조립한다. 분자가 분모보다 크면 형식 오류로 본다. */
export function splitAudience(rows: unknown[][]): AudienceStats {
  if (rows.length !== 1 || rows[0]?.length !== AUDIENCE_COLUMNS.length) throw new Error('이용자 집계 응답 형식이 올바르지 않습니다.');
  const at = Object.fromEntries(AUDIENCE_COLUMNS.map((name, i) => [name, numeric(rows[0][i])]));
  const retention = RETENTION_DAYS.map(day => ({ day, cohort: at[`cohort${day}`], onDay: at[`onDay${day}`], since: at[`since${day}`] }));
  if (retention.some(r => r.onDay > r.since || r.since > r.cohort) || at.week > at.month || at.month > at.total) throw new Error('이용자 집계 값이 서로 맞지 않습니다.');
  const spread = (prefix: string, length: number) => Array.from({ length }, (_, i) => ({ days: i + 1, installs: at[`${prefix}_${i + 1}`] }));
  return {
    total: at.total, today: at.today, yesterday: at.yesterday, week: at.week, previousWeek: at.previousWeek, newInWeek: at.newInWeek,
    month: at.month, previousMonth: at.previousMonth, installDays28: at.installDays28,
    recency: RECENCY_STARTS.map(from => ({ from, installs: at[`recency${from}`] })), retention,
    l7: spread('l7', 7), l28: spread('l28', 28),
  };
}

/**
 * release 행 [kind, key, c1, c2, c3, c4].
 * - cur: c1 최근 28일 설치, c2 최근 7일 설치(마지막 버전 기준) · fail: c1 횟수, c2 설치
 * - upd: c1 업데이트를 시작한 설치, c2 그 뒤 새 버전이 관측된 설치, c3 실패를 겪은 설치
 * - cov: c1 기간 횟수, c2 기간 설치, c3 전체 횟수, c4 마지막 수신(유닉스 초)
 */
export function splitRelease(rows: unknown[][]): ReleaseHealth {
  if (rows.length >= RELEASE_LIMIT) throw new Error('업데이트 집계가 행 상한에 닿았습니다.');
  let update: number[] | null = null;
  const current: ReleaseHealth['current'] = [], failures: ReleaseHealth['failures'] = [], coverage: EventCoverage[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 6) throw new Error('업데이트 집계 행 형식이 올바르지 않습니다.');
    const kind = String(row[0]), key = String(row[1]);
    const [c1, c2, c3, c4] = row.slice(2).map(numeric);
    if (kind === 'cur') current.push({ version: key, installs: c1, recentInstalls: c2 });
    else if (kind === 'fail') failures.push({ code: key, count: c1, installs: c2 });
    else if (kind === 'cov') coverage.push({ event: key, count: c1, installs: c2, total: c3, lastSeen: isoOf(c4) });
    else if (kind === 'upd' && !update) update = [c1, c2, c3];
    else throw new Error('알 수 없는 업데이트 집계 행입니다.');
  }
  if (!update || update[1] > update[0]) throw new Error('업데이트 흐름 집계가 올바르지 않습니다.');
  return {
    current: current.sort((a, b) => b.installs - a.installs || (versionAtLeast(a.version, b.version) ? -1 : 1)),
    updateStarted: update[0], updateSeen: update[1], updateFailed: update[2],
    failures: failures.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)),
    coverage: coverage.sort((a, b) => (a.event < b.event ? -1 : 1)),
  };
}

export type SiteCollection = 'waiting' | 'ok' | 'stopped';
/**
 * 홈페이지 수집 상태. 시행 뒤 이틀이 지났는데 최근 48시간 기록이 하나도 없으면 수집이 멈춘 것으로 의심한다.
 * PostHog는 토큰이 틀려도 정상 응답을 주므로 이 값이 유일한 이상 신호다.
 */
export function siteCollection(site: Pick<SiteStats, 'recent48h'>, calculatedAt: string): SiteCollection {
  if (site.recent48h > 0) return 'ok';
  return Date.parse(calculatedAt) - kstMidnight(SITE_START_KST).getTime() < 48 * 3600_000 ? 'waiting' : 'stopped';
}

type SectionRows = Partial<Record<OptionalSection, unknown[][] | null>>;
export function assembleStats(input: Pick<StatsInput, 'days' | 'version'>, bounds: PeriodBounds,
  results: { summary: unknown[][]; daily: unknown[][]; breakdown: unknown[][] } & SectionRows, meta: SnapshotMeta): StatsData {
  const r = results.summary[0];
  if (!r || r.length !== 9) throw new Error('종합 집계 응답 형식이 올바르지 않습니다.');
  const events = numeric(r[6]);
  // 보조 섹션은 실패·형식 오류를 그 섹션만의 문제로 두고 앱 지표는 그대로 보여 준다.
  const problems: StatsData['problems'] = {};
  const section = <T,>(name: OptionalSection, build: (rows: unknown[][]) => T): T | null => {
    const rows = results[name];
    if (!rows) { problems[name] = meta.sectionErrors?.[name]?.message ?? `${SECTION_NAMES[name]} 통계를 불러오지 못했습니다.`; return null; }
    try { return build(rows); }
    catch { problems[name] = `${SECTION_NAMES[name]} 집계 응답 형식을 확인하지 못했습니다.`; return null; }
  };
  // 홈페이지는 앱보다 늦게 시작했고 첫 이틀이 빠졌다. 이전 기간이 그때와 겹치면 비교하지 않는다.
  const siteComparable = bounds.previousFrom !== null && kstDateOf(bounds.previousFrom) > SITE_KNOWN_GAP.to;
  const site = section('site', rows => splitSite(bounds.from, bounds.dayCount, rows, siteComparable));
  const hourly = section('hourly', splitHourly);
  const audience = section('audience', splitAudience);
  const release = section('release', splitRelease);
  const { sectionErrors: _omit, ...publicMeta } = meta;
  void _omit;
  return {
    days: input.days, version: input.version, from: bounds.from, through: bounds.through,
    dayCount: bounds.dayCount, granularity: bounds.granularity, ...publicMeta,
    summary: { active: numeric(r[0]), previousActive: bounds.previousFrom === null ? null : numeric(r[1]), firstSeen: numeric(r[2]), minutes: numeric(r[3]),
      sessions: numeric(r[4]), errors: numeric(r[5]), events, supportedInstalls: numeric(r[7]), lastEvent: events > 0 ? String(r[8]) : null },
    daily: fillDays(bounds.from, bounds.dayCount, results.daily),
    ...splitBreakdown(results.breakdown),
    site, hourly, audience, release, problems,
    // GitHub 내려받기는 서버(server.ts)가 엔진 밖에서 따로 붙인다.
    releases: null, releasesError: null,
    degraded: !!meta.degraded || Object.keys(problems).length > 0,
  };
}
