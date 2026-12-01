import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

export interface EncryptedSecretRecord {
  key_version: number
  iv_b64: string
  tag_b64: string
  ciphertext_b64: string
}

export function getActiveKeyVersion(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.CALENDAR_SECRET_KEY_VERSION?.trim()
  if (!raw) return 1
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`유효하지 않은 CALENDAR_SECRET_KEY_VERSION: ${raw}`)
  }
  return parsed
}

export function readSecretMasterKey(version: number, env: NodeJS.ProcessEnv = process.env): Buffer {
  const varName = `CALENDAR_SECRET_KEY_V${version}`
  const raw = env[varName]?.trim()
  if (!raw) {
    throw new Error(`${varName} 환경변수가 설정되지 않았습니다.`)
  }

  let keyBuf: Buffer
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    keyBuf = Buffer.from(raw, 'hex')
  } else {
    keyBuf = Buffer.from(raw, 'base64')
  }

  if (keyBuf.length !== 32) {
    throw new Error(`${varName}는 정확히 32바이트(base64 또는 64자리 hex)여야 합니다.`)
  }
  return keyBuf
}

export function deriveSubKey(masterKey: Buffer, info: string, salt = 'calentask-sync-v1'): Buffer {
  return Buffer.from(hkdfSync('sha256', masterKey, Buffer.from(salt, 'utf8'), Buffer.from(info, 'utf8'), 32))
}

export function encryptSecretJson(
  connectionId: string,
  payload: unknown,
  opts?: { keyVersion?: number; env?: NodeJS.ProcessEnv }
): EncryptedSecretRecord {
  const env = opts?.env ?? process.env
  const keyVersion = opts?.keyVersion ?? getActiveKeyVersion(env)
  const key = readSecretMasterKey(keyVersion, env)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(connectionId, 'utf8'))

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8')
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()

  return {
    key_version: keyVersion,
    iv_b64: iv.toString('base64'),
    tag_b64: tag.toString('base64'),
    ciphertext_b64: encrypted.toString('base64'),
  }
}

export function decryptSecretJson<T = Record<string, unknown>>(
  connectionId: string,
  record: EncryptedSecretRecord,
  opts?: { env?: NodeJS.ProcessEnv }
): T {
  const env = opts?.env ?? process.env
  const key = readSecretMasterKey(record.key_version, env)
  const iv = Buffer.from(record.iv_b64, 'base64')
  const tag = Buffer.from(record.tag_b64, 'base64')
  const ciphertext = Buffer.from(record.ciphertext_b64, 'base64')

  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('손상된 암호화 비밀 메타데이터(IV/AuthTag 길이 오류)입니다.')
  }

  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(connectionId, 'utf8'))
  decipher.setAuthTag(tag)

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return JSON.parse(decrypted.toString('utf8')) as T
}
