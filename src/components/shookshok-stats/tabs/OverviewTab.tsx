'use client';

import { memo, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, Clock3, Layers3, ShieldCheck, TriangleAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useReducedMotion } from 'framer-motion';
import { SHOOKSHOK_TOOL_NAMES } from '@/lib/shookshok-stats/catalog';
import {
  periodLabel,
  toShookshokTrend,
  type OptionalSectionId,
  type ShookshokHourly,
  type ShookshokStatsData,
  type ShookshokTrendPoint,
  type TrendGranularity,
} from '@/lib/shookshok-stats/model';
import { AnimatedNumber } from '../../analytics-kit/AnimatedNumber';
import {
  Panel,
  SectionErrorState,
  ShookshokToolIcon,
  VersionStrip,
  formatBucketRange,
  formatDay,
  formatNum,
  formatShortDay,
  formatTime,
} from '../shared';
import { AudienceSection } from './AudienceSection';
import styles from '../ShookshokStats.module.css';

const chartTick = { fontSize: 13, fill: 'var(--ss-muted)' };

const DailyTrendChart = memo(function DailyTrendChart({
  points,
  metric,
  granularity,
}: {
  points: ShookshokTrendPoint[];
  metric: 'dau' | 'minutes' | 'sessions';
  granularity: TrendGranularity;
}) {
  const reduced = !!useReducedMotion();
  const weekly = granularity === 'week';
  const unit = metric === 'dau' ? '대' : metric === 'minutes' ? '분' : '회';
  const label = metric === 'dau' ? (weekly ? '주 평균 DAU' : 'DAU') : metric === 'minutes' ? '활동 분' : '사용 세션';
  const byDate = new Map(points.map(p => [p.date, p]));
  return (
    <div className={styles.chart} aria-label={`${weekly ? '주별' : '일별'} ${label} 추이`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 14, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--ss-line)" strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatShortDay}
            tick={chartTick}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
            dy={8}
            height={32}
          />
          <YAxis allowDecimals={false} tickFormatter={v => formatNum(Number(v))} tick={chartTick} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            labelFormatter={v => {
              const p = byDate.get(String(v));
              return weekly && p ? `${formatBucketRange(p)} · 주간(월요일 시작) · 한국 시간` : `${formatDay(String(v))} · 한국 시간`;
            }}
            formatter={value => [`${formatNum(Number(value))}${unit}`, label]}
            cursor={{ stroke: 'var(--ss-line)', strokeWidth: 1.5 }}
            contentStyle={{
              background: 'var(--ss-paper)',
              color: 'var(--ss-ink)',
              borderRadius: 10,
              border: '1px solid var(--ss-line)',
              fontSize: 13,
              padding: '8px 12px',
              boxShadow: 'var(--ct-shadow-popover)',
            }}
          />
          <Line
            type="linear"
            dataKey={metric}
            stroke="var(--ss-accent)"
            strokeWidth={2.5}
            dot={{ r: points.length > 60 ? 2 : 3.5, fill: 'var(--ss-paper)', strokeWidth: 2 }}
            activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--ss-accent)' }}
            connectNulls={false}
            isAnimationActive={!reduced}
            animationDuration={500}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

const HourlyPatternChart = memo(function HourlyPatternChart({
  hourly,
  metric,
}: {
  hourly: ShookshokHourly[];
  metric: 'minutes' | 'installDays' | 'sessions';
}) {
  const reduced = !!useReducedMotion();
  const unit = metric === 'minutes' ? '분' : metric === 'installDays' ? '설치·일' : '회';
  const label = metric === 'minutes' ? '활동 분' : metric === 'installDays' ? '활성 설치·일' : '세션';
  return (
    <div className={styles.chart} aria-label={`KST 시간대별 ${label} 분포`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={hourly} margin={{ top: 14, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--ss-line)" strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="hour"
            tickFormatter={h => `${h}시`}
            tick={chartTick}
            tickLine={false}
            axisLine={false}
            interval={2}
            dy={6}
            height={30}
          />
          <YAxis allowDecimals={false} tickFormatter={v => formatNum(Number(v))} tick={chartTick} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            labelFormatter={h => `KST ${String(h).padStart(2, '0')}:00 ~ ${String(h).padStart(2, '0')}:59`}
            formatter={value => [`${formatNum(Number(value))}${unit}`, label]}
            cursor={{ fill: 'var(--ss-soft)' }}
            contentStyle={{
              background: 'var(--ss-paper)',
              color: 'var(--ss-ink)',
              borderRadius: 10,
              border: '1px solid var(--ss-line)',
              fontSize: 13,
              padding: '8px 12px',
              boxShadow: 'var(--ct-shadow-popover)',
            }}
          />
          <Bar dataKey={metric} fill="var(--ss-accent)" radius={[5, 5, 0, 0]} isAnimationActive={!reduced} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
});

export function OverviewTab({
  data,
  missingDays,
  onNavigateTab,
  onSelectTool,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  missingDays: number;
  onNavigateTab: (tab: 'tools' | 'ux' | 'release' | 'quality') => void;
  onSelectTool: (toolId: string) => void;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const [chartView, setChartView] = useState<'auto' | 'hourly'>('auto');
  const [chartMetric, setChartMetric] = useState<'dau' | 'minutes' | 'sessions'>('dau');
  const [hourlyMetric, setHourlyMetric] = useState<'minutes' | 'sessions' | 'installDays'>('minutes');

  const isHourlyMode = data.days === 1 || chartView === 'hourly';
  const weekly = data.granularity === 'week';
  // 92일을 넘는 기간은 KST ISO 주(월요일 시작)로 묶어 그린다. 요약 지표는 늘 일 단위 daily로 계산된다.
  const trend = useMemo(() => toShookshokTrend(data.daily, data.granularity), [data.daily, data.granularity]);
  const today = data.daily.at(-1);
  const s = data.summary;
  const observed = s.events > 0;
  const maxToolMinutes = Math.max(1, ...data.tools.map(t => t.minutes));
  const peakHour = useMemo(
    () =>
      data.hourly.reduce(
        (best, h) => (h[hourlyMetric] > best[hourlyMetric] ? h : best),
        data.hourly[0] ?? { hour: 0, minutes: 0, sessions: 0, installDays: 0 },
      ),
    [data.hourly, hourlyMetric],
  );

  return (
    <>
      <div className={styles.overview}>
        <Panel
          title={isHourlyMode ? 'KST 시간대별 사용 패턴 (0~23시)' : weekly ? '주별 사용 추이' : '일별 사용 추이'}
          subtitle={
            isHourlyMode
              ? '학교 수업 교시·업무 시간대별 집중 구간을 확인합니다.'
              : chartMetric === 'dau'
                ? weekly
                  ? '주마다 DAU가 관측된 날의 평균 (KST, 월요일 시작 주)'
                  : '하루에 실제 활동이 있었던 설치 (KST DAU)'
                : chartMetric === 'minutes'
                  ? '도구 활동이 관측된 분의 합계'
                  : '새로 시작된 사용 세션 횟수'
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              {data.days !== 1 && (
                <div className={styles.smallTabs}>
                  <button type="button" aria-pressed={chartView === 'auto'} onClick={() => setChartView('auto')}>
                    {weekly ? '주별 추이' : '일별 추이'}
                  </button>
                  <button type="button" aria-pressed={chartView === 'hourly'} onClick={() => setChartView('hourly')}>
                    시간대별
                  </button>
                </div>
              )}
              {!isHourlyMode ? (
                <div className={styles.smallTabs}>
                  <button type="button" aria-pressed={chartMetric === 'dau'} onClick={() => setChartMetric('dau')}>
                    DAU
                  </button>
                  <button type="button" aria-pressed={chartMetric === 'minutes'} onClick={() => setChartMetric('minutes')}>
                    활동 분
                  </button>
                  <button type="button" aria-pressed={chartMetric === 'sessions'} onClick={() => setChartMetric('sessions')}>
                    세션
                  </button>
                </div>
              ) : (
                <div className={styles.smallTabs}>
                  <button type="button" aria-pressed={hourlyMetric === 'minutes'} onClick={() => setHourlyMetric('minutes')}>
                    활동 분
                  </button>
                  <button type="button" aria-pressed={hourlyMetric === 'sessions'} onClick={() => setHourlyMetric('sessions')}>
                    세션
                  </button>
                  <button
                    type="button"
                    aria-pressed={hourlyMetric === 'installDays'}
                    onClick={() => setHourlyMetric('installDays')}
                  >
                    설치·일
                  </button>
                </div>
              )}
            </div>
          }
        >
          {isHourlyMode && data.sections.hourly === 'error' ? (
            <SectionErrorState
              section="hourly"
              message={data.sectionErrors?.hourly?.message}
              onRetry={onRetrySection}
              retrying={retrying}
            />
          ) : isHourlyMode ? (
            <>
              <div className={styles.chartSummary}>
                <strong>
                  <AnimatedNumber value={peakHour[hourlyMetric]} format={formatNum} />
                  <small>
                    {hourlyMetric === 'minutes' ? '분' : hourlyMetric === 'sessions' ? '회' : '설치·일'} (최고 {peakHour.hour}시대)
                  </small>
                </strong>
                <span className={styles.liveChip}>KST 시간대 집계</span>
              </div>
              <HourlyPatternChart hourly={data.hourly} metric={hourlyMetric} />
              <div className={styles.chartFooter}>
                <span>
                  {data.days === 1
                    ? '오늘(1일) 조회에서는 자동으로 시간대별 분포를 표시합니다.'
                    : data.days === 'all'
                      ? `${periodLabel(data.days)} 기간(${data.dayCount}일) 합산 시간대 분포입니다.`
                      : `선택 기간(${data.dayCount}일) 합산 시간대 분포입니다.`}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className={styles.chartSummary}>
                <strong>
                  <AnimatedNumber
                    value={(chartMetric === 'dau' ? today?.dau : chartMetric === 'minutes' ? today?.minutes : today?.sessions) ?? null}
                    format={formatNum}
                  />
                  <small>{chartMetric === 'dau' ? '대' : chartMetric === 'minutes' ? '분' : '회'}</small>
                </strong>
                <span className={styles.liveChip}>오늘 · 집계 중</span>
              </div>
              <DailyTrendChart points={trend} metric={chartMetric} granularity={data.granularity} />
              <div className={styles.chartFooter}>
                <span>
                  {weekly
                    ? '기록 없는 주는 선을 연결하지 않습니다. 첫·마지막 주는 기간 안 날짜만 셉니다.'
                    : '기록 없는 날은 선을 연결하지 않습니다.'}
                </span>
                {missingDays > 0 && (
                  <button type="button" onClick={() => onNavigateTab('quality')}>
                    미관측 {missingDays}일 확인
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </>
          )}
        </Panel>

        <Panel title="12대 도구 사용 순위" subtitle="미관측 도구 포함 12종 전체 현황">
          <div className={styles.coverage}>
            <Layers3 size={15} />
            <span>
              관측된 도구군 <strong>{data.observedToolsCount} / 12종</strong>
            </span>
          </div>
          <div className={styles.rankList}>
            {data.tools.slice(0, 7).map((t, i) => (
              <button
                type="button"
                key={t.key}
                className={`${styles.rank} ${styles.rankButton}`}
                onClick={() => {
                  onSelectTool(t.key);
                  onNavigateTab('tools');
                }}
              >
                <span className={styles.rankIndex}>{i + 1}</span>
                <ShookshokToolIcon id={t.key} />
                <div className="min-w-0">
                  <div className={styles.rankName} title={SHOOKSHOK_TOOL_NAMES[t.key] ?? t.key}>
                    {SHOOKSHOK_TOOL_NAMES[t.key] ?? t.key}
                  </div>
                  <div className={styles.track}>
                    <div className={styles.fill} style={{ width: `${t.minutes > 0 ? Math.max(3, (t.minutes / maxToolMinutes) * 100) : 0}%` }} />
                  </div>
                </div>
                <div className={styles.rankValue}>
                  <strong>{t.minutes > 0 ? `${formatNum(t.minutes)}분` : '0분'}</strong>
                  <span>{t.minutes > 0 ? `${formatNum(t.installDays)}설치·일` : '미관측'}</span>
                </div>
              </button>
            ))}
          </div>
          <button type="button" className={styles.panelLink} onClick={() => onNavigateTab('tools')}>
            12대 도구 심층·퍼널 전체 보기
            <ArrowRight size={16} />
          </button>
        </Panel>
      </div>

      <div className={styles.bottom}>
        <Panel
          title="버전·채널 분포"
          subtitle="활동 분 기준 · 전체 버전 비중"
          right={
            <button type="button" className={styles.textButton} onClick={() => onNavigateTab('release')}>
              배포·채널 상세
              <ArrowRight size={14} />
            </button>
          }
        >
          <VersionStrip versions={data.versions} />
        </Panel>

        <Panel
          title="수집 상태 한눈에"
          subtitle="선택 기간 · 36종 이벤트 기준"
          right={
            <button type="button" className={styles.textButton} onClick={() => onNavigateTab('quality')}>
              수집·커버리지 점검
              <ArrowRight size={14} />
            </button>
          }
        >
          <div className={styles.healthRows}>
            <div className={styles.healthItem}>
              <div className={`${styles.healthIcon} ${observed && s.errors > 0 ? styles.healthWarn : ''}`}>
                {observed && s.errors > 0 ? <TriangleAlert size={19} /> : <ShieldCheck size={19} />}
              </div>
              <div>
                <strong>{observed ? `앱 오류 ${formatNum(s.errors)}건` : '오류 상태 미확인'}</strong>
                <small>
                  수신된 이벤트 종류 {data.eventCoverage.filter(e => e.observed).length} / {data.eventCoverage.length}종
                </small>
              </div>
            </div>
            <div className={styles.healthItem}>
              <div className={styles.healthIcon}>
                <Clock3 size={19} />
              </div>
              <div>
                <strong>{formatTime(s.lastEvent)}</strong>
                <small>선택 조건의 마지막 이벤트 발생</small>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <AudienceSection data={data} onRetrySection={onRetrySection} retrying={retrying} />

      <details className={styles.definitions}>
        <summary>
          <ChevronDown size={16} className={styles.chevron} />
          {weekly ? '주별 수치를 표로 보기 (KST, 월요일 시작 주)' : '일별 수치를 표로 보기'}
        </summary>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{weekly ? '주' : '날짜'}</th>
                <th>{weekly ? '주 평균 DAU' : 'DAU'}</th>
                <th>설치 기반</th>
                <th>활동 분</th>
                <th>세션</th>
                <th>앱 실행</th>
                <th>오류</th>
              </tr>
            </thead>
            <tbody>
              {trend.map(d => (
                <tr key={d.date}>
                  <td>{weekly ? formatBucketRange(d) : formatDay(d.date)}</td>
                  <td>{formatNum(d.dau)}</td>
                  <td>{formatNum(d.alive ?? null)}</td>
                  <td>{d.events ? formatNum(d.minutes) : <span className={styles.muted}>기록 없음</span>}</td>
                  <td>{formatNum(d.sessions)}</td>
                  <td>{formatNum(d.appStarted)}</td>
                  <td>{formatNum(d.errors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
