import { createClient } from '@/lib/supabase/client'
import type { Activity, Category, CategoryPreset } from '@/app/actions/calendar'
import type { AcademicEventRow, AcademicSource } from '@/app/actions/academicData'
import type { ActivityTemplate } from '@/app/actions/insights'

const ACADEMIC_DEFAULT_COLOR = '#0EA5E9'

async function getBrowserAuthedClient() {
  const supabase = createClient()
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.user?.id) {
    return { supabase, userId: session.user.id }
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new Error('Not authenticated')
  }
  return { supabase, userId: user.id }
}

export async function fetchCategoriesDirect(): Promise<Category[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return (data ?? []) as Category[]
}

export async function fetchCategoryPresetsDirect(): Promise<CategoryPreset[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('category_presets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return (data ?? []) as CategoryPreset[]
}

export async function fetchDeletedActivitiesDirect(): Promise<Activity[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('user_id', userId)
    .is('parent_activity_id', null)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data ?? []) as Activity[]
}

export async function fetchAcademicSourcesDirect(): Promise<AcademicSource[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('academic_sources')
    .select('*, categories:category_id(id, name, hex_color)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<AcademicSource & { categories?: AcademicSource['category'] }>).map(
    (row) => ({ ...row, category: row.categories || null }),
  )
}

export async function fetchAcademicEventsDirect(fromYmd: string, toYmd: string): Promise<Activity[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('academic_events')
    .select('id, event_date, title, source_id, academic_sources!inner(label, category_id, categories:category_id(name, hex_color))')
    .eq('user_id', userId)
    .gte('event_date', fromYmd)
    .lte('event_date', toYmd)
    .order('event_date', { ascending: true })

  if (error) throw new Error(error.message)

  return ((data ?? []) as Array<{
    id: string
    event_date: string
    title: string
    source_id: string
    academic_sources?: {
      label?: string | null
      category_id?: string | null
      categories?: { name?: string; hex_color?: string } | Array<{ name?: string; hex_color?: string }> | null
    } | null
  }>).map((r) => {
    const rawCats = r.academic_sources?.categories
    const cat = Array.isArray(rawCats) ? rawCats[0] : rawCats
    const color = cat?.hex_color || ACADEMIC_DEFAULT_COLOR
    const categoryName = cat?.name || '학사일정'
    const category: Category = {
      id: `academic_src_${r.source_id}`,
      user_id: userId,
      name: categoryName,
      hex_color: color,
      is_default: false,
    }
    return {
      id: `academic:${r.id}`,
      user_id: userId,
      title: r.title,
      start_time: `${r.event_date}T00:00:00`,
      end_time: `${r.event_date}T23:59:59`,
      is_all_day: true,
      memo: null,
      type: 'EVENT',
      hex_color: color,
      template_id: null,
      deleted_at: null,
      categories: [category],
      attachments: [],
      reminders: null,
      recurrence_rule: null,
      parent_activity_id: null,
      original_start_time: null,
      google_event_id: null,
      calendar_source: 'academic',
      isReadOnly: true,
    } as Activity
  })
}

export async function fetchExclusionRulesDirect(): Promise<{ id: string; keyword: string }[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('academic_exclusion_rules')
    .select('id, keyword')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return (data ?? []) as { id: string; keyword: string }[]
}

export async function searchAcademicEventsDirect(params: {
  query?: string
  sourceId?: string
  from?: string
  to?: string
}): Promise<AcademicEventRow[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  let q = supabase
    .from('academic_events')
    .select('id, source_id, event_date, title, created_at, academic_sources:source_id(label)')
    .eq('user_id', userId)
    .order('event_date', { ascending: true })
    .limit(1000)

  if (params.query && params.query.trim()) q = q.ilike('title', `%${params.query.trim()}%`)
  if (params.sourceId) q = q.eq('source_id', params.sourceId)
  if (params.from) q = q.gte('event_date', params.from)
  if (params.to) q = q.lte('event_date', params.to)

  const { data, error } = await q
  if (error) throw new Error(error.message)

  return ((data ?? []) as Array<{
    id: string
    source_id: string
    event_date: string
    title: string
    created_at: string
    academic_sources?: { label?: string | null } | Array<{ label?: string | null }> | null
  }>).map((r) => {
    const src = Array.isArray(r.academic_sources) ? r.academic_sources[0] : r.academic_sources
    return {
      id: r.id,
      source_id: r.source_id,
      event_date: r.event_date,
      title: r.title,
      created_at: r.created_at,
      source_label: src?.label || null,
    }
  })
}

export async function fetchActivityTemplatesDirect(): Promise<ActivityTemplate[]> {
  const { supabase, userId } = await getBrowserAuthedClient()
  const { data, error } = await supabase
    .from('activity_templates')
    .select(`
      id,
      title,
      category_id,
      duration_minutes,
      hex_color,
      memo,
      default_start_time,
      custom_unit_enabled,
      custom_unit_minutes,
      template_category_map ( category_id, categories ( hex_color ) )
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)

  return ((data ?? []) as Array<{
    id: string
    title: string
    category_id: string | null
    duration_minutes: number
    hex_color: string | null
    memo: string | null
    default_start_time: string | null
    custom_unit_enabled: boolean | null
    custom_unit_minutes: number | null
    template_category_map?: Array<{
      category_id: string
      categories?: { hex_color?: string | null } | Array<{ hex_color?: string | null }> | null
    }> | null
  }>).map((t) => {
    const maps = t.template_category_map || []
    const mappedCategoryIds = maps.map((m) => m.category_id)
    const categoryIds = mappedCategoryIds.length > 0 ? mappedCategoryIds : (t.category_id ? [t.category_id] : [])
    const firstCats = maps.length > 0 ? maps[0].categories : undefined
    const firstCatObj = Array.isArray(firstCats) ? firstCats[0] : firstCats
    const firstCatColor = firstCatObj?.hex_color ?? undefined

    return {
      id: t.id,
      title: t.title,
      category_id: categoryIds[0] || t.category_id,
      category_ids: categoryIds,
      duration_minutes: t.duration_minutes,
      hex_color: t.hex_color || firstCatColor,
      memo: t.memo,
      default_start_time: t.default_start_time ? t.default_start_time.substring(0, 5) : undefined,
      custom_unit_enabled: t.custom_unit_enabled || false,
      custom_unit_minutes: t.custom_unit_minutes || 60,
    }
  }) as ActivityTemplate[]
}
