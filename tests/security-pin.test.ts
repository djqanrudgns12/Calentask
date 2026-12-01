import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const OLD = 'a'.repeat(64)
const NEW = 'b'.repeat(64)

type PinRow = { user_id: string; hashed_pin: string; enabled: boolean }
const db: { user: { id: string } | null; row: PinRow | null; readSnapshot: PinRow | null; updates: Array<{ payload: Record<string, unknown>; filters: Array<[string, unknown]> }> } = {
  user: { id: 'u1' },
  row: null,
  readSnapshot: null,
  updates: [],
}

function from() {
  const filters: Array<[string, unknown]> = []
  let payload: Record<string, unknown> | null = null
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => { filters.push([column, value]); return builder },
    update: (next: Record<string, unknown>) => { payload = next; return builder },
    // 읽기는 "확인 시점"의 값을 돌려준다(경합 재현용으로 실제 행과 다르게 둘 수 있다).
    maybeSingle: async () => ({ data: db.readSnapshot ?? db.row, error: null }),
    then: (resolve: (value: unknown) => void) => {
      if (!payload) return resolve({ data: null, error: null })
      db.updates.push({ payload, filters: [...filters] })
      const row = db.row
      const matches = !!row && filters.every(([column, value]) => (row as Record<string, unknown>)[column] === value)
      if (matches && row) Object.assign(row, payload)
      resolve({ data: matches ? [{ user_id: row?.user_id }] : [], error: null })
    },
  }
  return builder
}

mock.module('../src/lib/supabase/server.ts', { namedExports: {
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user } }) }, from }),
} })

// 모듈 모의가 걸린 뒤에 불러오도록 시험 안에서 가져온다(이 저장소의 tsx 변환은 최상위 await를 지원하지 않는다).
const loadAction = async () => (await import('../src/app/actions/security')).updateSecurityPin

beforeEach(() => {
  db.user = { id: 'u1' }
  db.row = { user_id: 'u1', hashed_pin: OLD, enabled: true }
  db.readSnapshot = null
  db.updates = []
})

test('PIN 변경: 현재 PIN이 맞을 때만, 확인한 PIN을 조건으로 걸어 바꾼다', async () => {
  const updateSecurityPin = await loadAction()
  const result = await updateSecurityPin(OLD, NEW)
  assert.equal(result.success, true)
  assert.equal(db.row?.hashed_pin, NEW)
  assert.deepEqual(db.updates[0].filters, [['user_id', 'u1'], ['enabled', true], ['hashed_pin', OLD]])
})

test('PIN 변경: 현재 PIN이 틀리면 갱신 요청 없이 거부한다', async () => {
  const updateSecurityPin = await loadAction()
  const result = await updateSecurityPin('c'.repeat(64), NEW)
  assert.equal(result.success, false)
  assert.match(String(result.error), /올바르지 않습니다/)
  assert.equal(db.updates.length, 0)
  assert.equal(db.row?.hashed_pin, OLD)
})

test('PIN 변경: 이전 빌드의 한 인자 호출·형식이 틀린 값은 DB에 닿기 전에 거부한다', async () => {
  const updateSecurityPin = await loadAction()
  // @ts-expect-error 배포 직후 열려 있던 탭은 새 PIN 하나만 보낸다.
  const legacy = await updateSecurityPin(NEW)
  assert.equal(legacy.success, false)
  const malformed = await updateSecurityPin(OLD, 'not-a-hash')
  assert.equal(malformed.success, false)
  assert.equal(db.updates.length, 0)
  assert.equal(db.row?.hashed_pin, OLD)
})

test('PIN 변경: 꺼진 PIN·로그아웃 상태는 거부하고, 확인과 갱신 사이에 바뀐 PIN은 덮어쓰지 않는다', async () => {
  const updateSecurityPin = await loadAction()
  db.row = { user_id: 'u1', hashed_pin: OLD, enabled: false }
  assert.equal((await updateSecurityPin(OLD, NEW)).success, false)

  db.row = { user_id: 'u1', hashed_pin: OLD, enabled: true }
  db.user = null
  assert.equal((await updateSecurityPin(OLD, NEW)).success, false)

  db.user = { id: 'u1' }
  db.row = { user_id: 'u1', hashed_pin: 'd'.repeat(64), enabled: true }
  db.readSnapshot = { user_id: 'u1', hashed_pin: OLD, enabled: true }
  const raced = await updateSecurityPin(OLD, NEW)
  assert.equal(raced.success, false)
  assert.equal(db.row.hashed_pin, 'd'.repeat(64))
})
