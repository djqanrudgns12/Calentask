import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent, type ReactNodeViewProps } from '@tiptap/react';
import { ChevronRight, ChevronDown } from 'lucide-react';

const ToggleComponent = (props: ReactNodeViewProps) => {
  const isOpen = Boolean(props.node.attrs.isOpen);
  const title = String(props.node.attrs.title || '');

  return (
    <NodeViewWrapper
      className="my-2.5 border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] bg-[var(--ct-bg-canvas)] overflow-hidden"
      data-type="toggle"
    >
      <div className="flex items-center gap-2 px-3 py-2 bg-[var(--ct-bg-well)] border-b border-[var(--ct-border-hairline)]">
        <button
          type="button"
          onClick={() => props.updateAttributes({ isOpen: !isOpen })}
          className="p-0.5 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-secondary)] transition-colors shrink-0 outline-none"
          contentEditable={false}
          aria-label={isOpen ? '토글 접기' : '토글 펼치기'}
        >
          {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <div
          className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] flex-1 outline-none min-w-0 truncate"
          contentEditable={true}
          suppressContentEditableWarning
          onBlur={(e) => {
            props.updateAttributes({ title: e.currentTarget.textContent || '토글 영역' });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!isOpen) {
                props.updateAttributes({ isOpen: true });
              }
            }
          }}
        >
          {title}
        </div>
      </div>
      {isOpen && (
        <div className="p-3 bg-[var(--ct-bg-canvas)]">
          <NodeViewContent className="min-h-[20px]" />
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const Toggle = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      isOpen: { default: true },
      title: { default: '토글 영역 (클릭하여 열기/닫기)' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="toggle"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toggle', class: 'toggle' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleComponent);
  },

  addCommands() {
    return {
      setToggle:
        () =>
        ({ commands }) => {
          return commands.wrapIn(this.name);
        },
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    toggle: {
      setToggle: () => ReturnType;
    };
  }
}
