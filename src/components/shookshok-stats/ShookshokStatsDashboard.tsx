'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  Clock3,
  Download,
  Info,
  Minus,
  MonitorSmartphone,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import {
  ARCH_FILTERS,
  CHANNELS,
  ENV_FILTERS,
  OS_FILTERS,
  PERIODS,
  comparePct,
  isValidShookshokVersion,
  periodLabel,
  type ArchFilter,
  type ChannelFilter,
  type EnvFilter,
  type OptionalSectionId,
  type OsFilter,
} from '@/lib/shookshok-stats/model';
import { formatArchLabel, formatChannelLabel } from '@/lib/shookshok-stats/catalog';
import { AnimatedNumber } from '../analytics-kit/AnimatedNumber';
import motion from '../analytics-kit/AnalyticsMotion.module.css';
import { AutoRefreshStatus, LoadingStatus, RefreshButton, SyncBadge } from '../analytics-kit/RefreshControls';
import { StatsSkeleton } from '../analytics-kit/StatsSkeleton';
import { exportShookshokCsv, exportShookshokJson, exportShookshokXlsx } from './exportShookshokReport';
import { formatDay, formatNum, formatTime } from './shared';
import { HealthTab } from './tabs/HealthTab';
import { OverviewTab } from './tabs/OverviewTab';
import { ReleaseTab } from './tabs/ReleaseTab';
import { SiteTab } from './tabs/SiteTab';
import { ToolsTab } from './tabs/ToolsTab';
import { UxSettingsTab } from './tabs/UxSettingsTab';
import styles from './ShookshokStats.module.css';
import { useShookshokStats } from './useShookshokStats';

type TabId = 'overview' | 'tools' | 'ux' | 'release' | 'site' | 'quality';

