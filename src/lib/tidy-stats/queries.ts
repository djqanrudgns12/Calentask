import {
  ACTIONS, ALL_TIME_START_KST, AUDIENCE_COLUMNS, BREAKDOWN_LIMIT, RECENCY_STARTS, RELEASE_LIMIT, RELEASE_LIMITS, RETENTION_DAYS,
  SITE_DIMENSIONS, SITE_EVENTS, SITE_START_KST, kstMidnight, periodBounds, siteLimit, type SiteDimension, type StatsInput,
} from './model';

type Queries = { summary: string; daily: string; breakdown: string; site: string; hourly: string; audience: string; release: string };

// 사용자 입력 SQL은 받지 않는다. 입력은 parseInput에서 검증한 기간·버전만 허용한다.
export function buildQueries(input: Pick<StatsInput, 'days' | 'version'>, now = new Date()) {
  const bounds = periodBounds(input.days, now);
  const date = (s: string) => `toDateTime('${s.slice(0, 19).replace('T', ' ')}', 'UTC')`;
  // 현재 PostHog에서는 DateTime64 컬럼과 now()를 직접 비교하면 Decimal overflow가 난다.
  // 현재 시각만 DateTime으로 명시해 기간 인덱스와 초 단위의 기존 경계를 유지한다.
  const queryNow = 'toDateTime(now())';
  // PostHog 프로젝트의 최신 내부/테스트 계정 필터를 서버에서 적용한다.
  const bound = `properties.environment = 'production' AND {filters} AND timestamp < ${date(bounds.until)} AND timestamp <= ${queryNow}`;
  // 홈페이지 방문 이벤트(site_*)는 앱 지표(전체 이벤트 수·최근 이벤트·일별 기록 여부)에 섞이지 않게 뺀다.
  const siteEvents = SITE_EVENTS.map(e => `'${e}'`).join(', ');
  const base = `${bound} AND event NOT IN (${siteEvents})`;
  const version = input.version === 'all' ? '' : ` AND properties.app_version = '${input.version}'`;
  const current = `timestamp >= ${date(bounds.from)}`;
  const where = `${base} AND ${current}${version}`;
  // 비교할 이전 기간이 없으면(전체 기간, 수집 시작 전과 겹침) 이전 기간 열은 0이 되고, 조립할 때 null로 바꾼다.
  const previous = bounds.previousFrom === null ? '1 = 0' : `timestamp < ${date(bounds.from)} AND timestamp <= ${queryNow} - INTERVAL ${bounds.dayCount} DAY`;
  const scanFrom = date(bounds.previousFrom ?? bounds.from);
  const actions = ACTIONS.map(a => `'${a[0]}'`).join(', ');
  const queries: Queries = {
    // 이전 기간 값은 active_minute만 쓰므로 이전 기간에서는 그 이벤트만 읽는다(현재 기간은 전체 이벤트).
    summary: `SELECT
      uniqExactIf(distinct_id, event = 'active_minute' AND ${current}),
      uniqExactIf(distinct_id, event = 'active_minute' AND ${previous}),
      uniqExactIf(distinct_id, event = 'installation_first_seen' AND ${current}),
      countIf(event = 'active_minute' AND ${current}),
      countIf(event = 'session_started' AND ${current}),
      uniqExactIf(distinct_id, event = 'app_error' AND ${current}),
      countIf(${current}),
      uniqExactIf(distinct_id, event = 'active_minute' AND toFloat(properties.schema_version) >= 2 AND ${current}),
      maxIf(timestamp, ${current})
      FROM events WHERE ${base} AND timestamp >= ${scanFrom}${version} AND (${current} OR event = 'active_minute')`,
    daily: `SELECT toString(toDate(toTimeZone(timestamp, 'Asia/Seoul'))),
      uniqExactIf(distinct_id, event = 'active_minute'),
      uniqExactIf(distinct_id, event = 'installation_first_seen'), countIf(event = 'active_minute'), count(),
      countIf(event = 'session_started'), countIf(event = 'app_error')
      FROM events WHERE ${where} GROUP BY 1 ORDER BY 1 LIMIT ${bounds.dayCount + 1}`,
    // 도구·버전·기능·오류를 한 번에 읽는다. 행: [event, key, 횟수, 고유 설치, properties.count 합계].
    // 버전 분포(active_minute)는 선택 목록 유지를 위해 버전 필터 없이 전체 버전, 나머지는 선택 버전 기준이다.
    breakdown: `SELECT event,
      if(event = 'active_minute', coalesce(nullIf(toString(properties.app_version), ''), '미확인'),
        if(event = 'tool_active_minute', coalesce(nullIf(toString(properties.window_kind), ''), 'other'),
          if(event = 'app_error', coalesce(nullIf(toString(properties.error_code), ''), '분류 없음'), ''))),
      count(), uniqExact(distinct_id), sumIf(coalesce(toFloat(properties.count), 0), event IN (${actions}))
      FROM events WHERE ${base} AND ${current}
        AND (event = 'active_minute' OR (event IN ('tool_active_minute', 'app_error', ${actions})${version}))
      GROUP BY 1, 2 LIMIT ${BREAKDOWN_LIMIT}`,
    site: '', hourly: '', audience: '', release: '',
  };
  // 공식 홈페이지 방문(site_*). 앱 버전 필터는 의미가 없어 적용하지 않고 운영·내부 계정 제외·기간·한국 시간만 맞춘다.
  // 모든 수치 열을 toInt로 맞춰(HogQL은 toUInt64를 지원하지 않는다) UNION ALL의 타입이 갈리지 않게 한다. 분류마다 상한+1행을 읽어 잘림을 판별한다.
  const siteBase = `${bound} AND event IN (${siteEvents})`;
  const siteWhere = `${siteBase} AND ${current}`;
  const view = `event = 'site_pageview'`, click = `event = 'site_download_click'`;
  const prop = (name: string, fallback: string) => `coalesce(nullIf(toString(properties.${name}), ''), '${fallback}')`;
  const u = (expr: string) => `toInt(${expr})`;
  const dims: Record<SiteDimension, [string, string]> = {
    page: [prop('path', '/'), view],
    ref: [prop('referrer_host', 'direct'), view],
    utm: [`concat(${prop('utm_source', '')}, '|', ${prop('utm_medium', '')}, '|', ${prop('utm_campaign', '')})`, `${view} AND ${prop('utm_source', '')} != ''`],
    dev: [prop('device', 'unknown'), view],
    dl: [prop('target', 'unknown'), click],
    dlp: [prop('placement', 'other'), click],
    rel: [prop('release', 'unknown'), click],
  };
  const dimRows = (Object.keys(SITE_DIMENSIONS) as SiteDimension[]).map(kind => `
    SELECT * FROM (SELECT '${kind}' AS kind, ${dims[kind][0]} AS item, ${u('count()')} AS c1, ${u('uniqExact(distinct_id)')} AS c2,
      ${u('0')} AS c3, ${u('0')} AS c4, ${u('0')} AS c5, ${u('0')} AS c6
      FROM events WHERE ${siteWhere} AND ${dims[kind][1]} GROUP BY 2 ORDER BY c1 DESC, c2 DESC, item LIMIT ${SITE_DIMENSIONS[kind] + 1})`).join('\n    UNION ALL');
  queries.site = `SELECT kind, item, c1, c2, c3, c4, c5, c6 FROM (
    SELECT 'sum' AS kind, '' AS item,
      ${u(`countIf(${view} AND ${current})`)} AS c1, ${u(`uniqExactIf(distinct_id, ${view} AND ${current})`)} AS c2,
      ${u(`countIf(${click} AND ${current})`)} AS c3, ${u(`uniqExactIf(distinct_id, ${click} AND ${current})`)} AS c4,
      ${u(`countIf(${view} AND ${previous})`)} AS c5, ${u(`uniqExactIf(distinct_id, ${view} AND ${previous})`)} AS c6
      FROM events WHERE ${siteBase} AND timestamp >= ${scanFrom}
    UNION ALL
    SELECT 'last' AS kind, '' AS item, ${u('count()')} AS c1, ${u('if(count() = 0, 0, toUnixTimestamp(max(timestamp)))')} AS c2,
      ${u(`countIf(timestamp > ${queryNow} - INTERVAL 48 HOUR)`)} AS c3, ${u('0')} AS c4, ${u('0')} AS c5, ${u('0')} AS c6
      FROM events WHERE ${siteBase} AND timestamp >= ${date(kstMidnight(SITE_START_KST).toISOString())}
    UNION ALL
    SELECT * FROM (SELECT 'day' AS kind, toString(toDate(toTimeZone(timestamp, 'Asia/Seoul'))) AS item,
      ${u(`countIf(${view})`)} AS c1, ${u(`uniqExactIf(distinct_id, ${view})`)} AS c2,
      ${u(`countIf(${click})`)} AS c3, ${u(`uniqExactIf(distinct_id, ${click})`)} AS c4,
      ${u(`countIf(${click} AND properties.target = 'win-exe')`)} AS c5, ${u(`countIf(${click} AND properties.target = 'win-store')`)} AS c6
      FROM events WHERE ${siteWhere} GROUP BY 2 ORDER BY item LIMIT ${bounds.dayCount + 1})
    UNION ALL${dimRows}
  ) LIMIT ${siteLimit(bounds.dayCount)}`;

  // 요일(1=월)·시각별 사용. 앱 지표라 버전 필터를 적용한다.
  const kst = `toTimeZone(timestamp, 'Asia/Seoul')`;
  queries.hourly = `SELECT toDayOfWeek(${kst}), toHour(${kst}), countIf(event = 'active_minute'), countIf(event = 'session_started'),
      uniqExactIf(distinct_id, event = 'active_minute')
      FROM events WHERE ${where} AND event IN ('active_minute', 'session_started') GROUP BY 1, 2 ORDER BY 1, 2 LIMIT 169`;

  // 이용자·유지율. 설치마다 '며칠 전에 썼는지(오늘=0)' 목록을 한 번 만들고 모든 값을 그 위에서 센다.
  // 오늘 기준 고정 구간이라 기간·버전 선택과 무관하고, 같은 날에는 항상 같은 SQL이라 캐시를 함께 쓴다.
  const allTime = date(kstMidnight(ALL_TIME_START_KST).toISOString());
  // 최근 N일(오늘 포함, 한국 자정 기준)의 시작. 모든 탭의 '최근 7일·28일'이 같은 구간을 쓴다.
  const startOf = (days: number) => date(new Date(Date.parse(bounds.until) - days * 86400_000).toISOString());
  // 바로 앞 N일 가운데 지금과 같은 경과 시점까지. 종합(summary)의 이전 기간과 같은 정의라 두 탭의 증감이 어긋나지 않는다.
  const before = (days: number) => `countIf(timestamp >= ${startOf(days * 2)} AND timestamp < ${startOf(days)} AND timestamp <= ${queryNow} - INTERVAL ${days} DAY) AS before${days}`;
  const audience: Record<string, string> = {
    total: 'count()', today: 'countIf(has(ages, 0))', yesterday: 'countIf(has(ages, 1))',
    week: 'countIf(newest < 7)', previousWeek: 'countIf(before7 > 0)', newInWeek: 'countIf(oldest < 7)',
    month: 'countIf(newest < 28)', previousMonth: 'countIf(before28 > 0)', installDays28: 'sum(used28)',
  };
  RECENCY_STARTS.forEach((from, i) => {
    const to = RECENCY_STARTS[i + 1];
    audience[`recency${from}`] = `countIf(newest >= ${from}${to === undefined ? '' : ` AND newest < ${to}`})`;
  });
  // 첫 사용 뒤 d일째가 이미 끝난(어제 이전) 설치만 분모에 넣는다. 오늘이 d일째인 설치는 아직 판정하지 않는다.
  for (const d of RETENTION_DAYS) {
    audience[`cohort${d}`] = `countIf(oldest > ${d})`;
    audience[`onDay${d}`] = `countIf(oldest > ${d} AND has(ages, oldest - ${d}))`;
    audience[`since${d}`] = `countIf(oldest > ${d} AND newest <= oldest - ${d})`;
  }
  for (let d = 1; d <= 28; d++) { if (d <= 7) audience[`l7_${d}`] = `countIf(used7 = ${d})`; audience[`l28_${d}`] = `countIf(used28 = ${d})`; }
  queries.audience = `SELECT ${AUDIENCE_COLUMNS.map(name => audience[name]).join(', ')}
      FROM (SELECT distinct_id, groupUniqArray(dateDiff('day', toDate(${kst}), toDate('${bounds.through}'))) AS ages,
        arrayMax(ages) AS oldest, arrayMin(ages) AS newest, arrayCount(a -> a < 7, ages) AS used7, arrayCount(a -> a < 28, ages) AS used28,
        ${before(7)}, ${before(28)}
        FROM events WHERE ${base} AND timestamp >= ${allTime} AND event = 'active_minute' GROUP BY distinct_id) LIMIT 2`;

  // 업데이트·수집 점검. 업데이트 전후로 버전이 달라지므로 버전 필터를 적용하지 않는다.
  const release = (kind: string, item: string, columns: string[]) => `SELECT '${kind}' AS kind, ${item} AS item, ${[0, 1, 2, 3].map(i => `${u(columns[i] ?? '0')} AS c${i + 1}`).join(', ')}`;
  queries.release = `SELECT kind, item, c1, c2, c3, c4 FROM (
    SELECT * FROM (${release('cur', 'latest', ['count()', `countIf(seen >= ${startOf(7)})`])}
      FROM (SELECT distinct_id, argMax(coalesce(nullIf(toString(properties.app_version), ''), '미확인'), timestamp) AS latest, max(timestamp) AS seen
        FROM events WHERE ${base} AND timestamp >= ${startOf(28)} AND event = 'active_minute' GROUP BY distinct_id)
      GROUP BY 2 ORDER BY c1 DESC, item LIMIT ${RELEASE_LIMITS.cur})
    UNION ALL
    ${release('upd', `''`, ['countIf(started > 0)', 'countIf(started > 0 AND seen > begun)', 'countIf(failed > 0)'])}
      FROM (SELECT distinct_id, countIf(event = 'update_install_started') AS started, countIf(event = 'update_install_failed') AS failed,
        minIf(timestamp, event = 'update_install_started') AS begun, maxIf(timestamp, event = 'app_version_seen') AS seen
        FROM events WHERE ${base} AND ${current} AND event IN ('update_install_started', 'update_install_failed', 'app_version_seen') GROUP BY distinct_id)
    UNION ALL
    SELECT * FROM (${release('fail', prop('error_code', 'unknown'), ['count()', 'uniqExact(distinct_id)'])}
      FROM events WHERE ${base} AND ${current} AND event = 'update_install_failed' GROUP BY 2 ORDER BY c1 DESC, item LIMIT ${RELEASE_LIMITS.fail})
    UNION ALL
    SELECT * FROM (${release('cov', 'event', [`countIf(${current})`, `uniqExactIf(distinct_id, ${current})`, 'count()', 'toUnixTimestamp(max(timestamp))'])}
      FROM events WHERE ${base} AND timestamp >= ${allTime} GROUP BY 2 ORDER BY c3 DESC, item LIMIT ${RELEASE_LIMITS.cov})
  ) LIMIT ${RELEASE_LIMIT}`;
  return { bounds, queries };
}
