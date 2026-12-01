'use client'

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { useArchiveStore } from '@/store/useArchiveStore';
import { useCalendarStore } from '@/store/useCalendarStore';
import { FileText, Database, Columns, Layout, Video, Settings, Search, Plus, Calendar } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface CommandPaletteProps {
  /** '새로운 워크스페이스 탭 만들기'를 눌렀을 때(ArchiveNotesView의 새 노트 대화상자). */
  onCreateTab?: () => void;
}

export function CommandPalette({ onCreateTab }: CommandPaletteProps = {}) {
  const isCommandPaletteOpen = useArchiveStore(state => state.isCommandPaletteOpen);
  const setCommandPaletteOpen = useArchiveStore(state => state.setCommandPaletteOpen);
  const isPinLocked = useArchiveStore(state => state.isPinLocked);
  const tabs = useArchiveStore(state => state.tabs);
  const setActiveTabId = useArchiveStore(state => state.setActiveTabId);
  const router = useRouter();

  useEffect(() => {
    if (!isCommandPaletteOpen) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [isCommandPaletteOpen, setCommandPaletteOpen]);

  if (!isCommandPaletteOpen || isPinLocked) return null;

  // 빠른 액션: 이전에는 onSelect가 없어 눌러도 아무 일도 일어나지 않았다.
  const openAgenda = () => {
    setCommandPaletteOpen(false);
    // SPA에서는 보기 전환, 레거시 /archive 경로에서는 아젠다 페이지로 이동한다.
    if (window.location.pathname.startsWith('/archive')) router.push('/archive/agenda');
    else useCalendarStore.getState().setViewMode('archive_agenda');
  };

  const getIconForType = (type: string) => {
    switch (type) {
      case 'document': return <FileText className="w-4 h-4" />;
      case 'database': return <Database className="w-4 h-4" />;
      case 'kanban': return <Columns className="w-4 h-4" />;
      case 'canvas': return <Layout className="w-4 h-4" />;
      case 'media': return <Video className="w-4 h-4" />;
      default: return <FileText className="w-4 h-4" />;
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh]">
      <motion.div 
        initial={{ opacity: 0 }} 
        animate={{ opacity: 1 }} 
        exit={{ opacity: 0 }} 
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={() => setCommandPaletteOpen(false)}
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: -10 }} 
        animate={{ opacity: 1, scale: 1, y: 0 }} 
        exit={{ opacity: 0, scale: 0.95, y: -10 }} 
        transition={{ duration: 0.15, ease: "easeOut" }}
        className="relative w-full max-w-xl bg-card rounded-2xl shadow-2xl overflow-hidden border border-border"
      >
        <Command className="w-full flex flex-col bg-transparent">
          <div className="flex items-center px-4 border-b border-border" cmdk-input-wrapper="">
            <Search className="w-5 h-5 text-muted-foreground shrink-0" />
            <Command.Input 
              autoFocus
              placeholder="명령어 검색 또는 탭 이동... (예: 새 노트)"
              className="w-full bg-transparent border-none focus:outline-none focus:ring-0 text-foreground font-medium placeholder:text-muted-foreground px-3 py-4 text-sm" 
            />
          </div>
          <Command.List className="max-h-[300px] overflow-y-auto p-2 scroll-smooth">
            <Command.Empty className="py-6 text-center text-sm text-muted-foreground">결과가 없습니다.</Command.Empty>

            <Command.Group heading="최근 탭 이동" className="px-2 py-1 text-xs font-bold text-muted-foreground mb-1">
              {tabs.slice(0, 5).map(tab => (
                <Command.Item
                  key={tab.id}
                  onSelect={() => {
                    setActiveTabId(tab.id);
                    setCommandPaletteOpen(false);
                  }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer aria-selected:bg-indigo-50 aria-selected:text-indigo-600 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <div className="w-6 h-6 rounded-md bg-muted flex items-center justify-center shrink-0">
                    {getIconForType(tab.board_type)}
                  </div>
                  {tab.name}
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Separator className="h-px bg-muted my-2" />

            <Command.Group heading="빠른 액션" className="px-2 py-1 text-xs font-bold text-muted-foreground mb-1">
              <Command.Item
                onSelect={() => {
                  setCommandPaletteOpen(false);
                  onCreateTab?.();
                }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer aria-selected:bg-indigo-50 aria-selected:text-indigo-600 text-sm font-medium text-foreground hover:bg-muted transition-colors">
                <div className="w-6 h-6 rounded-md bg-indigo-50 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 text-indigo-500" />
                </div>
                새로운 워크스페이스 탭 만들기
              </Command.Item>
              <Command.Item
                onSelect={openAgenda}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer aria-selected:bg-indigo-50 aria-selected:text-indigo-600 text-sm font-medium text-foreground hover:bg-muted transition-colors">
                <div className="w-6 h-6 rounded-md bg-rose-50 flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4 text-rose-500" />
                </div>
                아젠다(Agenda) 뷰로 이동
              </Command.Item>
              <Command.Item className="flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer aria-selected:bg-indigo-50 aria-selected:text-indigo-600 text-sm font-medium text-foreground hover:bg-muted transition-colors">
                <div className="w-6 h-6 rounded-md bg-muted flex items-center justify-center shrink-0">
                  <Settings className="w-4 h-4 text-muted-foreground" />
                </div>
                환경설정
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
        
        <div className="px-4 py-3 bg-muted/50 border-t border-border flex items-center justify-between text-xs text-muted-foreground font-medium">
           <div className="flex items-center gap-4">
             <span className="flex items-center gap-1"><kbd className="px-1.5 py-0.5 rounded bg-card border border-border shadow-sm font-sans font-bold">↑</kbd> <kbd className="px-1.5 py-0.5 rounded bg-card border border-border shadow-sm font-sans font-bold">↓</kbd> 이동</span>
             <span className="flex items-center gap-1"><kbd className="px-1.5 py-0.5 rounded bg-card border border-border shadow-sm font-sans font-bold">Enter</kbd> 선택</span>
           </div>
           <span><kbd className="px-1.5 py-0.5 rounded bg-card border border-border shadow-sm font-sans font-bold">ESC</kbd> 닫기</span>
        </div>
      </motion.div>
    </div>
  );
}
