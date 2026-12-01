/**
 * DocumentBoard 용지·타이포그래피·색상 프리셋 단일 원본 (verify-design-tokens 화이트리스트 #2)
 */

export interface DocumentFontOption {
  name: string;
  value: string;
}

export interface DocumentPaperPreset {
  id: 'default' | 'ivory' | 'mist' | 'sepia';
  label: string;
  paperBg: string;
  paperText: string;
  deskBg: string;
  swatchHex: string;
}

export const DOCUMENT_FONT_FAMILIES: readonly DocumentFontOption[] = [
  { name: '을유1945 (기본)', value: 'var(--font-editorial)' },
  { name: '리디바탕', value: 'var(--font-ridi)' },
  { name: '프리젠테이션', value: 'var(--font-sans)' },
  { name: '페이퍼로지', value: 'var(--font-display)' },
  { name: '애플 SD 산돌고딕 Neo', value: '"Apple SD Gothic Neo", sans-serif' },
  { name: '맑은 고딕', value: '"Malgun Gothic", sans-serif' },
  { name: '바탕체', value: 'Batang, serif' },
  { name: '모노스페이스', value: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
] as const;

export const DOCUMENT_FONT_SIZES = [
  '12px',
  '14px',
  '16px',
  '18px',
  '20px',
  '24px',
  '30px',
  '36px',
] as const;

export const DOCUMENT_TEXT_COLORS = [
  '#111318',
  '#4e5462',
  '#c9372c',
  '#c97a2b',
  '#1f845a',
  '#0071e3',
  '#3b74d4',
  '#6b63b5',
  '#c94a5a',
  '#7e8594',
  '#ffffff',
] as const;

export const DOCUMENT_HIGHLIGHT_COLORS = [
  '#fef08a',
  '#fde68a',
  '#d1fae5',
  '#dbeafe',
  '#e0e7ff',
  '#fce7f3',
  '#fee2e2',
  '#eef0f4',
] as const;

export const DOCUMENT_PAPER_PRESETS: readonly DocumentPaperPreset[] = [
  {
    id: 'default',
    label: '기본 용지',
    paperBg: 'var(--ct-bg-canvas)',
    paperText: 'var(--ct-text-primary)',
    deskBg: 'var(--ct-bg-well)',
    swatchHex: '#ffffff',
  },
  {
    id: 'ivory',
    label: '미색 원고지',
    paperBg: '#faf7f0',
    paperText: '#231f1a',
    deskBg: '#f2ede3',
    swatchHex: '#faf7f0',
  },
  {
    id: 'mist',
    label: '쿨 미스트',
    paperBg: '#f5f8fc',
    paperText: '#141a24',
    deskBg: '#ebeef4',
    swatchHex: '#f5f8fc',
  },
  {
    id: 'sepia',
    label: '세피아북',
    paperBg: '#f4ecd8',
    paperText: '#2c2218',
    deskBg: '#e8dec6',
    swatchHex: '#f4ecd8',
  },
] as const;

export const DOCUMENT_SLASH_SWATCHES = {
  red: '#c9372c',
  blue: '#0071e3',
  highlight: '#fef08a',
} as const;
