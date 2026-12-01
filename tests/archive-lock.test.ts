import assert from 'node:assert/strict'
import { after, before, beforeEach, mock, test } from 'node:test'
import {
  PIN_VERIFY_TIMEOUT_MS,
  resolveArchiveLockTransition,
  withPinVerifyTimeout,
} from '@/lib/archiveLockState'

test('PIN 설정 사용자의 초기 진입과 상태 조회 전 구간은 fail-closed 잠금이다', () => {
  const loading = resolveArchiveLockTransition({
    lockPhase: 'checking',
    mode: 'loading',
    hasInitializedLock: false,
    isStatusLoading: true,
    isStatusError: false,
  })
  assert.equal(loading.lockPhase, 'checking')
  assert.equal(loading.mode, 'loading')
  assert.equal(loading.hasInitializedLock, false)

  const settled = resolveArchiveLockTransition({
    lockPhase: loading.lockPhase,
    mode: loading.mode,
    hasInitializedLock: loading.hasInitializedLock,
    isStatusLoading: false,
    isStatusError: false,
    status: { isSetup: true, question: '졸업한 초등학교는?' },
  })
  assert.equal(settled.lockPhase, 'locked')
  assert.equal(settled.mode, 'locked')
  assert.equal(settled.hasInitializedLock, true)
})

test('PIN 미설정 사용자는 조회 성공 직후 즉시 unlocked로 전이한다', () => {
  const settled = resolveArchiveLockTransition({
    lockPhase: 'checking',
    mode: 'loading',
    hasInitializedLock: false,
    isStatusLoading: false,
    isStatusError: false,
    status: { isSetup: false, question: null },
  })
  assert.equal(settled.lockPhase, 'unlocked')
  assert.equal(settled.hasInitializedLock, true)
})

test('상태 조회 실패 시 절대 setup_pin이나 unlocked로 열리지 않고 error 모드를 유지한다(fail-closed)', () => {
  const failedAtBoot = resolveArchiveLockTransition({
    lockPhase: 'checking',
    mode: 'loading',
    hasInitializedLock: false,
    isStatusLoading: false,
    isStatusError: true,
  })
  assert.equal(failedAtBoot.lockPhase, 'checking')
  assert.equal(failedAtBoot.mode, 'error')
  assert.equal(failedAtBoot.hasInitializedLock, false)

  const failedWhileLocked = resolveArchiveLockTransition({
    lockPhase: 'locked',
    mode: 'locked',
    hasInitializedLock: true,
    isStatusLoading: false,
    isStatusError: true,
  })
  assert.equal(failedWhileLocked.lockPhase, 'locked')
  assert.equal(failedWhileLocked.mode, 'error')

  // 재시도 성공 시 정상 복구
  const recovered = resolveArchiveLockTransition({
    lockPhase: failedAtBoot.lockPhase,
    mode: failedAtBoot.mode,
    hasInitializedLock: failedAtBoot.hasInitializedLock,
    isStatusLoading: false,
    isStatusError: false,
    status: { isSetup: true },
  })
  assert.equal(recovered.lockPhase, 'locked')
  assert.equal(recovered.mode, 'locked')
  assert.equal(recovered.hasInitializedLock, true)
})

test('재설정·신규 PIN 입력 진행 중에는 백그라운드 상태 refetch가 현재 모드를 덮어쓰지 않는다', () => {
  for (const activeMode of ['reset', 'setup_pin', 'setup_confirm', 'setup_security'] as const) {
    const next = resolveArchiveLockTransition({
      lockPhase: 'locked',
      mode: activeMode,
      hasInitializedLock: true,
      isStatusLoading: false,
      isStatusError: false,
      status: { isSetup: false },
    })
    assert.equal(next.lockPhase, 'locked')
    assert.equal(next.mode, activeMode)
  }

  // 이미 잠금 해제된 뒤 백그라운드 오류가 와도 사용자를 강제 잠금하지 않는다
  const afterUnlockError = resolveArchiveLockTransition({
    lockPhase: 'unlocked',
    mode: 'locked',
    hasInitializedLock: true,
    isStatusLoading: false,
    isStatusError: true,
  })
  assert.equal(afterUnlockError.lockPhase, 'unlocked')
})

test('withPinVerifyTimeout은 8초 상한 초과 시 영구 대기를 끊고 타임아웃 오류를 던진다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const neverResolves = new Promise<never>(() => {})
    const pending = withPinVerifyTimeout(neverResolves, PIN_VERIFY_TIMEOUT_MS)
    mock.timers.tick(PIN_VERIFY_TIMEOUT_MS)
    await assert.rejects(pending, { message: 'PIN_VERIFY_TIMEOUT' })

    const fast = await withPinVerifyTimeout(Promise.resolve({ success: true }), PIN_VERIFY_TIMEOUT_MS)
    assert.equal(fast.success, true)
  } finally {
    mock.timers.reset()
  }
})

describeStoreIsolationTests()

function describeStoreIsolationTests() {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const saved = new Map<string, string>()

  before(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => { saved.set(k, v) },
        removeItem: (k: string) => { saved.delete(k) },
      },
    })
  })

  after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })

  beforeEach(() => {
    saved.clear()
  })

  test('useArchiveStore 초기 잠금 상태는 fail-closed이며 localStorage에 잠금 해제를 영속화하지 않는다', async () => {
    const { useArchiveStore } = await import('@/store/useArchiveStore')
    const initial = useArchiveStore.getState()
    assert.equal(initial.lockPhase, 'checking')
    assert.equal(initial.isPinLocked, true)

    initial.setLockPhase('unlocked')
    assert.equal(useArchiveStore.getState().isPinLocked, false)
    // 영속 기록은 잠시 모아서 쓴다. 영속 필드를 하나 바꾸고 실제로 기록된 뒤에 잠금 필드가 빠졌는지 본다.
    useArchiveStore.getState().setActiveTabId('tab-persist-check')
    await new Promise(resolve => setTimeout(resolve, 600))
    const persistedRaw = saved.get('archive-store')
    assert.ok(persistedRaw, '영속 기록이 쓰여야 잠금 필드 제외를 검증할 수 있다')
    const parsed = JSON.parse(persistedRaw)
    assert.equal(parsed.state?.activeTabId, 'tab-persist-check')
    assert.equal(parsed.state?.isPinLocked, undefined)
    assert.equal(parsed.state?.lockPhase, undefined)
    assert.equal(parsed.state?.hasInitializedLock, undefined)

    useArchiveStore.getState().setPinLocked(true)
    assert.equal(useArchiveStore.getState().lockPhase, 'locked')
    assert.equal(useArchiveStore.getState().isPinLocked, true)
  })
}
