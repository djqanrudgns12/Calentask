export type CalendarFontSize = 'x-small' | 'small' | 'normal' | 'large' | 'x-large'

/**
 * 캘린더 폰트 크기 설정에 따른 Tailwind CSS 클래스 매핑
 * 
 * 왜 완전한 responsive 문자열을 반환하는가?
 * → Tailwind v4는 소스 파일을 정적으로 스캔하여 클래스를 감지합니다.
 *   `md:${변수}` 같은 동적 조합은 스캐너가 인식하지 못해 빌드 CSS에서 누락됩니다.
 *   따라서 'text-[9px] md:text-[13px]' 처럼 완전한 문자열을 반환하여
 *   Tailwind가 이 파일을 스캔할 때 모든 클래스를 발견할 수 있도록 합니다.
 * 
 * 크기 체계: 5단계, desktop 기준 1px 간격
 *   매우 작게(x-small) → 작게(small) → 보통(normal) → 크게(large) → 매우 크게(x-large)
 */
export function getCalendarFontClasses(size: CalendarFontSize) {
  switch (size) {
    case 'x-small':
      return {
        // 날짜 숫자 (desktop: 12px)
        dateNumber: 'ct-tnum text-[8.5px] md:text-[12px]',
        // 이벤트 제목 (desktop: 11.5px)
        eventTitle: 'text-[7.5px] md:text-[11.5px]',
        // 요일 헤더 (desktop: 11px)
        weekdayHeader: 'text-[7.5px] md:text-[11px]',
        // 공휴일 이름 — 텍스트 형태 (desktop: 11px)
        holidayName: 'text-[6.5px] md:text-[11px]',
        // 공휴일 태그 — 태그 카드 형태 (desktop: 11.5px)
        holidayTag: 'text-[7.5px] md:text-[11.5px]',
        // 기타 용어: 국경일, 기념일, 24절기 (desktop: 10px)
        otherTerms: 'text-[6px] md:text-[10px]',
        // 더보기 버튼 (desktop: 11px)
        moreButton: 'ct-tnum text-[7.5px] md:text-[11px]',
      }
    case 'small':
      return {
        // 날짜 숫자 (desktop: 13px)
        dateNumber: 'ct-tnum text-[9.5px] md:text-[13px]',
        // 이벤트 제목 (desktop: 12.5px)
        eventTitle: 'text-[8.5px] md:text-[12.5px]',
        // 요일 헤더 (desktop: 12px)
        weekdayHeader: 'text-[8.5px] md:text-[12px]',
        // 공휴일 이름 (desktop: 12px)
        holidayName: 'text-[7.5px] md:text-[12px]',
        // 공휴일 태그 (desktop: 12.5px)
        holidayTag: 'text-[8.5px] md:text-[12.5px]',
        // 기타 용어 (desktop: 11px)
        otherTerms: 'text-[6.5px] md:text-[11px]',
        // 더보기 버튼 (desktop: 12px)
        moreButton: 'ct-tnum text-[8.5px] md:text-[12px]',
      }
    case 'normal':
      return {
        // 날짜 숫자 (desktop: 14px)
        dateNumber: 'ct-tnum text-[10.5px] md:text-[14px]',
        // 이벤트 제목 (desktop: 13.5px)
        eventTitle: 'text-[9.5px] md:text-[13.5px]',
        // 요일 헤더 (desktop: 13px)
        weekdayHeader: 'text-[9.5px] md:text-[13px]',
        // 공휴일 이름 (desktop: 13px)
        holidayName: 'text-[8.5px] md:text-[13px]',
        // 공휴일 태그 (desktop: 13.5px)
        holidayTag: 'text-[9.5px] md:text-[13.5px]',
        // 기타 용어 (desktop: 12px)
        otherTerms: 'text-[7.5px] md:text-[12px]',
        // 더보기 버튼 (desktop: 13px)
        moreButton: 'ct-tnum text-[9.5px] md:text-[13px]',
      }
    case 'large':
      return {
        // 날짜 숫자 (desktop: 15px)
        dateNumber: 'ct-tnum text-[11.5px] md:text-[15px]',
        // 이벤트 제목 (desktop: 14.5px)
        eventTitle: 'text-[10.5px] md:text-[14.5px]',
        // 요일 헤더 (desktop: 14px)
        weekdayHeader: 'text-[10.5px] md:text-[14px]',
        // 공휴일 이름 (desktop: 14px)
        holidayName: 'text-[9.5px] md:text-[14px]',
        // 공휴일 태그 (desktop: 14.5px)
        holidayTag: 'text-[10.5px] md:text-[14.5px]',
        // 기타 용어 (desktop: 13px)
        otherTerms: 'text-[8.5px] md:text-[13px]',
        // 더보기 버튼 (desktop: 14px)
        moreButton: 'ct-tnum text-[10.5px] md:text-[14px]',
      }
    case 'x-large':
      return {
        // 날짜 숫자 (desktop: 16px)
        dateNumber: 'ct-tnum text-[12.5px] md:text-[16px]',
        // 이벤트 제목 (desktop: 15.5px)
        eventTitle: 'text-[11.5px] md:text-[15.5px]',
        // 요일 헤더 (desktop: 15px)
        weekdayHeader: 'text-[11.5px] md:text-[15px]',
        // 공휴일 이름 (desktop: 15px)
        holidayName: 'text-[10.5px] md:text-[15px]',
        // 공휴일 태그 (desktop: 15.5px)
        holidayTag: 'text-[11.5px] md:text-[15.5px]',
        // 기타 용어 (desktop: 14px)
        otherTerms: 'text-[9.5px] md:text-[14px]',
        // 더보기 버튼 (desktop: 15px)
        moreButton: 'ct-tnum text-[11.5px] md:text-[15px]',
      }
  }
}

/**
 * weekStartsOn 값에 따라 요일 헤더 배열 생성
 */
export function getWeekdayHeaders(weekStartsOn: 0 | 1): string[] {
  const allDays = ['일', '월', '화', '수', '목', '금', '토']
  if (weekStartsOn === 1) {
    return ['월', '화', '수', '목', '금', '토', '일']
  }
  return allDays
}
