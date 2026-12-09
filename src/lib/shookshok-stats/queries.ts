import { SHOOKSHOK_SITE_EVENTS } from './catalog';
import { hogqlBool, hogqlIntOrNull, hogqlNum, hogqlSortedArrayCsv, hogqlStr } from './hogql';
import {
  AUDIENCE_LIMIT,
  BREAKDOWN_LIMIT,
  DETAIL_LIMIT,
  SITE_LIMIT,
  UX_RELEASE_LIMIT,
  addKstDays,
  isoWeekMonday,
  kstDateOf,
  kstMidnightMs,
  periodBounds,
  type ShookshokStatsInput,
} from './model';

const SITE_EVENT_LIST = SHOOKSHOK_SITE_EVENTS.map(e => `'${e}'`).join(', ');

const WORKFLOW_EVENTS = [
  'capture_completed',
  'capture_quick_completed',
  'capture_annot_used',
  'capture_color_picked',
  'capture_restored',
  'capture_toast_action',
  'draw_session_finished',
  'draw_exported',
  'draw_restored',
  'board_session_finished',
  'live_zoom_finished',
  'pin_created',
  'pin_action',
  'topmost_action',
  'timer_window_action',
  'timer_run_action',
  'record_started',
  'record_finished',
  'record_discarded',
  'record_recovered',
  'update_action',
] as const;

