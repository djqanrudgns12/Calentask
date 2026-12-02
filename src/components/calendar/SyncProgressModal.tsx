'use client'

import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  MacIcon,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useCalendarStore } from '@/store/useCalendarStore'
import {
  useSyncJobStore,
  isJobInFlight,
  jobSlotKey,
  type UnifiedSyncJob,
} from '@/store/useSyncJobStore'
import { useSyncJobControls } from '@/hooks/useSyncJob'
import type { SyncJob } from '@/lib/google/exportJob'
import type { ProviderId } from '@/lib/sync/types'

type LogStatus =
  | 'synced'
  | 'skipped'
  | 'failed'
  | 'task_skipped'
  | 'failed_retry'
  | 'failed_permanent'
  | 'auth'

const STATUS_ICON: Record<string, UiGlyphKey> = {
  synced: 'checkCircle',
  skipped: 'clock',
  failed: 'alert',
  failed_retry: 'refresh',
  failed_permanent: 'close',
  auth: 'lock',
  task_skipped: 'chevronRight',
}

const STATUS_LABEL: Record<string, string> = {
  synced: '동기화 완료',
  skipped: '변경 없음 (건너뜀)',
  failed: '실패',
  failed_retry: '재시도 대기',
  failed_permanent: '건너뜀 (영구 오류)',
  auth: '인증 필요',
  task_skipped: '할 일 (대상 아님)',
}

const STATUS_CLASS: Record<string, string> = {
  synced: 'text-[var(--ct-success)]',
  skipped: 'text-[var(--ct-accent)]',
  failed: 'text-[var(--ct-danger)]',
  failed_retry: 'text-[var(--ct-warning)]',
  failed_permanent: 'text-[var(--ct-danger)]',
  auth: 'text-[var(--ct-danger)]',
  task_skipped: 'text-[var(--ct-text-muted)]',
}

function providerName(provider?: ProviderId): string {
  return provider === 'naver_caldav' ? '네이버 캘린더' : 'Google 캘린더'
}

function runningTitle(job: UnifiedSyncJob): string {
  const p = providerName(job.provider)
  switch (job.kind) {
    case 'SEED_PULL':
      return `${p} 일정 가져오는 중…`
    case 'SEED_PUSH':
      return `${p}로 초기 일정 내보내는 중…`
    case 'ROUTE_MIGRATE':
      return `${p} 캘린더 이동 처리 중…`
    case 'FORCE':
      return `${p} 전체 재전송 중…`
    case 'RETRY':
      return `${p} 실패 항목 재시도 중…`
    default:
      return `${p} 동기화 진행 중…`
  }
}

