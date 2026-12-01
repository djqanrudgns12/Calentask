import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { StatsError } from './transport';
import {
  STATS_OWNER_USERNAME,
  isAllowedStatsUser,
  canUserViewStatsWithLookup,
} from './authCore';

export { STATS_OWNER_USERNAME, isAllowedStatsUser };

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export async function canUserViewStats(
  supabase: SupabaseServerClient,
  user: { id: string; email?: string | null } | null | undefined,
): Promise<boolean> {
  return canUserViewStatsWithLookup(
    user,
    process.env.TIDY_STATS_ALLOWED_USER_IDS,
    async (userId) => {
      const { data, error } = await supabase
        .from('users')
        .select('username')
        .eq('id', userId)
        .single();
      return { data: data ? { username: data.username ?? null } : null, error };
    },
  );
}

export async function requireStatsUser(label = '통계') {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new StatsError('UNAUTHENTICATED', '다시 로그인한 뒤 통계를 열어 주세요.', 401);
  if (!process.env.TIDY_STATS_ALLOWED_USER_IDS?.trim()) {
    throw new StatsError('SETUP_REQUIRED', '통계 열람 계정 설정이 필요합니다. 배포 안내의 TIDY_STATS_ALLOWED_USER_IDS를 등록해 주세요.', 503);
  }
  if (!(await canUserViewStats(supabase, user))) {
    throw new StatsError('FORBIDDEN', `이 계정에는 ${label} 열람 권한이 없습니다.`, 403);
  }
  return user;
}
