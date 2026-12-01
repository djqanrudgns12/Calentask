'use client'

import { useState } from 'react'
import { Trash2, AlertTriangle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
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

export function ClearAllDataDialog() {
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
          <Button
            variant="outline"
            className="w-full text-sm font-medium border-red-200 flex items-center justify-center text-red-600 hover:bg-red-50 hover:text-red-700 hover:border-red-300"
          />
        }
      >
        <Trash2 className="w-4 h-4 mr-2" />
        전체 내용 초기화
      </DialogTrigger>

      <DialogContent className="sm:max-w-[460px] rounded-2xl p-0 overflow-hidden bg-card shadow-apple-float border-0">
        <div className="p-6 pb-7">
          <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mb-5 mx-auto">
            <AlertTriangle className="w-6 h-6 text-red-600" />
          </div>

          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-xl font-bold text-foreground mb-2">
              {step === 1 ? '캘린더 전체 초기화' : '최종 경고'}
            </DialogTitle>
            <DialogDescription className="text-sm text-foreground leading-relaxed">
              {step === 1 ? (
                <>
                  등록된 <b>모든 Calentask 일정과 동기화 이력</b>이 영구 삭제됩니다.
                  {hasActiveConnection && (
                    <span className="block mt-1 text-xs text-muted-foreground">
                      외부 캘린더(Google/Naver)에 연동된 일정을 어떻게 처리할지 선택해 주세요.
                    </span>
                  )}
                </>
              ) : needsConfirmInput ? (
                <span className="text-red-600 font-semibold block">
                  Calentask 데이터뿐 아니라 연결된 Google/Naver 원격 캘린더의 일정도 함께 삭제됩니다. 계속하려면 아래에 &ldquo;모두 삭제&rdquo;를 입력하세요.
                </span>
              ) : (
                <>
                  <span className="text-red-600 font-semibold">
                    정말 모든 데이터를 삭제하시겠습니까?
                  </span>
                  <br />
                  휴지통에서도 복구할 수 없으며, {hasActiveConnection ? '외부 캘린더 원본 일정은 남고 연동만 해제됩니다.' : '이 작업은 되돌릴 수 없습니다.'}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {step === 1 && hasActiveConnection && (
            <div className="mt-5 space-y-2.5 text-left">
              <button
                type="button"
                onClick={() => setResetMode('local_and_disconnect')}
                className={`w-full p-3.5 rounded-xl border-2 transition-all text-left flex items-start gap-3 ${
                  resetMode === 'local_and_disconnect'
                    ? 'border-indigo-500 bg-indigo-50/60'
                    : 'border-border hover:bg-muted/40'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    resetMode === 'local_and_disconnect'
                      ? 'border-indigo-600'
                      : 'border-slate-300'
                  }`}
                >
                  {resetMode === 'local_and_disconnect' && (
                    <span className="w-2 h-2 rounded-full bg-indigo-600" />
                  )}
                </span>
                <div>
                  <div className="text-sm font-bold text-foreground">
                    Calentask에서만 삭제 + 외부 연동 해제 (권장)
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                    Calentask 일정과 연동 정보만 지웁니다. Google·Naver 캘린더의 일정은 그대로 보존됩니다.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setResetMode('remote_too')}
                className={`w-full p-3.5 rounded-xl border-2 transition-all text-left flex items-start gap-3 ${
                  resetMode === 'remote_too'
                    ? 'border-red-500 bg-red-50/70'
                    : 'border-border hover:bg-muted/40'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    resetMode === 'remote_too' ? 'border-red-600' : 'border-slate-300'
                  }`}
                >
                  {resetMode === 'remote_too' && (
                    <span className="w-2 h-2 rounded-full bg-red-600" />
                  )}
                </span>
                <div>
                  <div className="text-sm font-bold text-red-700">
                    연결된 외부 캘린더(Google/Naver) 일정도 함께 삭제
                  </div>
                  <div className="text-xs text-red-600/90 mt-0.5 leading-relaxed">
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
                className="text-center font-bold"
                disabled={isDeleting}
              />
            </div>
          )}

          <DialogFooter className="mt-6 flex flex-col-reverse sm:flex-row gap-3 sm:justify-center">
            <Button
              variant="outline"
              onClick={() => handleOpenChange(false)}
              className="w-full sm:w-auto h-11 rounded-xl border-border text-foreground font-medium hover:bg-muted"
              disabled={isDeleting}
            >
              취소
            </Button>

            {step === 1 ? (
              <Button
                variant="destructive"
                onClick={() => setStep(2)}
                className="w-full sm:w-auto h-11 rounded-xl font-semibold text-white bg-red-600 hover:bg-red-700"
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
                className="w-full sm:w-auto h-11 rounded-xl font-semibold text-white bg-red-600 hover:bg-red-700"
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
