'use client';

import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Camera,
  ChevronDown,
  Clock3,
  Film,
  Info,
  Layers3,
  Minus,
  MonitorSmartphone,
  MousePointerClick,
  PenTool,
  Pin,
  Presentation,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Timer,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  CalendarDays,
  type LucideIcon,
} from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import {
  CHANNEL_LABELS,
  CHANNELS,
  ENV_FILTERS,
  OS_FILTERS,
  PERIODS,
  SHOOKSHOK_TOOL_NAMES,
  type ChannelFilter,
  type EnvFilter,
  type OsFilter,
  type ShookshokBreakdown,
  type ShookshokDaily,
  type ShookshokStatsData,
  type ShookshokToolDetailRow,
} from '@/lib/shookshok-stats/model';
import { AnimatedNumber } from '../tidy-stats/AnimatedNumber';
import { AutoRefreshStatus, LoadingStatus, RefreshButton, SyncBadge } from '../tidy-stats/RefreshControls';
import { StatsSkeleton } from '../tidy-stats/StatsSkeleton';
import styles from '../tidy-stats/TidyStatsDashboard.module.css';
import motion from '../tidy-stats/TidyStatsMotion.module.css';
import { useShookshokStats } from './useShookshokStats';

const FONT_ID = 'tidy-stats-font';
const FONT_HREF = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';

const n = (value: number | null | undefined) => (value == null ? '—' : value.toLocaleString('ko-KR'));
const time = (value: string | null | undefined) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '관측 기록 없음';
const day = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
const shortDay = (value: string) => {
  const [, m, d] = String(value).split('-');
  return `${Number(m)}/${Number(d)}`;
};
const chartTick = { fontSize: 12, fill: 'var(--ts-muted)' };
const tabs = [
  ['overview', '전체 요약'],
  ['tools', '도구별 사용'],
  ['versions', '버전·채널 현황'],
  ['quality', '수집 점검'],
] as const;
const versionColors = ['#638b80', '#829ab5', '#b7a080', '#a7a6c5', '#95af9a', '#b3b8c1'];
const versionValid = (v: string) => /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v);

const DETAIL_CATEGORIES: Record<string, string> = {
  capture: '캡처 (범위 · 창 · 빠른 · 주석)',
  draw: '화면 판서',
  board: '칠판 템플릿',
  live_zoom: '실시간 확대',
  pin: '화면 고정 (핀)',
  timer: '교실 타이머',
  record: '화면 녹화',
  update: '앱 업데이트 흐름',
};

