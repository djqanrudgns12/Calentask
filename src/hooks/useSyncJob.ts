'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import {
  useSyncJobStore,
  isJobInFlight,
  jobSlotKey,
  type UnifiedSyncJob,
} from '@/store/useSyncJobStore'
import type { IntegrationsHubState } from '@/app/actions/syncIntegrations'
import type { ProviderId } from '@/lib/sync/types'
import { scheduleIdleTask } from '@/lib/scheduleIdleTask'

const STALE_HEARTBEAT_MS = 120_000
const POLL_INTERVAL_MS = 4000
const PAUSED_AUTO_RESUME_DELAY_MS = 2500
const LINK_INVALIDATE_THROTTLE_MS = 2500

async function postJob(body: Record<string, unknown>): Promise<UnifiedSyncJob | null> {
  const res = await fetch('/api/calendar/sync/job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}))
    throw new Error(detail.error || '동기화 요청에 실패했습니다.')
  }
  const data = await res.json()
  return (data.job as UnifiedSyncJob) ?? null
}

async function fetchJobsSnapshot(): Promise<UnifiedSyncJob[]> {
  const res = await fetch('/api/calendar/sync/job')
  if (!res.ok) return []
  const data = await res.json()
  const list: UnifiedSyncJob[] = []
  if (Array.isArray(data.jobs)) {
    for (const row of data.jobs) {
      const connMeta = row.calendar_connections as { provider?: ProviderId; account_display?: string | null } | undefined
      list.push({
        ...row,
        provider: row.provider || connMeta?.provider || 'google',
        account_display: row.account_display ?? connMeta?.account_display ?? null,
      })
    }
  }
  if (list.length === 0 && data.job) {
    list.push({
      ...data.job,
      provider: data.job.provider || 'google',
    })
  }
  return list
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

function isStalled(job: UnifiedSyncJob): boolean {
  if (job.status === 'PAUSED') return true
  if (job.status !== 'RUNNING') return false
  return Date.now() - new Date(job.heartbeat_at).getTime() > STALE_HEARTBEAT_MS
}

function providerLabel(provider?: ProviderId): string {
  return provider === 'naver_caldav' ? '네이버 캘린더' : 'Google 캘린더'
}

/**
 * 구글 v1 + 하이브리드 v2(calendar_sync_jobs) 동기화 작업을 실시간 구독하고 제어한다.
 */
export function useSyncJobSubscription() {
  const queryClient = useQueryClient()
  const setJobs = useSyncJobStore((s) => s.setJobs)
  const upsertJob = useSyncJobStore((s) => s.upsertJob)
  const markNotified = useSyncJobStore((s) => s.markNotified)
  const resumingSlotsRef = useRef<Set<string>>(new Set())
  const pausedTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const lastLinkInvalidateAtRef = useRef(0)

  useEffect(() => {
    const supabase = createClient()
    let cancelled = false
    let pollTimer: ReturnType<typeof setInterval> | null = null
    const pausedTimers = pausedTimersRef.current

    const clearPausedTimer = (slot: string) => {
      const existingTimer = pausedTimers.get(slot)
      if (existingTimer) {
        clearTimeout(existingTimer)
        pausedTimers.delete(slot)
      }
    }

    const triggerResume = (slot: string, item: UnifiedSyncJob) => {
      if (cancelled || resumingSlotsRef.current.has(slot)) return
      resumingSlotsRef.current.add(slot)
      postJob({
        action: item.connection_id ? 'resume' : 'start',
        ...(item.connection_id ? { connectionId: item.connection_id } : {}),
      })
        .catch((err) => console.warn('동기화 이어하기 실패:', err))
        .finally(() => {
          resumingSlotsRef.current.delete(slot)
        })
    }

    const processJob = (next: UnifiedSyncJob | null, replaceAllList?: UnifiedSyncJob[]) => {
      if (cancelled) return

      const state = useSyncJobStore.getState()
      const prevMap = state.jobsByConnection

      if (replaceAllList) {
        setJobs(replaceAllList)
      } else if (next) {
        upsertJob(next)
      }

      const targets = replaceAllList ?? (next ? [next] : [])
      for (const item of targets) {
        const slot = jobSlotKey(item)
        const prev = prevMap[slot]
        const justFinished = isJobInFlight(prev?.status) && !isJobInFlight(item.status)

        if (item.status !== 'PAUSED') {
          clearPausedTimer(slot)
        }

        if (isJobInFlight(item.status) && prev && item.processed > prev.processed) {
          const nowMs = Date.now()
          if (nowMs - lastLinkInvalidateAtRef.current >= LINK_INVALIDATE_THROTTLE_MS) {
            lastLinkInvalidateAtRef.current = nowMs
            queryClient.invalidateQueries({ queryKey: ['activitySyncLinks'] })
          }
        }

        if (justFinished && !state.notifiedJobIds[item.id]) {
          markNotified(item.id)
          queryClient.invalidateQueries({ queryKey: ['activities'] })
          queryClient.invalidateQueries({ queryKey: ['calendar-month'] })
          queryClient.invalidateQueries({ queryKey: ['pendingActivities'] })
          queryClient.invalidateQueries({ queryKey: ['userProfile'] })
          queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
          queryClient.invalidateQueries({ queryKey: ['syncHistory'] })
          queryClient.invalidateQueries({ queryKey: ['activitySyncLinks'] })

          const label = providerLabel(item.provider)
          if (item.status === 'SUCCEEDED') {
            const hasV2Unchanged = item.unchanged !== undefined
            const unchangedCount = hasV2Unchanged
              ? (item.unchanged ?? 0)
              : item.task_skipped !== undefined
                ? item.skipped
                : 0
            const skippedCount = hasV2Unchanged
              ? (item.skipped ?? 0)
              : (item.task_skipped ?? item.skipped ?? 0)
            const parts = [`${item.synced}건 반영`]
            if (unchangedCount > 0) parts.push(`${unchangedCount}건 최신`)
            if (skippedCount > 0) parts.push(`${skippedCount}건 건너뜀`)
            if (item.failed > 0) parts.push(`${item.failed}건 실패`)
            toast.success(`${label} 동기화 완료 — ${parts.join(', ')}`)
          } else if (item.status === 'FAILED') {
            toast.error(`${label} 동기화 실패: ${item.error_message || '알 수 없는 오류'}`)
          }
        }

        if (isStalled(item) && !resumingSlotsRef.current.has(slot)) {
          if (item.status === 'PAUSED') {
            if (!pausedTimers.has(slot)) {
              const t = setTimeout(() => {
                pausedTimers.delete(slot)
                triggerResume(slot, item)
              }, PAUSED_AUTO_RESUME_DELAY_MS)
              pausedTimers.set(slot, t)
            }
          } else {
            triggerResume(slot, item)
          }
        }
      }
    }

    const legacyChannel = supabase
      .channel('google_sync_job')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'google_sync_jobs' },
        (payload) => processJob({ ...(payload.new as UnifiedSyncJob), provider: 'google' })
      )

    const v2Channel = supabase
      .channel('calendar_sync_jobs_v2')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'calendar_sync_jobs' },
        (payload) => {
          const row = payload.new as UnifiedSyncJob | undefined
          if (!row?.id) return
          const existing = useSyncJobStore.getState().jobsByConnection[jobSlotKey(row)]
          const hubState = queryClient.getQueryData<IntegrationsHubState>(['syncConnections'])
          const matchedConn = row.connection_id
            ? hubState?.connections.find((c) => c.id === row.connection_id)
            : undefined
          processJob({
            ...row,
            provider: existing?.provider || matchedConn?.provider || 'google',
            account_display: existing?.account_display ?? matchedConn?.accountDisplay ?? null,
          })
        }
      )

    const cancelScheduledInit = scheduleIdleTask(() => {
      void fetchJobsSnapshot().then((list) => {
        if (list.length > 0) processJob(null, list)
      })
      legacyChannel.subscribe()
      v2Channel.subscribe()
      pollTimer = setInterval(() => {
        const all = Object.values(useSyncJobStore.getState().jobsByConnection)
        if (!all.some((j) => isJobInFlight(j.status))) return
        void fetchJobsSnapshot().then((list) => {
          if (list.length > 0) processJob(null, list)
        })
      }, POLL_INTERVAL_MS)
    })

    return () => {
      cancelled = true
      cancelScheduledInit()
      if (pollTimer) clearInterval(pollTimer)
      for (const t of pausedTimers.values()) clearTimeout(t)
      pausedTimers.clear()
      void supabase.removeChannel(legacyChannel)
      void supabase.removeChannel(v2Channel)
    }
  }, [queryClient, setJobs, upsertJob, markNotified])
}