export default function ShookshokStatsDashboard() {
  const state = useShookshokStats();
  const { data, query, days, version, channel, os, arch, environment, automatic, visible, online } = state;

  const [tab, setTab] = useState<TabId>('overview');
  const [selectedTool, setSelectedTool] = useState<string>('capture_region');
  const [busyExport, setBusyExport] = useState(false);

  const s = data?.summary;
  const observed = !!s?.events;
  const daily = data?.daily;
  const missingDays = useMemo(() => daily?.filter(d => !d.events).length ?? 0, [daily]);
  // 전체 기간은 이전 기간이 없어 prevAvgDau가 null → 증감 줄을 숨긴다(0%로 표시하지 않는다).
  const change = s ? comparePct(s.avgDau, s.prevAvgDau) : null;
  const today = daily?.at(-1);

  const versionKeys = data?.versions;
  const versions = useMemo(
    () => [...new Set([...(versionKeys?.map(v => v.key).filter(isValidShookshokVersion) ?? []), ...(version !== 'all' ? [version] : [])])],
    [versionKeys, version],
  );

  const failedSections = useMemo(() => {
    if (!data) return [] as OptionalSectionId[];
    const out: OptionalSectionId[] = [];
    if (data.sections.hourly === 'error') out.push('hourly');
    if (data.sections.workflowDetails === 'error') out.push('workflowDetails');
    if (data.sections.uxAndRelease === 'error') out.push('uxAndRelease');
    if (data.sections.site === 'error') out.push('site');
    if (data.sections.audience === 'error') out.push('audience');
    return out;
  }, [data]);

  const autostartPct = s && s.appStarted > 0 ? Math.round((s.appAutostart / s.appStarted) * 100) : null;
  const activeConvPct = s && s.appStarted > 0 ? Math.min(100, Math.round((s.appActiveDays / s.appStarted) * 100)) : null;
  const observedEventsCount = data ? data.eventCoverage.filter(e => e.observed).length : 0;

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
          <p>일일 KST 익명 DAU · 시간대별 수업 패턴 · 36종 이벤트 · 12대 도구 심층 통계와 안내 사이트(shookshok.link) 유입을 확인합니다.</p>
        </div>
        <div className={styles.headingActions}>
          <button
            type="button"
            className={styles.button}
            onClick={async () => {
              if (!data || busyExport) return;
              setBusyExport(true);
              try {
                await exportShookshokXlsx(data);
              } finally {
                setBusyExport(false);
              }
            }}
            disabled={!data || state.isPlaceholder || busyExport}
            title="전체 시트(요약·일별·시간대·도구·세부·버전·UX·커버리지·사이트 유입) Excel 파일로 내보내기"
          >
            <Download size={15} />
            {busyExport ? '생성 중…' : 'Excel'}
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => data && exportShookshokCsv(data)}
            disabled={!data || state.isPlaceholder}
          >
            CSV
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => data && exportShookshokJson(data)}
            disabled={!data || state.isPlaceholder}
          >
            JSON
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
                type="button"
                key={period}
                aria-pressed={days === period}
                onClick={() => state.setDays(period)}
                {...state.intent(period, version, channel, os, arch, environment)}
              >
                {periodLabel(period)}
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
                {ch === 'all' ? '모든 채널' : formatChannelLabel(ch)}
              </option>
            ))}
          </select>
          <select aria-label="운영체제" className={styles.select} value={os} onChange={e => state.setOs(e.target.value as OsFilter)}>
            {OS_FILTERS.map(item => (
              <option key={item} value={item}>
                {item === 'all' ? '모든 OS' : item === 'windows' ? 'Windows' : 'macOS'}
              </option>
            ))}
          </select>
          <select
            aria-label="아키텍처"
            className={styles.select}
            value={arch}
            onChange={e => state.setArch(e.target.value as ArchFilter)}
          >
            {ARCH_FILTERS.map(item => (
              <option key={item} value={item}>
                {item === 'all' ? '모든 Arch' : formatArchLabel(item)}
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
          {state.activeFilterCount > 0 && (
            <button type="button" className={styles.resetBtn} onClick={state.resetFilters}>
              <RotateCcw size={13} />
              초기화 ({state.activeFilterCount})
            </button>
          )}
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

      {environment === 'test' && (
        <div className={styles.testBanner} role="status">
          <span>테스트 환경(environment = test) 데이터를 조회 중입니다. 운영 통계와는 완전히 분리됩니다.</span>
          <button type="button" className={styles.button} onClick={() => state.setEnvironment('production')}>
            운영 데이터로 돌아가기
          </button>
        </div>
      )}

      <div className={styles.meta} aria-live="polite">
        <span>
          <CalendarDays size={15} />
          {data ? (
            <>
              <b>
                {data.days === 1
                  ? `${formatDay(data.through)} 하루`
                  : `${data.days === 'all' ? '전체 · ' : ''}${formatDay(data.from)} ~ ${formatDay(data.through)}`}
              </b>
              {data.days === 'all' ? ` · ${data.dayCount}일` : ''}
              {data.granularity === 'week' ? ' · 추이는 주 단위' : ''} · 한국 시간
            </>
          ) : (
            days === 'all' ? '전체 기간 · 한국 시간' : `최근 ${days}일 · 한국 시간`
          )}
        </span>
        <span>
          <Clock3 size={15} />
          {data ? `${formatTime(data.calculatedAt)} 집계${data.cached ? ' · 저장된 집계' : ''}` : '운영 데이터를 확인하고 있습니다.'}
          <SyncBadge placeholder={state.isPlaceholder} revalidating={state.isRevalidating} />
        </span>
      </div>

      {state.notice && (
        <p key={state.notice} role="status" className={`${styles.notice} ${motion.notice}`}>
          {state.notice}
        </p>
      )}

      {query.error && (
        <div role="alert" className={`${styles.alert} ${state.fatal ? styles.alertFatal : ''} ${motion.fadeIn}`}>
          <div className={styles.alertLead}>
            <AlertCircle size={18} />
            <div className="min-w-0 flex-1">
              <strong>
                {data
                  ? '마지막 정상 집계를 표시하고 있습니다.'
                  : state.fatal
                    ? '조회를 자동 재시도하지 않고 중단했습니다.'
                    : '통계를 불러오지 못했습니다.'}
              </strong>
              <br />
              {query.error.message}
              {(query.error.code || query.error.diagnostic) && (
                <details className={styles.diagDetails}>
                  <summary>진단 상세 보기 ({query.error.code})</summary>
                  <pre className={styles.diagPre}>
                    {JSON.stringify(
                      {
                        code: query.error.code,
                        ...(query.error.diagnostic ?? {}),
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              )}
            </div>
          </div>
          <button type="button" className={styles.button} onClick={() => void state.refresh()} disabled={query.isFetching}>
            <RefreshCw size={14} />
            다시 시도
          </button>
        </div>
      )}

      {data?.degraded && failedSections.length > 0 && (
        <div role="status" className={`${styles.alert} ${motion.fadeIn}`}>
          <div className={styles.alertLead}>
            <AlertCircle size={18} />
            <div>
              <strong>일부 보조 섹션을 불러오지 못했습니다 ({failedSections.join(', ')}).</strong>
              <br />
              핵심 DAU·도구·버전 지표는 정상 표시되며 실패한 섹션만 단독으로 재시도할 수 있습니다.
            </div>
          </div>
          <button
            type="button"
            className={styles.button}
            onClick={() => void state.retrySections(failedSections)}
            disabled={query.isFetching}
          >
            <RefreshCw size={14} />
            실패 섹션 재시도
          </button>
        </div>
      )}

      {!data && (query.isPending || query.isFetching) && !state.fatal && (
        <>
          <LoadingStatus paused={query.isPaused} online={online} retries={query.failureCount} />
          <StatsSkeleton classes={styles} />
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
                  `오늘 관측 ${formatNum(today?.dau)}대`
                ) : change === null ? (
                  `최고 ${formatNum(s!.peakDau)}대 · 오늘 ${formatNum(s!.todayDau)}대`
                ) : (
                  <>
                    <Delta value={change} />
                    이전 기간 일평균 대비 (최고 {formatNum(s!.peakDau)}대)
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
              footer={`버전 인식 ${formatNum(s!.versionSeen)}건 · 전체 이벤트 ${formatNum(s!.events)}건`}
            />
            <Kpi
              label="활동이 관측된 시간"
              icon={Clock3}
              value={observed ? s!.minutes : null}
              unit="분"
              help="실제 도구 입력이나 UI 조작이 있었던 분을 설치별로 합한 값입니다."
              footer={
                s!.activeInstallDays
                  ? `설치·일 평균 ${formatNum(Math.round(s!.minutes / s!.activeInstallDays))}분`
                  : '입력이 있었던 분의 합계'
              }
            />
            <Kpi
              label="사용 세션"
              icon={MousePointerClick}
              value={observed ? s!.sessions : null}
              unit="회"
              help="첫 실제 사용 또는 30분 동안 활동이 없다가 다시 사용한 시점에 새 세션을 셉니다."
              footer={
                s!.sessions > 0
                  ? `세션당 평균 ${formatNum(Math.max(1, Math.round(s!.minutes / s!.sessions)))}분`
                  : '새로운 사용 흐름이 시작된 횟수'
              }
            />
          </div>

          <div className={styles.subStrip}>
            <span className={styles.subStripItem}>
              앱 실행 <strong>{formatNum(s!.appStarted)}회</strong>
            </span>
            <span className={styles.subStripItem}>
              자동실행 비중 <strong>{autostartPct === null ? '—' : `${autostartPct}%`}</strong>
            </span>
            <span className={styles.subStripItem}>
              실행→활동 <strong>{activeConvPct === null ? '—' : `${activeConvPct}%`}</strong>
            </span>
            <span className={styles.subStripItem}>
              도구 활성 <strong>{data.observedToolsCount} / 12종</strong>
            </span>
            <span className={styles.subStripItem}>
              수집 이벤트 <strong>{observedEventsCount} / {data.eventCoverage.length}종</strong>
            </span>
            <span className={styles.subStripItem}>
              사이트 조회 <strong>{data.site ? `${formatNum(data.site.pageviews)}회` : '—'}</strong>
            </span>
          </div>

          {!observed && (
            <div className={styles.alert}>
              <div className={styles.alertLead}>
                <Info size={18} />
                <div>
                  <strong>선택한 조건에 관측 기록이 없습니다.</strong>
                  <br />
                  기간·채널·OS·Arch·버전이나 수집 환경(운영/테스트)을 바꿔 보세요.
                </div>
              </div>
            </div>
          )}

          <nav className={styles.tabs} aria-label="통계 분류">
            {(
              [
                { id: 'overview', label: '전체 요약' },
                { id: 'tools', label: '도구 심층', badge: `${data.observedToolsCount}/12` },
                { id: 'ux', label: '온보딩·UX·설정' },
                { id: 'release', label: '배포·업데이트·채널' },
                {
                  id: 'site',
                  label: '사이트 유입',
                  badge: data.site ? `${formatNum(data.site.pageviews)}회` : data.sections.site === 'error' ? '오류' : undefined,
                  warn: data.sections.site === 'error',
                },
                {
                  id: 'quality',
                  label: '수집·오류·품질',
                  badge: s!.errors > 0 || failedSections.length > 0 ? `${s!.errors}건` : undefined,
                  warn: s!.errors > 0 || failedSections.length > 0,
                },
              ] satisfies { id: TabId; label: string; badge?: string; warn?: boolean }[]
            ).map(({ id, label, badge, warn }) => (
              <button
                type="button"
                key={id}
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
              >
                <span>{label}</span>
                {badge && <span className={`${styles.tabBadge} ${warn ? styles.tabBadgeWarn : ''}`}>{badge}</span>}
              </button>
            ))}
          </nav>

          <div key={tab} className={motion.fadeIn}>
            {tab === 'overview' && (
              <OverviewTab
                data={data}
                missingDays={missingDays}
                onNavigateTab={t => setTab(t)}
                onSelectTool={toolId => setSelectedTool(toolId)}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
            )}
            {tab === 'tools' && (
              <ToolsTab
                data={data}
                selectedTool={selectedTool}
                onSelectTool={toolId => setSelectedTool(toolId)}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
            )}
            {tab === 'ux' && (
              <UxSettingsTab
                data={data}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
            )}
            {tab === 'release' && (
              <ReleaseTab
                data={data}
                onSelectVersion={ver => {
                  state.setVersion(ver);
                  setTab('overview');
                }}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
            )}
            {tab === 'site' && (
              <SiteTab
                data={data}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
            )}
            {tab === 'quality' && (
              <HealthTab
                data={data}
                missingDays={missingDays}
                onRetrySection={sec => void state.retrySection(sec)}
                retrying={query.isFetching}
              />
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
            일별 활성 설치(DAU)는 한국 시간(KST) 자정마다 새로 생성되는 일회성 랜덤 식별자 기준입니다. v2 수집 판부터는 기기 안에서
            계산한 사용 간격·최근 7·28일 사용 일수·특정 경과일 여부만 하루 한 번 보내 고유 사용 기기·재방문·유지율·설치 기반을
            집계하며, 날짜 이력이나 영구 식별자는 보내지 않습니다.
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
          type="button"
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
          <AnimatedNumber value={value} format={formatNum} />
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
