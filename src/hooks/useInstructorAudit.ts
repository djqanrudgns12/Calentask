'use client'

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteActivity, updateActivity } from '@/app/actions/calendar'
import { createActivityFromTemplate } from '@/app/actions/insights'
import { getInstructorAuditData } from '@/app/actions/instructorAudit'
import { invalidateQueryRoots } from '@/lib/queryDependencies'

export function useInstructorAuditData(
  rangeStart: string,
  rangeEnd: string,
  countStart: string,
) {
  return useQuery({
    queryKey: ['instructorAudit', rangeStart, rangeEnd, countStart],
    queryFn: () => getInstructorAuditData({ rangeStart, rangeEnd, countStart }),
    enabled: Boolean(rangeStart && rangeEnd && countStart),
    staleTime: 2 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    placeholderData: keepPreviousData,
  })
}

export function useUpdateInstructorSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      startTime,
      endTime,
      title,
    }: {
      id: string
      startTime: string
      endTime: string
      title?: string
    }) =>
      updateActivity(id, {
        start_time: startTime,
        end_time: endTime,
        is_all_day: false,
        ...(title !== undefined ? { title } : {}),
      }),
    onSuccess: async () => {
      await invalidateQueryRoots(queryClient, ['activities', 'calendar-month', 'instructorAudit'])
    },
  })
}

export function useCreateInstructorSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      templateId,
      customStartDate,
      customDurationMinutes,
      customTitle,
    }: {
      templateId: string
      customStartDate: Date
      customDurationMinutes: number
      customTitle?: string
    }) =>
      createActivityFromTemplate(
        templateId,
        customStartDate,
        customDurationMinutes,
        customTitle,
      ),
    onSuccess: async () => {
      await invalidateQueryRoots(queryClient, ['activities', 'calendar-month', 'instructorAudit'])
    },
  })
}

export function useDeleteInstructorSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteActivity(id),
    onSuccess: async () => {
      await invalidateQueryRoots(queryClient, ['activities', 'calendar-month', 'instructorAudit'])
    },
  })
}
