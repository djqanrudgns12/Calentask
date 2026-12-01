import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent } from '@tiptap/react';
import { Lightbulb } from 'lucide-react';

const CalloutComponent = () => {
  return (
    <NodeViewWrapper className="flex gap-3 p-4 my-4 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)]">
      <div className="shrink-0 pt-0.5" contentEditable={false}>
        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]">
          <Lightbulb className="w-3.5 h-3.5" />
        </div>
      </div>
      <NodeViewContent className="flex-1 min-w-0 text-[var(--ct-text-primary)]" />
    </NodeViewWrapper>
  );
};

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'callout' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutComponent);
  },

  addCommands() {
    return {
      setCallout:
        () =>
        ({ commands }) => {
          return commands.wrapIn(this.name);
        },
      toggleCallout:
        () =>
        ({ commands }) => {
          return commands.toggleNode(this.name, 'paragraph');
        },
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      setCallout: () => ReturnType;
      toggleCallout: () => ReturnType;
    };
  }
}
