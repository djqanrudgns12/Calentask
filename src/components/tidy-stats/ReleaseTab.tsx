'use client';

import type { ReactNode } from 'react';
import { ArrowUpRight, Info } from 'lucide-react';
import { UPDATE_FAILURES, type StatsData } from '@/lib/tidy-stats/model';
import { BarList, Empty, Panel, SectionProblem, type RetrySection } from './parts';
import { n, pctText } from './format';
import styles from './TidyStatsDashboard.module.css';

export const versionValid = (v: string) => /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v);

export function ReleaseTab({ data, strip, onSelectVersion, intent, ...retry }: {
  data: StatsData; strip: ReactNode; onSelectVersion: (version: string) => void; intent: (version: string) => Record<string, () => void>;
} & RetrySection) {
  const r = data.release;
  const latest = r?.current.filter(v => versionValid(v.version)) ?? [];
  const total = r?.current.reduce((sum, v) => sum + v.installs, 0) ?? 0;
  return <>
    {!r ? <SectionProblem data={data} section="release" {...retry} /> : <div className={styles.twoColumns}>
      <Panel title="지금 쓰는 버전" subtitle="최근 28일에 쓴 설치의 마지막 버전 · 설치마다 한 번만 셈">
        {total ? <BarList unit="대" rows={r.current.map(v => ({ key: v.version, label: versionValid(v.version) ? `v${v.version}` : v.version, value: v.installs, sub: pctText(v.installs, total) }))}
          note={latest.length > 0 && <>모두 {n(total)}대입니다. 이 가운데 {n(r.current.reduce((sum, v) => sum + v.recentInstalls, 0))}대가 최근 7일에도 썼습니다.</>} /> : <Empty>최근 28일에 쓴 설치가 없습니다.</Empty>}
      </Panel>
      <Panel title="앱 안 업데이트" subtitle="선택 기간 · 모든 버전 · 설치 수 기준">
        {r.updateStarted || r.updateFailed ? <>
          <BarList unit="대" rows={[
            { key: 'started', label: '업데이트를 시작한 설치', value: r.updateStarted },
            { key: 'seen', label: '그 뒤 새 버전이 관측된 설치', value: r.updateSeen, sub: pctText(r.updateSeen, r.updateStarted) },
            { key: 'failed', label: '실패를 겪은 설치', value: r.updateFailed, sub: pctText(r.updateFailed, r.updateStarted) },
          ]} />
          {r.failures.length > 0 && <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>실패 이유</th><th>횟수</th><th>설치</th></tr></thead>
            <tbody>{r.failures.map(f => <tr key={f.code}><td>{UPDATE_FAILURES[f.code] ?? f.code}</td><td>{n(f.count)}회</td><td>{n(f.installs)}대</td></tr>)}</tbody></table></div>}
        </> : <Empty>선택 기간에 앱 안 업데이트 기록이 없습니다.</Empty>}
        <p className={styles.footnote}>[지금 업데이트]를 누른 설치만 셉니다. 방금 시작했거나 도중에 취소했거나 아직 다시 켜지 않은 설치는 새 버전이 관측되지 않은 상태로 남습니다. 실패한 뒤 다시 성공한 설치는 양쪽에 모두 포함됩니다.</p>
      </Panel>
    </div>}
    <Panel title="버전별 사용 현황" subtitle="기간 중 업데이트한 설치본은 여러 버전에 포함될 수 있습니다. 모든 버전을 표시합니다.">
      {strip}
      <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>앱 버전</th><th>활성 설치</th><th>활동 분</th><th>설치당 활동</th><th>상세 조회</th></tr></thead><tbody>{data.versions.map(v => <tr key={v.key}><td><strong>{v.key}</strong></td><td>{n(v.installs)}대</td><td>{n(v.minutes)}분</td><td>{v.installs ? `${n(Math.round(v.minutes / v.installs))}분` : '—'}</td><td>{versionValid(v.key) && <button className={styles.button} onClick={() => onSelectVersion(v.key)} {...intent(v.key)}>이 버전 보기 <ArrowUpRight size={14} /></button>}</td></tr>)}</tbody></table></div>
      {!data.versions.length && <Empty>활동이 관측된 버전이 없습니다.</Empty>}
      <p className={styles.footnote}><Info size={14} /> 비중은 활동 분 기준입니다. 설치 수를 더하면 업데이트한 설치가 겹칩니다.</p>
    </Panel>
  </>;
}
