import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/types/supabase';

type NoteUpdate = Database['public']['Tables']['notes']['Update'];
type ArchiveTabUpdate = Database['public']['Tables']['archive_tabs']['Update'];

// ============================================================
// 클라이언트 직접 Supabase 쿼리 (Server Action 우회)
// RLS가 auth.uid() = user_id로 설정되어 있으므로 보안 안전
// ============================================================

/**
 * 브라우저에서 Supabase를 직접 호출하여 아카이브 탭 목록을 가져옵니다.
 * Server Action 경유 대비 ~200ms 지연 절감.
 */
export async function fetchTabsDirect() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('archive_tabs')
    .select('*')
    .is('deleted_at', null)
    .order('position', { ascending: true })
    .abortSignal(AbortSignal.timeout(15_000));

  if (error) {
    console.error('[archive-queries] fetchTabsDirect failed:', error);
    return null; // null 반환 시 호출부에서 Server Action 폴백
  }
  return data;
}

/**
 * 특정 탭의 노트를 브라우저에서 직접 가져옵니다.
 */
export async function fetchNotesDirect(tabId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('notes')
    .select('*')
    .eq('tab_id', tabId)
    .is('deleted_at', null)
    .abortSignal(AbortSignal.timeout(15_000));

  if (error) {
    console.error('[archive-queries] fetchNotesDirect failed:', error);
    return null;
  }
  return data;
}

export interface RecentNotePreview {
  id: string;
  tabId: string;
  tabName: string;
  title: string;
  content: string;
  updatedAt: string;
}

/** 홈에서는 전체 아카이브 대신 화면에 표시할 최근 노트 3개만 가져온다. */
export async function fetchRecentNotesDirect(): Promise<RecentNotePreview[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('notes')
    .select('id, tab_id, content_data, created_at, updated_at, archive_tabs!inner(name)')
    .is('deleted_at', null)
    // 삭제(휴지통)한 탭에 남아 있는 노트는 최근 노트에 보이지 않게 한다.
    .is('archive_tabs.deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(3);

  if (error) {
    console.error('[archive-queries] fetchRecentNotesDirect failed:', error);
    return [];
  }

  return ((data ?? []) as unknown as Array<{
    id: string;
    tab_id: string;
    content_data: unknown;
    created_at: string | null;
    updated_at: string | null;
    archive_tabs: { name: string } | Array<{ name: string }> | null;
  }>).map((note) => {
    const contentData = note.content_data && typeof note.content_data === 'object' && !Array.isArray(note.content_data)
      ? note.content_data as Record<string, unknown>
      : {};
    const tab = Array.isArray(note.archive_tabs) ? note.archive_tabs[0] : note.archive_tabs;

    return {
      id: note.id,
      tabId: note.tab_id,
      tabName: tab?.name ?? '아카이브',
      title: typeof contentData.title === 'string' ? contentData.title : '무제',
      content: typeof contentData.content === 'string' ? contentData.content : '',
      updatedAt: note.updated_at ?? note.created_at ?? new Date(0).toISOString(),
    };
  });
}

async function requireSessionUserId(): Promise<string> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) throw new Error('다시 로그인해 주세요.');
  return userId;
}

/**
 * 노트 수정을 브라우저에서 직접 저장한다(RLS: 본인 행만).
 * 서버 액션은 클라이언트에서 한 줄로 처리되고 배포 직후에는 이전 빌드 ID로 실패하므로, 잦은 자동 저장은 이 경로를 쓴다.
 * 바뀐 행이 없으면(삭제된 노트 등) 실패로 본다. 응답은 id만 받는다.
 */
export async function updateNoteDirect(id: string, updates: NoteUpdate): Promise<void> {
  const userId = await requireSessionUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from('notes')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('저장할 노트를 찾지 못했습니다.');
}

/** 탭 이름·순서 등 수정을 브라우저에서 직접 저장한다(RLS: 본인 행만). */
export async function updateTabDirect(id: string, updates: ArchiveTabUpdate): Promise<void> {
  const userId = await requireSessionUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from('archive_tabs')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('저장할 탭을 찾지 못했습니다.');
}
