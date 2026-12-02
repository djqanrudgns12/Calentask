import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Link2, ExternalLink, Globe } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * 아카이브 노트 에디터 내 북마크(웹 링크) 블록 컴포넌트
 *
 * 기존 url만 저장하던 구조에서 title, icon, description을 추가하여
 * 크롬 북마크 가져오기와 동일한 퀄리티의 링크 시각화를 제공합니다.
 *
 * 하위 호환성: 기존에 url만 저장된 레거시 노드도 정상 동작 (속성 기본값 처리)
 */
const BookmarkComponent = (props: ReactNodeViewProps) => {
  const url = String(props.node.attrs.url || '');
  const savedTitle = String(props.node.attrs.title || '');
  const savedIcon = String(props.node.attrs.icon || '');
  const savedDescription = String(props.node.attrs.description || '');

  const [inputUrl, setInputUrl] = useState(url);
  const [inputTitle, setInputTitle] = useState(savedTitle);
  const [isEditing, setIsEditing] = useState(!url);

  const handleSave = () => {
    props.updateAttributes({
      url: inputUrl.trim(),
      title: inputTitle.trim(),
    });
    setIsEditing(false);
  };

  // URL에서 도메인명만 추출하는 헬퍼
  const getDomain = (u: string) => {
    try {
      return new URL(u).hostname;
    } catch {
      return u;
    }
  };

  return (
    <NodeViewWrapper className="my-4" data-type="bookmark">
      {isEditing ? (
        <div className="flex flex-col gap-2.5 p-3.5 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)]">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[var(--ct-text-muted)] shrink-0" />
            <Input
              autoFocus
              type="url"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              placeholder="웹 링크를 붙여넣고 Enter를 누르세요..."
              className="flex-1"
            />
          </div>
          <div className="flex items-center gap-2 pl-6">
            <Input
              type="text"
              value={inputTitle}
              onChange={(e) => setInputTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              placeholder="제목 (선택사항)"
              className="flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="accent"
              onClick={handleSave}
              className="whitespace-nowrap shrink-0"
            >
              저장
            </Button>
          </div>
        </div>
      ) : (
        /* 카드형 링크 뷰 — 파비콘, 제목, URL, 설명을 풍부하게 표시 */
        <div className="relative group cursor-pointer" contentEditable={false}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3.5 p-3.5 bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors no-underline"
          >
            {/* 파비콘 영역 */}
            <div className="w-10 h-10 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-control)] flex items-center justify-center shrink-0 border border-[var(--ct-border-hairline)]">
              {savedIcon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={savedIcon}
                  alt=""
                  className="w-5 h-5"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <Globe className="w-4 h-4 text-[var(--ct-text-muted)]" />
              )}
            </div>

            {/* 텍스트 영역 */}
            <div className="flex-1 min-w-0">
              <h4 className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate flex items-center gap-1.5 min-w-0">
                <ExternalLink className="w-3.5 h-3.5 text-[var(--ct-text-muted)] group-hover:text-[var(--ct-accent)] transition-colors shrink-0" />
                <span className="truncate">{savedTitle || '웹 북마크'}</span>
              </h4>
              <p className="text-ct-meta text-[var(--ct-text-muted)] truncate mt-0.5">{getDomain(url)}</p>
              {savedDescription && (
                <p className="text-ct-meta text-[var(--ct-text-secondary)] truncate mt-0.5">{savedDescription}</p>
              )}
            </div>
          </a>

          {/* 수정 버튼 — 호버 시 표시 */}
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setInputUrl(url);
              setInputTitle(savedTitle);
              setIsEditing(true);
            }}
            className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-[var(--ct-shadow-xs)] whitespace-nowrap shrink-0"
          >
            수정
          </Button>
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      url: { default: '' },
      title: { default: '' },
      icon: { default: '' },
      description: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="bookmark"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'bookmark', class: 'bookmark' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BookmarkComponent);
  },

  addCommands() {
    return {
      setBookmark:
        () =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { url: '' },
          });
        },
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    bookmark: {
      setBookmark: () => ReturnType;
    };
  }
}
