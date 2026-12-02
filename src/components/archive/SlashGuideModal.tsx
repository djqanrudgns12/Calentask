'use client'

import { PenTool, ListTodo, Palette, MonitorPlay, Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { MacIcon, SurfaceWell } from '@/components/system';
import { ARCHIVE_BOARD_TYPES } from './AddNoteDialog';

interface SlashGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SLASH_SECTIONS = [
  {
    title: '글의 뼈대 잡기',
    icon: PenTool,
    items: [
      { cmd: '/h1', label: '큰 제목', desc: '문서의 가장 큰 주제를 적을 때 사용합니다.' },
      { cmd: '/h2', label: '중간 제목', desc: '소주제를 나눌 때 사용합니다.' },
      { cmd: '/h3', label: '작은 제목', desc: '더 작은 단락을 나눌 때 사용합니다.' },
      { cmd: '/div', label: '구분선', desc: '얇은 선을 그어 내용을 시각적으로 분리합니다.' },
    ],
  },
  {
    title: '꼼꼼한 메모와 정리',
    icon: ListTodo,
    items: [
      { cmd: '/todo', label: '할 일 목록', desc: '클릭해서 체크할 수 있는 체크리스트를 만듭니다.' },
      { cmd: '/bullet', label: '글머리 기호', desc: '점 기호로 시작하는 목록을 만듭니다.' },
      { cmd: '/num', label: '번호 매기기', desc: '숫자가 자동으로 붙는 목록을 만듭니다.' },
      { cmd: '/table', label: '표(Table)', desc: '데이터를 표 형식으로 정리합니다.' },
    ],
  },
  {
    title: '강조와 서식',
    icon: Palette,
    items: [
      { cmd: '/quote', label: '인용구', desc: '중요한 문장을 세로선과 함께 강조합니다.' },
      { cmd: '/callout', label: '콜아웃', desc: '알림 아이콘과 배경이 있는 강조 박스를 만듭니다.' },
      { cmd: '/toggle', label: '토글 목록', desc: '긴 내용을 접었다 펼 수 있는 영역을 만듭니다.' },
      { cmd: '/red', label: '빨간색 글자', desc: '글자 색상을 강조용 빨간색으로 바꿉니다.' },
      { cmd: '/blue', label: '파란색 글자', desc: '글자 색상을 강조용 파란색으로 바꿉니다.' },
      { cmd: '/hl', label: '노란색 형광펜', desc: '배경에 형광펜 하이라이트를 적용합니다.' },
    ],
  },
  {
    title: '미디어 및 데이터 블록',
    icon: MonitorPlay,
    items: [
      { cmd: '/bookmark', label: '웹 북마크', desc: 'URL을 링크 카드로 임베드합니다.' },
      { cmd: '/image', label: '이미지 삽입', desc: '문서 중간에 이미지를 추가합니다.' },
      { cmd: '/youtube', label: '유튜브 영상', desc: '문서 안에서 바로 재생되는 영상을 넣습니다.' },
      { cmd: '/code', label: '코드 블록', desc: '고정폭 코드 스니펫 영역을 만듭니다.' },
      { cmd: '/math', label: '수식(Math)', desc: 'KaTeX 기반 수식 블록을 삽입합니다.' },
    ],
  },
] as const;

export function SlashGuideModal({ isOpen, onClose }: SlashGuideModalProps) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <MacIcon kind="board-document" size={30} />
            <div className="min-w-0">
              <DialogTitle>슬래시(/) 명령어 가이드</DialogTitle>
              <DialogDescription>
                빈 줄에 <code className="font-mono text-ct-micro px-1 py-0.5 rounded bg-[var(--ct-bg-subtle)] text-[var(--ct-accent)]">/</code> 를 입력해 빠르게 블록을 삽입하세요.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1 max-h-[60dvh]">
          {SLASH_SECTIONS.map((section) => {
            const SectionIcon = section.icon;
            return (
              <section key={section.title} className="space-y-2.5">
                <h3 className="flex items-center gap-2 text-ct-body font-semibold text-[var(--ct-text-primary)] pb-1.5 border-b border-[var(--ct-border-hairline)]">
                  <SectionIcon className="w-4 h-4 text-[var(--ct-accent)] shrink-0" />
                  <span>{section.title}</span>
                </h3>
                <ul className="space-y-2">
                  {section.items.map((item) => (
                    <li key={item.cmd} className="flex items-baseline gap-2.5 text-ct-control">
                      <code className="w-22 shrink-0 text-center px-1.5 py-0.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] font-mono text-ct-micro font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                        {item.cmd}
                      </code>
                      <span className="text-[var(--ct-text-secondary)] min-w-0">
                        <strong className="font-semibold text-[var(--ct-text-primary)]">{item.label}</strong>
                        <span className="mx-1.5 text-[var(--ct-text-muted)]">-</span>
                        {item.desc}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <section className="space-y-2">
            <h3 className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              아카이브 보드 8종
            </h3>
            <SurfaceWell className="p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ARCHIVE_BOARD_TYPES.map((board) => (
                <div
                  key={board.id}
                  className="flex items-center gap-2 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] px-2 py-1.5 min-w-0"
                >
                  <MacIcon kind={board.macIcon} size={20} />
                  <span className="text-ct-meta font-medium text-[var(--ct-text-primary)] truncate">
                    {board.shortLabel}
                  </span>
                </div>
              ))}
            </SurfaceWell>
          </section>
        </div>

        <DialogFooter className="sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-ct-meta text-[var(--ct-text-muted)]">
            <Keyboard className="w-4 h-4 shrink-0" />
            <span>에디터에서 <strong className="text-[var(--ct-text-primary)]">/</strong> 입력으로 메뉴 열기</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="whitespace-nowrap shrink-0">
            닫기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
