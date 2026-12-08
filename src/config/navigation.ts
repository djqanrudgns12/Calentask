import type { ViewMode } from '@/store/useCalendarStore'

export type NavGroupId = 'today' | 'school' | 'records' | 'ops'
export type LayoutArchetype = 'full' | 'bento' | 'utility' | 'bleed0'

export interface NavItemSpec {
  id: ViewMode
  group: NavGroupId
  label: string
  iconKey:
    | 'home'
    | 'calendar'
    | 'agenda'
    | 'notes'
    | 'meals'
    | 'school'
    | 'sheet'
    | 'import'
    | 'insights'
    | 'templates'
    | 'instructorAudit'
    | 'tags'
    | 'sync'
    | 'tidy'
    | 'shookshok'
    | 'trash'
  archetype: LayoutArchetype
  adminOnly?: boolean
  shortcut?: string
  aliases?: readonly ViewMode[]
}

export interface NavGroupSpec {
  id: NavGroupId
  label: string
  items: readonly NavItemSpec[]
}

export const CALENDAR_SUB_VIEWS: readonly ViewMode[] = ['monthly', 'weekly', 'list', 'semester']
export const SCHOOL_SCHEDULE_SUB_VIEWS: readonly ViewMode[] = ['school_schedule', 'academic_data']

export const SEQUOIA_NAV_GROUPS: readonly NavGroupSpec[] = [
  {
    id: 'today',
    label: '오늘',
    items: [
      { id: 'home', group: 'today', label: '홈', iconKey: 'home', archetype: 'bento' },
      {
        id: 'monthly',
        group: 'today',
        label: '캘린더',
        iconKey: 'calendar',
        archetype: 'full',
        aliases: ['weekly', 'list', 'semester'],
      },
      { id: 'archive_agenda', group: 'today', label: '할 일', iconKey: 'agenda', archetype: 'utility' },
      { id: 'archive_notes', group: 'today', label: '노트', iconKey: 'notes', archetype: 'bleed0' },
    ],
  },
  {
    id: 'school',
    label: '학교',
    items: [
      { id: 'school_meals', group: 'school', label: '급식', iconKey: 'meals', archetype: 'utility' },
      {
        id: 'school_schedule',
        group: 'school',
        label: '학사일정',
        iconKey: 'school',
        archetype: 'full',
        aliases: ['academic_data'],
      },
      { id: 'nice_import', group: 'school', label: '복무 가져오기', iconKey: 'import', archetype: 'utility' },
    ],
  },
  {
    id: 'records',
    label: '기록 · 관리',
    items: [
      { id: 'template_center', group: 'records', label: '루틴 템플릿', iconKey: 'templates', archetype: 'bento' },
      { id: 'instructor_audit', group: 'records', label: '강사 복무 관리', iconKey: 'instructorAudit', archetype: 'bento' },
      { id: 'tags', group: 'records', label: '카테고리', iconKey: 'tags', archetype: 'bento' },
    ],
  },
  {
    id: 'ops',
    label: '연동 · 운영',
    items: [
      {
        id: 'integrations',
        group: 'ops',
        label: '외부 연동',
        iconKey: 'sync',
        archetype: 'utility',
        aliases: ['google_sync'],
      },
      { id: 'tidy_stats', group: 'ops', label: 'Tidy 통계', iconKey: 'tidy', archetype: 'bento', adminOnly: true },
      {
        id: 'shookshok_stats',
        group: 'ops',
        label: '슉쇽 통계',
        iconKey: 'shookshok',
        archetype: 'bento',
        adminOnly: true,
      },
      { id: 'trash', group: 'ops', label: '휴지통', iconKey: 'trash', archetype: 'utility' },
    ],
  },
] as const

export const ALL_NAV_ITEMS: readonly NavItemSpec[] = SEQUOIA_NAV_GROUPS.flatMap((g) => g.items)

export function isNavItemActive(item: NavItemSpec, viewMode: ViewMode): boolean {
  return item.id === viewMode || Boolean(item.aliases?.includes(viewMode))
}

export function getNavItemByViewMode(viewMode: ViewMode): NavItemSpec {
  return ALL_NAV_ITEMS.find((item) => isNavItemActive(item, viewMode)) ?? ALL_NAV_ITEMS[0]
}
