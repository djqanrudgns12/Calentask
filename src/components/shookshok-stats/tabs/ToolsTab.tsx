'use client';

import { useMemo, useState } from 'react';
import { InspectorSplit } from '@/components/system';
import {
  DETAIL_CATEGORY_LABELS,
  SHOOKSHOK_TOOL_BY_ID,
  SHOOKSHOK_TOOL_CATALOG,
  formatShookshokDetailLabel,
} from '@/lib/shookshok-stats/catalog';
import type { OptionalSectionId, ShookshokStatsData, ShookshokToolDetailRow } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, ShookshokToolIcon, formatNum } from '../shared';
import styles from '../ShookshokStats.module.css';

export function ToolsTab({
  data,
  selectedTool,
  onSelectTool,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  selectedTool: string;
  onSelectTool: (toolId: string) => void;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const toolMap = useMemo(() => new Map(data.tools.map(t => [t.key, t])), [data.tools]);
  const maxMinutes = Math.max(1, ...data.tools.map(t => t.minutes));
  const activeSpec = SHOOKSHOK_TOOL_BY_ID.get(selectedTool) ?? SHOOKSHOK_TOOL_CATALOG[0];
  const activeStats = toolMap.get(activeSpec.id);

  const detailsForSelected = useMemo(() => {
    const matchCategories = new Set<string>([activeSpec.detailCategory]);
    if (activeSpec.id === 'capture_region') matchCategories.add('capture');
    if (activeSpec.id === 'capture_quick') matchCategories.add('capture');
    if (activeSpec.id === 'capture_annotate') matchCategories.add('capture');

    return data.toolDetails.filter(row => {
      if (!matchCategories.has(row.category)) return false;
      if (activeSpec.id === 'capture_quick') return row.metric.startsWith('quick:');
      if (activeSpec.id === 'capture_annotate') return row.metric.startsWith('annot:');
      if (activeSpec.id === 'capture_region') return !row.metric.startsWith('quick:') && !row.metric.startsWith('annot:');
      return true;
    });
  }, [activeSpec, data.toolDetails]);

  const { toolDetails } = data;
  const groupedAllDetails = useMemo(() => {
    const groups = new Map<string, ShookshokToolDetailRow[]>();
    for (const row of toolDetails) {
      const list = groups.get(row.category) ?? [];
      list.push(row);
      groups.set(row.category, list);
    }
    return [...groups.entries()];
  }, [toolDetails]);

  const cf = data.captureFunnel;
  const fa = data.featureAdoptions;
  const captureRate = cf.started > 0 ? Math.round((cf.completed / cf.started) * 100) : null;
  const cancelRate = cf.started > 0 ? Math.round((cf.cancelled / cf.started) * 100) : null;

  const mainPane = (
    <div className="space-y-4">
      <Panel title="12대 도구 사용 현황" subtitle="도구를 클릭하면 오른쪽 심층 패널에서 퍼널·세부 지표를 확인합니다.">
        <div className={styles.rankList}>
          {data.tools.map((t, i) => {
            const spec = SHOOKSHOK_TOOL_BY_ID.get(t.key);
            const selected = activeSpec.id === t.key;
            return (
              <button
                type="button"
                key={t.key}
                aria-pressed={selected}
                className={`${styles.rank} ${styles.rankButton}`}
                onClick={() => {
                  onSelectTool(t.key);
                  if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
                    setMobileOpen(true);
                  }
                }}
              >
                <span className={styles.rankIndex}>{i + 1}</span>
                <ShookshokToolIcon id={t.key} />
                <div className="min-w-0">
                  <div className={styles.rankName}>{spec?.name ?? t.key}</div>
                  <div className={styles.track}>
                    <div
                      className={styles.fill}
                      style={{ width: `${t.minutes > 0 ? Math.max(3, (t.minutes / maxMinutes) * 100) : 0}%` }}
                    />
                  </div>
                </div>
                <div className={styles.rankValue}>
                  <strong>{t.minutes > 0 ? `${formatNum(t.minutes)}분` : '0분'}</strong>
                  <span>{t.minutes > 0 ? `${formatNum(t.installDays)}설치·일` : '미관측'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel title="전체 영역별 세부 워크플로" subtitle="한글 라벨 정규화 기준 · 모든 세부 이벤트 집계">
        {data.sections.workflowDetails === 'error' ? (
          <SectionErrorState
            section="workflowDetails"
            message={data.sectionErrors?.workflowDetails?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : groupedAllDetails.length ? (
          <div className="space-y-5">
            {groupedAllDetails.map(([category, rows]) => (
              <div key={category}>
                <h3 className="mb-2 text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  {DETAIL_CATEGORY_LABELS[category] ?? category}
                </h3>
                <div className={styles.actionGrid}>
                  {rows.slice(0, 12).map(row => {
                    const formatted = formatShookshokDetailLabel(category, row.metric);
                    return (
                      <div className={styles.action} key={`${category}:${row.metric}`} title={formatted.raw}>
                        <span>{formatted.label}</span>
                        <strong>{formatNum(row.count)}</strong>
                        <small>{formatNum(row.installDays)}설치·일</small>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty>선택 조건에서 세부 도구 워크플로가 아직 관측되지 않았습니다.</Empty>
        )}
      </Panel>
    </div>
  );

  const inspectorPane = (
    <Panel title={activeSpec.name} subtitle={activeSpec.description}>
      <div className={styles.chipRow} style={{ marginTop: 0, marginBottom: 14 }}>
        <span className={styles.statChip}>
          활동 분 <strong>{formatNum(activeStats?.minutes ?? 0)}분</strong>
        </span>
        <span className={styles.statChip}>
          활성 <strong>{formatNum(activeStats?.installDays ?? 0)}설치·일</strong>
        </span>
      </div>

      {activeSpec.id.startsWith('capture') && (
        <div className="mb-4 space-y-3 border-b border-[var(--ct-border-hairline)] pb-4">
          <h3 className="mb-2 text-ct-body font-semibold text-[var(--ct-text-primary)]">캡처 시작 → 완료/취소 퍼널</h3>
          {data.sections.uxAndRelease === 'error' ? (
            <SectionErrorState
              section="uxAndRelease"
              message={data.sectionErrors?.uxAndRelease?.message}
              onRetry={onRetrySection}
              retrying={retrying}
            />
          ) : (
            <>
              <FunnelBar label="캡처 시작" count={cf.started} base={Math.max(1, cf.started)} />
              <FunnelBar label={`완료 (${captureRate ?? 0}%)`} count={cf.completed} base={Math.max(1, cf.started)} />
              <FunnelBar label={`취소 (${cancelRate ?? 0}%)`} count={cf.cancelled} base={Math.max(1, cf.started)} />
              {cf.restored > 0 && <FunnelBar label="되살리기 복원" count={cf.restored} base={Math.max(1, cf.started)} />}
              {cf.cancelBuckets.length > 0 && (
                <div className={styles.chipRow}>
                  {cf.cancelBuckets.map((b, idx) => (
                    <span key={`${b.bucket}-${b.hadAnnot}-${idx}`} className={styles.statChip}>
                      취소 {b.bucket}
                      {b.hadAnnot ? '(주석있음)' : ''} <strong>{formatNum(b.count)}</strong>
                    </span>
                  ))}
                </div>
              )}
              {fa && (
                <div className={styles.chipRow}>
                  <span className={styles.statChip}>
                    주석 포함 <strong>{formatNum(fa.captureAnnotated)}</strong>
                  </span>
                  <span className={styles.statChip}>
                    모자이크 <strong>{formatNum(fa.captureMosaic)}</strong>
                  </span>
                  <span className={styles.statChip}>
                    1x 원본배율 <strong>{formatNum(fa.captureScale1x)}</strong>
                  </span>
                  <span className={styles.statChip}>
                    자석 해제 <strong>{formatNum(fa.captureMagnetOff)}</strong>
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeSpec.id === 'draw' && fa && (
        <div className="mb-4 border-b border-[var(--ct-border-hairline)] pb-4">
          <h3 className="mb-2 text-ct-body font-semibold">판서 기능 활용 요약</h3>
          <div className={styles.chipRow}>
            <span className={styles.statChip}>
              내용 보관(kept) <strong>{formatNum(fa.drawKept)}</strong>
            </span>
            <span className={styles.statChip}>
              도형 자동보정 <strong>{formatNum(fa.drawShapeAuto)}</strong>
            </span>
            <span className={styles.statChip}>
              보정 제안 수락 <strong>{formatNum(fa.drawSuggestAccepted)}</strong>
            </span>
            <span className={styles.statChip}>
              보정 제안 거절 <strong>{formatNum(fa.drawSuggestRejected)}</strong>
            </span>
          </div>
        </div>
      )}

      {activeSpec.id === 'board' && fa && (
        <div className="mb-4 border-b border-[var(--ct-border-hairline)] pb-4">
          <h3 className="mb-2 text-ct-body font-semibold">칠판 활용 요약</h3>
          <div className={styles.chipRow}>
            <span className={styles.statChip}>
              평균 페이지 <strong>{fa.boardAvgPages || 1}p</strong>
            </span>
            <span className={styles.statChip}>
              템플릿 전환 <strong>{formatNum(fa.boardSwitchedTemplates)}</strong>
            </span>
            <span className={styles.statChip}>
              화면 복귀 <strong>{formatNum(fa.boardReturnedToScreen)}</strong>
            </span>
          </div>
        </div>
      )}

      {activeSpec.id === 'live_zoom' && fa && (
        <div className="mb-4 border-b border-[var(--ct-border-hairline)] pb-4">
          <h3 className="mb-2 text-ct-body font-semibold">실시간 확대 기능 활용</h3>
          <div className={styles.chipRow}>
            <span className={styles.statChip}>
              확대→판서 전환 <strong>{formatNum(fa.zoomToDraw)}</strong>
            </span>
            <span className={styles.statChip}>
              화면 잠금 <strong>{formatNum(fa.zoomLocked)}</strong>
            </span>
            <span className={styles.statChip}>
              미니맵 켜짐 <strong>{formatNum(fa.zoomMinimapOn)}</strong>
            </span>
          </div>
        </div>
      )}

      <h3 className="mb-2 text-ct-body font-semibold text-[var(--ct-text-primary)]">세부 실행 내역</h3>
      {data.sections.workflowDetails === 'error' ? (
        <SectionErrorState
          section="workflowDetails"
          message={data.sectionErrors?.workflowDetails?.message}
          onRetry={onRetrySection}
          retrying={retrying}
        />
      ) : detailsForSelected.length ? (
        <div className="space-y-2">
          {detailsForSelected.map(row => {
            const formatted = formatShookshokDetailLabel(row.category, row.metric);
            return (
              <div
                key={`${row.category}:${row.metric}`}
                title={formatted.raw}
                className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3 py-2 text-ct-body"
              >
                <span className="min-w-0 flex-1 font-medium text-[var(--ct-text-primary)]">{formatted.label}</span>
                <span className="shrink-0 text-right font-semibold tabular-nums">
                  {formatNum(row.count)}회 · <small className="text-[var(--ct-text-muted)]">{formatNum(row.installDays)}설치·일</small>
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <Empty>이 도구의 세부 워크플로 이벤트가 아직 없습니다.</Empty>
      )}
    </Panel>
  );

  return (
    <InspectorSplit
      main={mainPane}
      inspector={inspectorPane}
      inspectorTitle={`${activeSpec.name} 심층`}
      inspectorOpenMobile={mobileOpen}
      onInspectorOpenMobileChange={setMobileOpen}
      inspectorWidthClass="lg:grid-cols-[minmax(0,1fr)_390px]"
    />
  );
}

function FunnelBar({ label, count, base }: { label: string; count: number; base: number }) {
  const pct = Math.min(100, Math.round((count / Math.max(1, base)) * 100));
  return (
    <div className={styles.funnelRow}>
      <div className={styles.funnelHead}>
        <span>{label}</span>
        <strong>{formatNum(count)}건</strong>
      </div>
      <div className={styles.track}>
        <div className={styles.fill} style={{ width: `${count > 0 ? Math.max(3, pct) : 0}%` }} />
      </div>
    </div>
  );
}
