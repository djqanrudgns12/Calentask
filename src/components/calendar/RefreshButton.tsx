'use client'

import { useState, useRef } from 'react'
import { RefreshCw } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useSyncConnections } from '@/hooks/useCalendarQueries'

interface RefreshButtonProps {
  className?: string
}

const MANUAL_KICK_DEBOUNCE_MS = 10_000

export function RefreshButton({ className = '' }: RefreshButtonProps) {
  const queryClient = useQueryClient()
  const viewMode = useCalendarStore((s) => s.viewMode)
  const { data: hubState } = useSyncConnections(true)
  const [refreshing, setRefreshing] = useState(false)
  const lastKickAtRef = useRef(0)

  const handleRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const tasks: Promise<unknown>[] = [queryClient.invalidateQueries()]

      if (viewMode === 'archive_agenda' || viewMode === 'home') {
        tasks.push(useAgendaStore.getState().fetchTasks())
      }
      if (viewMode === 'archive_notes') {
        tasks.push(useArchiveStore.getState().fetchTabs())
      }

      const now = Date.now()
      const shouldKickSync =
        (typeof navigator === 'undefined' || navigator.onLine) &&
        hubState?.hasAnyActiveConnection &&
        now - lastKickAtRef.current >= MANUAL_KICK_DEBOUNCE_MS

      if (shouldKickSync) {
        lastKickAtRef.current = now
        tasks.push(
          fetch('/api/calendar/sync/kick', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'refresh' }),
          })
            .then(async (res) => {
              if (!res.ok) return
              const data = (await res.json().catch(() => ({}))) as {
                changedCount?: number
                needsReauthProviders?: string[]
              }
              if ((data.changedCount ?? 0) > 0) {
                toast.success(`외부 캘린더 변경 사항 ${data.changedCount}건을 반영했습니다.`)
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ['activities'] }),
                  queryClient.invalidateQueries({ queryKey: ['calendar-month'] }),
                  queryClient.invalidateQueries({ queryKey: ['pendingActivities'] }),
                ])
              }
              if (data.needsReauthProviders && data.needsReauthProviders.length > 0) {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
                  queryClient.invalidateQueries({ queryKey: ['userProfile'] }),
                ])
              }
            })
            .catch(() => {})
        )
      }

      await Promise.all(tasks)
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <button
      onClick={handleRefresh}
      disabled={refreshing}
      className={`p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors group disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
      title="새로고침"
      aria-label="새로고침"
    >
      <RefreshCw className={`w-5 h-5 group-hover:scale-110 transition-transform ${refreshing ? 'animate-spin' : ''}`} />
    </button>
  )
}
