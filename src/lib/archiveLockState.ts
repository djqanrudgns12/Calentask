export type ArchiveLockPhase = 'checking' | 'locked' | 'unlocked'

export type PinPadMode =
  | 'loading'
  | 'error'
  | 'setup_pin'
  | 'setup_confirm'
  | 'setup_security'
  | 'locked'
  | 'reset'

export const PIN_VERIFY_TIMEOUT_MS = 8_000

export interface ArchiveLockStatus {
  isSetup: boolean
  question?: string | null
}

export interface LockTransitionInput {
  lockPhase: ArchiveLockPhase
  mode: PinPadMode
  hasInitializedLock: boolean
  isStatusLoading: boolean
  isStatusError: boolean
  status?: ArchiveLockStatus
}

export interface LockTransitionResult {
  lockPhase: ArchiveLockPhase
  mode: PinPadMode
  hasInitializedLock: boolean
}

const INTERACTIVE_FLOW_MODES: ReadonlySet<PinPadMode> = new Set([
  'setup_pin',
  'setup_confirm',
  'setup_security',
  'reset',
])

/**
 * 보안 PIN 상태 조회 결과에 따른 fail-closed 상태 전이를 계산한다.
 * - 상태 확인 전/실패 시 절대 'unlocked'나 'setup_pin'으로 떨어지지 않는다.
 * - 사용자가 PIN 설정 또는 재설정 단계를 진행 중이면 백그라운드 refetch가 모드를 덮어쓰지 않는다.
 */
export function resolveArchiveLockTransition(input: LockTransitionInput): LockTransitionResult {
  const {
    lockPhase,
    mode,
    hasInitializedLock,
    isStatusLoading,
    isStatusError,
    status,
  } = input

  // 이미 잠금이 해제된 경우 백그라운드 상태 조회 실패로 사용자를 다시 잠그지 않는다.
  if (lockPhase === 'unlocked') {
    return { lockPhase, mode, hasInitializedLock }
  }

  if (isStatusLoading) {
    return {
      lockPhase,
      mode: INTERACTIVE_FLOW_MODES.has(mode) ? mode : 'loading',
      hasInitializedLock,
    }
  }

  if (isStatusError || !status) {
    return {
      lockPhase: lockPhase === 'locked' ? 'locked' : 'checking',
      mode: INTERACTIVE_FLOW_MODES.has(mode) ? mode : 'error',
      hasInitializedLock,
    }
  }

  // 최초 초기화 완료
  if (!hasInitializedLock) {
    if (status.isSetup) {
      return {
        lockPhase: 'locked',
        mode: 'locked',
        hasInitializedLock: true,
      }
    }
    return {
      lockPhase: 'unlocked',
      mode: 'locked',
      hasInitializedLock: true,
    }
  }

  // 이후(예: 30분 자동 잠금 또는 refetch) 잠금 상태에서의 모드 보정
  if (INTERACTIVE_FLOW_MODES.has(mode)) {
    return { lockPhase, mode, hasInitializedLock }
  }

  return {
    lockPhase: 'locked',
    mode: status.isSetup ? 'locked' : 'setup_pin',
    hasInitializedLock,
  }
}

/**
 * Server Action 또는 비동기 검증 호출이 무한 대기하지 않도록 제한 시간 내에 완료되게 감싼다.
 */
export async function withPinVerifyTimeout<T>(
  promise: Promise<T>,
  timeoutMs = PIN_VERIFY_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PIN_VERIFY_TIMEOUT')), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}
