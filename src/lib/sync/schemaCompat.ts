import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingRelationError } from './flags'

interface ColumnProbeCache {
  available: boolean
  permanent: boolean
  checkedAt: number
}

const NEGATIVE_CACHE_TTL_MS = 60_000

const probeCache = new Map<string, ColumnProbeCache>()

async function probeColumn(
  admin: SupabaseClient,
  key: string,
  table: string,
  column: string
): Promise<boolean> {
  const cached = probeCache.get(key)
  const now = Date.now()
  if (cached) {
    if (cached.permanent) return cached.available
    if (now - cached.checkedAt < NEGATIVE_CACHE_TTL_MS) return cached.available
  }

  const { error } = await admin.from(table).select(column).limit(1)
  if (!error) {
    probeCache.set(key, { available: true, permanent: true, checkedAt: now })
    return true
  }
  if (isMissingRelationError(error)) {
    probeCache.set(key, { available: false, permanent: false, checkedAt: now })
    return false
  }
  throw new Error(`스키마 확인 오류(${table}.${column}): ${error.message}`)
}

export async function hasActivitiesLocationColumn(admin: SupabaseClient): Promise<boolean> {
  return probeColumn(admin, 'activities.location', 'activities', 'location')
}

export async function hasPresentationHashColumn(admin: SupabaseClient): Promise<boolean> {
  return probeColumn(admin, 'calendar_event_links.presentation_hash', 'calendar_event_links', 'presentation_hash')
}

export async function hasSyncJobUnchangedColumn(admin: SupabaseClient): Promise<boolean> {
  return probeColumn(admin, 'calendar_sync_jobs.unchanged', 'calendar_sync_jobs', 'unchanged')
}

export function stripLocationIfUnsupported<T extends Record<string, unknown>>(
  payload: T,
  locationSupported: boolean
): T {
  if (locationSupported || !('location' in payload)) return payload
  const copy = { ...payload }
  delete (copy as Record<string, unknown>).location
  return copy
}
