'use client';

import { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowRight, ArrowUpRight, BarChart3, Clock3, Dice5, Info, Layers3, ListTodo, ShieldCheck, Timer, Vote, Volume2, Armchair, Utensils, StickyNote, AlertCircle, ChevronDown, CalendarDays, CalendarHeart, MonitorSmartphone, Sparkles, MousePointerClick, TriangleAlert, Users } from 'lucide-react';
import { ACTIONS, ACTION_GROUPS, PERIODS, TOOL_NAMES, comparePct, periodLabel, siteCollection, summarizeDaily, supportsSince, toTrend, type Breakdown, type StatsData } from '@/lib/tidy-stats/model';
import { useTidyStats } from './useTidyStats';
import { AnimatedNumber } from './AnimatedNumber';
import { AutoRefreshStatus, LoadingStatus, RefreshButton, SyncBadge } from './RefreshControls';
import { StatsSkeleton } from './StatsSkeleton';
import { Delta, Empty, Kpi, Panel } from './parts';
import { TrendChart } from './TrendChart';
import { HourlyPanel } from './HourlyPanel';
import { AudienceTab } from './AudienceTab';
import { ReleaseTab, versionValid } from './ReleaseTab';
import { SiteTab } from './SiteTab';
import { QualityTab } from './QualityTab';
import { exportCsv, exportJson, exportXlsx } from './exportTidyReport';
import { day, n, pct, time } from './format';
import styles from './TidyStatsDashboard.module.css';
import motion from './TidyStatsMotion.module.css';

const tabs = [['overview', '전체 요약'], ['tools', '도구별 사용'], ['audience', '이용자·유지율'], ['versions', '버전·업데이트'], ['site', '홈페이지 유입'], ['quality', '수집 점검']] as const;
type TabId = typeof tabs[number][0];
type ChartMetric = 'active' | 'minutes' | 'sessions';
const CHART_METRICS: [ChartMetric, string, string, string][] = [
  ['active', '활성 설치', '대', '하루에 실제 활동이 있었던 설치'], ['minutes', '활동 분', '분', '클릭·입력이 있었던 분의 합계'], ['sessions', '세션', '회', '새로 시작된 사용 세션'],
];
const versionColors = [
  'var(--ct-cat-cobalt)',
  'var(--ct-cat-eucalyptus)',
  'var(--ct-cat-ochre)',
  'var(--ct-cat-violet)',
  'var(--ct-cat-berry)',
  'var(--ct-text-muted)',
];

