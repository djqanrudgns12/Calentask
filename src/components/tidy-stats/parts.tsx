'use client';

import { useState, type ReactNode } from 'react';
import { Info, Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';
import styles from './TidyStatsDashboard.module.css';

const n = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('ko-KR');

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
