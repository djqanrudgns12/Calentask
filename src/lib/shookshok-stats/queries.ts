import { BREAKDOWN_LIMIT, DETAIL_LIMIT, periodBounds, type ShookshokStatsInput } from './model';

const DETAIL_EVENTS = [
  'capture_completed',
  'capture_quick_completed',
  'capture_annot_used',
  'draw_session_finished',
  'board_session_finished',
  'live_zoom_finished',
  'pin_created',
  'timer_run_action',
  'record_finished',
  'update_action',
] as const;

export function buildShookshokQueries(
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'environment'>,
  now = new Date(),
) {
  const bounds = periodBounds(input.days, now);
  const date = (s: string) => `toDateTime('${s.slice(0, 19).replace('T', ' ')}', 'UTC')`;
  const queryNow = 'toDateTime(now())';
  const base = `properties.environment = '${input.environment}' AND {filters} AND timestamp < ${date(bounds.until)} AND timestamp <= ${queryNow}`;

  const versionClause = input.version === 'all' ? '' : ` AND properties.app_version = '${input.version}'`;
  const channelClause = input.channel === 'all' ? '' : ` AND properties.channel = '${input.channel}'`;
  const osClause = input.os === 'all' ? '' : ` AND properties.os = '${input.os}'`;
  const allFilterClause = `${versionClause}${channelClause}${osClause}`;
  const withoutVersionClause = `${channelClause}${osClause}`;
  const withoutChannelOsClause = versionClause;

  const current = `timestamp >= ${date(bounds.from)}`;
  const previous = `timestamp < ${date(bounds.from)} AND timestamp <= ${queryNow} - INTERVAL ${input.days} DAY`;
  const kstDay = `toString(toDate(toTimeZone(timestamp, 'Asia/Seoul')))`;
  const where = `${base} AND ${current}${allFilterClause}`;
  const detailEventList = DETAIL_EVENTS.map(e => `'${e}'`).join(', ');

  const summary = `SELECT
    uniqExactIf(distinct_id, event = 'active_minute' AND ${current} AND ${kstDay} = '${bounds.through}'),
    uniqExactIf(tuple(${kstDay}, distinct_id), event = 'active_minute' AND ${current}),
    uniqExactIf(tuple(${kstDay}, distinct_id), event = 'active_minute' AND ${previous}),
    uniqExactIf(${kstDay}, event = 'active_minute' AND ${previous}),
    countIf(event = 'active_minute' AND ${current}),
    countIf(event = 'session_started' AND ${current}),
    countIf(event = 'app_version_seen' AND ${current}),
    countIf(event = 'app_error' AND ${current}),
    countIf(${current}),
    maxIf(timestamp, ${current})
    FROM events
    WHERE ${base}${allFilterClause} AND timestamp >= ${date(bounds.previousFrom)} AND (${current} OR event = 'active_minute')`;

  const daily = `SELECT ${kstDay},
    uniqExactIf(distinct_id, event = 'active_minute'),
    countIf(event = 'active_minute'),
    countIf(event = 'session_started'),
    count()
    FROM events
    WHERE ${where}
    GROUP BY 1
    ORDER BY 1
    LIMIT 90`;

  const breakdown = `SELECT kind, item_key, cnt, idays FROM (
    SELECT 'ver' AS kind,
      coalesce(nullIf(toString(properties.app_version), ''), '미확인') AS item_key,
      count() AS cnt,
      uniqExact(tuple(${kstDay}, distinct_id)) AS idays
      FROM events
      WHERE ${base} AND ${current}${withoutVersionClause} AND event = 'active_minute'
      GROUP BY 2
    UNION ALL
    SELECT 'ch' AS kind,
      concat(coalesce(nullIf(toString(properties.channel), ''), 'unknown'), ':', coalesce(nullIf(toString(properties.os), ''), 'unknown')) AS item_key,
      count() AS cnt,
      uniqExact(tuple(${kstDay}, distinct_id)) AS idays
      FROM events
      WHERE ${base} AND ${current}${withoutChannelOsClause} AND event = 'active_minute'
      GROUP BY 2
    UNION ALL
    SELECT 'tool' AS kind,
      coalesce(nullIf(toString(properties.tool_id), ''), 'unknown') AS item_key,
      count() AS cnt,
      uniqExact(tuple(${kstDay}, distinct_id)) AS idays
      FROM events
      WHERE ${where} AND event = 'tool_active_minute'
      GROUP BY 2
    UNION ALL
    SELECT 'err' AS kind,
      concat(coalesce(nullIf(toString(properties.area), ''), 'general'), ':', coalesce(nullIf(toString(properties.code), ''), 'unknown')) AS item_key,
      count() AS cnt,
      uniqExact(tuple(${kstDay}, distinct_id)) AS idays
      FROM events
      WHERE ${where} AND event = 'app_error'
      GROUP BY 2
  ) LIMIT ${BREAKDOWN_LIMIT}`;

  const toolDetails = `SELECT
    multiIf(
      event IN ('capture_completed', 'capture_quick_completed', 'capture_annot_used'), 'capture',
      event = 'draw_session_finished', 'draw',
      event = 'board_session_finished', 'board',
      event = 'live_zoom_finished', 'live_zoom',
      event = 'pin_created', 'pin',
      event = 'timer_run_action', 'timer',
      event = 'record_finished', 'record',
      event = 'update_action', 'update',
      'other'
    ),
    multiIf(
      event = 'capture_completed', concat(coalesce(nullIf(toString(properties.kind), ''), 'region'), ':', coalesce(nullIf(toString(properties.output), ''), 'unknown'), ':', coalesce(nullIf(toString(properties.format), ''), 'png')),
      event = 'capture_quick_completed', concat('quick:', coalesce(nullIf(toString(properties.mode), ''), 'smart'), if(properties.fallback = true, ':fallback', '')),
      event = 'capture_annot_used', concat('annot:', coalesce(nullIf(arrayStringConcat(JSONExtract(coalesce(nullIf(toString(properties.tools), ''), '[]'), 'Array(String)'), ','), ''), 'none')),
      event = 'draw_session_finished', concat(coalesce(nullIf(toString(properties.source), ''), 'draw'), ':strokes=', coalesce(nullIf(toString(properties.strokes_bucket), ''), '0'), if(properties.shape_corrected_auto = true, ':auto_shape', ''), if(properties.shape_suggest_accepted = true, ':suggest_ok', '')),
      event = 'board_session_finished', concat('tpl:', coalesce(nullIf(toString(properties.template), ''), 'white')),
      event = 'live_zoom_finished', concat('scale:', coalesce(nullIf(toString(properties.max_scale_bucket), ''), '1x'), if(properties.zoom_draw_used = true, ':to_draw', '')),
      event = 'pin_created', concat(coalesce(nullIf(toString(properties.kind), ''), 'image'), ':', coalesce(nullIf(toString(properties.theme), ''), 'default')),
      event = 'timer_run_action', concat(coalesce(nullIf(toString(properties.mode), ''), 'countdown'), ':', coalesce(nullIf(toString(properties.face), ''), 'aperture'), ':', coalesce(nullIf(toString(properties.action), ''), 'start')),
      event = 'record_finished', concat(coalesce(nullIf(toString(properties.duration_bucket), ''), '0s'), ':', coalesce(nullIf(toString(properties.stop_reason), ''), 'user')),
      event = 'update_action', concat(coalesce(nullIf(toString(properties.action), ''), 'check'), ':', coalesce(nullIf(toString(properties.channel), ''), 'unknown')),
      'other'
    ),
    count(),
    uniqExact(tuple(${kstDay}, distinct_id))
    FROM events
    WHERE ${where} AND event IN (${detailEventList})
    GROUP BY 1, 2
    LIMIT ${DETAIL_LIMIT}`;

  return {
    bounds,
    queries: { summary, daily, breakdown, toolDetails },
  };
}
