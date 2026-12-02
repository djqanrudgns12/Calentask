export const STATS_OWNER_USERNAME = 'rudgnswh12'

export function isAllowedStatsUser(
  id: string,
  list: string | undefined,
  username: string | null = STATS_OWNER_USERNAME,
): boolean {
  if (!id || username?.trim() !== STATS_OWNER_USERNAME) return false
  return !!list?.split(',').map((s) => s.trim()).filter(Boolean).includes(id)
}

export interface StatsProfileLookup {
  username: string | null
}

export async function canUserViewStatsWithLookup(
  user: { id: string; email?: string | null } | null | undefined,
  allowedUserIds: string | undefined,
  fetchProfile: (userId: string) => Promise<{ data: StatsProfileLookup | null; error: unknown }>,
): Promise<boolean> {
  if (!user || !isAllowedStatsUser(user.id, allowedUserIds)) return false
  if (
    user.email?.endsWith('@calentask.com') &&
    user.email.toLowerCase() !== `${STATS_OWNER_USERNAME}@calentask.com`
  ) {
    return false
  }
  const { data: profile, error } = await fetchProfile(user.id)
  if (error || !profile) return false
  return isAllowedStatsUser(user.id, allowedUserIds, profile.username)
}

export async function resolveStatsAccessWithLookup(
  user: { id: string; email?: string | null } | null | undefined,
  tidyAllowedUserIds: string | undefined,
  shookshokAllowedUserIds: string | undefined,
  fetchProfile: (userId: string) => Promise<{ data: StatsProfileLookup | null; error: unknown }>,
): Promise<{ canViewTidyStats: boolean; canViewShookshokStats: boolean }> {
  if (!user) return { canViewTidyStats: false, canViewShookshokStats: false }
  const tidyPre = isAllowedStatsUser(user.id, tidyAllowedUserIds)
  const shookshokPre = isAllowedStatsUser(user.id, shookshokAllowedUserIds)
  if (!tidyPre && !shookshokPre) {
    return { canViewTidyStats: false, canViewShookshokStats: false }
  }
  if (
    user.email?.endsWith('@calentask.com') &&
    user.email.toLowerCase() !== `${STATS_OWNER_USERNAME}@calentask.com`
  ) {
    return { canViewTidyStats: false, canViewShookshokStats: false }
  }
  const { data: profile, error } = await fetchProfile(user.id)
  if (error || !profile) {
    return { canViewTidyStats: false, canViewShookshokStats: false }
  }
  return {
    canViewTidyStats: tidyPre && isAllowedStatsUser(user.id, tidyAllowedUserIds, profile.username),
    canViewShookshokStats: shookshokPre && isAllowedStatsUser(user.id, shookshokAllowedUserIds, profile.username),
  }
}
