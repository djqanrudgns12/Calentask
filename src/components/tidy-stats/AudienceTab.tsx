'use client';

import { CalendarCheck2, CalendarRange, MonitorSmartphone, Repeat, Info } from 'lucide-react';
import { ALL_TIME_START_KST, comparePct, type StatsData } from '@/lib/tidy-stats/model';
import { BarList, Delta, Empty, Histogram, Kpi, Panel, SectionProblem, type RetrySection } from './parts';
import { day, n, pct, pctText } from './format';
import styles from './TidyStatsDashboard.module.css';

const RECENCY_NAMES: Record<number, string> = { 0: '최근 7일 안에 사용', 7: '7~13일 전', 14: '14~27일 전', 28: '28일 넘게 사용 없음' };

export function AudienceTab({ data, ...retry }: { data: StatsData } & RetrySection) {
  const a = data.audience;
  if (!a) return <SectionProblem data={data} section="audience" {...retry} />;
  if (!a.total) return <Empty>아직 활동이 관측된 설치가 없습니다.</Empty>;
  const weekChange = comparePct(a.week, a.previousWeek), monthChange = comparePct(a.month, a.previousMonth);
  const averageDays = a.month ? Math.round(a.installDays28 / a.month * 10) / 10 : null;
  return <>
    <p className={styles.scopeNote}><Info size={15} />오늘을 기준으로 한 고정 구간입니다. 위의 기간·버전 선택과 관계없이 모든 버전을 셉니다.</p>
    <div className={styles.kpis}>
      <Kpi label="최근 7일 활성 설치" icon={CalendarCheck2} value={a.week} unit="대" accent help="오늘을 포함한 최근 7일에 한 번이라도 쓴 설치 수입니다. 오늘은 아직 집계 중이라, 이전 7일도 지금과 같은 경과 시점까지만 세어 비교합니다."
        footer={weekChange === null ? '비교할 이전 7일 기록 없음' : <><Delta value={weekChange} />이전 7일 {n(a.previousWeek)}대</>} />
      <Kpi label="최근 28일 활성 설치" icon={CalendarRange} value={a.month} unit="대" help="오늘을 포함한 최근 28일에 한 번이라도 쓴 설치 수입니다. 이전 28일도 지금과 같은 경과 시점까지만 셉니다."
        footer={monthChange === null ? '비교할 이전 28일 기록 없음' : <><Delta value={monthChange} />이전 28일 {n(a.previousMonth)}대</>} />
      <Kpi label="설치당 사용일" icon={Repeat} value={averageDays} unit="일" help="최근 28일에 쓴 설치가 평균 며칠을 썼는지입니다. 주말·방학이 끼면 낮아집니다. 고착도는 이 값을 28일로 나눈 비율입니다."
        footer={`28일 중 · 고착도 ${pctText(a.installDays28, a.month * 28)}`} />
      <Kpi label="지금까지 관측된 설치" icon={MonitorSmartphone} value={a.total} unit="대" help="통계를 시작한 뒤 한 번이라도 활동이 관측된 설치 수입니다. 다시 설치하면 새 설치로 셀 수 있습니다."
        footer={`${day(ALL_TIME_START_KST)}부터 · 오늘 ${n(a.today)}대, 어제 ${n(a.yesterday)}대`} />
    </div>
    <div className={styles.twoColumns}>
      <Panel title="다시 쓰는 비율(유지율)" subtitle="처음 관측된 날부터 며칠 뒤에도 쓰는지">
        <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>첫 사용 뒤</th><th>그날 사용</th><th>그날 이후에도 사용</th><th>대상 설치</th></tr></thead>
          <tbody>{a.retention.map(r => <tr key={r.day}><td><strong>{r.day}일</strong></td>
            <td><RateBar part={r.onDay} whole={r.cohort} /></td><td><RateBar part={r.since} whole={r.cohort} /></td><td>{n(r.cohort)}대</td></tr>)}</tbody></table></div>
        <p className={styles.footnote}>&lsquo;그날 사용&rsquo;은 정확히 그 날짜에 쓴 비율이라 주말·휴일이면 낮습니다. &lsquo;그날 이후에도 사용&rsquo;은 그날이나 그 뒤에 한 번이라도 쓴 비율이라 계속 쓰는지 보기에 알맞습니다. 아직 그 날짜가 끝나지 않은 설치는 대상에서 뺍니다. 통계 시작 전부터 쓰던 설치도 처음 관측된 날을 첫 사용으로 봅니다.</p>
      </Panel>
      <Panel title="마지막으로 쓴 때" subtitle="지금까지 관측된 모든 설치">
        <BarList unit="대" rows={a.recency.map(r => ({ key: String(r.from), label: RECENCY_NAMES[r.from], value: r.installs, sub: pctText(r.installs, a.total) }))}
          note={<>최근 7일에 처음 관측된 설치는 {n(a.newInWeek)}대, 그 전부터 쓰던 설치는 {n(a.week - a.newInWeek)}대입니다.</>} />
      </Panel>
    </div>
    <div className={styles.twoColumns}>
      <Panel title="최근 7일 중 며칠 썼나" subtitle="설치 수 기준"><Histogram bars={a.l7} label="최근 7일 사용일 수별 설치 수" /></Panel>
      <Panel title="최근 28일 중 며칠 썼나" subtitle="설치 수 기준"><Histogram bars={a.l28} label="최근 28일 사용일 수별 설치 수" /></Panel>
    </div>
  </>;
}
function RateBar({ part, whole }: { part: number; whole: number }) {
  const rate = pct(part, whole);
  if (rate === null) return <span className={styles.muted}>대상 없음</span>;
  return <span className={styles.rate} title={`${n(part)} / ${n(whole)}대`}><i><b style={{ width: `${rate}%` }} /></i><strong>{rate}%</strong></span>;
}
