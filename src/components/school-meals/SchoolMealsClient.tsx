'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, format, subDays } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { useHorizontalSwipe } from '@/hooks/useHorizontalSwipe'
import { updateUserProfile } from '@/app/actions/profile'
import { useUserProfile } from '@/hooks/useCalendarQueries'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  ConfirmAlertDialog,
  PageShell,
  PanelHeader,
  SurfacePanel,
  UiIcon,
} from '@/components/system'
import { AddSchoolPlaceholderCard } from './AddSchoolPlaceholderCard'
import { SchoolMealCard, type SchoolConfig } from './SchoolMealCard'
import { SchoolSearchCard } from './SchoolSearchCard'
import { SortableItem } from './SortableItem'
import { getAvailableColor } from './colorUtils'
import type { SchoolInfo } from './neisUtils'

export function SchoolMealsClient() {
  const queryClient = useQueryClient()
  const { data: profile, isLoading: isProfileLoading } = useUserProfile()

  const [currentDate, setCurrentDate] = useState<Date>(() => new Date())
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [localConfigs, setLocalConfigs] = useState<SchoolConfig[] | null>(null)
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false)
  const [changingSchoolId, setChangingSchoolId] = useState<string | null>(null)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const migratedLegacyRef = useRef(false)

  const serverConfigs = useMemo<SchoolConfig[]>(() => {
    if (!profile) return []
    if (profile.neis_schools_config && Array.isArray(profile.neis_schools_config)) {
      return profile.neis_schools_config as SchoolConfig[]
    }
    if (profile.neis_office_code && profile.neis_school_code) {
      return [
        {
          id: 'legacy-school',
          officeCode: profile.neis_office_code,
          schoolCode: profile.neis_school_code,
          schoolName: profile.neis_school_name || '학교',
          themeColor: getAvailableColor([]),
        },
      ]
    }
    return []
  }, [profile])

  const schoolConfigs = localConfigs ?? serverConfigs

  useEffect(() => {
    if (
      !profile ||
      migratedLegacyRef.current ||
      Array.isArray(profile.neis_schools_config) ||
      !profile.neis_office_code ||
      !profile.neis_school_code
    ) {
      return
    }
    migratedLegacyRef.current = true
    void updateUserProfile({ neis_schools_config: serverConfigs })
      .then(() => queryClient.invalidateQueries({ queryKey: ['userProfile'] }))
      .catch((error) => console.error('Legacy school config migration failed:', error))
  }, [profile, queryClient, serverConfigs])

  const saveConfigs = async (newConfigs: SchoolConfig[]) => {
    const previousLocalConfigs = localConfigs
    setLocalConfigs(newConfigs)
    try {
      await updateUserProfile({ neis_schools_config: newConfigs })
      await queryClient.invalidateQueries({ queryKey: ['userProfile'] })
      setLocalConfigs(null)
    } catch (error) {
      console.error(error)
      // 저장하지 못한 설정이 화면에 남지 않게 되돌린다.
      setLocalConfigs(previousLocalConfigs)
      toast.error('설정을 저장하는데 실패했습니다.')
    }
  }

  const handleSelectSchool = async (school: SchoolInfo) => {
    let newConfigs = [...schoolConfigs]

    if (changingSchoolId) {
      newConfigs = newConfigs.map((c) =>
        c.id === changingSchoolId
          ? {
              ...c,
              officeCode: school.officeCode,
              schoolCode: school.schoolCode,
              schoolName: school.schoolName,
              hmpgAdres: school.hmpgAdres,
            }
          : c,
      )
    } else {
      if (newConfigs.length >= 4) return
      const newColor = getAvailableColor(newConfigs.map((c) => c.themeColor))
      newConfigs.push({
        id: crypto.randomUUID(),
        officeCode: school.officeCode,
        schoolCode: school.schoolCode,
        schoolName: school.schoolName,
        themeColor: newColor,
        hmpgAdres: school.hmpgAdres,
      })
    }

    await saveConfigs(newConfigs)
    setIsSearchModalOpen(false)
    setChangingSchoolId(null)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return
    const targetId = deleteTargetId
    setDeleteTargetId(null)
    const newConfigs = schoolConfigs.filter((c) => c.id !== targetId)
    await saveConfigs(newConfigs)
    toast.success('학교 카드를 삭제했습니다.')
  }

  const handleChangeColor = async (id: string, color: string) => {
    const newConfigs = schoolConfigs.map((c) => (c.id === id ? { ...c, themeColor: color } : c))
    await saveConfigs(newConfigs)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      const oldIndex = schoolConfigs.findIndex((item) => item.id === active.id)
      const newIndex = schoolConfigs.findIndex((item) => item.id === over.id)
      const newConfigs = arrayMove(schoolConfigs, oldIndex, newIndex)
      await saveConfigs(newConfigs)
    }
  }

  const handlePrevDay = () => setCurrentDate((prev) => subDays(prev, 1))
  const handleNextDay = () => setCurrentDate((prev) => addDays(prev, 1))

  // 날짜 넘기기 스와이프. 영역에 data-no-swipe를 달아 바깥의 큰 화면 넘기기와 겹치지 않게 한다.
  const daySwipeRef = useHorizontalSwipe<HTMLDivElement>({
    onSwipeLeft: handleNextDay,
    onSwipeRight: handlePrevDay,
  })

  const deleteTargetSchool = schoolConfigs.find((c) => c.id === deleteTargetId)

  if (isProfileLoading) {
    return (
      <PageShell archetype="utility">
        <SurfacePanel className="flex min-h-[360px] items-center justify-center gap-2 text-[var(--ct-text-muted)]">
          <Loader2 className="size-5 animate-spin text-[var(--ct-accent)]" />
          <span className="text-ct-body font-medium">급식 정보를 불러오는 중…</span>
        </SurfacePanel>
      </PageShell>
    )
  }

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-4 pb-10">
      <div ref={daySwipeRef} data-no-swipe="true" className="flex flex-col gap-4">
        {/* 날짜 제어 패널 */}
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="meals"
            title="학교별 급식 식단"
            meta={
              <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                등록 {schoolConfigs.length}/4
              </Badge>
            }
            actions={
              schoolConfigs.length < 4 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setChangingSchoolId(null)
                    setIsSearchModalOpen(true)
                  }}
                  className="whitespace-nowrap shrink-0"
                >
                  <UiIcon name="plus" size={12} />
                  학교 추가
                </Button>
              ) : null
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-ct-meta text-[var(--ct-text-muted)]">
              카드를 드래그해 순서를 바꿀 수 있으며, 좌우 스와이프로 날짜를 이동합니다.
            </p>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={handlePrevDay}
                aria-label="이전 날짜"
              >
                <UiIcon name="chevronLeft" size={14} />
              </Button>

              <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="ct-tnum whitespace-nowrap shrink-0 gap-1.5"
                    />
                  }
                >
                  <UiIcon name="calendar" size={13.5} className="text-[var(--ct-accent)]" />
                  {format(currentDate, 'yyyy.MM.dd (EEE)', { locale: ko })}
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="center">
                  <Calendar
                    mode="single"
                    selected={currentDate}
                    onSelect={(date) => {
                      if (date) {
                        setCurrentDate(date)
                        setIsCalendarOpen(false)
                      }
                    }}
                    locale={ko}
                    className="p-3"
                  />
                </PopoverContent>
              </Popover>

              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={handleNextDay}
                aria-label="다음 날짜"
              >
                <UiIcon name="chevronRight" size={14} />
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setCurrentDate(new Date())}
                className="whitespace-nowrap shrink-0"
              >
                오늘
              </Button>
            </div>
          </div>
        </SurfacePanel>

        {/* 2x2 그리드 레이아웃 */}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={schoolConfigs.map((c) => c.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {schoolConfigs.map((config) => (
                <SortableItem key={config.id} id={config.id}>
                  <SchoolMealCard
                    config={config}
                    currentDate={currentDate}
                    onChangeSchool={(id) => {
                      setChangingSchoolId(id)
                      setIsSearchModalOpen(true)
                    }}
                    onChangeColor={handleChangeColor}
                    onDelete={(id) => setDeleteTargetId(id)}
                  />
                </SortableItem>
              ))}

              {schoolConfigs.length < 4 && (
                <AddSchoolPlaceholderCard
                  onClick={() => {
                    setChangingSchoolId(null)
                    setIsSearchModalOpen(true)
                  }}
                />
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      {/* 학교 검색 모달 */}
      <Dialog
        open={isSearchModalOpen}
        onOpenChange={(open) => {
          setIsSearchModalOpen(open)
          if (!open) setChangingSchoolId(null)
        }}
      >
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0">
          <DialogTitle className="sr-only">학교 검색</DialogTitle>
          {isSearchModalOpen && <SchoolSearchCard onSelectSchool={handleSelectSchool} />}
        </DialogContent>
      </Dialog>

      {/* 카드 삭제 확인 다이얼로그 */}
      <ConfirmAlertDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetId(null)
        }}
        title="학교 카드 삭제"
        description={
          deleteTargetSchool
            ? `'${deleteTargetSchool.schoolName}' 급식 카드를 목록에서 삭제하시겠습니까?`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={handleConfirmDelete}
      />
    </PageShell>
  )
}
