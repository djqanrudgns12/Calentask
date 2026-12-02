'use client'

import './DocumentBoardFonts.css';
import { useEffect, useState, useRef, useCallback, useSyncExternalStore } from 'react';
import { loadDocumentFonts } from '@/lib/documentFonts';
import {
  FileText,
  AlignLeft,
  Bold,
  Italic,
  Type,
  Plus,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Trash2,
  Palette,
  Highlighter,
  AlignCenter,
  AlignRight,
  Table as TableIcon,
  SquareCheckBig,
  Minus,
  Lightbulb,
  ChevronRight,
  Bookmark as BookmarkIcon,
  ImageIcon,
  Film as YoutubeIcon,
  Code,
  Wand2,
  Underline as UnderlineIcon,
  Strikethrough,
  Link as LinkIcon,
  Smile,
  Download,
  Sigma,
  Undo,
  Redo,
  ZoomIn,
  ZoomOut,
  Maximize,
  Minimize2,
  ChevronDown,
  Check,
  PanelTopOpen,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore, type BoardItem, type EditorViewMode } from '@/store/useArchiveStore';
import { useHotkeys } from 'react-hotkeys-hook';
import { useEditor, EditorContent, type Editor, type JSONContent } from '@tiptap/react';
import { FloatingMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import BulletList from '@tiptap/extension-bullet-list';
import OrderedList from '@tiptap/extension-ordered-list';
import Underline from '@tiptap/extension-underline';
import Strike from '@tiptap/extension-strike';
import FontFamily from '@tiptap/extension-font-family';
import Link from '@tiptap/extension-link';
import EmojiPicker, { type EmojiClickData } from 'emoji-picker-react';
import { CustomTableCell } from './extensions/CustomTableCell';
import { CustomImage } from './extensions/ImageExtension';
import { CustomYoutube } from './extensions/YoutubeExtension';
import { Callout } from './extensions/CalloutExtension';
import { Toggle } from './extensions/ToggleExtension';
import { Bookmark } from './extensions/BookmarkExtension';
import { FontSize } from './extensions/FontSizeExtension';
import { CustomMath } from './extensions/MathExtension';
import { SlashGuideModal } from '../SlashGuideModal';
import { exportToWord } from '@/lib/exportUtils';
import { cn } from '@/lib/utils';
import { ConfirmAlertDialog } from '@/components/system';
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  DOCUMENT_FONT_FAMILIES,
  DOCUMENT_FONT_SIZES,
  DOCUMENT_HIGHLIGHT_COLORS,
  DOCUMENT_PAPER_PRESETS,
  DOCUMENT_SLASH_SWATCHES,
  DOCUMENT_TEXT_COLORS,
  type DocumentPaperPreset,
} from './documentPaperPresets';

const CustomBulletList = BulletList.extend({
  addInputRules() {
    return [];
  },
});

const CustomOrderedList = OrderedList.extend({
  addInputRules() {
    return [];
  },
});

const EMPTY_ARRAY: BoardItem[] = [];

