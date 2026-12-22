'use client';

import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Download, Eye, Info, MousePointerClick, PackageCheck, TriangleAlert, Users } from 'lucide-react';
import { SITE_KNOWN_GAP, SITE_START_KST, TIDY_SITE_URL, comparePct, siteCollection, toTrend, type SiteDimension, type SiteRow, type StatsData } from '@/lib/tidy-stats/model';
import { Delta, Empty, Kpi, Panel, SectionProblem, type RetrySection } from './parts';
import { TrendChart } from './TrendChart';
import { DEVICE_NAMES, PAGE_NAMES, PLACEMENT_NAMES, REFERRER_NAMES, TARGET_NAMES, day, n, named, pct, time, weekdayOf } from './format';
import styles from './TidyStatsDashboard.module.css';

const RELEASES_URL = 'https://github.com/djqanrudgns12/Tidy-Task-Local/releases';
const DIMENSION_NAMES: Record<SiteDimension, string> = {
  page: '페이지', ref: '유입 경로', utm: '캠페인', dev: '기기', dl: '내려받기 대상', dlp: '단추 위치', rel: '내려받은 버전',
};
type Metric = 'pageviews' | 'visits' | 'downloadClicks';
const METRICS: [Metric, string][] = [['pageviews', '페이지 조회'], ['visits', '방문'], ['downloadClicks', '내려받기 누름']];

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