export default function ShookshokStatsDashboard() {
  const state = useShookshokStats();
  useEffect(() => {
    if (document.getElementById(FONT_ID)) return;
    document.head.append(Object.assign(document.createElement('link'), { id: FONT_ID, rel: 'stylesheet', href: FONT_HREF }));
  }, []);

  const { data, query, days, version, channel, os, environment, automatic, visible, online } = state;
  const [tab, setTab] = useState<typeof tabs[number][0]>('overview');
  const [chartMetric, setChartMetric] = useState<'dau' | 'minutes'>('dau');

  const s = data?.summary;
  const observed = !!s?.events;
  const daily = data?.daily;
  const missingDays = useMemo(() => daily?.filter(d => !d.events).length ?? 0, [daily]);
  const change =
    s && s.prevAvgDau > 0 ? Math.round(((s.avgDau - s.prevAvgDau) / s.prevAvgDau) * 100) : null;
  const today = daily?.at(-1);
  const versionKeys = data?.versions;
  const versions = useMemo(
    () => [...new Set([...(versionKeys?.map(v => v.key).filter(versionValid) ?? []), ...(version !== 'all' ? [version] : [])])],
    [versionKeys, version],
  );

  const groupedDetails = useMemo(() => {
    const groups = new Map<string, ShookshokToolDetailRow[]>();
    for (const row of data?.toolDetails ?? []) {
      const list = groups.get(row.category) ?? [];
      list.push(row);
      groups.set(row.category, list);
    }
    return [...groups.entries()];
  }, [data?.toolDetails]);

  function exportCsv() {
    if (!data) return;
    const rows: (string | number)[][] = [
      ['날짜(한국 시간)', '일일 활성 설치(DAU)', '활동이 관측된 분', '사용 세션', '기록 상태'],
      ...data.daily.map(d => [
        d.date,
        d.dau ?? '',
        d.minutes ?? '',
        d.sessions ?? '',
        d.events ? '이벤트 관측' : '기록 없음·수집 여부 확인 필요',
      ]),
    ];
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Shookshok-통계-${data.through}-${days}일-${environment}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={styles.dashboard} aria-label="슉쇽 사용 통계" aria-busy={query.isFetching}>
      <div className={motion.progressDock} aria-hidden>
        <div className={motion.progress} data-active={query.isFetching} />
      </div>

      <header className={styles.heading}>
        <div>
          <div className={styles.eyebrow}>
            <BarChart3 size={15} /> SHOOKSHOK ANALYTICS
          </div>
          <h1>슉쇽 사용 현황</h1>
          <p>일일 KST 익명 DAU와 12대 도구 사용 흐름을 확인합니다.</p>
        </div>
        <div className={styles.headingActions}>
          <button className={styles.button} onClick={exportCsv} disabled={!data || state.isPlaceholder}>
            <ArrowDownToLine size={16} />
            내보내기
          </button>
          <RefreshButton
            className={styles.primaryButton}
            state={state.refreshState}
            online={online}
            cooldownUntil={state.cooldownUntil}
            onClick={() => void state.refresh()}
          />
        </div>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <div className={styles.periods} role="group" aria-label="조회 기간">
            {PERIODS.map(period => (
              <button
                key={period}
                aria-pressed={days === period}
                onClick={() => state.setDays(period)}
                {...state.intent(period, version, channel, os, environment)}
              >
                {period === 1 ? '오늘' : `${period}일`}
              </button>
            ))}
          </div>
          <select aria-label="앱 버전" className={styles.select} value={version} onChange={e => state.setVersion(e.target.value)}>
            <option value="all">모든 버전</option>
            {versions.map(v => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="배포 채널"
            className={styles.select}
            value={channel}
            onChange={e => state.setChannel(e.target.value as ChannelFilter)}
          >
            {CHANNELS.map(ch => (
              <option key={ch} value={ch}>
                {ch === 'all' ? '모든 채널' : CHANNEL_LABELS[ch] ?? ch}
              </option>
            ))}
          </select>
          <select
            aria-label="운영체제"
            className={styles.select}
            value={os}
            onChange={e => state.setOs(e.target.value as OsFilter)}
          >
            {OS_FILTERS.map(item => (
              <option key={item} value={item}>
                {item === 'all' ? '모든 OS' : item === 'windows' ? 'Windows' : 'macOS'}
              </option>
            ))}
          </select>
          <select
            aria-label="수집 환경"
            className={styles.select}
            value={environment}
            onChange={e => state.setEnvironment(e.target.value as EnvFilter)}
          >
            {ENV_FILTERS.map(env => (
              <option key={env} value={env}>
                {env === 'production' ? '운영 (production)' : '테스트 (test)'}
              </option>
            ))}
          </select>
        </div>
        <AutoRefreshStatus
          className={styles.auto}
          automatic={automatic}
          visible={visible}
          online={online}
          fatal={state.fatal}
          fetching={query.isFetching}
          manual={state.refreshState === 'running'}
          placeholder={state.isPlaceholder}
          revalidating={state.isRevalidating}
          hasData={!!data}
          failed={query.isError}
          nextRefreshAt={state.nextRefreshAt}
          dataUpdatedAt={query.dataUpdatedAt}
          onToggle={state.toggleAutomatic}
        />
      </div>

      <div className={styles.meta} aria-live="polite">
        <span>
          <CalendarDays size={15} />
          {data ? (
            <>
              <b>{data.days === 1 ? `${day(data.through)} 하루` : `${day(data.from)} ~ ${day(data.through)}`}</b> · 한국 시간
            </>
          ) : (
            `최근 ${days}일 · 한국 시간`
          )}
        </span>
        <span>
          <Clock3 size={15} />
          {data ? `${time(data.calculatedAt)} 집계${data.cached ? ' · 저장된 집계' : ''}` : '운영 데이터를 확인하고 있습니다.'}
          <SyncBadge placeholder={state.isPlaceholder} revalidating={state.isRevalidating} />
        </span>
      </div>

      {state.notice && (
        <p key={state.notice} role="status" className={`${styles.notice} ${motion.notice}`}>
          {state.notice}
        </p>
      )}
      {query.error && (
        <div role="alert" className={`${styles.alert} ${motion.fadeIn}`}>
          <AlertCircle size={18} />
          <div>
            <strong>{data ? '마지막 정상 집계를 표시하고 있습니다.' : '통계를 불러오지 못했습니다.'}</strong>
            <br />
            {query.error.message}
          </div>
        </div>
      )}
      {!data && (query.isPending || query.isFetching) && !state.fatal && (
        <>
          <LoadingStatus paused={query.isPaused} online={online} retries={query.failureCount} />
          <StatsSkeleton />
        </>
      )}

      {data && (
        <div className={`${motion.content} ${motion.fadeIn}`} data-dimmed={state.isPlaceholder}>
          <div className={styles.kpis}>
            <Kpi
              label={days === 1 ? '오늘 DAU' : '일평균 DAU'}
              icon={MonitorSmartphone}
              value={observed ? (days === 1 ? s!.todayDau : s!.avgDau) : null}
              unit="대"
              help="KST 자정마다 회전하는 일일 익명 ID 기준 하루 활성 설치 수의 평균입니다. 날짜 간 추적이나 누적 MAU는 집계하지 않습니다."
              footer={
                days === 1 ? (
                  `오늘 관측 ${n(today?.dau)}대`
                ) : change === null ? (
                  `최고 ${n(s!.peakDau)}대 · 오늘 ${n(s!.todayDau)}대`
                ) : (
                  <>
                    <Delta value={change} />
                    이전 기간 일평균 대비 (최고 {n(s!.peakDau)}대)
                  </>
                )
              }
              accent
            />
            <Kpi
              label="활성 설치·일 (연인원)"
              icon={Sparkles}
              value={observed ? s!.activeInstallDays : null}
              unit="설치·일"
              help="선택 기간 각 날짜의 DAU를 모두 더한 값입니다(KST 일일 익명 ID로 날짜 간 중복 제거는 하지 않습니다)."
              footer={`업데이트·새 버전 인식 ${n(s!.versionSeen)}건`}
            />
            <Kpi
              label="활동이 관측된 시간"
              icon={Clock3}
              value={observed ? s!.minutes : null}
              unit="분"
              help="실제 도구 입력이나 UI 조작이 있었던 분을 설치별로 합한 값입니다."
              footer={s!.activeInstallDays ? `설치·일 평균 ${n(Math.round(s!.minutes / s!.activeInstallDays))}분` : '입력이 있었던 분의 합계'}
            />
            <Kpi
              label="사용 세션"
              icon={MousePointerClick}
              value={observed ? s!.sessions : null}
              unit="회"
              help="첫 실제 사용 또는 30분 동안 활동이 없다가 다시 사용한 시점에 새 세션을 셉니다."
              footer="새로운 사용 흐름이 시작된 횟수"
            />
          </div>

          {!observed && (
            <div className={styles.alert}>
              <Info size={18} />
              <div>
                <strong>선택한 조건에 관측 기록이 없습니다.</strong>
                <br />
                기간·채널·버전이나 수집 환경(운영/테스트)을 바꿔 보세요.
              </div>
            </div>
          )}

          <nav className={styles.tabs} aria-label="통계 분류">
            {tabs.map(([id, label]) => (
              <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>

          <div key={tab} className={motion.fadeIn}>
            {tab === 'overview' && (
              <>
                <div className={styles.overview}>
                  <Panel
                    title="일별 사용 추이"
                    subtitle={chartMetric === 'dau' ? '하루에 실제 활동이 있었던 설치 (KST DAU)' : '도구 활동이 관측된 분의 합계'}
                    right={
                      <div className={styles.smallTabs}>
                        <button aria-pressed={chartMetric === 'dau'} onClick={() => setChartMetric('dau')}>
                          DAU
                        </button>
                        <button aria-pressed={chartMetric === 'minutes'} onClick={() => setChartMetric('minutes')}>
                          활동 분
                        </button>
                      </div>
                    }
                  >
                    <div className={styles.chartSummary}>
                      <strong>
                        <AnimatedNumber value={(chartMetric === 'dau' ? today?.dau : today?.minutes) ?? null} format={n} />
                        <small>{chartMetric === 'dau' ? '대' : '분'}</small>
                      </strong>
                      <span className={styles.liveChip}>오늘 · 집계 중</span>
                    </div>
                    <DailyChart daily={data.daily} metric={chartMetric} days={days} />
                    <div className={styles.chartFooter}>
                      <span>기록 없는 날은 선을 연결하지 않습니다.</span>
                      {missingDays > 0 && (
                        <button onClick={() => setTab('quality')}>
                          미관측 {missingDays}일 확인
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  </Panel>

                  <Panel title="12대 도구 사용 순위" subtitle="도구별 활동 분 기준">
                    <div className={styles.coverage}>
                      <Layers3 size={15} />
                      <span>
                        관측된 도구군 <strong>{data.tools.length} / 12종</strong>
                      </span>
                    </div>
                    <ShookshokToolRanking tools={data.tools} limit={6} />
                    <button className={styles.panelLink} onClick={() => setTab('tools')}>
                      도구·세부 지표 전체 보기
                      <ArrowRight size={16} />
                    </button>
                  </Panel>
                </div>

                <div className={styles.bottom}>
                  <Panel
                    title="버전·채널 분포"
                    subtitle="활동 분 기준 · 전체 버전·채널 비교"
                    right={
                      <button className={styles.textButton} onClick={() => setTab('versions')}>
                        자세히
                        <ArrowRight size={14} />
                      </button>
                    }
                  >
                    <VersionStrip data={data} />
                  </Panel>

                  <Panel
                    title="수집 상태 한눈에"
                    subtitle="선택한 기간·필터 기준"
                    right={
                      <button className={styles.textButton} onClick={() => setTab('quality')}>
                        점검하기
                        <ArrowRight size={14} />
                      </button>
                    }
                  >
                    <div className={styles.healthRows}>
                      <div className={styles.healthItem}>
                        <div className={`${styles.healthIcon} ${observed && s!.errors > 0 ? styles.healthWarn : ''}`}>
                          {observed && s!.errors > 0 ? <TriangleAlert size={20} /> : <ShieldCheck size={20} />}
                        </div>
                        <div>
                          <strong>{observed ? `앱 오류 ${n(s!.errors)}건` : '오류 상태 미확인'}</strong>
                          <small>선택 기간 · app_error 발생 합계</small>
                        </div>
                      </div>
                      <div className={styles.healthItem}>
                        <div className={styles.healthIcon}>
                          <Clock3 size={20} />
                        </div>
                        <div>
                          <strong>{time(s!.lastEvent)}</strong>
                          <small>선택 조건의 마지막 이벤트 발생</small>
                        </div>
                      </div>
                    </div>
                  </Panel>
                </div>

                <details className={styles.definitions}>
                  <summary>
                    <ChevronDown size={16} className={styles.chevron} />
                    일별 수치를 표로 보기
                  </summary>
                  <DailyTable data={data} />
                </details>
              </>
            )}

            {tab === 'tools' && (
              <div className={styles.twoColumns}>
                <Panel title="12대 도구 활동 분" subtitle="tool_active_minute 기준 · 활동 분 내림차순">
                  <ShookshokToolRanking tools={data.tools} />
                </Panel>
                <Panel title="영역별 세부 사용 지표" subtitle="도구 완료·전환·모드·업데이트 세부 집계">
                  {groupedDetails.length ? (
                    <div className="space-y-4">
                      {groupedDetails.map(([category, rows]) => (
                        <div key={category}>
                          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
                            {DETAIL_CATEGORIES[category] ?? category}
                          </h3>
                          <div className={styles.actionGrid}>
                            {rows.slice(0, 12).map(row => (
                              <div className={styles.action} key={`${category}:${row.metric}`}>
                                <span>{row.metric}</span>
                                <strong>{n(row.count)}</strong>
                                <small>{n(row.installDays)}설치·일</small>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty>아직 세부 도구 이벤트가 관측되지 않았습니다.</Empty>
                  )}
                </Panel>
              </div>
            )}

            {tab === 'versions' && (
              <div className={styles.twoColumns}>
                <Panel title="버전별 활동 현황" subtitle="버전 필터 해제 기준 전체 버전 비중입니다.">
                  <VersionStrip data={data} />
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>앱 버전</th>
                          <th>설치·일</th>
                          <th>활동 분</th>
                          <th>조회</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.versions.map(v => (
                          <tr key={v.key}>
                            <td>
                              <strong>{v.key}</strong>
                            </td>
                            <td>{n(v.installDays)}</td>
                            <td>{n(v.minutes)}분</td>
                            <td>
                              {versionValid(v.key) && (
                                <button
                                  className={styles.button}
                                  onClick={() => {
                                    state.setVersion(v.key);
                                    setTab('overview');
                                  }}
                                  {...state.intent(days, v.key, channel, os, environment)}
                                >
                                  필터
                                  <ArrowUpRight size={14} />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!data.versions.length && <Empty>활동이 관측된 버전이 없습니다.</Empty>}
                </Panel>

                <Panel title="채널 × OS 분포" subtitle="Store · NSIS · 포터블 · macOS 비교">
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>배포 채널</th>
                          <th>OS</th>
                          <th>설치·일</th>
                          <th>활동 분</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.channels.map(ch => (
                          <tr key={ch.key}>
                            <td>
                              <strong>{CHANNEL_LABELS[ch.channel] ?? ch.channel}</strong>
                            </td>
                            <td>{ch.os}</td>
                            <td>{n(ch.installDays)}</td>
                            <td>{n(ch.minutes)}분</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!data.channels.length && <Empty>관측된 채널 데이터가 없습니다.</Empty>}
                </Panel>
              </div>
            )}

            {tab === 'quality' && (
              <div className={styles.twoColumns}>
                <Panel title="수집과 프록시 점검" subtitle="1차 프록시(IP/GeoIP 제거) 및 환경 상태">
                  <dl className={styles.stateList}>
                    <Status label="조회 연결" value="PostHog HogQL 응답 확인" />
                    <Status label="수집 환경" value={environment} />
                    <Status label="마지막 이벤트" value={time(s!.lastEvent)} />
                    <Status label="집계 기준 시각" value={time(data.calculatedAt)} />
                    <Status label="마지막 조회 시각" value={time(data.queriedAt)} />
                    <Status label="버전 전환 기록" value={`${n(s!.versionSeen)}건 (app_version_seen)`} />
                    <Status label="기록 없는 날짜" value={`${missingDays} / ${days}일`} />
                  </dl>
                  <p className={styles.definitions}>
                    슉쇽은 KST 자정마다 회전하는 일일 익명 ID를 사용하며, Cloudflare Worker 프록시에서 클라이언트 IP와
                    GeoIP·자유 텍스트를 모두 폐기합니다. 따라서 일평균·최고 DAU와 12대 도구 사용량은 정확하되, 다일 누적
                    고유 설치 수(MAU)는 의도적으로 산출하지 않습니다.
                  </p>
                </Panel>
                <Panel title="앱 오류 (app_error)" subtitle="오류 영역(area)과 코드(code)별 건수">
                  {data.errors.length ? (
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>영역:코드</th>
                            <th>설치·일</th>
                            <th>발생 횟수</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.errors.map(e => (
                            <tr key={e.code}>
                              <td className="break-all">{e.code}</td>
                              <td>{n(e.installDays)}</td>
                              <td>{n(e.count)}회</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>{observed ? '선택 기간에 수집된 앱 오류가 없습니다.' : '관측 데이터가 없습니다.'}</Empty>
                  )}
                </Panel>
              </div>
            )}
          </div>
        </div>
      )}

      <footer className={styles.definitions}>
        <details>
          <summary>
            <Info size={15} />
            통계 해석과 개인정보 비식별 안내
          </summary>
          <p>
            일별 활성 설치(DAU)는 한국 시간(KST) 자정마다 새로 생성되는 일회성 랜덤 식별자 기준입니다. 날짜가 바뀌면 같은 PC도
            새 식별자로 집계되므로, 기간 총합은 연인원(설치·일)과 일평균 DAU로 표시합니다.
          </p>
          <p>
            모든 채널(Microsoft Store, Windows NSIS, 포터블, macOS)의 사용자는 설정 › 일반 › 익명 사용 통계에서 언제든 끄거나
            최근 보낸 20건의 페이로드 원문을 확인할 수 있습니다.
          </p>
        </details>
      </footer>
    </section>
  );
}

function Panel({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={styles.panel}>
      <div className={styles.panelHead}>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </article>
  );
}

function Kpi({
  label,
  icon: Icon,
  value,
  unit,
  help,
  footer,
  accent,
}: {
  label: string;
  icon: LucideIcon;
  value: number | null;
  unit: string;
  help: string;
  footer: ReactNode;
  accent?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className={styles.kpi}>
      <div className={styles.kpiLabel}>
        <span className={`${styles.kpiIcon} ${accent ? styles.kpiIconAccent : ''}`}>
          <Icon size={16} />
        </span>
        {label}
        <button
          className={styles.helpButton}
          aria-label={`${label} 집계 기준`}
          aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)}
        >
          <Info size={16} />
        </button>
      </div>
      <div className={styles.kpiValue}>
        <strong className={accent ? styles.accent : ''}>
          <AnimatedNumber value={value} format={n} />
        </strong>
        <span>{value === null ? '' : unit}</span>
      </div>
      <p className={styles.kpiFooter}>{footer}</p>
      {expanded && <p className={styles.kpiHelp}>{help}</p>}
    </article>
  );
}

function Delta({ value }: { value: number }) {
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const Icon = { up: TrendingUp, down: TrendingDown, flat: Minus }[dir];
  return (
    <span className={styles.delta} data-dir={dir}>
      <Icon size={14} aria-hidden />
      {value > 0 ? '+' : ''}
      {value}%
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className={styles.empty}>{children}</div>;
}

function Status({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stateRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function ShookshokToolIcon({ id }: { id: string }) {
  const map: Record<string, LucideIcon> = {
    capture_region: Camera,
    capture_quick: Camera,
    capture_annotate: PenTool,
    capture_toast: Sparkles,
    record: Film,
    draw: PenTool,
    board: Presentation,
    live_zoom: Search,
    pin: Pin,
    topmost: Layers3,
    timer: Timer,
    system_ui: Settings2,
  };
  const Icon = map[id] ?? Layers3;
  return (
    <span className={styles.toolIcon}>
      <Icon size={17} />
    </span>
  );
}

const DailyChart = memo(function DailyChart({
  daily,
  metric,
  days,
}: {
  daily: ShookshokDaily[];
  metric: 'dau' | 'minutes';
  days: number;
}) {
  const reduced = !!useReducedMotion();
  const unit = metric === 'dau' ? '대' : '분';
  return (
    <div className={styles.chart} aria-label={metric === 'dau' ? '일별 DAU 추이' : '일별 활동 분 추이'}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={daily} margin={{ top: 16, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--ts-line)" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="date" tickFormatter={shortDay} tick={chartTick} tickLine={false} axisLine={false} minTickGap={24} dy={8} height={32} />
          <YAxis allowDecimals={false} tickFormatter={v => n(Number(v))} tick={chartTick} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            labelFormatter={v => `${day(String(v))} · 한국 시간`}
            formatter={value => [`${n(Number(value))}${unit}`, metric === 'dau' ? 'DAU' : '활동 분']}
            cursor={{ stroke: 'var(--ts-line)', strokeWidth: 1.5 }}
            contentStyle={{
              background: 'var(--ts-paper)',
              color: 'var(--ts-ink)',
              borderRadius: 10,
              border: '1px solid var(--ts-line)',
              fontSize: 13,
              padding: '8px 12px',
              boxShadow: '0 6px 20px #16233614',
            }}
            labelStyle={{ color: 'var(--ts-sub)', marginBottom: 2 }}
            itemStyle={{ color: 'var(--ts-ink)', fontWeight: 600, padding: 0 }}
          />
          <Line
            type="linear"
            dataKey={metric}
            stroke="var(--ts-chart)"
            strokeWidth={2.5}
            dot={{ r: days === 90 ? 2 : 3.5, fill: 'var(--ts-paper)', strokeWidth: 2 }}
            activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--ts-chart)' }}
            connectNulls={false}
            isAnimationActive={!reduced}
            animationDuration={550}
            animationEasing="ease-out"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

function ShookshokToolRanking({ tools, limit }: { tools: ShookshokBreakdown[]; limit?: number }) {
  const rows = useMemo(
    () =>
      [...tools].sort((a, b) => b.minutes - a.minutes || b.installDays - a.installDays || a.key.localeCompare(b.key)),
    [tools],
  );
  const max = Math.max(1, ...rows.map(t => t.minutes));
  if (!rows.length) {
    return (
      <Empty>
        아직 12대 도구 활동 분이 관측되지 않았습니다.
        <br />
        도구 이벤트가 수신되면 순위가 표시됩니다.
      </Empty>
    );
  }
  return (
    <div className={styles.rankList}>
      {rows.slice(0, limit).map((t, i) => (
        <div className={styles.rank} key={t.key}>
          <span className={styles.rankIndex}>{i + 1}</span>
          <ShookshokToolIcon id={t.key} />
          <div>
            <div className={styles.rankName} title={SHOOKSHOK_TOOL_NAMES[t.key] ?? t.key}>
              {SHOOKSHOK_TOOL_NAMES[t.key] ?? t.key}
            </div>
            <div className={styles.track}>
              <div className={styles.fill} style={{ width: `${(t.minutes / max) * 100}%` }} />
            </div>
          </div>
          <div className={styles.rankValue}>
            <strong>{n(t.minutes)}분</strong>
            <span>{n(t.installDays)}설치·일</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function VersionStrip({ data }: { data: ShookshokStatsData }) {
  const total = data.versions.reduce((sum, v) => sum + v.minutes, 0);
  if (!total) return <Empty>버전별 활동 기록이 없습니다.</Empty>;
  return (
    <>
      <div className={styles.versionStrip} aria-label="버전별 활동 분 비중">
        {data.versions.map((v, i) => (
          <span
            key={v.key}
            style={{ width: `${(v.minutes / total) * 100}%`, background: versionColors[i % versionColors.length] }}
            title={`${v.key}: ${Math.round((v.minutes / total) * 100)}% · ${n(v.minutes)}분`}
          />
        ))}
      </div>
      <div className={styles.versionLegend}>
        {data.versions.map((v, i) => (
          <span key={v.key}>
            <i style={{ background: versionColors[i % versionColors.length] }} />
            {v.key} <strong>{Math.round((v.minutes / total) * 100)}%</strong>
          </span>
        ))}
      </div>
    </>
  );
}

function DailyTable({ data }: { data: ShookshokStatsData }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>날짜</th>
            <th>DAU</th>
            <th>활동 분</th>
            <th>세션</th>
          </tr>
        </thead>
        <tbody>
          {data.daily.map(d => (
            <tr key={d.date}>
              <td>{day(d.date)}</td>
              <td>{n(d.dau)}</td>
              <td>{d.events ? n(d.minutes) : <span className={styles.muted}>기록 없음</span>}</td>
              <td>{n(d.sessions)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