function subscribeMobile(cb: () => void) {
  if (typeof window === 'undefined') return () => {};
  const mq = window.matchMedia('(max-width: 767px)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getIsMobileSnapshot() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768;
}

export function DocumentBoard() {
  useEffect(() => {
    loadDocumentFonts();
  }, []);

  const {
    activeTabId,
    tabs,
    items: storeItems,
    updateItem,
    addItem,
    updateTab,
    deleteTab,
    tabViewModes,
    setTabViewMode,
    focusModeTabId,
    setFocusMode,
  } = useArchiveStore(
    useShallow((s) => ({
      activeTabId: s.activeTabId,
      tabs: s.tabs,
      items: s.items,
      updateItem: s.updateItem,
      addItem: s.addItem,
      updateTab: s.updateTab,
      deleteTab: s.deleteTab,
      tabViewModes: s.tabViewModes,
      setTabViewMode: s.setTabViewMode,
      focusModeTabId: s.focusModeTabId,
      setFocusMode: s.setFocusMode,
    })),
  );

  const currentTab = tabs.find((t) => t.id === activeTabId);
  const items = activeTabId ? storeItems[activeTabId] || EMPTY_ARRAY : EMPTY_ARRAY;

  const viewMode: EditorViewMode = (activeTabId ? tabViewModes[activeTabId] : undefined) || 'page';
  const isWideView = viewMode === 'wide';
  const isFocusMode = focusModeTabId === activeTabId;
  const isMobile = useSyncExternalStore(subscribeMobile, getIsMobileSnapshot, () => false);

  const [showFocusToolbar, setShowFocusToolbar] = useState(false);
  const focusToolbarTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initRef = useRef<string | null>(null);

  const docItem = items[0];
  const latestDocItem = useRef<BoardItem | undefined>(docItem);
  const latestActiveTabId = useRef<string | null>(activeTabId);

  useEffect(() => {
    latestDocItem.current = docItem;
  }, [docItem]);

  useEffect(() => {
    if (currentTab?.board_type !== 'list') return;
    latestActiveTabId.current = activeTabId;
  }, [activeTabId, currentTab?.board_type]);

  const isPrefetched = useArchiveStore((s) => s.isPrefetched);

  useEffect(() => {
    if (currentTab?.board_type !== 'list') return;
    if (!isPrefetched) return;

    const storeItemsDict = useArchiveStore.getState().items;
    const existingItems = storeItemsDict[activeTabId || ''];

    if (
      activeTabId &&
      existingItems !== undefined &&
      existingItems.length === 0 &&
      initRef.current !== activeTabId
    ) {
      initRef.current = activeTabId;
      void addItem(activeTabId, { title: currentTab?.name || '새 문서', content: '' });
    }
  }, [activeTabId, items.length, addItem, currentTab?.name, currentTab?.board_type, isPrefetched]);

  const [titleDraft, setTitleDraft] = useState<{ docId: string; value: string } | null>(null);
  const localTitle =
    docItem && titleDraft?.docId === docItem.id
      ? titleDraft.value
      : docItem?.title || currentTab?.name || '';

  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [isDeleteDocOpen, setIsDeleteDocOpen] = useState(false);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [activeRibbonTab, setActiveRibbonTab] = useState<'home' | 'insert' | 'view'>('home');
  const [zoom, setZoom] = useState(100);

  useHotkeys(
    'mod+shift+f',
    (e) => {
      e.preventDefault();
      if (activeTabId) setFocusMode(isFocusMode ? null : activeTabId);
    },
    { enableOnFormTags: true },
    [activeTabId, isFocusMode],
  );

  useHotkeys(
    'escape',
    () => {
      if (isFocusMode) setFocusMode(null);
    },
    { enableOnFormTags: true },
    [isFocusMode],
  );

  const [showFontFamily, setShowFontFamily] = useState(false);
  const [showFontSize, setShowFontSize] = useState(false);
  const [showTextColor, setShowTextColor] = useState(false);
  const [showHighlightColor, setShowHighlightColor] = useState(false);
  const [showInsertMenu, setShowInsertMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const [focusDropdown, setFocusDropdown] = useState<'text' | 'paragraph' | 'insert' | null>(null);
  const [focusFontFamily, setFocusFontFamily] = useState(false);
  const [focusFontSize, setFocusFontSize] = useState(false);
  const [focusEmojiPicker, setFocusEmojiPicker] = useState(false);

  const handleFocusToolbarEnter = useCallback(() => {
    if (focusToolbarTimeout.current) clearTimeout(focusToolbarTimeout.current);
    focusToolbarTimeout.current = setTimeout(() => setShowFocusToolbar(true), 200);
  }, []);

  const handleFocusToolbarLeave = useCallback(() => {
    if (focusToolbarTimeout.current) clearTimeout(focusToolbarTimeout.current);
    focusToolbarTimeout.current = setTimeout(() => {
      setShowFocusToolbar(false);
      setFocusDropdown(null);
      setFocusFontFamily(false);
      setFocusFontSize(false);
      setFocusEmojiPicker(false);
    }, 500);
  }, []);

  const [pageCount, setPageCount] = useState(1);
  const pageContainerRef = useRef<HTMLDivElement>(null);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeTabId || !docItem) return;
    const newTitle = e.target.value;
    setTitleDraft({ docId: docItem.id, value: newTitle });
    void updateItem(activeTabId, docItem.id, { title: newTitle });
    void updateTab(activeTabId, { name: newTitle });
  };

  useEffect(() => {
    if (activeTabId && docItem && currentTab?.name && currentTab.name !== docItem.title) {
      void updateItem(activeTabId, docItem.id, { title: currentTab.name });
    }
  }, [activeTabId, docItem, currentTab?.name, updateItem]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const zoomChange =
          Math.abs(e.deltaY) >= 50 ? -Math.sign(e.deltaY) * 10 : -e.deltaY * 0.5;
        setZoom((z) => Math.min(200, Math.max(50, Math.round(z + zoomChange))));
      }
    };

    let initialPinchDistance: number | null = null;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        initialPinchDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialPinchDistance !== null) {
        if (e.cancelable) e.preventDefault();
        const currentDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        const ratio = currentDistance / initialPinchDistance;
        setZoom((currentZoom) => Math.min(200, Math.max(50, Math.round(currentZoom * ratio))));
        initialPinchDistance = currentDistance;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialPinchDistance = null;
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false });
    document.addEventListener('touchstart', handleTouchStart, { passive: false });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);

    return () => {
      document.removeEventListener('wheel', handleWheel);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  const getValidContent = useCallback((): JSONContent | string => {
    if (!docItem) return '';
    const json = docItem.data?.contentJSON as JSONContent | undefined;
    const text = docItem.content || '';

    if (json && json.content) {
      const isJsonEmpty =
        json.content.length === 0 ||
        (json.content.length === 1 &&
          json.content[0].type === 'paragraph' &&
          !json.content[0].content);

      if (isJsonEmpty && text.trim().length > 0) {
        return text.includes('<') ? text : text.replace(/\n/g, '<br>');
      }
      return json;
    }

    return text.includes('<') ? text : text.replace(/\n/g, '<br>');
  }, [docItem]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        bulletList: false,
        orderedList: false,
      }),
      CustomBulletList,
      CustomOrderedList,
      Placeholder.configure({
        placeholder: "'/'를 입력하여 명령어를 사용하거나 글을 작성하기 시작하세요...",
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      CustomTableCell,
      Callout,
      Toggle,
      Bookmark,
      CustomImage,
      CustomYoutube,
      Underline,
      Strike,
      FontFamily,
      FontSize,
      CustomMath,
      Link.configure({ openOnClick: false, autolink: true }),
    ],
    content: getValidContent(),
    onUpdate: ({ editor: currentEditor }) => {
      const currentTabId = latestActiveTabId.current;
      const currentDocItem = latestDocItem.current;
      if (!currentTabId || !currentDocItem) return;

      const json = currentEditor.getJSON();
      const text = currentEditor.getText();

      void updateItem(currentTabId, currentDocItem.id, {
        content: text,
        data: { ...currentDocItem.data, contentJSON: json },
      });
    },
    editorProps: {
      attributes: {
        class:
          'prose ct-doc-prose font-editorial max-w-none focus:outline-none min-h-[500px]',
      },
      handleKeyDown: (view, event) => {
        const { state } = view;
        const { $anchor } = state.selection;
        const node = $anchor.parent;

        if (node.type.name === 'paragraph' && node.textContent.startsWith('/')) {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter') {
            const customEvent = new CustomEvent('slash-menu-keydown', {
              detail: { key: event.key },
            });
            window.dispatchEvent(customEvent);
            return true;
          }
        }
        return false;
      },
    },
  });

  // 문서·에디터가 준비되기 전에는 컨테이너가 그려지지 않는다(return null). 준비된 뒤에 관찰을 붙여야 쪽수가 1로 고정되지 않는다.
  useEffect(() => {
    if (!pageContainerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const el = entries[0].target as HTMLElement;
      // 1056 is the height of an A4 page
      setPageCount(Math.max(1, Math.ceil(el.offsetHeight / 1056)));
    });
    observer.observe(pageContainerRef.current);
    return () => observer.disconnect();
  }, [docItem?.id, editor]);

  const initializedDocId = useRef<string | null>(null);

  useEffect(() => {
    if (!editor || !docItem) return;
    const targetDocId = docItem.id;
    let initTimer: ReturnType<typeof setTimeout> | undefined;
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    
    // Force sync if docItem changes (hydration or tab switch)
    if (initializedDocId.current !== targetDocId) {
      initializedDocId.current = targetDocId;
      // We use a small timeout to ensure Tiptap has fully initialized its schema
      initTimer = setTimeout(() => {
        initTimer = undefined;
        // 그사이 다른 문서로 바뀌었으면 이전 문서 내용을 새 문서 에디터에 넣지 않는다.
        if (!editor.isDestroyed && initializedDocId.current === targetDocId) {
          editor.commands.setContent(getValidContent(), { emitUpdate: false });
        }
      }, 50);
    } else if (!editor.isFocused) {
      // Handle background sync updates (where docItem ID is the same, but content changed from server)
      // 입력 중(포커스)에는 비교 자체를 하지 않는다(키 입력마다 전체 JSON을 두 번 직렬화하지 않게).
      const storeJson = JSON.stringify(docItem.data?.contentJSON || {});
      const editorJson = JSON.stringify(editor.getJSON());
      const storeText = docItem.content || '';
      const editorText = editor.getText() || '';

      // If store JSON differs from editor JSON (or text differs for raw text), and it's not a local update
      if (storeJson !== editorJson && (storeJson !== '{}' || storeText !== editorText)) {
        syncTimer = setTimeout(() => {
          if (!editor.isDestroyed && !editor.isFocused && initializedDocId.current === targetDocId) {
            editor.commands.setContent(getValidContent(), { emitUpdate: false });
          }
        }, 10);
      }
    }

    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      if (initTimer) {
        clearTimeout(initTimer);
        // 초기 내용 적용 전에 다시 실행되면 다음 실행에서 다시 초기화한다.
        if (initializedDocId.current === targetDocId) initializedDocId.current = null;
      }
    };
    // 문서 id·내용이 바뀔 때만 다시 맞춘다(제목 등 다른 필드 변경마다 타이머를 다시 걸지 않게).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, docItem?.id, docItem?.data?.contentJSON, docItem?.content]);

  const exportWord = useCallback(() => {
    if (!editor) return;
    const html = editor.getHTML();
    void exportToWord(html, localTitle || '문서');
  }, [editor, localTitle]);

  useEffect(() => {
    const onExportEvent = (e: Event) => {
      const custom = e as CustomEvent<{ tabId?: string }>;
      if (custom.detail?.tabId === activeTabId) {
        exportWord();
      }
    };
    window.addEventListener('calentask:note-export', onExportEvent);
    return () => window.removeEventListener('calentask:note-export', onExportEvent);
  }, [activeTabId, exportWord]);

  if (!docItem || !editor) return null;

  const textCount = docItem.content?.length || 0;
  const wordCount = docItem.content?.trim() ? docItem.content.trim().split(/\s+/).length : 0;

  const activePaperPresetId = (docItem.data?.paperPreset as DocumentPaperPreset['id']) || 'default';
  const activePaperPreset =
    DOCUMENT_PAPER_PRESETS.find((p) => p.id === activePaperPresetId) ?? DOCUMENT_PAPER_PRESETS[0];

  const handlePaperPresetChange = (presetId: DocumentPaperPreset['id']) => {
    if (!activeTabId) return;
    void updateItem(activeTabId, docItem.id, {
      data: { ...docItem.data, paperPreset: presetId },
    });
  };

  const openLinkModal = () => {
    const existingHref = String(editor.getAttributes('link').href || '');
    setLinkUrlInput(existingHref);
    setIsLinkDialogOpen(true);
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkUrlInput.trim();
    if (trimmed) {
      editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
    } else {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    }
    setIsLinkDialogOpen(false);
    setLinkUrlInput('');
  };

  const onEmojiClick = (emojiData: EmojiClickData) => {
    editor.chain().focus().insertContent(emojiData.emoji).run();
    setShowEmojiPicker(false);
  };

  const ribbonTabBtn = (id: 'home' | 'insert' | 'view', label: string) => (
    <button
      type="button"
      onClick={() => setActiveRibbonTab(id)}
      className={cn(
        'px-3.5 h-8 text-ct-control font-semibold rounded-t-[var(--ct-radius-control)] border border-b-0 transition-colors whitespace-nowrap shrink-0',
        activeRibbonTab === id
          ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-accent)] border-[var(--ct-border-hairline)] translate-y-px'
          : 'bg-transparent text-[var(--ct-text-secondary)] border-transparent hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
      )}
    >
      {label}
    </button>
  );

  const fmtBtnClass = (active: boolean) =>
    cn(
      'p-1.5 rounded-[var(--ct-radius-control)] transition-colors shrink-0',
      active
        ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
        : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
    );

  return (
    <TooltipProvider delay={300}>
      <div className="w-full h-full bg-[var(--ct-bg-well)] relative flex flex-col">
        {/* Ribbon Toolbar — 집중 모드에서는 숨김 */}
        {!isFocusMode && (
          <div className="border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shrink-0 sticky top-0 z-20 flex flex-col">
            {/* Tab Headers */}
            <div className="flex items-end px-2 md:px-4 pt-1.5 gap-1 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
              {ribbonTabBtn('home', '홈')}
              {ribbonTabBtn('insert', '삽입')}
              <button
                type="button"
                onClick={() => setActiveRibbonTab('view')}
                className={cn(
                  'px-3.5 h-8 text-ct-control font-semibold rounded-t-[var(--ct-radius-control)] border border-b-0 transition-colors whitespace-nowrap shrink-0',
                  activeRibbonTab === 'view'
                    ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-accent)] border-[var(--ct-border-hairline)] translate-y-px'
                    : 'bg-transparent text-[var(--ct-text-secondary)] border-transparent hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
                )}
              >
                <span className="hidden md:inline">보기 및 용지</span>
                <span className="md:hidden">보기</span>
              </button>

              <div className="ml-auto flex items-center gap-2.5 text-ct-meta font-medium text-[var(--ct-text-muted)] pb-1.5 shrink-0">
                <div className="hidden md:flex items-center gap-0.5 bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-control)] px-1 py-0.5 border border-[var(--ct-border-hairline)]">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(50, z - 10))}
                        className="p-0.5 hover:bg-[var(--ct-bg-hover)] rounded text-[var(--ct-text-secondary)] transition-colors"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>축소</TooltipContent>
                  </Tooltip>
                  <span className="text-ct-control-sm font-semibold w-11 text-center text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                    {zoom}%
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(200, z + 10))}
                        className="p-0.5 hover:bg-[var(--ct-bg-hover)] rounded text-[var(--ct-text-secondary)] transition-colors"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>확대</TooltipContent>
                  </Tooltip>
                </div>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setZoom(100)}
                      className="hidden md:inline-flex text-ct-control-sm font-semibold px-2 py-0.5 bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-secondary)] rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] transition-colors ct-tnum whitespace-nowrap shrink-0"
                    >
                      100%
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>100%로 초기화</TooltipContent>
                </Tooltip>

                <div className="hidden md:block w-px h-3.5 bg-[var(--ct-border-hairline)]" />

                <span className="hidden md:flex items-center gap-1 ct-tnum whitespace-nowrap shrink-0">
                  <Type className="w-3.5 h-3.5" /> {textCount}
                </span>
                <span className="hidden md:flex items-center gap-1 ct-tnum whitespace-nowrap shrink-0">
                  <FileText className="w-3.5 h-3.5" /> {wordCount}
                </span>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setIsDeleteDocOpen(true)}
                      className="p-1 text-[var(--ct-text-muted)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] rounded-[var(--ct-radius-control)] transition-colors shrink-0"
                      aria-label="문서 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>문서 삭제</TooltipContent>
                </Tooltip>
              </div>
            </div>

            {/* Tab Contents */}
            <div className="px-2 md:px-4 h-11 flex items-center flex-nowrap overflow-x-auto hide-scrollbar gap-x-2.5 bg-[var(--ct-bg-canvas)]">
              {activeRibbonTab === 'home' && (
                <>
                  {/* History */}
                  <div className="flex items-center gap-0.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().undo().run()}
                          disabled={!editor.can().undo()}
                          className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] disabled:opacity-35 text-[var(--ct-text-primary)]"
                        >
                          <Undo className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent shortcut="⌘Z">실행 취소</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().redo().run()}
                          disabled={!editor.can().redo()}
                          className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] disabled:opacity-35 text-[var(--ct-text-primary)]"
                        >
                          <Redo className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent shortcut="⌘Y">다시 실행</TooltipContent>
                    </Tooltip>
                  </div>

                  {/* Font */}
                  <div className="flex items-center gap-1.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Popover open={showFontFamily} onOpenChange={setShowFontFamily}>
                      <PopoverTrigger
                        render={
                          <button
                            type="button"
                            className="flex items-center justify-between w-36 h-8 px-2.5 text-ct-control-sm font-medium bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] whitespace-nowrap"
                          >
                            <span className="truncate">
                              {DOCUMENT_FONT_FAMILIES.find((f) =>
                                editor.isActive('textStyle', { fontFamily: f.value }),
                              )?.name || '을유1945 (기본)'}
                            </span>
                            <ChevronDown className="w-3 h-3 ml-1 text-[var(--ct-text-muted)] shrink-0" />
                          </button>
                        }
                      />
                      <PopoverContent align="start" className="w-48 p-1 max-h-64 overflow-y-auto">
                        {DOCUMENT_FONT_FAMILIES.map((f) => (
                          <button
                            key={f.name}
                            type="button"
                            onClick={() => {
                              editor.chain().focus().setFontFamily(f.value).run();
                              setShowFontFamily(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex justify-between items-center rounded-[var(--ct-radius-control)] text-[var(--ct-text-primary)]"
                          >
                            <span style={{ fontFamily: f.value }} className="truncate">
                              {f.name}
                            </span>
                            {editor.isActive('textStyle', { fontFamily: f.value }) && (
                              <Check className="w-3.5 h-3.5 text-[var(--ct-accent)] shrink-0" />
                            )}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>

                    <Popover open={showFontSize} onOpenChange={setShowFontSize}>
                      <PopoverTrigger
                        render={
                          <button
                            type="button"
                            className="flex items-center justify-between w-[72px] h-8 px-2 text-ct-control-sm font-medium bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap"
                          >
                            <span>{String(editor.getAttributes('textStyle').fontSize || '16.5')}</span>
                            <ChevronDown className="w-3 h-3 ml-1 text-[var(--ct-text-muted)] shrink-0" />
                          </button>
                        }
                      />
                      <PopoverContent align="start" className="w-24 p-1 max-h-48 overflow-y-auto">
                        {DOCUMENT_FONT_SIZES.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              editor.chain().focus().setFontSize(s).run();
                              setShowFontSize(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 text-ct-control ct-tnum hover:bg-[var(--ct-bg-hover)] flex justify-between items-center rounded-[var(--ct-radius-control)] text-[var(--ct-text-primary)]"
                          >
                            <span>{s.replace('px', '')}</span>
                            {editor.isActive('textStyle', { fontSize: s }) && (
                              <Check className="w-3.5 h-3.5 text-[var(--ct-accent)] shrink-0" />
                            )}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Formatting */}
                  <div className="flex items-center gap-0.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleBold().run()}
                          className={fmtBtnClass(editor.isActive('bold'))}
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>굵게</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleItalic().run()}
                          className={fmtBtnClass(editor.isActive('italic'))}
                        >
                          <Italic className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>기울임</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleUnderline().run()}
                          className={fmtBtnClass(editor.isActive('underline'))}
                        >
                          <UnderlineIcon className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>밑줄</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleStrike().run()}
                          className={fmtBtnClass(editor.isActive('strike'))}
                        >
                          <Strikethrough className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>취소선</TooltipContent>
                    </Tooltip>

                    <Popover open={showTextColor} onOpenChange={setShowTextColor}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <PopoverTrigger
                            render={
                              <button
                                type="button"
                                className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-secondary)] flex items-center gap-0.5"
                              >
                                <Palette className="w-3.5 h-3.5" />
                                <ChevronDown className="w-2.5 h-2.5" />
                              </button>
                            }
                          />
                        </TooltipTrigger>
                        <TooltipContent>글자 색상</TooltipContent>
                      </Tooltip>
                      <PopoverContent align="start" className="w-36 p-2 grid grid-cols-4 gap-1.5">
                        {DOCUMENT_TEXT_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              editor.chain().focus().setColor(c).run();
                              setShowTextColor(false);
                            }}
                            className="w-6 h-6 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-strong)] hover:scale-110 transition-transform"
                            style={{ backgroundColor: c }}
                            aria-label={`글자 색상 ${c}`}
                          />
                        ))}
                      </PopoverContent>
                    </Popover>

                    <Popover open={showHighlightColor} onOpenChange={setShowHighlightColor}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <PopoverTrigger
                            render={
                              <button
                                type="button"
                                className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-secondary)] flex items-center gap-0.5"
                              >
                                <Highlighter className="w-3.5 h-3.5" />
                                <ChevronDown className="w-2.5 h-2.5" />
                              </button>
                            }
                          />
                        </TooltipTrigger>
                        <TooltipContent>형광펜</TooltipContent>
                      </Tooltip>
                      <PopoverContent align="start" className="w-36 p-2 grid grid-cols-4 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().unsetHighlight().run();
                            setShowHighlightColor(false);
                          }}
                          className="col-span-4 text-ct-control-sm py-1 border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] mb-0.5 text-[var(--ct-text-secondary)] whitespace-nowrap"
                        >
                          색상 없음
                        </button>
                        {DOCUMENT_HIGHLIGHT_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              editor.chain().focus().toggleHighlight({ color: c }).run();
                              setShowHighlightColor(false);
                            }}
                            className="w-6 h-6 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-strong)] hover:scale-110 transition-transform"
                            style={{ backgroundColor: c }}
                            aria-label={`형광펜 색상 ${c}`}
                          />
                        ))}
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Paragraph */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().setTextAlign('left').run()}
                          className={fmtBtnClass(editor.isActive({ textAlign: 'left' }))}
                        >
                          <AlignLeft className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>왼쪽 정렬</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().setTextAlign('center').run()}
                          className={fmtBtnClass(editor.isActive({ textAlign: 'center' }))}
                        >
                          <AlignCenter className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>가운데 정렬</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().setTextAlign('right').run()}
                          className={fmtBtnClass(editor.isActive({ textAlign: 'right' }))}
                        >
                          <AlignRight className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>오른쪽 정렬</TooltipContent>
                    </Tooltip>
                    <div className="w-px h-4 bg-[var(--ct-border-hairline)] mx-1" />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleBulletList().run()}
                          className={fmtBtnClass(editor.isActive('bulletList'))}
                        >
                          <List className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>글머리 기호</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => editor.chain().focus().toggleOrderedList().run()}
                          className={fmtBtnClass(editor.isActive('orderedList'))}
                        >
                          <ListOrdered className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>번호 매기기</TooltipContent>
                    </Tooltip>
                  </div>
                </>
              )}

              {activeRibbonTab === 'insert' && (
                <>
                  <div className="flex items-center gap-1 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
                      }
                      className="whitespace-nowrap shrink-0"
                    >
                      <TableIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                      <span>표</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => editor.chain().focus().setCustomImage().run()}
                      className="whitespace-nowrap shrink-0"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                      <span>이미지</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => editor.chain().focus().setCustomYoutube().run()}
                      className="whitespace-nowrap shrink-0"
                    >
                      <YoutubeIcon className="w-3.5 h-3.5 text-[var(--ct-danger)]" />
                      <span>비디오</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-1 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={openLinkModal}
                      className="whitespace-nowrap shrink-0"
                    >
                      <LinkIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                      <span>링크</span>
                    </Button>
                    <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
                      <PopoverTrigger
                        render={
                          <Button type="button" variant="ghost" size="xs" className="whitespace-nowrap shrink-0">
                            <Smile className="w-3.5 h-3.5 text-[var(--ct-warning)]" />
                            <span>이모지</span>
                          </Button>
                        }
                      />
                      <PopoverContent align="start" className="w-auto p-0 border-none bg-transparent shadow-none">
                        <EmojiPicker onEmojiClick={onEmojiClick} />
                      </PopoverContent>
                    </Popover>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => editor.chain().focus().setCustomMath().run()}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Sigma className="w-3.5 h-3.5 text-[var(--ct-success)]" />
                      <span>수식</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => editor.chain().focus().setHorizontalRule().run()}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Minus className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" />
                      <span>구분선</span>
                    </Button>
                    <Popover open={showInsertMenu} onOpenChange={setShowInsertMenu}>
                      <PopoverTrigger
                        render={
                          <Button type="button" variant="ghost" size="xs" className="whitespace-nowrap shrink-0">
                            <Plus className="w-3.5 h-3.5" />
                            <span>더보기</span>
                            <ChevronDown className="w-3 h-3" />
                          </Button>
                        }
                      />
                      <PopoverContent align="start" className="w-44 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().setCallout().run();
                            setShowInsertMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                        >
                          <Lightbulb className="w-3.5 h-3.5 text-[var(--ct-warning)]" /> 콜아웃
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().setToggle().run();
                            setShowInsertMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                        >
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" /> 토글 목록
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().setBookmark().run();
                            setShowInsertMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                        >
                          <BookmarkIcon className="w-3.5 h-3.5 text-[var(--ct-success)]" /> 북마크
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().toggleCodeBlock().run();
                            setShowInsertMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                        >
                          <Code className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" /> 코드 블록
                        </button>
                      </PopoverContent>
                    </Popover>
                  </div>
                </>
              )}

              {activeRibbonTab === 'view' && (
                <>
                  <div className="flex items-center gap-1 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <div className="flex bg-[var(--ct-bg-subtle)] rounded-[var(--ct-radius-control)] p-0.5">
                      <button
                        type="button"
                        onClick={() => activeTabId && setTabViewMode(activeTabId, 'page')}
                        className={cn(
                          'flex items-center gap-1 px-3 h-7 rounded-[5px] text-ct-control-sm font-semibold transition-all whitespace-nowrap shrink-0',
                          viewMode === 'page'
                            ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                            : 'text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]',
                        )}
                      >
                        <FileText className="w-3 h-3" /> 페이지 뷰
                      </button>
                      <button
                        type="button"
                        onClick={() => activeTabId && setTabViewMode(activeTabId, 'wide')}
                        className={cn(
                          'flex items-center gap-1 px-3 h-7 rounded-[5px] text-ct-control-sm font-semibold transition-all whitespace-nowrap shrink-0',
                          viewMode === 'wide'
                            ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                            : 'text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]',
                        )}
                      >
                        <PanelTopOpen className="w-3 h-3" /> 넓은 뷰
                      </button>
                    </div>
                  </div>

                  {/* 용지 테마 프리셋 */}
                  <div className="flex items-center gap-1.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] whitespace-nowrap">
                      용지
                    </span>
                    {DOCUMENT_PAPER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handlePaperPresetChange(preset.id)}
                        title={preset.label}
                        className={cn(
                          'flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--ct-radius-control)] border text-ct-control-sm font-medium transition-colors whitespace-nowrap shrink-0',
                          activePaperPreset.id === preset.id
                            ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        <span
                          className="size-2.5 rounded-full border border-[var(--ct-border-strong)] shrink-0"
                          style={{ backgroundColor: preset.swatchHex }}
                        />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Button
                      type="button"
                      variant={isFocusMode ? 'accent' : 'outline'}
                      size="xs"
                      onClick={() => activeTabId && setFocusMode(isFocusMode ? null : activeTabId)}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Maximize className="w-3.5 h-3.5" />
                      <span>집중 모드</span>
                    </Button>
                  </div>

                  <div className="flex items-center pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={exportWord}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Word (.docx)</span>
                    </Button>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setIsGuideModalOpen(true)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                    <span>슬래시 가이드</span>
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {/* 집중 모드: 호버 감지 영역 + 슬라이드인 툴바 */}
        {isFocusMode && (
          <>
            <div className="fixed top-0 left-0 right-0 h-[30px] z-50" onMouseEnter={handleFocusToolbarEnter} />

            <AnimatePresence>
              {showFocusToolbar && (
                <motion.div
                  initial={{ y: '-100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '-100%' }}
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="fixed top-0 left-0 right-0 z-50 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-elevated)] shadow-[var(--ct-shadow-popover)]"
                  onMouseEnter={() => {
                    if (focusToolbarTimeout.current) clearTimeout(focusToolbarTimeout.current);
                  }}
                  onMouseLeave={handleFocusToolbarLeave}
                >
                  <div className="px-4 py-2 flex items-center gap-x-2.5 overflow-x-auto hide-scrollbar">
                    <div className="flex items-center gap-0.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                      <button
                        type="button"
                        onClick={() => editor.chain().focus().undo().run()}
                        disabled={!editor.can().undo()}
                        className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] disabled:opacity-35 text-[var(--ct-text-primary)]"
                      >
                        <Undo className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => editor.chain().focus().redo().run()}
                        disabled={!editor.can().redo()}
                        className="p-1.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] disabled:opacity-35 text-[var(--ct-text-primary)]"
                      >
                        <Redo className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusFontFamily(!focusFontFamily);
                            setFocusFontSize(false);
                            setFocusDropdown(null);
                          }}
                          className="flex items-center justify-between w-32 h-8 px-2.5 text-ct-control-sm font-medium bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] whitespace-nowrap"
                        >
                          <span className="truncate">
                            {DOCUMENT_FONT_FAMILIES.find((f) =>
                              editor.isActive('textStyle', { fontFamily: f.value }),
                            )?.name || '을유1945'}
                          </span>
                          <ChevronDown className="w-3 h-3 ml-1 text-[var(--ct-text-muted)] shrink-0" />
                        </button>
                        {focusFontFamily && (
                          <>
                            <div className="fixed inset-0 z-[60]" onClick={() => setFocusFontFamily(false)} />
                            <div className="absolute top-full left-0 mt-1 w-48 ct-elevated rounded-[var(--ct-radius-card)] z-[70] p-1 max-h-64 overflow-y-auto">
                              {DOCUMENT_FONT_FAMILIES.map((f) => (
                                <button
                                  key={f.name}
                                  type="button"
                                  onClick={() => {
                                    editor.chain().focus().setFontFamily(f.value).run();
                                    setFocusFontFamily(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex justify-between items-center rounded-[var(--ct-radius-control)]"
                                >
                                  <span style={{ fontFamily: f.value }}>{f.name}</span>
                                  {editor.isActive('textStyle', { fontFamily: f.value }) && (
                                    <Check className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                                  )}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusFontSize(!focusFontSize);
                            setFocusFontFamily(false);
                            setFocusDropdown(null);
                          }}
                          className="flex items-center justify-between w-[72px] h-8 px-2 text-ct-control-sm font-medium bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] ct-tnum whitespace-nowrap"
                        >
                          <span>{String(editor.getAttributes('textStyle').fontSize || '16.5')}</span>
                          <ChevronDown className="w-3 h-3 ml-1 text-[var(--ct-text-muted)] shrink-0" />
                        </button>
                        {focusFontSize && (
                          <>
                            <div className="fixed inset-0 z-[60]" onClick={() => setFocusFontSize(false)} />
                            <div className="absolute top-full left-0 mt-1 w-24 ct-elevated rounded-[var(--ct-radius-card)] z-[70] p-1 max-h-48 overflow-y-auto">
                              {DOCUMENT_FONT_SIZES.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => {
                                    editor.chain().focus().setFontSize(s).run();
                                    setFocusFontSize(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-ct-control ct-tnum hover:bg-[var(--ct-bg-hover)] flex justify-between items-center rounded-[var(--ct-radius-control)]"
                                >
                                  <span>{s.replace('px', '')}</span>
                                  {editor.isActive('textStyle', { fontSize: s }) && (
                                    <Check className="w-3.5 h-3.5 text-[var(--ct-accent)]" />
                                  )}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                      <button
                        type="button"
                        onClick={() => editor.chain().focus().toggleBold().run()}
                        className={fmtBtnClass(editor.isActive('bold'))}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => editor.chain().focus().toggleItalic().run()}
                        className={fmtBtnClass(editor.isActive('italic'))}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => editor.chain().focus().toggleUnderline().run()}
                        className={fmtBtnClass(editor.isActive('underline'))}
                      >
                        <UnderlineIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="relative pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setFocusDropdown(focusDropdown === 'text' ? null : 'text');
                          setFocusFontFamily(false);
                          setFocusFontSize(false);
                        }}
                        className={cn(
                          'flex items-center gap-1 px-2.5 h-8 rounded-[var(--ct-radius-control)] text-ct-control-sm font-semibold transition-colors whitespace-nowrap',
                          focusDropdown === 'text'
                            ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        <Palette className="w-3.5 h-3.5" /> 서식 <ChevronDown className="w-3 h-3" />
                      </button>
                      {focusDropdown === 'text' && (
                        <>
                          <div className="fixed inset-0 z-[60]" onClick={() => setFocusDropdown(null)} />
                          <div className="absolute top-full left-0 mt-1 w-52 ct-elevated rounded-[var(--ct-radius-card)] z-[70] p-3 space-y-2.5">
                            <button
                              type="button"
                              onClick={() => editor.chain().focus().toggleStrike().run()}
                              className={cn(
                                'w-full flex items-center gap-2 px-2 py-1.5 rounded-[var(--ct-radius-control)] text-ct-control transition-colors',
                                editor.isActive('strike')
                                  ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)]'
                                  : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                              )}
                            >
                              <Strikethrough className="w-3.5 h-3.5" /> 취소선
                            </button>
                            <div className="border-t border-[var(--ct-border-hairline)]" />
                            <div>
                              <div className="text-ct-meta font-semibold text-[var(--ct-text-muted)] mb-1.5 px-0.5">
                                글자 색상
                              </div>
                              <div className="grid grid-cols-6 gap-1.5">
                                {DOCUMENT_TEXT_COLORS.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => editor.chain().focus().setColor(c).run()}
                                    className="w-6 h-6 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-strong)] hover:scale-110 transition-transform"
                                    style={{ backgroundColor: c }}
                                  />
                                ))}
                              </div>
                            </div>
                            <div className="border-t border-[var(--ct-border-hairline)]" />
                            <div>
                              <div className="text-ct-meta font-semibold text-[var(--ct-text-muted)] mb-1.5 px-0.5">
                                형광펜
                              </div>
                              <button
                                type="button"
                                onClick={() => editor.chain().focus().unsetHighlight().run()}
                                className="w-full text-left px-2 py-1 text-ct-control-sm text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] rounded-[var(--ct-radius-control)] mb-1"
                              >
                                색상 없음
                              </button>
                              <div className="grid grid-cols-6 gap-1.5">
                                {DOCUMENT_HIGHLIGHT_COLORS.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => editor.chain().focus().toggleHighlight({ color: c }).run()}
                                    className="w-6 h-6 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-strong)] hover:scale-110 transition-transform"
                                    style={{ backgroundColor: c }}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="relative pr-2.5 border-r border-[var(--ct-border-hairline)] shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setFocusDropdown(focusDropdown === 'paragraph' ? null : 'paragraph');
                          setFocusFontFamily(false);
                          setFocusFontSize(false);
                        }}
                        className={cn(
                          'flex items-center gap-1 px-2.5 h-8 rounded-[var(--ct-radius-control)] text-ct-control-sm font-semibold transition-colors whitespace-nowrap',
                          focusDropdown === 'paragraph'
                            ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        <AlignLeft className="w-3.5 h-3.5" /> 단락 <ChevronDown className="w-3 h-3" />
                      </button>
                      {focusDropdown === 'paragraph' && (
                        <>
                          <div className="fixed inset-0 z-[60]" onClick={() => setFocusDropdown(null)} />
                          <div className="absolute top-full left-0 mt-1 w-52 ct-elevated rounded-[var(--ct-radius-card)] z-[70] p-3 space-y-2.5">
                            <div>
                              <div className="text-ct-meta font-semibold text-[var(--ct-text-muted)] mb-1.5">
                                제목
                              </div>
                              <div className="flex items-center gap-1">
                                {[
                                  { label: 'H1', active: editor.isActive('heading', { level: 1 }), onClick: () => editor.chain().focus().toggleHeading({ level: 1 }).run() },
                                  { label: 'H2', active: editor.isActive('heading', { level: 2 }), onClick: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
                                  { label: 'H3', active: editor.isActive('heading', { level: 3 }), onClick: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
                                  { label: '본문', active: editor.isActive('paragraph') && !editor.isActive('heading'), onClick: () => editor.chain().focus().setParagraph().run() },
                                ].map((h) => (
                                  <button
                                    key={h.label}
                                    type="button"
                                    onClick={h.onClick}
                                    className={cn(
                                      'px-2 py-1 rounded-[var(--ct-radius-control)] text-ct-control-sm font-semibold transition-colors whitespace-nowrap',
                                      h.active
                                        ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                                        : 'bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                                    )}
                                  >
                                    {h.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="border-t border-[var(--ct-border-hairline)]" />
                            <div>
                              <div className="text-ct-meta font-semibold text-[var(--ct-text-muted)] mb-1.5">
                                정렬
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().setTextAlign('left').run()}
                                  className={fmtBtnClass(editor.isActive({ textAlign: 'left' }))}
                                >
                                  <AlignLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().setTextAlign('center').run()}
                                  className={fmtBtnClass(editor.isActive({ textAlign: 'center' }))}
                                >
                                  <AlignCenter className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().setTextAlign('right').run()}
                                  className={fmtBtnClass(editor.isActive({ textAlign: 'right' }))}
                                >
                                  <AlignRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="border-t border-[var(--ct-border-hairline)]" />
                            <div>
                              <div className="text-ct-meta font-semibold text-[var(--ct-text-muted)] mb-1.5">
                                목록
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                                  className={fmtBtnClass(editor.isActive('bulletList'))}
                                >
                                  <List className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                                  className={fmtBtnClass(editor.isActive('orderedList'))}
                                >
                                  <ListOrdered className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().toggleTaskList().run()}
                                  className={fmtBtnClass(editor.isActive('taskList'))}
                                >
                                  <SquareCheckBig className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                                  className={fmtBtnClass(editor.isActive('blockquote'))}
                                >
                                  <Quote className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setFocusDropdown(focusDropdown === 'insert' ? null : 'insert');
                          setFocusFontFamily(false);
                          setFocusFontSize(false);
                          setFocusEmojiPicker(false);
                        }}
                        className={cn(
                          'flex items-center gap-1 px-2.5 h-8 rounded-[var(--ct-radius-control)] text-ct-control-sm font-semibold transition-colors whitespace-nowrap',
                          focusDropdown === 'insert'
                            ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        <Plus className="w-3.5 h-3.5" /> 삽입 <ChevronDown className="w-3 h-3" />
                      </button>
                      {focusDropdown === 'insert' && (
                        <>
                          <div
                            className="fixed inset-0 z-[60]"
                            onClick={() => {
                              setFocusDropdown(null);
                              setFocusEmojiPicker(false);
                            }}
                          />
                          <div className="absolute top-full left-0 mt-1 w-48 ct-elevated rounded-[var(--ct-radius-card)] z-[70] p-1">
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <TableIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" /> 표
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setCustomImage().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <ImageIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" /> 이미지
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setCustomYoutube().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <YoutubeIcon className="w-3.5 h-3.5 text-[var(--ct-danger)]" /> 비디오
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFocusDropdown(null);
                                openLinkModal();
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <LinkIcon className="w-3.5 h-3.5 text-[var(--ct-accent)]" /> 링크
                            </button>
                            <div className="border-t border-[var(--ct-border-hairline)] my-1" />
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setFocusEmojiPicker(!focusEmojiPicker)}
                                className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                              >
                                <Smile className="w-3.5 h-3.5 text-[var(--ct-warning)]" /> 이모지
                              </button>
                              {focusEmojiPicker && (
                                <div className="absolute top-0 left-full ml-1 z-[80]">
                                  <EmojiPicker
                                    onEmojiClick={(emojiData: EmojiClickData) => {
                                      editor.chain().focus().insertContent(emojiData.emoji).run();
                                      setFocusEmojiPicker(false);
                                      setFocusDropdown(null);
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setCustomMath().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <Sigma className="w-3.5 h-3.5 text-[var(--ct-success)]" /> 수식
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setHorizontalRule().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <Minus className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" /> 구분선
                            </button>
                            <div className="border-t border-[var(--ct-border-hairline)] my-1" />
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setCallout().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <Lightbulb className="w-3.5 h-3.5 text-[var(--ct-warning)]" /> 콜아웃
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setToggle().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" /> 토글 목록
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().setBookmark().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <BookmarkIcon className="w-3.5 h-3.5 text-[var(--ct-success)]" /> 북마크
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().toggleCodeBlock().run();
                                setFocusDropdown(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 text-ct-control hover:bg-[var(--ct-bg-hover)] flex items-center gap-2 rounded-[var(--ct-radius-control)]"
                            >
                              <Code className="w-3.5 h-3.5 text-[var(--ct-text-muted)]" /> 코드 블록
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setFocusMode(null)}
                      className="ml-auto whitespace-nowrap shrink-0"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>나가기</span>
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => setFocusMode(null)}
                  className="fixed top-4 right-4 z-40 rounded-full opacity-70 hover:opacity-100"
                  aria-label="집중 모드 나가기"
                >
                  <X className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="ESC">집중 모드 나가기</TooltipContent>
            </Tooltip>
          </>
        )}

        {/* Editor Area — 760px A4 중앙 용지 + font-editorial */}
        <div
          id="editor-scroll-container"
          ref={scrollContainerRef}
          data-scroll-detect
          className="flex-1 overflow-y-auto cursor-text transition-colors duration-200 origin-top"
          style={{
            backgroundColor: isWideView ? activePaperPreset.paperBg : activePaperPreset.deskBg,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) editor.commands.focus();
          }}
        >
          <div
            className="doc-pages-container mx-auto"
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
              paddingTop: isWideView ? '0.5rem' : '1.5rem',
              paddingBottom: isWideView ? '1rem' : '2.5rem',
            }}
          >
            <div
              ref={pageContainerRef}
              className={cn(
                'doc-page mx-auto relative max-w-full rounded-[var(--ct-radius-panel)]',
                !isWideView && 'border border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)]',
              )}
              style={{
                width: isWideView ? '100%' : 'min(760px, 100%)',
                maxWidth: isWideView ? '960px' : 'min(760px, 100%)',
                minHeight: isWideView ? 'auto' : '1056px',
                backgroundColor: activePaperPreset.paperBg,
                color: activePaperPreset.paperText,
                marginBottom: isWideView ? '0' : '24px',
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget) editor.commands.focus();
              }}
            >
              {!isWideView && (
                <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden rounded-[inherit]">
                  {Array.from({ length: pageCount }).map((_, i) => (
                    <div
                      key={i}
                      className="absolute w-full flex flex-col items-center justify-end pb-7"
                      style={{
                        top: `${i * 1056}px`,
                        height: '1056px',
                        borderBottom:
                          i < pageCount - 1 ? '1px dashed var(--ct-border-strong)' : 'none',
                      }}
                    >
                      <span
                        className="text-ct-micro text-[var(--ct-text-muted)] font-medium px-2 ct-tnum whitespace-nowrap"
                        style={{ backgroundColor: activePaperPreset.paperBg }}
                      >
                        - {i + 1} -
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="relative z-10"
                style={{
                  padding: isMobile ? '24px 16px' : isWideView ? '40px 36px' : '56px 52px',
                }}
              >
                <input
                  type="text"
                  value={localTitle}
                  onChange={handleTitleChange}
                  onBlur={() => setTitleDraft(null)}
                  placeholder="제목을 입력하세요"
                  className="w-full text-2xl md:text-[34px] font-display font-bold bg-transparent border-none focus:outline-none focus:ring-0 mb-4 md:mb-6 placeholder:opacity-45 transition-all tracking-[-0.02em]"
                  style={{ color: activePaperPreset.paperText }}
                />

                <EditorContent editor={editor} className="min-h-[500px]" />
                <SlashMenuWrapper editor={editor} />
              </div>
            </div>
          </div>
        </div>

        {/* 링크 URL 입력 Dialog (DEF-12) */}
        <Dialog
          open={isLinkDialogOpen}
          onOpenChange={(open) => {
            if (!open) setIsLinkDialogOpen(false);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>링크 삽입</DialogTitle>
              <DialogDescription>선택한 텍스트에 연결할 웹 주소를 입력하세요. 비워두면 링크를 해제합니다.</DialogDescription>
            </DialogHeader>
            <form id="doc-link-form" onSubmit={handleApplyLink} className="space-y-2">
              <Label htmlFor="doc-link-url" className="text-ct-control font-semibold">
                URL
              </Label>
              <Input
                id="doc-link-url"
                autoFocus
                type="url"
                value={linkUrlInput}
                onChange={(e) => setLinkUrlInput(e.target.value)}
                placeholder="https://example.com"
              />
            </form>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsLinkDialogOpen(false)}
                className="whitespace-nowrap shrink-0"
              >
                취소
              </Button>
              <Button
                type="submit"
                form="doc-link-form"
                variant="default"
                size="sm"
                className="whitespace-nowrap shrink-0"
              >
                적용
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ConfirmAlertDialog
          open={isDeleteDocOpen}
          onOpenChange={setIsDeleteDocOpen}
          title="문서를 완전히 삭제할까요?"
          description="현재 문서와 작성된 내용이 영구적으로 삭제됩니다."
          confirmLabel="삭제"
          destructive
          onConfirm={() => {
            if (activeTabId) void deleteTab(activeTabId);
          }}
        />

        <SlashGuideModal isOpen={isGuideModalOpen} onClose={() => setIsGuideModalOpen(false)} />
      </div>
    </TooltipProvider>
  );
}

interface SlashCommandItem {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  aliases: string[];
  category: string;
  swatchHex?: string;
  action: (editor: Editor, range: { from: number; to: number }) => void;
}

function SlashMenuWrapper({ editor }: { editor: Editor }) {
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState({ query: '', index: 0 });
  const scrollRef = useRef<HTMLDivElement>(null);

  const SLASH_COMMANDS: SlashCommandItem[] = [
    {
      id: 'h1',
      icon: Heading1,
      title: '큰 제목',
      aliases: ['h1', '제목1', '큰제목'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleHeading({ level: 1 }).run(),
    },
    {
      id: 'h2',
      icon: Heading2,
      title: '중간 제목',
      aliases: ['h2', '제목2', '중간제목'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleHeading({ level: 2 }).run(),
    },
    {
      id: 'h3',
      icon: Heading3,
      title: '작은 제목',
      aliases: ['h3', '제목3', '작은제목'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleHeading({ level: 3 }).run(),
    },
    {
      id: 'todo',
      icon: SquareCheckBig,
      title: '할 일 목록',
      aliases: ['todo', '할일', '투두', '체크리스트'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run(),
    },
    {
      id: 'bullet',
      icon: List,
      title: '글머리 기호 목록',
      aliases: ['bullet', '글머리', '목록', '리스트'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run(),
    },
    {
      id: 'num',
      icon: ListOrdered,
      title: '번호 매기기 목록',
      aliases: ['num', '번호', '숫자'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run(),
    },
    {
      id: 'quote',
      icon: Quote,
      title: '인용구',
      aliases: ['quote', '인용', '인용구'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run(),
    },
    {
      id: 'div',
      icon: Minus,
      title: '구분선',
      aliases: ['div', '구분선', '선'],
      category: '기본 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run(),
    },

    {
      id: 'callout',
      icon: Lightbulb,
      title: '콜아웃 (알림 박스)',
      aliases: ['callout', '콜아웃', '알림', '박스'],
      category: '커스텀 및 고급 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).setCallout().run(),
    },
    {
      id: 'toggle',
      icon: ChevronRight,
      title: '토글 목록',
      aliases: ['toggle', '토글', '접기'],
      category: '커스텀 및 고급 블록',
      action: (e, r) => e.chain().focus().deleteRange(r).setToggle().run(),
    },

    {
      id: 'bookmark',
      icon: BookmarkIcon,
      title: '웹 북마크',
      aliases: ['bookmark', '북마크', '링크'],
      category: '데이터 및 미디어',
      action: (e, r) => e.chain().focus().deleteRange(r).setBookmark().run(),
    },
    {
      id: 'image',
      icon: ImageIcon,
      title: '이미지',
      aliases: ['image', '이미지', '사진'],
      category: '데이터 및 미디어',
      action: (e, r) => e.chain().focus().deleteRange(r).setCustomImage().run(),
    },
    {
      id: 'youtube',
      icon: YoutubeIcon,
      title: '유튜브',
      aliases: ['youtube', '유튜브', '영상', '동영상'],
      category: '데이터 및 미디어',
      action: (e, r) => e.chain().focus().deleteRange(r).setCustomYoutube().run(),
    },
    {
      id: 'code',
      icon: Code,
      title: '코드 블록',
      aliases: ['code', '코드', '개발'],
      category: '데이터 및 미디어',
      action: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run(),
    },
    {
      id: 'table',
      icon: TableIcon,
      title: '표(Table)',
      aliases: ['table', '표', '테이블'],
      category: '데이터 및 미디어',
      action: (e, r) =>
        e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: 'math',
      icon: Sigma,
      title: '수식(Math)',
      aliases: ['math', '수식', '수학'],
      category: '데이터 및 미디어',
      action: (e, r) => e.chain().focus().deleteRange(r).setCustomMath().run(),
    },

    {
      id: 'red',
      icon: Palette,
      swatchHex: DOCUMENT_SLASH_SWATCHES.red,
      title: '빨간색 글자',
      aliases: ['red', '빨간색', '빨강'],
      category: '색상 및 효과',
      action: (e, r) =>
        e.chain().focus().deleteRange(r).setColor(DOCUMENT_SLASH_SWATCHES.red).run(),
    },
    {
      id: 'blue',
      icon: Palette,
      swatchHex: DOCUMENT_SLASH_SWATCHES.blue,
      title: '파란색 글자',
      aliases: ['blue', '파란색', '파랑'],
      category: '색상 및 효과',
      action: (e, r) =>
        e.chain().focus().deleteRange(r).setColor(DOCUMENT_SLASH_SWATCHES.blue).run(),
    },
    {
      id: 'hl',
      icon: Highlighter,
      title: '노란색 형광펜',
      aliases: ['hl', '형광펜', '노란색', '노랑'],
      category: '색상 및 효과',
      action: (e, r) =>
        e
          .chain()
          .focus()
          .deleteRange(r)
          .toggleHighlight({ color: DOCUMENT_SLASH_SWATCHES.highlight })
          .run(),
    },
  ];

  useEffect(() => {
    const updateQuery = () => {
      const { $anchor } = editor.state.selection;
      const node = $anchor.parent;
      if (node.type.name === 'paragraph' && node.textContent.startsWith('/')) {
        setQuery(node.textContent.slice(1).toLowerCase());
      } else {
        setQuery('');
      }
    };
    editor.on('selectionUpdate', updateQuery);
    editor.on('update', updateQuery);
    return () => {
      editor.off('selectionUpdate', updateQuery);
      editor.off('update', updateQuery);
    };
  }, [editor]);

  const filteredCommands = SLASH_COMMANDS.filter((cmd) => {
    const q = query.replace(/\s+/g, '');
    if (!q) return true;
    return (
      cmd.id.includes(q) ||
      cmd.title.replace(/\s+/g, '').toLowerCase().includes(q) ||
      cmd.aliases.some((a) => a.includes(q))
    );
  });

  const groupedCommands = filteredCommands.reduce(
    (acc, cmd) => {
      if (!acc[cmd.category]) acc[cmd.category] = [];
      acc[cmd.category].push(cmd);
      return acc;
    },
    {} as Record<string, SlashCommandItem[]>,
  );

  const flatCommands = Object.values(groupedCommands).flat();
  const activeIndex =
    selection.query === query && flatCommands.length > 0
      ? Math.min(selection.index, flatCommands.length - 1)
      : 0;

  useEffect(() => {
    const handleKeyDown = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string }>).detail;
      if (flatCommands.length === 0) return;

      if (detail.key === 'ArrowDown') {
        const nextIndex = (activeIndex + 1) % flatCommands.length;
        setSelection({ query, index: nextIndex });
        scrollRef.current?.querySelectorAll('button')[nextIndex]?.scrollIntoView({ block: 'nearest' });
      } else if (detail.key === 'ArrowUp') {
        const nextIndex = (activeIndex - 1 + flatCommands.length) % flatCommands.length;
        setSelection({ query, index: nextIndex });
        scrollRef.current?.querySelectorAll('button')[nextIndex]?.scrollIntoView({ block: 'nearest' });
      } else if (detail.key === 'Enter') {
        const cmd = flatCommands[activeIndex];
        if (cmd) {
          const { $anchor } = editor.state.selection;
          const range = { from: $anchor.start(), to: $anchor.pos };
          cmd.action(editor, range);
        }
      }
    };
    window.addEventListener('slash-menu-keydown', handleKeyDown);
    return () => window.removeEventListener('slash-menu-keydown', handleKeyDown);
  }, [activeIndex, editor, flatCommands, query]);

  return (
    <FloatingMenu
      editor={editor}
      options={{ placement: 'bottom-start', offset: 8 }}
      shouldShow={({ state, view }) => {
        if (!view.hasFocus) return false;
        const { $anchor } = state.selection;
        const node = $anchor.parent;
        if (node.type.name !== 'paragraph' || !node.textContent.startsWith('/')) return false;
        if (node.textContent.startsWith('/ ')) return false;
        if (node.textContent.length > 20) return false;
        return true;
      }}
      className="flex ct-elevated rounded-[var(--ct-radius-card)] overflow-hidden p-1 gap-1"
    >
      <div className="max-h-64 overflow-y-auto hide-scrollbar flex flex-col p-1 w-64" ref={scrollRef}>
        {filteredCommands.length === 0 && (
          <div className="px-3 py-4 text-ct-meta text-center text-[var(--ct-text-muted)]">
            결과가 없습니다
          </div>
        )}
        {Object.entries(groupedCommands).map(([category, cmds]) => (
          <div key={category}>
            <div className="px-2 py-1 mt-1.5 first:mt-0 text-ct-micro font-semibold text-[var(--ct-text-muted)] border-t first:border-t-0 border-[var(--ct-border-hairline)] pt-2 first:pt-1">
              {category}
            </div>
            {cmds.map((cmd) => {
              const index = flatCommands.indexOf(cmd);
              const isSelected = index === activeIndex;
              const Icon = cmd.icon;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => {
                    const { $anchor } = editor.state.selection;
                    const range = { from: $anchor.start(), to: $anchor.pos };
                    cmd.action(editor, range);
                  }}
                  onMouseEnter={() => setSelection({ query, index })}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-1.5 text-ct-control font-medium rounded-[var(--ct-radius-control)] transition-colors text-left',
                    isSelected
                      ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                      : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                  )}
                >
                  {cmd.swatchHex ? (
                    <div
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                      style={{ backgroundColor: cmd.swatchHex }}
                    />
                  ) : (
                    <Icon
                      className={cn(
                        'w-3.5 h-3.5 shrink-0',
                        isSelected ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-muted)]',
                      )}
                    />
                  )}
                  <span className="truncate">{cmd.title}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </FloatingMenu>
  );
}
