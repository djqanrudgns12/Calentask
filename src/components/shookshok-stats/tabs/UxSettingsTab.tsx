'use client';

import {
  formatOnboardingStepLabel,
  formatSettingKeyLabel,
  formatSurfaceLabel,
} from '@/lib/shookshok-stats/catalog';
import type { OptionalSectionId, ShookshokStatsData } from '@/lib/shookshok-stats/model';
import { Empty, Panel, SectionErrorState, formatNum } from '../shared';
import styles from '../ShookshokStats.module.css';

export function UxSettingsTab({
  data,
  onRetrySection,
  retrying,
}: {
  data: ShookshokStatsData;
  onRetrySection: (section: OptionalSectionId) => void;
  retrying: boolean;
}) {
  if (data.sections.uxAndRelease === 'error') {
    return (
      <SectionErrorState
        section="uxAndRelease"
        message={data.sectionErrors?.uxAndRelease?.message}
        onRetry={onRetrySection}
        retrying={retrying}
      />
    );
  }

  const maxOnboarding = Math.max(1, ...data.onboardingSteps.map(s => s.count));

  return (
    <div className={styles.twoColumns}>
      <Panel title="온보딩 단계별 퍼널" subtitle="onboarding_step 기준 · 시작부터 완료까지 이탈 확인">
        {data.onboardingSteps.length ? (
          <div className="space-y-3">
            {data.onboardingSteps.map(step => {
              const pct = Math.round((step.count / maxOnboarding) * 100);
              return (
                <div className={styles.funnelRow} key={step.step}>
                  <div className={styles.funnelHead}>
                    <span className="font-semibold">{formatOnboardingStepLabel(step.step)}</span>
                    <strong>
                      {formatNum(step.count)}회 · <small className={styles.muted}>{formatNum(step.installDays)}설치·일</small>
                    </strong>
                  </div>
                  <div className={styles.track}>
                    <div className={styles.fill} style={{ width: `${Math.max(4, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty>선택 기간에 온보딩 진행 이벤트가 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="가장 많이 변경된 설정 키 TOP 15" subtitle="settings_action 기준 · 기본값 개선 인사이트">
        {data.settingsActions.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>설정 항목</th>
                  <th>설치·일</th>
                  <th>변경 횟수</th>
                </tr>
              </thead>
              <tbody>
                {data.settingsActions.slice(0, 15).map(item => {
                  const formatted = formatSettingKeyLabel(item.action, item.settingKey);
                  return (
                    <tr key={`${item.action}:${item.settingKey}`}>
                      <td title={item.settingKey}>
                        <strong>{formatted.label}</strong>
                        <div className="text-ct-micro text-[var(--ct-text-muted)]">{item.settingKey}</div>
                      </td>
                      <td>{formatNum(item.installDays)}</td>
                      <td>{formatNum(item.count)}회</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>선택 기간에 설정 변경 기록이 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="UI 화면 · 도움말 · 치트시트 열람" subtitle="ui_surface_opened 기준 · 사용자 탐색 빈도">
        {data.uiSurfaces.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>화면 · 탭</th>
                  <th>설치·일</th>
                  <th>열람 수</th>
                </tr>
              </thead>
              <tbody>
                {data.uiSurfaces.slice(0, 20).map(row => (
                  <tr key={`${row.surface}:${row.key}`}>
                    <td>
                      <strong>{formatSurfaceLabel(row.surface, row.key)}</strong>
                    </td>
                    <td>{formatNum(row.installDays)}</td>
                    <td>{formatNum(row.count)}회</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>선택 기간에 UI 화면 열람 기록이 없습니다.</Empty>
        )}
      </Panel>

      <Panel title="단축키 커스터마이징 · 일시정지" subtitle="shortcut_changed · hotkeys_paused_toggled · PDF 내보내기">
        {data.shortcutActions.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>단축키 액션</th>
                  <th>설치·일</th>
                  <th>횟수</th>
                </tr>
              </thead>
              <tbody>
                {data.shortcutActions.map(row => (
                  <tr key={`${row.event}:${row.detail}`}>
                    <td>
                      <strong>{formatShortcutLabel(row.event, row.detail)}</strong>
                    </td>
                    <td>{formatNum(row.installDays)}</td>
                    <td>{formatNum(row.count)}회</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>선택 기간에 단축키 관련 변경 기록이 없습니다.</Empty>
        )}
      </Panel>
    </div>
  );
}

function formatShortcutLabel(event: string, detail: string): string {
  if (event === 'shortcut_pdf_exported') return '단축키 치트시트 PDF 내보내기';
  if (event === 'hotkeys_paused_toggled') {
    return detail === 'paused:on' ? '전역 단축키 일시정지 켜기' : '전역 단축키 일시정지 끄기';
  }
  const kind = detail.replace('changed:', '');
  const map: Record<string, string> = {
    custom: '단축키 사용자 지정 변경',
    reset: '단축키 기본값 초기화',
    fkey_verify: '기능키(F1~F12) 충돌/검증',
    conflict: '단축키 충돌 감지',
  };
  return map[kind] ?? `단축키 변경 (${kind})`;
}
