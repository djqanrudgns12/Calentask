export const SESSION_UNIT_OPTIONS = [1, 2, 3, 4] as const

export type SessionUnitOption = (typeof SESSION_UNIT_OPTIONS)[number]

export interface SessionUnitConfigLike {
  custom_unit_enabled?: boolean | null
  custom_unit_minutes?: number | null
}

export interface SessionUnitTemplateLike extends SessionUnitConfigLike {
  id: string
}

/**
 * 루틴 템플릿에 고정 차시 기준이 켜져 있고 유효한 1차시 분(>= 1)이 설정된 경우에만
 * 정수 분 값을 반환한다. 그 외에는 null.
 */
export function getTemplateSessionUnitMinutes(
  template: SessionUnitConfigLike | null | undefined,
): number | null {
  if (!template?.custom_unit_enabled) return null
  const raw = template.custom_unit_minutes
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  const normalized = Math.floor(raw)
  return normalized >= 1 ? normalized : null
}

/**
 * 일정에 연동된 templateId와 루틴 템플릿 목록에서 유효한 1차시 기준 분 수를 찾는다.
 */
export function resolveLinkedSessionUnitMinutes(
  templateId: string | null | undefined,
  templates: ReadonlyArray<SessionUnitTemplateLike>,
): number | null {
  if (!templateId) return null
  const linked = templates.find((template) => template.id === templateId)
  return getTemplateSessionUnitMinutes(linked)
}

/**
 * 1차시 기준 분 수와 선택 차시 수로 총 소요시간(분)을 계산한다.
 */
export function getSessionDurationMinutes(unitMinutes: number, sessionCount: number): number {
  if (
    !Number.isFinite(unitMinutes) ||
    !Number.isFinite(sessionCount) ||
    unitMinutes < 1 ||
    sessionCount < 1
  ) {
    return 0
  }
  return Math.floor(unitMinutes) * Math.floor(sessionCount)
}

/**
 * 현재 소요시간(분)이 선택 가능한 차시(기본 1~4차시) 중 하나와 정확히 일치하면 해당 차시를 반환한다.
 */
export function getMatchedSessionUnitCount(
  durationMinutes: number,
  unitMinutes: number,
  options: readonly number[] = SESSION_UNIT_OPTIONS,
): number | null {
  if (!Number.isFinite(durationMinutes) || !Number.isFinite(unitMinutes)) return null
  const normalizedDuration = Math.round(durationMinutes)
  const normalizedUnit = Math.floor(unitMinutes)
  if (normalizedDuration < 1 || normalizedUnit < 1) return null

  for (const count of options) {
    if (getSessionDurationMinutes(normalizedUnit, count) === normalizedDuration) {
      return count
    }
  }
  return null
}

/**
 * 진행 차시 라벨 하단에 표시할 기준 시간 보조 텍스트를 생성한다.
 * - 차시 일치 시: "40분/1차시 · 80분"
 * - 미일치 시: "40분/1차시"
 */
export function formatSessionUnitSummary(
  unitMinutes: number,
  matchedCount: number | null,
): string {
  const normalizedUnit = Math.floor(unitMinutes)
  if (!Number.isFinite(normalizedUnit) || normalizedUnit < 1) return ''
  if (matchedCount !== null) {
    const totalMinutes = getSessionDurationMinutes(normalizedUnit, matchedCount)
    if (totalMinutes > 0) {
      return `${normalizedUnit}분/1차시 · ${totalMinutes}분`
    }
  }
  return `${normalizedUnit}분/1차시`
}
