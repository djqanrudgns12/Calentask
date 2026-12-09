'use client';

import { RETURN_GAP_LABELS } from '@/lib/shookshok-stats/catalog';
import type { OptionalSectionId, ShookshokStatsData } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, formatDay, formatNum } from '../shared';
import styles from '../ShookshokStats.module.css';

export function AudienceSection({
  data,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  const aud = data.audience;
  const maxReturn = Math.max(1, ...(aud?.returnBreakdown.map(r => r.count) ?? [1]));
  const maxL7 = Math.max(1, ...(aud?.frequency.l7.map(b => b.count) ?? [1]));
  const maxL28 = Math.max(1, ...(aud?.frequency.l28.map(b => b.count) ?? [1]));

  return (
    <Panel
      title="고유 이용자 · 설치 기반 · 유지율 (v2)"
      subtitle="영구 식별자 없이 기기 안 사용 간격으로 계산한 고유 수 · 재방문 · Dn 유지율 · 사용 빈도"
    >
      {data.sections.audience === 'error' ? (
        <SectionErrorState
          section="audience"
          message={data.sectionErrors?.audience?.message}
          onRetry={onRetrySection}
          retrying={retrying}
        />
      ) : !aud || !aud.hasV2Data ? (
        <Empty>아직 기록 없음(새 판부터)</Empty>
      ) : (
        <div className={styles.v2Wrap}>
          <div className={styles.v2Cards}>
            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>고유 사용 기기</span>
                {aud.coverage.partial && aud.coverage.legacyPct !== null && (
                  <span className={styles.v2Partial}>부분(옛 판 {aud.coverage.legacyPct}%)</span>
                )}
              </div>
              <strong>{aud.uniqueActive === null ? '아직 기록 없음(새 판부터)' : `${formatNum(aud.uniqueActive)}대`}</strong>
              <small>
                {data.days === 'all' ? 'v2 이후 전체 기간 누적 (origin별)' : `선택 기간 ${data.dayCount}일 내 사용 기기`}
                {aud.coverage.pct !== null
                  ? ` · v2 덮개율 ${aud.coverage.pct}% (${formatNum(aud.coverage.v2Events)} / ${formatNum(aud.coverage.totalEvents)}건)`
                  : ''}
              </small>
            </div>

            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>설치 기반 (app_alive)</span>
                {aud.alive.coverage.partial && aud.alive.coverage.legacyPct !== null && (
                  <span className={styles.v2Partial}>부분(옛 판 {aud.alive.coverage.legacyPct}%)</span>
                )}
              </div>
              <strong>
                {aud.alive.hasData && aud.alive.uniqueDevices !== null
                  ? `${formatNum(aud.alive.uniqueDevices)}대`
                  : '아직 기록 없음(새 판부터)'}
              </strong>
              <small>하루 1회 생존 신호 · 오늘 {formatNum(aud.alive.todayAlive)}대</small>
            </div>

            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>달력 이번 주 고유</span>
                {aud.calendarWeek.coverage.partial && aud.calendarWeek.coverage.legacyPct !== null && (
                  <span className={styles.v2Partial}>부분(옛 판 {aud.calendarWeek.coverage.legacyPct}%)</span>
                )}
              </div>
              <strong>
                {aud.calendarWeek.uniqueActive !== null ? `${formatNum(aud.calendarWeek.uniqueActive)}대` : '아직 기록 없음(새 판부터)'}
              </strong>
              <small>{formatDay(aud.calendarWeek.weekStart)} ~ 오늘(월요일 시작)</small>
            </div>

            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>달력 이번 달 고유</span>
                {aud.calendarMonth.coverage.partial && aud.calendarMonth.coverage.legacyPct !== null && (
                  <span className={styles.v2Partial}>부분(옛 판 {aud.calendarMonth.coverage.legacyPct}%)</span>
                )}
              </div>
              <strong>
                {aud.calendarMonth.uniqueActive !== null ? `${formatNum(aud.calendarMonth.uniqueActive)}대` : '아직 기록 없음(새 판부터)'}
              </strong>
              <small>{formatDay(aud.calendarMonth.monthStart)} ~ 오늘</small>
            </div>

            <div className={styles.v2Card}>
              <div className={styles.v2CardHead}>
                <span>고착도 (DAU ÷ 28일 고유)</span>
                {aud.stickiness.coverage28.partial && aud.stickiness.coverage28.legacyPct !== null && (
                  <span className={styles.v2Partial}>부분(옛 판 {aud.stickiness.coverage28.legacyPct}%)</span>
                )}
              </div>
              <strong>{aud.stickiness.pct !== null ? `${aud.stickiness.pct}%` : '아직 기록 없음(새 판부터)'}</strong>
              <small>
                오늘 {formatNum(aud.stickiness.todayActive)}대 ÷ 28일 고유 {formatNum(aud.stickiness.rolling28Unique)}대
              </small>
            </div>
          </div>

          {data.days === 'all' && (
            <div className={styles.v2Origins}>
              <span className={styles.v2OriginsLabel}>누적 시작 구분 (g = 0)</span>
              <span>
                신규 설치 (fresh): <strong>{formatNum(aud.origins.fresh)}</strong>
              </span>
              <span>
                이전 판 업그레이드 (upgrade): <strong>{formatNum(aud.origins.upgrade)}</strong>
              </span>
              <span>
                수집 재활성 (reset): <strong>{formatNum(aud.origins.reset)}</strong>
              </span>
            </div>
          )}

          <div className={styles.twoColumns}>
            <div className={styles.v2Block}>
              <div className={styles.v2BlockHead}>
                <h3>신규 · 재방문 간격 구분</h3>
                <small>선택 기간 내 v2 하루 첫 사용 기준</small>
              </div>
              <div className="space-y-2.5">
                {aud.returnBreakdown.map(row => (
                  <div className={styles.funnelRow} key={row.key}>
                    <div className={styles.funnelHead}>
                      <span>{RETURN_GAP_LABELS[row.key] ?? row.key}</span>
                      <strong>{formatNum(row.count)}</strong>
                    </div>
                    <div className={styles.track}>
                      <div
                        className={styles.fill}
                        style={{ width: `${row.count > 0 ? Math.max(3, Math.round((row.count / maxReturn) * 100)) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.v2Block}>
              <div className={styles.v2BlockHead}>
                <h3>Dn 유지율 (신규 코호트)</h3>
                <small>선택 기간 내 신규 설치(fresh) 후 정확히 n일째 재사용 비율</small>
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>경과일</th>
                      <th>코호트</th>
                      <th>복귀</th>
                      <th>유지율</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aud.retention.map(r => (
                      <tr key={r.day}>
                        <td>
                          <strong>D{r.day}</strong>
                        </td>
                        <td>{r.cohortSize === null ? '기간 부족' : formatNum(r.cohortSize)}</td>
                        <td>{r.retained === null ? '—' : formatNum(r.retained)}</td>
                        <td>{r.rate === null ? '—' : `${r.rate}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className={styles.twoColumns}>
            <div className={styles.v2Block}>
              <div className={styles.v2BlockHead}>
                <h3>L7 (최근 7일 중 사용 일수)</h3>
                <small>
                  최근 28일 기록이 완전한 표본 {formatNum(aud.frequency.matureSampleCount)}건 (누적 중{' '}
                  {formatNum(aud.frequency.warmingSampleCount)}건)
                </small>
              </div>
              <ul className={`${styles.v2Hist} ${styles.v2HistL7}`} aria-label="L7 사용 일수 분포">
                {aud.frequency.l7.map(b => (
                  <li key={b.days} title={`${b.days}일: ${formatNum(b.count)}건`}>
                    <span className={styles.v2HistVal}>{b.count > 0 ? formatNum(b.count) : ''}</span>
                    <span
                      className={styles.v2HistBar}
                      data-empty={b.count === 0}
                      style={{ height: `${b.count > 0 ? Math.max(8, Math.round((b.count / maxL7) * 100)) : 2}%` }}
                    />
                    <span className={styles.v2HistDay}>{b.days}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={styles.v2Block}>
              <div className={styles.v2BlockHead}>
                <h3>L28 (최근 28일 중 사용 일수)</h3>
                <small>L7 · L28 사용 일수 분포</small>
              </div>
              <ul className={`${styles.v2Hist} ${styles.v2HistL28}`} aria-label="L28 사용 일수 분포">
                {aud.frequency.l28.map(b => (
                  <li key={b.days} title={`${b.days}일: ${formatNum(b.count)}건`}>
                    <span
                      className={styles.v2HistBar}
                      data-empty={b.count === 0}
                      style={{ height: `${b.count > 0 ? Math.max(8, Math.round((b.count / maxL28) * 100)) : 2}%` }}
                    />
                    <span className={styles.v2HistDay}>{b.days % 7 === 0 || b.days === 1 ? b.days : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className={styles.v2Note}>
            한계: 재설치·수집 재활성은 새 기기로 셉니다. 시계 역행 사건(−1)은 고유 수에서 빠집니다(제외{' '}
            {formatNum(aud.clockSkewExcluded)}건). 91일을 넘는 이동 구간은 &apos;전체&apos;만 제공합니다.
          </p>
        </div>
      )}
    </Panel>
  );
}
