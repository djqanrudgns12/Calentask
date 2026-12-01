import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  useDeletedActivities, useRestoreActivity, useHardDeleteActivity, useEmptyTrash
} from '@/hooks/useCalendarQueries'
import {
  restoreArchiveTab, hardDeleteArchiveTab, emptyArchiveTrash
} from '@/app/actions/archive'
import { createClient } from '@/lib/supabase/client'
import type { Activity } from '@/app/actions/calendar'
import type { AgendaTask } from '@/app/actions/agenda'

async function getBrowserAuthedUserId(supabase: ReturnType<typeof createClient>): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.user?.id) return session.user.id
  const { data: { user } } = await supabase.auth.getUser()
  return user?.id ?? null
}

// ─── 통합 휴지통 항목 타입 ───

export type TrashItemType = 'calendar' | 'agenda' | 'archive' | 'anniversary'

export interface TrashItem {
  id: string
  type: TrashItemType
  title: string
  subtitle?: string
  deletedAt: string
  icon?: string
  meta?: Record<string, unknown>
  originalData?: unknown
}

// ─── 개별 모듈 조회 훅 ───

function useDeletedAgendaTasks() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['deleted_agenda_tasks'],
    queryFn: async () => {
      const userId = await getBrowserAuthedUserId(supabase)
      if (!userId) return []

      const { data, error } = await supabase
        .from('agenda_tasks')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'trash')
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })

      if (error) return []
      return data as AgendaTask[]
    }
  })
}

function useDeletedArchiveTabs() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['deleted_archive_tabs'],
    queryFn: async () => {
      const userId = await getBrowserAuthedUserId(supabase)
      if (!userId) throw new Error('Not authenticated')

      const { data, error } = await supabase
        .from('archive_tabs')
        .select('*')
        .eq('user_id', userId)
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })

      if (error) throw error
      return data
    },
  })
}

function useDeletedAnniversaries() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['deleted_anniversaries'],
    queryFn: async () => {
      const userId = await getBrowserAuthedUserId(supabase)
      if (!userId) return []

      const { data, error } = await supabase
        .from('anniversaries')
        .select('*')
        .eq('user_id', userId)
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })

      if (error) return []
      return data || []
    }
  })
}

// ─── 통합 데이터 허브 훅 ───

