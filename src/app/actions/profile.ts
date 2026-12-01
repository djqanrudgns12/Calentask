'use server'

import { createAdminClient, createClient } from '@/lib/supabase/server'

const PUBLIC_PROFILE_COLUMNS =
  'id, full_name, username, avatar_url, recovery_email, created_at, is_google_linked, google_email, google_name, google_avatar_url, google_sync_calendar_id, google_sync_calendar_name, google_sync_settings, neis_office_code, neis_school_code, neis_school_name, neis_sync_category_id, neis_sync_enabled, neis_schools_config'

export async function getUserProfile() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()

  if (!userData.user) return null

  const { data: profile, error } = await supabase
    .from('users')
    .select(PUBLIC_PROFILE_COLUMNS)
    .eq('id', userData.user.id)
    .single()

  if (error) {
    console.error('Error fetching profile:', error)
    return null
  }

  // S1: 토큰/채널 원본은 서버 내부 admin 조회로만 확인하고 파생 불리언만 반환
  let hasGoogleToken = false
  let hasGoogleChannel = false
  try {
    const adminClient = createAdminClient()
    const { data: priv } = await adminClient
      .from('users')
      .select('google_refresh_token, google_channel_id, google_channels')
      .eq('id', userData.user.id)
      .maybeSingle()

    hasGoogleToken = Boolean(priv?.google_refresh_token)
    const channelsObj =
      priv?.google_channels && typeof priv.google_channels === 'object'
        ? (priv.google_channels as Record<string, unknown>)
        : {}
    hasGoogleChannel = Boolean(priv?.google_channel_id) || Object.keys(channelsObj).length > 0
  } catch (privErr) {
    console.error('Error checking private profile sync flags:', privErr)
  }

  return {
    ...profile,
    hasGoogleToken,
    hasGoogleChannel,
  }
}

export async function updateUserProfile(payload: { full_name?: string; username?: string; avatar_url?: string; recovery_email?: string; neis_office_code?: string; neis_school_code?: string; neis_school_name?: string; neis_sync_category_id?: string | null; neis_sync_enabled?: boolean; neis_schools_config?: unknown }) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) throw new Error('Not logged in')

  const { username: _ignoredUsername, ...safePayload } = payload

  const { error } = await supabase
    .from('users')
    .update(safePayload)
    .eq('id', userData.user.id)

  if (error) {
    console.error('Error updating profile:', error)
    throw error
  }
  return true
}

export async function updateUserPassword(password: string) {
  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    throw error
  }
  return true
}

export async function verifyCurrentPassword(currentPassword: string) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) return { success: false, error: 'Not authenticated' }

  // 현재 이메일로 비밀번호 재인증 시도
  const email = userData.user.email
  if (!email) return { success: false, error: 'No email found' }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: currentPassword,
  })

  if (error) {
    return { success: false, error: '현재 비밀번호가 올바르지 않습니다.' }
  }

  return { success: true }
}