export function useSyncJobControls() {
  const upsertJob = useSyncJobStore((s) => s.upsertJob)
  const setJobs = useSyncJobStore((s) => s.setJobs)
  const setSubmitting = useSyncJobStore((s) => s.setSubmitting)
  const openPanel = useSyncJobStore((s) => s.openPanel)

  const start = useCallback(
    async (options: { restart?: boolean; connectionId?: string; mode?: string } = {}) => {
      setSubmitting(true)
      openPanel(options.connectionId ?? null)
      try {
        const job = await postJob({
          action: 'start',
          restart: options.restart === true,
          ...(options.connectionId ? { connectionId: options.connectionId } : {}),
          ...(options.mode ? { mode: options.mode } : {}),
        })
        if (job) upsertJob(job)
      } catch (err) {
        toast.error(errorMessage(err, '동기화를 시작하지 못했습니다.'))
      } finally {
        setSubmitting(false)
      }
    },
    [upsertJob, setSubmitting, openPanel]
  )

  const forceResend = useCallback(
    async (options?: { connectionId?: string }) => {
      setSubmitting(true)
      openPanel(options?.connectionId ?? null)
      try {
        const job = await postJob({
          action: 'start',
          mode: 'FORCE',
          restart: true,
          ...(options?.connectionId ? { connectionId: options.connectionId } : {}),
        })
        if (job) upsertJob(job)
      } catch (err) {
        toast.error(errorMessage(err, '재전송을 시작하지 못했습니다.'))
      } finally {
        setSubmitting(false)
      }
    },
    [upsertJob, setSubmitting, openPanel]
  )

  const retryFailed = useCallback(
    async (activityIds: string[], connectionId?: string) => {
      if (activityIds.length === 0) return
      setSubmitting(true)
      try {
        const job = await postJob({
          action: 'start',
          mode: 'RETRY',
          activityIds,
          restart: true,
          ...(connectionId ? { connectionId } : {}),
        })
        if (job) upsertJob(job)
      } catch (err) {
        toast.error(errorMessage(err, '재시도를 시작하지 못했습니다.'))
      } finally {
        setSubmitting(false)
      }
    },
    [upsertJob, setSubmitting]
  )

  const resume = useCallback(
    async (connectionId?: string) => {
      setSubmitting(true)
      try {
        const job = await postJob({
          action: connectionId ? 'resume' : 'start',
          ...(connectionId ? { connectionId } : {}),
        })
        if (job) upsertJob(job)
      } catch (err) {
        toast.error(errorMessage(err, '이어하기에 실패했습니다.'))
      } finally {
        setSubmitting(false)
      }
    },
    [upsertJob, setSubmitting]
  )

  const cancel = useCallback(
    async (jobId: string, connectionId?: string) => {
      setSubmitting(true)
      try {
        await postJob({
          action: 'cancel',
          jobId,
          ...(connectionId ? { connectionId } : {}),
        })
        const refreshed = await fetchJobsSnapshot()
        setJobs(refreshed)
      } catch (err) {
        toast.error(errorMessage(err, '중단하지 못했습니다.'))
      } finally {
        setSubmitting(false)
      }
    },
    [setJobs, setSubmitting]
  )

  return { start, forceResend, retryFailed, resume, cancel }
}
