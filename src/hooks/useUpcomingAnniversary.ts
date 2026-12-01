import { useQuery } from '@tanstack/react-query';
import { startOfDay, addDays, differenceInDays } from 'date-fns';
import { fetchActiveAnniversaries } from '@/lib/anniversaryQueries';

/** 기념일 변경(설정 화면 저장·휴지통 복구·Realtime)이 모두 ['anniversaries'] 루트를 무효화하므로 그 아래에 둔다. */
export const UPCOMING_ANNIVERSARY_QUERY_KEY = ['anniversaries', 'upcoming'] as const;

export function useUpcomingAnniversary() {
  return useQuery({
    queryKey: UPCOMING_ANNIVERSARY_QUERY_KEY,
    queryFn: async () => {
      let anniversaries;
      try {
        anniversaries = await fetchActiveAnniversaries();
      } catch {
        return null;
      }
      if (!anniversaries || anniversaries.length === 0) return null;

      // lunar-javascript(음력 계산)를 초기 번들에서 분리하기 위해 지연 로딩
      const { calculateOverlays } = await import('@/utils/anniversaryCalculator');

      const today = startOfDay(new Date());
      // 앞으로 1년치 검색
      const oneYearLater = addDays(today, 365);

      const allOverlays = anniversaries
        // 사이드바 표시 여부 체크 (undefined면 true로 간주)
        .filter(ann => ann.calculation_rule?.options?.show_in_sidebar !== false)
        .flatMap(ann => calculateOverlays(ann, today, oneYearLater));

      // 오늘 이후의 이벤트 중 가장 가까운 이벤트 찾기
      const futureEvents = allOverlays
        .filter(event => new Date(event.start_time) >= today)
        .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());

      if (futureEvents.length === 0) return null;

      const nearestEvent = futureEvents[0];
      const eventDate = startOfDay(new Date(nearestEvent.start_time));
      const daysLeft = differenceInDays(eventDate, today);

      return {
        event: nearestEvent,
        daysLeft,
        isToday: daysLeft === 0
      };
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}
