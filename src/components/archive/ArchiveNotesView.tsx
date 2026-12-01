'use client'

import { useState, useRef, useCallback, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore } from '@/store/useArchiveStore';
import { PinPadOverlay } from '@/components/archive/PinPadOverlay';
import dynamic from 'next/dynamic';

const BoardLoadingSkeleton = () => (
  <div className="absolute inset-0 flex flex-col p-8 bg-card z-10 rounded-2xl w-full h-full overflow-hidden">
    <div className="h-10 w-1/3 bg-muted animate-pulse rounded-xl mb-8" />
    <div className="space-y-4">
      <div className="h-6 w-full bg-muted animate-pulse rounded-lg" />
      <div className="h-6 w-11/12 bg-muted animate-pulse rounded-lg" />
      <div className="h-6 w-4/5 bg-muted animate-pulse rounded-lg" />
      <div className="h-6 w-full bg-muted animate-pulse rounded-lg" />
      <div className="h-6 w-3/4 bg-muted animate-pulse rounded-lg" />
    </div>
  </div>
);

const DocumentBoard = dynamic(() => import('@/components/archive/boards/DocumentBoard').then(m => m.DocumentBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const CanvasBoard = dynamic(() => import('@/components/archive/boards/CanvasBoard').then(m => m.CanvasBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const MasonryBoard = dynamic(() => import('@/components/archive/boards/MasonryBoard').then(m => m.MasonryBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const SpreadsheetBoard = dynamic(() => import('@/components/archive/boards/SpreadsheetBoard').then(m => m.SpreadsheetBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const MediaBoard = dynamic(() => import('@/components/archive/boards/MediaBoard').then(m => m.MediaBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const JournalBoard = dynamic(() => import('@/components/archive/boards/JournalBoard').then(m => m.JournalBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const GraphBoard = dynamic(() => import('@/components/archive/boards/GraphBoard').then(m => m.GraphBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
const CalendarBoard = dynamic(() => import('@/components/archive/boards/CalendarBoard').then(m => m.CalendarBoard), { ssr: false, loading: () => <BoardLoadingSkeleton /> });
import { Plus, LayoutGrid, LayoutList, Grip, GripVertical, Image as ImageIcon, Table, Columns, Clock, FolderOpen, Video, FileText, Network, Calendar, Trash2, Bookmark } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AddNoteDialog } from './AddNoteDialog';
import { CommandPalette } from './CommandPalette';
import { motion, AnimatePresence, Reorder, useDragControls } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';

// ============================================================
// DraggableTab: 모바일 터치 스크롤 / 드래그 충돌 해소를 위한 개별 탭 컴포넌트
// - useDragControls 훅을 탭마다 독립적으로 사용하기 위해 분리
// - 모바일: 드래그 핸들(≡)을 눌러야만 드래그 발동 → 나머지 영역은 스크롤 가능
// - 데스크톱: 탭 전체 영역 드래그로 기존 UX 유지
// ============================================================
function DraggableTab({
  tab,
  isActive,
  isEditing,
  editingTabName,
  setEditingTabName,
  setEditingTabId,
  setActiveTabId,
  updateTab,
  deleteTab,
  getIconForType,
}: {
  tab: any;
  isActive: boolean;
  isEditing: boolean;
  editingTabName: string;
  setEditingTabName: (name: string) => void;
  setEditingTabId: (id: string | null) => void;
  setActiveTabId: (id: string) => void;
  updateTab: (id: string, updates: any) => void;
  deleteTab: (id: string) => void;
  getIconForType: (type: string) => any;
}) {
  // 각 탭마다 독립적인 드래그 컨트롤러 — 모바일에서 핸들 방식 드래그를 가능하게 함
  const dragControls = useDragControls();
  const Icon = getIconForType(tab.board_type);

  return (
    <Reorder.Item
      as="div"
      key={tab.id}
      value={tab}
      dragMomentum={false}
      dragListener={false}       /* 기본 터치 드래그 비활성화 — 스크롤과 충돌 방지 */
      dragControls={dragControls} /* 수동 제어: 핸들 또는 데스크톱 전체 영역에서만 발동 */
      className="relative group flex items-center shrink-0"
      data-tab-id={tab.id}       /* scrollIntoView 타겟용 식별자 */
    >
      {/* 모바일 전용 드래그 핸들 — md 이상에서는 숨김 */}
      <button
        className="md:hidden flex items-center justify-center w-6 h-9 text-muted-foreground/60 active:text-indigo-500 touch-none cursor-grab active:cursor-grabbing shrink-0 -mr-1"
        onPointerDown={(e) => {
          // 터치 이벤트를 드래그 컨트롤러에 전달하여 탭 위치 이동 시작
          e.preventDefault();
          dragControls.start(e);
        }}
        aria-label="탭 순서 변경"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </button>

      {/* 데스크톱 전용: 탭 전체 영역에서 드래그 발동 (기존 UX 유지) */}
      <div
        className="hidden md:block"
        onPointerDown={(e) => dragControls.start(e)}
        style={{ cursor: 'grab' }}
      >
        <button
          onClick={() => !isEditing && setActiveTabId(tab.id)}
          onDoubleClick={() => {
            setEditingTabId(tab.id);
            setEditingTabName(tab.name);
          }}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all whitespace-nowrap",
            isActive
              ? "bg-card text-indigo-600 shadow-sm border border-border"
              : "text-muted-foreground hover:bg-card/60 hover:text-foreground border border-transparent"
          )}
        >
          <Icon className={cn("w-4 h-4 shrink-0", isActive ? "text-indigo-600" : "text-muted-foreground")} />

          {isEditing ? (
            <input
              autoFocus
              value={editingTabName}
              onChange={(e) => setEditingTabName(e.target.value)}
              onBlur={() => {
                if (editingTabName.trim() && editingTabName !== tab.name) {
                  updateTab(tab.id, { name: editingTabName.trim() });
                }
                setEditingTabId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (editingTabName.trim() && editingTabName !== tab.name) {
                    updateTab(tab.id, { name: editingTabName.trim() });
                  }
                  setEditingTabId(null);
                } else if (e.key === 'Escape') {
                  setEditingTabId(null);
                }
              }}
              className="w-24 bg-indigo-50/50 border-none outline-none focus:ring-2 focus:ring-indigo-500/30 rounded px-1 -mx-1 text-indigo-700"
            />
          ) : (
            <span className="select-none">{tab.name || '제목 없음'}</span>
          )}
        </button>
      </div>

      {/* 모바일 전용: 탭 클릭 영역 (드래그 핸들과 분리) */}
      <button
        className="md:hidden flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold transition-all whitespace-nowrap"
        onClick={() => !isEditing && setActiveTabId(tab.id)}
        onDoubleClick={() => {
          setEditingTabId(tab.id);
          setEditingTabName(tab.name);
        }}
      >
        <span className={cn(
          "flex items-center gap-2",
          isActive
            ? "text-indigo-600"
            : "text-muted-foreground"
        )}>
          <Icon className={cn("w-4 h-4 shrink-0", isActive ? "text-indigo-600" : "text-muted-foreground")} />

          {isEditing ? (
            <input
              autoFocus
              value={editingTabName}
              onChange={(e) => setEditingTabName(e.target.value)}
              onBlur={() => {
                if (editingTabName.trim() && editingTabName !== tab.name) {
                  updateTab(tab.id, { name: editingTabName.trim() });
                }
                setEditingTabId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (editingTabName.trim() && editingTabName !== tab.name) {
                    updateTab(tab.id, { name: editingTabName.trim() });
                  }
                  setEditingTabId(null);
                } else if (e.key === 'Escape') {
                  setEditingTabId(null);
                }
              }}
              className="w-24 bg-indigo-50/50 border-none outline-none focus:ring-2 focus:ring-indigo-500/30 rounded px-1 -mx-1 text-indigo-700"
            />
          ) : (
            <span className="select-none">{tab.name || '제목 없음'}</span>
          )}
        </span>
      </button>

      {/* 활성 탭 하단 인디케이터 — 모바일에서도 현재 탭 시각 확인 */}
      {isActive && (
        <motion.div
          layoutId="active-tab-indicator"
          className="absolute bottom-0 left-2 right-2 h-0.5 bg-indigo-500 rounded-full"
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        />
      )}

      {/* 삭제 버튼 — 데스크톱: 호버 시 표시, 모바일: 항상 숨김(길게 눌러 삭제는 별도 구현 가능) */}
      {!isEditing && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`'${tab.name}' 노트를 정말 삭제하시겠습니까?`)) {
              deleteTab(tab.id);
            }
          }}
          className="absolute right-1 opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-rose-500 transition-opacity bg-card/80 backdrop-blur rounded hidden md:block"
        >
          <Trash2 className="w-3.5 h-3.5" />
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
  const { tabs, activeTabId, setActiveTabId, fetchTabs, fetchItems, updateTab, deleteTab, reorderTabs, isPrefetched, loadError, itemLoadErrors, focusModeTabId, flushPendingUpdates } = useArchiveStore(useShallow(state => ({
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
  })));
  // 활성 탭의 본문이 도착했는지만 본다(본문 내용 변경으로는 이 화면이 다시 그려지지 않음).
  const hasActiveItems = useArchiveStore(state => (state.activeTabId ? state.items[state.activeTabId] !== undefined : false));
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isSynapseOpen, setIsSynapseOpen] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState('');
  const boardContainerRef = useRef<HTMLDivElement>(null);
  // 탭 스크롤 컨테이너 ref — activeTabId 변경 시 해당 탭으로 자동 스크롤
  const tabContainerRef = useRef<HTMLDivElement>(null);

  const isFocusMode = focusModeTabId !== null && focusModeTabId === activeTabId;


  useEffect(() => {
    void fetchTabs();
  }, [fetchTabs]);

  useEffect(() => {
    let cancelled = false;
    if (activeTabId) {
      // 탭 전환 시: 이전 탭의 미저장 데이터를 먼저 flush한 후 새 탭 데이터 fetch
      flushPendingUpdates().then(() => {
        // 전략 2: fetchItems 내부에서 Stale cache flash 방지 및 백그라운드 동기화 처리
        if (!cancelled) void fetchItems(activeTabId);
      });

      // 보이지 않는 탭으로 전환 시, 해당 탭이 화면 내로 스크롤되도록 자동 이동
      // (커맨드 팔레트나 키보드 단축키로 전환해도 정확히 보이는 위치로 이동)
      requestAnimationFrame(() => {
        if (tabContainerRef.current) {
          const activeEl = tabContainerRef.current.querySelector(
            `[data-tab-id="${activeTabId}"]`
          );
          activeEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
      });
    }
    return () => { cancelled = true; };
  }, [activeTabId, fetchItems, flushPendingUpdates]);

  const boardError = activeTabId ? itemLoadErrors[activeTabId] : undefined;
  const loadingBoard = !isPrefetched || (!!activeTabId && !hasActiveItems);

  const handleAddNewTab = () => {
    setIsAddDialogOpen(true);
  };

  // Global Hotkeys (Cmd+K는 전역 CommandPaletteProvider 단일 처리)
  useHotkeys('mod+n', (e) => { e.preventDefault(); handleAddNewTab(); }, { enableOnFormTags: true });

  const getIconForType = (type: string) => {
    switch (type) {
      case 'list': return FileText;
      case 'masonry': return ImageIcon;
      case 'canvas': return LayoutGrid;
      case 'table': return Table;
      case 'kanban': return Video;
      case 'journal': return Clock;
      case 'graph': return Network;
      case 'calendar': return Calendar;
      default: return LayoutGrid;
    }
  };

  return (
    <>
      <div className="flex flex-col flex-1 min-h-0 bg-background">
        {/* Header & Tabs — 집중 모드 시 전체 숨김 */}
        {!isFocusMode && (
          <div className="border-b border-border bg-card/50 backdrop-blur-md sticky top-0 z-10 shrink-0">
            {/* 탭 네비게이션 영역 및 우측 액션 버튼 */}
            <div className="px-4 md:px-6 lg:px-8 py-2.5 flex items-center justify-between w-full gap-4">
              <div
                ref={tabContainerRef}
                className="flex-1 min-w-0 flex items-center overflow-x-auto hide-scrollbar overscroll-x-contain touch-pan-x"
              >
                {!isPrefetched ? (
                  <div className="flex items-center space-x-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-9 w-24 bg-muted animate-pulse rounded-lg shrink-0" />
                    ))}
                  </div>
                ) : tabs.length > 0 ? (
                  <Reorder.Group 
                    as="div"
                    axis="x" 
                    values={tabs} 
                    onReorder={reorderTabs} 
                    className="flex items-center space-x-1 md:space-x-2 shrink-0"
                  >
                    {tabs.map((tab: any) => (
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
                        deleteTab={deleteTab}
                        getIconForType={getIconForType}
                      />
                    ))}
                  </Reorder.Group>
                ) : (
                  <div className="text-muted-foreground text-sm font-medium py-2 px-1">노트가 없습니다</div>
                )}
              </div>

              {/* 우측 액션 버튼들 (스크롤에 상관없이 고정 유지) */}
              <div className="flex items-center gap-2 shrink-0 border-l border-border/60 pl-4 ml-2">
                <button 
                  onClick={() => setIsSynapseOpen(true)}
                  className="relative flex items-center gap-1.5 px-3 py-2 bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-lg text-xs font-bold shadow-sm shadow-indigo-500/20 transition-all duration-300 hover:scale-105 active:scale-95 group border border-indigo-500/30 hover:border-indigo-400 overflow-hidden"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
                  <Network className="w-3.5 h-3.5 text-indigo-300 group-hover:text-indigo-200 transition-colors relative z-10" />
                  <span className="hidden md:inline relative z-10 bg-clip-text text-transparent bg-gradient-to-r from-indigo-100 to-white">시냅스</span>
                </button>
                <button 
                  onClick={handleAddNewTab}
                  className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 shadow-sm shadow-indigo-600/20 transition-all hover:scale-105 active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">새 노트 추가</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Board Content Area */}
        <div className={cn("flex-1 overflow-hidden", isFocusMode ? "p-0" : "p-3")}>
          <div ref={boardContainerRef} className={cn(
            "w-full h-full overflow-hidden relative no-swipe",
            isFocusMode 
              ? "bg-card rounded-none border-0 shadow-none" 
              : "bg-card rounded-2xl shadow-sm border border-border"
          )}>
            {loadError || boardError ? (
              <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
                <p className="text-muted-foreground">{loadError || boardError}</p>
                <button
                  onClick={() => { if (loadError || !isPrefetched) void fetchTabs(); else if (activeTabId) void fetchItems(activeTabId); }}
                  className="px-5 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
                >다시 불러오기</button>
              </div>
            ) : loadingBoard ? (
              <div className="absolute inset-0 flex flex-col p-8">
                {/* Skeleton UI for Board */}
                <div className="h-10 w-1/3 bg-muted animate-pulse rounded-xl mb-8" />
                <div className="space-y-4">
                  <div className="h-6 w-full bg-muted animate-pulse rounded-lg" />
                  <div className="h-6 w-11/12 bg-muted animate-pulse rounded-lg" />
                  <div className="h-6 w-4/5 bg-muted animate-pulse rounded-lg" />
                  <div className="h-6 w-full bg-muted animate-pulse rounded-lg" />
                  <div className="h-6 w-3/4 bg-muted animate-pulse rounded-lg" />
                </div>
              </div>
            ) : tabs.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-background">
                <div className="w-20 h-20 bg-card shadow-sm border border-border rounded-3xl flex items-center justify-center mb-6">
                  <FolderOpen className="w-10 h-10 text-indigo-300" />
                </div>
                <h2 className="text-xl font-extrabold text-foreground mb-2">아직 작성된 노트가 없습니다</h2>
                <p className="text-muted-foreground font-medium mb-6 text-center max-w-sm">
                  우측 상단의 <strong className="text-indigo-600">새 노트 추가</strong> 버튼을 눌러<br/>당신만의 첫 번째 캔버스를 만들어보세요!
                </p>
                <button 
                  onClick={handleAddNewTab}
                  className="px-6 py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-sm hover:bg-indigo-700 hover:-translate-y-0.5 transition-all"
                >
                  새 노트 작성하기
                </button>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTabId || 'empty'}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0, transition: { type: 'spring', stiffness: 350, damping: 25 } }}
                  exit={{ opacity: 0, y: -10, transition: { duration: 0.15 } }}
                  className="w-full h-full relative"
                >
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'list' && <DocumentBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'canvas' && <CanvasBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'masonry' && <MasonryBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'table' && <SpreadsheetBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'kanban' && <MediaBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'journal' && <JournalBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'graph' && <GraphBoard />}
                  {tabs.find((t: any) => t.id === activeTabId)?.board_type === 'calendar' && <CalendarBoard />}
                  
                  {/* 렌더링 타입이 매칭되지 않을 경우 폴백 UI */}
                  {activeTabId && !['list', 'canvas', 'masonry', 'table', 'kanban', 'journal', 'graph', 'calendar'].includes(tabs.find((t: any) => t.id === activeTabId)?.board_type || '') && (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <div className="w-16 h-16 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-4 border border-border">
                        <Grip className="w-8 h-8 text-muted-foreground/50" />
                      </div>
                      <h3 className="text-lg font-bold text-foreground mb-1">개발 중인 보드 타입</h3>
                      <p className="text-muted-foreground text-sm">해당 뷰는 현재 업데이트를 준비 중입니다.</p>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isSynapseOpen && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="fixed inset-0 z-[100] bg-black p-4 md:p-8"
          >
            <GraphBoard onClose={() => setIsSynapseOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      <AddNoteDialog isOpen={isAddDialogOpen} onClose={() => setIsAddDialogOpen(false)} />
      <CommandPalette onCreateTab={handleAddNewTab} />
    </>
  );
}
