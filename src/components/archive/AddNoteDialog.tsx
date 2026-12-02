'use client'

import { useState } from 'react';
import { useArchiveStore } from '@/store/useArchiveStore';
import { MacIcon, UiIcon, type MacIconKind } from '@/components/system';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export interface BoardTemplateSpec {
  id: 'list' | 'canvas' | 'masonry' | 'table' | 'kanban' | 'journal' | 'graph' | 'calendar';
  name: string;
  shortLabel: string;
  macIcon: MacIconKind;
  desc: string;
}

export const ARCHIVE_BOARD_TYPES: readonly BoardTemplateSpec[] = [
  {
    id: 'list',
    name: '문서 (Doc)',
    shortLabel: '문서',
    macIcon: 'board-document',
    desc: '텍스트 기반의 자유로운 줄글 노트',
  },
  {
    id: 'canvas',
    name: '캔버스',
    shortLabel: '캔버스',
    macIcon: 'board-canvas',
    desc: '무한한 자유도의 화이트보드',
  },
  {
    id: 'masonry',
    name: '비주얼 갤러리',
    shortLabel: '갤러리',
    macIcon: 'board-gallery',
    desc: '이미지 및 파일 기반 영감 보드',
  },
  {
    id: 'table',
    name: '스프레드시트',
    shortLabel: '시트',
    macIcon: 'board-sheet',
    desc: '표와 수식 기반 데이터 정리',
  },
  {
    id: 'kanban',
    name: '미디어 라이브러리',
    shortLabel: '미디어',
    macIcon: 'board-media',
    desc: '유튜브 등 미디어 시청 및 아카이브',
  },
  {
    id: 'journal',
    name: '저널',
    shortLabel: '저널',
    macIcon: 'board-journal',
    desc: '시간 순으로 기록하는 다이어리',
  },
  {
    id: 'graph',
    name: '시냅스 그래프',
    shortLabel: '그래프',
    macIcon: 'board-graph',
    desc: '지식과 노트를 잇는 관계망',
  },
  {
    id: 'calendar',
    name: '일정 캘린더',
    shortLabel: '캘린더',
    macIcon: 'board-calendar',
    desc: '타임블록으로 정리하는 보드 일정',
  },
] as const;

export function getBoardTemplateSpec(boardType?: string | null): BoardTemplateSpec {
  return ARCHIVE_BOARD_TYPES.find((t) => t.id === boardType) ?? ARCHIVE_BOARD_TYPES[0];
}

export function AddNoteDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [selectedType, setSelectedType] = useState<BoardTemplateSpec['id']>('list');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const addTab = useArchiveStore(state => state.addTab);

  const handleAdd = async () => {
    if (!name.trim() || isSubmitting) return;
    setIsSubmitting(true);

    let created = false;
    try {
      created = await addTab({
        name: name.trim(),
        board_type: selectedType,
      });
    } finally {
      setIsSubmitting(false);
    }

    // 만들지 못했으면 대화상자와 입력을 그대로 둔다(스토어가 오류를 알린다).
    if (!created) return;
    onClose();
    setName('');
    setSelectedType('list');
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>새 노트 추가</DialogTitle>
          <DialogDescription>어떤 형태의 보드로 시작할까요?</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto pr-0.5 max-h-[60dvh]">
          <div className="space-y-1.5">
            <Label htmlFor="new-note-title" className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
              노트 제목
            </Label>
            <Input
              id="new-note-title"
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim() && !isSubmitting) {
                  e.preventDefault();
                  void handleAdd();
                }
              }}
              placeholder="예: 프로젝트 알파 아키텍처 구상"
              className="h-9 text-ct-body font-medium"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
              보드 템플릿 선택 (8종)
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ARCHIVE_BOARD_TYPES.map((type) => {
                const isSelected = selectedType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => setSelectedType(type.id)}
                    className={cn(
                      'relative flex items-start gap-3 p-3 rounded-[var(--ct-radius-card)] border text-left transition-[background-color,border-color] duration-[120ms]',
                      isSelected
                        ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                        : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)]',
                    )}
                  >
                    <MacIcon kind={type.macIcon} size={30} />
                    <div className="flex-1 min-w-0 pr-5">
                      <div className="text-ct-control font-semibold text-[var(--ct-text-primary)] truncate">
                        {type.name}
                      </div>
                      <p className="text-ct-meta text-[var(--ct-text-muted)] leading-snug mt-0.5 line-clamp-2">
                        {type.desc}
                      </p>
                    </div>
                    {isSelected && (
                      <span className="absolute top-2.5 right-2.5 text-[var(--ct-accent)]">
                        <UiIcon name="check" size={14} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="whitespace-nowrap shrink-0"
          >
            취소
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleAdd}
            disabled={!name.trim() || isSubmitting}
            className="whitespace-nowrap shrink-0"
          >
            생성하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
