'use client';

import { useMemo, useState } from 'react';
import { averageHourly, type HourCell, type StatsData } from '@/lib/tidy-stats/model';
import { Empty, Panel, SectionProblem, type RetrySection } from './parts';
import { HourBars } from './TrendChart';
import { WEEKDAYS, n } from './format';
import styles from './TidyStatsDashboard.module.css';

type Metric = 'minutes' | 'sessions' | 'installs';
const METRICS: [Metric, string, string][] = [['minutes', '활동 분', '분'], ['sessions', '세션', '회'], ['installs', '활성 설치', '대']];

/** 요일×시각 사용 분포. 하루만 볼 때는 막대로, 그보다 길면 요일별 격자로 보여 준다. */
export function HourlyPanel({ data, ...retry }: { data: StatsData } & RetrySection) {
  const [metric, setMetric] = useState<Metric>('minutes');
  const [picked, setPicked] = useState<HourCell | null>(null);
  const [, label, unit] = METRICS.find(([id]) => id === metric)!;
  const single = data.days === 1;
  const cells = useMemo(() => data.hourly && !single ? averageHourly(data.hourly, data.daily) : data.hourly, [data.hourly, data.daily, single]);
  const observed = useMemo(() => (cells ?? []).filter(c => c.minutes !== null), [cells]);
  const peak = useMemo(() => observed.reduce<HourCell | null>((best, c) => !best || (c[metric] ?? 0) > (best[metric] ?? 0) ? c : best, null), [observed, metric]);
  // 수업 시간(8~17시)은 늘 보여 주고, 그 밖의 시각은 기록이 있을 때만 넓힌다.
  const [from, to] = useMemo(() => observed.reduce(([a, b], c) => [Math.min(a, c.hour), Math.max(b, c.hour)], [8, 17]), [observed]);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const bars = useMemo(() => Array.from({ length: 24 }, (_, hour) => ({ hour, value: observed.find(c => c.hour === hour)?.[metric] ?? null })), [observed, metric]);
  const max = Math.max(1, peak?.[metric] ?? 0);
  const shown = picked ?? peak;
  const describe = (c: HourCell) => `${WEEKDAYS[c.weekday - 1]}요일 ${c.hour}시`;

  return <Panel title={single ? '오늘 시각별 사용' : '요일·시간대별 사용'} subtitle={single ? '한국 시간 · 오늘 집계 중' : '한국 시간 · 그 요일 하루 평균(활성 설치는 기간 안 고유 수)'}
    right={<div className={styles.smallTabs}>{METRICS.map(([id, name]) => <button key={id} aria-pressed={metric === id} onClick={() => { setMetric(id); setPicked(null); }}>{name}</button>)}</div>}>
    {!cells ? <SectionProblem data={data} section="hourly" {...retry} /> : !observed.length ? <Empty>선택한 조건에 시간대 기록이 없습니다.</Empty> : <>
      {shown && <p className={styles.readout} aria-live="polite">{picked ? '' : '가장 많이 쓴 때 · '}<strong>{describe(shown)}</strong> {n(shown.minutes)}분 · 세션 {n(shown.sessions)}회 · 설치 {n(shown.installs)}대</p>}
      {single ? <HourBars hours={bars} label={label} unit={unit} /> : <div className={styles.heatWrap} onPointerLeave={() => setPicked(null)}><table className={styles.heat}>
        <caption className="sr-only">요일과 시각별 {label}</caption>
        <thead><tr><th scope="col"><span className="sr-only">요일</span></th>{hours.map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{WEEKDAYS.map((name, w) => <tr key={name}><th scope="row">{name}</th>{hours.map(h => {
          const cell = cells[w * 24 + h];
          const value = cell[metric];
          return <td key={h} data-empty={value === null} aria-label={`${describe(cell)} ${value === null ? '기록 없음' : `${n(value)}${unit}`}`} title={`${describe(cell)} · ${value === null ? '기록 없음' : `${n(value)}${unit}`}`}
            onPointerEnter={() => setPicked(value === null ? null : cell)} onClick={() => setPicked(value === null ? null : cell)}
            style={value === null ? undefined : { background: `color-mix(in srgb, var(--ts-chart) ${Math.round(10 + value / max * 90)}%, var(--ts-soft))` }} />;
        })}</tr>)}</tbody></table></div>}
      <div className={styles.chartFooter}>{single ? <span>기록 없는 시각은 비워 둡니다.</span> : <span className={styles.heatLegend}>적음<i /><i /><i /><i />많음 · 빈칸은 기록 없음</span>}</div>
    </>}
  </Panel>;
}
