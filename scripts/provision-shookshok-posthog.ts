/**
 * 슉쇽(ShookShok) PostHog 프로젝트(780610) 멱등 프로비저닝 스크립트.
 *
 * - 타임존(Asia/Seoul), 테스트 필터, 36종 이벤트 메타데이터(verified·description·tags)를 동기화한다.
 * - 슉쇽 전용 대시보드 4종과 타일 인사이트를 멱등 생성/갱신한다.
 * - 실행: SHOOKSHOK_POSTHOG_PERSONAL_API_KEY(Write 권한 포함) 설정 후 `npx tsx scripts/provision-shookshok-posthog.ts`
 */
import { loadEnvConfig } from '@next/env';
import { POSTHOG_SHOOKSHOK_PROJECT_ID, SHOOKSHOK_EVENTS } from '../src/lib/shookshok-stats/catalog';

const BASE = 'https://us.posthog.com';

async function phFetch<T>(key: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`PostHog ${method} ${path} failed (${res.status}): ${text.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

const viz = (
  sql: string,
  display: 'ActionsLineGraph' | 'ActionsBar' | 'ActionsTable',
  xCol: string,
  yCol: string,
  yLabel: string,
  breakdownCol?: string,
) => ({
  kind: 'DataVisualizationNode',
  source: {
    kind: 'HogQLQuery',
    query: sql,
    filters: {
      dateRange: { date_from: '-30d', explicitDate: false, excludeIncompletePeriods: false },
      filterTestAccounts: true,
    },
  },
  display,
  chartSettings:
    display === 'ActionsTable'
      ? { showLegend: false }
      : {
          xAxis: { column: xCol },
          yAxis: [
            {
              column: yCol,
              settings: {
                display: { label: yLabel },
                formatting: { style: 'number', decimalPlaces: 0 },
              },
            },
          ],
          showLegend: !!breakdownCol,
          showNullsAsZero: false,
          leftYAxisSettings: { scale: 'linear', startAtZero: true },
          showValuesOnSeries: false,
          ...(breakdownCol ? { seriesBreakdownColumn: breakdownCol } : {}),
        },
});

async function main() {
  loadEnvConfig(process.cwd());
  const key = process.env.SHOOKSHOK_POSTHOG_PERSONAL_API_KEY?.trim() || process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const project = process.env.SHOOKSHOK_POSTHOG_PROJECT_ID?.trim() || POSTHOG_SHOOKSHOK_PROJECT_ID;
  if (!key) throw new Error('SHOOKSHOK_POSTHOG_PERSONAL_API_KEY 환경변수가 필요합니다.');

  await phFetch(key, 'PATCH', `/api/projects/${project}/`, {
    timezone: 'Asia/Seoul',
    test_account_filters: [
      { key: 'environment', type: 'event', value: ['production'], operator: 'exact' },
      { key: 'channel', type: 'event', value: ['win_exe'], operator: 'is_not' },
    ],
    test_account_filters_default_checked: true,
  });
  console.log(`프로젝트 ${project} 타임존(Asia/Seoul) 및 필터 동기화 완료`);

  const evRes = await phFetch<{ results: { id: string; name: string }[] }>(
    key,
    'GET',
    `/api/projects/${project}/event_definitions/?limit=100`,
  );
  const specByName = new Map(SHOOKSHOK_EVENTS.map(e => [e.name, e]));
  let updatedEvents = 0;
  for (const ev of evRes.results) {
    const spec = specByName.get(ev.name);
    if (!spec) continue;
    await phFetch(key, 'PATCH', `/api/projects/${project}/event_definitions/${ev.id}/`, {
      verified: true,
      description: spec.description,
      tags: [spec.category, ...(spec.toolId ? [spec.toolId] : [])],
    });
    updatedEvents += 1;
  }
  console.log(`이벤트 정의 ${updatedEvents}건 메타데이터 동기화 완료`);

  const kstDay = `toDate(toTimeZone(timestamp, 'Asia/Seoul'))`;
  const kstHour = `toHour(toTimeZone(timestamp, 'Asia/Seoul'))`;
  const dateFilter = `timestamp >= toDateTime64({filters.dateRange.from}, 6) AND timestamp <= toDateTime64({filters.dateRange.to}, 6) AND timestamp <= toDateTime(now()) AND {filters}`;
  const prodBase = `properties.environment = 'production' AND ${dateFilter}`;

  const dashboardsSpec = [
    {
      name: 'ShookShok · 일일 운영 현황 (KST)',
      description: 'KST 자정 회전 일일 익명 ID 기준 DAU·교시/시간대별 활동·실행→활동 전환율·12대 도구 사용 흐름 대시보드',
      pinned: true,
      insights: [
        {
          name: 'KST 일별 DAU (활성 설치)',
          query: viz(
            `SELECT ${kstDay} AS day, uniqExact(distinct_id) AS value FROM events WHERE event = 'active_minute' AND ${prodBase} GROUP BY day ORDER BY day LIMIT 5000`,
            'ActionsLineGraph',
            'day',
            'value',
            '일별 DAU',
          ),
        },
        {
          name: 'KST 시간대별(0~23시) 활동 분',
          query: viz(
            `SELECT ${kstHour} AS hour, count() AS value FROM events WHERE event = 'active_minute' AND ${prodBase} GROUP BY hour ORDER BY hour LIMIT 24`,
            'ActionsBar',
            'hour',
            'value',
            '활동 분',
          ),
        },
        {
          name: '12대 도구 활동 분 순위',
          query: viz(
            `SELECT coalesce(nullIf(toString(properties.tool_id), ''), 'unknown') AS tool_id, count() AS active_minutes, uniqExact(tuple(${kstDay}, distinct_id)) AS install_days FROM events WHERE event = 'tool_active_minute' AND ${prodBase} GROUP BY tool_id ORDER BY active_minutes DESC LIMIT 50`,
            'ActionsTable',
            'tool_id',
            'active_minutes',
            '활동 분',
          ),
        },
      ],
    },
    {
      name: 'ShookShok · 핵심 도구 & 워크플로 심층',
      description: '캡처 퍼널·빠른/주석 캡처·화면 판서(도형보정)·칠판·실시간 확대·핀·타이머·녹화·창 항상 위 세부 사용 분석',
      pinned: false,
      insights: [
        {
          name: '캡처 일별 시작·완료·취소 추이',
          query: viz(
            `SELECT ${kstDay} AS day, count() AS value, event AS stage FROM events WHERE event IN ('capture_started', 'capture_completed', 'capture_cancelled') AND ${prodBase} GROUP BY day, stage ORDER BY day LIMIT 5000`,
            'ActionsBar',
            'day',
            'value',
            '횟수',
            'stage',
          ),
        },
      ],
    },
    {
      name: 'ShookShok · 온보딩 · 설정 · UX 인사이트',
      description: '온보딩 단계별 도달 현황, 설정 탭/도움말/치트시트 열람, 최다 변경 설정 키 TOP 20, 단축키 변경 현황',
      pinned: false,
      insights: [
        {
          name: '온보딩 단계별 도달 현황',
          query: viz(
            `SELECT coalesce(nullIf(toString(properties.step), ''), 'unknown') AS step, count() AS events_count, uniqExact(tuple(${kstDay}, distinct_id)) AS install_days FROM events WHERE event = 'onboarding_step' AND ${prodBase} GROUP BY step ORDER BY events_count DESC LIMIT 50`,
            'ActionsTable',
            'step',
            'events_count',
            '이벤트수',
          ),
        },
      ],
    },
    {
      name: 'ShookShok · 배포 · 업데이트 · 안정성',
      description: '앱 버전 분포 및 업그레이드 전이, 채널×OS×Arch 분포, 인앱 업데이트 퍼널, app_error 및 수집 환경 점검',
      pinned: false,
      insights: [
        {
          name: '채널 × OS × 아키텍처(Arch) 분포',
          query: viz(
            `SELECT coalesce(nullIf(toString(properties.channel), ''), 'unknown') AS channel, coalesce(nullIf(toString(properties.os), ''), 'unknown') AS os, coalesce(nullIf(toString(properties.arch), ''), 'unknown') AS arch, count() AS active_minutes, uniqExact(tuple(${kstDay}, distinct_id)) AS install_days FROM events WHERE event = 'active_minute' AND ${prodBase} GROUP BY channel, os, arch ORDER BY active_minutes DESC LIMIT 50`,
            'ActionsTable',
            'channel',
            'active_minutes',
            '활동 분',
          ),
        },
      ],
    },
  ];

  const existing = await phFetch<{ results: { id: number; name: string; deleted?: boolean }[] }>(
    key,
    'GET',
    `/api/projects/${project}/dashboards/?limit=50`,
  );
  for (const d of dashboardsSpec) {
    let dash = existing.results.find(x => x.name === d.name && !x.deleted);
    if (!dash) {
      dash = await phFetch<{ id: number; name: string }>(key, 'POST', `/api/projects/${project}/dashboards/`, {
        name: d.name,
        description: d.description,
        pinned: d.pinned,
      });
    } else {
      await phFetch(key, 'PATCH', `/api/projects/${project}/dashboards/${dash.id}/`, {
        description: d.description,
        pinned: d.pinned,
      });
    }
    const detail = await phFetch<{ tiles?: { insight?: { id: number; name: string } }[] }>(
      key,
      'GET',
      `/api/projects/${project}/dashboards/${dash.id}/`,
    );
    const byName = new Map((detail.tiles ?? []).filter(t => t.insight?.name).map(t => [t.insight!.name, t.insight!]));
    for (const ins of d.insights) {
      const prev = byName.get(ins.name);
      if (prev) {
        await phFetch(key, 'PATCH', `/api/projects/${project}/insights/${prev.id}/`, { query: ins.query });
      } else {
        await phFetch(key, 'POST', `/api/projects/${project}/insights/`, {
          name: ins.name,
          query: ins.query,
          dashboards: [dash.id],
        });
      }
    }
    console.log(`대시보드 동기화 완료: ${d.name} (id=${dash.id})`);
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
