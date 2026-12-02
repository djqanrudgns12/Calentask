'use client';

import { useLayoutEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import motion from './AnalyticsMotion.module.css';

const DURATION_MS = 700;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * 처음에는 0부터, 이후에는 화면에 보이던 값부터 새 값까지 세고 바뀐 값을 잠깐 강조한다.
 */
export function AnimatedNumber({
  value,
  format,
  className = '',
}: {
  value: number | null;
  format: (value: number | null) => string;
  className?: string;
}) {
  const text = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const displayed = useRef<number | null>(null);
  const reduced = !!useReducedMotion();

  useLayoutEffect(() => {
    const node = text.current;
    if (!node) return;
    const from = displayed.current;
    if (value === null || reduced || from === value) {
      node.textContent = format(value);
      displayed.current = value;
      return;
    }
    if (from !== null && box.current) {
      box.current.dataset.flash = 'false';
      void box.current.offsetWidth;
      box.current.dataset.flash = 'true';
    }
    const start = from ?? 0;
    const started = performance.now();
    let frame = 0;
    const step = (at: number) => {
      const t = Math.min(1, (at - started) / DURATION_MS);
      const current = t === 1 ? value : Math.round(start + (value - start) * easeOut(t));
      displayed.current = current;
      node.textContent = format(current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    node.textContent = format(start);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced, format]);

  return (
    <span ref={box} className={`${motion.number} ${className}`}>
      <span ref={text} aria-hidden="true" />
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
