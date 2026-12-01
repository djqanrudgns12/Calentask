import Link from 'next/link';
import { redirect } from 'next/navigation';
import ShookshokStatsDashboard from '@/components/shookshok-stats/ShookshokStatsDashboard';
import { StatsError } from '@/lib/posthog-stats/transport';
import { requireShookshokStatsUser } from '@/lib/shookshok-stats/server';

export default async function ShookshokStatsPage() {
  let message = '';
  try {
    await requireShookshokStatsUser();
  } catch (error) {
    if (error instanceof StatsError && error.status === 401) redirect('/login');
    message = error instanceof StatsError ? error.message : '로그인 상태를 확인하지 못했습니다.';
  }
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-6 pt-6">
        <Link href="/" className="text-sm text-muted-foreground hover:underline">
          ← Calentask로 돌아가기
        </Link>
      </div>
      {message ? (
        <p role="alert" className="mx-auto max-w-7xl p-6">
          {message}
        </p>
      ) : (
        <ShookshokStatsDashboard />
      )}
    </main>
  );
}
