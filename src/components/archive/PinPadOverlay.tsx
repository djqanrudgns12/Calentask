'use client'

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useArchiveStore } from '@/store/useArchiveStore';
import {
  useSecurityPinStatus,
  useSetupSecurityPin,
  useVerifyPin,
  useVerifySecurityAnswer,
} from '@/hooks/useSecurityQueries';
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

const PRESET_QUESTIONS = [
  '졸업한 초등학교 이름은?',
  '어릴 적 살던 동네 이름은?',
  '가장 감명깊게 본 영화는?',
  '기억에 남는 추억의 장소는?',
  'CUSTOM',
] as const;

type PinMode = 'loading' | 'setup_pin' | 'setup_confirm' | 'setup_security' | 'locked' | 'reset';

async function hashText(text: string) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function PinPadOverlay({ children }: { children: React.ReactNode }) {
  const { isPinLocked, setPinLocked, hasInitializedLock, setHasInitializedLock } = useArchiveStore();
  const { data: status, isLoading: isStatusLoading } = useSecurityPinStatus();

  const setupMutation = useSetupSecurityPin();
  const verifyPinMutation = useVerifyPin();
  const verifyAnswerMutation = useVerifySecurityAnswer();

  // 30분 방치 자동 잠금: PIN이 설정된 사용자만 활성화
  const isAutoLockEnabled = !isStatusLoading && !!status?.isSetup;
  useAutoLock(isAutoLockEnabled);

  const [modeOverride, setModeOverride] = useState<Exclude<PinMode, 'loading'> | null>(null);
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');

  const [error, setError] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);

  const [questionType, setQuestionType] = useState<string>('');
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // 상태 기반 파생 모드 (effect 내 동기 setState 회피)
  const mode: PinMode = isStatusLoading
    ? 'loading'
    : (modeOverride ?? (status?.isSetup ? 'locked' : 'setup_pin'));

  // 초기 접속 잠금: 처음 로드 시 PIN이 설정되어 있으면 잠금 활성화
  useEffect(() => {
    if (isStatusLoading) return;
    if (!hasInitializedLock) {
      if (status?.isSetup) {
        setPinLocked(true);
      }
      setHasInitializedLock(true);
    }
  }, [isStatusLoading, status?.isSetup, setPinLocked, hasInitializedLock, setHasInitializedLock]);

  // 잠금 해제 대기 카운트다운
  useEffect(() => {
    if (lockoutTime > 0) {
      const timer = setTimeout(() => setLockoutTime((l) => l - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [lockoutTime]);

  const triggerError = useCallback(() => {
    setError(true);
    setTimeout(() => {
      setPin('');
      setError(false);
    }, 500);
  }, []);

  const handleVerifyPin = useCallback(
    async (inputPin: string) => {
      if (lockoutTime > 0) return;
      setIsProcessing(true);
      try {
        const hashedPin = await hashText(inputPin);
        const result = await verifyPinMutation.mutateAsync(hashedPin);

        if (result.success) {
          setPinLocked(false);
          setPin('');
          setAttempts(0);
          setModeOverride(null);
        } else {
          const newAttempts = attempts + 1;
          setAttempts(newAttempts);
          if (newAttempts >= 5) {
            setLockoutTime(30);
            setAttempts(0);
          }
          triggerError();
        }
      } finally {
        setIsProcessing(false);
      }
    },
    [attempts, lockoutTime, setPinLocked, triggerError, verifyPinMutation],
  );

  const handleKeyPress = useCallback(
    (num: string) => {
      if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(25);
      }

      if (pin.length < 4 && lockoutTime === 0 && !isProcessing) {
        const newPin = pin + num;
        setPin(newPin);

        if (newPin.length === 4) {
          if (mode === 'locked') {
            void handleVerifyPin(newPin);
          } else if (mode === 'setup_pin') {
            setTimeout(() => {
              setFirstPin(newPin);
              setPin('');
              setModeOverride('setup_confirm');
            }, 240);
          } else if (mode === 'setup_confirm') {
            setTimeout(() => {
              if (newPin === firstPin) {
                setPin('');
                setModeOverride('setup_security');
              } else {
                triggerError();
                setTimeout(() => {
                  setFirstPin('');
                  setModeOverride('setup_pin');
                }, 700);
              }
            }, 240);
          }
        }
      }
    },
    [firstPin, handleVerifyPin, isProcessing, lockoutTime, mode, pin, triggerError],
  );

  const handleDelete = useCallback(() => {
    if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
      window.navigator.vibrate(18);
    }
    if (!isProcessing) {
      setPin((prev) => prev.slice(0, -1));
    }
  }, [isProcessing]);

  useEffect(() => {
    if (!isPinLocked) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        ['locked', 'setup_pin', 'setup_confirm'].includes(mode) &&
        document.activeElement?.tagName !== 'INPUT'
      ) {
        if (/^[0-9]$/.test(e.key)) {
          handleKeyPress(e.key);
        } else if (e.key === 'Backspace') {
          handleDelete();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDelete, handleKeyPress, isPinLocked, mode]);

  const handleSetupSecurity = async () => {
    if (!answer.trim()) return;
    const finalQuestion = questionType === 'CUSTOM' ? customQuestion : questionType;
    if (!finalQuestion.trim()) return;

    setIsProcessing(true);
    try {
      const hashedPin = await hashText(firstPin);
      const hashedAnswer = await hashText(answer.trim());

      const result = await setupMutation.mutateAsync({
        pin: hashedPin,
        question: finalQuestion,
        answer: hashedAnswer,
      });

      if (result.success) {
        setPinLocked(false);
        setModeOverride(null);
        setPin('');
        setFirstPin('');
        setAnswer('');
        toast.success('보안 질문 및 2차 비밀번호가 설정되었습니다.');
      } else {
        toast.error(result.error || '보안 설정에 실패했습니다. 다시 시도해주세요.');
      }
    } catch (err) {
      console.error('handleSetupSecurity error:', err);
      toast.error('보안 설정 중 오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResetVerify = async () => {
    if (!answer.trim()) return;
    setIsProcessing(true);
    try {
      const hashedAnswer = await hashText(answer.trim());
      const result = await verifyAnswerMutation.mutateAsync(hashedAnswer);

      if (result.success) {
        setFirstPin('');
        setPin('');
        setAnswer('');
        setQuestionType('');
        setModeOverride('setup_pin');
        toast.success('인증에 성공했습니다. 새 2차 비밀번호를 설정하세요.');
      } else {
        toast.error('답변이 일치하지 않습니다.');
      }
    } catch (err) {
      console.error('handleResetVerify error:', err);
      toast.error('인증 중 오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setIsProcessing(false);
    }
  };

  let title = '보관함 잠금';
  let subtitle = '4자리 2차 비밀번호를 입력하세요';
  if (mode === 'loading') {
    title = '보안 상태 확인 중';
    subtitle = '잠시만 기다려주세요...';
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
      {/* 잠금 해제 전 하위 콘텐츠 (중첩 블러 제거) */}
      <div
        aria-hidden={isPinLocked}
        className={cn(
          'w-full flex-1 flex flex-col min-h-0 transition-opacity duration-200',
          isPinLocked ? 'pointer-events-none select-none opacity-20' : 'opacity-100',
        )}
      >
        {children}
      </div>

      {/* 단일 백드롭 + 모노크롬 SurfacePanel PIN 오버레이 */}
      <AnimatePresence>
        {isPinLocked && (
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
                  ) : mode.startsWith('setup') ? (
                    <UiIcon name="shield" size={20} />
                  ) : (
                    <UiIcon name="lock" size={20} />
                  )}
                </div>

                <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] mb-1">
                  {title}
                </h2>
                <p className="text-[12.5px] text-[var(--ct-text-muted)] mb-6 text-center px-2">
                  {lockoutTime > 0 ? (
                    <span className="text-[var(--ct-danger)] font-semibold ct-tnum">
                      {lockoutTime}초 후 다시 시도하세요
                    </span>
                  ) : (
                    subtitle
                  )}
                </p>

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
                          setModeOverride('reset');
                        }}
                        className="mt-5 text-[12px] font-medium text-[var(--ct-text-muted)] hover:text-[var(--ct-accent)] transition-colors whitespace-nowrap"
                      >
                        2차 비밀번호를 잊으셨나요? (재설정)
                      </button>
                    )}
                  </>
                )}

                {mode === 'setup_security' && (
                  <div className="w-full space-y-3.5">
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-semibold text-[var(--ct-text-secondary)]">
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
                        <Label className="text-[12px] font-semibold text-[var(--ct-text-secondary)]">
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
                      <Label className="text-[12px] font-semibold text-[var(--ct-text-secondary)]">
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
                      <p className="text-[13px] font-semibold text-[var(--ct-text-primary)] text-center">
                        Q. {status?.question || '보안 질문이 설정되지 않았습니다.'}
                      </p>
                    </SurfaceWell>

                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-semibold text-[var(--ct-text-secondary)]">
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
                        onClick={() => setModeOverride(null)}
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
