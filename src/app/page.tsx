import { redirect } from 'next/navigation'
import { CalendarClient } from '@/components/calendar/CalendarClient'
import { getRequestAuthUser } from '@/lib/supabase/auth'
import { resolveStatsAccess } from '@/lib/posthog-stats/auth'

export default async function Page() {
  const { supabase, user } = await getRequestAuthUser()
  if (!user) redirect('/login')

  const { canViewTidyStats, canViewShookshokStats } = await resolveStatsAccess(supabase, user)
  return (
    <CalendarClient
      canViewTidyStats={canViewTidyStats}
      canViewShookshokStats={canViewShookshokStats}
    />
  )
}