export function SiteTab({ data, ...retry }: { data: StatsData } & RetrySection) {
  const site = data.site;
  const [metric, setMetric] = useState<Metric>('pageviews');
  const truncated = useMemo(() => new Set(site?.truncated ?? []), [site]);
  const viewChange = site ? comparePct(site.pageviews, site.previousPageviews) : null;
  const visitRate = site ? pct(site.downloadVisits, site.visits) : null;
  // 시행일 전은 수집하지 않던 때라 '기록 없는 날'로 세지 않는다.
  const siteDays = useMemo(() => site?.daily.filter(d => d.date >= SITE_START_KST) ?? [], [site]);
  const missingDays = siteDays.filter(d => d.pageviews === null).length;
  const trend = useMemo(() => site ? toTrend(site.daily, data.granularity, ['pageviews', 'visits', 'downloadClicks'] as const) : [], [site, data.granularity]);
  const firstSeen = useMemo(() => new Map(data.daily.map(d => [d.date, d.firstSeen])), [data.daily]);
  const today = site?.daily.at(-1);
  const noCompare = data.days === 'all' ? '전체 기간 합계' : '이전 기간 기록이 온전하지 않아 비교 안 함';
  const collection = site ? siteCollection(site, data.calculatedAt) : null;
  const gap = siteDays.some(d => d.date >= SITE_KNOWN_GAP.from && d.date <= SITE_KNOWN_GAP.to);

  return <>
    {!site && <SectionProblem data={data} section="site" {...retry} />}
    {site && <>
      {collection === 'stopped' && <div role="alert" className={styles.alert}><TriangleAlert size={18} /><div><strong>홈페이지 수집이 멈췄을 수 있습니다.</strong><br />{site.lastEvent ? `마지막 기록은 ${time(site.lastEvent)}이고,` : `${day(SITE_START_KST)}부터 받은 기록이 없고,`} 최근 48시간 동안 한 건도 오지 않았습니다. 방문이 정말 없었는지, 홈페이지 배포의 통계 토큰이 맞는지 확인해 주세요.</div></div>}
      {collection === 'waiting' && <div className={styles.alert}><Info size={18} /><div><strong>아직 홈페이지 기록이 없습니다.</strong><br />{day(SITE_START_KST)}에 수집을 시작했습니다. 첫 방문이 들어오면 표시됩니다.</div></div>}
      {gap && <p className={styles.scopeNote}><Info size={15} />{day(SITE_KNOWN_GAP.from)}~{day(SITE_KNOWN_GAP.to)}은 {SITE_KNOWN_GAP.reason} 이 이틀의 적은 수나 빈칸은 방문이 없었다는 뜻이 아닙니다.</p>}
      <div className={styles.strip} aria-label="오늘 홈페이지">
        <span><CalendarDays size={15} />오늘</span>
        <span>조회 <strong>{n(today?.pageviews)}</strong></span><span>방문 <strong>{n(today?.visits)}</strong></span>
        <span>설치 파일(.exe) <strong>{n(today?.exeClicks)}</strong></span><span>Microsoft Store <strong>{n(today?.storeClicks)}</strong></span><span>릴리스 목록·기타 <strong>{n(today?.otherClicks)}</strong></span>
        <span>새로 관측된 설치 <strong>{n(today ? firstSeen.get(today.date) : null)}</strong></span>
      </div>
      <div className={styles.kpis}>
        <Kpi label="페이지 조회" icon={Eye} value={site.pageviews} unit="회" accent help="홈페이지의 페이지가 열린 횟수입니다. 같은 사람이 여러 페이지를 보거나 새로 고치면 그만큼 셉니다. 검색 로봇·자동화 브라우저·추적 거부(DNT·GPC) 브라우저는 세지 않습니다."
          footer={site.previousPageviews === null ? noCompare : viewChange === null ? `이전 동일 경과 기간 ${n(site.previousPageviews)}회` : <><Delta value={viewChange} />이전 동일 경과 기간 대비</>} />
        <Kpi label="방문" icon={Users} value={site.visits} unit="회" help="브라우저 탭마다 새로 만드는 임시 ID의 고유 수입니다. 탭을 닫았다 다시 오면 새 방문입니다. 사람 수와 다르고, 일별 방문을 더한 값은 기간 방문과 다릅니다."
          footer={site.previousVisits === null ? noCompare : `이전 동일 경과 기간 ${n(site.previousVisits)}회`} />
        <Kpi label="내려받기 단추 누름" icon={MousePointerClick} value={site.downloadClicks} unit="회" help="설치 파일·릴리스 목록으로 가는 단추를 누른 횟수입니다. 내려받기가 끝났는지는 알 수 없습니다. 실제 파일 내려받기는 아래 GitHub 누적 수를 보세요."
          footer={`누른 방문 ${n(site.downloadVisits)}회`} />
        <Kpi label="방문 → 내려받기" icon={Download} value={visitRate} unit="%" help="내려받기 단추를 한 번 이상 누른 방문 ÷ 전체 방문입니다. 방문이 없으면 계산하지 않습니다."
          footer="단추를 누른 방문의 비율" />
      </div>

      <div className={styles.overview}>
        <Panel title={data.granularity === 'week' ? '주별 홈페이지 추이' : '일별 홈페이지 추이'} subtitle={data.granularity === 'week' ? '월요일에 시작하는 주의 합계 · 기록 없는 주는 선을 잇지 않습니다' : '한국 날짜 기준 · 기록 없는 날은 선을 잇지 않습니다'} right={<div className={styles.smallTabs}>
          {METRICS.map(([id, label]) => <button key={id} aria-pressed={metric === id} onClick={() => setMetric(id)}>{label}</button>)}</div>}>
          <TrendChart points={trend} metric={metric} label={METRICS.find(([id]) => id === metric)![1]} unit="회" />
          <div className={styles.chartFooter}><span>{site.firstObservedDay ? `첫 기록 ${day(site.firstObservedDay)} · 기록 없는 날 ${missingDays}일` : '선택 기간에 홈페이지 기록이 없습니다.'}</span></div>
        </Panel>
        <Panel title="많이 본 페이지" subtitle="페이지 조회 순">
          <RowsTable rows={site.pages} head="페이지" format={named(PAGE_NAMES)} countLabel="조회" truncated={truncated.has('page')} empty="페이지 조회 기록이 없습니다." />
        </Panel>
      </div>

      <Panel title="날짜별 방문과 내려받기" subtitle="내려받기 단추를 종류별로 나눈 누름 횟수 · 최근 날짜부터">
        {siteDays.length ? <div className={`${styles.tableWrap} ${styles.tableScroll}`}><table className={styles.table}><thead><tr><th>날짜</th><th>조회</th><th>방문</th><th>설치 파일(.exe)</th><th>Microsoft Store</th><th>릴리스 목록·기타</th><th>누름 합계</th><th>새로 관측된 설치</th></tr></thead>
          <tbody>{[...siteDays].reverse().map(d => <tr key={d.date}><td className="whitespace-nowrap">{day(d.date)} ({weekdayOf(d.date)}){d.date === data.through && <em className={styles.tag}>집계 중</em>}</td>
            {d.pageviews === null ? <td colSpan={6} className={styles.muted}>홈페이지 기록 없음</td> : <><td>{n(d.pageviews)}</td><td>{n(d.visits)}</td><td>{n(d.exeClicks)}</td><td>{n(d.storeClicks)}</td><td>{n(d.otherClicks)}</td><td><strong>{n(d.downloadClicks)}</strong></td></>}
            <td>{n(firstSeen.get(d.date))}</td></tr>)}</tbody></table></div> : <Empty>선택한 기간은 홈페이지 통계를 시작하기 전입니다.</Empty>}
        <p className={styles.footnote}>누름은 단추를 누른 횟수라 내려받기가 끝났는지는 알 수 없습니다. &lsquo;새로 관측된 설치&rsquo;는 앱에서 온 값이라 홈페이지 누름과 1:1로 맞지 않습니다{data.version !== 'all' && `(선택한 v${data.version} 기준)`}. 홈페이지 기록은 {day(SITE_START_KST)}부터 있습니다.</p>
      </Panel>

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
        <div className={styles.chartSummary}><strong>{n(data.releases.total)}<small>회</small></strong><span className={styles.liveChip}><PackageCheck size={14} /> {time(data.releases.fetchedAt)} 확인</span></div>
        <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>버전</th><th>게시일</th><th>설치 파일 내려받기</th></tr></thead>
          <tbody>{data.releases.releases.map(r => <tr key={r.tag}><td><strong>{r.tag}</strong>{r.prerelease && <em className={styles.tag}>시험판</em>}</td><td>{r.publishedAt ? day(r.publishedAt) : '—'}</td><td>{r.assets ? `${n(r.downloads)}회` : <span className={styles.muted}>설치 파일 없음</span>}</td></tr>)}</tbody></table></div>
      </> : !data.releasesError && <Empty>GitHub 내려받기 수를 확인하고 있습니다.</Empty>}
      <details className={styles.definitions}><summary><Info size={15} />이 숫자는 이렇게 읽습니다.</summary>
        <p>GitHub가 설치 파일(.exe)마다 세는 누적 내려받기 횟수입니다. 홈페이지 단추뿐 아니라 GitHub에서 직접 받은 경우와 <strong>앱 안 [지금 업데이트]로 받은 업데이트</strong>도 함께 셉니다. 그래서 새로 설치한 사람 수보다 크고, 같은 사람이 여러 번 받으면 그만큼 셉니다.</p>
        <p>날짜별 기록이 없어 선택한 기간으로 나눌 수 없습니다. 업데이트 확인용 latest.json은 세지 않습니다. Microsoft Store 설치는 포함되지 않습니다.</p>
      </details>
    </Panel>

    <details className={styles.definitions}><summary><Info size={15} />홈페이지 통계의 수집 범위</summary>
      <p>대상: 공식 홈페이지 <a className={styles.sourceLink} href={TIDY_SITE_URL} target="_blank" rel="noreferrer">{TIDY_SITE_URL.replace('https://', '')}</a>의 페이지 조회(<code>site_pageview</code>)와 내려받기 단추 누름(<code>site_download_click</code>). 브라우저 체험판(/demo/) 안의 조작은 세지 않습니다.</p>
      <p>쿠키·localStorage를 쓰지 않고, 탭을 닫으면 사라지는 임시 ID 하나로 방문을 구분합니다. IP는 0.0.0.0으로 덮어쓰고 위치 추정·사용자 프로필을 끕니다. 검색 로봇·자동화 브라우저·추적 거부(DNT·GPC) 브라우저와 통계 전송을 막는 확장 프로그램을 쓰는 방문은 세지 않으므로 실제 방문보다 적게 나올 수 있습니다.</p>
      <p>앱 사용 지표에는 홈페이지 이벤트를 섞지 않습니다. 버전 필터는 홈페이지 지표에 적용되지 않습니다. 운영 환경·한국 날짜·내부/테스트 계정 제외 조건은 앱 지표와 같습니다.</p>
    </details>
  </>;
}
