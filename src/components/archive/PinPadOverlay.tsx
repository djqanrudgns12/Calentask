'use client'

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useArchiveStore } from '@/store/useArchiveStore';
import { useSecurityPinStatus, useSetupSecurityPin, useVerifySecurityAnswer } from '@/hooks/useSecurityQueries';
import { useAutoLock } from '@/hooks/useAutoLock';
import { Delete, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SurfacePanel, SurfaceWell, UiIcon } from '@/components/system';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import {
  PIN_VERIFY_TIMEOUT_MS,
  resolveArchiveLockTransition,
  withPinVerifyTimeout,
  type PinPadMode,
} from '@/lib/archiveLockState';
import { ArchiveUnlockError, verifyArchivePin } from '@/lib/archiveUnlock';

const PRESET_QUESTIONS = [
  "졸업한 초등학교 이름은?",
  "어릴 적 살던 동네 이름은?",
  "가장 감명깊게 본 영화는?",
  "기억에 남는 추억의 장소는?",
  "CUSTOM"
];

// 중첩 오버레이(예: 아카이브 위 환경설정 모달) 시 최상단 인스턴스만 키보드 입력을 처리하기 위한 스택
const activePinPadStack: symbol[] = [];

// Simple hash function for client side before sending to server
async function hashText(text: string) {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('CRYPTO_UNAVAILABLE');
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export function PinPadOverlay({ children }: { children: React.ReactNode }) {
  const lockPhase = useArchiveStore(s => s.lockPhase);
  const setLockPhase = useArchiveStore(s => s.setLockPhase);
  const hasInitializedLock = useArchiveStore(s => s.hasInitializedLock);
  const setHasInitializedLock = useArchiveStore(s => s.setHasInitializedLock);

  const {
    data: status,
    isLoading: isStatusLoading,
    isError: isStatusError,
    isFetching: isStatusFetching,
    refetch: refetchStatus,
  } = useSecurityPinStatus();

  const setupMutation = useSetupSecurityPin();
  const verifyAnswerMutation = useVerifySecurityAnswer();

  // 30분 방치 자동 잠금: PIN 설정이 정상 확인된 사용자만 활성화
  const isAutoLockEnabled = !isStatusLoading && !isStatusError && !!status?.isSetup;
  useAutoLock(isAutoLockEnabled);

  const [interactiveMode, setInteractiveMode] = useState<
    'setup_pin' | 'setup_confirm' | 'setup_security' | 'reset' | null
  >(null);

  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');

  const [error, setError] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);

  const [questionType, setQuestionType] = useState<string>('');
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const overlayIdRef = useRef<symbol | null>(null);
  if (overlayIdRef.current === null) {
    overlayIdRef.current = Symbol('PinPadOverlay');
  }
  const isMountedRef = useRef(true);
  const isProcessingRef = useRef(false);
  const verifySeqRef = useRef(0);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
      if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
    };
  }, []);

  const isOverlayOpen = lockPhase !== 'unlocked';

  useEffect(() => {
    const overlayId = overlayIdRef.current!;
    if (!isOverlayOpen) return;
    activePinPadStack.push(overlayId);
    return () => {
      const idx = activePinPadStack.lastIndexOf(overlayId);
      if (idx !== -1) activePinPadStack.splice(idx, 1);
    };
  }, [isOverlayOpen]);

  // 초기 접속 잠금 + fail-closed 상태/모드 동기화 (mode는 렌더 시점에 결정해 effect 내 setState 회피)
  const lockTransition = resolveArchiveLockTransition({
    lockPhase,
    mode: interactiveMode ?? (lockPhase === 'unlocked' ? 'locked' : 'loading'),
    hasInitializedLock,
    isStatusLoading,
    isStatusError,
    status,
  });
  const mode: PinPadMode = lockTransition.mode;

  useEffect(() => {
    if (lockTransition.hasInitializedLock !== hasInitializedLock) {
      setHasInitializedLock(lockTransition.hasInitializedLock);
    }
    if (lockTransition.lockPhase !== lockPhase) {
      setLockPhase(lockTransition.lockPhase);
    }
  }, [
    lockTransition.hasInitializedLock,
    lockTransition.lockPhase,
    hasInitializedLock,
    lockPhase,
    setLockPhase,
    setHasInitializedLock,
  ]);

  // Lockout countdown timer
  useEffect(() => {
    if (lockoutTime > 0) {
      const timer = setTimeout(() => setLockoutTime(l => l - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [lockoutTime]);

  const triggerError = useCallback(() => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    setError(true);
    errorTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setPin('');
      setError(false);
    }, 500);
  }, []);

  const handleVerifyPin = useCallback(async (inputPin: string) => {
    if (lockoutTime > 0 || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    const seq = ++verifySeqRef.current;

    try {
      const hashedPin = await hashText(inputPin);
      // 서버 액션은 클라이언트에서 한 줄로 처리되어 다른 조회가 밀리면 PIN 확인도 기다렸다.
      // 대기열 밖 Route Handler로 확인하고, 제한 시간(8초)이 지나면 요청을 실제로 끊는다.
      const matched = await verifyArchivePin(hashedPin);

      if (!isMountedRef.current || verifySeqRef.current !== seq) return;

      if (matched) {
        setInteractiveMode(null);
        setLockPhase('unlocked');
        setPin('');
        setAttempts(0);
      } else {
        const newAttempts = attempts + 1;
        setAttempts(newAttempts);

        if (newAttempts >= 5) {
          setLockoutTime(30); // 30 seconds lockout
          setAttempts(0);
        }
        triggerError();
      }
    } catch (err) {
      if (!isMountedRef.current || verifySeqRef.current !== seq) return;
      console.error('handleVerifyPin error:', err);
      const message =
        err instanceof ArchiveUnlockError
          ? err.message
          : err instanceof Error && err.message === 'CRYPTO_UNAVAILABLE'
            ? '보안 연결(HTTPS)에서만 2차 비밀번호를 확인할 수 있습니다.'
            : '확인 중 연결이 끊겼습니다. 다시 입력해 주세요.';
      toast.error(message);
      setPin('');
    } finally {
      isProcessingRef.current = false;
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [lockoutTime, setLockPhase, attempts, triggerError]);

  const handleKeyPress = useCallback((num: string) => {
    // Add haptic feedback for mobile devices
    if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
      window.navigator.vibrate(30);
    }

    if (pin.length < 4 && lockoutTime === 0 && !isProcessing && !isProcessingRef.current) {
      const newPin = pin + num;
      setPin(newPin);

      if (newPin.length === 4) {
        if (mode === 'locked') {
          void handleVerifyPin(newPin);
        } else if (mode === 'setup_pin') {
          if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
          stepTimerRef.current = setTimeout(() => {
            if (!isMountedRef.current) return;
            setFirstPin(newPin);
            setPin('');
            setInteractiveMode('setup_confirm');
          }, 300);
        } else if (mode === 'setup_confirm') {
          if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
          stepTimerRef.current = setTimeout(() => {
            if (!isMountedRef.current) return;
            if (newPin === firstPin) {
              setPin('');
              setInteractiveMode('setup_security');
            } else {
              triggerError();
              stepTimerRef.current = setTimeout(() => {
                if (!isMountedRef.current) return;
                setFirstPin('');
                setInteractiveMode('setup_pin');
              }, 800);
            }
          }, 300);
        }
      }
    }
  }, [pin, lockoutTime, isProcessing, mode, firstPin, handleVerifyPin, triggerError]);

  const handleDelete = useCallback(() => {
    if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
      window.navigator.vibrate(20);
    }
    if (!isProcessing && !isProcessingRef.current) {
      setPin(prev => prev.slice(0, -1));
    }
  }, [isProcessing]);

  // Add global keyboard support for desktop responsiveness (잠금 상태이고 최상단 오버레이일 때만)
  useEffect(() => {
    if (lockPhase !== 'locked') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (activePinPadStack[activePinPadStack.length - 1] !== overlayIdRef.current) return;
      // Only handle if we're in a PIN input mode and not focused on an input field (like during setup_security)
      if (['locked', 'setup_pin', 'setup_confirm'].includes(mode) && document.activeElement?.tagName !== 'INPUT') {
        if (/^[0-9]$/.test(e.key)) {
          handleKeyPress(e.key);
        } else if (e.key === 'Backspace') {
          handleDelete();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lockPhase, mode, handleKeyPress, handleDelete]);

  const handleSetupSecurity = async () => {
    if (!answer.trim() || isProcessingRef.current) return;
    const finalQuestion = questionType === 'CUSTOM' ? customQuestion : questionType;
    if (!finalQuestion.trim()) return;

    isProcessingRef.current = true;
    setIsProcessing(true);

    try {
      const hashedPin = await hashText(firstPin);
      const hashedAnswer = await hashText(answer.trim());

      const result = await withPinVerifyTimeout(
        setupMutation.mutateAsync({
          pin: hashedPin,
          question: finalQuestion,
          answer: hashedAnswer,
        }),
        PIN_VERIFY_TIMEOUT_MS,
      );

      if (!isMountedRef.current) return;

      if (result.success) {
        setPin('');
        setFirstPin('');
        setAnswer('');
        setQuestionType('');
        setCustomQuestion('');
        setInteractiveMode(null);
        setLockPhase('unlocked');
        toast.success('보안 질문 및 2차 비밀번호가 성공적으로 설정되었습니다.');
      } else {
        toast.error(result.error || '보안 설정에 실패했습니다. 다시 시도해주세요.');
      }
    } catch (err) {
      console.error('handleSetupSecurity error:', err);
      toast.error('보안 설정 중 오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      isProcessingRef.current = false;
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  };

  const handleResetVerify = async () => {
    if (!answer.trim() || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);

    try {
      const hashedAnswer = await hashText(answer.trim());
      const result = await withPinVerifyTimeout(
        verifyAnswerMutation.mutateAsync(hashedAnswer),
        PIN_VERIFY_TIMEOUT_MS,
      );

      if (!isMountedRef.current) return;

      if (result.success) {
        setFirstPin('');
        setPin('');
        setAnswer('');
        setQuestionType('');
        setInteractiveMode('setup_pin');
        toast.success('인증 성공! 새 2차 비밀번호를 설정해주세요.');
      } else {
        toast.error('답변이 일치하지 않습니다.');
      }
    } catch (err) {
      console.error('handleResetVerify error:', err);
      toast.error('인증 중 오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      isProcessingRef.current = false;
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  };

  let title = '보관함 잠금';
  let subtitle = '4자리 2차 비밀번호를 입력하세요';
  if (mode === 'loading') {
    title = '보안 상태 확인 중';
    subtitle = '잠시만 기다려주세요...';
  } else if (mode === 'error') {
    title = '보안 상태 확인 실패';
    subtitle = '연결 상태를 확인한 뒤 다시 시도해 주세요.';
  } else if (mode === 'setup_pin') {
    title = '2차 비밀번호 설정';
    subtitle = '새로운 4자리 PIN을 입력하세요';
  } else if (mode === 'setup_confirm') {
    title = '2차 비밀번호 확인';
    subtitle = 'PIN을 한 번 더 입력하세요';
  } else if (mode === 'setup_security') {
    title = '보안 질문 설정';
    subtitle = 'PIN 분실 시 본인 확인에 사용됩니다.';
  } else if (mode === 'reset') {
    title = '2차 비밀번호 재설정';
    subtitle = '등록된 보안 질문의 답변을 입력하세요';
  }

  return (
    <div className="relative w-full flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 잠금 또는 확인 중에는 본문을 마운트하지 않아 사전 조회·노출을 막는다 */}
      <div
        aria-hidden={isOverlayOpen}
        className={cn(
          'w-full flex-1 flex flex-col min-h-0 transition-opacity duration-200',
          isOverlayOpen ? 'pointer-events-none select-none opacity-20' : 'opacity-100',
        )}
      >
        {lockPhase === 'unlocked' ? children : <div className="w-full flex-1 min-h-0" aria-hidden="true" />}
      </div>

      {/* 단일 백드롭 + 모노크롬 SurfacePanel PIN 오버레이 */}
      <AnimatePresence>
        {isOverlayOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-[var(--ct-bg-backdrop)] p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="w-full max-w-[356px] my-auto"
            >
              <SurfacePanel className="bg-[var(--ct-bg-canvas)] border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-modal)] p-6 flex flex-col items-center">
                <div className="mb-4 flex size-11 items-center justify-center rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)]">
                  {mode === 'loading' ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--ct-text-secondary)]" />
                  ) : mode === 'error' || mode.startsWith('setup') ? (
                    <UiIcon name="shield" size={20} />
                  ) : (
                    <UiIcon name="lock" size={20} />
                  )}
                </div>

                <h2 className="font-display text-[18px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] mb-1">
                  {title}
                </h2>
                <p className="text-ct-control text-[var(--ct-text-secondary)] mb-6 text-center px-2">
                  {lockoutTime > 0 ? (
                    <span className="text-[var(--ct-danger)] font-semibold ct-tnum">
                      {lockoutTime}초 후 다시 시도하세요
                    </span>
                  ) : (
                    subtitle
                  )}
                </p>

                {mode === 'error' && (
                  <Button
                    type="button"
                    onClick={() => void refetchStatus()}
                    disabled={isStatusFetching}
                    className="w-full whitespace-nowrap"
                  >
                    {isStatusFetching && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>다시 시도</span>
                  </Button>
                )}

                {(mode === 'locked' || mode === 'setup_pin' || mode === 'setup_confirm') && (
                  <>
                    {/* PIN 인디케이터 */}
                    <motion.div
                      animate={error ? { x: [-8, 8, -8, 8, 0] } : {}}
                      transition={{ duration: 0.35 }}
                      className="flex items-center gap-3.5 mb-6"
                    >
                      {[0, 1, 2, 3].map((i) => (
                        <div
                          key={i}
                          className={cn(
                            'size-3 rounded-full transition-all duration-150',
                            error
                              ? 'bg-[var(--ct-danger)]'
                              : pin.length > i
                                ? 'bg-[var(--ct-cta-bg)] scale-110'
                                : 'bg-[var(--ct-bg-subtle)] border border-[var(--ct-border-strong)]',
                          )}
                        />
                      ))}
                    </motion.div>

                    {/* 모노크롬 숫자 키패드 (ct-tnum) */}
                    <div className="grid grid-cols-3 gap-2.5 w-full">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => handleKeyPress(num)}
                          disabled={isProcessing || lockoutTime > 0}
                          className="h-14 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] text-[19px] font-semibold ct-tnum transition-[background-color,border-color,transform] duration-[120ms] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] active:bg-[var(--ct-bg-active-row)] active:scale-[0.97] disabled:opacity-45 touch-manipulation"
                        >
                          {num}
                        </button>
                      ))}
                      <div />
                      <button
                        type="button"
                        onClick={() => handleKeyPress('0')}
                        disabled={isProcessing || lockoutTime > 0}
                        className="h-14 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] text-[19px] font-semibold ct-tnum transition-[background-color,border-color,transform] duration-[120ms] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] active:bg-[var(--ct-bg-active-row)] active:scale-[0.97] disabled:opacity-45 touch-manipulation"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={isProcessing}
                        aria-label="지우기"
                        className="h-14 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] flex items-center justify-center transition-[background-color,color,border-color,transform] duration-[120ms] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] active:scale-[0.97] disabled:opacity-45 touch-manipulation"
                      >
                        <Delete className="w-5 h-5" />
                      </button>
                    </div>

                    {mode === 'locked' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAnswer('');
                          setInteractiveMode('reset');
                        }}
                        className="mt-5 text-ct-meta font-medium text-[var(--ct-text-secondary)] hover:text-[var(--ct-accent)] transition-colors whitespace-nowrap"
                      >
                        2차 비밀번호를 잊으셨나요? (재설정)
                      </button>
                    )}
                  </>
                )}

                {mode === 'setup_security' && (
                  <div className="w-full space-y-3.5">
                    <div className="space-y-1.5">
                      <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                        질문 선택
                      </Label>
                      <Select
                        value={questionType}
                        onValueChange={(value) => {
                          if (typeof value === 'string') setQuestionType(value);
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="보안 질문을 선택하세요" />
                        </SelectTrigger>
                        <SelectContent>
                          {PRESET_QUESTIONS.map((q) => (
                            <SelectItem key={q} value={q}>
                              {q === 'CUSTOM' ? '직접 입력...' : q}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {questionType === 'CUSTOM' && (
                      <div className="space-y-1.5">
                        <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                          질문 직접 입력
                        </Label>
                        <Input
                          value={customQuestion}
                          onChange={(e) => setCustomQuestion(e.target.value)}
                          placeholder="자신만의 질문을 입력하세요"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                        답변 입력
                      </Label>
                      <Input
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="답변을 입력하세요"
                      />
                    </div>

                    <Button
                      type="button"
                      onClick={handleSetupSecurity}
                      disabled={
                        isProcessing ||
                        !questionType ||
                        (questionType === 'CUSTOM' && !customQuestion.trim()) ||
                        !answer.trim()
                      }
                      className="w-full mt-2 whitespace-nowrap"
                    >
                      {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>설정 완료</span>
                    </Button>
                  </div>
                )}

                {mode === 'reset' && (
                  <div className="w-full space-y-3.5">
                    <SurfaceWell className="p-3.5">
                      <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] text-center">
                        Q. {status?.question || '보안 질문이 설정되지 않았습니다.'}
                      </p>
                    </SurfaceWell>

                    <div className="space-y-1.5">
                      <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                        답변 입력
                      </Label>
                      <Input
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="설정했던 답변을 입력하세요"
                        className="text-center font-semibold"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleResetVerify();
                        }}
                      />
                    </div>

                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setInteractiveMode(null)}
                        className="flex-1 whitespace-nowrap"
                      >
                        취소
                      </Button>
                      <Button
                        type="button"
                        variant="accent"
                        onClick={handleResetVerify}
                        disabled={isProcessing || !answer.trim()}
                        className="flex-1 whitespace-nowrap"
                      >
                        {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>확인</span>
                      </Button>
                    </div>
                  </div>
                )}
              </SurfacePanel>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
