'use client';

import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  formatArchLabel,
  formatChannelLabel,
  formatDeferReasonLabel,
  formatUpdateActionLabel,
  formatWaitedBucketLabel,
} from '@/lib/shookshok-stats/catalog';
import { isValidShookshokVersion, type OptionalSectionId, type ShookshokStatsData } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, VersionStrip, formatNum } from '../shared';
import styles from '../ShookshokStats.module.css';

const FUNNEL_STEPS = [
  'popup_shown',
  'popup_deferred',
  'popup_resumed',
  'prefetch_ready',
  'install_started',
  'install_launched',
  'install_verified',
  'install_failed',
  'snoozed',
  'release_notes',
];
const ALWAYS_SHOWN_STEPS = new Set(['popup_shown', 'install_started', 'install_launched']);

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
      const k = row.action === 'install_succeeded' ? 'install_launched' : row.action;
      byAction.set(k, (byAction.get(k) ?? 0) + row.count);
    }
    return byAction;
  }, [data.updateActions]);

  const maxUpdateCount = Math.max(1, ...Array.from(updateSummary.values()));
  const um = data.updateMetrics;
  const maxDefer = Math.max(1, ...(um?.deferReasons.map(d => d.count) ?? [1]));
  const maxWait = Math.max(1, ...(um?.resumeWaits.map(w => w.count) ?? [1]));
  const maxStore = Math.max(1, ...(um?.storeActions.map(s => s.count) ?? [1]));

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
                      {isValidShookshokVersion(v.key) && (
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
              {FUNNEL_STEPS.map(step => {
                const count = updateSummary.get(step) ?? 0;
                if (count === 0 && !ALWAYS_SHOWN_STEPS.has(step)) return null;
                const pct = Math.round((count / maxUpdateCount) * 100);
                return (
                  <div className={styles.funnelRow} key={step}>
                    <div className={styles.funnelHead}>
                      <span>{formatUpdateActionLabel(step)}</span>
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
                      <td>{formatUpdateActionLabel(u.action)}</td>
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

      <Panel title="업데이트 관측 · 성공/실패 비율 · 미리 받기" subtitle="install_launched(옛 install_succeeded 포함) 대비 재시작 검증·실패 비율과 미리 받기">
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : um && (um.launched > 0 || um.prefetchReady > 0 || um.verified > 0 || um.failed > 0) ? (
          <div className={styles.v2Kpis}>
            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>설치 프로그램 실행</span>
              </div>
              <strong>{formatNum(um.launched)}회</strong>
              <small>v2 {formatNum(um.launchedV2)}회 · 옛 판 {formatNum(um.launchedLegacy)}회</small>
            </div>
            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>재시작 검증 성공률</span>
              </div>
              <strong>{um.verifiedRate !== null ? `${um.verifiedRate}%` : '아직 기록 없음(새 판부터)'}</strong>
              <small>검증 {formatNum(um.verified)}회 / 실행 {formatNum(um.launched)}회</small>
            </div>
            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>설치 실패율</span>
              </div>
              <strong>{um.failedRate !== null ? `${um.failedRate}%` : '—'}</strong>
              <small>실패 {formatNum(um.failed)}회 / 실행 {formatNum(um.launched)}회</small>
            </div>
            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>미리 받기 완료</span>
              </div>
              <strong>{formatNum(um.prefetchReady)}회</strong>
              <small>백그라운드 검증 완료(Ready)</small>
            </div>
          </div>
        ) : (
          <Empty>아직 기록 없음(새 판부터)</Empty>
        )}
      </Panel>

      <Panel title="팝업 보류 사유 · 재개 대기 시간" subtitle="popup_deferred(reason) 및 popup_resumed(waited_bucket) 분포">
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : um && (um.deferReasons.length > 0 || um.resumeWaits.length > 0) ? (
          <div className="space-y-4">
            <div>
              <h3 className={styles.v2Subhead}>보류 사유 (popup_deferred)</h3>
              {um.deferReasons.length ? (
                <div className="space-y-2.5">
                  {um.deferReasons.map(d => (
                    <div className={styles.funnelRow} key={d.reason}>
                      <div className={styles.funnelHead}>
                        <span>{formatDeferReasonLabel(d.reason)}</span>
                        <strong>{formatNum(d.count)}회</strong>
                      </div>
                      <div className={styles.track}>
                        <div className={styles.fill} style={{ width: `${Math.max(3, Math.round((d.count / maxDefer) * 100))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>아직 기록 없음(새 판부터)</Empty>
              )}
            </div>
            <div>
              <h3 className={styles.v2Subhead}>재개 대기 시간 (popup_resumed)</h3>
              {um.resumeWaits.length ? (
                <div className="space-y-2.5">
                  {um.resumeWaits.map(w => (
                    <div className={styles.funnelRow} key={w.bucket}>
                      <div className={styles.funnelHead}>
                        <span>{formatWaitedBucketLabel(w.bucket)}</span>
                        <strong>{formatNum(w.count)}회</strong>
                      </div>
                      <div className={styles.track}>
                        <div className={styles.fill} style={{ width: `${Math.max(3, Math.round((w.count / maxWait) * 100))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>아직 기록 없음(새 판부터)</Empty>
              )}
            </div>
          </div>
        ) : (
          <Empty>아직 기록 없음(새 판부터)</Empty>
        )}
      </Panel>

      <Panel title="Microsoft Store 업데이트 행동" subtitle="StoreContext 확인 · 설치 시작 · 성공/실패 · Store 열기">
        {data.sections.uxAndRelease === 'error' ? (
          <SectionErrorState
            section="uxAndRelease"
            message={data.sectionErrors?.uxAndRelease?.message}
            onRetry={onRetrySection}
            retrying={retrying}
          />
        ) : um && um.storeActions.length ? (
          <div className="space-y-2.5">
            {um.storeActions.map(st => (
              <div className={styles.funnelRow} key={st.action}>
                <div className={styles.funnelHead}>
                  <span>{formatUpdateActionLabel(st.action)}</span>
                  <strong>
                    {formatNum(st.count)}회 · {formatNum(st.installDays)} 설치·일
                  </strong>
                </div>
                <div className={styles.track}>
                  <div className={styles.fill} style={{ width: `${Math.max(3, Math.round((st.count / maxStore) * 100))}%` }} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty>아직 기록 없음(새 판부터)</Empty>
        )}
      </Panel>
    </div>
  );
}
