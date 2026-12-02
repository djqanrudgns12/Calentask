'use client'

import { useState } from 'react';
import { Clock, Cloud, Sun, CloudRain, Smile, Meh, Frown, Coffee, Zap, Moon, PenTool, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { ConfirmAlertDialog, EmptyState, MacIcon, SurfacePanel } from '@/components/system';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const MOODS = [
  { id: 'great', icon: Smile, label: '좋음', color: 'var(--ct-success)', bg: 'var(--ct-success-soft)' },
  { id: 'good', icon: Zap, label: '활기', color: 'var(--ct-accent)', bg: 'var(--ct-accent-soft)' },
  { id: 'neutral', icon: Meh, label: '보통', color: 'var(--ct-text-secondary)', bg: 'var(--ct-bg-subtle)' },
  { id: 'tired', icon: Coffee, label: '피곤', color: 'var(--ct-warning)', bg: 'var(--ct-warning-soft)' },
  { id: 'bad', icon: Frown, label: '나쁨', color: 'var(--ct-danger)', bg: 'var(--ct-danger-soft)' },
] as const;

const WEATHER = [
  { id: 'sunny', icon: Sun, label: '맑음' },
  { id: 'cloudy', icon: Cloud, label: '흐림' },
  { id: 'rainy', icon: CloudRain, label: '비' },
  { id: 'night', icon: Moon, label: '밤' },
] as const;

const EMPTY_ARRAY: BoardItem[] = [];

export function JournalBoard() {
  const { activeTabId, items: storeItems, addItem, deleteItem } = useArchiveStore(
    useShallow((s) => ({
      activeTabId: s.activeTabId,
      items: s.items,
      addItem: s.addItem,
      deleteItem: s.deleteItem,
    })),
  );
  const items = activeTabId ? storeItems[activeTabId] || EMPTY_ARRAY : EMPTY_ARRAY;

  const [isComposing, setIsComposing] = useState(false);
  const [content, setContent] = useState('');
  const [selectedMood, setSelectedMood] = useState<string>('good');
  const [selectedWeather, setSelectedWeather] = useState<string>('sunny');
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  const sortedItems = [...items].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const handleSave = () => {
    if (!activeTabId || !content.trim()) return;

    void addItem(activeTabId, {
      title: new Date().toLocaleDateString('ko-KR', {
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      }),
      content: content.trim(),
      data: {
        mood: selectedMood,
        weather: selectedWeather,
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      },
    });

    setContent('');
    setIsComposing(false);
  };

  return (
    <div className="w-full h-full bg-[var(--ct-bg-canvas)] flex flex-col relative">
      <div className="max-w-4xl mx-auto w-full flex-1 flex flex-col relative h-full">
        {/* Header */}
        <div className="px-4 md:px-8 py-4 md:py-5 bg-[var(--ct-bg-canvas)] border-b border-[var(--ct-border-hairline)] sticky top-0 z-10 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <MacIcon kind="board-journal" size={30} />
              <div className="min-w-0">
                <h2 className="font-display text-ct-toolbar md:text-[22px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] truncate">
                  저널 다이어리
                </h2>
                <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
                  당신의 생각과 일상을 시간순으로 기록합니다.
                </p>
              </div>
            </div>

            {!isComposing && (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => setIsComposing(true)}
                className="whitespace-nowrap shrink-0"
              >
                <PenTool className="w-3.5 h-3.5" />
                <span className="hidden md:inline">기록 시작</span>
                <span className="md:hidden">기록</span>
              </Button>
            )}
          </div>
        </div>

        {/* Composer */}
        {isComposing && (
          <div className="px-4 md:px-8 pt-5 pb-2 shrink-0">
            <SurfacePanel className="p-4 md:p-5 border-[var(--ct-accent-border)] shadow-[var(--ct-shadow-popover)] flex flex-col gap-3">
              <Textarea
                autoFocus
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="지금 무슨 생각을 하고 계신가요?"
                className="min-h-32 bg-[var(--ct-bg-well)] text-ct-body leading-relaxed resize-none"
              />

              <div className="flex flex-col md:flex-row md:items-center justify-between pt-2 border-t border-[var(--ct-border-hairline)] gap-3">
                <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto hide-scrollbar">
                  <div className="flex items-center gap-1 bg-[var(--ct-bg-well)] p-1 rounded-[var(--ct-radius-pill)] border border-[var(--ct-border-hairline)] shrink-0">
                    {MOODS.map((m) => {
                      const Icon = m.icon;
                      const isSelected = selectedMood === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedMood(m.id)}
                          title={m.label}
                          style={
                            isSelected
                              ? { backgroundColor: m.bg, color: m.color }
                              : undefined
                          }
                          className={cn(
                            'p-1.5 rounded-full transition-colors',
                            !isSelected && 'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)]',
                          )}
                        >
                          <Icon className="w-4 h-4" />
                        </button>
                      );
                    })}
                  </div>

                  <div className="hidden md:block w-px h-5 bg-[var(--ct-border-hairline)] shrink-0" />

                  <div className="flex items-center gap-1 shrink-0">
                    {WEATHER.map((w) => {
                      const Icon = w.icon;
                      const isSelected = selectedWeather === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setSelectedWeather(w.id)}
                          className={cn(
                            'flex items-center gap-1 px-2.5 h-8 rounded-[var(--ct-radius-pill)] text-ct-control-sm font-medium border transition-colors whitespace-nowrap shrink-0',
                            isSelected
                              ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] border-[var(--ct-accent-border)] font-semibold'
                              : 'text-[var(--ct-text-secondary)] border-transparent hover:bg-[var(--ct-bg-hover)]',
                          )}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{w.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsComposing(false)}
                    className="whitespace-nowrap shrink-0"
                  >
                    취소
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleSave}
                    disabled={!content.trim()}
                    className="whitespace-nowrap shrink-0"
                  >
                    기록 저장
                  </Button>
                </div>
              </div>
            </SurfacePanel>
          </div>
        )}

        {/* Timeline */}
        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 pb-24 hide-scrollbar">
          {sortedItems.length === 0 ? (
            <EmptyState
              icon="clock"
              title="첫 번째 기록을 남겨보세요"
              description="하루의 생각과 순간을 시간순 타임라인으로 남길 수 있습니다."
              action={
                !isComposing ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => setIsComposing(true)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>기록 시작</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="relative border-l-2 border-[var(--ct-border-hairline)] ml-3 md:ml-5 pl-6 md:pl-8 flex flex-col gap-5">
              {sortedItems.map((item) => {
                const moodObj = MOODS.find((m) => m.id === item.data?.mood) || MOODS[2];
                const weatherObj = WEATHER.find((w) => w.id === item.data?.weather) || WEATHER[0];
                const MoodIcon = moodObj.icon;
                const WeatherIcon = weatherObj.icon;
                const titleParts = (item.title || '').split(' ');

                return (
                  <div key={item.id} className="relative group">
                    {/* Timeline Node */}
                    <div
                      className="absolute -left-[33px] md:-left-[41px] top-4 w-4 h-4 rounded-full border-2 border-[var(--ct-bg-canvas)] flex items-center justify-center shadow-[var(--ct-shadow-xs)]"
                      style={{ backgroundColor: moodObj.bg }}
                    >
                      <div
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: moodObj.color }}
                      />
                    </div>

                    <SurfacePanel className="p-4 md:p-5 hover:border-[var(--ct-border-strong)] transition-colors flex flex-col md:flex-row gap-4 relative">
                      {/* Date & Metadata */}
                      <div className="md:w-32 shrink-0 flex flex-row md:flex-col items-center md:items-start justify-between md:justify-start md:border-r border-b md:border-b-0 border-[var(--ct-border-hairline)] md:pr-4 pb-2.5 md:pb-0">
                        <div className="flex md:flex-col items-baseline md:items-start gap-1.5 md:gap-0">
                          <div className="font-semibold text-[var(--ct-text-secondary)] text-ct-meta ct-tnum">
                            {titleParts.slice(0, 2).join(' ') || item.title}
                          </div>
                          {titleParts[2] && (
                            <div className="font-bold text-[var(--ct-accent)] text-ct-body">
                              {titleParts[2]}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 md:gap-0 md:flex-col md:items-start">
                          {item.data?.timestamp && (
                            <div className="flex items-center gap-1 text-ct-micro font-medium text-[var(--ct-text-muted)] md:mt-2.5 ct-tnum">
                              <Clock className="w-3 h-3" />
                              <span>{String(item.data.timestamp)}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-1.5 md:mt-2">
                            <div
                              className="p-1.5 rounded-full"
                              style={{ backgroundColor: moodObj.bg, color: moodObj.color }}
                            >
                              <MoodIcon className="w-3.5 h-3.5" />
                            </div>
                            <div className="p-1.5 rounded-full bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] border border-[var(--ct-border-hairline)]">
                              <WeatherIcon className="w-3.5 h-3.5" />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0 pt-0.5 pr-7">
                        <p className="text-[var(--ct-text-primary)] text-ct-body leading-relaxed whitespace-pre-wrap break-words">
                          {item.content}
                        </p>
                      </div>

                      {/* Delete Button */}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setDeletingItemId(item.id)}
                        className="absolute top-3 right-3 text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] md:opacity-0 group-hover:opacity-100 transition-opacity"
                        aria-label="기록 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </SurfacePanel>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmAlertDialog
        open={Boolean(deletingItemId)}
        onOpenChange={(open) => {
          if (!open) setDeletingItemId(null);
        }}
        title="저널 기록을 삭제할까요?"
        description="삭제된 기록은 복구할 수 없습니다."
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (activeTabId && deletingItemId) {
            void deleteItem(activeTabId, deletingItemId);
          }
          setDeletingItemId(null);
        }}
      />
    </div>
  );
}
