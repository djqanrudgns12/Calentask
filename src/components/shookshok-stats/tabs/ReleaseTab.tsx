'use client';

import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { formatArchLabel, formatChannelLabel } from '@/lib/shookshok-stats/catalog';
import type { OptionalSectionId, ShookshokStatsData } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, VersionStrip, formatNum } from '../shared';
import styles from '../ShookshokStats.module.css';

const versionValid = (v: string) => /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v);

const UPDATE_STEP_LABELS: Record<string, string> = {
  popup_shown: '1. 업데이트 알림 표시',
  install_started: '2. 설치 시작',
  install_succeeded: '3. 설치 성공',
  install_failed: '설치 실패',
  snoozed: '나중에 알림',
  release_notes: '릴리스 노트 열람',
};

export function ReleaseTab({
  data,
  onSelectVersion,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  onSelectVersion: (version: string) => void;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const updateSummary = useMemo(() => {
    const byAction = new Map<string, number>();
    for (const row of data.updateActions) {
      byAction.set(row.action, (byAction.get(row.action) ?? 0) + row.count);
    }
    return byAction;
  }, [data.updateActions]);

  const maxUpdateCount = Math.max(1, ...Array.from(updateSummary.values()));

  return (
    <div className={styles.twoColumns}>
      <Panel title="버전별 활동 현황" subtitle="버전 필터 해제 기준 전체 버전 비중입니다.">
        <VersionStrip versions={data.versions} />
        {data.versions.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>앱 버전</th>
                  <th>설치·일</th>
                  <th>활동 분</th>
                  <th>조회</th>
                </tr>
              </thead>
              <tbody>
                {data.versions.map(v => (
                  <tr key={v.key}>
                    <td>
                      <strong>{v.key}</strong>
                    </td>
                    <td>{formatNum(v.installDays)}</td>
                    <td>{formatNum(v.minutes)}분</td>
                    <td>
                      {versionValid(v.key) && (
                        <button type="button" className={styles.button} onClick={() => onSelectVersion(v.key)}>
                          필터
                          <ArrowUpRight size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>활동이 관측된 버전이 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="채널 × OS × 아키텍처(Arch)" subtitle="Store · NSIS · 포터블 · macOS · x64/ARM64 분포">
        {data.channels.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>배포 채널</th>
                  <th>OS</th>
                  <th>Arch</th>
                  <th>설치·일</th>
                  <th>활동 분</th>
                </tr>
              </thead>
              <tbody>
                {data.channels.map(ch => (
                  <tr key={ch.key}>
                    <td>
                      <strong>{formatChannelLabel(ch.channel)}</strong>
                    </td>
                    <td>{ch.os}</td>
                    <td>{formatArchLabel(ch.arch)}</td>
                    <td>{formatNum(ch.installDays)}</td>
                    <td>{formatNum(ch.minutes)}분</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>관측된 채널 데이터가 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="버전 업그레이드 전이 (prev_version → app_version)" subtitle="app_version_seen 기준 · 신규 설치 vs 버전 업데이트 경로">
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : data.versionUpgrades.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>이전 버전 → 현재 버전</th>
                  <th>설치·일</th>
                  <th>인식 건수</th>
                </tr>
              </thead>
              <tbody>
                {data.versionUpgrades.map((u, i) => (
                  <tr key={`${u.prevVersion}->${u.appVersion}-${i}`}>
                    <td>
                      <span className={styles.muted}>{u.prevVersion}</span> → <strong>{u.appVersion}</strong>
                    </td>
                    <td>{formatNum(u.installDays)}</td>
                    <td>{formatNum(u.count)}건</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>선택 기간에 버전 전환 기록이 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="인앱 자동 업데이트 퍼널" subtitle="update_action 기준 · 알림 → 설치 → 성공/실패/미루기">
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : data.updateActions.length ? (
          <div className="space-y-4">
            <div className="space-y-2.5">
              {['popup_shown', 'install_started', 'install_succeeded', 'install_failed', 'snoozed', 'release_notes'].map(step => {
                const count = updateSummary.get(step) ?? 0;
                if (count === 0 && !['popup_shown', 'install_started', 'install_succeeded'].includes(step)) return null;
                const pct = Math.round((count / maxUpdateCount) * 100);
                return (
                  <div className={styles.funnelRow} key={step}>
                    <div className={styles.funnelHead}>
                      <span>{UPDATE_STEP_LABELS[step] ?? step}</span>
                      <strong>{formatNum(count)}회</strong>
                    </div>
                    <div className={styles.track}>
                      <div className={styles.fill} style={{ width: `${count > 0 ? Math.max(3, pct) : 0}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>단계</th>
                    <th>업데이트 채널</th>
                    <th>오류 코드</th>
                    <th>횟수</th>
                  </tr>
                </thead>
                <tbody>
                  {data.updateActions.map((u, idx) => (
                    <tr key={`${u.action}-${u.updateChannel}-${u.errorCode}-${idx}`}>
                      <td>{UPDATE_STEP_LABELS[u.action] ?? u.action}</td>
                      <td>{formatChannelLabel(u.updateChannel)}</td>
                      <td>{u.errorCode || <span className={styles.muted}>—</span>}</td>
                      <td>{formatNum(u.count)}회</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <Empty>선택 기간에 업데이트 동작 이벤트가 없습니다.</Empty>
        )}
      </Panel>
    </div>
  );
}
