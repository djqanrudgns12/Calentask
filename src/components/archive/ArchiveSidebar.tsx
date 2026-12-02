'use client'

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useArchiveStore } from '@/store/useArchiveStore';
import { MacIcon, UiIcon } from '@/components/system';
import { getBoardTemplateSpec } from './AddNoteDialog';
import { cn } from '@/lib/utils';

export function ArchiveSidebar() {
  const pathname = usePathname();
  const tabs = useArchiveStore((s) => s.tabs);
  const activeTabId = useArchiveStore((s) => s.activeTabId);
  const setActiveTabId = useArchiveStore((s) => s.setActiveTabId);

  const isNotesRoute = pathname.startsWith('/archive/notes');
  const isAgendaRoute = pathname.startsWith('/archive/agenda');

  return (
    <aside className="w-[var(--ct-sidebar-width)] shrink-0 bg-[var(--ct-bg-sidebar)] border-r border-[var(--ct-border-hairline)] flex flex-col z-10 select-none">
      <div className="h-[var(--ct-toolbar-height)] px-3.5 border-b border-[var(--ct-border-hairline)] flex items-center gap-2.5 shrink-0">
        <MacIcon kind="app-icon" size={24} alt="Calentask" />
        <span className="font-display text-ct-panel font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] truncate">
          보관함
        </span>
      </div>

      <nav className="px-3 py-3 flex flex-col gap-0.5">
        <Link
          href="/archive/notes"
          className={cn(
            'flex items-center gap-2.5 px-2.5 h-9 rounded-[var(--ct-radius-control)] text-ct-nav transition-colors whitespace-nowrap',
            isNotesRoute
              ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)] font-semibold'
              : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] font-medium',
          )}
        >
          <UiIcon name="notes" size={17} />
          <span>노트</span>
        </Link>

        <Link
          href="/archive/agenda"
          className={cn(
            'flex items-center gap-2.5 px-2.5 h-9 rounded-[var(--ct-radius-control)] text-ct-nav transition-colors whitespace-nowrap',
            isAgendaRoute
              ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)] font-semibold'
              : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] font-medium',
          )}
        >
          <UiIcon name="agenda" size={17} />
          <span>할 일</span>
        </Link>
      </nav>

      {tabs.length > 0 && (
        <div className="flex-1 min-h-0 flex flex-col border-t border-[var(--ct-border-hairline)]">
          <div className="px-3.5 pt-3 pb-1.5 flex items-center justify-between">
            <span className="text-ct-nav-group font-semibold text-[var(--ct-text-secondary)]">노트 보드</span>
            <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
              {tabs.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5">
            {tabs.map((tab) => {
              const spec = getBoardTemplateSpec(tab.board_type);
              const isActive = isNotesRoute && activeTabId === tab.id;
              return (
                <Link
                  key={tab.id}
                  href="/archive/notes"
                  onClick={() => setActiveTabId(tab.id)}
                  className={cn(
                    'flex items-center gap-2 px-2.5 h-8 rounded-[var(--ct-radius-control)] text-ct-control transition-colors min-w-0',
                    isActive
                      ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)] font-semibold'
                      : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] font-medium',
                  )}
                >
                  <MacIcon kind={spec.macIcon} size={16} />
                  <span className="flex-1 min-w-0 truncate">{tab.name || '제목 없음'}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-auto p-3 border-t border-[var(--ct-border-hairline)]">
        <Link
          href="/"
          className="flex items-center justify-center gap-1.5 w-full h-9 px-3 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-ct-control font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors whitespace-nowrap"
        >
          <UiIcon name="chevronLeft" size={15} />
          <span>캘린더로 돌아가기</span>
        </Link>
      </div>
    </aside>
  );
}
