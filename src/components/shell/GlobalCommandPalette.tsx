'use client'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { toast } from 'sonner'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { UiIcon } from '@/components/system'
import { ALL_NAV_ITEMS } from '@/config/navigation'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useSearchActivities } from '@/hooks/useCalendarQueries'
import { useSecurityPinStatus } from '@/hooks/useSecurityQueries'
import { type Activity } from '@/app/actions/calendar'

interface GlobalCommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  canViewTidyStats?: boolean
  canViewShookshokStats?: boolean
  onOpenSettings?: () => void
}

export function GlobalCommandPalette({
  open,
  onOpenChange,
  canViewTidyStats = false,
  canViewShookshokStats = canViewTidyStats,
  onOpenSettings,
}: GlobalCommandPaletteProps) {
  const router = useRouter()
  const pathname = usePathname()
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const setCurrentDate = useCalendarStore((s) => s.setCurrentDate)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const tabs = useArchiveStore((s) => s.tabs)
  const setActiveTabId = useArchiveStore((s) => s.setActiveTabId)
  const lockPhase = useArchiveStore((s) => s.lockPhase)
  const {
    data: pinStatus,
    isLoading: isPinStatusLoading,
    isError: isPinStatusError,
  } = useSecurityPinStatus()
  // 2차 비밀번호를 쓰는 사용자는 아카이브 잠금을 풀기 전까지 노트 탭 이름도 보여 주지 않는다.
  // 상태를 아직 모르거나 조회에 실패해도 숨긴다(fail-closed).
  const canShowArchiveTabs =
    !isPinStatusLoading && !isPinStatusError && (!pinStatus?.isSetup || lockPhase === 'unlocked')
  const toggleSidebar = useGlobalUIStore((s) => s.toggleSidebar)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 240)
    return () => clearTimeout(timer)
  }, [query])

  // 닫으면 CommandPaletteProvider가 이 컴포넌트를 내리므로 검색어는 따로 비우지 않아도 된다.

  const { data: activityResults, isLoading: isSearchingActivities } = useSearchActivities(
    debouncedQuery,
  )

  const navigateToMode = (mode: ViewMode) => {
    setViewMode(mode)
    if (pathname !== '/') {
      router.push('/')
    }
    onOpenChange(false)
  }

  const handleSelectActivity = (activity: Activity) => {
    const eventDate = new Date(activity.start_time)
    setCurrentDate(eventDate)
    const mode = useCalendarStore.getState().viewMode
    if (!['monthly', 'weekly', 'list', 'semester'].includes(mode)) {
      setViewMode('monthly')
    }
    if (pathname !== '/') {
      router.push('/')
    }
    onOpenChange(false)
    setTimeout(() => {
      openEventDetail(activity)
    }, 140)
  }

  const handleKickSyncNow = async () => {
    onOpenChange(false)
    const loadingId = toast.loading('외부 캘린더와 동기화하는 중...')
    try {
      const res = await fetch('/api/calendar/sync/kick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'refresh' }),
      })
      const data = await res.json().catch(() => ({}))
      toast.dismiss(loadingId)
      if (!res.ok) {
        toast.error(data.error || '외부 캘린더 동기화 요청에 실패했습니다.')
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] }),
        queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
      ])
      if ((data.changedCount ?? 0) > 0) {
        toast.success(`동기화 완료: ${data.changedCount}건의 변경 사항을 반영했습니다.`)
      } else {
        toast.success('외부 캘린더가 이미 최신 상태입니다.')
      }
    } catch {
      toast.dismiss(loadingId)
      toast.error('네트워크 오류로 동기화에 실패했습니다.')
    }
  }

  const visibleNavItems = ALL_NAV_ITEMS.filter((item) => {
    if (!item.adminOnly) return true
    if (item.id === 'shookshok_stats') return canViewShookshokStats
    return canViewTidyStats
  })

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="통합 빠른 검색 및 명령"
      description="화면 이동, 일정·노트 검색, 빠른 실행을 수행합니다."
    >
      <Command shouldFilter={true} className="w-full">
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="화면, 일정, 노트, 명령 검색..."
        />
        <CommandList>
          <CommandEmpty>
            {isSearchingActivities ? '일정을 검색하는 중...' : '일치하는 결과가 없습니다.'}
          </CommandEmpty>

          {debouncedQuery.length > 0 && activityResults && activityResults.length > 0 && (
            <>
              <CommandGroup heading={`일정 · ${activityResults.length}`}>
                {activityResults.slice(0, 8).map((activity) => (
                  <CommandItem
                    key={`act-${activity.id}`}
                    value={`일정 ${activity.title} ${activity.memo || ''}`}
                    onSelect={() => handleSelectActivity(activity)}
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: activity.hex_color || 'var(--ct-accent)' }}
                    />
                    <span className="flex-1 min-w-0 truncate">{activity.title}</span>
                    <CommandShortcut>
                      {format(new Date(activity.start_time), 'MM.dd (eee)', { locale: ko })}
                    </CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          <CommandGroup heading="빠른 실행">
            <CommandItem
              value="새 일정 추가"
              onSelect={() => {
                onOpenChange(false)
                if (pathname !== '/') router.push('/')
                openAddEvent(new Date())
              }}
            >
              <UiIcon name="plus" size={14} className="text-[var(--ct-accent)]" />
              <span className="flex-1 min-w-0 truncate">새 일정 만들기</span>
              <CommandShortcut>⌘N</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="지금 외부 캘린더 동기화"
              onSelect={handleKickSyncNow}
            >
              <UiIcon name="refresh" size={14} className="text-[var(--ct-text-secondary)]" />
              <span className="flex-1 min-w-0 truncate">외부 캘린더 즉시 동기화</span>
              <CommandShortcut>↵</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="사이드바 토글 접기 펼치기"
              onSelect={() => {
                toggleSidebar()
                onOpenChange(false)
              }}
            >
              <UiIcon name="panelLeft" size={14} className="text-[var(--ct-text-secondary)]" />
              <span className="flex-1 min-w-0 truncate">사이드바 접기 · 펼치기</span>
              <CommandShortcut>⌘\</CommandShortcut>
            </CommandItem>
            {onOpenSettings && (
              <CommandItem
                value="환경설정 설정 열기"
                onSelect={() => {
                  onOpenChange(false)
                  onOpenSettings()
                }}
              >
                <UiIcon name="settings" size={14} className="text-[var(--ct-text-secondary)]" />
                <span className="flex-1 min-w-0 truncate">설정 열기</span>
                <CommandShortcut>↵</CommandShortcut>
              </CommandItem>
            )}
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="화면 이동">
            {visibleNavItems.map((item) => (
              <CommandItem
                key={item.id}
                value={`화면 ${item.label} ${item.id}`}
                onSelect={() => navigateToMode(item.id)}
              >
                <UiIcon name={item.iconKey} size={14} className="text-[var(--ct-text-muted)]" />
                <span className="flex-1 min-w-0 truncate">{item.label}</span>
                <CommandShortcut>이동</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>

          {canShowArchiveTabs && tabs.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="노트 탭">
                {tabs.slice(0, 12).map((tab) => (
                  <CommandItem
                    key={`tab-${tab.id}`}
                    value={`노트 ${tab.name} ${tab.board_type}`}
                    onSelect={() => {
                      setActiveTabId(tab.id)
                      navigateToMode('archive_notes')
                    }}
                  >
                    <UiIcon name="notes" size={14} className="text-[var(--ct-text-muted)]" />
                    <span className="flex-1 min-w-0 truncate">{tab.name}</span>
                    <CommandShortcut>{tab.board_type}</CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
