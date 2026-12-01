import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { DecryptedCredentials, ConnectionRow } from './types'
import {
  decryptSecretJson,
  encryptSecretJson,
  getActiveKeyVersion,
  type EncryptedSecretRecord,
} from './secretsCore'

export {
  decryptSecretJson,
  encryptSecretJson,
  getActiveKeyVersion,
  readSecretMasterKey,
  deriveSubKey,
  type EncryptedSecretRecord,
} from './secretsCore'

/**
 * 연결 비밀을 복호화해 반환한다.
 * Google v2 이행 중 secrets 행이 아직 없고 레거시 users.google_refresh_token이 있으면
 * lazy하게 읽어 암호화 저장(migrate)한 뒤 반환한다.
 * (CALENDAR_SECRET_KEY_V<n> 미설정 시에는 fail-closed 에러를 낸다.)
 */
export async function loadOrMigrateConnectionCredentials(
  admin: SupabaseClient,
  connection: Pick<ConnectionRow, 'id' | 'user_id' | 'provider'>
): Promise<DecryptedCredentials> {
  const { data: secretRow, error: secretErr } = await admin
    .from('calendar_connection_secrets')
    .select('key_version, iv_b64, tag_b64, ciphertext_b64')
    .eq('connection_id', connection.id)
    .maybeSingle()

  if (secretErr) {
    throw new Error(`비밀 조회 실패: ${secretErr.message}`)
  }

  if (secretRow) {
    if (connection.provider === 'google') {
      const parsed = decryptSecretJson<{ refresh_token: string }>(
        connection.id,
        secretRow as EncryptedSecretRecord
      )
      return { provider: 'google', refresh_token: parsed.refresh_token }
    }
    const parsed = decryptSecretJson<{ username: string; password: string }>(
      connection.id,
      secretRow as EncryptedSecretRecord
    )
    return { provider: 'naver_caldav', username: parsed.username, password: parsed.password }
  }

  if (connection.provider === 'google') {
    const { data: userRow, error: userErr } = await admin
      .from('users')
      .select('google_refresh_token')
      .eq('id', connection.user_id)
      .maybeSingle()

    if (userErr) throw new Error(`레거시 토큰 조회 실패: ${userErr.message}`)
    const refreshToken = (userRow as { google_refresh_token?: string | null } | null)?.google_refresh_token
    if (!refreshToken) {
      throw new Error('Google 동기화 인증 토큰이 없습니다.')
    }

    // lazy 암호화 저장 (실패하면 fail-closed)
    const encrypted = encryptSecretJson(connection.id, { refresh_token: refreshToken })
    const { error: upsertErr } = await admin.from('calendar_connection_secrets').upsert(
      {
        connection_id: connection.id,
        key_version: encrypted.key_version,
        iv_b64: encrypted.iv_b64,
        tag_b64: encrypted.tag_b64,
        ciphertext_b64: encrypted.ciphertext_b64,
      },
      { onConflict: 'connection_id' }
    )
    if (upsertErr) {
      throw new Error(`비밀 이관 저장 실패: ${upsertErr.message}`)
    }
    return { provider: 'google', refresh_token: refreshToken }
  }

  throw new Error('Naver CalDAV 자격 증명이 저장되어 있지 않습니다.')
}

export async function saveConnectionSecret(
  admin: SupabaseClient,
  connectionId: string,
  payload: { refresh_token: string } | { username: string; password: string }
): Promise<void> {
  const keyVersion = getActiveKeyVersion()
  const encrypted = encryptSecretJson(connectionId, payload, { keyVersion })
  const { error } = await admin.from('calendar_connection_secrets').upsert(
    {
      connection_id: connectionId,
      key_version: encrypted.key_version,
      iv_b64: encrypted.iv_b64,
      tag_b64: encrypted.tag_b64,
      ciphertext_b64: encrypted.ciphertext_b64,
    },
    { onConflict: 'connection_id' }
  )
  if (error) {
    throw new Error(`암호화 비밀 저장 실패: ${error.message}`)
  }
}
