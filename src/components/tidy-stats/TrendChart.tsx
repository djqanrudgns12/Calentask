'use client';

import { memo } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import type { TrendRange } from '@/lib/tidy-stats/model';
import { n, rangeLabel, shortDay } from './format';
import styles from './TidyStatsDashboard.module.css';

const tick = { fontSize: 13, fill: 'var(--ts-muted)' };
const tooltip = {
  contentStyle: { background: 'var(--ts-paper)', color: 'var(--ts-ink)', borderRadius: 10, border: '1px solid var(--ts-line)', fontSize: 13, padding: '8px 12px', boxShadow: 'var(--ct-shadow-popover)' },
  labelStyle: { color: 'var(--ts-sub)', marginBottom: 2 }, itemStyle: { color: 'var(--ts-ink)', fontWeight: 600, padding: 0 },
};
const margin = { top: 16, right: 12, bottom: 4, left: 0 };

/**
 * 일별·주별 추이. 차트는 화면에서 가장 무거운 부분이라 조회 상태가 바뀔 때마다 다시 그리지 않는다(points는 부르는 쪽에서 useMemo로 고정).
 * 기록 없는 점(null)은 선을 잇지 않는다.
 */
export const TrendChart = memo(function TrendChart({ points, metric, label, unit }: {
  points: (TrendRange & { date: string } & Record<string, unknown>)[]; metric: string; label: string; unit: string;
}) {
  const reduced = !!useReducedMotion();
  return <div className={styles.chart} role="img" aria-label={`${label} 추이`}>
    <ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={margin}>
      <CartesianGrid stroke="var(--ts-line)" strokeDasharray="3 4" vertical={false} />
      <XAxis dataKey="date" tickFormatter={shortDay} tick={tick} tickLine={false} axisLine={false} minTickGap={24} dy={8} height={32} />
      <YAxis allowDecimals={false} tickFormatter={v => n(Number(v))} tick={tick} tickLine={false} axisLine={false} width={44} />
      <Tooltip {...tooltip} cursor={{ stroke: 'var(--ts-line)', strokeWidth: 1.5 }} formatter={value => [`${n(Number(value))}${unit}`, label]}
        labelFormatter={(value, payload) => { const p = payload?.[0]?.payload as TrendRange | undefined; return p ? rangeLabel(p) : String(value); }} />
      <Line type="linear" dataKey={metric} stroke="var(--ts-chart)" strokeWidth={2.5} dot={{ r: points.length > 60 ? 2 : 3.5, fill: 'var(--ts-paper)', strokeWidth: 2 }}
        activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--ts-chart)' }} connectNulls={false} isAnimationActive={!reduced} animationDuration={550} animationEasing="ease-out" />
    </LineChart></ResponsiveContainer>
  </div>;
});

/** 하루의 시각별 막대. */
export const HourBars = memo(function HourBars({ hours, label, unit }: { hours: { hour: number; value: number | null }[]; label: string; unit: string }) {
  const reduced = !!useReducedMotion();
  return <div className={styles.chart} role="img" aria-label={`시각별 ${label}`}>
    <ResponsiveContainer width="100%" height="100%"><BarChart data={hours} margin={margin}>
      <CartesianGrid stroke="var(--ts-line)" strokeDasharray="3 4" vertical={false} />
      <XAxis dataKey="hour" tickFormatter={h => `${h}시`} tick={tick} tickLine={false} axisLine={false} minTickGap={16} dy={8} height={32} />
      <YAxis allowDecimals={false} tickFormatter={v => n(Number(v))} tick={tick} tickLine={false} axisLine={false} width={44} />
      <Tooltip {...tooltip} cursor={{ fill: 'var(--ts-soft)' }} labelFormatter={h => `${h}시 ~ ${Number(h) + 1}시`} formatter={value => [`${n(Number(value))}${unit}`, label]} />
      <Bar dataKey="value" fill="var(--ts-chart)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!reduced} />
    </BarChart></ResponsiveContainer>
  </div>;
});
