import { createClient } from '@/lib/supabase/client'
import type { Anniversary } from '@/utils/anniversaryCalculator'

/** 화면 계산에 필요한 열만 읽는다(휴지통의 기념일은 제외). */
const ANNIVERSARY_COLUMNS = 'id, user_id, preset_type, title, base_date, is_lunar, calculation_rule'

/**
 * 로그인한 사용자의 활성 기념일을 브라우저에서 직접 읽는다.
 * - 사용자 확인은 로컬 세션으로 한다(인증 서버 왕복 없음). 권한은 RLS가 판단한다.
 * - 로그아웃 상태면 null, 조회 오류면 예외를 던진다(호출부가 화면별로 처리).
 */
export async function fetchActiveAnniversaries(): Promise<Anniversary[] | null> {
  const supabase = createClient()
  const { data: { session } } = await supabase.auth.getSession()
  const userId = session?.user?.id
  if (!userId) return null

  const { data, error } = await supabase
    .from('anniversaries')
    .select(ANNIVERSARY_COLUMNS)
    .eq('user_id', userId)
    .is('deleted_at', null)
    .abortSignal(AbortSignal.timeout(15_000))

  if (error) throw error
  return (data ?? []) as unknown as Anniversary[]
}
