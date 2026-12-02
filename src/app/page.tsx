import { redirect } from 'next/navigation'
import { CalendarClient } from '@/components/calendar/CalendarClient'
import { getRequestAuthUser } from '@/lib/supabase/auth'
import { canUserViewShookshokStats } from '@/lib/posthog-stats/auth'
import { canUserViewTidyStats } from '@/lib/tidy-stats/server'

export default async function Page() {
  const { supabase, user } = await getRequestAuthUser()
  if (!user) redirect('/login')

  const [canViewTidyStats, canViewShookshokStats] = await Promise.all([
    canUserViewTidyStats(supabase, user),
    canUserViewShookshokStats(supabase, user),
  ])
  return (
    <CalendarClient
      canViewTidyStats={canViewTidyStats}
      canViewShookshokStats={canViewShookshokStats}
    />
  )
}
