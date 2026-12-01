/**
 * 사용자 선택용 카테고리 · 학교 · 기념일 색상 팔레트 단일 원본 (화이트리스트 파일)
 * Sequoia Pro 저채도 건축적 톤 기준
 */
export interface PaletteSwatch {
  id: string
  label: string
  hex: string
}

export const SEQUOIA_CATEGORY_SWATCHES: readonly PaletteSwatch[] = [
  { id: 'cobalt', label: '코발트', hex: '#3b74d4' },
  { id: 'eucalyptus', label: '유칼립투스', hex: '#2e8b6e' },
  { id: 'ochre', label: '오커', hex: '#c97a2b' },
  { id: 'berry', label: '베리', hex: '#c94a5a' },
  { id: 'violet', label: '슬레이트 바이올렛', hex: '#6b63b5' },
  { id: 'teal', label: '틸', hex: '#1d7a8c' },
  { id: 'olive', label: '올리브', hex: '#5c7c3b' },
  { id: 'graphite', label: '그래파이트', hex: '#4e5462' },
] as const

export const DEFAULT_CATEGORY_HEX = SEQUOIA_CATEGORY_SWATCHES[0].hex

export const SCHOOL_PALETTE_SWATCHES: readonly string[] = [
  '#c97a2b',
  '#3b74d4',
  '#2e8b6e',
  '#6b63b5',
  '#c94a5a',
  '#1d7a8c',
]
