'use client';

import { memo, useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, Download, Eye, Info, MousePointerClick, PackageCheck, Users } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import { TIDY_SITE_URL, type SiteDaily, type SiteDimension, type SiteRow, type StatsData } from '@/lib/tidy-stats/model';
import { Delta, Empty, Kpi, Panel } from './parts';
import styles from './TidyStatsDashboard.module.css';

const RELEASES_URL = 'https://github.com/djqanrudgns12/Tidy-Task-Local/releases';
const n = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('ko-KR');
const day = (value: string) => new Date(`${value}T00:00:00+09:00`).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
const shortDay = (value: string) => { const [, m, d] = String(value).split('-'); return `${Number(m)}/${Number(d)}`; };
const dateTime = (value: string) => new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const pct = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 1000) / 10 : null;
const change = (now: number, before: number) => before > 0 ? Math.round((now - before) / before * 100) : null;
const chartTick = { fontSize: 13, fill: 'var(--ts-muted)' };

const PAGE_NAMES: Record<string, string> = {
  '/': '홈', '/features/': '기능 소개', '/guides/': '사용 안내', '/guides/memo-dday/': '안내 · 메모와 D-Day',
  '/guides/classroom-toolkit/': '안내 · 교실 도구', '/guides/install-update/': '안내 · 설치와 업데이트',
  '/guides/troubleshooting/': '안내 · 문제 해결', '/guides/class-timer/': '안내 · 수업 타이머', '/guides/random-picker/': '안내 · 발표자 뽑기',
  '/guides/seating-chart/': '안내 · 자리 배치', '/guides/class-vote/': '안내 · 학급 투표', '/privacy/': '개인정보 처리방침', '/404': '없는 주소(404)', other: '기타 주소',
};
const REFERRER_NAMES: Record<string, string> = { direct: '직접 방문·북마크·앱', internal: '홈페이지 안에서 이동', other: '기타' };
const DEVICE_NAMES: Record<string, string> = { desktop: '컴퓨터', mobile: '휴대폰', tablet: '태블릿', unknown: '알 수 없음' };
const TARGET_NAMES: Record<string, string> = { 'win-exe': 'Windows 설치 파일(.exe)', releases: 'GitHub 릴리스 목록', 'win-store': 'Microsoft Store', unknown: '분류 없음' };
const PLACEMENT_NAMES: Record<string, string> = {
  nav: '상단 메뉴', film: '소개 영상', hero: '첫 화면', install: '설치 장', finale: '마지막 안내', guide: '설치 안내 페이지',
  body: '본문', footer: '바닥글', other: '기타',
};
const DIMENSION_NAMES: Record<SiteDimension, string> = {
  page: '페이지', ref: '유입 경로', utm: '캠페인', dev: '기기', dl: '내려받기 대상', dlp: '단추 위치', rel: '내려받은 버전',
};
const named = (names: Record<string, string>) => (key: string) => names[key] ?? key;

type Metric = 'pageviews' | 'visits' | 'downloadClicks';
const METRICS: [Metric, string][] = [['pageviews', '페이지 조회'], ['visits', '방문'], ['downloadClicks', '내려받기 누름']];

