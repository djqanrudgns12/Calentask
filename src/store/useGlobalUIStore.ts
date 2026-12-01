import { create } from 'zustand'
import type { NavGroupId } from '@/config/navigation'

export type UiFontScalePreset = 'compact' | 'default' | 'comfortable'

export const UI_FONT_SCALE_VALUES: Record<UiFontScalePreset, string> = {
  compact: '0.95',
  default: '1',
  comfortable: '1.06',
}

const DEFAULT_NAV_GROUPS: Record<NavGroupId, boolean> = {
  today: true,
  school: false,
  records: false,
  ops: false,
}

const NAV_GROUPS_STORAGE_KEY = 'calentask_nav_groups_v1'
const FONT_SCALE_STORAGE_KEY = 'calentask_font_scale_v1'

function applyFontScaleToDocument(preset: UiFontScalePreset) {
  if (typeof document === 'undefined') return
  document.documentElement.style.setProperty('--ct-font-scale', UI_FONT_SCALE_VALUES[preset])
}

interface GlobalUIState {
  isShortcutsModalOpen: boolean
  isCommandPaletteOpen: boolean
  isSidebarCollapsed: boolean
  expandedNavGroups: Record<NavGroupId, boolean>
  uiFontScale: UiFontScalePreset
  isHydrated: boolean
  openShortcutsModal: () => void
  closeShortcutsModal: () => void
  toggleShortcutsModal: () => void
  openCommandPalette: () => void
  closeCommandPalette: () => void
  toggleCommandPalette: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebar: () => void
  toggleNavGroup: (groupId: NavGroupId) => void
  ensureNavGroupExpanded: (groupId: NavGroupId) => void
  setUiFontScale: (preset: UiFontScalePreset) => void
  hydrateGlobalUI: () => void
}

export const useGlobalUIStore = create<GlobalUIState>((set, get) => ({
  isShortcutsModalOpen: false,
  isCommandPaletteOpen: false,
  isSidebarCollapsed: false,
  expandedNavGroups: { ...DEFAULT_NAV_GROUPS },
  uiFontScale: 'default',
  isHydrated: false,

  openShortcutsModal: () => set({ isShortcutsModalOpen: true }),
  closeShortcutsModal: () => set({ isShortcutsModalOpen: false }),
  toggleShortcutsModal: () =>
    set((state) => ({ isShortcutsModalOpen: !state.isShortcutsModalOpen })),
  openCommandPalette: () => set({ isCommandPaletteOpen: true }),
  closeCommandPalette: () => set({ isCommandPaletteOpen: false }),
  toggleCommandPalette: () =>
    set((state) => ({ isCommandPaletteOpen: !state.isCommandPaletteOpen })),
  setCommandPaletteOpen: (open) => set({ isCommandPaletteOpen: open }),
  setSidebarCollapsed: (collapsed) => set({ isSidebarCollapsed: collapsed }),
  toggleSidebar: () =>
    set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),

  toggleNavGroup: (groupId) =>
    set((state) => {
      const next = { ...state.expandedNavGroups, [groupId]: !state.expandedNavGroups[groupId] }
      try {
        localStorage.setItem(NAV_GROUPS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // 사생활 보호 모드 등 저장소 비활성 환경 무시
      }
      return { expandedNavGroups: next }
    }),

  ensureNavGroupExpanded: (groupId) =>
    set((state) => {
      if (state.expandedNavGroups[groupId]) return state
      const next = { ...state.expandedNavGroups, [groupId]: true }
      try {
        localStorage.setItem(NAV_GROUPS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // 저장 실패 무시
      }
      return { expandedNavGroups: next }
    }),

  setUiFontScale: (preset) => {
    applyFontScaleToDocument(preset)
    try {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, preset)
    } catch {
      // 저장 실패 무시
    }
    set({ uiFontScale: preset })
  },

  hydrateGlobalUI: () => {
    if (get().isHydrated || typeof window === 'undefined') return
    let nextGroups = { ...DEFAULT_NAV_GROUPS }
    let nextScale: UiFontScalePreset = 'default'
    try {
      const rawGroups = localStorage.getItem(NAV_GROUPS_STORAGE_KEY)
      if (rawGroups) {
        const parsed = JSON.parse(rawGroups) as Partial<Record<NavGroupId, unknown>>
        nextGroups = {
          today: typeof parsed.today === 'boolean' ? parsed.today : DEFAULT_NAV_GROUPS.today,
          school: typeof parsed.school === 'boolean' ? parsed.school : DEFAULT_NAV_GROUPS.school,
          records: typeof parsed.records === 'boolean' ? parsed.records : DEFAULT_NAV_GROUPS.records,
          ops: typeof parsed.ops === 'boolean' ? parsed.ops : DEFAULT_NAV_GROUPS.ops,
        }
      }
      const rawScale = localStorage.getItem(FONT_SCALE_STORAGE_KEY) as UiFontScalePreset | null
      if (rawScale && rawScale in UI_FONT_SCALE_VALUES) {
        nextScale = rawScale
      }
    } catch {
      // 파싱·스토리지 오류 시 기본값 유지
    }
    applyFontScaleToDocument(nextScale)
    set({ expandedNavGroups: nextGroups, uiFontScale: nextScale, isHydrated: true })
  },
}))
