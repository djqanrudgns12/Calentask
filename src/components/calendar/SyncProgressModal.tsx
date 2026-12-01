'use client'

import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Cloud,
  Calendar,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ArrowRight,
  AlertTriangle,
  Minus,
  SkipForward,
  Ban,
} from 'lucide-react'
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

type LogStatus = 'synced' | 'skipped' | 'failed' | 'task_skipped' | 'failed_retry' | 'failed_permanent' | 'auth'

const STATUS_ICON: Record<string, string> = {
  synced: '✅',
  skipped: '⏸️',
  failed: '❌',
  failed_retry: '🔄',
  failed_permanent: '⛔',
  auth: '🔐',
  task_skipped: '⏭️',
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
  synced: 'text-emerald-400',
  skipped: 'text-blue-300',
  failed: 'text-red-400',
  failed_retry: 'text-amber-300',
  failed_permanent: 'text-rose-400',
  auth: 'text-rose-400',
  task_skipped: 'text-slate-500',
}

function providerName(provider?: ProviderId): string {
  return provider === 'naver_caldav' ? '네이버 캘린더' : 'Google 캘린더'
}

function runningTitle(job: UnifiedSyncJob): string {
  const p = providerName(job.provider)
  switch (job.kind) {
    case 'SEED_PULL':
      return `${p} 일정 가져오는 중...`
    case 'SEED_PUSH':
      return `${p}로 초기 일정 내보내는 중...`
    case 'ROUTE_MIGRATE':
      return `${p} 캘린더 이동 처리 중...`
    case 'FORCE':
      return `${p} 전체 재전송 중...`
    case 'RETRY':
      return `${p} 실패 항목 재시도 중...`
    default:
      return `${p} 동기화 진행 중...`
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
  const logEndRef = useRef<HTMLDivElement>(null)

  const jobList = Object.values(jobsByConnection)

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [job?.processed])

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
  const skippedCount = job.task_skipped ?? job.skipped ?? 0
  const unchangedCount = job.task_skipped !== undefined ? job.skipped : 0

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-h-[90dvh] flex flex-col"
      >
        <div className="p-6 md:p-7 relative overflow-y-auto flex-1 min-h-0">
          <button
            onClick={closePanel}
            title="최소화 (동기화는 계속 진행됩니다)"
            className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>

          {/* 다중 연결 동시 실행 시 프로바이더 전환 탭 */}
          {jobList.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 mb-5 pr-6 flex-wrap">
              {jobList.map((j) => {
                const slot = jobSlotKey(j)
                const isActive = jobSlotKey(job) === slot
                const pct = j.total > 0 ? Math.min(Math.round((j.processed / j.total) * 100), 100) : 0
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setActiveSlotKey(slot)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                      isActive
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {j.provider === 'naver_caldav' ? 'Naver' : 'Google'} {pct}%
                  </button>
                )
              })}
            </div>
          )}

          {/* Header Icons */}
          <div className="flex items-center justify-center gap-4 mb-5">
            <div className="w-12 h-12 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-500 shadow-sm">
              <Cloud className="w-6 h-6" />
            </div>
            <div className="text-slate-300">
              <ArrowRight className={`w-5 h-5 ${inFlight ? 'animate-pulse text-indigo-400' : ''}`} />
            </div>
            <div
              className={`w-12 h-12 rounded-full flex items-center justify-center shadow-sm ${
                job.provider === 'naver_caldav'
                  ? 'bg-emerald-50 text-[#03C75A]'
                  : 'bg-blue-50 text-blue-600'
              }`}
            >
              <Calendar className="w-6 h-6" />
            </div>
          </div>

          {/* Title */}
          <div className="text-center mb-4">
            <h3 className="text-lg md:text-xl font-bold text-slate-900">
              {job.status === 'RUNNING' && runningTitle(job)}
              {job.status === 'PAUSED' && `${providerName(job.provider)} 이어서 진행 대기...`}
              {job.status === 'SUCCEEDED' && job.failed === 0 && '모든 일정이 동기화되었습니다!'}
              {job.status === 'SUCCEEDED' && job.failed > 0 && '일부 일정 동기화 실패'}
              {job.status === 'FAILED' && '동기화 중 오류 발생'}
              {job.status === 'CANCELLED' && '동기화를 중단했습니다'}
            </h3>

            {job.total > 0 && (
              <p className="text-sm font-medium text-slate-500 mt-1.5">
                {job.processed} / {job.total} ({percentage}%)
              </p>
            )}

            {inFlight && (
              <p className="text-xs text-slate-400 mt-1">
                창을 닫아도 동기화는 서버에서 계속 진행됩니다.
              </p>
            )}
          </div>

          {/* Progress Bar */}
          <div className="relative h-3.5 bg-slate-100 rounded-full overflow-hidden mb-4 shadow-inner">
            <motion.div
              className={`absolute top-0 left-0 h-full rounded-full ${
                job.status === 'FAILED'
                  ? 'bg-red-500'
                  : job.status === 'CANCELLED'
                    ? 'bg-slate-400'
                    : job.status === 'SUCCEEDED' && job.failed === 0
                      ? 'bg-emerald-500'
                      : job.failed > 0
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-blue-500 to-indigo-600'
              }`}
              initial={{ width: 0 }}
              animate={{ width: `${percentage}%` }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            />
            {inFlight && (
              <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-r from-transparent via-white/30 to-transparent -translate-x-full animate-[shimmer_1.5s_infinite]" />
            )}
          </div>

          {/* 4-stat grid */}
          <div className="grid grid-cols-4 gap-1.5 text-[11px] font-medium text-slate-600 mb-4">
            <StatCell
              icon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
              label="동기화"
              value={job.synced}
            />
            <StatCell
              icon={<SkipForward className="w-3.5 h-3.5 text-blue-400" />}
              label="변경 없음"
              value={unchangedCount}
            />
            <StatCell
              icon={<Ban className="w-3.5 h-3.5 text-slate-400" />}
              label="건너뜀"
              value={skippedCount}
            />
            <StatCell
              icon={<XCircle className="w-3.5 h-3.5 text-red-400" />}
              label="실패"
              value={job.failed}
            />
          </div>

          {notBumpedCount > 0 && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                강제 재전송 중 Google에서 수정 시각이 갱신되지 않은 항목 {notBumpedCount}건이 있습니다(외부 미러에서는 변경으로 인식되지 않을 수 있습니다).
              </span>
            </div>
          )}

          {job.status === 'PAUSED' && (
            <div className="mb-4 rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2.5 text-xs text-indigo-900 flex items-center justify-between gap-2">
              <span>실행 시간 분할로 잠시 멈췄습니다. 약 {pauseCountdown}초 후 자동 이어하기됩니다.</span>
              <Button
                size="sm"
                onClick={() => void resume(job.connection_id ?? undefined)}
                disabled={isSubmitting}
                className="h-7 px-2.5 text-[11px] shrink-0"
              >
                지금 이어하기
              </Button>
            </div>
          )}

          {/* 실시간 로그 피드 */}
          {recentLog.length > 0 && (
            <div className="bg-slate-900 rounded-lg p-3 mb-4 max-h-36 overflow-y-auto font-mono text-[11px] leading-relaxed scroll-smooth">
              {recentLog.map((entry, idx) => {
                const st = (entry.status || entry.outcome || 'synced') as LogStatus
                return (
                  <div
                    key={`${entry.title}-${idx}`}
                    className={`flex items-start gap-1.5 py-0.5 ${STATUS_CLASS[st] ?? 'text-slate-400'}`}
                  >
                    <span className="shrink-0">{STATUS_ICON[st] ?? '•'}</span>
                    <span className="truncate">
                      &quot;{entry.title || '일정'}&quot; → {STATUS_LABEL[st] ?? st}
                      {entry.error && <span className="text-red-300 ml-1">({entry.error})</span>}
                    </span>
                  </div>
                )
              })}
              <div ref={logEndRef} />
            </div>
          )}

          {job.status === 'SUCCEEDED' && job.failed === 0 && (
            <div className="flex items-center justify-center gap-2 text-emerald-600 font-bold mb-2 text-sm">
              <CheckCircle2 className="w-5 h-5" />
              동기화가 성공적으로 완료되었습니다!
            </div>
          )}

          {job.status === 'FAILED' && job.error_message && (
            <div className="mb-4 bg-red-50 border border-red-100 rounded-lg p-3 text-xs text-red-600">
              {job.error_message}
            </div>
          )}

          {/* 실패 목록 */}
          {failedItems.length > 0 && (
            <div className="mb-4 bg-red-50 border border-red-100 rounded-lg p-3 max-h-32 overflow-y-auto">
              <h4 className="text-xs font-bold text-red-600 mb-2 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                실패 사유 ({failedItems.length}건)
              </h4>
              <ul className="space-y-1.5">
                {failedItems.map((item, idx) => {
                  const aid = item.activity_id || item.id || String(idx)
                  return (
                    <li
                      key={`${aid}-${idx}`}
                      className="text-xs text-slate-700 bg-white p-2 rounded shadow-sm border border-red-50"
                    >
                      <span className="font-semibold">{item.title || '일정'}</span>
                      <p className="text-red-500 mt-0.5 line-clamp-2">{item.error || '알 수 없는 오류'}</p>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* 액션 */}
          <div className="mt-4 space-y-2.5">
            {inFlight ? (
              <>
                <Button onClick={closePanel} className="w-full bg-indigo-600 hover:bg-indigo-700">
                  백그라운드에서 계속하기
                </Button>
                <Button
                  onClick={() => void cancel(job.id, job.connection_id ?? undefined)}
                  disabled={isSubmitting}
                  variant="outline"
                  className="w-full"
                >
                  동기화 중단
                </Button>
              </>
            ) : (
              <>
                {failedItems.length > 0 && (
                  <Button
                    onClick={() =>
                      void retryFailed(
                        failedItems.map((i) => i.activity_id || i.id).filter((x): x is string => Boolean(x)),
                        job.connection_id ?? undefined
                      )
                    }
                    disabled={isSubmitting}
                    className="w-full bg-indigo-600 hover:bg-indigo-700"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    실패한 항목만 다시 시도 ({failedItems.length}건)
                  </Button>
                )}
                {(job.status === 'FAILED' || job.status === 'CANCELLED') && (
                  <Button
                    onClick={() =>
                      void start({ restart: true, connectionId: job.connection_id ?? undefined })
                    }
                    disabled={isSubmitting}
                    className="w-full bg-indigo-600 hover:bg-indigo-700"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    처음부터 다시 시도
                  </Button>
                )}
                <Button onClick={closePanel} variant="outline" className="w-full">
                  닫기
                </Button>
              </>
            )}
          </div>
        </div>
      </motion.div>
      <style
        dangerouslySetInnerHTML={{
          __html: `@keyframes shimmer { 100% { transform: translateX(100%); } }`,
        }}
      />
    </div>
  )
}

function StatCell({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex flex-col items-center gap-0.5 bg-slate-50 rounded-lg py-2">
      <span className="flex items-center gap-1">
        {icon}
        <span className="font-bold text-slate-800">{value}</span>
      </span>
      <span className="text-[10px] text-slate-500">{label}</span>
    </div>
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
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          onClick={() => openPanel(jobSlotKey(inFlightJobs[0]))}
          className={`fixed ${positionClass} z-[55] flex items-center gap-3 pl-3 pr-4 py-2.5 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-full shadow-lg hover:shadow-xl transition-shadow`}
        >
          <span className="relative flex items-center justify-center w-8 h-8">
            <svg className="w-8 h-8 -rotate-90" viewBox="0 0 32 32">
              <circle cx="16" cy="16" r="13" fill="none" stroke="#e2e8f0" strokeWidth="4" />
              <circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="#4f46e5"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={`${(percentage / 100) * 81.7} 81.7`}
              />
            </svg>
            <RefreshCw className="absolute w-3.5 h-3.5 text-indigo-600 animate-spin" />
          </span>
          <span className="text-left">
            <span className="block text-xs font-bold text-slate-800">{titleText}</span>
            <span className="block text-[10px] text-slate-500">{subtitleText}</span>
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  )
}

export type { SyncJob }