export function buildShookshokQueries(
  input: Pick<ShookshokStatsInput, 'days' | 'version' | 'channel' | 'os' | 'arch' | 'environment'>,
  now = new Date(),
) {
  const bounds = periodBounds(input.days, now);
  const date = (s: string) => `toDateTime('${s.slice(0, 19).replace('T', ' ')}', 'UTC')`;
  const queryNow = 'toDateTime(now())';
  const prodNoiseGuard =
    input.environment === 'production' ? ` AND ${hogqlStr('channel', 'unknown')} != 'win_exe'` : '';
  const timeBound = `timestamp < ${date(bounds.until)} AND timestamp <= ${queryNow}`;
  const envClause = `${hogqlStr('environment', 'unknown')} = '${input.environment}'`;
  // 앱 지표: 안내 사이트(shookshok.link) 방문 이벤트는 전체 이벤트 수·최근 이벤트·커버리지에 섞이지 않도록 뺀다.
  const base = `${envClause}${prodNoiseGuard} AND event NOT IN (${SITE_EVENT_LIST}) AND ${timeBound}`;

  const versionClause = input.version === 'all' ? '' : ` AND ${hogqlStr('app_version', '')} = '${input.version}'`;
  const channelClause =
    input.channel === 'all'
      ? ''
      : input.channel === 'win-nsis'
        ? ` AND ${hogqlStr('channel', 'unknown')} IN ('win-nsis', 'win-exe')`
        : ` AND ${hogqlStr('channel', 'unknown')} = '${input.channel}'`;
  const osClause = input.os === 'all' ? '' : ` AND ${hogqlStr('os', 'unknown')} = '${input.os}'`;
  const archClause =
    input.arch === 'all'
      ? ''
      : input.arch === 'x86_64'
        ? ` AND ${hogqlStr('arch', 'unknown')} IN ('x86_64', 'x64')`
        : ` AND ${hogqlStr('arch', 'unknown')} = '${input.arch}'`;

  const allFilterClause = `${versionClause}${channelClause}${osClause}${archClause}`;
  const withoutVersionClause = `${channelClause}${osClause}${archClause}`;
  const withoutPlatformClause = versionClause;

  const current = `timestamp >= ${date(bounds.from)}`;
  // 전체 기간('all')은 이전 기간이 없다: 이전 기간 조건을 항상 거짓(1 = 0)으로 두고, 모델이 비교값을 null(비교 없음)로 바꾼다.
  const previous =
    bounds.previousFrom === null
      ? '1 = 0'
      : `timestamp < ${date(bounds.from)} AND timestamp <= ${queryNow} - INTERVAL ${bounds.dayCount} DAY`;
  // 이전 기간 비교용으로 더 앞에서부터 읽는 범위. 이전 기간이 없으면 현재 기간만 읽는다.
  const withPreviousRange = (prefix: string) =>
    bounds.previousFrom === null
      ? current
      : `timestamp >= ${date(bounds.previousFrom)} AND (${current}${prefix})`;
  const kstDate = `toDate(toTimeZone(timestamp, 'Asia/Seoul'))`;
  const kstDay = `toString(${kstDate})`;
  const kstHour = `toHour(toTimeZone(timestamp, 'Asia/Seoul'))`;
  const where = `${base} AND ${current}${allFilterClause}`;
  const workflowEventList = WORKFLOW_EVENTS.map(e => `'${e}'`).join(', ');
  const normChannelExpr = `if(${hogqlStr('channel', 'unknown')} = 'win-exe', 'win-nsis', ${hogqlStr('channel', 'unknown')})`;
  const normArchExpr = `if(${hogqlStr('arch', 'unknown')} = 'x64', 'x86_64', ${hogqlStr('arch', 'unknown')})`;
  const rawUpdateChannelExpr = `coalesce(nullIf(toString(properties.update_channel), ''), ${hogqlStr('channel', 'unknown')})`;
  const normUpdateChannelExpr = `if(${rawUpdateChannelExpr} = 'win-exe', 'win-nsis', ${rawUpdateChannelExpr})`;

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
    maxIf(timestamp, ${current}),
    countIf(event = 'app_started' AND ${current}),
    countIf(event = 'app_started' AND ${hogqlBool('autostart')} AND ${current}),
    uniqExactIf(tuple(${kstDay}, distinct_id), event = 'app_active' AND ${current})
    FROM events
    WHERE ${base}${allFilterClause} AND ${withPreviousRange(` OR event = 'active_minute'`)}`;

  // 일별 행 수는 기간 일수를 넘지 않는다(KST 날짜로 묶음). 고정 상한 대신 기간 일수를 상한으로 쓴다.
  const daily = `SELECT ${kstDay},
    uniqExactIf(distinct_id, event = 'active_minute'),
    countIf(event = 'active_minute'),
    countIf(event = 'session_started'),
    countIf(event = 'app_started'),
    countIf(event = 'app_error'),
    count(),
    uniqExactIf(distinct_id, event = 'app_alive')
    FROM events
    WHERE ${where}
    GROUP BY 1
    ORDER BY 1
    LIMIT ${bounds.dayCount}`;

  const breakdown = `SELECT kind, item_key, cnt, idays FROM (
    SELECT kind, item_key, cnt, idays FROM (
      SELECT 'ver' AS kind,
        ${hogqlStr('app_version', '미확인')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays
        FROM events
        WHERE ${base} AND ${current}${withoutVersionClause} AND event = 'active_minute'
        GROUP BY 2
        ORDER BY cnt DESC
        LIMIT 100
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays FROM (
      SELECT 'ch' AS kind,
        concat(${normChannelExpr}, ':', ${hogqlStr('os', 'unknown')}, ':', ${normArchExpr}) AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays
        FROM events
        WHERE ${base} AND ${current}${withoutPlatformClause} AND event = 'active_minute'
        GROUP BY 2
        ORDER BY cnt DESC
        LIMIT 100
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays FROM (
      SELECT 'tool' AS kind,
        ${hogqlStr('tool_id', 'unknown')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays
        FROM events
        WHERE ${where} AND event = 'tool_active_minute'
        GROUP BY 2
        ORDER BY cnt DESC
        LIMIT 100
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays FROM (
      SELECT 'err' AS kind,
        concat(${hogqlStr('area', 'general')}, ':', ${hogqlStr('code', 'unknown')}) AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays
        FROM events
        WHERE ${where} AND event = 'app_error'
        GROUP BY 2
        ORDER BY cnt DESC
        LIMIT 100
    )
  ) LIMIT ${BREAKDOWN_LIMIT}`;

  const hourly = `SELECT ${kstHour},
    uniqExactIf(tuple(${kstDay}, distinct_id), event = 'active_minute'),
    countIf(event = 'active_minute'),
    countIf(event = 'session_started')
    FROM events
    WHERE ${where}
    GROUP BY 1
    ORDER BY 1
    LIMIT 24`;

  const workflowDetails = `SELECT
    multiIf(
      event IN ('capture_completed', 'capture_quick_completed', 'capture_annot_used', 'capture_color_picked', 'capture_restored'), 'capture',
      event = 'capture_toast_action', 'capture_toast',
      event IN ('draw_session_finished', 'draw_exported', 'draw_restored'), 'draw',
      event = 'board_session_finished', 'board',
      event = 'live_zoom_finished', 'live_zoom',
      event IN ('pin_created', 'pin_action'), 'pin',
      event = 'topmost_action', 'topmost',
      event IN ('timer_window_action', 'timer_run_action'), 'timer',
      event IN ('record_started', 'record_finished', 'record_discarded', 'record_recovered'), 'record',
      event = 'update_action', 'update',
      'other'
    ),
    multiIf(
      event = 'capture_completed', concat(
        ${hogqlStr('kind', 'region')}, ':',
        ${hogqlStr('output', 'unknown')}, ':',
        ${hogqlStr('format', 'png')},
        if(${hogqlBool('annotated')}, ':annot', ''),
        if(${hogqlBool('mosaic_used')}, ':mosaic', '')
      ),
      event = 'capture_quick_completed', concat(
        'quick:',
        ${hogqlStr('mode', 'smart')},
        if(${hogqlStr('fallback', 'none')} != 'none', concat(':', ${hogqlStr('fallback', 'none')}), ''),
        if(${hogqlBool('blocked')}, ':blocked', '')
      ),
      event = 'capture_annot_used', concat('annot:', ${hogqlSortedArrayCsv('tools', 'none')}),
      event = 'capture_color_picked', concat('color:', ${hogqlStr('action', 'copy_pixel')}, ':', ${hogqlStr('format', 'hex')}),
      event = 'capture_restored', 'restored',
      event = 'capture_toast_action', concat(
        ${hogqlStr('action', 'copy_last')},
        if(${hogqlBool('override_used')}, ':override', '')
      ),
      event = 'draw_session_finished', concat(
        ${hogqlStr('source', 'draw')},
        ':strokes=', ${hogqlStr('strokes_bucket', '0')},
        if(${hogqlBool('shape_corrected_auto')}, ':auto_shape', ''),
        if(${hogqlBool('shape_suggest_accepted')}, ':suggest_ok', ''),
        if(${hogqlBool('kept')}, ':kept', '')
      ),
      event = 'draw_exported', concat('export:', ${hogqlStr('action', 'copy')}),
      event = 'draw_restored', concat('restore:', ${hogqlStr('kind', 'hotkey')}),
      event = 'board_session_finished', concat(
        'tpl:', ${hogqlStr('template', 'white')},
        if(${hogqlBool('switched_templates')}, ':switched', '')
      ),
      event = 'live_zoom_finished', concat(
        'scale:', ${hogqlStr('max_scale_bucket', '1x')},
        if(${hogqlBool('zoom_draw_used')}, ':to_draw', ''),
        if(${hogqlBool('lock_used')}, ':locked', '')
      ),
      event = 'pin_created', concat(${hogqlStr('kind', 'image')}, ':', ${hogqlStr('theme', 'default')}),
      event = 'pin_action', concat('act:', ${hogqlStr('action', 'close')}),
      event = 'topmost_action', concat(${hogqlStr('action', 'pin')}, ':', ${hogqlStr('source', 'hotkey')}),
      event = 'timer_window_action', concat('win:', ${hogqlStr('action', 'open')}),
      event = 'timer_run_action', concat(${hogqlStr('mode', 'countdown')}, ':', ${hogqlStr('face', 'aperture')}, ':', ${hogqlStr('action', 'start')}),
      event = 'record_started', concat('started:', ${hogqlStr('target', 'region')}, ':', ${hogqlStr('quality', 'standard')}),
      event = 'record_finished', concat(${hogqlStr('duration_bucket', '0s')}, ':', ${hogqlStr('stop_reason', 'user')}),
      event = 'record_discarded', 'discarded',
      event = 'record_recovered', concat('recovered:', ${hogqlStr('action', 'restore')}),
      event = 'update_action', concat(
        ${hogqlStr('action', 'check')}, ':',
        ${normUpdateChannelExpr},
        if(${hogqlStr('error_code', '')} != '', concat(':', ${hogqlStr('error_code', '')}), '')
      ),
      'other'
    ),
    count(),
    uniqExact(tuple(${kstDay}, distinct_id))
    FROM events
    WHERE ${where} AND event IN (${workflowEventList})
    GROUP BY 1, 2
    ORDER BY 3 DESC
    LIMIT ${DETAIL_LIMIT}`;

  const uxAndRelease = `SELECT kind, item_key, cnt, idays, extra FROM (
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'ev_cov' AS kind,
        event AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        toString(max(timestamp)) AS extra
        FROM events
        WHERE ${where}
        GROUP BY event
        ORDER BY cnt DESC
        LIMIT 80
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'onb' AS kind,
        ${hogqlStr('step', 'unknown')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        '' AS extra
        FROM events
        WHERE ${where} AND event = 'onboarding_step'
        GROUP BY 2
        ORDER BY cnt DESC
        LIMIT 30
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'surf' AS kind,
        ${hogqlStr('key', 'default')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        ${hogqlStr('surface', 'unknown')} AS extra
        FROM events
        WHERE ${where} AND event = 'ui_surface_opened'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 60
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'set' AS kind,
        ${hogqlStr('setting_key', 'all')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        ${hogqlStr('action', 'updated')} AS extra
        FROM events
        WHERE ${where} AND event = 'settings_action'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 80
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'key' AS kind,
        multiIf(
          event = 'shortcut_changed', concat('changed:', ${hogqlStr('kind', 'custom')}),
          event = 'hotkeys_paused_toggled', concat('paused:', if(${hogqlBool('enabled')}, 'on', 'off')),
          'pdf_exported'
        ) AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        event AS extra
        FROM events
        WHERE ${where} AND event IN ('shortcut_changed', 'hotkeys_paused_toggled', 'shortcut_pdf_exported')
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 30
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'upd' AS kind,
        ${hogqlStr('action', 'unknown')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        concat(
          ${normUpdateChannelExpr},
          ':',
          ${hogqlStr('error_code', '')}
        ) AS extra
        FROM events
        WHERE ${where} AND event = 'update_action'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 80
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'upd_def' AS kind,
        ${hogqlStr('reason', 'unknown')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        ${normUpdateChannelExpr} AS extra
        FROM events
        WHERE ${where} AND event = 'update_action' AND ${hogqlStr('action', '')} = 'popup_deferred'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 30
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'upd_res' AS kind,
        ${hogqlStr('waited_bucket', 'unknown')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        ${normUpdateChannelExpr} AS extra
        FROM events
        WHERE ${where} AND event = 'update_action' AND ${hogqlStr('action', '')} = 'popup_resumed'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 30
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'upg' AS kind,
        ${hogqlStr('app_version', '미확인')} AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        ${hogqlStr('prev_version', '')} AS extra
        FROM events
        WHERE ${where} AND event = 'app_version_seen'
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 60
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'cap_f' AS kind,
        event AS item_key,
        count() AS cnt,
        uniqExact(tuple(${kstDay}, distinct_id)) AS idays,
        concat(
          ${hogqlStr('after_ms_bucket', '')},
          ':',
          if(${hogqlBool('had_annot')}, 'annot', 'plain')
        ) AS extra
        FROM events
        WHERE ${where} AND event IN ('capture_started', 'capture_completed', 'capture_cancelled', 'capture_restored')
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT 40
    )
    UNION ALL
    SELECT kind, item_key, cnt, idays, extra FROM (
      SELECT 'attr' AS kind,
        'summary_flags' AS item_key,
        countIf(event = 'capture_completed' AND ${hogqlBool('annotated')}) AS cnt,
        countIf(event = 'capture_completed' AND ${hogqlBool('mosaic_used')}) AS idays,
        concat(
          toString(countIf(event = 'capture_completed' AND ${hogqlBool('scale_1x')})), ',',
          toString(countIf(event = 'capture_completed' AND ${hogqlBool('magnet_off')})), ',',
          toString(countIf(event = 'draw_session_finished' AND ${hogqlBool('kept')})), ',',
          toString(countIf(event = 'draw_session_finished' AND ${hogqlBool('shape_corrected_auto')})), ',',
          toString(countIf(event = 'draw_session_finished' AND ${hogqlBool('shape_suggest_accepted')})), ',',
          toString(countIf(event = 'draw_session_finished' AND ${hogqlBool('shape_suggest_rejected')})), ',',
          toString(countIf(event = 'live_zoom_finished' AND ${hogqlBool('zoom_draw_used')})), ',',
          toString(countIf(event = 'live_zoom_finished' AND ${hogqlBool('lock_used')})), ',',
          toString(countIf(event = 'live_zoom_finished' AND ${hogqlBool('minimap_on')})), ',',
          toString(countIf(event = 'board_session_finished' AND ${hogqlBool('switched_templates')})), ',',
          toString(countIf(event = 'board_session_finished' AND ${hogqlBool('returned_to_screen')})), ',',
          toString(if(countIf(event = 'board_session_finished') > 0, round(avgIf(${hogqlNum('pages_count', 1)}, event = 'board_session_finished'), 1), 0))
        ) AS extra
        FROM events
        WHERE ${where} AND event IN ('capture_completed', 'draw_session_finished', 'live_zoom_finished', 'board_session_finished')
    )
  ) LIMIT ${UX_RELEASE_LIMIT}`;

  // 안내 사이트(shookshok.link) 방문 — 앱 필터(버전·채널·OS·Arch)는 의미가 없어 적용하지 않고 환경·기간·KST만 맞춘다.
  // 방문(visits)은 브라우저 탭마다 새로 만드는 임시 ID(distinct_id)의 고유 수다.
  const siteBase = `event IN (${SITE_EVENT_LIST}) AND ${envClause} AND ${timeBound}`;
  const siteWhere = `${siteBase} AND ${current}`;
  // 종합 행은 이전 기간 조회·방문도 함께 센다. 전체 기간은 이전 기간이 없어 현재 기간만 읽는다.
  const siteSumRange = bounds.previousFrom === null ? current : `timestamp >= ${date(bounds.previousFrom)}`;
  const isView = `event = 'site_pageview'`;
  const isClick = `event = 'site_download_click'`;
  const siteRows = (kind: string, keyExpr: string, filter: string, limit: number, extraExpr = `''`) => `
    SELECT kind, item_key, cnt, visits, extra FROM (
      SELECT '${kind}' AS kind,
        ${keyExpr} AS item_key,
        count() AS cnt,
        uniqExact(distinct_id) AS visits,
        ${extraExpr} AS extra
        FROM events
        WHERE ${siteWhere} AND ${filter}
        GROUP BY 2, 5
        ORDER BY cnt DESC
        LIMIT ${limit}
    )`;

  const site = `SELECT kind, item_key, cnt, visits, extra FROM (
    SELECT kind, item_key, cnt, visits, extra FROM (
      SELECT 'sum' AS kind,
        '' AS item_key,
        countIf(${isView} AND ${current}) AS cnt,
        uniqExactIf(distinct_id, ${isView} AND ${current}) AS visits,
        concat(
          toString(countIf(${isClick} AND ${current})), ',',
          toString(uniqExactIf(distinct_id, ${isClick} AND ${current})), ',',
          toString(countIf(${isView} AND ${previous})), ',',
          toString(uniqExactIf(distinct_id, ${isView} AND ${previous}))
        ) AS extra
        FROM events
        WHERE ${siteBase} AND ${siteSumRange}
    )
    UNION ALL
    SELECT kind, item_key, cnt, visits, extra FROM (
      SELECT 'day' AS kind,
        ${kstDay} AS item_key,
        countIf(${isView}) AS cnt,
        uniqExactIf(distinct_id, ${isView}) AS visits,
        concat(toString(countIf(${isClick})), ',', toString(uniqExactIf(distinct_id, ${isClick}))) AS extra
        FROM events
        WHERE ${siteWhere}
        GROUP BY 2
        ORDER BY 2
        LIMIT ${bounds.dayCount}
    )
    UNION ALL${siteRows('page', hogqlStr('path', '/'), isView, 60)}
    UNION ALL${siteRows('ref', hogqlStr('referrer_host', 'direct'), isView, 40)}
    UNION ALL${siteRows(
      'utm',
      hogqlStr('utm_source', ''),
      `${isView} AND ${hogqlStr('utm_source', '')} != ''`,
      40,
      `concat(${hogqlStr('utm_medium', '')}, '|', ${hogqlStr('utm_campaign', '')})`,
    )}
    UNION ALL${siteRows('dev', hogqlStr('device', 'unknown'), isView, 10)}
    UNION ALL${siteRows('dl', hogqlStr('target', 'unknown'), isClick, 20)}
    UNION ALL${siteRows('dlp', hogqlStr('placement', 'other'), isClick, 20)}
  ) LIMIT ${SITE_LIMIT}`;

  // 고유 이용자·설치 기반·재방문·유지율·L7/L28 분포(집계 계약 v2)
  const fromYmd = kstDateOf(bounds.from);
  const throughYmd = bounds.through;
  const weekStartYmd = isoWeekMonday(throughYmd);
  const monthStartYmd = `${throughYmd.slice(0, 8)}01`;
  const rolling28StartYmd = addKstDays(throughYmd, -27);
  const rolling7StartYmd = addKstDays(throughYmd, -6);
  const scanStartYmd = [fromYmd, weekStartYmd, monthStartYmd, rolling28StartYmd].reduce((min, d) => (d < min ? d : min));
  const scanStartIso = new Date(kstMidnightMs(scanStartYmd)).toISOString();
  const audienceWhere = `${base}${allFilterClause} AND timestamp >= ${date(scanStartIso)} AND event IN ('app_active', 'app_alive')`;

  const gActive = hogqlIntOrNull('prev_active_gap');
  const gAlive = hogqlIntOrNull('prev_alive_gap');
  const originActive = hogqlStr('history_origin', 'unknown');
  const originAlive = hogqlStr('alive_origin', 'unknown');
  const ad7Expr = hogqlIntOrNull('active_days_7');
  const ad28Expr = hogqlIntOrNull('active_days_28');
  const hdExpr = hogqlIntOrNull('history_days');
  const milestoneExpr = hogqlIntOrNull('age_milestone');

  const uniqueWindowExpr = (ev: 'app_active' | 'app_alive', gapExpr: string, startYmd: string, endYmd: string) =>
    `countIf(event = '${ev}' AND ${gapExpr} IS NOT NULL AND ${gapExpr} >= 0 AND ${kstDate} BETWEEN toDate('${startYmd}') AND toDate('${endYmd}') AND (${gapExpr} = 0 OR ${gapExpr} > dateDiff('day', toDate('${startYmd}'), ${kstDate})))`;
  const uniqueAllExpr = (ev: 'app_active' | 'app_alive', gapExpr: string) =>
    `countIf(event = '${ev}' AND ${gapExpr} = 0 AND ${kstDate} BETWEEN toDate('${fromYmd}') AND toDate('${throughYmd}'))`;

  const periodUniqueActiveExpr =
    input.days === 'all'
      ? uniqueAllExpr('app_active', gActive)
      : uniqueWindowExpr('app_active', gActive, fromYmd, throughYmd);
  const periodUniqueAliveExpr =
    input.days === 'all'
      ? uniqueAllExpr('app_alive', gAlive)
      : uniqueWindowExpr('app_alive', gAlive, fromYmd, throughYmd);

  const inPeriodActive = `event = 'app_active' AND ${kstDate} BETWEEN toDate('${fromYmd}') AND toDate('${throughYmd}')`;
  const inPeriodAlive = `event = 'app_alive' AND ${kstDate} BETWEEN toDate('${fromYmd}') AND toDate('${throughYmd}')`;

  const dnParts = [1, 2, 3, 7, 14, 30].map(n => {
    const cohortEnd = addKstDays(throughYmd, -n);
    const retStart = addKstDays(fromYmd, n);
    if (fromYmd > cohortEnd) return `'${n}:0:0'`;
    const cohortSql = `toString(countIf(event = 'app_active' AND ${gActive} = 0 AND ${originActive} = 'fresh' AND ${kstDate} BETWEEN toDate('${fromYmd}') AND toDate('${cohortEnd}')))`;
    const retSql = `toString(countIf(event = 'app_active' AND ${milestoneExpr} = ${n} AND ${kstDate} BETWEEN toDate('${retStart}') AND toDate('${throughYmd}')))`;
    return `'${n}:', ${cohortSql}, ':', ${retSql}`;
  });

  const audience = `SELECT kind, item_key, cnt, extra FROM (
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'act_sum' AS kind,
        '' AS item_key,
        countIf(${inPeriodActive}) AS cnt,
        concat(
          toString(countIf(${inPeriodActive} AND ${gActive} IS NOT NULL)), ',',
          toString(${periodUniqueActiveExpr}), ',',
          toString(countIf(${inPeriodActive} AND ${gActive} = 0 AND ${originActive} = 'fresh')), ',',
          toString(countIf(${inPeriodActive} AND ${gActive} = 0 AND ${originActive} = 'upgrade')), ',',
          toString(countIf(${inPeriodActive} AND ${gActive} = 0 AND ${originActive} = 'reset')), ',',
          toString(countIf(${inPeriodActive} AND ${gActive} = -1)), ',',
          toString(${uniqueWindowExpr('app_active', gActive, weekStartYmd, throughYmd)}), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${weekStartYmd}') AND toDate('${throughYmd}'))), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${weekStartYmd}') AND toDate('${throughYmd}') AND ${gActive} IS NOT NULL)), ',',
          toString(${uniqueWindowExpr('app_active', gActive, monthStartYmd, throughYmd)}), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${monthStartYmd}') AND toDate('${throughYmd}'))), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${monthStartYmd}') AND toDate('${throughYmd}') AND ${gActive} IS NOT NULL)), ',',
          toString(${uniqueWindowExpr('app_active', gActive, rolling28StartYmd, throughYmd)}), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${rolling28StartYmd}') AND toDate('${throughYmd}'))), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} BETWEEN toDate('${rolling28StartYmd}') AND toDate('${throughYmd}') AND ${gActive} IS NOT NULL)), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} = toDate('${throughYmd}') AND ${gActive} IS NOT NULL AND ${gActive} >= 0)), ',',
          toString(countIf(event = 'app_active' AND ${kstDate} = toDate('${throughYmd}'))), ',',
          toString(${uniqueWindowExpr('app_active', gActive, rolling7StartYmd, throughYmd)})
        ) AS extra
        FROM events
        WHERE ${audienceWhere}
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'ret_gap' AS kind,
        multiIf(
          ${gActive} = 0 AND ${originActive} = 'fresh', 'fresh',
          ${gActive} = 0 AND ${originActive} = 'upgrade', 'upgrade',
          ${gActive} = 0 AND ${originActive} = 'reset', 'reset',
          ${gActive} = 1, 'consecutive',
          ${gActive} BETWEEN 2 AND 7, 'weekly',
          ${gActive} BETWEEN 8 AND 30, 'monthly',
          ${gActive} BETWEEN 31 AND 90, 'dormant',
          'long_dormant'
        ) AS item_key,
        count() AS cnt,
        '' AS extra
        FROM events
        WHERE ${audienceWhere} AND ${inPeriodActive} AND ${gActive} IS NOT NULL AND ${gActive} >= 0
        GROUP BY 2
        LIMIT 10
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'alive_sum' AS kind,
        '' AS item_key,
        countIf(${inPeriodAlive}) AS cnt,
        concat(
          toString(countIf(${inPeriodAlive} AND ${gAlive} IS NOT NULL)), ',',
          toString(${periodUniqueAliveExpr}), ',',
          toString(countIf(${inPeriodAlive} AND ${gAlive} = 0 AND ${originAlive} = 'fresh')), ',',
          toString(countIf(${inPeriodAlive} AND ${gAlive} = 0 AND ${originAlive} = 'upgrade')), ',',
          toString(countIf(${inPeriodAlive} AND ${gAlive} = 0 AND ${originAlive} = 'reset')), ',',
          toString(${uniqueWindowExpr('app_alive', gAlive, weekStartYmd, throughYmd)}), ',',
          toString(${uniqueWindowExpr('app_alive', gAlive, monthStartYmd, throughYmd)}), ',',
          toString(${uniqueWindowExpr('app_alive', gAlive, rolling28StartYmd, throughYmd)}), ',',
          toString(countIf(event = 'app_alive' AND ${kstDate} = toDate('${throughYmd}') AND ${gAlive} IS NOT NULL AND ${gAlive} >= 0))
        ) AS extra
        FROM events
        WHERE ${audienceWhere}
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'dn_ret' AS kind,
        '' AS item_key,
        toUInt64(0) AS cnt,
        concat(${dnParts.join(", '|', ")}) AS extra
        FROM events
        WHERE ${audienceWhere} AND ${inPeriodActive}
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'l7' AS kind,
        toString(${ad7Expr}) AS item_key,
        count() AS cnt,
        '' AS extra
        FROM events
        WHERE ${audienceWhere} AND ${inPeriodActive} AND ${hdExpr} = 28 AND ${ad7Expr} BETWEEN 1 AND 7
        GROUP BY 2
        LIMIT 7
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'l28' AS kind,
        toString(${ad28Expr}) AS item_key,
        count() AS cnt,
        '' AS extra
        FROM events
        WHERE ${audienceWhere} AND ${inPeriodActive} AND ${hdExpr} = 28 AND ${ad28Expr} BETWEEN 1 AND 28
        GROUP BY 2
        LIMIT 28
    )
    UNION ALL
    SELECT kind, item_key, cnt, extra FROM (
      SELECT 'l_meta' AS kind,
        '' AS item_key,
        countIf(${hdExpr} = 28) AS cnt,
        toString(countIf(${hdExpr} IS NOT NULL AND ${hdExpr} < 28)) AS extra
        FROM events
        WHERE ${audienceWhere} AND ${inPeriodActive}
    )
  ) LIMIT ${AUDIENCE_LIMIT}`;

  return {
    bounds,
    queries: {
      summary,
      daily,
      breakdown,
      hourly,
      workflowDetails,
      uxAndRelease,
      site,
      audience,
    },
  };
}
