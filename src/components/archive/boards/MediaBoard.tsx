'use client'

import { useCallback, useState } from 'react';
import {
  Plus,
  Play,
  X,
  Clock,
  Tag as TagIcon,
  LayoutGrid,
  List as ListIcon,
  Link as LinkIcon,
  Edit2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { motion, AnimatePresence } from 'framer-motion';
import { FastAverageColor } from 'fast-average-color';
import { EmptyState, MacIcon, SurfacePanel } from '@/components/system';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

function extractYouTubeId(url: string): string | null {
  const ytRegExp =
    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/(?:shorts|live)\/)([^"&?\/\s]{11})/i;
  const match = url.match(ytRegExp);
  if (match && match[1].length === 11) {
    return match[1];
  }
  return null;
}

function extractMediaMetadata(url: string) {
  let thumbnail = '';
  const videoId = extractYouTubeId(url);
  if (videoId) {
    thumbnail = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
  }
  return { thumbnail, url };
}

function YouTubePlayer({ url }: { url: string }) {
  const videoId = extractYouTubeId(url);

  if (!videoId) {
    return (
      <div
        className="w-full h-full flex items-center justify-center text-ct-body text-[var(--ct-text-muted)]"
        style={{ backgroundColor: '#111318' }}
      >
        <p>유효하지 않은 YouTube URL입니다</p>
      </div>
    );
  }

  return (
    <iframe
      src={`https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`}
      className="absolute inset-0 w-full h-full"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowFullScreen
      style={{ border: 'none' }}
    />
  );
}

const EMPTY_ARRAY: BoardItem[] = [];

export function MediaBoard() {
  const { activeTabId, items: storeItems, updateItem, addItem, deleteItem } = useArchiveStore(
    useShallow((s) => ({
      activeTabId: s.activeTabId,
      items: s.items,
      updateItem: s.updateItem,
      addItem: s.addItem,
      deleteItem: s.deleteItem,
    })),
  );
  const items = activeTabId ? storeItems[activeTabId] || EMPTY_ARRAY : EMPTY_ARRAY;

  const [viewMode, setViewMode] = useState<'masonry' | 'list'>('masonry');
  const [isAdding, setIsAdding] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [activeMediaId, setActiveMediaId] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');

  const enrichDominantColor = useCallback(
    async (tabId: string, itemId: string, thumbnail: string, expectedUrl: string) => {
      try {
        const fac = new FastAverageColor();
        const color = await fac.getColorAsync(thumbnail, { crossOrigin: 'anonymous' });
        const latest = useArchiveStore.getState().items[tabId]?.find((i) => i.id === itemId);
        if (!latest || latest.data?.url !== expectedUrl) return;
        await updateItem(tabId, itemId, {
          data: { ...latest.data, color: color.hex },
        });
      } catch {
        // CORS 제한 시 기본 중립 색상 유지
      }
    },
    [updateItem],
  );

  const handleAddMedia = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTabId || !newUrl.trim()) return;

    const { thumbnail, url } = extractMediaMetadata(newUrl);
    const tabId = activeTabId;
    const itemId = crypto.randomUUID();

    void addItem(tabId, {
      id: itemId,
      title: newTitle.trim() || '새로운 미디어/링크',
      data: {
        url,
        thumbnail,
        color: '#18191c',
      },
    });

    setNewUrl('');
    setNewTitle('');
    setIsAdding(false);

    if (thumbnail) {
      void enrichDominantColor(tabId, itemId, thumbnail, url);
    }
  };

  const handleEditMedia = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTabId || !editingCardId || !editUrl.trim()) return;

    const { thumbnail, url } = extractMediaMetadata(editUrl);
    const tabId = activeTabId;
    const itemId = editingCardId;
    const existingItem = items.find((i) => i.id === itemId);
    const initialColor =
      existingItem?.data?.url === url && typeof existingItem.data?.color === 'string'
        ? existingItem.data.color
        : '#18191c';

    void updateItem(tabId, itemId, {
      title: editTitle.trim() || '새로운 미디어/링크',
      data: {
        ...existingItem?.data,
        url,
        thumbnail,
        color: initialColor,
      },
    });

    setEditingCardId(null);

    if (thumbnail && (existingItem?.data?.thumbnail !== thumbnail || initialColor === '#18191c')) {
      void enrichDominantColor(tabId, itemId, thumbnail, url);
    }
  };

  const activeMedia = items.find((i) => i.id === activeMediaId);

  return (
    <div className="w-full h-full bg-[var(--ct-bg-canvas)] p-4 md:p-8 overflow-y-auto hide-scrollbar relative">
      <div className="max-w-7xl mx-auto">
        {/* Header Actions */}
        <div className="flex items-center justify-between mb-6 pb-3 border-b border-[var(--ct-border-hairline)]">
          <div className="flex items-center gap-2.5">
            <MacIcon kind="board-media" size={26} />
            <div className="flex bg-[var(--ct-bg-subtle)] rounded-[var(--ct-radius-control)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('masonry')}
                className={cn(
                  'p-1.5 rounded-[5px] transition-colors',
                  viewMode === 'masonry'
                    ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                    : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                )}
                aria-label="그리드 보기"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={cn(
                  'p-1.5 rounded-[5px] transition-colors',
                  viewMode === 'list'
                    ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                    : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                )}
                aria-label="목록 보기"
              >
                <ListIcon className="w-4 h-4" />
              </button>
            </div>
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setIsAdding(true)}
            className="whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>미디어 추가</span>
          </Button>
        </div>

        {/* Add Media Form */}
        <AnimatePresence>
          {isAdding && (
            <motion.form
              initial={{ opacity: 0, y: -12, height: 0 }}
              animate={{ opacity: 1, y: 0, height: 'auto' }}
              exit={{ opacity: 0, y: -12, height: 0 }}
              onSubmit={handleAddMedia}
              className="mb-6 overflow-hidden"
            >
              <SurfacePanel className="p-4 md:p-5 bg-[var(--ct-bg-well)] flex flex-col md:flex-row gap-3 items-end">
                <div className="flex-1 w-full space-y-1.5">
                  <Label className="flex items-center gap-1.5 text-ct-control font-semibold">
                    <LinkIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                    <span>미디어 URL (유튜브, 비메오 등)</span>
                  </Label>
                  <Input
                    autoFocus
                    type="text"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
                <div className="flex-1 w-full space-y-1.5">
                  <Label className="text-ct-control font-semibold">제목 (선택)</Label>
                  <Input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="직접 입력하지 않으면 기본 제목으로 저장됩니다"
                  />
                </div>
                <div className="flex gap-2 w-full md:w-auto shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAdding(false)}
                    className="flex-1 md:flex-none whitespace-nowrap"
                  >
                    취소
                  </Button>
                  <Button
                    type="submit"
                    variant="default"
                    size="sm"
                    disabled={!newUrl.trim()}
                    className="flex-1 md:flex-none whitespace-nowrap"
                  >
                    저장
                  </Button>
                </div>
              </SurfacePanel>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Media Gallery */}
        {items.length === 0 && !isAdding ? (
          <EmptyState
            icon="sparkles"
            title="미디어 라이브러리가 비어 있습니다"
            description="유튜브 영상이나 참고 링크를 추가하고 타임스탬프와 함께 메모를 기록하세요."
            action={
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => setIsAdding(true)}
                className="whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>미디어 추가</span>
              </Button>
            }
          />
        ) : (
          <div
            className={
              viewMode === 'masonry'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
                : 'flex flex-col gap-3'
            }
          >
            {items.map((item) => {
              const thumbnailUrl = item.data?.thumbnail as string | undefined;
              const bgHex = (item.data?.color as string | undefined) || '#18191c';
              return (
                <motion.div
                  layoutId={`media-${item.id}`}
                  key={item.id}
                  className={cn(
                    'bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)] overflow-hidden group hover:border-[var(--ct-border-strong)] hover:shadow-[var(--ct-shadow-popover)] transition-all cursor-pointer',
                    viewMode === 'list' && 'flex',
                  )}
                  onClick={() => setActiveMediaId(item.id)}
                >
                  {/* Thumbnail */}
                  <div
                    className={cn(
                      'relative overflow-hidden',
                      viewMode === 'masonry' ? 'w-full aspect-video' : 'w-32 md:w-60 shrink-0 aspect-video',
                    )}
                    style={{ backgroundColor: bgHex }}
                  >
                    {thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbnailUrl}
                        alt={item.title}
                        className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                        onError={(e) => {
                          if (e.currentTarget.src.includes('maxresdefault.jpg')) {
                            e.currentTarget.src = thumbnailUrl.replace(
                              'maxresdefault.jpg',
                              'hqdefault.jpg',
                            );
                          }
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <LinkIcon className="w-9 h-9 text-[var(--ct-accent-fg)] opacity-45" />
                      </div>
                    )}
                    <div
                      className="absolute inset-0 flex items-center justify-center transition-colors"
                      style={{ backgroundColor: 'rgba(17, 19, 24, 0.22)' }}
                    >
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center border border-[var(--ct-border-strong)] transition-transform group-hover:scale-105"
                        style={{ backgroundColor: 'rgba(17, 19, 24, 0.65)' }}
                      >
                        <Play className="w-5 h-5 text-[var(--ct-accent-fg)] ml-0.5" />
                      </div>
                    </div>
                  </div>

                  {/* Info */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between overflow-hidden">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-[var(--ct-text-primary)] text-ct-body leading-snug line-clamp-2 min-w-0">
                          {item.title}
                        </h3>
                        <div className="flex gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingCardId(item.id);
                              setEditTitle(item.title);
                              setEditUrl(String(item.data?.url || ''));
                            }}
                            className="p-1 hover:bg-[var(--ct-bg-hover)] rounded-[var(--ct-radius-control)] text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                            aria-label="미디어 수정"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (activeTabId) void deleteItem(activeTabId, item.id);
                            }}
                            className="p-1 hover:bg-[var(--ct-danger-soft)] rounded-[var(--ct-radius-control)] text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                            aria-label="미디어 삭제"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {item.content && (
                        <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">
                          {item.content}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 mt-3 font-medium text-[var(--ct-text-muted)] ct-tnum">
                      <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                      </Badge>
                      {item.tags && item.tags.length > 0 && (
                        <Badge variant="accent" className="whitespace-nowrap shrink-0">
                          <TagIcon className="w-3 h-3" />
                          <span>{item.tags.length}</span>
                        </Badge>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Viewer Modal */}
      <AnimatePresence>
        {activeMedia && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-8">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm"
              onClick={() => setActiveMediaId(null)}
            />
            <motion.div
              layoutId={`media-${activeMedia.id}`}
              className="relative w-full max-w-6xl bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-strong)] rounded-[var(--ct-radius-panel)] shadow-[var(--ct-shadow-modal)] overflow-hidden flex flex-col md:flex-row max-h-[85dvh] md:max-h-[90vh]"
            >
              <div
                className="w-full md:w-2/3 relative flex flex-col justify-center min-h-[30vh]"
                style={{ backgroundColor: '#111318' }}
              >
                <button
                  type="button"
                  onClick={() => setActiveMediaId(null)}
                  className="absolute top-3 right-3 z-50 w-9 h-9 rounded-full text-[var(--ct-accent-fg)] flex items-center justify-center md:hidden"
                  style={{ backgroundColor: 'rgba(17, 19, 24, 0.7)' }}
                  aria-label="닫기"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="w-full aspect-video relative" style={{ backgroundColor: '#111318' }}>
                  <YouTubePlayer url={String(activeMedia.data?.url || '')} />
                </div>
              </div>

              <div className="w-full md:w-1/3 bg-[var(--ct-bg-canvas)] flex flex-col h-[50vh] md:h-auto border-t md:border-t-0 md:border-l border-[var(--ct-border-hairline)]">
                <div
                  className="p-4 border-b border-[var(--ct-border-hairline)] flex items-center justify-between bg-[var(--ct-bg-well)] gap-2"
                  style={{
                    borderTop: `3px solid ${(activeMedia.data?.color as string | undefined) || 'var(--ct-accent)'}`,
                  }}
                >
                  <Input
                    type="text"
                    value={activeMedia.title}
                    onChange={(e) =>
                      activeTabId &&
                      void updateItem(activeTabId, activeMedia.id, { title: e.target.value })
                    }
                    className="font-display font-bold text-ct-panel bg-transparent border-transparent px-0 focus-visible:px-2"
                    placeholder="제목 없는 미디어"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setActiveMediaId(null)}
                    className="hidden md:inline-flex shrink-0"
                    aria-label="닫기"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                <div className="p-4 flex-1 flex flex-col gap-3 overflow-y-auto hide-scrollbar">
                  <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-control flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                    <span>타임스탬프 메모</span>
                  </h4>
                  <p className="text-ct-meta text-[var(--ct-text-muted)]">
                    영상 시청 중 인상 깊은 순간의 시간(예: 1:23)과 함께 기록을 남기세요.
                  </p>

                  <Textarea
                    value={activeMedia.content || ''}
                    onChange={(e) =>
                      activeTabId &&
                      void updateItem(activeTabId, activeMedia.id, { content: e.target.value })
                    }
                    placeholder="[12:34] 핵심 인사이트 메모..."
                    className="flex-1 bg-[var(--ct-bg-well)] resize-none leading-relaxed"
                  />

                  <div className="mt-auto pt-3 border-t border-[var(--ct-border-hairline)] space-y-1.5">
                    <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)] flex items-center gap-1.5">
                      <TagIcon className="w-3.5 h-3.5" />
                      <span>태그 (쉼표로 구분)</span>
                    </Label>
                    <Input
                      type="text"
                      value={activeMedia.tags?.join(', ') || ''}
                      onChange={(e) =>
                        activeTabId &&
                        void updateItem(activeTabId, activeMedia.id, {
                          tags: e.target.value
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="디자인, 영감, 튜토리얼..."
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Media Dialog */}
      <Dialog
        open={Boolean(editingCardId)}
        onOpenChange={(open) => {
          if (!open) setEditingCardId(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>미디어 수정</DialogTitle>
            <DialogDescription>미디어 링크와 제목을 수정합니다.</DialogDescription>
          </DialogHeader>
          <form id="media-edit-form" onSubmit={handleEditMedia} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-media-url" className="text-ct-control font-semibold">
                미디어 URL
              </Label>
              <Input
                id="edit-media-url"
                autoFocus
                type="text"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-media-title" className="text-ct-control font-semibold">
                제목
              </Label>
              <Input
                id="edit-media-title"
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingCardId(null)}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
            <Button
              type="submit"
              form="media-edit-form"
              variant="default"
              size="sm"
              disabled={!editUrl.trim()}
              className="whitespace-nowrap shrink-0"
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
