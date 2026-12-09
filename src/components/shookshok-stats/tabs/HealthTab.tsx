'use client';

import { useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  EVENT_CATEGORY_LABELS,
  POSTHOG_SHOOKSHOK_DASHBOARDS,
  POSTHOG_SHOOKSHOK_PROJECT_ID,
  posthogDashboardUrl,
  type ShookshokEventCategory,
} from '@/lib/shookshok-stats/catalog';
import type { OptionalSectionId, ShookshokStatsData } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, StatusRow, formatNum, formatTime } from '../shared';
import styles from '../ShookshokStats.module.css';

export function HealthTab({
  data,
  missingDays,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  missingDays: number;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const [covFilter, setCovFilter] = useState<'all' | 'observed' | 'missing'>('all');

  const combinedErrors = useMemo(() => {
    const list = data.errors.map(e => ({
      source: 'app_error',
      code: e.code,
      installDays: e.installDays,
      count: e.count,
    }));
    for (const u of data.updateActions) {
      if (u.errorCode) {
        list.push({
          source: 'update_action',
          code: `update:${u.errorCode}`,
          installDays: u.installDays,
          count: u.count,
        });
      }
    }
    return list;
  }, [data.errors, data.updateActions]);

  const filteredCoverage = useMemo(
    () =>
      data.eventCoverage.filter(e =>
        covFilter === 'all' ? true : covFilter === 'observed' ? e.observed : !e.observed,
      ),
    [covFilter, data.eventCoverage],
  );

  const observedCount = data.eventCoverage.filter(e => e.observed).length;
  const timings = data.queryTimings ?? {};

  return (
    <div className="space-y-4">
      <div className={styles.twoColumns}>
        <Panel title="수집 · 쿼리 섹션 상태" subtitle={`PostHog 프로젝트 ${POSTHOG_SHOOKSHOK_PROJECT_ID} · 부분 격리 실행`}>
          <dl className={styles.stateList}>
            <StatusRow label="조회 환경" value={data.environment} />
            <StatusRow label="마지막 이벤트" value={formatTime(data.summary.lastEvent)} />
            <StatusRow label="집계 기준 시각" value={formatTime(data.calculatedAt)} />
            <StatusRow label="마지막 조회 시각" value={formatTime(data.queriedAt)} />
            <StatusRow label="기록 없는 날짜" value={`${missingDays} / ${data.dayCount}일`} />
            <StatusRow
              label="API 키 분리 상태"
              value={data.usingFallbackKey ? '공용 키 폴백 중 (전용 키 등록 권장)' : '슉쇽 전용 키 사용 중'}
            />
          </dl>

          <div className="mt-4 space-y-2">
            {(
              [
                ['core', '핵심 집계 (summary·daily·breakdown)', 'ok'],
                ['hourly', '시간대별 분포 (hourly)', data.sections.hourly],
                ['workflowDetails', '도구 세부 워크플로 (workflowDetails)', data.sections.workflowDetails],
                ['uxAndRelease', '온보딩·UX·커버리지 (uxAndRelease)', data.sections.uxAndRelease],
                ['site', '안내 사이트 방문 (site)', data.sections.site],
                ['audience', '고유 이용자·유지율 (audience)', data.sections.audience],
              ] as const
            ).map(([id, label, status]) => {
              const ms = id === 'core' ? timings.summary ?? timings.daily : timings[id];
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3 py-2 text-ct-meta"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--ct-text-primary)]">{label}</div>
                    <div className="text-[var(--ct-text-muted)]">
                      상태: {status === 'ok' ? '정상' : status === 'stale' ? '이전 정상 캐시 표시' : '조회 실패'}
                      {typeof ms === 'number' ? ` · ${ms}ms` : ''}
                    </div>
                  </div>
                  {id !== 'core' && status !== 'ok' && (
                    <button
                      type="button"
                      className={styles.button}
                      onClick={() => onRetrySection(id)}
                      disabled={retrying}
                    >
                      <RefreshCw size={13} />
                      재시도
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title="오류 통합 현황 (app_error · update)" subtitle="영역(area)과 코드(code)별 발생 건수">
          {combinedErrors.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>구분 · 영역:코드</th>
                    <th>설치·일</th>
                    <th>발생 횟수</th>
                  </tr>
                </thead>
                <tbody>
                  {combinedErrors.map((e, idx) => (
                    <tr key={`${e.source}:${e.code}-${idx}`}>
                      <td className="break-all">
                        <strong>{e.code}</strong>
                        <div className="text-ct-micro text-[var(--ct-text-muted)]">{e.source}</div>
                      </td>
                      <td>{formatNum(e.installDays)}</td>
                      <td>{formatNum(e.count)}회</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>{data.summary.events > 0 ? '선택 기간에 수집된 오류가 없습니다.' : '관측 데이터가 없습니다.'}</Empty>
          )}
        </Panel>
      </div>

      <Panel
        title="PostHog 슉쇽 전용 대시보드 바로가기"
        subtitle={`Tidy 프로젝트(615314)와 독립된 Project ${POSTHOG_SHOOKSHOK_PROJECT_ID} (Asia/Seoul)`}
      >
        <div className={styles.actionGrid}>
          {POSTHOG_SHOOKSHOK_DASHBOARDS.map(d => (
            <a
              key={d.id}
              href={posthogDashboardUrl(d.id)}
              target="_blank"
              rel="noreferrer"
              className={`${styles.action} hover:border-[var(--ct-accent)] transition-colors`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{d.title}</span>
                <ExternalLink size={14} className="shrink-0 text-[var(--ct-accent)]" />
              </div>
              <small>{d.description}</small>
            </a>
          ))}
        </div>
      </Panel>

      <Panel
        title="36종 이벤트 수신 커버리지"
        subtitle={`표준 스키마 36종 중 ${observedCount}종 수신됨 (선택 기간·필터 기준)`}
        right={
          <div className={styles.smallTabs}>
            <button type="button" aria-pressed={covFilter === 'all'} onClick={() => setCovFilter('all')}>
              전체 ({data.eventCoverage.length})
            </button>
            <button type="button" aria-pressed={covFilter === 'observed'} onClick={() => setCovFilter('observed')}>
              수신 ({observedCount})
            </button>
            <button
              type="button"
              aria-pressed={covFilter === 'missing'}
              onClick={() => setCovFilter('missing')}
            >
              미수신 ({data.eventCoverage.length - observedCount})
            </button>
          </div>
        }
      >
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : (
          <div className={styles.coverageGrid}>
            {filteredCoverage.map(ev => (
              <div className={styles.covCard} key={ev.event} data-observed={ev.observed}>
                <div className={styles.covCardTop}>
                  <span className="truncate">{ev.label}</span>
                  <span className={`${styles.covBadge} ${ev.observed ? styles.covBadgeOn : styles.covBadgeOff}`}>
                    {ev.observed ? `${formatNum(ev.count)}건` : '미수신'}
                  </span>
                </div>
                <div className="text-ct-micro font-mono text-[var(--ct-text-muted)] truncate">{ev.event}</div>
                <div className="text-ct-meta text-[var(--ct-text-secondary)]">
                  {EVENT_CATEGORY_LABELS[ev.category as ShookshokEventCategory] ?? ev.category}
                  {ev.lastSeenAt ? ` · ${formatTime(ev.lastSeenAt)}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
