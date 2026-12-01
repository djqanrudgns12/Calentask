import { createClient } from '@/lib/supabase/client'
import type { AgendaTask } from '@/app/actions/agenda'

/**
 * 아젠다 할 일을 브라우저에서 직접 읽는다(RLS: 본인 행만).
 * 서버 액션 getAgendaTasks와 같은 열·정렬이며, 서버 액션 대기열을 타지 않는다.
 */
export async function fetchAgendaTasksDirect(): Promise<AgendaTask[]> {
  const supabase = createClient()
  const { data: { session } } = await supabase.auth.getSession()
  const userId = session?.user?.id
  if (!userId) throw new Error('Not authenticated')

  const { data, error } = await supabase
    .from('agenda_tasks')
    .select(`
      *,
      subtasks:agenda_subtasks(*)
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .abortSignal(AbortSignal.timeout(15_000))

  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as AgendaTask[]
}
