'use client'

import { useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import type { DateSelectArg, EventClickArg, EventDropArg } from '@fullcalendar/core';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { ConfirmAlertDialog, MacIcon } from '@/components/system';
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

const EMPTY_ARRAY: BoardItem[] = [];

export function CalendarBoard() {
  const { activeTabId, items: storeItems, updateItem, addItem, deleteItem } = useArchiveStore(
    useShallow((s) => ({
      activeTabId: s.activeTabId,
      items: s.items,
      updateItem: s.updateItem,
      addItem: s.addItem,
      deleteItem: s.deleteItem,
    })),
  );
  const items = activeTabId ? storeItems[activeTabId] || EMPTY_ARRAY : EMPTY_ARRAY;

  const [pendingSelection, setPendingSelection] = useState<{
    startStr: string;
    endStr: string;
    allDay: boolean;
  } | null>(null);
  const [newEventTitle, setNewEventTitle] = useState('');
  const [deletingEvent, setDeletingEvent] = useState<{ id: string; title: string } | null>(null);

  const events = items.map((item) => ({
    id: item.id,
    title: item.title || '새 일정',
    start: (item.data?.start as string | undefined) || item.createdAt,
    end: (item.data?.end as string | undefined) || undefined,
    allDay: item.data?.allDay !== false,
    extendedProps: {
      content: item.content,
      tags: item.tags,
      status: item.status,
    },
    backgroundColor:
      item.status === 'done'
        ? 'var(--ct-success)'
        : item.status === 'in-progress'
          ? 'var(--ct-warning)'
          : 'var(--ct-accent)',
    borderColor: 'transparent',
    textColor: 'var(--ct-accent-fg)',
  }));

  const handleEventDrop = (info: EventDropArg) => {
    if (!activeTabId) return;
    const target = items.find((i) => i.id === info.event.id);
    void updateItem(activeTabId, info.event.id, {
      data: {
        ...target?.data,
        start: info.event.startStr,
        end: info.event.endStr || undefined,
        allDay: info.event.allDay,
      },
    });
  };

  const handleEventResize = (info: EventResizeDoneArg) => {
    if (!activeTabId) return;
    const target = items.find((i) => i.id === info.event.id);
    void updateItem(activeTabId, info.event.id, {
      data: {
        ...target?.data,
        start: info.event.startStr,
        end: info.event.endStr || undefined,
        allDay: info.event.allDay,
      },
    });
  };

  const handleDateSelect = (selectInfo: DateSelectArg) => {
    if (!activeTabId) return;
    selectInfo.view.calendar.unselect();
    setNewEventTitle('');
    setPendingSelection({
      startStr: selectInfo.startStr,
      endStr: selectInfo.endStr,
      allDay: selectInfo.allDay,
    });
  };

  const handleCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTabId || !pendingSelection || !newEventTitle.trim()) return;
    void addItem(activeTabId, {
      title: newEventTitle.trim(),
      status: 'todo',
      data: {
        start: pendingSelection.startStr,
        end: pendingSelection.endStr,
        allDay: pendingSelection.allDay,
      },
    });
    setPendingSelection(null);
    setNewEventTitle('');
  };

  const handleEventClick = (clickInfo: EventClickArg) => {
    setDeletingEvent({
      id: clickInfo.event.id,
      title: clickInfo.event.title,
    });
  };

  return (
    <div className="w-full h-full bg-[var(--ct-bg-canvas)] p-4 md:p-6 overflow-y-auto hide-scrollbar flex flex-col">
      <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-[var(--ct-border-hairline)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <MacIcon kind="board-calendar" size={28} />
          <div className="min-w-0">
            <h2 className="font-display text-ct-panel font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] truncate">
              일정 캘린더
            </h2>
            <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
              시간을 드래그해 새 타임블록을 추가하거나 일정을 옮기세요.
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-[560px] fc-theme-custom">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay',
          }}
          initialView="timeGridWeek"
          editable={true}
          selectable={true}
          selectMirror={true}
          dayMaxEvents={true}
          weekends={true}
          events={events}
          select={handleDateSelect}
          eventClick={handleEventClick}
          eventDrop={handleEventDrop}
          eventResize={handleEventResize}
          height="100%"
          slotMinTime="06:00:00"
          slotMaxTime="24:00:00"
          allDayText="종일"
          buttonText={{
            today: '오늘',
            month: '월간',
            week: '주간',
            day: '일간',
            list: '목록',
          }}
          locale="ko"
        />
      </div>

      <Dialog
        open={Boolean(pendingSelection)}
        onOpenChange={(open) => {
          if (!open) setPendingSelection(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>새 보드 일정</DialogTitle>
            <DialogDescription>선택한 시간대에 추가할 일정 제목을 입력하세요.</DialogDescription>
          </DialogHeader>
          <form id="calendar-board-create" onSubmit={handleCreateEvent} className="space-y-2">
            <Label htmlFor="calendar-board-title" className="text-ct-control font-semibold">
              일정 제목
            </Label>
            <Input
              id="calendar-board-title"
              autoFocus
              value={newEventTitle}
              onChange={(e) => setNewEventTitle(e.target.value)}
              placeholder="예: 집중 작업 블록"
            />
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPendingSelection(null)}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
            <Button
              type="submit"
              form="calendar-board-create"
              variant="default"
              size="sm"
              disabled={!newEventTitle.trim()}
              className="whitespace-nowrap shrink-0"
            >
              추가
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmAlertDialog
        open={Boolean(deletingEvent)}
        onOpenChange={(open) => {
          if (!open) setDeletingEvent(null);
        }}
        title="일정을 삭제할까요?"
        description={deletingEvent ? `'${deletingEvent.title}' 일정을 보드에서 삭제합니다.` : undefined}
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (activeTabId && deletingEvent) {
            void deleteItem(activeTabId, deletingEvent.id);
          }
          setDeletingEvent(null);
        }}
      />

      <style jsx global>{`
        .fc-theme-custom .fc-toolbar-title {
          font-size: 1rem !important;
          font-weight: 700 !important;
          color: var(--ct-text-primary) !important;
        }
        .fc-theme-custom .fc-button-primary {
          background-color: var(--ct-bg-well) !important;
          border-color: var(--ct-border-hairline) !important;
          color: var(--ct-text-secondary) !important;
          font-size: 12px !important;
          font-weight: 600 !important;
          border-radius: var(--ct-radius-control) !important;
          text-transform: capitalize !important;
          transition: all 0.15s;
          box-shadow: none !important;
        }
        .fc-theme-custom .fc-button-primary:hover {
          background-color: var(--ct-bg-hover) !important;
          color: var(--ct-text-primary) !important;
        }
        .fc-theme-custom .fc-button-active {
          background-color: var(--ct-cta-bg) !important;
          border-color: var(--ct-cta-bg) !important;
          color: var(--ct-cta-fg) !important;
        }
        .fc-theme-custom .fc-event {
          border-radius: 5px !important;
          padding: 2px 5px !important;
          font-size: 11.5px !important;
          font-weight: 600 !important;
          cursor: grab !important;
          box-shadow: var(--ct-shadow-xs);
        }
        .fc-theme-custom .fc-event:active {
          cursor: grabbing !important;
        }
        .fc-theme-custom .fc-col-header-cell-cushion {
          color: var(--ct-text-muted);
          font-size: 11.5px;
          font-weight: 600;
          padding: 6px 0;
        }
        .fc-theme-custom .fc-scrollgrid {
          border-radius: var(--ct-radius-card);
          overflow: hidden;
          border-color: var(--ct-border-hairline) !important;
        }
        .fc-theme-custom th,
        .fc-theme-custom td {
          border-color: var(--ct-border-hairline) !important;
        }
        .fc-theme-custom .fc-timegrid-slot {
          height: 2.75em !important;
        }
        .fc-theme-custom .fc-timegrid-axis-cushion,
        .fc-theme-custom .fc-timegrid-slot-label-cushion {
          color: var(--ct-text-muted);
          font-size: 11px;
          font-variant-numeric: tabular-nums;
        }
      `}</style>
    </div>
  );
}
