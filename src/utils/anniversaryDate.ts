import { startOfDay } from 'date-fns'

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

/** 'YYYY-MM-DD'의 연·월·일을 숫자로 나눈다. 시간대에 따라 날짜가 바뀌지 않게 Date 파싱을 쓰지 않는다. */
export function parseDateParts(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_KEY_PATTERN.exec(value)
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

/**
 * 기념일 기준일을 실행 환경의 로컬 자정으로 만든다(KST·UTC 어디서 돌려도 같은 날짜).
 * 음력 계산 라이브러리를 가져오지 않는 가벼운 모듈이라 설정 화면에서도 정적으로 써도 된다.
 */
export function parseBaseDate(value: string): Date {
  const parts = parseDateParts(value)
  if (!parts) return startOfDay(new Date(value))
  return new Date(parts.year, parts.month - 1, parts.day)
}
