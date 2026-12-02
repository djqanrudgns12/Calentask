'use client'

import { useState, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  X,
  Maximize2,
  Trash2,
  Heart,
  Search,
  Download,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { motion, AnimatePresence } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { ConfirmAlertDialog, EmptyState, SurfacePanel } from '@/components/system';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const EMPTY_ARRAY: BoardItem[] = [];
const noopSubscribe = () => () => {};

export function MasonryBoard() {
  const activeTabId = useArchiveStore(state => state.activeTabId);
  const items = useArchiveStore(state => (state.activeTabId ? (state.items[state.activeTabId] || EMPTY_ARRAY) : EMPTY_ARRAY));
  const updateItem = useArchiveStore(state => state.updateItem);
  const addItem = useArchiveStore(state => state.addItem);
  const deleteItem = useArchiveStore(state => state.deleteItem);

  const [isUploading, setIsUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scale, setScale] = useState(1);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const activeImage = items.find((i) => i.id === activeImageId);

  const processFiles = async (files: FileList | null) => {
    if (!files || !activeTabId) return;
    const targetTabId = activeTabId;
    setIsUploading(true);
    let failedCount = 0;

    // 업로드 중 예외가 나도 오버레이가 남지 않게 finally에서 항상 정리하고, 실패는 알린다.
    try {
      const supabase = createClient();

      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;

        try {
          const fileExt = file.name.split('.').pop();
          const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;
          const filePath = `${targetTabId}/${fileName}`;

          const { error } = await supabase.storage
            .from('archive_media')
            .upload(filePath, file);

          if (error) {
            console.error('Error uploading image:', error);
            failedCount += 1;
            continue;
          }

          const { data: { publicUrl } } = supabase.storage
            .from('archive_media')
            .getPublicUrl(filePath);

          void addItem(targetTabId, {
            title: file.name.split('.')[0],
            data: {
              image: publicUrl,
              likes: 0,
              originalName: file.name
            }
          });
        } catch (error) {
          console.error('Error uploading image:', error);
          failedCount += 1;
        }
      }
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setIsUploading(false);
      if (failedCount > 0) toast.error(`이미지 ${failedCount}개를 올리지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.`);
    }
  };

  const handleDownload = async (imageUrl: string, fileName: string) => {
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName || 'download';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error downloading image:', error);
      toast.error('이미지를 내려받지 못했습니다.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    void processFiles(e.target.files);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsUploading(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsUploading(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsUploading(false);
    void processFiles(e.dataTransfer.files);
  };

  const handleLike = (e: React.MouseEvent, id: string, currentLikes = 0) => {
    e.stopPropagation();
    if (!activeTabId) return;
    const target = items.find((i) => i.id === id);
    void updateItem(activeTabId, id, { data: { ...target?.data, likes: currentLikes + 1 } });
  };

  const filteredItems = items.filter((item) =>
    item.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div
      className="w-full h-full bg-[var(--ct-bg-canvas)] p-4 md:p-8 overflow-y-auto hide-scrollbar relative pb-24 md:pb-8"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="max-w-7xl mx-auto">
        {/* Header Actions */}
        <div className="flex items-center justify-between gap-3 mb-6 sticky top-0 z-10 bg-[var(--ct-bg-canvas)]/95 backdrop-blur-sm py-2.5 border-b border-[var(--ct-border-hairline)]">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="이미지 검색..."
              className="pl-9 h-8"
            />
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="hidden md:inline-flex whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>업로드</span>
          </Button>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            multiple
            accept="image/*"
            className="hidden"
          />
        </div>

        {/* Mobile Upload FAB */}
        <Button
          type="button"
          variant="default"
          size="icon-lg"
          onClick={() => fileInputRef.current?.click()}
          className="md:hidden fixed bottom-24 right-5 rounded-full shadow-[var(--ct-shadow-modal)] z-40"
          aria-label="이미지 업로드"
        >
          <Upload className="w-5 h-5" />
        </Button>

        {/* Drag Drop Overlay */}
        <AnimatePresence>
          {isUploading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 bg-[var(--ct-accent-soft)] backdrop-blur-sm flex items-center justify-center rounded-[var(--ct-radius-panel)] border-2 border-dashed border-[var(--ct-accent)] m-4"
            >
              <SurfacePanel className="p-7 shadow-[var(--ct-shadow-modal)] flex flex-col items-center gap-2">
                <Upload className="w-8 h-8 text-[var(--ct-accent)]" />
                <h3 className="text-ct-panel font-bold text-[var(--ct-text-primary)]">
                  이미지를 이곳에 드롭하세요
                </h3>
              </SurfacePanel>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Masonry Grid */}
        {items.length === 0 ? (
          <EmptyState
            icon="grid"
            title="영감을 업로드하세요"
            description="이미지 파일을 드래그 앤 드롭하거나 업로드 버튼을 눌러 비주얼 보드를 채워보세요."
            action={
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>이미지 선택</span>
              </Button>
            }
          />
        ) : (
          <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 gap-4 space-y-4">
            {filteredItems.map((item) => (
              <motion.div
                layout
                key={item.id}
                className="relative break-inside-avoid group cursor-zoom-in bg-[var(--ct-bg-canvas)] p-1.5 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)] hover:border-[var(--ct-border-strong)] hover:shadow-[var(--ct-shadow-popover)] transition-all"
                onClick={() => setActiveImageId(item.id)}
              >
                <div className="relative rounded-[var(--ct-radius-control)] overflow-hidden bg-[var(--ct-bg-well)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={(item.data?.image as string | undefined) || undefined}
                    alt={item.title}
                    className="w-full h-auto object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    loading="lazy"
                  />

                  <div
                    className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-3"
                    style={{ backgroundColor: 'rgba(17, 19, 24, 0.44)' }}
                  >
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={(e) => handleLike(e, item.id, Number(item.data?.likes) || 0)}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ct-accent-fg)] transition-colors hover:bg-[var(--ct-danger)]"
                        style={{ backgroundColor: 'rgba(17, 19, 24, 0.55)' }}
                        aria-label="좋아요"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${Number(item.data?.likes) > 0 ? 'fill-current' : ''}`}
                        />
                      </button>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <h4 className="text-[var(--ct-accent-fg)] font-semibold truncate text-ct-control">
                        {item.title}
                      </h4>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingItemId(item.id);
                        }}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ct-accent-fg)] hover:bg-[var(--ct-danger)] transition-colors shrink-0"
                        style={{ backgroundColor: 'rgba(17, 19, 24, 0.55)' }}
                        aria-label="이미지 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {mounted &&
        createPortal(
          <>
            <AnimatePresence>
              {activeImage && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm cursor-zoom-out"
                    onClick={() => {
                      setActiveImageId(null);
                      setIsFullscreen(false);
                      setScale(1);
                    }}
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    className="relative z-10 w-full max-w-5xl max-h-[90vh] flex flex-col md:flex-row bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-strong)] rounded-[var(--ct-radius-panel)] overflow-hidden shadow-[var(--ct-shadow-modal)]"
                  >
                    <div className="w-full md:w-2/3 bg-[var(--ct-bg-well)] flex items-center justify-center relative overflow-hidden group">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={(activeImage.data?.image as string | undefined) || undefined}
                        alt={activeImage.title}
                        className="max-w-full max-h-[70vh] md:max-h-[90vh] object-contain"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsFullscreen(true);
                        }}
                        className="absolute top-3 right-3 p-2 rounded-full text-[var(--ct-accent-fg)] opacity-0 group-hover:opacity-100 transition-opacity"
                        style={{ backgroundColor: 'rgba(17, 19, 24, 0.65)' }}
                        aria-label="전체 화면"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="w-full md:w-1/3 bg-[var(--ct-bg-canvas)] p-5 md:p-6 flex flex-col border-t md:border-t-0 md:border-l border-[var(--ct-border-hairline)]">
                      <div className="flex justify-between items-start gap-2 mb-4">
                        <Input
                          type="text"
                          value={activeImage.title}
                          onChange={(e) =>
                            activeTabId &&
                            void updateItem(activeTabId, activeImage.id, { title: e.target.value })
                          }
                          className="font-display font-bold text-ct-toolbar border-transparent bg-transparent px-0 focus-visible:px-2"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => {
                            setActiveImageId(null);
                            setIsFullscreen(false);
                            setScale(1);
                          }}
                          className="shrink-0"
                          aria-label="닫기"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>

                      <div className="flex-1">
                        <label className="text-ct-control font-semibold text-[var(--ct-text-secondary)] block mb-1.5">
                          상세 설명
                        </label>
                        <Textarea
                          value={activeImage.content || ''}
                          onChange={(e) =>
                            activeTabId &&
                            void updateItem(activeTabId, activeImage.id, { content: e.target.value })
                          }
                          placeholder="이 이미지에 대한 생각이나 영감을 적어보세요..."
                          className="h-32 bg-[var(--ct-bg-well)] resize-none"
                        />
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-[var(--ct-border-hairline)] pt-4">
                        <div className="flex items-center gap-1.5 text-[var(--ct-text-secondary)] font-semibold text-ct-control ct-tnum">
                          <Heart className="w-4 h-4 text-[var(--ct-danger)] fill-current" />
                          <span>{Number(activeImage.data?.likes) || 0}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() =>
                              void handleDownload(
                                String(activeImage.data?.image || ''),
                                String(activeImage.data?.originalName || activeImage.title),
                              )
                            }
                            title="다운로드"
                            aria-label="다운로드"
                          >
                            <Download className="w-4 h-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() => setDeletingItemId(activeImage.id)}
                            className="text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                            title="삭제"
                            aria-label="삭제"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {isFullscreen && activeImage && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden"
                  style={{ backgroundColor: 'rgba(17, 19, 24, 0.94)' }}
                >
                  <div
                    className="absolute top-5 right-5 flex items-center gap-1.5 z-10 p-1.5 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-strong)]"
                    style={{ backgroundColor: 'rgba(20, 21, 23, 0.85)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setScale((s) => Math.max(0.1, s - 0.2))}
                      className="p-2 rounded-[var(--ct-radius-control)] text-[var(--ct-accent-fg)] hover:opacity-80 transition-opacity"
                      title="축소"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setScale((s) => s + 0.2)}
                      className="p-2 rounded-[var(--ct-radius-control)] text-[var(--ct-accent-fg)] hover:opacity-80 transition-opacity"
                      title="확대"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <div className="w-px h-5 bg-[var(--ct-border-strong)] mx-0.5" />
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownload(
                          String(activeImage.data?.image || ''),
                          String(activeImage.data?.originalName || activeImage.title),
                        )
                      }
                      className="p-2 rounded-[var(--ct-radius-control)] text-[var(--ct-accent-fg)] hover:opacity-80 transition-opacity"
                      title="원본 다운로드"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsFullscreen(false);
                        setScale(1);
                      }}
                      className="p-2 rounded-[var(--ct-radius-control)] bg-[var(--ct-danger)] text-[var(--ct-accent-fg)] hover:opacity-90 transition-opacity"
                      title="닫기"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div
                    className="w-full h-full flex items-center justify-center cursor-move"
                    onWheel={(e) => {
                      if (e.deltaY > 0) setScale((s) => Math.max(0.1, s - 0.1));
                      else setScale((s) => s + 0.1);
                    }}
                  >
                    <motion.img
                      src={(activeImage.data?.image as string | undefined) || undefined}
                      alt={activeImage.title}
                      drag
                      dragConstraints={{ left: -2000, right: 2000, top: -2000, bottom: 2000 }}
                      dragElastic={0.1}
                      animate={{ scale }}
                      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                      className="max-w-none max-h-none select-none"
                      style={{
                        maxWidth: '100vw',
                        maxHeight: '100vh',
                        objectFit: 'contain',
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>,
          document.body,
        )}

      <ConfirmAlertDialog
        open={Boolean(deletingItemId)}
        onOpenChange={(open) => {
          if (!open) setDeletingItemId(null);
        }}
        title="이미지를 삭제할까요?"
        description="갤러리 보드에서 이 이미지를 삭제합니다."
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (activeTabId && deletingItemId) {
            void deleteItem(activeTabId, deletingItemId);
            if (activeImageId === deletingItemId) {
              setActiveImageId(null);
              setIsFullscreen(false);
            }
          }
          setDeletingItemId(null);
        }}
      />
    </div>
  );
}
