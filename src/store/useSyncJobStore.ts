import { create } from 'zustand'
import type { SyncJob } from '@/lib/google/exportJob'
import type { ProviderId } from '@/lib/sync/types'

/**
 * 구글 v1(google_sync_jobs) 및 하이브리드 v2(calendar_sync_jobs) 통합 작업 상태.
 * 서버 행의 사본을 연결(slotKey)별로 보관하며 기존 v1 단일 `job` 접근자와도 호환된다.
 */
export type UnifiedSyncJobStatus = 'RUNNING' | 'PAUSED' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
export type UnifiedSyncJobKind = 'SEED_PULL' | 'SEED_PUSH' | 'FULL' | 'FORCE' | 'RETRY' | 'ROUTE_MIGRATE'

export interface UnifiedSyncJob {
  id: string
  user_id: string
  connection_id?: string | null
  provider?: ProviderId
  account_display?: string | null
  kind?: UnifiedSyncJobKind
  mode?: 'FULL' | 'RETRY' | 'FORCE'
  status: UnifiedSyncJobStatus
  total: number
  processed: number
  synced: number
  unchanged?: number
  skipped: number
  failed: number
  not_bumped?: number
  task_skipped?: number
  failed_items: Array<{ id?: string; activity_id?: string; title?: string; error?: string }>
  recent_log: Array<{
    id?: string
    activity_id?: string
    title?: string
    status?: string
    outcome?: string
    error?: string
    at?: string
  }>
  error_message: string | null
  heartbeat_at: string
  created_at: string
  updated_at: string
  finished_at?: string | null
}

export type SyncJobStatus = UnifiedSyncJobStatus

const LEGACY_SLOT_KEY = '__legacy_google__'

export function jobSlotKey(job: Pick<UnifiedSyncJob, 'connection_id'>): string {
  return job.connection_id || LEGACY_SLOT_KEY
}

function pickPrimaryJob(
  jobsByConnection: Record<string, UnifiedSyncJob>,
  activeSlotKey: string | null
): UnifiedSyncJob | null {
  if (activeSlotKey && jobsByConnection[activeSlotKey]) {
    return jobsByConnection[activeSlotKey]
  }
  const all = Object.values(jobsByConnection)
  if (all.length === 0) return null
  const inFlight = all.find((j) => isJobInFlight(j.status))
  if (inFlight) return inFlight
  return [...all].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null
}

interface SyncJobState {
  jobsByConnection: Record<string, UnifiedSyncJob>
  activeSlotKey: string | null
  job: UnifiedSyncJob | null
  isPanelOpen: boolean
  isSubmitting: boolean
  notifiedJobId: string | null
  notifiedJobIds: Record<string, boolean>

  setJob: (job: UnifiedSyncJob | SyncJob | null) => void
  setJobs: (jobs: UnifiedSyncJob[]) => void
  upsertJob: (job: UnifiedSyncJob | SyncJob) => void
  setActiveSlotKey: (slotKey: string | null) => void
  openPanel: (slotKey?: string | null) => void
  closePanel: () => void
  setSubmitting: (value: boolean) => void
  markNotified: (jobId: string) => void
  clearConnectionJob: (slotKey?: string | null) => void
  hasAnyInFlightJob: () => boolean
}

export const useSyncJobStore = create<SyncJobState>()((set, get) => ({
  jobsByConnection: {},
  activeSlotKey: null,
  job: null,
  isPanelOpen: false,
  isSubmitting: false,
  notifiedJobId: null,
  notifiedJobIds: {},

  setJob: (next) =>
    set((state) => {
      if (!next) {
        return { jobsByConnection: {}, activeSlotKey: null, job: null }
      }
      const unified = next as UnifiedSyncJob
      const key = jobSlotKey(unified)
      const nextMap = { ...state.jobsByConnection, [key]: unified }
      const nextActive = state.activeSlotKey || key
      return {
        jobsByConnection: nextMap,
        activeSlotKey: nextActive,
        job: pickPrimaryJob(nextMap, nextActive),
      }
    }),

  setJobs: (jobs) =>
    set((state) => {
      const nextMap: Record<string, UnifiedSyncJob> = {}
      for (const j of jobs) {
        nextMap[jobSlotKey(j)] = j
      }
      const nextActive =
        state.activeSlotKey && nextMap[state.activeSlotKey] ? state.activeSlotKey : null
      return {
        jobsByConnection: nextMap,
        activeSlotKey: nextActive,
        job: pickPrimaryJob(nextMap, nextActive),
      }
    }),

  upsertJob: (next) =>
    set((state) => {
      const unified = next as UnifiedSyncJob
      const key = jobSlotKey(unified)
      const nextMap = { ...state.jobsByConnection, [key]: unified }
      const nextActive =
        isJobInFlight(unified.status) && !isJobInFlight(state.job?.status)
          ? key
          : state.activeSlotKey || key
      return {
        jobsByConnection: nextMap,
        activeSlotKey: nextActive,
        job: pickPrimaryJob(nextMap, nextActive),
      }
    }),

  setActiveSlotKey: (slotKey) =>
    set((state) => ({
      activeSlotKey: slotKey,
      job: pickPrimaryJob(state.jobsByConnection, slotKey),
    })),

  openPanel: (slotKey) =>
    set((state) => {
      const nextSlot = slotKey !== undefined ? slotKey : state.activeSlotKey
      return {
        isPanelOpen: true,
        activeSlotKey: nextSlot,
        job: pickPrimaryJob(state.jobsByConnection, nextSlot),
      }
    }),

  closePanel: () => set({ isPanelOpen: false }),
  setSubmitting: (value) => set({ isSubmitting: value }),
  markNotified: (jobId) =>
    set((state) => ({
      notifiedJobId: jobId,
      notifiedJobIds: { ...state.notifiedJobIds, [jobId]: true },
    })),
  clearConnectionJob: (slotKey) =>
    set((state) => {
      const key = slotKey || LEGACY_SLOT_KEY
      if (!(key in state.jobsByConnection)) return state
      const nextMap = { ...state.jobsByConnection }
      delete nextMap[key]
      const nextActive = state.activeSlotKey === key ? null : state.activeSlotKey
      return {
        jobsByConnection: nextMap,
        activeSlotKey: nextActive,
        job: pickPrimaryJob(nextMap, nextActive),
      }
    }),
  hasAnyInFlightJob: () => Object.values(get().jobsByConnection).some((j) => isJobInFlight(j.status)),
}))

/** 아직 진행 중(또는 이어할 수 있는) 작업인지. */
export function isJobInFlight(status?: SyncJobStatus | null): boolean {
  return status === 'RUNNING' || status === 'PAUSED'
}
