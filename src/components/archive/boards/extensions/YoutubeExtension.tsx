import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Film as YoutubeIcon } from 'lucide-react';
import { useState } from 'react';
import ReactPlayer from 'react-player';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const YoutubeComponent = (props: ReactNodeViewProps) => {
  const src = String(props.node.attrs.src || '');
  const [inputUrl, setInputUrl] = useState(src);
  const [isEditing, setIsEditing] = useState(!src);

  const handleSave = () => {
    if (inputUrl.trim()) {
      props.updateAttributes({ src: inputUrl.trim() });
      setIsEditing(false);
    }
  };

  return (
    <NodeViewWrapper className="my-4" data-type="custom-youtube">
      {isEditing ? (
        <div className="flex items-center gap-2 p-3 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)]">
          <YoutubeIcon className="w-4 h-4 text-[var(--ct-text-muted)] shrink-0" />
          <Input
            autoFocus
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
            placeholder="유튜브 영상 링크를 붙여넣고 Enter를 누르세요..."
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
      ) : (
        <div
          className="relative group overflow-hidden rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] aspect-video w-full"
          contentEditable={false}
        >
          <ReactPlayer src={src} width="100%" height="100%" controls />
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setInputUrl(src);
              setIsEditing(true);
            }}
            className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-[var(--ct-shadow-xs)] z-10 whitespace-nowrap shrink-0"
          >
            수정
          </Button>
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const CustomYoutube = Node.create({
  name: 'customYoutube',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="custom-youtube"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'custom-youtube', class: 'custom-youtube' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(YoutubeComponent);
  },

  addCommands() {
    return {
      setCustomYoutube:
        () =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { src: '' },
          });
        },
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    customYoutube: {
      setCustomYoutube: () => ReturnType;
    };
  }
}
