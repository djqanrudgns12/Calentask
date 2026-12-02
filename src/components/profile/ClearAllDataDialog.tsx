'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { resetAllActivitiesV2Action } from '@/app/actions/syncIntegrations'
import { useSyncConnections } from '@/hooks/useCalendarQueries'
import { useSyncJobStore } from '@/store/useSyncJobStore'

export function ClearAllDataDialog({ compact = false }: { compact?: boolean } = {}) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<1 | 2>(1)
  const [resetMode, setResetMode] = useState<'local_and_disconnect' | 'remote_too'>(
    'local_and_disconnect'
  )
  const [remoteConfirmText, setRemoteConfirmText] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  const queryClient = useQueryClient()
  const { data: hubState } = useSyncConnections(open)
  const hasActiveConnection = Boolean(hubState?.hasAnyActiveConnection)

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen)
    if (!newOpen) {
      setTimeout(() => {
        setStep(1)
        setResetMode('local_and_disconnect')
        setRemoteConfirmText('')
      }, 250)
    }
  }

  const handleDelete = async () => {
    const modeToRun = hasActiveConnection ? resetMode : 'local_and_disconnect'
    if (modeToRun === 'remote_too' && remoteConfirmText.trim() !== '모두 삭제') {
      toast.error('확인을 위해 "모두 삭제"를 정확히 입력해 주세요.')
      return
    }

    try {
      setIsDeleting(true)
      const res = await resetAllActivitiesV2Action(modeToRun)
      if (!res.ok) {
        toast.error(res.error || '초기화 중 오류가 발생했습니다.')
        return
      }

      useSyncJobStore.getState().setJob(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] }),
        queryClient.invalidateQueries({ queryKey: ['pendingActivities'] }),
        queryClient.invalidateQueries({ queryKey: ['deleted_activities'] }),
        queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
        queryClient.invalidateQueries({ queryKey: ['userProfile'] }),
      ])

      toast.success(
        modeToRun === 'remote_too'
          ? 'Calentask와 연결된 외부 캘린더 일정을 모두 삭제하고 초기화를 완료했습니다.'
          : hasActiveConnection
            ? 'Calentask 일정을 모두 삭제하고 외부 연동을 안전하게 해제했습니다.'
            : '모든 일정 데이터를 초기화했습니다.'
      )
      handleOpenChange(false)
    } catch (error) {
      console.error('Failed to delete all data:', error)
      toast.error('초기화 중 오류가 발생했습니다.')
    } finally {
      setIsDeleting(false)
    }
  }

  const needsConfirmInput = hasActiveConnection && resetMode === 'remote_too'

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          compact ? (
            <Button
              variant="ghost"
              size="icon"
              title="전체 내용 초기화"
              aria-label="전체 내용 초기화"
              className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] shrink-0"
            />
          ) : (
            <Button
              variant="outline"
              className="w-full text-ct-control font-medium border-[var(--ct-danger-soft)] text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] justify-center"
            />
          )
        }
      >
        <UiIcon
          name="trash"
          size={compact ? 16 : 16}
          className={compact ? undefined : 'mr-1.5'}
        />
        {!compact && <span>전체 내용 초기화</span>}
      </DialogTrigger>

      <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden">
        <div className="p-6">
          <div className="w-11 h-11 rounded-full bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 flex items-center justify-center mb-4 mx-auto">
            <UiIcon name="alert" size={20} strokeWidth={1.75} className="text-[var(--ct-danger)]" />
          </div>

          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="font-display text-ct-toolbar font-bold text-[var(--ct-text-primary)] mb-1.5">
              {step === 1 ? '캘린더 전체 초기화' : '최종 확인'}
            </DialogTitle>
            <DialogDescription className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed">
              {step === 1 ? (
                <>
                  등록된 <strong className="font-semibold text-[var(--ct-text-primary)]">모든 Calentask 일정과 동기화 이력</strong>이 영구 삭제됩니다.
                  {hasActiveConnection && (
                    <span className="block mt-1.5 text-ct-meta text-[var(--ct-text-muted)]">
                      외부 캘린더(Google/Naver)에 연동된 일정을 어떻게 처리할지 선택해 주세요.
                    </span>
                  )}
                </>
              ) : needsConfirmInput ? (
                <span className="text-[var(--ct-danger)] font-medium block">
                  Calentask 데이터뿐 아니라 연결된 Google/Naver 원격 캘린더의 일정도 함께 삭제됩니다. 계속하려면 아래에 &ldquo;모두 삭제&rdquo;를 입력하세요.
                </span>
              ) : (
                <>
                  <span className="text-[var(--ct-danger)] font-semibold">
                    정말 모든 데이터를 삭제하시겠습니까?
                  </span>
                  <br />
                  휴지통에서도 복구할 수 없으며, {hasActiveConnection ? '외부 캘린더 원본 일정은 남고 연동만 해제됩니다.' : '이 작업은 되돌릴 수 없습니다.'}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {step === 1 && hasActiveConnection && (
            <div className="mt-4 space-y-2 text-left">
              <button
                type="button"
                onClick={() => setResetMode('local_and_disconnect')}
                className={`w-full p-3 rounded-[var(--ct-radius-card)] border transition-colors text-left flex items-start gap-2.5 ${
                  resetMode === 'local_and_disconnect'
                    ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                    : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    resetMode === 'local_and_disconnect'
                      ? 'border-[var(--ct-accent)]'
                      : 'border-[var(--ct-border-strong)]'
                  }`}
                >
                  {resetMode === 'local_and_disconnect' && (
                    <span className="w-2 h-2 rounded-full bg-[var(--ct-accent)]" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                    Calentask에서만 삭제 + 외부 연동 해제 (권장)
                  </div>
                  <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-relaxed">
                    Calentask 일정과 연동 정보만 지웁니다. Google·Naver 캘린더의 일정은 그대로 보존됩니다.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setResetMode('remote_too')}
                className={`w-full p-3 rounded-[var(--ct-radius-card)] border transition-colors text-left flex items-start gap-2.5 ${
                  resetMode === 'remote_too'
                    ? 'border-[var(--ct-danger)] bg-[var(--ct-danger-soft)]'
                    : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    resetMode === 'remote_too' ? 'border-[var(--ct-danger)]' : 'border-[var(--ct-border-strong)]'
                  }`}
                >
                  {resetMode === 'remote_too' && (
                    <span className="w-2 h-2 rounded-full bg-[var(--ct-danger)]" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-ct-body font-semibold text-[var(--ct-danger)]">
                    연결된 외부 캘린더(Google/Naver) 일정도 함께 삭제
                  </div>
                  <div className="text-ct-meta text-[var(--ct-danger)] mt-0.5 leading-relaxed opacity-90">
                    Calentask가 동기화한 Google·Naver 원격 일정 사본까지 함께 삭제합니다.
                  </div>
                </div>
              </button>
            </div>
          )}

          {step === 2 && needsConfirmInput && (
            <div className="mt-4">
              <Input
                value={remoteConfirmText}
                onChange={(e) => setRemoteConfirmText(e.target.value)}
                placeholder="모두 삭제"
                className="text-center font-semibold"
                disabled={isDeleting}
              />
            </div>
          )}

          <DialogFooter className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-center">
            <Button
              variant="outline"
              onClick={() => handleOpenChange(false)}
              className="w-full sm:w-auto"
              disabled={isDeleting}
            >
              취소
            </Button>

            {step === 1 ? (
              <Button
                variant="destructive"
                onClick={() => setStep(2)}
                className="w-full sm:w-auto"
              >
                네, 계속합니다
              </Button>
            ) : (
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={
                  isDeleting ||
                  (needsConfirmInput && remoteConfirmText.trim() !== '모두 삭제')
                }
                className="w-full sm:w-auto"
              >
                {isDeleting ? '삭제 중...' : '영구 삭제 실행'}
              </Button>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
