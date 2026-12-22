'use client';

import { useState, type ReactNode } from 'react';
import { AlertCircle, Info, Minus, RefreshCw, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import type { OptionalSection, StatsData } from '@/lib/tidy-stats/model';
import { AnimatedNumber } from './AnimatedNumber';
import { n } from './format';
import styles from './TidyStatsDashboard.module.css';

export function Panel({ title, subtitle, right, children }: { title: string; subtitle?: string; right?: ReactNode; children: ReactNode }) {
  return <article className={styles.panel}><div className={styles.panelHead}><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{right}</div>{children}</article>;
}
export function Kpi({ label, icon: Icon, value, unit, help, footer, accent }: { label: string; icon: LucideIcon; value: number | null; unit: string; help: string; footer: ReactNode; accent?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <article className={styles.kpi}><div className={styles.kpiLabel}><span className={`${styles.kpiIcon} ${accent ? styles.kpiIconAccent : ''}`}><Icon size={16} /></span>{label}<button className={styles.helpButton} aria-label={`${label} 집계 기준`} aria-expanded={expanded} onClick={() => setExpanded(v => !v)}><Info size={16} /></button></div><div className={styles.kpiValue}><strong className={accent ? styles.accent : ''}><AnimatedNumber value={value} format={n} /></strong><span>{value === null ? '' : unit}</span></div><p className={styles.kpiFooter}>{footer}</p>{expanded && <p className={styles.kpiHelp}>{help}</p>}</article>;
}
export function Delta({ value }: { value: number }) {
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const Icon = { up: TrendingUp, down: TrendingDown, flat: Minus }[dir];
  return <span className={styles.delta} data-dir={dir}><Icon size={14} aria-hidden />{value > 0 ? '+' : ''}{value}%</span>;
}
export function Empty({ children }: { children: ReactNode }) { return <div className={styles.empty}>{children}</div>; }
export function Status({ label, value }: { label: string; value: string }) { return <div className={styles.stateRow}><dt>{label}</dt><dd>{value}</dd></div>; }

export type RetrySection = { onRetry: (sections: OptionalSection[]) => void; retrying: boolean };
/** 보조 섹션 조회 실패 안내. 값을 0으로 바꾸지 않고, 이 섹션만 다시 불러오는 단추를 준다. */
export function SectionProblem({ data, section, onRetry, retrying }: { data: StatsData; section: OptionalSection } & RetrySection) {
  return <div role="alert" className={styles.alert}><AlertCircle size={18} />
    <div className={styles.alertBody}><strong>이 부분만 불러오지 못했습니다.</strong><br />{data.problems[section]} 다른 통계는 정상입니다.</div>
    <button type="button" className={styles.button} onClick={() => onRetry([section])} disabled={retrying}><RefreshCw size={14} />다시 시도</button>
  </div>;
}
/** 가로 막대 목록. 막대 길이는 가장 큰 값 기준, 숫자는 항상 글자로 함께 보여 준다. */
export function BarList({ rows, unit, note }: { rows: { key: string; label: ReactNode; value: number; sub?: string }[]; unit: string; note?: ReactNode }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return <><ul className={styles.barList}>{rows.map(r => <li key={r.key}><div><span>{r.label}</span><span><strong>{n(r.value)}{unit}</strong>{r.sub && <small>{r.sub}</small>}</span></div>
    <div className={styles.track}><div className={styles.fill} style={{ width: `${r.value / max * 100}%` }} /></div></li>)}</ul>{note && <p className={styles.footnote}>{note}</p>}</>;
}
/** 세로 막대 분포(사용일 수별 설치 수). */
export function Histogram({ bars, label }: { bars: { days: number; installs: number }[]; label: string }) {
  const max = Math.max(1, ...bars.map(b => b.installs));
  const dense = bars.length > 10;
  return <ul className={styles.histogram} data-dense={dense} aria-label={label} style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>{bars.map(b =>
    <li key={b.days} title={`${b.days}일 사용 · ${n(b.installs)}대`} aria-label={`${b.days}일 사용 ${n(b.installs)}대`}>
      <span className={styles.histogramValue}>{b.installs > 0 ? n(b.installs) : ''}</span>
      <span className={styles.histogramBar} data-empty={!b.installs} style={{ height: `${Math.max(2, b.installs / max * 100)}%` }} />
      <span className={styles.histogramDay}>{!dense || b.days === 1 || b.days % 7 === 0 ? `${b.days}일` : ''}</span>
    </li>)}</ul>;
}