export function SyncProgressModal() {
  const jobsByConnection = useSyncJobStore((s) => s.jobsByConnection)
  const job = useSyncJobStore((s) => s.job)
  const setActiveSlotKey = useSyncJobStore((s) => s.setActiveSlotKey)
  const isPanelOpen = useSyncJobStore((s) => s.isPanelOpen)
  const closePanel = useSyncJobStore((s) => s.closePanel)
  const isSubmitting = useSyncJobStore((s) => s.isSubmitting)
  const { start, retryFailed, resume, cancel } = useSyncJobControls()

  const pauseKey = job ? `${job.id}:${job.status}:${job.processed}` : ''
  const [pauseState, setPauseState] = useState<{ key: string; seconds: number }>({
    key: '',
    seconds: 5,
  })
  const pauseCountdown = pauseState.key === pauseKey ? pauseState.seconds : 5

  const jobList = Object.values(jobsByConnection)

  useEffect(() => {
    if (!isPanelOpen || job?.status !== 'PAUSED' || !pauseKey) return
    const timer = setInterval(() => {
      setPauseState((prev) => {
        const cur = prev.key === pauseKey ? prev.seconds : 5
        return { key: pauseKey, seconds: cur > 1 ? cur - 1 : 5 }
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [isPanelOpen, job?.status, pauseKey])

  if (!isPanelOpen || !job) return null

  const inFlight = isJobInFlight(job.status)
  const percentage =
    job.total > 0 ? Math.min(Math.round((job.processed / job.total) * 100), 100) : 0
  const failedItems = job.failed_items || []
  const recentLog = job.recent_log || []
  const notBumpedCount = job.not_bumped ?? 0
  const hasV2Unchanged = job.unchanged !== undefined
  const unchangedCount = hasV2Unchanged
    ? (job.unchanged ?? 0)
    : job.task_skipped !== undefined
      ? job.skipped
      : 0
  const skippedCount = hasV2Unchanged
    ? (job.skipped ?? 0)
    : (job.task_skipped ?? job.skipped ?? 0)

  const progressBarClass =
    job.status === 'FAILED'
      ? 'bg-[var(--ct-danger)]'
      : job.status === 'CANCELLED'
        ? 'bg-[var(--ct-text-muted)]'
        : job.status === 'SUCCEEDED' && job.failed === 0
          ? 'bg-[var(--ct-success)]'
          : job.failed > 0
            ? 'bg-[var(--ct-warning)]'
            : 'bg-[var(--ct-accent)]'

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md ct-modal-surface rounded-[var(--ct-radius-panel)] overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="p-5 md:p-6 relative overflow-y-auto flex-1 min-h-0">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={closePanel}
            title="최소화 (동기화는 계속 진행됩니다)"
            aria-label="최소화"
            className="absolute top-3.5 right-3.5 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
          >
            <UiIcon name="chevronDown" size={16} />
          </Button>

          {/* 다중 연결 동시 실행 시 프로바이더 전환 탭 */}
          {jobList.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 mb-5 pr-8 flex-wrap">
              {jobList.map((j) => {
                const slot = jobSlotKey(j)
                const isActive = jobSlotKey(job) === slot
                const pct =
                  j.total > 0 ? Math.min(Math.round((j.processed / j.total) * 100), 100) : 0
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setActiveSlotKey(slot)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-[var(--ct-radius-pill)] border px-2.5 py-1 text-ct-control-sm font-semibold transition-colors whitespace-nowrap shrink-0 ct-tnum',
                      isActive
                        ? 'border-transparent bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)]'
                        : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                    )}
                  >
                    {j.provider === 'naver_caldav' ? 'Naver' : 'Google'} {pct}%
                  </button>
                )
              })}
            </div>
          )}

          {/* 헤더 아이콘 브리지 */}
          <div className="flex items-center justify-center gap-3.5 mb-4">
            <MacIcon kind="app-icon" size={38} alt="Calentask" />
            <UiIcon
              name="chevronRight"
              size={18}
              className={cn(
                'text-[var(--ct-text-muted)]',
                inFlight && 'text-[var(--ct-accent)] animate-pulse',
              )}
            />
            <MacIcon
              kind={job.provider === 'naver_caldav' ? 'naver' : 'google'}
              size={38}
              alt={providerName(job.provider)}
            />
          </div>

          {/* 제목 */}
          <div className="text-center mb-4">
            <h3 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] tracking-[-0.015em]">
              {job.status === 'RUNNING' && runningTitle(job)}
              {job.status === 'PAUSED' && `${providerName(job.provider)} 이어서 진행 대기…`}
              {job.status === 'SUCCEEDED' && job.failed === 0 && '모든 일정이 동기화되었습니다'}
              {job.status === 'SUCCEEDED' && job.failed > 0 && '일부 일정 동기화 실패'}
              {job.status === 'FAILED' && '동기화 중 오류 발생'}
              {job.status === 'CANCELLED' && '동기화를 중단했습니다'}
            </h3>

            {job.total > 0 && (
              <p className="text-ct-body font-medium text-[var(--ct-text-secondary)] mt-1 ct-tnum">
                {job.processed} / {job.total} ({percentage}%)
              </p>
            )}

            {inFlight && (
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-1">
                창을 닫아도 동기화는 서버에서 계속 진행됩니다.
              </p>
            )}
            {job.provider === 'naver_caldav' && (
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-1">
                반영 후 네이버 캘린더 앱을 아래로 당겨 새로고침하면 바로 표시됩니다.
              </p>
            )}
          </div>

          {/* 진행률 바 */}
          <div className="relative h-2.5 bg-[var(--ct-bg-subtle)] rounded-full overflow-hidden mb-4 border border-[var(--ct-border-hairline)]">
            {job.total === 0 && inFlight ? (
              <motion.div
                className={cn('absolute top-0 left-0 h-full w-1/3 rounded-full', progressBarClass)}
                animate={{ x: ['-100%', '300%'] }}
                transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
              />
            ) : (
              <motion.div
                className={cn('absolute top-0 left-0 h-full rounded-full', progressBarClass)}
                initial={{ width: 0 }}
                animate={{ width: `${percentage}%` }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              />
            )}
          </div>

          {/* 4-stat grid */}
          <div className="grid grid-cols-4 gap-2 mb-4">
            <StatCell icon="checkCircle" tone="success" label="동기화" value={job.synced} />
            <StatCell icon="clock" tone="accent" label="변경 없음" value={unchangedCount} />
            <StatCell icon="chevronRight" tone="muted" label="건너뜀" value={skippedCount} />
            <StatCell icon="alert" tone="danger" label="실패" value={job.failed} />
          </div>

          {notBumpedCount > 0 && (
            <div className="mb-4 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] px-3 py-2 text-ct-meta text-[var(--ct-warning)] flex items-start gap-2">
              <UiIcon name="alert" size={14} className="shrink-0 mt-0.5" />
              <span>
                강제 재전송 중 Google에서 수정 시각이 갱신되지 않은 항목 {notBumpedCount}건이
                있습니다.
              </span>
            </div>
          )}

          {job.status === 'PAUSED' && (
            <div className="mb-4 rounded-[var(--ct-radius-card)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] px-3 py-2.5 text-ct-meta text-[var(--ct-text-primary)] flex items-center justify-between gap-2">
              <span className="ct-tnum">
                실행 시간 분할로 잠시 멈췄습니다. 약 {pauseCountdown}초 후 자동 이어하기됩니다.
              </span>
              <Button
                type="button"
                size="xs"
                onClick={() => void resume(job.connection_id ?? undefined)}
                disabled={isSubmitting}
                className="whitespace-nowrap shrink-0"
              >
                지금 이어하기
              </Button>
            </div>
          )}

          {/* 실시간 로그 피드 */}
          {recentLog.length > 0 && (
            <SurfaceWell className="p-2.5 mb-4 max-h-36 overflow-y-auto font-mono text-ct-micro leading-relaxed space-y-1">
              {recentLog.map((entry, idx) => {
                const st = (entry.status || entry.outcome || 'synced') as LogStatus
                const iconName = STATUS_ICON[st] ?? 'refresh'
                return (
                  <div
                    key={`${entry.title}-${idx}`}
                    className={cn(
                      'flex items-start gap-1.5',
                      STATUS_CLASS[st] ?? 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    <UiIcon name={iconName} size={12} className="mt-0.5 shrink-0" />
                    <span className="min-w-0 truncate">
                      &quot;{entry.title || '일정'}&quot; → {STATUS_LABEL[st] ?? st}
                      {entry.error && (
                        <span className="text-[var(--ct-danger)] ml-1">({entry.error})</span>
                      )}
                    </span>
                  </div>
                )
              })}
            </SurfaceWell>
          )}

          {job.status === 'SUCCEEDED' && job.failed === 0 && (
            <div className="flex items-center justify-center gap-1.5 text-[var(--ct-success)] font-semibold mb-3 text-ct-body">
              <UiIcon name="checkCircle" size={16} />
              동기화가 성공적으로 완료되었습니다
            </div>
          )}

          {job.status === 'FAILED' && job.error_message && (
            <div className="mb-4 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 text-ct-meta text-[var(--ct-danger)]">
              {job.error_message}
            </div>
          )}

          {/* 실패 목록 */}
          {failedItems.length > 0 && (
            <div className="mb-4 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 max-h-36 overflow-y-auto space-y-2">
              <h4 className="text-ct-control font-semibold text-[var(--ct-danger)] flex items-center gap-1.5">
                <UiIcon name="alert" size={13} />
                실패 사유
                <Badge variant="danger" className="ct-tnum whitespace-nowrap shrink-0">
                  {failedItems.length}건
                </Badge>
              </h4>
              <ul className="space-y-1.5">
                {failedItems.map((item, idx) => {
                  const aid = item.activity_id || item.id || String(idx)
                  return (
                    <li key={`${aid}-${idx}`}>
                      <SurfacePanel className="p-2 text-ct-body">
                        <span className="font-semibold text-[var(--ct-text-primary)] block truncate">
                          {item.title || '일정'}
                        </span>
                        <p className="text-ct-meta text-[var(--ct-danger)] mt-0.5 line-clamp-2">
                          {item.error || '알 수 없는 오류'}
                        </p>
                      </SurfacePanel>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* 액션 */}
          <div className="mt-4 space-y-2">
            {inFlight ? (
              <>
                <Button
                  type="button"
                  onClick={closePanel}
                  className="w-full whitespace-nowrap shrink-0"
                >
                  백그라운드에서 계속하기
                </Button>
                <Button
                  type="button"
                  onClick={() => void cancel(job.id, job.connection_id ?? undefined)}
                  disabled={isSubmitting}
                  variant="outline"
                  className="w-full whitespace-nowrap shrink-0"
                >
                  동기화 중단
                </Button>
              </>
            ) : (
              <>
                {failedItems.length > 0 && (
                  <Button
                    type="button"
                    onClick={() =>
                      void retryFailed(
                        failedItems
                          .map((i) => i.activity_id || i.id)
                          .filter((x): x is string => Boolean(x)),
                        job.connection_id ?? undefined,
                      )
                    }
                    disabled={isSubmitting}
                    variant="accent"
                    className="w-full whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="refresh" size={14} />
                    실패한 항목만 다시 시도 ({failedItems.length}건)
                  </Button>
                )}
                {(job.status === 'FAILED' || job.status === 'CANCELLED') && (
                  <Button
                    type="button"
                    onClick={() =>
                      void start({ restart: true, connectionId: job.connection_id ?? undefined })
                    }
                    disabled={isSubmitting}
                    variant="accent"
                    className="w-full whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="refresh" size={14} />
                    처음부터 다시 시도
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={closePanel}
                  variant="outline"
                  className="w-full whitespace-nowrap shrink-0"
                >
                  닫기
                </Button>
              </>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  )
}

function StatCell({
  icon,
  tone,
  label,
  value,
}: {
  icon: UiGlyphKey
  tone: 'success' | 'accent' | 'muted' | 'danger'
  label: string
  value: number
}) {
  const toneClass =
    tone === 'success'
      ? 'text-[var(--ct-success)]'
      : tone === 'accent'
        ? 'text-[var(--ct-accent)]'
        : tone === 'danger'
          ? 'text-[var(--ct-danger)]'
          : 'text-[var(--ct-text-muted)]'

  return (
    <SurfaceWell className="flex flex-col items-center gap-0.5 py-2 px-1">
      <span className="flex items-center gap-1">
        <UiIcon name={icon} size={13} className={toneClass} />
        <span className="font-semibold text-ct-body text-[var(--ct-text-primary)] ct-tnum">
          {value}
        </span>
      </span>
      <span className="text-ct-micro text-[var(--ct-text-muted)] whitespace-nowrap shrink-0">
        {label}
      </span>
    </SurfaceWell>
  )
}

/**
 * 최소화 플로팅 Pill (FAB 비충돌 좌표 + z-[55] 계층 준수).
 * 2개 잡이 동시 진행 중일 때는 단일 합산 Pill로 묶는다.
 */
export function SyncStatusPill() {
  const jobsByConnection = useSyncJobStore((s) => s.jobsByConnection)
  const isPanelOpen = useSyncJobStore((s) => s.isPanelOpen)
  const openPanel = useSyncJobStore((s) => s.openPanel)
  const viewMode = useCalendarStore((s) => s.viewMode)

  const inFlightJobs = Object.values(jobsByConnection).filter((j) => isJobInFlight(j.status))
  const visible = inFlightJobs.length > 0 && !isPanelOpen

  const isCalendarView = ['monthly', 'weekly', 'list', 'semester'].includes(viewMode)
  const positionClass = isCalendarView
    ? 'bottom-[calc(9.5rem+env(safe-area-inset-bottom))] right-4 md:bottom-10 md:right-28'
    : 'bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 md:bottom-8 md:right-8'

  let percentage = 0
  let titleText = ''
  let subtitleText = ''

  if (inFlightJobs.length > 1) {
    const sumTotal = inFlightJobs.reduce((acc, j) => acc + Math.max(j.total, 0), 0)
    const sumProc = inFlightJobs.reduce((acc, j) => acc + Math.max(j.processed, 0), 0)
    percentage = sumTotal > 0 ? Math.min(Math.round((sumProc / sumTotal) * 100), 100) : 0
    titleText = `캘린더 ${inFlightJobs.length}곳 동기화 중 · ${percentage}%`
    subtitleText = `${sumProc} / ${sumTotal}`
  } else if (inFlightJobs.length === 1) {
    const single = inFlightJobs[0]
    percentage =
      single.total > 0 ? Math.min(Math.round((single.processed / single.total) * 100), 100) : 0
    const pName = single.provider === 'naver_caldav' ? '네이버 동기화' : '구글 동기화'
    titleText = `${pName} ${percentage}%`
    subtitleText = `${single.processed} / ${single.total}`
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          onClick={() => openPanel(jobSlotKey(inFlightJobs[0]))}
          className={cn(
            'fixed z-[55] flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-[var(--ct-radius-pill)] bg-[var(--ct-bg-elevated)] border border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-modal)] transition-colors hover:bg-[var(--ct-bg-hover)] whitespace-nowrap shrink-0',
            positionClass,
          )}
        >
          <span className="relative flex items-center justify-center size-7 shrink-0">
            <svg className="size-7 -rotate-90" viewBox="0 0 32 32">
              <circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="var(--ct-border-hairline)"
                strokeWidth="3.5"
              />
              <circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="var(--ct-accent)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={`${(percentage / 100) * 81.7} 81.7`}
              />
            </svg>
            <RefreshCw className="absolute size-3 text-[var(--ct-accent)] animate-spin" />
          </span>
          <span className="text-left">
            <span className="block text-ct-control-sm font-semibold text-[var(--ct-text-primary)] ct-tnum">
              {titleText}
            </span>
            <span className="block text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
              {subtitleText}
            </span>
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  )
}

export type { SyncJob }