const SiteChart = memo(function SiteChart({ daily, metric }: { daily: SiteDaily[]; metric: Metric }) {
  const reduced = !!useReducedMotion();
  const label = METRICS.find(([id]) => id === metric)![1];
  return <div className={styles.chart} aria-label={`일별 홈페이지 ${label} 추이`}>
    <ResponsiveContainer width="100%" height="100%"><LineChart data={daily} margin={{ top: 16, right: 12, bottom: 4, left: 0 }}>
      <CartesianGrid stroke="var(--ts-line)" strokeDasharray="3 4" vertical={false} />
      <XAxis dataKey="date" tickFormatter={shortDay} tick={chartTick} tickLine={false} axisLine={false} minTickGap={24} dy={8} height={32} />
      <YAxis allowDecimals={false} tickFormatter={v => n(Number(v))} tick={chartTick} tickLine={false} axisLine={false} width={44} />
      <Tooltip labelFormatter={v => `${day(String(v))} · 한국 시간`} formatter={value => [`${n(Number(value))}회`, label]} cursor={{ stroke: 'var(--ts-line)', strokeWidth: 1.5 }}
        contentStyle={{ background: 'var(--ts-paper)', color: 'var(--ts-ink)', borderRadius: 10, border: '1px solid var(--ts-line)', fontSize: 13, padding: '8px 12px', boxShadow: 'var(--ct-shadow-popover)' }}
        labelStyle={{ color: 'var(--ts-sub)', marginBottom: 2 }} itemStyle={{ color: 'var(--ts-ink)', fontWeight: 600, padding: 0 }} />
      <Line type="linear" dataKey={metric} stroke="var(--ts-chart)" strokeWidth={2.5} dot={{ r: daily.length > 60 ? 2 : 3.5, fill: 'var(--ts-paper)', strokeWidth: 2 }}
        activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--ts-chart)' }} connectNulls={false} isAnimationActive={!reduced} animationDuration={550} animationEasing="ease-out" />
    </LineChart></ResponsiveContainer>
  </div>;
});

function RowsTable({ rows, head, format, countLabel, truncated, empty }: {
  rows: SiteRow[]; head: string; format: (key: string) => string; countLabel: string; truncated: boolean; empty: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return <>
    <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>{head}</th><th>{countLabel}</th><th>방문</th>{!truncated && <th>비중</th>}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.key}><td className="break-all" title={r.key}>{format(r.key)}</td><td>{n(r.count)}회</td><td>{n(r.visits)}회</td>{!truncated && <td>{pct(r.count, total)}%</td>}</tr>)}</tbody></table></div>
    {truncated && <p className={styles.definitions}>항목이 많아 상위 {rows.length}개만 표시합니다. 비중은 전체를 알 수 없어 계산하지 않습니다.</p>}
  </>;
}

