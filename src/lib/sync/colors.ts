export interface GoogleEventColorDef {
  id: string
  hex: string
  name: string
}

export const GOOGLE_EVENT_COLORS: readonly GoogleEventColorDef[] = [
  { id: '1', hex: '#7986cb', name: 'Lavender' },
  { id: '2', hex: '#33b679', name: 'Sage' },
  { id: '3', hex: '#8e24aa', name: 'Grape' },
  { id: '4', hex: '#e67c73', name: 'Flamingo' },
  { id: '5', hex: '#f6c026', name: 'Banana' },
  { id: '6', hex: '#f5511d', name: 'Tangerine' },
  { id: '7', hex: '#039be5', name: 'Peacock' },
  { id: '8', hex: '#616161', name: 'Graphite' },
  { id: '9', hex: '#3f51b5', name: 'Blueberry' },
  { id: '10', hex: '#0b8043', name: 'Basil' },
  { id: '11', hex: '#d50000', name: 'Tomato' },
] as const

const VALID_GOOGLE_COLOR_IDS = new Set(GOOGLE_EVENT_COLORS.map((c) => c.id))

function parseHexRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      Number.parseInt(cleaned[0] + cleaned[0], 16),
      Number.parseInt(cleaned[1] + cleaned[1], 16),
      Number.parseInt(cleaned[2] + cleaned[2], 16),
    ]
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(cleaned)) {
    return [
      Number.parseInt(cleaned.slice(0, 2), 16),
      Number.parseInt(cleaned.slice(2, 4), 16),
      Number.parseInt(cleaned.slice(4, 6), 16),
    ]
  }
  return null
}

function srgbChannelToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

export function hexToLab(hex: string): [number, number, number] | null {
  const rgb = parseHexRgb(hex)
  if (!rgb) return null

  const r = srgbChannelToLinear(rgb[0])
  const g = srgbChannelToLinear(rgb[1])
  const b = srgbChannelToLinear(rgb[2])

  // sRGB D65 -> XYZ
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047
  const y = (r * 0.2126729 + g * 0.7151522 + b * 0.072175) / 1.0
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883

  const fx = labF(x)
  const fy = labF(y)
  const fz = labF(z)

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

const GOOGLE_COLOR_LABS = GOOGLE_EVENT_COLORS.map((c) => ({
  id: c.id,
  lab: hexToLab(c.hex)!,
}))

/**
 * 임의 HEX 색상을 Google Calendar Event 11색 팔레트 중 CIELAB 기준 가장 가까운 colorId로 매핑한다.
 */
export function nearestGoogleColorId(hex: string | null | undefined): string | null {
  if (!hex) return null
  const lab = hexToLab(hex)
  if (!lab) return null

  let bestId: string | null = null
  let bestDistSq = Number.POSITIVE_INFINITY
  for (const cand of GOOGLE_COLOR_LABS) {
    const dL = lab[0] - cand.lab[0]
    const da = lab[1] - cand.lab[1]
    const db = lab[2] - cand.lab[2]
    const distSq = dL * dL + da * da + db * db
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestId = cand.id
    }
  }
  return bestId
}

/**
 * PRD Phase 2 색상 우선순위:
 * 1) activity.hex_color (개별 지정 색)
 * 2) settings.colorMapping[catId] (사용자 수동 매핑)
 * 3) category.hex_color (11색 Lab 근사)
 * 4) undefined (캘린더 기본색)
 */
export function resolveGoogleEventColorId(params: {
  eventColorMode?: 'off' | 'category_and_activity'
  activityHexColor?: string | null
  categoryIds: string[]
  categoryColors?: Record<string, string | null>
  colorMapping?: Record<string, string>
}): string | undefined {
  if (params.eventColorMode !== 'category_and_activity') {
    return undefined
  }

  if (params.activityHexColor) {
    const actMapped = nearestGoogleColorId(params.activityHexColor)
    if (actMapped) return actMapped
  }

  for (const catId of params.categoryIds) {
    const explicit = params.colorMapping?.[catId]
    if (explicit && VALID_GOOGLE_COLOR_IDS.has(explicit)) {
      return explicit
    }
  }

  for (const catId of params.categoryIds) {
    const catHex = params.categoryColors?.[catId]
    if (catHex) {
      const catMapped = nearestGoogleColorId(catHex)
      if (catMapped) return catMapped
    }
  }

  return undefined
}
