import { NextResponse } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { disconnectV2Connection } from '@/lib/sync/worker'

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as { deleteRemote?: boolean }
    const deleteRemote = body.deleteRemote === true

    // N18: 로그인 신원(supabase.auth.unlinkIdentity)은 절대 해제하지 않는다.
    // D3: v2 연결(있는 경우) -> 웹훅 중지 -> (선택) 원격 삭제 -> 연결/secrets/links CASCADE -> 레거시 컬럼 클리어
    const adminClient = createAdminClient()
    await disconnectV2Connection(adminClient, user.id, 'google', { deleteRemote })

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    console.error('Google Unlink Error:', error)
    const msg = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: `서버 오류: ${msg}` }, { status: 500 })
  }
}
