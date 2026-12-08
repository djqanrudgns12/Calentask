import type { Category } from '@/app/actions/calendar'

export const SYS_ANNIVERSARY_CATEGORY_ID = 'sys-anniversary'

export const SYS_ANNIVERSARY_CATEGORY: Category = {
  id: SYS_ANNIVERSARY_CATEGORY_ID,
  name: '기념일',
  hex_color: '#8B5CF6',
  is_default: true,
  user_id: 'system',
}
