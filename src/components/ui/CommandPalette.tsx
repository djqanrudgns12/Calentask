'use client'

import { Command } from 'cmdk'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'
import { Calendar, Database, Search, Globe2, RefreshCw, Trash2 } from 'lucide-react'

interface CommandPaletteProps {
  onOpenChange: (open: boolean) => void
}

export function CommandPalette({ onOpenChange }: CommandPaletteProps) {
  const queryClient = useQueryClient()
  const { tabs, setActiveTabId } = useArchiveStore()
  const setViewMode = useCalendarStore(s => s.setViewMode)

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
        toast.success('외부 캘린더와 이미 최신 상태입니다.')
      }
    } catch {
      toast.dismiss(loadingId)
      toast.error('네트워크 오류로 동기화에 실패했습니다.')
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[20vh] bg-slate-900/50 backdrop-blur-sm" onClick={() => onOpenChange(false)}>
      <Command 
        className="w-full max-w-2xl bg-card rounded-2xl shadow-2xl overflow-hidden border border-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center px-4 border-b border-border">
          <Search className="w-5 h-5 text-muted-foreground mr-2" />
          <Command.Input 
            autoFocus
            placeholder="명령어 입력 또는 노트 검색..." 
            className="flex-1 py-4 text-lg bg-transparent border-none focus:outline-none focus:ring-0 text-foreground placeholder:text-muted-foreground"
          />
          <kbd className="hidden sm:inline-flex px-2 py-1 bg-muted text-muted-foreground rounded text-xs font-semibold font-mono border border-border">
            ESC
          </kbd>
        </div>

        <Command.List className="max-h-[60vh] overflow-y-auto p-2">
          <Command.Empty className="py-6 text-center text-muted-foreground font-medium">검색 결과가 없습니다.</Command.Empty>

          <Command.Group heading="빠른 탐색" className="px-2 py-1.5 text-xs font-bold text-muted-foreground uppercase tracking-wider">
            <Command.Item 
              onSelect={() => {
                setViewMode('monthly')
                onOpenChange(false)
              }}
              className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-indigo-600 transition-colors"
            >
              <Calendar className="w-5 h-5 text-blue-500" />
              메인 캘린더 이동
            </Command.Item>
            <Command.Item 
              onSelect={() => {
                setViewMode('archive_notes')
                onOpenChange(false)
              }}
              className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-indigo-600 transition-colors"
            >
              <Database className="w-5 h-5 text-indigo-500" />
              아카이브 홈 이동
            </Command.Item>
            <Command.Item
              onSelect={() => {
                setViewMode('integrations')
                onOpenChange(false)
              }}
              className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-emerald-600 transition-colors"
            >
              <Globe2 className="w-5 h-5 text-emerald-500" />
              외부 캘린더 연동
            </Command.Item>
            <Command.Item
              onSelect={handleKickSyncNow}
              className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-indigo-600 transition-colors"
            >
              <RefreshCw className="w-5 h-5 text-indigo-500" />
              지금 외부 캘린더 동기화
            </Command.Item>
            <Command.Item
              onSelect={() => {
                setViewMode('trash')
                onOpenChange(false)
              }}
              className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-rose-600 transition-colors"
            >
              <Trash2 className="w-5 h-5 text-rose-500" />
              휴지통
            </Command.Item>
          </Command.Group>

          {tabs.length > 0 && (
            <Command.Group heading="아카이브 노트" className="px-2 py-1.5 text-xs font-bold text-muted-foreground uppercase tracking-wider mt-4">
              {tabs.map((tab) => (
                <Command.Item 
                  key={tab.id}
                  onSelect={() => {
                    setViewMode('archive_notes')
                    setActiveTabId(tab.id)
                    onOpenChange(false)
                  }}
                  className="flex items-center gap-3 px-3 py-3 mt-1 rounded-xl text-foreground hover:bg-muted cursor-pointer font-medium aria-selected:bg-muted aria-selected:text-indigo-600 transition-colors"
                >
                  <Database className="w-4 h-4 text-muted-foreground" />
                  {tab.name}
                  <span className="ml-auto text-xs text-muted-foreground bg-muted px-2 py-1 rounded-md">{tab.board_type}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
      </Command>
    </div>
  )
}
