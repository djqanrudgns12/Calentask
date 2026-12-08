import { useMemo, useState } from 'react'
import { useCategories, useCategoryOverview, useCreateCategory, useDeleteCategory } from '@/hooks/useCalendarQueries'

export const COLORS = [
  // Red & Pink & Rose
  '#ef4444', '#f43f5e', '#ec4899', '#d946ef',
  // Purple & Indigo
  '#a855f7', '#8b5cf6', '#6366f1', '#4f46e5',
  // Blue & Cyan
  '#3b82f6', '#0ea5e9', '#06b6d4', '#14b8a6',
  // Teal & Green & Emerald
  '#10b981', '#22c55e', '#84cc16', '#a3e635',
  // Yellow & Orange & Amber
  '#eab308', '#f59e0b', '#f97316', '#ea580c',
  // Gray & Neutral & Slate
  '#64748b', '#78716c', '#52525b', '#334155'
]

export function useTagsManagement() {
  const { data: categories, isLoading: isCategoriesLoading } = useCategories()
  const {
    data: overview,
    isLoading: isOverviewLoading,
    isError: isOverviewError,
    refetch: refetchOverview,
  } = useCategoryOverview()
  const createCategory = useCreateCategory()
  const deleteCategory = useDeleteCategory()

  const [newCatName, setNewCatName] = useState('')
  const [newCatColor, setNewCatColor] = useState(COLORS[0])

  const allActivities = overview?.items
  const thisMonthStats = overview?.thisMonth ?? null

  const { usageCountByCategoryId, totalUsageCount } = useMemo(() => {
    const counts = new Map<string, number>()
    let total = 0
    for (const act of allActivities ?? []) {
      if (!act.categories || act.categories.length === 0) continue
      total += 1
      for (const cat of act.categories) {
        counts.set(cat.id, (counts.get(cat.id) ?? 0) + 1)
      }
    }
    return { usageCountByCategoryId: counts, totalUsageCount: total }
  }, [allActivities])

  const handleCreate = () => {
    if (!newCatName.trim()) return
    createCategory.mutate(
      { name: newCatName, hexColor: newCatColor },
      {
        onSuccess: () => {
          setNewCatName('')
        }
      }
    )
  }

  const handleDelete = (id: string, name: string) => {
    if (confirm(`'${name}' 카테고리를 삭제하시겠습니까? 이 카테고리가 지정된 일정에서 카테고리가 해제됩니다.`)) {
      deleteCategory.mutate(id)
    }
  }

  const getUsageCount = (categoryId: string) => {
    return usageCountByCategoryId.get(categoryId) ?? 0
  }

  const getTotalUsageCount = () => {
    return totalUsageCount
  }

  return {
    categories,
    isCategoriesLoading,
    allActivities,
    thisMonthStats,
    isOverviewLoading,
    isOverviewError,
    refetchOverview,
    newCatName,
    setNewCatName,
    newCatColor,
    setNewCatColor,
    handleCreate,
    isCreating: createCategory.isPending,
    handleDelete,
    isDeleting: deleteCategory.isPending,
    getUsageCount,
    getTotalUsageCount
  }
}
