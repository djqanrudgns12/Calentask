import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Sigma } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const MathComponent = (props: ReactNodeViewProps) => {
  const equation = String(props.node.attrs.equation || '');
  const [inputEq, setInputEq] = useState(equation);
  const [isEditing, setIsEditing] = useState(!equation);
  const katexRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isEditing && katexRef.current) {
      try {
        katex.render(equation, katexRef.current, {
          throwOnError: false,
          displayMode: true,
        });
      } catch (e) {
        console.error(e);
      }
    }
  }, [equation, isEditing]);

  const handleSave = () => {
    if (inputEq.trim()) {
      props.updateAttributes({ equation: inputEq.trim() });
      setIsEditing(false);
    }
  };

  return (
    <NodeViewWrapper className="my-4" data-type="custom-math">
      {isEditing ? (
        <div className="flex flex-col gap-2.5 p-3.5 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)]">
          <div className="flex gap-2 items-center">
            <Sigma className="w-4 h-4 text-[var(--ct-text-muted)] shrink-0" />
            <Input
              autoFocus
              type="text"
              value={inputEq}
              onChange={(e) => setInputEq(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              placeholder="KaTeX 수식을 입력하고 Enter를 누르세요 (예: E = mc^2)"
              className="flex-1 font-mono text-ct-control"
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
          {inputEq && (
            <div
              className="p-3 bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] text-center overflow-x-auto min-h-[40px]"
              ref={(el) => {
                if (el) {
                  try {
                    katex.render(inputEq, el, { throwOnError: false, displayMode: true });
                  } catch {
                    // 미리보기 중 잘못된 수식 구문은 무시
                  }
                }
              }}
            />
          )}
        </div>
      ) : (
        <div
          className="relative group overflow-x-auto rounded-[var(--ct-radius-card)] border border-transparent hover:border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-well)] p-4 min-h-[60px] flex items-center justify-center cursor-pointer transition-colors"
          onClick={() => {
            setInputEq(equation);
            setIsEditing(true);
          }}
        >
          <div ref={katexRef} className="w-full text-center text-[var(--ct-text-primary)]" />
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              setInputEq(equation);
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

export const CustomMath = Node.create({
  name: 'customMath',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      equation: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="custom-math"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'custom-math', class: 'custom-math' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathComponent);
  },

  addCommands() {
    return {
      setCustomMath:
        () =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { equation: '' },
          });
        },
    };
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    customMath: {
      setCustomMath: () => ReturnType;
    };
  }
}