export function useDataHub() {
  const queryClient = useQueryClient()
  const supabase = createClient()

  // 각 모듈 삭제 데이터 조회
  const { data: deletedActivities = [], isLoading: isLoadingActivities } = useDeletedActivities()
  const { data: deletedAgendaTasks = [], isLoading: isLoadingAgenda } = useDeletedAgendaTasks()
  const { data: deletedArchiveTabs = [], isLoading: isLoadingArchive } = useDeletedArchiveTabs()
  const { data: deletedAnniversaries = [], isLoading: isLoadingAnniversaries } = useDeletedAnniversaries()
  
  const isLoading = isLoadingActivities || isLoadingAgenda || isLoadingArchive || isLoadingAnniversaries

  // 통합 휴지통 아이템 목록 생성
  const trashItems: TrashItem[] = [
    ...deletedActivities.map((a: Activity) => ({
      id: a.id,
      type: 'calendar' as TrashItemType,
      title: a.title,
      subtitle: `${new Date(a.start_time).toLocaleDateString('ko-KR')} ${a.is_all_day ? '종일' : new Date(a.start_time).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`,
      deletedAt: a.deleted_at!,
      meta: { type: a.type, hasRecurrence: Boolean(a.recurrence_rule) },
      originalData: a,
    })),
    ...deletedAgendaTasks.map((t: AgendaTask) => ({
      id: t.id,
      type: 'agenda' as TrashItemType,
      title: t.title,
      subtitle: t.deadline ? `마감: ${new Date(t.deadline).toLocaleDateString('ko-KR')}` : '마감일 없음',
      deletedAt: t.deleted_at!,
      meta: { status: t.status },
      originalData: t,
    })),
    ...deletedArchiveTabs.map((tab: any) => ({
      id: tab.id,
      type: 'archive' as TrashItemType,
      title: tab.name,
      subtitle: tab.board_type === 'document' ? '📄 문서' : tab.board_type === 'canvas' ? '🎨 캔버스' : tab.board_type === 'spreadsheet' ? '📊 스프레드시트' : tab.board_type === 'masonry' ? '🧱 메이슨리' : tab.board_type,
      deletedAt: tab.deleted_at!,
      meta: { boardType: tab.board_type },
      originalData: tab,
    })),
    ...deletedAnniversaries.map((ann: any) => ({
      id: ann.id,
      type: 'anniversary' as TrashItemType,
      title: ann.title,
      subtitle: `${ann.is_lunar ? '음력 ' : ''}${ann.base_date}`,
      deletedAt: ann.deleted_at!,
      meta: { presetType: ann.preset_type },
      originalData: ann,
    })),
  ].sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime())

  // ─── 복구 핸들러 ───
  const restoreActivityMutation = useRestoreActivity()
  const hardDeleteActivityMutation = useHardDeleteActivity()
  const emptyTrashMutation = useEmptyTrash()

  const restoreAgendaMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('agenda_tasks')
        .update({ status: 'inbox', deleted_at: null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_agenda_tasks'] })
      queryClient.invalidateQueries({ queryKey: ['agendaTasks'] })
    }
  })

  const restoreArchiveMutation = useMutation({
    mutationFn: (id: string) => restoreArchiveTab(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_archive_tabs'] })
    }
  })

  const hardDeleteArchiveMutation = useMutation({
    mutationFn: (id: string) => hardDeleteArchiveTab(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_archive_tabs'] })
    }
  })

  const restoreAnniversaryMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('anniversaries')
        .update({ deleted_at: null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_anniversaries'] })
      queryClient.invalidateQueries({ queryKey: ['anniversaries_list'] })
      queryClient.invalidateQueries({ queryKey: ['anniversaries'] })
    }
  })

  const hardDeleteAnniversaryMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('anniversaries')
        .delete()
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_anniversaries'] })
    }
  })

  const hardDeleteAgendaMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('agenda_tasks')
        .delete()
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deleted_agenda_tasks'] })
    }
  })

  // ─── 통합 핸들러 ───

  const handleRestore = (item: TrashItem) => {
    const onRestoreSuccess = () => {
      toast.success(`'${item.title}' 항목을 복구했습니다.`)
    }
    switch (item.type) {
      case 'calendar':
        restoreActivityMutation.mutate(item.id, { onSuccess: onRestoreSuccess })
        break
      case 'agenda':
        restoreAgendaMutation.mutate(item.id, { onSuccess: onRestoreSuccess })
        break
      case 'archive':
        restoreArchiveMutation.mutate(item.id, { onSuccess: onRestoreSuccess })
        break
      case 'anniversary':
        restoreAnniversaryMutation.mutate(item.id, { onSuccess: onRestoreSuccess })
        break
    }
  }

  const handleHardDelete = (item: TrashItem, skipConfirm = false) => {
    if (
      !skipConfirm &&
      typeof window !== 'undefined' &&
      !window.confirm('이 항목을 영구적으로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')
    ) {
      return
    }
    const onDeleteSuccess = () => {
      toast.success(`'${item.title}' 항목을 영구 삭제했습니다.`)
    }
    switch (item.type) {
      case 'calendar':
        hardDeleteActivityMutation.mutate(item.id, { onSuccess: onDeleteSuccess })
        break
      case 'agenda':
        hardDeleteAgendaMutation.mutate(item.id, { onSuccess: onDeleteSuccess })
        break
      case 'archive':
        hardDeleteArchiveMutation.mutate(item.id, { onSuccess: onDeleteSuccess })
        break
      case 'anniversary':
        hardDeleteAnniversaryMutation.mutate(item.id, { onSuccess: onDeleteSuccess })
        break
    }
  }

  const handleEmptyTrash = (skipConfirm = false) => {
    if (
      !skipConfirm &&
      typeof window !== 'undefined' &&
      !window.confirm('휴지통을 비우시겠습니까? 모든 항목이 영구 삭제됩니다.')
    ) {
      return
    }
    emptyTrashMutation.mutate(undefined, {
      onSuccess: () => {
        toast.success('휴지통을 모두 비웠습니다.')
      },
    })
    emptyArchiveTrash().then(() => {
      queryClient.invalidateQueries({ queryKey: ['deleted_archive_tabs'] })
    })
    deletedAgendaTasks.forEach((t) => hardDeleteAgendaMutation.mutate(t.id))
    deletedAnniversaries.forEach((a: any) => hardDeleteAnniversaryMutation.mutate(a.id))
  }

  // 30일 초과 항목 자동 정리 (D1: EXDATE 마커 이중 가드 — 루트 일정만 만료 삭제 대상)
  const cleanupExpiredItems = async (days: number = 30) => {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    
    // 캘린더 (부모 없는 루트만)
    const expiredActivities = deletedActivities.filter(
      (a: Activity) => !a.parent_activity_id && a.deleted_at && a.deleted_at < cutoff
    )
    for (const a of expiredActivities) {
      hardDeleteActivityMutation.mutate(a.id)
    }

    // 아젠다
    const expiredAgenda = deletedAgendaTasks.filter((t: AgendaTask) => t.deleted_at && t.deleted_at < cutoff)
    for (const t of expiredAgenda) {
      hardDeleteAgendaMutation.mutate(t.id)
    }

    // 아카이브
    await emptyArchiveTrash(days)
    queryClient.invalidateQueries({ queryKey: ['deleted_archive_tabs'] })

    // 기념일
    const expiredAnniversaries = deletedAnniversaries.filter((a: any) => a.deleted_at && a.deleted_at < cutoff)
    for (const a of expiredAnniversaries) {
      hardDeleteAnniversaryMutation.mutate(a.id)
    }

  }

  const isRestoring = restoreActivityMutation.isPending || restoreAgendaMutation.isPending || restoreArchiveMutation.isPending || restoreAnniversaryMutation.isPending
  const isHardDeleting = hardDeleteActivityMutation.isPending || hardDeleteAgendaMutation.isPending || hardDeleteArchiveMutation.isPending || hardDeleteAnniversaryMutation.isPending

  return {
    trashItems,
    isLoading,
    handleRestore,
    isRestoring,
    handleHardDelete,
    isHardDeleting,
    handleEmptyTrash,
    isEmptyingTrash: emptyTrashMutation.isPending,
    cleanupExpiredItems,
    // Legacy: 기존 호환
    deletedActivities,
  }
}
