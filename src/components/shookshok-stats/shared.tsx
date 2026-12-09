'use client';

import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  Layers3,
  PenTool,
  Pin,
  Presentation,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import type { OptionalSectionId, TrendBucket } from '@/lib/shookshok-stats/model';
import styles from './ShookshokStats.module.css';

export const formatNum = (value: number | null | undefined) =>
  value == null ? '—' : value.toLocaleString('ko-KR');

export const formatTime = (value: string | null | undefined) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '관측 기록 없음';

export const formatDay = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });

/** 그래프·표 한 점의 기간 안 날짜 범위(주 단위의 첫·마지막 주는 기간 안 날짜만). */
export const formatBucketRange = (p: Pick<TrendBucket, 'start' | 'until'>) =>
  p.start === p.until ? formatDay(p.start) : `${formatDay(p.start)} ~ ${formatDay(p.until)}`;

export const formatShortDay = (value: string) => {
  const [, m, d] = String(value).split('-');
  return `${Number(m)}/${Number(d)}`;
};

export const VERSION_COLORS = [
  'var(--ct-cat-cobalt)',
  'var(--ct-cat-eucalyptus)',
  'var(--ct-cat-ochre)',
  'var(--ct-cat-violet)',
  'var(--ct-cat-berry)',
  'var(--ct-text-muted)',
];

export function Panel({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={styles.panel}>
      <div className={styles.panelHead}>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </article>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className={styles.empty}>{children}</div>;
}

export function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stateRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function SectionErrorState({
  section,
  message,
  onRetry,
  retrying,
}: {
  section: OptionalSectionId;
  message?: string;
  onRetry: (sec: OptionalSectionId) => void;
  retrying: boolean;
}) {
  return (
    <div className={styles.alert} role="status">
      <div className={styles.alertLead}>
        <AlertTriangle size={17} />
        <div>
          <strong>이 섹션의 집계를 불러오지 못했습니다.</strong>
          <br />
          <span>{message || '일시적인 PostHog 조회 오류입니다. 다른 통계는 정상적으로 표시됩니다.'}</span>
        </div>
      </div>
      <button type="button" className={styles.button} onClick={() => onRetry(section)} disabled={retrying}>
        <RefreshCw size={14} />
        이 섹션만 다시 불러오기
      </button>
    </div>
  );
}

export function ShookshokToolIcon({ id }: { id: string }) {
  const map: Record<string, LucideIcon> = {
    capture_region: Camera,
    capture_quick: Camera,
    capture_annotate: PenTool,
    capture_toast: Sparkles,
    record: Film,
    draw: PenTool,
    board: Presentation,
    live_zoom: Search,
    pin: Pin,
    topmost: Layers3,
    timer: Timer,
    system_ui: Settings2,
  };
  const Icon = map[id] ?? Layers3;
  return (
    <span className={styles.toolIcon}>
      <Icon size={17} />
    </span>
  );
}

export function VersionStrip({ versions }: { versions: { key: string; minutes: number }[] }) {
  const total = versions.reduce((sum, v) => sum + v.minutes, 0);
  if (!total) return <Empty>버전별 활동 기록이 없습니다.</Empty>;
  return (
    <>
      <div className={styles.versionStrip} aria-label="버전별 활동 분 비중">
        {versions.map((v, i) => (
          <span
            key={v.key}
            style={{ width: `${(v.minutes / total) * 100}%`, background: VERSION_COLORS[i % VERSION_COLORS.length] }}
            title={`${v.key}: ${Math.round((v.minutes / total) * 100)}% · ${formatNum(v.minutes)}분`}
          />
        ))}
      </div>
      <div className={styles.versionLegend}>
        {versions.map((v, i) => (
          <span key={v.key}>
            <i style={{ background: VERSION_COLORS[i % VERSION_COLORS.length] }} />
            {v.key} <strong>{Math.round((v.minutes / total) * 100)}%</strong>
          </span>
        ))}
      </div>
    </>
  );
}
