'use client'

import React, { useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import {
  usePendingActivities,
  useAssignCategoryToPendingActivity,
  useCategories,
} from '@/hooks/useCalendarQueries'
import { Button } from '@/components/ui/button'

interface PendingActivityWithMeta {
  id: string
  title?: string | null
  start_time: string
  is_all_day?: boolean
  sourceProvider?: 'google' | 'naver_caldav'
  sourceCalendarName?: string
  isReadOnly?: boolean
}

export function PendingClassification() {
  const { data: pendingActivities, isLoading } = usePendingActivities()
  const { data: categories } = useCategories()
  const { mutateAsync: assignCategoryAsync } = useAssignCategoryToPendingActivity()

  const [selectedCategories, setSelectedCategories] = useState<Record<string, string>>({})
  const [assigningIds, setAssigningIds] = useState<Set<string>>(new Set())
  const [bulkCategoryId, setBulkCategoryId] = useState('')
  const [isBulkAssigning, setIsBulkAssigning] = useState(false)

  const handleAssign = useCallback(
    async (activityId: string) => {
      const categoryId = selectedCategories[activityId]
      if (!categoryId || assigningIds.has(activityId) || isBulkAssigning) return

      setAssigningIds((prev) => new Set(prev).add(activityId))
      try {
        await assignCategoryAsync({ activityId, categoryId })
        toast.success('카테고리가 배정되었습니다. 연동된 캘린더에 반영됩니다')
        setSelectedCategories((prev) => {
          const next = { ...prev }
          delete next[activityId]
          return next
        })
      } catch {
        toast.error('카테고리 배정에 실패했습니다.')
      } finally {
        setAssigningIds((prev) => {
          const next = new Set(prev)
          next.delete(activityId)
          return next
        })
      }
    },
    [selectedCategories, assigningIds, isBulkAssigning, assignCategoryAsync]
  )

  const handleBulkAssign = async () => {
    if (!bulkCategoryId || !pendingActivities || pendingActivities.length === 0 || isBulkAssigning)
      return
    setIsBulkAssigning(true)
    try {
      for (const act of pendingActivities) {
        await assignCategoryAsync({ activityId: act.id, categoryId: bulkCategoryId })
      }
      toast.success('카테고리가 배정되었습니다. 연동된 캘린더에 반영됩니다')
      setBulkCategoryId('')
    } catch {
      toast.error('일괄 배정 중 일부 오류가 발생했습니다.')
    } finally {
      setIsBulkAssigning(false)
    }
  }

  const handleSelectChange = useCallback((activityId: string, categoryId: string) => {
    setSelectedCategories((prev) => ({ ...prev, [activityId]: categoryId }))
  }, [])

  if (isLoading) return null
  if (!pendingActivities || pendingActivities.length === 0) return null

  const items = pendingActivities as PendingActivityWithMeta[]

  return (
    <div className="flex flex-col bg-white/80 backdrop-blur-xl rounded-3xl border-2 border-indigo-50 shadow-[0_8px_30px_rgb(99,102,241,0.08)] relative overflow-hidden ring-1 ring-white/50">
      <div className="absolute top-0 left-0 right-0 h-40 bg-gradient-to-br from-indigo-50/80 via-purple-50/40 to-transparent pointer-events-none" />

      <div className="p-5 md:p-6 pb-3 flex items-center justify-between shrink-0 relative z-10 border-b border-indigo-50/50">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-100 to-purple-100 flex items-center justify-center shadow-inner border border-white/50 shrink-0">
            <svg className="w-5 h-5 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
              />
            </svg>
          </div>
          <div>
            <h2 className="text-base md:text-lg font-extrabold text-slate-800 tracking-tight">
              분류 대기 중인 일정
            </h2>
            <p className="text-[11px] md:text-xs text-slate-500 font-medium">
              새 일정의 카테고리를 지정하세요.
            </p>
          </div>
        </div>
        <div className="ml-2 bg-indigo-600 text-white text-xs font-bold px-2.5 py-1 rounded-full shadow-sm shrink-0">
          {items.length}
        </div>
      </div>

      {/* 상단 일괄 배정 바 */}
      {items.length > 1 && categories && categories.length > 0 && (
        <div className="px-5 md:px-6 py-2.5 bg-indigo-50/50 border-b border-indigo-100/60 flex items-center gap-2 relative z-10">
          <select
            className="flex-1 min-w-0 text-xs font-semibold bg-white border border-indigo-200 rounded-xl px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-indigo-500/20"
            value={bulkCategoryId}
            onChange={(e) => setBulkCategoryId(e.target.value)}
            disabled={isBulkAssigning}
          >
            <option value="">전체 일괄 카테고리 선택...</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={!bulkCategoryId || isBulkAssigning}
            onClick={handleBulkAssign}
            className="h-8 text-xs font-bold border-indigo-200 text-indigo-700 hover:bg-indigo-100 shrink-0"
          >
            {isBulkAssigning ? '일괄 배정 중...' : `전체 배정 (${items.length})`}
          </Button>
        </div>
      )}

      <div className="px-5 md:px-6 pb-5 pt-3 max-h-[420px] overflow-y-auto space-y-3 relative z-10">
        <AnimatePresence>
          {items.map((activity) => {
            const timeStr = activity.is_all_day
              ? '종일'
              : format(new Date(activity.start_time), 'a h:mm', { locale: ko })

            const dateStr = format(new Date(activity.start_time), 'M월 d일 (E)', { locale: ko })
            const isAssigning = assigningIds.has(activity.id) || isBulkAssigning

            return (
              <motion.div
                key={activity.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
                layout
                className="flex flex-col gap-3 p-4 bg-white rounded-2xl border border-indigo-50 shadow-sm transition-all hover:shadow-md hover:border-indigo-200 group"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                    <span className="text-[10px] md:text-[11px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100/50 px-2 py-0.5 rounded-md whitespace-nowrap">
                      {dateStr} {timeStr}
                    </span>

                    {activity.sourceProvider === 'google' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/70 max-w-[170px] truncate">
                        <span className="font-black">G</span>
                        <span className="truncate">{activity.sourceCalendarName || 'Google'}</span>
                      </span>
                    )}

                    {activity.sourceProvider === 'naver_caldav' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70 max-w-[170px] truncate">
                        <span className="font-black text-[#03C75A]">N</span>
                        <span className="truncate">{activity.sourceCalendarName || 'Naver'}</span>
                      </span>
                    )}

                    {activity.isReadOnly && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                        <Lock className="w-2.5 h-2.5" /> 읽기 전용
                      </span>
                    )}
                  </div>
                  <h3 className="font-semibold text-sm text-slate-800 leading-snug break-words">
                    {activity.title || '(제목 없음)'}
                  </h3>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0 pt-1">
                  <select
                    className="flex-1 min-w-[120px] text-[11px] md:text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl px-2 md:px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all"
                    value={selectedCategories[activity.id] || ''}
                    onChange={(e) => handleSelectChange(activity.id, e.target.value)}
                    disabled={isAssigning}
                  >
                    <option value="" disabled>
                      카테고리 선택
                    </option>
                    {categories?.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    className="rounded-xl px-3 md:px-4 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white font-bold shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:shadow-none transition-all h-8 md:h-9 text-xs w-full sm:w-auto"
                    disabled={!selectedCategories[activity.id] || isAssigning}
                    onClick={() => handleAssign(activity.id)}
                  >
                    {isAssigning ? '배정 중...' : '배정'}
                  </Button>
                </div>
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>
    </div>
  )
}
