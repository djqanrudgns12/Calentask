import { NextResponse } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { teardownAllConnectionsBeforeAccountDelete } from '@/lib/sync/worker'

export async function POST() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: '인증되지 않은 사용자입니다.' }, { status: 401 })
    }

    const adminAuthClient = createAdminClient()

    // D4: CASCADE 삭제 시 activities BEFORE DELETE 트리거 ↔ Outbox FK 충돌을 막기 위해 연결을 먼저 제거한다.
    await teardownAllConnectionsBeforeAccountDelete(adminAuthClient, user.id)

    const { error: deleteError } = await adminAuthClient.auth.admin.deleteUser(user.id)

    if (deleteError) {
      console.error('Failed to delete user:', deleteError)
      return NextResponse.json({ error: '회원 탈퇴 처리 중 오류가 발생했습니다.' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Delete account error:', error)
    return NextResponse.json({ error: '서버 오류가 발생했습니다.' }, { status: 500 })
  }
}
