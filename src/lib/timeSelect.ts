export const TIME_RANGE_BLOCKS = [
  { id: 0, label: '00–05', startHour: 0, icon: 'moon' as const },
  { id: 1, label: '06–11', startHour: 6, icon: 'sun' as const },
  { id: 2, label: '12–17', startHour: 12, icon: 'sparkles' as const },
  { id: 3, label: '18–23', startHour: 18, icon: 'star' as const },
] as const

const TIME_24_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidTime24(value: string): boolean {
  return TIME_24_REGEX.test(value)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatTypingDraft(nextRaw: string, prevDraft: string): string {
  const replaced = nextRaw.replace(/\./g, ':').replace(/[^0-9:]/g, '')
  let hasColon = false
  let cleaned = ''
  for (const ch of replaced) {
    if (ch === ':') {
      if (!hasColon) {
        hasColon = true
        cleaned += ch
      }
    } else {
      cleaned += ch
    }
  }

  const isTypingForward = nextRaw.length > prevDraft.length
  if (isTypingForward && !cleaned.includes(':')) {
    if (cleaned.length === 3) {
      const firstTwo = Number(cleaned.slice(0, 2))
      const lastTwo = Number(cleaned.slice(1, 3))
      if (firstTwo >= 0 && firstTwo <= 23) {
        return `${cleaned.slice(0, 2)}:${cleaned.slice(2)}`
      }
      if (lastTwo >= 0 && lastTwo <= 59) {
        return `0${cleaned[0]}:${cleaned.slice(1, 3)}`
      }
    } else if (cleaned.length === 4) {
      const hh = Number(cleaned.slice(0, 2))
      const mm = Number(cleaned.slice(2, 4))
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return `${cleaned.slice(0, 2)}:${cleaned.slice(2, 4)}`
      }
    }
  }

  return cleaned.slice(0, 5)
}

export function normalizeTimeInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const sepMatch = /^(\d{1,2})[:.\s]+(\d{1,2})$/.exec(trimmed)
  if (sepMatch) {
    const h = Number(sepMatch[1])
    const m = Number(sepMatch[2])
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad2(h)}:${pad2(m)}`
    }
    return null
  }

  if (/^\d{1,4}$/.test(trimmed)) {
    if (trimmed.length <= 2) {
      const h = Number(trimmed)
      if (h >= 0 && h <= 23) {
        return `${pad2(h)}:00`
      }
      return null
    }
    if (trimmed.length === 3) {
      const h = Number(trimmed[0])
      const m = Number(trimmed.slice(1))
      if (h >= 0 && h <= 9 && m >= 0 && m <= 59) {
        return `${pad2(h)}:${pad2(m)}`
      }
      return null
    }
    const h = Number(trimmed.slice(0, 2))
    const m = Number(trimmed.slice(2))
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad2(h)}:${pad2(m)}`
    }
    return null
  }

  return null
}

export function stepTimeMinutes(
  value: string,
  deltaMinutes: number,
  fallback = '09:00',
): string {
  const base = isValidTime24(value) ? value : isValidTime24(fallback) ? fallback : '09:00'
  const [h, m] = base.split(':').map(Number)
  const total = h * 60 + m + deltaMinutes
  const wrapped = ((total % 1440) + 1440) % 1440
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`
}

export function setTimeMinute(
  value: string,
  minute: number,
  fallbackHour?: number,
): string {
  const safeMin = Math.max(0, Math.min(59, Math.floor(minute)))
  const hour = isValidTime24(value)
    ? Number(value.slice(0, 2))
    : Math.max(0, Math.min(23, Math.floor(fallbackHour ?? new Date().getHours())))
  return `${pad2(hour)}:${pad2(safeMin)}`
}

export function getTimeRangeBlockIndex(value: string, fallbackHour?: number): number {
  const hour = isValidTime24(value)
    ? Number(value.slice(0, 2))
    : Math.max(0, Math.min(23, Math.floor(fallbackHour ?? new Date().getHours())))
  return Math.max(0, Math.min(3, Math.floor(hour / 6)))
}

export function getSlotsForBlock(blockIndex: number): string[] {
  const safeIndex = Math.max(0, Math.min(3, Math.floor(blockIndex)))
  const startHour = safeIndex * 6
  const slots: string[] = []
  for (let i = 0; i < 6; i++) {
    const h = pad2(startHour + i)
    slots.push(`${h}:00`, `${h}:30`)
  }
  return slots
}

export function getCurrentTime24(now = new Date()): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
}
