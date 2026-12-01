import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Image as ImageIcon, Upload, Trash2, GripHorizontal, Loader2 } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { ConfirmAlertDialog } from '@/components/system';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Supabase 파일 업로드 헬퍼
const uploadImageToSupabase = async (file: File): Promise<{ url: string; path: string } | null> => {
  if (!file.type.startsWith('image/')) return null;
  const supabase = createClient();
  const fileExt = file.name.split('.').pop() || 'png';
  const fileName = `doc_${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;
  const filePath = `doc_images/${fileName}`;

  try {
    const { error } = await supabase.storage.from('archive_media').upload(filePath, file);
    if (error) {
      console.error('Error uploading image:', error);
      return null;
    }
    const { data } = supabase.storage.from('archive_media').getPublicUrl(filePath);
    return { url: data.publicUrl, path: filePath };
  } catch (error) {
    // 오프라인 등으로 업로드 자체가 거부되어도 호출부가 스피너를 정리할 수 있게 null로 돌려준다.
    console.error('Error uploading image:', error);
    return null;
  }
};

const ImageComponent = (props: ReactNodeViewProps) => {
  const src = String(props.node.attrs.src || '');
  const path = String(props.node.attrs.path || '');
  const width = (props.node.attrs.width as number | null) ?? null;
  const height = (props.node.attrs.height as number | null) ?? null;
  const align = String(props.node.attrs.align || 'center');

  const [inputUrl, setInputUrl] = useState(src);
  const [isEditing, setIsEditing] = useState(!src);
  const [isUploading, setIsUploading] = useState(false);
  // 크기 조절 중 노드가 사라지면(탭 전환·삭제) document 리스너가 남지 않도록 해제 함수를 보관한다.
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { resizeCleanupRef.current?.(); }, []);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 리사이즈 관련 상태 (드래그 중에만 임시 크기 보관)
  const imageRef = useRef<HTMLImageElement>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [resizeDimensions, setResizeDimensions] = useState<{ width: number; height: number } | null>(null);

  const displayWidth = resizeDimensions?.width ?? width;
  const displayHeight = resizeDimensions?.height ?? height;

  const handleSaveUrl = () => {
    if (inputUrl.trim()) {
      props.updateAttributes({ src: inputUrl.trim() });
      setIsEditing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const result = await uploadImageToSupabase(file);
      if (result) {
        props.updateAttributes({ src: result.url, path: result.path });
        setIsEditing(false);
      } else {
        toast.error('이미지를 올리지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
      }
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleConfirmDelete = async () => {
    if (path) {
      const supabase = createClient();
      supabase.storage.from('archive_media').remove([path]).catch(console.error);
    }
    props.deleteNode();
    setIsDeleteDialogOpen(false);
  };

  // 8방향 리사이즈 핸들러
  const handlePointerDown = (e: React.PointerEvent, direction: string) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);

    const startX = e.clientX;
    const startY = e.clientY;

    const startWidth = imageRef.current?.offsetWidth || displayWidth || 500;
    const startHeight = imageRef.current?.offsetHeight || displayHeight || 300;
    const aspectRatio = startWidth / startHeight;

    let latestWidth = startWidth;
    let latestHeight = startHeight;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      let deltaX = moveEvent.clientX - startX;
      let deltaY = moveEvent.clientY - startY;

      if (direction.includes('w')) deltaX = -deltaX;
      if (direction.includes('n')) deltaY = -deltaY;

      let newWidth = startWidth;
      let newHeight = startHeight;

      const isCenterAlign = align === 'center';

      if (direction.includes('e') || direction.includes('w')) {
        const scaleFactorX = isCenterAlign && direction.length === 1 ? 2 : 1;
        newWidth = Math.max(50, startWidth + deltaX * scaleFactorX);
      }

      if (direction.includes('n') || direction.includes('s')) {
        newHeight = Math.max(50, startHeight + deltaY);
      }

      if (moveEvent.shiftKey) {
        if (direction.length === 2) {
          if (Math.abs(deltaX) > Math.abs(deltaY)) {
            newHeight = newWidth / aspectRatio;
          } else {
            newWidth = newHeight * aspectRatio;
          }
        } else if (direction.includes('e') || direction.includes('w')) {
          newHeight = newWidth / aspectRatio;
        } else {
          newWidth = newHeight * aspectRatio;
        }
      }

      latestWidth =
        direction.includes('e') || direction.includes('w') || direction.length === 2 ? newWidth : startWidth;
      latestHeight =
        direction.includes('n') || direction.includes('s') || direction.length === 2 ? newHeight : startHeight;

      setResizeDimensions({ width: latestWidth, height: latestHeight });
    };

    const removeListeners = () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      if (resizeCleanupRef.current === removeListeners) resizeCleanupRef.current = null;
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      removeListeners();
      // 최종 크기 저장
      if (imageRef.current) {
        props.updateAttributes({
          width: imageRef.current.offsetWidth || latestWidth,
          height: imageRef.current.offsetHeight || latestHeight,
        });
      }
      setResizeDimensions(null);
    };

    resizeCleanupRef.current?.();
    resizeCleanupRef.current = removeListeners;
    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
  };

  return (
    <NodeViewWrapper
      className={cn('my-6 flex flex-col group relative', props.selected && 'ProseMirror-selectednode')}
      data-type="custom-image"
      style={{ alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' }}
    >
      {isEditing ? (
        <div className="flex flex-col md:flex-row gap-2.5 p-3 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] max-w-xl w-full">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <ImageIcon className="w-4 h-4 text-[var(--ct-text-muted)] shrink-0" />
            <Input
              autoFocus
              type="url"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveUrl();
              }}
              placeholder="이미지 URL 붙여넣기..."
              className="flex-1 min-w-0"
            />
            <Button
              type="button"
              size="sm"
              variant="accent"
              onPointerDown={(e) => {
                e.preventDefault();
                handleSaveUrl();
              }}
              className="whitespace-nowrap shrink-0"
            >
              저장
            </Button>
          </div>

          <div className="hidden md:block w-px h-6 bg-[var(--ct-border-hairline)] self-center shrink-0" />

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept="image/*"
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onPointerDown={(e) => {
                e.preventDefault();
                fileInputRef.current?.click();
              }}
              disabled={isUploading}
              className="whitespace-nowrap shrink-0"
            >
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{isUploading ? '업로드 중...' : '파일 업로드'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onPointerDown={(e) => {
                e.preventDefault();
                props.deleteNode();
              }}
              className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] shrink-0"
              aria-label="이미지 삭제"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        </div>
      ) : (
        <div
          className="relative inline-block max-w-full"
          style={{ width: displayWidth || 'auto', height: displayHeight || 'auto' }}
        >
          {/* 드래그 핸들 (위쪽 중앙) */}
          <div
            className="absolute -top-4 left-1/2 -translate-x-1/2 p-1.5 bg-[var(--ct-bg-elevated)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] shadow-[var(--ct-shadow-xs)] opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing z-20 pointer-events-auto"
            contentEditable={false}
            data-drag-handle
          >
            <GripHorizontal className="w-4 h-4 text-[var(--ct-text-muted)]" />
          </div>

          <div
            className={cn(
              'relative rounded-[var(--ct-radius-card)] overflow-hidden border-2 transition-colors w-full h-full',
              props.selected
                ? 'border-[var(--ct-accent)] ring-4 ring-[var(--ct-accent-soft)]'
                : 'border-transparent hover:border-[var(--ct-border-strong)]',
            )}
            contentEditable={false}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imageRef}
              src={src}
              alt="문서 이미지"
              className="object-fill pointer-events-none select-none"
              style={{ display: 'block', width: '100%', height: '100%' }}
            />

            {/* 호버 시 오버레이 메뉴 */}
            <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-20">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setInputUrl(src);
                  setIsEditing(true);
                }}
                className="shadow-[var(--ct-shadow-xs)] pointer-events-auto whitespace-nowrap shrink-0"
                title="이미지 수정"
              >
                수정
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDeleteDialogOpen(true);
                }}
                className="shadow-[var(--ct-shadow-xs)] text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] pointer-events-auto shrink-0"
                title="이미지 삭제"
                aria-label="이미지 삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>

            {/* 8방향 리사이즈 핸들 */}
            {(props.selected || isResizing) && (
              <>
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'nw')}
                  className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-full cursor-nwse-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'ne')}
                  className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-full cursor-nesw-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'sw')}
                  className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-full cursor-nesw-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'se')}
                  className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-full cursor-nwse-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />

                <div
                  onPointerDown={(e) => handlePointerDown(e, 'n')}
                  className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-4 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-sm cursor-ns-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 's')}
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-4 h-3 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-sm cursor-ns-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'w')}
                  className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-3 h-4 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-sm cursor-ew-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'e')}
                  className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-4 bg-[var(--ct-accent)] border border-[var(--ct-bg-canvas)] rounded-sm cursor-ew-resize z-30 opacity-85 hover:opacity-100 shadow-[var(--ct-shadow-xs)] pointer-events-auto"
                />
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmAlertDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        title="이미지를 삭제할까요?"
        description="문서에서 이 이미지를 제거합니다."
        confirmLabel="삭제"
        destructive
        onConfirm={handleConfirmDelete}
      />
    </NodeViewWrapper>
  );
};

export const CustomImage = Node.create({
  name: 'customImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '' },
      path: { default: '' },
      width: { default: null },
      height: { default: null },
      align: { default: 'center' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="custom-image"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'custom-image', class: 'custom-image' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageComponent);
  },

  addCommands() {
    return {
      setCustomImage:
        (options?: { src: string; path?: string }) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: options || { src: '' },
          });
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('imagePasteDropHandler'),
        props: {
          handlePaste: (view, event) => {
            const items = Array.from(event.clipboardData?.items || []);
            const imageItems = items.filter((item) => item.type.indexOf('image') === 0);

            if (imageItems.length === 0) return false;

            event.preventDefault();

            imageItems.forEach(async (item) => {
              const file = item.getAsFile();
              if (file) {
                const result = await uploadImageToSupabase(file);
                if (result) {
                  const { schema } = view.state;
                  const node = schema.nodes.customImage.create({ src: result.url, path: result.path });
                  const transaction = view.state.tr.replaceSelectionWith(node);
                  view.dispatch(transaction);
                }
              }
            });
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            if (moved) return false;

            const files = Array.from(event.dataTransfer?.files || []);
            const imageFiles = files.filter((file) => file.type.indexOf('image') === 0);

            if (imageFiles.length === 0) return false;

            event.preventDefault();

            const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!coordinates) return false;

            imageFiles.forEach(async (file) => {
              const result = await uploadImageToSupabase(file);
              if (result) {
                const { schema } = view.state;
                const node = schema.nodes.customImage.create({ src: result.url, path: result.path });
                const transaction = view.state.tr.insert(coordinates.pos, node);
                view.dispatch(transaction);
              }
            });
            return true;
          },
        },
      }),
    ];
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    customImage: {
      setCustomImage: (options?: { src: string; path?: string }) => ReturnType;
    };
  }
}
