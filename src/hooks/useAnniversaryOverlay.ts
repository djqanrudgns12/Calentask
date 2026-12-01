import { useQuery } from '@tanstack/react-query';
import type { OverlayEvent } from '@/utils/anniversaryCalculator';
import { fetchActiveAnniversaries } from '@/lib/anniversaryQueries';

/**
 * 데이터베이스에서 사용자의 기념일 설정을 가져와
 * 요청된 날짜 범위 내의 오버레이(가상 일정)를 계산하여 반환하는 훅
 */
export function useAnniversaryOverlay(rangeStart: string, rangeEnd: string, enabled = true) {
  return useQuery<OverlayEvent[]>({
    queryKey: ['anniversaries', rangeStart, rangeEnd],
    queryFn: async () => {
      let anniversaries;
      try {
        anniversaries = await fetchActiveAnniversaries();
      } catch (error) {
        console.error('Failed to fetch anniversaries:', error);
        return [];
      }
      if (!anniversaries) return [];

      // lunar-javascript(음력 계산)를 초기 번들에서 분리하기 위해 지연 로딩
      const { calculateOverlays } = await import('@/utils/anniversaryCalculator');

      const start = new Date(rangeStart);
      const end = new Date(rangeEnd);
      return anniversaries.flatMap(ann => calculateOverlays(ann, start, end));
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}