export function SiteTab({ data }: { data: StatsData }) {
  const site = data.site;
  const [metric, setMetric] = useState<Metric>('pageviews');
  const truncated = useMemo(() => new Set(site?.truncated ?? []), [site]);
  const viewChange = site ? change(site.pageviews, site.previousPageviews) : null;
  const visitRate = site ? pct(site.downloadVisits, site.visits) : null;
  const missingDays = site ? site.daily.filter(d => d.pageviews === null).length : 0;

  return <>
    {!site && <div role="alert" className={styles.alert}><AlertCircle size={18} /><div><strong>홈페이지 유입 통계를 불러오지 못했습니다.</strong><br />{data.siteError ?? '잠시 후 다시 확인합니다.'} 앱 사용 통계는 정상입니다. 값을 0으로 바꾸지 않습니다.</div></div>}
    {site && <>
      <div className={styles.kpis}>
        <Kpi label="페이지 조회" icon={Eye} value={site.pageviews} unit="회" accent help="홈페이지의 페이지가 열린 횟수입니다. 같은 사람이 여러 페이지를 보거나 새로 고치면 그만큼 셉니다. 검색 로봇·자동화 브라우저·추적 거부(DNT·GPC) 브라우저는 세지 않습니다."
          footer={viewChange === null ? `이전 동일 경과 기간 ${n(site.previousPageviews)}회` : <><Delta value={viewChange} />이전 동일 경과 기간 대비</>} />
        <Kpi label="방문" icon={Users} value={site.visits} unit="회" help="브라우저 탭마다 새로 만드는 임시 ID의 고유 수입니다. 탭을 닫았다 다시 오면 새 방문입니다. 사람 수와 다르고, 일별 방문을 더한 값은 기간 방문과 다릅니다."
          footer={`이전 동일 경과 기간 ${n(site.previousVisits)}회`} />
        <Kpi label="내려받기 단추 누름" icon={MousePointerClick} value={site.downloadClicks} unit="회" help="설치 파일·릴리스 목록으로 가는 단추를 누른 횟수입니다. 내려받기가 끝났는지는 알 수 없습니다. 실제 파일 내려받기는 아래 GitHub 누적 수를 보세요."
          footer={`누른 방문 ${n(site.downloadVisits)}회`} />
        <Kpi label="방문 → 내려받기" icon={Download} value={visitRate} unit="%" help="내려받기 단추를 한 번 이상 누른 방문 ÷ 전체 방문입니다. 방문이 없으면 계산하지 않습니다."
          footer="단추를 누른 방문의 비율" />
      </div>

      <div className={styles.overview}>
        <Panel title="일별 홈페이지 추이" subtitle="한국 날짜 기준 · 기록 없는 날은 선을 잇지 않습니다" right={<div className={styles.smallTabs}>
          {METRICS.map(([id, label]) => <button key={id} aria-pressed={metric === id} onClick={() => setMetric(id)}>{label}</button>)}</div>}>
          <SiteChart daily={site.daily} metric={metric} />
          <div className={styles.chartFooter}><span>{site.firstObservedDay ? `첫 기록 ${day(site.firstObservedDay)} · 기록 없는 날 ${missingDays}일` : '선택 기간에 홈페이지 기록이 없습니다.'}</span></div>
        </Panel>
        <Panel title="많이 본 페이지" subtitle="페이지 조회 순">
          <RowsTable rows={site.pages} head="페이지" format={named(PAGE_NAMES)} countLabel="조회" truncated={truncated.has('page')} empty="페이지 조회 기록이 없습니다." />
        </Panel>
      </div>

      <div className={styles.twoColumns}>
        <Panel title="유입 경로" subtitle="이전 페이지의 주소 중 호스트 이름만 집계합니다">
          <RowsTable rows={site.referrers} head="들어온 곳" format={named(REFERRER_NAMES)} countLabel="조회" truncated={truncated.has('ref')} empty="유입 경로 기록이 없습니다." />
        </Panel>
        <Panel title="내려받기 단추" subtitle="어떤 단추를 어디에서 눌렀는지">
          <RowsTable rows={site.downloadTargets} head="대상" format={named(TARGET_NAMES)} countLabel="누름" truncated={truncated.has('dl')} empty="내려받기 단추를 누른 기록이 없습니다." />
          {site.downloadPlacements.length > 0 && <RowsTable rows={site.downloadPlacements} head="단추 위치" format={named(PLACEMENT_NAMES)} countLabel="누름" truncated={truncated.has('dlp')} empty="" />}
          {site.downloadReleases.length > 0 && <RowsTable rows={site.downloadReleases} head="누를 때 연결된 버전" format={k => k === 'unknown' ? '버전 정보 없음' : `v${k}`} countLabel="누름" truncated={truncated.has('rel')} empty="" />}
        </Panel>
      </div>

      <div className={styles.twoColumns}>
        <Panel title="기기" subtitle="브라우저 종류로 나눈 기기 구분">
          <RowsTable rows={site.devices} head="기기" format={named(DEVICE_NAMES)} countLabel="조회" truncated={truncated.has('dev')} empty="기기 기록이 없습니다." />
        </Panel>
        <Panel title="캠페인(utm)" subtitle="주소에 utm_source를 붙여 공유한 경우만">
          {site.campaigns.length ? <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>출처 · 매체 · 캠페인</th><th>조회</th><th>방문</th></tr></thead>
            <tbody>{site.campaigns.map(c => <tr key={`${c.source}|${c.medium}|${c.campaign}`}><td className="break-all">{[c.source, c.medium || '—', c.campaign || '—'].join(' · ')}</td><td>{n(c.count)}회</td><td>{n(c.visits)}회</td></tr>)}</tbody></table></div>
            : <Empty>utm 값이 붙은 방문이 없습니다.</Empty>}
          {truncated.has('utm') && <p className={styles.definitions}>항목이 많아 상위 {site.campaigns.length}개만 표시합니다.</p>}
        </Panel>
      </div>
      {site.truncated.length > 0 && <p className={styles.definitions}>표시 상한을 넘은 분류: {site.truncated.map(k => DIMENSION_NAMES[k]).join(', ')}. 합계 지표(조회·방문·누름)는 잘리지 않습니다.</p>}
    </>}

    <Panel title="설치 파일 내려받기 (GitHub 누적)" subtitle="기간·버전 필터와 무관한 전체 누적값입니다" right={<a className={styles.textButton} href={RELEASES_URL} target="_blank" rel="noreferrer">릴리스 보기<ArrowUpRight size={14} /></a>}>
      {data.releasesError && <div className={styles.coverage}><Info size={15} /><span>{data.releasesError}</span></div>}
      {data.releases ? <>
        <div className={styles.chartSummary}><strong>{n(data.releases.total)}<small>회</small></strong><span className={styles.liveChip}><PackageCheck size={14} /> {dateTime(data.releases.fetchedAt)} 확인</span></div>
        <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>버전</th><th>게시일</th><th>설치 파일 내려받기</th></tr></thead>
          <tbody>{data.releases.releases.map(r => <tr key={r.tag}><td><strong>{r.tag}</strong>{r.prerelease && <em className={styles.tag}>시험판</em>}</td><td>{r.publishedAt ? day(new Date(new Date(r.publishedAt).getTime() + 9 * 3600_000).toISOString().slice(0, 10)) : '—'}</td><td>{r.assets ? `${n(r.downloads)}회` : <span className={styles.muted}>설치 파일 없음</span>}</td></tr>)}</tbody></table></div>
      </> : !data.releasesError && <Empty>GitHub 내려받기 수를 확인하고 있습니다.</Empty>}
      <details className={styles.definitions}><summary><Info size={15} />이 숫자는 이렇게 읽습니다.</summary>
        <p>GitHub가 설치 파일(.exe)마다 세는 누적 내려받기 횟수입니다. 홈페이지 단추뿐 아니라 GitHub에서 직접 받은 경우와 <strong>앱 안 [지금 업데이트]로 받은 업데이트</strong>도 함께 셉니다. 그래서 새로 설치한 사람 수보다 크고, 같은 사람이 여러 번 받으면 그만큼 셉니다.</p>
        <p>날짜별 기록이 없어 선택한 기간으로 나눌 수 없습니다. 업데이트 확인용 latest.json은 세지 않습니다. Microsoft Store 설치는 포함되지 않습니다.</p>
      </details>
    </Panel>

    <details className={styles.definitions}><summary><Info size={15} />홈페이지 통계의 수집 범위</summary>
      <p>대상: 공식 홈페이지 <a className={styles.sourceLink} href={TIDY_SITE_URL} target="_blank" rel="noreferrer">{TIDY_SITE_URL.replace('https://', '')}</a>의 페이지 조회(<code>site_pageview</code>)와 내려받기 단추 누름(<code>site_download_click</code>). 브라우저 체험판(/demo/) 안의 조작은 세지 않습니다.</p>
      <p>쿠키·localStorage를 쓰지 않고, 탭을 닫으면 사라지는 임시 ID 하나로 방문을 구분합니다. IP는 0.0.0.0으로 덮어쓰고 위치 추정·사용자 프로필을 끕니다. 검색 로봇·자동화 브라우저·추적 거부(DNT·GPC) 브라우저는 세지 않으므로 실제 방문보다 적게 나올 수 있습니다.</p>
      <p>앱 사용 지표에는 홈페이지 이벤트를 섞지 않습니다. 버전 필터는 홈페이지 지표에 적용되지 않습니다. 운영 환경·한국 날짜·내부/테스트 계정 제외 조건은 앱 지표와 같습니다.</p>
    </details>
  </>;
}
