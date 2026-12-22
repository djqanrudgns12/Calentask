'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, Info, RefreshCw, TriangleAlert } from 'lucide-react';
import { ACTIONS, CORE_EVENTS, OPTIONAL_SECTIONS, SECTION_NAMES, SITE_START_KST, siteCollection, type StatsData } from '@/lib/tidy-stats/model';
import { Empty, Panel, SectionProblem, Status, type RetrySection } from './parts';
import { day, n, time } from './format';
import styles from './TidyStatsDashboard.module.css';

const EVENT_NAMES = new Map<string, string>([...CORE_EVENTS, ...ACTIONS.map(a => [a[0], a[1]] as const)]);
type Filter = 'all' | 'period' | 'quiet';
const FILTERS: [Filter, string][] = [['all', '전체'], ['period', '기간 안 수신'], ['quiet', '기간 안 없음']];

export function QualityTab({ data, missingDays, ...retry }: { data: StatsData; missingDays: number } & RetrySection) {
  const [filter, setFilter] = useState<Filter>('all');
  const s = data.summary;
  const site = data.site;
  const collection = site ? siteCollection(site, data.calculatedAt) : null;
  // 앱이 보내기로 약속한 이벤트를 기준으로 삼아, 한 번도 오지 않은 이벤트도 목록에 남긴다.
  const events = useMemo(() => {
    const received = new Map(data.release?.coverage.map(e => [e.event, e]) ?? []);
    const known = [...EVENT_NAMES].map(([event, name]) => ({ event, name, row: received.get(event) ?? null }));
    const extra = [...received.values()].filter(e => !EVENT_NAMES.has(e.event)).map(e => ({ event: e.event, name: e.event, row: e }));
    return [...known, ...extra];
  }, [data.release]);
  const shown = events.filter(e => filter === 'all' || (filter === 'period') === !!e.row?.count);
  const never = events.filter(e => !e.row).length;
  const ms = (name: string) => { const v = data.queryTimings?.[name]; return v === undefined ? '' : ` · ${n(v)}ms`; };
  return <>
    <div className={styles.twoColumns}>
      <Panel title="수집과 갱신" subtitle="연결 상태와 실제 이벤트 기록을 구분해서 확인합니다.">
        <dl className={styles.stateList}><Status label="집계 조건" value="운영 배포본 · 내부/테스트 계정 제외" /><Status label="앱 마지막 이벤트" value={time(s.lastEvent)} />
          <Status label="홈페이지 마지막 이벤트" value={!site ? '조회 실패' : site.lastEvent ? time(site.lastEvent) : `${day(SITE_START_KST)}부터 기록 없음`} />
          <Status label="집계 기준 시각" value={time(data.calculatedAt)} /><Status label="마지막 조회 시각" value={time(data.queriedAt)} />
          <Status label="세부 도구 지원 설치" value={`${n(s.supportedInstalls)} / 활성 ${n(s.active)}대`} /><Status label="기록 없는 날짜" value={`${missingDays} / ${data.dayCount}일`} /></dl>
        <p className={styles.footnote}>이벤트가 없는 날짜를 이용자가 0명이었던 날로 단정하지 않습니다. 전송 지연·앱 미사용·수집 누락의 가능성이 있습니다.</p>
      </Panel>
      <Panel title="조회 섹션 상태" subtitle="하나가 실패해도 나머지는 그대로 보여 줍니다.">
        <ul className={styles.sectionList}>
          <li data-state="ok"><CheckCircle2 size={17} /><div><strong>앱 핵심 지표</strong><small>정상{ms('summary')}</small></div></li>
          {OPTIONAL_SECTIONS.map(id => {
            const problem = data.problems[id];
            const stopped = id === 'site' && collection === 'stopped';
            return <li key={id} data-state={problem || stopped ? 'warn' : 'ok'}>{problem || stopped ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}
              <div><strong>{SECTION_NAMES[id]}</strong><small>{problem ?? (stopped ? '조회는 되지만 최근 48시간 동안 받은 기록이 없습니다.' : `정상${ms(id)}`)}</small></div>
              {problem && <button type="button" className={styles.button} onClick={() => retry.onRetry([id])} disabled={retry.retrying}><RefreshCw size={14} />다시 시도</button>}</li>;
          })}
          <li data-state={data.releasesError ? 'warn' : 'ok'}>{data.releasesError ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}<div><strong>GitHub 내려받기 수</strong><small>{data.releasesError ?? '정상'}</small></div></li>
        </ul>
      </Panel>
    </div>
    <Panel title="이벤트 수신 현황" subtitle="앱이 보내는 이벤트마다 마지막으로 받은 때를 확인합니다 · 모든 버전" right={<div className={styles.smallTabs}>{FILTERS.map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}</div>}>
      {!data.release ? <SectionProblem data={data} section="release" {...retry} /> : <>
        <div className={`${styles.tableWrap} ${styles.tableScroll}`}><table className={styles.table}><thead><tr><th>이벤트</th><th>기간 횟수</th><th>기간 설치</th><th>전체 횟수</th><th>마지막 수신</th></tr></thead>
          <tbody>{shown.map(({ event, name, row }) => <tr key={event}><td><strong>{name}</strong>{name !== event && <small className={styles.code}>{event}</small>}</td>
            <td>{row ? n(row.count) : '—'}</td><td>{row ? `${n(row.installs)}대` : '—'}</td><td>{row ? n(row.total) : '—'}</td><td>{row ? time(row.lastSeen) : <span className={styles.muted}>받은 적 없음</span>}</td></tr>)}</tbody></table></div>
        {!shown.length && <Empty>해당하는 이벤트가 없습니다.</Empty>}
        <p className={styles.footnote}>{never > 0 ? `아직 한 번도 받지 않은 이벤트가 ${never}개 있습니다. ` : ''}드물게 쓰는 기능은 오래 비어 있을 수 있습니다. 매일 오던 이벤트가 끊겼을 때 수집 문제를 의심합니다.</p>
      </>}
    </Panel>
    <Panel title="앱 오류" subtitle="오류 원문 없이 코드와 영향 범위만 확인합니다.">
      {data.errors.length ? <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>오류 코드</th><th>영향 설치</th><th>발생 횟수</th></tr></thead><tbody>{data.errors.map(e => <tr key={e.code}><td className="break-all">{e.code}</td><td>{n(e.installs)}대</td><td>{n(e.count)}회</td></tr>)}</tbody></table></div> : <Empty>{s.events ? '선택 기간에 수집된 앱 오류가 없습니다.' : '관측 데이터가 없어 오류 상태를 판단할 수 없습니다.'}</Empty>}
      <div className={`${styles.coverage} ${styles.coverageAfter}`}><Info size={15} /><span>미분류 도구 <strong>{n(data.tools.find(t => t.key === 'other')?.minutes ?? 0)}분</strong> · 도구별 상세 집계에서 확인</span></div>
    </Panel>
  </>;
}
