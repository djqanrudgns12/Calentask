import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import {
  encryptSecretJson,
  decryptSecretJson,
  deriveSubKey,
  getActiveKeyVersion,
  readSecretMasterKey,
} from '@/lib/sync/secretsCore'

const KEY_V1 = randomBytes(32).toString('base64')
const KEY_V2 = randomBytes(32).toString('hex')

test('AES-256-GCM 암호화/복호화 왕복과 AAD(connectionId) 불일치 실패를 검증한다', () => {
  const env = {
    CALENDAR_SECRET_KEY_V1: KEY_V1,
    CALENDAR_SECRET_KEY_VERSION: '1',
  } as unknown as NodeJS.ProcessEnv

  const connId = '11111111-1111-4111-8111-111111111111'
  const otherConnId = '22222222-2222-4222-8222-222222222222'

  const encrypted = encryptSecretJson(
    connId,
    { username: 'naveruser', password: 'secret-app-password' },
    { env }
  )
  assert.equal(encrypted.key_version, 1)
  assert.equal(encrypted.ciphertext_b64.includes('secret-app-password'), false)

  const decrypted = decryptSecretJson<{ username: string; password: string }>(
    connId,
    encrypted,
    { env }
  )
  assert.deepEqual(decrypted, { username: 'naveruser', password: 'secret-app-password' })

  // 다른 connectionId를 AAD로 주면 인증 태그 검증 실패
  assert.throws(() => {
    decryptSecretJson(otherConnId, encrypted, { env })
  })
})

test('HKDF 서브키 파생 결정성과 key_version 선택·누락 fail-closed를 검증한다', () => {
  const env = {
    CALENDAR_SECRET_KEY_V1: KEY_V1,
    CALENDAR_SECRET_KEY_V2: KEY_V2,
    CALENDAR_SECRET_KEY_VERSION: '2',
  } as unknown as NodeJS.ProcessEnv

  assert.equal(getActiveKeyVersion(env), 2)
  const m1 = readSecretMasterKey(1, env)
  const m2 = readSecretMasterKey(2, env)
  assert.equal(m1.length, 32)
  assert.equal(m2.length, 32)

  // HKDF 결정성 확인
  const subA = deriveSubKey(m2, 'oauth-hmac')
  const subB = deriveSubKey(m2, 'oauth-hmac')
  const subOther = deriveSubKey(m2, 'other-purpose')
  assert.equal(subA.equals(subB), true)
  assert.equal(subA.equals(subOther), false)

  // V2로 암호화하고, 이후 복호화는 record.key_version(1 vs 2)을 정확히 따라간다
  const recV1 = encryptSecretJson('conn-k', { token: 't1' }, { keyVersion: 1, env })
  const recV2 = encryptSecretJson('conn-k', { token: 't2' }, { env })
  assert.equal(recV1.key_version, 1)
  assert.equal(recV2.key_version, 2)
  assert.equal(decryptSecretJson<{ token: string }>('conn-k', recV1, { env }).token, 't1')
  assert.equal(decryptSecretJson<{ token: string }>('conn-k', recV2, { env }).token, 't2')

  // 마스터키 누락 시 fail-closed
  assert.throws(() => {
    readSecretMasterKey(3, env)
  }, /CALENDAR_SECRET_KEY_V3/)
})