export default function TidyStatsDashboard() {
  const state = useTidyStats();
  const { data, query, days, version, automatic, visible, online } = state;
  const [tab, setTab] = useState<TabId>('overview');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('active');
  const [exporting, setExporting] = useState(false);
  const s = data?.summary;
  const observed = !!s?.events;
  const daily = data?.daily;
  const missingDays = useMemo(() => daily?.filter(d => !d.events).length ?? 0, [daily]);
  const change = s ? comparePct(s.active, s.previousActive) : null;
  const facts = useMemo(() => daily ? summarizeDaily(daily) : null, [daily]);
  const today = facts?.today;
  const weekly = data?.granularity === 'week';
  const trend = useMemo(() => daily ? toTrend(daily, weekly ? 'week' : 'day', ['active', 'minutes', 'sessions'] as const, ['active'], data?.through) : [], [daily, weekly, data?.through]);
  const metric = CHART_METRICS.find(([id]) => id === chartMetric)!;
  const siteStopped = !!data?.site && siteCollection(data.site, data.calculatedAt) === 'stopped';
  // 탭 이름 옆 숫자: 확인이 필요한 항목 수. 0이면 표시하지 않는다.
  const warnings: Partial<Record<TabId, number>> = data ? {
    audience: data.problems.audience ? 1 : 0, versions: data.problems.release ? 1 : 0, site: data.problems.site || siteStopped ? 1 : 0,
    quality: Object.keys(data.problems).length + (siteStopped ? 1 : 0) + (data.releasesError ? 1 : 0),
  } : {};
  const retry = { onRetry: (sections: Parameters<typeof state.retrySections>[0]) => void state.retrySections(sections), retrying: state.refreshState === 'running' };
  const versionKeys = data?.versions;
  const versions = useMemo(() => [...new Set([...(versionKeys?.map(v => v.key).filter(versionValid) ?? []), ...(version !== 'all' ? [version] : [])])], [versionKeys, version]);

  async function saveXlsx() {
    if (!data || exporting) return;
    setExporting(true);
    try { await exportXlsx(data); }
    catch { state.setNotice('Excel 파일을 만들지 못했습니다. 잠시 후 다시 시도하거나 CSV로 받아 주세요.'); }
    finally { setExporting(false); }
  }
  const locked = !data || state.isPlaceholder;

  return <section className={styles.dashboard} aria-label="Tidy Task 통계" aria-busy={query.isFetching}>
    <div className={motion.progressDock} aria-hidden><div className={motion.progress} data-active={query.isFetching} /></div>
    <header className={styles.heading}>
      <div><div className={styles.eyebrow}><BarChart3 size={15} /> TIDY TASK ANALYTICS</div>
        <h1>사용 현황</h1><p>앱 사용, 이용자 유지율, 업데이트, 홈페이지 유입을 한곳에서 봅니다.</p></div>
      <div className={styles.headingActions}>
        <button className={styles.button} onClick={() => void saveXlsx()} disabled={locked || exporting} title="모든 통계를 시트별로 나눈 Excel 파일"><ArrowDownToLine size={16} />{exporting ? '만드는 중…' : 'Excel'}</button>
        <button className={styles.button} onClick={() => data && exportCsv(data)} disabled={locked} title="일별 수치 표">CSV</button>
        <button className={styles.button} onClick={() => data && exportJson(data)} disabled={locked} title="지금 화면의 집계 원본">JSON</button>
        <RefreshButton className={styles.primaryButton} state={state.refreshState} online={online} cooldownUntil={state.cooldownUntil} onClick={() => void state.refresh()} />
      </div>
    </header>

    <div className={styles.toolbar}>
      <div className={styles.filters}>
        {/* 조회 중에도 조건을 바꿀 수 있다. 마우스를 올리면 해당 기간을 미리 불러온다. */}
        <div className={styles.periods} role="group" aria-label="조회 기간">{PERIODS.map(period =>
          <button key={period} aria-pressed={days === period} onClick={() => state.setDays(period)} {...state.intent(period, version)}>{periodLabel(period)}</button>)}</div>
        <select aria-label="앱 버전" className={styles.select} value={version} onChange={e => state.setVersion(e.target.value)}>
          <option value="all">모든 버전</option>{versions.map(v => <option key={v} value={v}>{v}</option>)}
        </select>
      </div>
      <AutoRefreshStatus className={styles.auto} automatic={automatic} visible={visible} online={online} fatal={state.fatal}
        fetching={query.isFetching} manual={state.refreshState === 'running'} placeholder={state.isPlaceholder} revalidating={state.isRevalidating}
        hasData={!!data} failed={query.isError} nextRefreshAt={state.nextRefreshAt} dataUpdatedAt={query.dataUpdatedAt} onToggle={state.toggleAutomatic} />
    </div>
    <div className={styles.meta} aria-live="polite">
      <span><CalendarDays size={15} />{data ? <><b>{data.days === 1 ? `${day(data.through)} 하루` : `${day(data.from)} ~ ${day(data.through)}`}</b>· 한국 시간</> : `${days === 'all' ? '전체 기간' : days === 1 ? '오늘' : `최근 ${days}일`} · 한국 시간`}</span>
      <span><Clock3 size={15} />{data ? `${time(data.calculatedAt)} 집계${data.cached ? ' · 저장된 집계' : ''}` : '운영 데이터를 확인하고 있습니다.'}<SyncBadge placeholder={state.isPlaceholder} revalidating={state.isRevalidating} /></span>
    </div>
    {state.notice && <p key={state.notice} role="status" className={`${styles.notice} ${motion.notice}`}>{state.notice}</p>}
    {query.error && <div role="alert" className={`${styles.alert} ${motion.fadeIn}`}><AlertCircle size={18} /><div><strong>{data ? '마지막 정상 집계를 표시하고 있습니다.' : '통계를 불러오지 못했습니다.'}</strong><br />{query.error.message}</div></div>}
    {!data && (query.isPending || query.isFetching) && !state.fatal && <><LoadingStatus paused={query.isPaused} online={online} retries={query.failureCount} /><StatsSkeleton /></>}
    {data && <div className={`${motion.content} ${motion.fadeIn}`} data-dimmed={state.isPlaceholder}>
      <div className={styles.kpis}>
        <Kpi label="활성 설치" icon={MonitorSmartphone} value={observed ? s!.active : null} unit="대" help="선택 기간에 실제 입력이 있었던 설치본 수입니다. 같은 설치본은 기간 내 한 번만 셉니다. 사람 수와 다릅니다." footer={change === null ? (data.days === 'all' ? `${data.dayCount}일 동안의 고유 설치` : s!.previousActive === null ? '이전 기간이 통계 시작 전이라 비교 안 함' : `오늘 ${n(today?.active)}대 관측`) : <><Delta value={change} />이전 동일 경과 기간 대비</>} accent />
        <Kpi label="새로 관측된 설치" icon={Sparkles} value={observed ? s!.firstSeen : null} unit="대" help="통계에서 처음 관측된 설치본입니다. 다운로드나 설치한 날짜를 의미하지 않습니다." footer="기간 내 첫 통계 기록" />
        <Kpi label="활동이 관측된 시간" icon={Clock3} value={observed ? s!.minutes : null} unit="분" help="클릭·입력이 있었던 분을 설치별로 합한 값입니다. 연속 사용 시간이나 앱을 켜 둔 시간과 다릅니다." footer={s!.active ? `활성 설치당 평균 ${n(Math.round(s!.minutes / s!.active))}분` : '입력이 있었던 분의 합계'} />
        <Kpi label="사용 세션" icon={MousePointerClick} value={observed ? s!.sessions : null} unit="회" help="앱의 첫 실제 사용 또는 30분 동안 활동이 없다가 다시 사용한 시점에 새 세션을 셉니다." footer="새로운 사용 흐름이 시작된 횟수" />
      </div>
      {observed && facts && <div className={styles.strip} aria-label="보조 지표">
        <span>오늘 활성 <strong>{n(today?.active)}대</strong></span>
        {data.days !== 1 && <span title="사용이 관측된 날만 평균에 넣고, 집계 중인 오늘은 뺍니다">쓴 날 평균 <strong>{n(facts.averageActive)}대</strong></span>}
        {data.days !== 1 && facts.peak && <span>가장 많이 쓴 날 <strong>{day(facts.peak.date)} {n(facts.peak.active)}대</strong></span>}
        <span>세션당 활동 <strong>{s!.sessions ? `${n(s!.minutes / s!.sessions)}분` : '—'}</strong></span>
        <span>오류 영향 <strong>{n(s!.errors)}대</strong>{pct(s!.errors, s!.active) !== null && ` (${pct(s!.errors, s!.active)}%)`}</span>
        <span>홈페이지 <strong>{data.site ? `조회 ${n(data.site.pageviews)} · 내려받기 누름 ${n(data.site.downloadClicks)}` : '조회 실패'}</strong></span>
      </div>}
      {!observed && <div className={styles.alert}><Info size={18} /><div><strong>선택한 조건에 관측 기록이 없습니다.</strong><br />기간이나 버전을 바꿔 보세요. 사용이 없었는지, 수집이 누락됐는지는 이 결과만으로 구분할 수 없습니다.</div></div>}
      <nav className={styles.tabs} aria-label="통계 분류">{tabs.map(([id, label]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{label}{!!warnings[id] && <span className={styles.tabBadge} aria-label={`확인할 항목 ${warnings[id]}개`}>{warnings[id]}</span>}</button>)}</nav>

      <div key={tab} className={`${styles.tabBody} ${motion.fadeIn}`}>
      {tab === 'overview' && <>
        <div className={styles.overview}>
          {/* 하루만 볼 때는 점 하나뿐인 추이 대신 시각별 막대를 앞에 둔다. */}
          {data.days === 1 ? <HourlyPanel data={data} {...retry} /> : <Panel title={weekly ? '주별 사용 추이' : '일별 사용 추이'} subtitle={weekly ? (chartMetric === 'active' ? '월요일에 시작하는 주마다 기록이 있는 날의 평균 활성 설치' : `월요일에 시작하는 주의 ${metric[1]} 합계`) : metric[3]} right={<div className={styles.smallTabs}>
            {CHART_METRICS.map(([id, label]) => <button key={id} aria-pressed={chartMetric === id} onClick={() => setChartMetric(id)}>{label}</button>)}</div>}>
            <div className={styles.chartSummary}><strong><AnimatedNumber value={today?.[chartMetric] ?? null} format={n} /><small>{metric[2]}</small></strong><span className={styles.liveChip}>오늘 · 집계 중</span></div>
            <TrendChart points={trend} metric={chartMetric} label={weekly && chartMetric === 'active' ? '하루 평균 활성 설치' : metric[1]} unit={metric[2]} />
            <div className={styles.chartFooter}><span>기록 없는 {weekly ? '주는' : '날은'} 선을 연결하지 않습니다.</span>{missingDays > 0 && <button onClick={() => setTab('quality')}>미관측 {missingDays}일 확인<ArrowRight size={14} /></button>}</div>
          </Panel>}
          <Panel title="도구 사용 순위" subtitle="활동이 관측된 분 기준 · 5.6.3 이상">
            <div className={styles.coverage}><Layers3 size={15} /><span>상세 집계 지원 <strong>{n(s!.supportedInstalls)} / {n(s!.active)}대</strong></span></div>
            <ToolRanking tools={data.tools} limit={5} coreOnly />
            <button className={styles.panelLink} onClick={() => setTab('tools')}>도구·기능 전체 보기<ArrowRight size={16} /></button>
          </Panel>
        </div>
        {data.days !== 1 && <HourlyPanel data={data} {...retry} />}
        <div className={styles.bottom}>
          <Panel title="버전별 활동 비중" subtitle="활동 분 기준 · 선택 기간의 모든 버전" right={<button className={styles.textButton} onClick={() => setTab('versions')}>자세히<ArrowRight size={14} /></button>}>
            <VersionStrip data={data} />
          </Panel>
          <Panel title="수집 상태 한눈에" subtitle="선택한 기간·버전 기준" right={<button className={styles.textButton} onClick={() => setTab('quality')}>점검하기<ArrowRight size={14} /></button>}>
            <div className={styles.healthRows}>
              <div className={styles.healthItem}><div className={`${styles.healthIcon} ${observed && s!.errors > 0 ? styles.healthWarn : ''}`}>{observed && s!.errors > 0 ? <TriangleAlert size={20} /> : <ShieldCheck size={20} />}</div><div><strong>{observed ? `앱 오류 영향 ${n(s!.errors)}대` : '오류 상태 미확인'}</strong><small>선택 기간 · 영향 설치 기준</small></div></div>
              <div className={styles.healthItem}><div className={styles.healthIcon}><Clock3 size={20} /></div><div><strong>{time(s!.lastEvent)}</strong><small>선택 조건의 마지막 이벤트 발생</small></div></div>
            </div>
          </Panel>
        </div>
        <details className={styles.definitions}><summary><ChevronDown size={16} className={styles.chevron} />일별 수치를 표로 보기</summary><DailyTable data={data} /></details>
      </>}

      {tab === 'tools' && <>
        <Panel title="도구별 활동" subtitle="설정·기타를 포함한 전체 도구 · 활동 분 순">
          <div className={styles.coverage}><Info size={15} /><span>5.6.3 이상 지원 설치 <strong>{n(s!.supportedInstalls)}대</strong>의 관측분입니다.</span></div>
          <ToolRanking tools={data.tools} />
        </Panel>
        <Panel title="실행한 기능" subtitle="단순 화면 열기가 아닌 실제 동작 기준">
          {ACTION_GROUPS.map(group => <section key={group} className={styles.actionGroup}><h3>{group}</h3><div className={styles.actionGrid}>{ACTIONS.filter(a => a[5] === group).map(([event, label, unit, since, items]) => {
            const row = data.actions.find(a => a.event === event);
            const value = row ? (items ? row.items : row.count) : observed && supportsSince(data, since) ? 0 : null;
            return <div className={styles.action} key={event}><span>{label}{since && <em className={styles.tag}>{since}+</em>}</span><strong>{n(value)}</strong><small>{value === null ? '미관측' : unit}{!!row?.installs && ` · ${n(row.installs)}대`}</small></div>;
          })}</div></section>)}
          <details className={styles.definitions}><summary><Info size={15} />실행 횟수는 이렇게 셉니다.</summary><p>주사위는 굴린 횟수입니다. 타이머 시작·완료는 서로 다른 기간에 발생할 수 있어 완료율로 계산하지 않습니다. 업데이트 설치 시작은 성공을 뜻하지 않습니다. 버전 표시가 붙은 기능은 그 버전부터 집계합니다. 0은 지원하는 버전이 관측됐지만 실행이 없었다는 뜻이고, 지원하는 버전이 없었으면 미관측으로 표시합니다.</p></details>
        </Panel>
      </>}

      {tab === 'audience' && <AudienceTab data={data} {...retry} />}
      {tab === 'versions' && <ReleaseTab data={data} strip={<VersionStrip data={data} />} onSelectVersion={v => { state.setVersion(v); setTab('overview'); }} intent={v => state.intent(days, v)} {...retry} />}
      {tab === 'site' && <SiteTab data={data} {...retry} />}
      {tab === 'quality' && <QualityTab data={data} missingDays={missingDays} {...retry} />}
      </div>
    </div>}

    <footer className={styles.definitions}>
      <details><summary><Info size={15} />통계 해석과 수집 범위 안내</summary>
        <p>활성 설치는 사람 수와 다릅니다. 활동 분은 클릭·입력이 관측된 분의 합계이며 연속 사용 시간이 아닙니다. 여러 도구를 쓴 설치본은 각 도구에 포함됩니다. 일별 설치 수를 더한 값은 기간 전체의 고유 설치 수와 다릅니다.</p>
        <p>5.6.0~5.6.2 일부 배포본에는 수집 누락이 있었고, 도구별 상세 집계는 5.6.3부터 지원합니다. 미수집 과거 기록은 복원할 수 없습니다. PostHog의 최신 내부·테스트 계정 제외 설정을 적용합니다.</p>
        <p>화면을 보는 동안 집계가 5분을 넘기면 자동으로 최신 집계를 받습니다. 처음 열 때 저장된 집계가 있으면 먼저 보여 주고 곧바로 최신 집계로 바꿉니다. 다른 탭에서는 멈추고 돌아오면 오래된 집계를 확인하며, 일시 오류는 간격을 늘려 다시 시도합니다. 이 화면의 갱신은 PostHog 원본 대시보드 카드 저장 상태와 별개로 최신 데이터를 조회합니다.</p>
      </details>
      <div><a className={styles.sourceLink} href="https://us.posthog.com/project/615314/dashboard/2109046" target="_blank" rel="noreferrer">PostHog 원본에서 확인 <ArrowUpRight size={14} /></a></div>
    </footer>
  </section>;
}

function ToolIcon({ id }: { id: string }) {
  const Icon = id.startsWith('timer') ? Timer : ({ dice: Dice5, picker_group: Users, dday: CalendarHeart, vote: Vote, thermometer: Volume2, seating: Armchair, meal: Utensils, tiny_note: StickyNote, tidy_task: ListTodo, clock: Clock3 }[id] ?? Layers3);
  return <span className={styles.toolIcon}><Icon size={17} /></span>;
}
const CORE_EXCLUDED = new Set(['other', 'settings', 'toolkit', 'meal_search', 'meal_settings']);
function ToolRanking({ tools, limit, coreOnly = false }: { tools: Breakdown[]; limit?: number; coreOnly?: boolean }) {
  const rows = useMemo(() => tools.filter(t => !coreOnly || !CORE_EXCLUDED.has(t.key))
    .sort((a, b) => b.minutes - a.minutes || b.installs - a.installs || a.key.localeCompare(b.key)), [tools, coreOnly]);
  const max = Math.max(1, ...rows.map(t => t.minutes));
  if (!rows.length) return <Empty>아직 도구 사용이 관측되지 않았습니다.<br />5.6.3 이상에서 사용한 기록이 표시됩니다.</Empty>;
  return <div className={styles.rankList}>{rows.slice(0, limit).map((t, i) => <div className={styles.rank} key={t.key}><span className={styles.rankIndex}>{i + 1}</span><ToolIcon id={t.key} /><div><div className={styles.rankName} title={TOOL_NAMES[t.key] ?? t.key}>{TOOL_NAMES[t.key] ?? `미분류 (${t.key})`}</div><div className={styles.track}><div className={styles.fill} style={{ width: `${t.minutes / max * 100}%` }} /></div></div><div className={styles.rankValue}><strong>{n(t.minutes)}분</strong><span>{n(t.installs)}대 사용</span></div></div>)}</div>;
}
function VersionStrip({ data }: { data: StatsData }) {
  const total = data.versions.reduce((sum, v) => sum + v.minutes, 0);
  if (!total) return <Empty>버전별 활동 기록이 없습니다.</Empty>;
  return <><div className={styles.versionStrip} aria-label="버전별 활동 분 비중">{data.versions.map((v, i) => <span key={v.key} style={{ width: `${v.minutes / total * 100}%`, background: versionColors[i % versionColors.length] }} title={`${v.key}: ${Math.round(v.minutes / total * 100)}% · ${n(v.minutes)}분`} />)}</div><div className={styles.versionLegend}>{data.versions.map((v, i) => <span key={v.key}><i style={{ background: versionColors[i % versionColors.length] }} />{v.key} <strong>{Math.round(v.minutes / total * 100)}%</strong></span>)}</div></>;
}
function DailyTable({ data }: { data: StatsData }) {
  return <div className={`${styles.tableWrap} ${styles.tableScroll}`}><table className={styles.table}><thead><tr><th>날짜</th><th>활성 설치</th><th>처음 관측</th><th>활동 분</th><th>세션</th><th>오류 횟수</th></tr></thead><tbody>{[...data.daily].reverse().map(d => <tr key={d.date}><td>{day(d.date)}</td><td>{n(d.active)}</td><td>{n(d.firstSeen)}</td><td>{d.events ? n(d.minutes) : <span className={styles.muted}>기록 없음</span>}</td><td>{n(d.sessions)}</td><td>{n(d.errors)}</td></tr>)}</tbody></table></div>;
}
