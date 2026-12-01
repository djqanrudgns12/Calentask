'use client'

import { useState, useRef, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import dynamic from 'next/dynamic';
import { GripVertical, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence, Reorder, useDragControls } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';
import { saveAs } from 'file-saver';
import { toast } from 'sonner';
import { useArchiveStore } from '@/store/useArchiveStore';
import { useSecurityPinStatus } from '@/hooks/useSecurityQueries';
import type { Database } from '@/types/supabase';
import { PinPadOverlay } from '@/components/archive/PinPadOverlay';
import {
  ConfirmAlertDialog,
  EmptyState,
  MacIcon,
  PageShell,
  SurfacePanel,
  UiIcon,
} from '@/components/system';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { AddNoteDialog, getBoardTemplateSpec } from './AddNoteDialog';
import { SlashGuideModal } from './SlashGuideModal';

type ArchiveTab = Database['public']['Tables']['archive_tabs']['Row'];

const BoardLoadingSkeleton = () => (
  <div className="absolute inset-0 flex flex-col p-6 md:p-8 bg-[var(--ct-bg-canvas)] z-10 w-full h-full overflow-hidden">
    <div className="h-8 w-1/3 bg-[var(--ct-bg-subtle)] animate-pulse rounded-[var(--ct-radius-card)] mb-6" />
    <div className="space-y-3">
      <div className="h-5 w-full bg-[var(--ct-bg-well)] animate-pulse rounded-[var(--ct-radius-control)]" />
      <div className="h-5 w-11/12 bg-[var(--ct-bg-well)] animate-pulse rounded-[var(--ct-radius-control)]" />
      <div className="h-5 w-4/5 bg-[var(--ct-bg-well)] animate-pulse rounded-[var(--ct-radius-control)]" />
      <div className="h-5 w-full bg-[var(--ct-bg-well)] animate-pulse rounded-[var(--ct-radius-control)]" />
      <div className="h-5 w-3/4 bg-[var(--ct-bg-well)] animate-pulse rounded-[var(--ct-radius-control)]" />
    </div>
  </div>
);

const DocumentBoard = dynamic(
  () => import('@/components/archive/boards/DocumentBoard').then((m) => m.DocumentBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const CanvasBoard = dynamic(
  () => import('@/components/archive/boards/CanvasBoard').then((m) => m.CanvasBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const MasonryBoard = dynamic(
  () => import('@/components/archive/boards/MasonryBoard').then((m) => m.MasonryBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const SpreadsheetBoard = dynamic(
  () => import('@/components/archive/boards/SpreadsheetBoard').then((m) => m.SpreadsheetBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const MediaBoard = dynamic(
  () => import('@/components/archive/boards/MediaBoard').then((m) => m.MediaBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const JournalBoard = dynamic(
  () => import('@/components/archive/boards/JournalBoard').then((m) => m.JournalBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const GraphBoard = dynamic(
  () => import('@/components/archive/boards/GraphBoard').then((m) => m.GraphBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);
const CalendarBoard = dynamic(
  () => import('@/components/archive/boards/CalendarBoard').then((m) => m.CalendarBoard),
  { ssr: false, loading: () => <BoardLoadingSkeleton /> },
);

const SUPPORTED_BOARD_TYPES = new Set([
  'list',
  'canvas',
  'masonry',
  'table',
  'kanban',
  'journal',
  'graph',
  'calendar',
]);

interface DraggableTabProps {
  tab: ArchiveTab;
  isActive: boolean;
  isEditing: boolean;
  editingTabName: string;
  setEditingTabName: (name: string) => void;
  setEditingTabId: (id: string | null) => void;
  setActiveTabId: (id: string) => void;
  updateTab: (id: string, updates: Partial<ArchiveTab>) => Promise<void>;
  onRequestDelete: (tab: ArchiveTab) => void;
}

function DraggableTab({
  tab,
  isActive,
  isEditing,
  editingTabName,
  setEditingTabName,
  setEditingTabId,
  setActiveTabId,
  updateTab,
  onRequestDelete,
}: DraggableTabProps) {
  const dragControls = useDragControls();
  const boardSpec = getBoardTemplateSpec(tab.board_type);

  const commitRename = () => {
    const trimmed = editingTabName.trim();
    if (trimmed && trimmed !== tab.name) {
      void updateTab(tab.id, { name: trimmed });
    }
    setEditingTabId(null);
  };

  const tabClass = cn(
    'flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--ct-radius-control)] text-[12.5px] transition-[background-color,color,border-color,box-shadow] duration-[120ms] whitespace-nowrap shrink-0 border',
    isActive
      ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] font-semibold border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)]'
      : 'bg-transparent text-[var(--ct-text-secondary)] font-medium border-transparent hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
  );

  const inlineInput = (
    <input
      autoFocus
      value={editingTabName}
      onChange={(e) => setEditingTabName(e.target.value)}
      onBlur={commitRename}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitRename();
        } else if (e.key === 'Escape') {
          setEditingTabId(null);
        }
      }}
      className="w-24 bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] outline-none rounded px-1 -mx-0.5 text-[12.5px] font-semibold text-[var(--ct-text-primary)]"
    />
  );

  return (
    <Reorder.Item
      as="div"
      key={tab.id}
      value={tab}
      dragMomentum={false}
      dragListener={false}
      dragControls={dragControls}
      className="relative group flex items-center shrink-0"
      data-tab-id={tab.id}
    >
      {/* 모바일 전용 드래그 핸들 */}
      <button
        type="button"
        className="md:hidden flex items-center justify-center w-5 h-7 text-[var(--ct-text-muted)] active:text-[var(--ct-accent)] touch-none cursor-grab active:cursor-grabbing shrink-0"
        onPointerDown={(e) => {
          e.preventDefault();
          dragControls.start(e);
        }}
        aria-label="탭 순서 변경"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </button>

      {/* 데스크톱: 탭 전체 영역 드래그 */}
      <div
        className="hidden md:flex items-center"
        onPointerDown={(e) => {
          if (!isEditing) dragControls.start(e);
        }}
        style={{ cursor: isEditing ? 'text' : 'grab' }}
      >
        <button
          type="button"
          onClick={() => !isEditing && setActiveTabId(tab.id)}
          onDoubleClick={() => {
            setEditingTabId(tab.id);
            setEditingTabName(tab.name);
          }}
          className={cn(tabClass, !isEditing && 'pr-6')}
        >
          <MacIcon kind={boardSpec.macIcon} size={14} />
          {isEditing ? (
            inlineInput
          ) : (
            <span className="max-w-[140px] truncate select-none">{tab.name || '제목 없음'}</span>
          )}
        </button>
      </div>

      {/* 모바일: 클릭 영역 */}
      <button
        type="button"
        className={cn('md:hidden', tabClass)}
        onClick={() => !isEditing && setActiveTabId(tab.id)}
        onDoubleClick={() => {
          setEditingTabId(tab.id);
          setEditingTabName(tab.name);
        }}
      >
        <MacIcon kind={boardSpec.macIcon} size={14} />
        {isEditing ? (
          inlineInput
        ) : (
          <span className="max-w-[120px] truncate select-none">{tab.name || '제목 없음'}</span>
        )}
      </button>

      {/* 삭제 버튼 (데스크톱 호버) */}
      {!isEditing && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(tab);
          }}
          aria-label={`${tab.name || '노트'} 삭제`}
          className="hidden md:flex absolute right-1.5 items-center justify-center size-4 rounded text-[var(--ct-text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] transition-opacity"
        >
          <UiIcon name="close" size={11} />
        </button>
      )}
    </Reorder.Item>
  );
}

export function ArchiveNotesView() {
  return (
    <PinPadOverlay>
      <ArchiveNotesViewContent />
    </PinPadOverlay>
  );
}

function ArchiveNotesViewContent() {
  // 필요한 필드만 얕게 비교해 구독한다(다른 탭의 노트 변경 등으로 화면 전체가 다시 그려지지 않게).
  const { tabs, activeTabId, setActiveTabId, fetchTabs, fetchItems, updateTab, deleteTab, reorderTabs, isPrefetched, loadError, itemLoadErrors, focusModeTabId, flushPendingUpdates, isPinLocked, setPinLocked } = useArchiveStore(useShallow(state => ({
    tabs: state.tabs,
    activeTabId: state.activeTabId,
    setActiveTabId: state.setActiveTabId,
    fetchTabs: state.fetchTabs,
    fetchItems: state.fetchItems,
    updateTab: state.updateTab,
    deleteTab: state.deleteTab,
    reorderTabs: state.reorderTabs,
    isPrefetched: state.isPrefetched,
    loadError: state.loadError,
    itemLoadErrors: state.itemLoadErrors,
    focusModeTabId: state.focusModeTabId,
    flushPendingUpdates: state.flushPendingUpdates,
    isPinLocked: state.isPinLocked,
    setPinLocked: state.setPinLocked,
  })));
  // 활성 탭의 본문이 도착했는지만 본다(본문 내용 변경으로는 이 화면이 다시 그려지지 않음).
  const hasActiveItems = useArchiveStore(state => (state.activeTabId ? state.items[state.activeTabId] !== undefined : false));
  const { data: pinStatus } = useSecurityPinStatus();

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isSynapseOpen, setIsSynapseOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState('');
  const [isHeaderRenaming, setIsHeaderRenaming] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');
  const [tabPendingDelete, setTabPendingDelete] = useState<ArchiveTab | null>(null);

  const boardContainerRef = useRef<HTMLDivElement>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeBoardSpec = getBoardTemplateSpec(activeTab?.board_type);
  const isFocusMode = focusModeTabId !== null && focusModeTabId === activeTabId;

  useEffect(() => {
    void fetchTabs();
  }, [fetchTabs]);

  useEffect(() => {
    let cancelled = false;
    if (activeTabId) {
      flushPendingUpdates().then(() => {
        if (!cancelled) void fetchItems(activeTabId);
      });

      requestAnimationFrame(() => {
        if (tabContainerRef.current) {
          const activeEl = tabContainerRef.current.querySelector(`[data-tab-id="${activeTabId}"]`);
          activeEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTabId, fetchItems, flushPendingUpdates]);

  const boardError = activeTabId ? itemLoadErrors[activeTabId] : undefined;
  const loadingBoard = !isPrefetched || (!!activeTabId && !hasActiveItems);

  const handleAddNewTab = () => {
    setIsAddDialogOpen(true);
  };

  // Global Hotkeys (Cmd+K는 전역 CommandPaletteProvider 단일 처리)
  useHotkeys('mod+n', (e) => { e.preventDefault(); handleAddNewTab(); }, { enableOnFormTags: true });

  const handleExportActiveBoard = () => {
    if (!activeTab) return;
    if (activeTab.board_type === 'list' || activeTab.board_type === 'table') {
      window.dispatchEvent(new CustomEvent('calentask:note-export', { detail: { tabId: activeTab.id } }));
      return;
    }
    const boardItems = useArchiveStore.getState().items[activeTab.id] || [];
    const payload = {
      name: activeTab.name,
      board_type: activeTab.board_type,
      exportedAt: new Date().toISOString(),
      items: boardItems,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    saveAs(blob, `${activeTab.name || 'note'}_${new Date().toISOString().slice(0, 10)}.json`);
    toast.success('노트 데이터를 내보냈습니다.');
  };

  const commitHeaderTitleRename = () => {
    if (activeTab && headerTitleDraft.trim() && headerTitleDraft.trim() !== activeTab.name) {
      void updateTab(activeTab.id, { name: headerTitleDraft.trim() });
    }
    setIsHeaderRenaming(false);
  };

  return (
    <>
      <PageShell
        archetype="bleed0"
        className="bg-[var(--ct-bg-canvas)] overflow-hidden"
        innerClassName="overflow-hidden"
      >
        {/* 2단 슬림 헤더 — 집중 모드 시 전체 숨김 */}
        {!isFocusMode && (
          <header className="sticky top-0 z-20 shrink-0 bg-[var(--ct-bg-canvas)]">
            {/* 1단: 보드 타입 아이콘 + 노트 제목 + 저장/잠금 상태 + 슬래시 가이드/내보내기/시냅스/새 노트 */}
            <div className="h-[var(--ct-toolbar-height)] px-3 md:px-4 border-b border-[var(--ct-border-hairline)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {activeTab ? (
                  <MacIcon kind={activeBoardSpec.macIcon} size={22} />
                ) : (
                  <div className="flex size-[22px] shrink-0 items-center justify-center rounded-[5px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)]">
                    <UiIcon name="notes" size={13} />
                  </div>
                )}

                {activeTab ? (
                  isHeaderRenaming ? (
                    <Input
                      autoFocus
                      value={headerTitleDraft}
                      onChange={(e) => setHeaderTitleDraft(e.target.value)}
                      onBlur={commitHeaderTitleRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitHeaderTitleRename();
                        } else if (e.key === 'Escape') {
                          setIsHeaderRenaming(false);
                        }
                      }}
                      className="h-7 max-w-[240px] text-[14px] font-semibold"
                    />
                  ) : (
                    <button
                      type="button"
                      onDoubleClick={() => {
                        setHeaderTitleDraft(activeTab.name || '');
                        setIsHeaderRenaming(true);
                      }}
                      title="더블클릭하여 제목 변경"
                      className="min-w-0 truncate font-display text-[15px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] text-left hover:text-[var(--ct-accent)] transition-colors"
                    >
                      {activeTab.name || '제목 없음'}
                    </button>
                  )
                ) : (
                  <span className="font-display text-[15px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] truncate">
                    노트 워크스페이스
                  </span>
                )}

                {activeTab && (
                  <Badge variant="neutral" className="hidden sm:inline-flex whitespace-nowrap shrink-0">
                    {activeBoardSpec.shortLabel}
                  </Badge>
                )}

                {/* 저장 상태 */}
                {activeTab && (
                  <Badge
                    variant={boardError || loadError ? 'danger' : loadingBoard ? 'neutral' : 'success'}
                    className="hidden md:inline-flex whitespace-nowrap shrink-0"
                  >
                    {boardError || loadError ? '동기화 오류' : loadingBoard ? '불러오는 중' : '저장됨'}
                  </Badge>
                )}

                {/* 잠금 상태 */}
                {pinStatus?.isSetup ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      // 잠그기 전에 대기 중인 저장을 바로 보낸다(자동 잠금과 같은 순서).
                      void flushPendingUpdates();
                      setPinLocked(true);
                    }}
                    className="hidden lg:inline-flex whitespace-nowrap shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                    title="아카이브 즉시 잠금"
                  >
                    <UiIcon name="lock" size={12} />
                    <span>{isPinLocked ? '잠금됨' : '잠금 해제'}</span>
                  </Button>
                ) : (
                  <Badge
                    variant="neutral"
                    className="hidden lg:inline-flex whitespace-nowrap shrink-0 text-[var(--ct-text-muted)]"
                  >
                    <UiIcon name="shield" size={11} />
                    <span>잠금 미설정</span>
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsGuideModalOpen(true)}
                  className="whitespace-nowrap shrink-0"
                  title="슬래시 명령어 가이드"
                >
                  <UiIcon name="help" size={13} />
                  <span className="hidden lg:inline">슬래시 가이드</span>
                </Button>

                {activeTab && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleExportActiveBoard}
                    className="whitespace-nowrap shrink-0"
                    title="현재 보드 내보내기"
                  >
                    <UiIcon name="download" size={13} />
                    <span className="hidden md:inline">내보내기</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsSynapseOpen(true)}
                  className="whitespace-nowrap shrink-0"
                >
                  <MacIcon kind="board-graph" size={14} />
                  <span className="hidden sm:inline">시냅스</span>
                </Button>

                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={handleAddNewTab}
                  className="whitespace-nowrap shrink-0"
                >
                  <UiIcon name="plus" size={13} />
                  <span className="hidden sm:inline">새 노트</span>
                </Button>
              </div>
            </div>

            {/* 2단: 보드 선택 탭 스트립 + 보드 선택 드롭다운 */}
            <div className="h-10 px-3 md:px-4 bg-[var(--ct-bg-well)] border-b border-[var(--ct-border-hairline)] flex items-center justify-between gap-2">
              <div
                ref={tabContainerRef}
                className="flex-1 min-w-0 flex items-center overflow-x-auto hide-scrollbar overscroll-x-contain touch-pan-x"
              >
                {!isPrefetched ? (
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-7 w-24 bg-[var(--ct-bg-subtle)] animate-pulse rounded-[var(--ct-radius-control)] shrink-0"
                      />
                    ))}
                  </div>
                ) : tabs.length > 0 ? (
                  <Reorder.Group
                    as="div"
                    axis="x"
                    values={tabs}
                    onReorder={reorderTabs}
                    className="flex items-center gap-1 shrink-0"
                  >
                    {tabs.map((tab) => (
                      <DraggableTab
                        key={tab.id}
                        tab={tab}
                        isActive={activeTabId === tab.id}
                        isEditing={editingTabId === tab.id}
                        editingTabName={editingTabName}
                        setEditingTabName={setEditingTabName}
                        setEditingTabId={setEditingTabId}
                        setActiveTabId={setActiveTabId}
                        updateTab={updateTab}
                        onRequestDelete={setTabPendingDelete}
                      />
                    ))}
                  </Reorder.Group>
                ) : (
                  <span className="text-[12px] font-medium text-[var(--ct-text-muted)] px-1 whitespace-nowrap">
                    작성된 노트가 없습니다
                  </span>
                )}
              </div>

              {tabs.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-[var(--ct-border-hairline)]">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          className="whitespace-nowrap shrink-0"
                        >
                          <span className="ct-tnum">보드 {tabs.length}</span>
                          <ChevronDown className="w-3 h-3 text-[var(--ct-text-muted)]" />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end" className="w-60 max-h-80 overflow-y-auto">
                      <DropdownMenuLabel>노트 보드 빠른 전환</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {tabs.map((tab) => {
                        const spec = getBoardTemplateSpec(tab.board_type);
                        const isSelected = activeTabId === tab.id;
                        return (
                          <DropdownMenuItem
                            key={tab.id}
                            onClick={() => setActiveTabId(tab.id)}
                            className="justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <MacIcon kind={spec.macIcon} size={15} />
                              <span className="truncate">{tab.name || '제목 없음'}</span>
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-[var(--ct-text-muted)]">{spec.shortLabel}</span>
                              {isSelected && <UiIcon name="check" size={12} className="text-[var(--ct-accent)]" />}
                            </span>
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
          </header>
        )}

        {/* 보드 콘텐츠 영역 */}
        <div className="flex-1 min-h-0 overflow-hidden bg-[var(--ct-bg-canvas)]">
          <div ref={boardContainerRef} className="w-full h-full overflow-hidden relative no-swipe">
            {loadError || boardError ? (
              <div
                role="alert"
                className="absolute inset-0 flex flex-col items-center justify-center p-8 bg-[var(--ct-bg-canvas)]"
              >
                <EmptyState
                  icon="alert"
                  title="보드를 불러오지 못했습니다"
                  description={loadError || boardError || '네트워크 연결을 확인하고 다시 시도하세요.'}
                  action={
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => {
                        if (loadError || !isPrefetched) void fetchTabs();
                        else if (activeTabId) void fetchItems(activeTabId);
                      }}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="refresh" size={13} />
                      <span>다시 불러오기</span>
                    </Button>
                  }
                />
              </div>
            ) : loadingBoard ? (
              <BoardLoadingSkeleton />
            ) : tabs.length === 0 ? (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--ct-bg-canvas)] p-6">
                <EmptyState
                  icon="notes"
                  title="아직 작성된 노트가 없습니다"
                  description="새 노트를 추가해 문서, 캔버스, 갤러리, 스프레드시트 등 8가지 보드를 시작해보세요."
                  action={
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleAddNewTab}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="plus" size={13} />
                      <span>새 노트 작성하기</span>
                    </Button>
                  }
                />
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTabId || 'empty'}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.16 } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
                  className="w-full h-full relative"
                >
                  {activeTab?.board_type === 'list' && <DocumentBoard />}
                  {activeTab?.board_type === 'canvas' && <CanvasBoard />}
                  {activeTab?.board_type === 'masonry' && <MasonryBoard />}
                  {activeTab?.board_type === 'table' && <SpreadsheetBoard />}
                  {activeTab?.board_type === 'kanban' && <MediaBoard />}
                  {activeTab?.board_type === 'journal' && <JournalBoard />}
                  {activeTab?.board_type === 'graph' && <GraphBoard />}
                  {activeTab?.board_type === 'calendar' && <CalendarBoard />}

                  {activeTabId && !SUPPORTED_BOARD_TYPES.has(activeTab?.board_type || '') && (
                    <div className="flex items-center justify-center h-full p-6">
                      <EmptyState
                        icon="grid"
                        title="준비 중인 보드 타입"
                        description="해당 보드 뷰는 현재 업데이트를 준비하고 있습니다."
                      />
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </div>
      </PageShell>

      <AnimatePresence>
        {isSynapseOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[100] bg-[var(--ct-bg-backdrop)] backdrop-blur-sm p-3 md:p-6 flex items-center justify-center"
          >
            <SurfacePanel className="w-full h-full overflow-hidden shadow-[var(--ct-shadow-modal)] border-[var(--ct-border-strong)]">
              <GraphBoard onClose={() => setIsSynapseOpen(false)} />
            </SurfacePanel>
          </motion.div>
        )}
      </AnimatePresence>

      <AddNoteDialog isOpen={isAddDialogOpen} onClose={() => setIsAddDialogOpen(false)} />
      <SlashGuideModal isOpen={isGuideModalOpen} onClose={() => setIsGuideModalOpen(false)} />

      <ConfirmAlertDialog
        open={Boolean(tabPendingDelete)}
        onOpenChange={(open) => {
          if (!open) setTabPendingDelete(null);
        }}
        title="노트를 삭제할까요?"
        description={
          tabPendingDelete
            ? `'${tabPendingDelete.name || '제목 없음'}' 노트와 포함된 항목이 삭제됩니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (tabPendingDelete) {
            void deleteTab(tabPendingDelete.id);
            setTabPendingDelete(null);
          }
        }}
      />
    </>
  );
}
