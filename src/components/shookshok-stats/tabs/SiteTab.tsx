'use client';

import { memo, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown, Download, Eye, Globe2, Info, MousePointerClick, Users, type LucideIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import {
  SHOOKSHOK_SITE_URL,
  formatSiteDevice,
  formatSiteDownloadTarget,
  formatSitePath,
  formatSitePlacement,
  formatSiteReferrer,
} from '@/lib/shookshok-stats/catalog';
import {
  comparePct,
  toShookshokSiteTrend,
  type OptionalSectionId,
  type ShookshokSiteRow,
  type ShookshokSiteTrendPoint,
  type ShookshokStatsData,
  type TrendGranularity,
} from '@/lib/shookshok-stats/model';
import { AnimatedNumber } from '../../analytics-kit/AnimatedNumber';
import { Empty, Panel, SectionErrorState, formatBucketRange, formatDay, formatNum, formatShortDay } from '../shared';
import styles from '../ShookshokStats.module.css';

const chartTick = { fontSize: 13, fill: 'var(--ss-muted)' };

type SiteMetric = 'pageviews' | 'visits' | 'downloadClicks';
const METRIC_LABEL: Record<SiteMetric, { label: string; unit: string }> = {
  pageviews: { label: '페이지 조회', unit: '회' },
  visits: { label: '방문', unit: '회' },
  downloadClicks: { label: '내려받기 클릭', unit: '회' },
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

const SiteTrendChart = memo(function SiteTrendChart({
  points,
  metric,
  granularity,
}: {
  points: ShookshokSiteTrendPoint[];
  metric: SiteMetric;
  granularity: TrendGranularity;
}) {
  const reduced = !!useReducedMotion();
  const weekly = granularity === 'week';
  const { label, unit } = METRIC_LABEL[metric];
  const byDate = new Map(points.map(p => [p.date, p]));
  return (
    <div className={styles.chart} aria-label={`${weekly ? '주별' : '일별'} 사이트 ${label} 추이`}>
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

function SiteKpi({
  label,
  icon: Icon,
  value,
  unit,
  footer,
  accent,
}: {
  label: string;
  icon: LucideIcon;
  value: number | null;
  unit: string;
  footer: string;
  accent?: boolean;
}) {
  return (
    <article className={styles.kpi}>
      <div className={styles.kpiLabel}>
        <span className={`${styles.kpiIcon} ${accent ? styles.kpiIconAccent : ''}`}>
          <Icon size={16} />
        </span>
        {label}
      </div>
      <div className={styles.kpiValue}>
        <strong className={accent ? styles.accent : ''}>
          <AnimatedNumber value={value} format={formatNum} />
        </strong>
        <span>{value === null ? '' : unit}</span>
      </div>
      <p className={styles.kpiFooter}>{footer}</p>
    </article>
  );
}

function SiteRowsTable({
  rows,
  head,
  format,
  countLabel,
  empty,
}: {
  rows: ShookshokSiteRow[];
  head: string;
  format: (key: string) => string;
  countLabel: string;
  empty: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{head}</th>
            <th>{countLabel}</th>
            <th>방문</th>
            <th>비중</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const label = format(r.key);
            return (
              <tr key={r.key}>
                <td>
                  <strong title={r.key}>{label}</strong>
                  {label !== r.key && <div className={styles.muted}>{r.key}</div>}
                </td>
                <td>{formatNum(r.count)}</td>
                <td>{formatNum(r.visits)}</td>
                <td>{pct(r.count, total) === null ? '—' : `${pct(r.count, total)}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SiteTab({
  data,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const [metric, setMetric] = useState<SiteMetric>('pageviews');
  const site = data.site;
  const siteDaily = site?.daily;
  const weekly = data.granularity === 'week';
  // 92일을 넘는 기간은 KST ISO 주(월요일 시작)로 묶는다. 요약 지표는 그대로다.
  const trend = useMemo(() => (siteDaily ? toShookshokSiteTrend(siteDaily, data.granularity) : []), [siteDaily, data.granularity]);

  if (!site || data.sections.site === 'error') {
    return (
      <Panel title="안내 사이트 유입" subtitle={SHOOKSHOK_SITE_URL}>
        <SectionErrorState section="site" message={data.sectionErrors?.site?.message} onRetry={onRetrySection} retrying={retrying} />
      </Panel>
    );
  }

  const observed = site.pageviews > 0 || site.downloadClicks > 0;
  // 전체 기간은 이전 기간이 없어 prevPageviews가 null → 증감을 표시하지 않는다(0%로 만들지 않는다).
  const change = comparePct(site.pageviews, site.prevPageviews);
  const conversion = pct(site.downloadVisits, site.visits);
  const today = site.daily.at(-1);
  const todayValue = today ? today[metric] : null;

  return (
    <>
      <div className={styles.alert} role="note">
        <div className={styles.alertLead}>
          <Info size={18} />
          <div>
            <strong>
              <a href={SHOOKSHOK_SITE_URL} target="_blank" rel="noreferrer">
                shookshok.link
              </a>{' '}
              방문 지표입니다. 앱 필터(버전·채널·OS·Arch)는 적용되지 않습니다.
            </strong>
            <br />
            {site.firstObservedDay
              ? `이 기간 첫 수집일: ${formatDay(site.firstObservedDay)} · 수집 시작 전 날짜는 '기록 없음'으로 둡니다.`
              : '이 기간에는 아직 수집된 방문이 없습니다. 사이트 수집이 시작된 뒤부터 쌓입니다.'}
          </div>
        </div>
      </div>

      <div className={styles.kpis}>
        <SiteKpi
          label="페이지 조회"
          icon={Eye}
          value={observed ? site.pageviews : null}
          unit="회"
          footer={change === null ? `관측 ${site.observedDays}일` : `이전 기간 대비 ${change > 0 ? '+' : ''}${change}%`}
          accent
        />
        <SiteKpi
          label="방문"
          icon={Users}
          value={observed ? site.visits : null}
          unit="회"
          footer={site.visits > 0 ? `방문당 ${formatNum(Math.round((site.pageviews / site.visits) * 10) / 10)}페이지` : '브라우저 탭 기준'}
        />
        <SiteKpi
          label="내려받기 클릭"
          icon={Download}
          value={observed ? site.downloadClicks : null}
          unit="회"
          footer={`클릭한 방문 ${formatNum(site.downloadVisits)}회`}
        />
        <SiteKpi
          label="방문 → 내려받기 클릭"
          icon={MousePointerClick}
          value={observed ? conversion : null}
          unit="%"
          footer="내려받기 단추를 한 번 이상 누른 방문 비율"
        />
      </div>

      <div className={styles.overview}>
        <Panel
          title={weekly ? '주별 사이트 유입' : '일별 사이트 유입'}
          subtitle={
            weekly
              ? '한국 시간, 월요일 시작 주 · 주 값은 일별 값의 합 · 기록 없는 주는 선을 잇지 않습니다.'
              : '한국 시간 기준 · 기록 없는 날은 선을 잇지 않습니다.'
          }
          right={
            <div className={styles.smallTabs}>
              {(Object.keys(METRIC_LABEL) as SiteMetric[]).map(m => (
                <button type="button" key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>
                  {METRIC_LABEL[m].label}
                </button>
              ))}
            </div>
          }
        >
          <div className={styles.chartSummary}>
            <strong>
              <AnimatedNumber value={todayValue} format={formatNum} />
              <small>{METRIC_LABEL[metric].unit}</small>
            </strong>
            <span className={styles.liveChip}>오늘 · 집계 중</span>
          </div>
          <SiteTrendChart points={trend} metric={metric} granularity={data.granularity} />
        </Panel>

        <Panel title="많이 본 페이지" subtitle="페이지 조회 순">
          <SiteRowsTable rows={site.pages} head="페이지" format={formatSitePath} countLabel="조회" empty="조회된 페이지가 없습니다." />
        </Panel>
      </div>

      <div className={styles.twoColumns}>
        <Panel title="유입 경로" subtitle="이전 페이지의 사이트 주소(경로는 모으지 않음)">
          <SiteRowsTable
            rows={site.referrers}
            head="유입 경로"
            format={formatSiteReferrer}
            countLabel="조회"
            empty="관측된 유입 경로가 없습니다."
          />
        </Panel>

        <Panel title="내려받기 단추" subtitle="어떤 설치본을, 어디서 눌렀는지">
          <SiteRowsTable
            rows={site.downloadTargets}
            head="설치본"
            format={formatSiteDownloadTarget}
            countLabel="클릭"
            empty="내려받기 클릭이 없습니다."
          />
          {site.downloadPlacements.length > 0 && (
            <div className="mt-3">
              <SiteRowsTable
                rows={site.downloadPlacements}
                head="누른 위치"
                format={formatSitePlacement}
                countLabel="클릭"
                empty=""
              />
            </div>
          )}
        </Panel>

        <Panel title="기기" subtitle="브라우저 정보(UA)·터치 지원으로 나눈 대략적인 구분">
          <SiteRowsTable rows={site.devices} head="기기" format={formatSiteDevice} countLabel="조회" empty="관측된 기기 정보가 없습니다." />
        </Panel>

        <Panel title="캠페인 (utm)" subtitle="utm_source · utm_medium · utm_campaign이 붙은 주소로 들어온 조회">
          {site.campaigns.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>출처</th>
                    <th>매체</th>
                    <th>캠페인</th>
                    <th>조회</th>
                    <th>방문</th>
                  </tr>
                </thead>
                <tbody>
                  {site.campaigns.map(c => (
                    <tr key={`${c.source}|${c.medium}|${c.campaign}`}>
                      <td>
                        <strong>{c.source}</strong>
                      </td>
                      <td>{c.medium || '—'}</td>
                      <td>{c.campaign || '—'}</td>
                      <td>{formatNum(c.count)}</td>
                      <td>{formatNum(c.visits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>utm 값이 붙은 방문이 없습니다.</Empty>
          )}
        </Panel>
      </div>

      <details className={styles.definitions}>
        <summary>
          <ChevronDown size={16} className={styles.chevron} />
          {weekly ? '주별 사이트 수치를 표로 보기 (KST, 월요일 시작 주)' : '일별 사이트 수치를 표로 보기'}
        </summary>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{weekly ? '주' : '날짜'}</th>
                <th>페이지 조회</th>
                <th>방문</th>
                <th>내려받기 클릭</th>
                <th>클릭한 방문</th>
              </tr>
            </thead>
            <tbody>
              {trend.map(d => (
                <tr key={d.date}>
                  <td>{weekly ? formatBucketRange(d) : formatDay(d.date)}</td>
                  <td>{d.pageviews === null ? <span className={styles.muted}>기록 없음</span> : formatNum(d.pageviews)}</td>
                  <td>{formatNum(d.visits)}</td>
                  <td>{formatNum(d.downloadClicks)}</td>
                  <td>{formatNum(d.downloadVisits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className={styles.definitions}>
        <summary>
          <Globe2 size={15} />
          사이트 집계 기준
        </summary>
        <p>
          페이지 조회는 사이트의 각 페이지가 열린 횟수, 방문은 브라우저 탭마다 새로 만들고 탭을 닫으면 사라지는 임시 ID의 고유
          수입니다. 쿠키·IP·기기 식별자는 쓰지 않으며, 같은 사람이 다른 탭이나 다른 날 다시 오면 새 방문으로 셉니다.
        </p>
        <p>
          검색 로봇·자동화 브라우저와 추적 거부(DNT·GPC)를 켠 브라우저는 보내지 않으므로 실제 접속 수보다 적게 나올 수
          있습니다. 이전 기간 비교는 같은 경과 시점까지만 비교합니다.
          <a className={styles.textButton} href={`${SHOOKSHOK_SITE_URL}/privacy/`} target="_blank" rel="noreferrer">
            개인정보 처리방침
            <ArrowUpRight size={14} />
          </a>
        </p>
      </details>
    </>
  );
}
