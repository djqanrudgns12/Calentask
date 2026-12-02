'use client'

import React, { useRef, useEffect, useState, useCallback, useMemo, useSyncExternalStore } from 'react';
import { Workbook } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';
import './SpreadsheetBoard.css';
import { useShallow } from 'zustand/react/shallow';
import { useArchiveStore } from '@/store/useArchiveStore';
import { Download, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import LuckyExcel from 'luckyexcel';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { toast } from 'sonner';
import { MacIcon } from '@/components/system';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { format } from 'date-fns';

interface FortuneCell {
  f?: string;
  m?: string | number;
  v?: string | number | boolean | null;
}

interface FortuneCelldataItem {
  r: number;
  c: number;
  v: FortuneCell | string | number | boolean | null;
}

interface FortuneSheetData {
  name?: string;
  color?: string;
  status?: number;
  order?: number;
  celldata?: FortuneCelldataItem[];
  data?: (FortuneCell | string | number | boolean | null)[][];
  row?: number;
  column?: number;
  config?: Record<string, unknown>;
  id?: string;
  zoomRatio?: number;
}

interface WorkbookHandle {
  getAllSheets?: () => FortuneSheetData[];
}

function dataToCelldata(
  data: (FortuneCell | string | number | boolean | null)[][] | undefined,
): FortuneCelldataItem[] {
  if (!data) return [];
  const celldata: FortuneCelldataItem[] = [];
  data.forEach((row, r) => {
    if (!row) return;
    row.forEach((cell, c) => {
      if (cell !== null && cell !== undefined) {
        celldata.push({ r, c, v: cell });
      }
    });
  });
  return celldata;
}

function normalizeSheetForInit(sheet: FortuneSheetData): FortuneSheetData {
  const normalized = { ...sheet };
  if (normalized.data && !normalized.celldata) {
    normalized.celldata = dataToCelldata(normalized.data);
  }
  delete normalized.data;
  if (!normalized.celldata) {
    normalized.celldata = [];
  }
  return normalized;
}

const SHEET_SAVE_DELAY_MS = 1500;
const noopSubscribe = () => () => {};

export function SpreadsheetBoard() {
  const { activeTabId, tabs, spreadsheetData, updateSpreadsheetData, updateTab } = useArchiveStore(
    useShallow((s) => ({
      activeTabId: s.activeTabId,
      tabs: s.tabs,
      spreadsheetData: s.spreadsheetData,
      updateSpreadsheetData: s.updateSpreadsheetData,
      updateTab: s.updateTab,
    })),
  );
  const workbookRef = useRef<WorkbookHandle | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const currentTab = tabs.find((t) => t.id === activeTabId);
  const savedData = (activeTabId ? spreadsheetData[activeTabId] : null) as
    | FortuneSheetData[]
    | null;

  const [titleDraft, setTitleDraft] = useState<{ tabId: string; value: string } | null>(null);
  const localTitle =
    currentTab && titleDraft?.tabId === currentTab.id
      ? titleDraft.value
      : currentTab?.name || '스프레드시트';

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    if (activeTabId) {
      setTitleDraft({ tabId: activeTabId, value: newTitle });
      void updateTab(activeTabId, { name: newTitle });
    }
  };

  const [zoom, setZoom] = useState(100);
  // 파일을 가져오면 Workbook을 새 내용으로 다시 띄운다(FortuneSheet는 처음 마운트할 때만 data를 읽는다).
  const [importVersion, setImportVersion] = useState(0);

  // 저장 예약은 인스턴스마다 따로 둔다(모듈 전역 타이머는 다른 시트의 예약을 지워 편집이 유실됐다).
  const pendingSaveRef = useRef<{ tabId: string; data: unknown[] } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 예약된 편집을 바로 스토어에 저장한다. 확대 단계를 바꿔 시트를 다시 마운트하기 직전·화면을 떠날 때 부른다.
  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (pending) updateSpreadsheetData(pending.tabId, pending.data);
  }, [updateSpreadsheetData]);

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const zoomChange =
          Math.abs(e.deltaY) >= 50 ? -Math.sign(e.deltaY) * 10 : -e.deltaY * 0.5;
        flushPendingSave();
        setZoom((z) => Math.min(200, Math.max(50, Math.round(z + zoomChange))));
      } else {
        const target = e.target as HTMLElement;
        if (containerRef.current && containerRef.current.contains(target)) {
          const scrollY = containerRef.current.querySelector('.luckysheet-scrollbar-y') as HTMLElement | null;
          const scrollX = containerRef.current.querySelector('.luckysheet-scrollbar-x') as HTMLElement | null;

          if (scrollY || scrollX) {
            e.stopPropagation();
            e.preventDefault();

            const dampedDeltaY = e.deltaY * 0.25;
            const dampedDeltaX = e.deltaX * 0.25;

            if (scrollY && Math.abs(dampedDeltaY) > 0) {
              scrollY.scrollTop += dampedDeltaY;
            }
            if (scrollX && Math.abs(dampedDeltaX) > 0) {
              scrollX.scrollLeft += dampedDeltaX;
            }
          }
        }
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
        flushPendingSave();
        setZoom((currentZoom) => Math.min(200, Math.max(50, Math.round(currentZoom * ratio))));

        initialPinchDistance = currentDistance;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialPinchDistance = null;
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    document.addEventListener('touchstart', handleTouchStart, { passive: false, capture: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
    document.addEventListener('touchend', handleTouchEnd, { capture: true });

    return () => {
      document.removeEventListener('wheel', handleWheel, { capture: true });
      document.removeEventListener('touchstart', handleTouchStart, { capture: true });
      document.removeEventListener('touchmove', handleTouchMove, { capture: true });
      document.removeEventListener('touchend', handleTouchEnd, { capture: true });
    };
  }, [flushPendingSave]);

  const defaultData: FortuneSheetData[] = useMemo(
    () => [
      {
        name: 'Sheet1',
        color: '',
        status: 1,
        order: 0,
        celldata: [],
        row: 100,
        column: 20,
        config: {},
        id: 'sheet_01',
      },
    ],
    [],
  );

  const sheetData = useMemo(() => {
    let result = defaultData;
    if (savedData && savedData.length > 0) {
      result = savedData.map(normalizeSheetForInit);
    }
    return result.map((sheet) => ({
      ...sheet,
      zoomRatio: zoom / 100,
    }));
  }, [savedData, defaultData, zoom]);

  const handleOnChange = useCallback(
    (updatedData: unknown) => {
      if (!activeTabId) return;
      pendingSaveRef.current = { tabId: activeTabId, data: updatedData as FortuneSheetData[] };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushPendingSave, SHEET_SAVE_DELAY_MS);
    },
    [activeTabId, flushPendingSave],
  );

  // 탭 전환·잠금·화면 이동으로 사라질 때 예약된 편집을 버리지 않고 바로 저장한다.
  useEffect(() => flushPendingSave, [flushPendingSave]);

  const handleImport = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !activeTabId) return;

      LuckyExcel.transformExcelToLucky(file, (exportJson: { sheets?: FortuneSheetData[] }) => {
        if (!exportJson.sheets || exportJson.sheets.length === 0) {
          toast.error('파일을 읽을 수 없습니다. 올바른 .xlsx 파일인지 확인해 주세요.');
          return;
        }
        // 가져온 시트가 대기 중이던 이전 편집 저장에 덮이지 않게 예약을 지운다.
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
        updateSpreadsheetData(activeTabId, exportJson.sheets);
        // FortuneSheet는 처음 마운트할 때만 data를 읽으므로 새 내용으로 다시 띄운다.
        setImportVersion((version) => version + 1);
        toast.success('스프레드시트를 가져왔습니다.');
      });
      e.target.value = '';
    },
    [activeTabId, updateSpreadsheetData],
  );

  const handleExport = useCallback(() => {
    const wb = XLSX.utils.book_new();
    let sheets: FortuneSheetData[] | null = null;
    try {
      if (workbookRef.current?.getAllSheets) {
        sheets = workbookRef.current.getAllSheets();
      }
    } catch {
      // ref 접근 실패 시 저장된 시트 데이터로 폴백
    }

    const sourceData = sheets || sheetData;
    if (!sourceData || sourceData.length === 0) return;

    sourceData.forEach((sheet) => {
      const wsData: (string | number | boolean | null)[][] = [];
      if (sheet.data) {
        sheet.data.forEach((row) => {
          const rowData: (string | number | boolean | null)[] = [];
          if (row) {
            row.forEach((cell) => {
              if (cell && typeof cell === 'object') {
                rowData.push(cell.f ? cell.f : cell.m !== undefined ? cell.m : cell.v ?? null);
              } else {
                rowData.push(cell ?? null);
              }
            });
          }
          wsData.push(rowData);
        });
      } else if (sheet.celldata) {
        let maxR = 0;
        let maxC = 0;
        sheet.celldata.forEach((cell) => {
          if (cell.r > maxR) maxR = cell.r;
          if (cell.c > maxC) maxC = cell.c;
        });
        for (let r = 0; r <= maxR; r++) {
          wsData.push(new Array(maxC + 1).fill(null));
        }
        sheet.celldata.forEach((cell) => {
          const v = cell.v;
          if (v && typeof v === 'object') {
            wsData[cell.r][cell.c] = v.f ? v.f : v.m !== undefined ? v.m : v.v ?? null;
          } else {
            wsData[cell.r][cell.c] = v ?? null;
          }
        });
      }
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const sheetName = (sheet.name || 'Sheet1').substring(0, 31);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });

    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/octet-stream' });
    // toISOString()은 UTC라 한국 시간 0~9시에는 전날 날짜가 된다. 로컬 날짜로 이름을 붙인다.
    saveAs(blob, `${localTitle || 'spreadsheet'}_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
  }, [localTitle, sheetData]);

  useEffect(() => {
    const onExportEvent = (e: Event) => {
      const custom = e as CustomEvent<{ tabId?: string }>;
      if (custom.detail?.tabId === activeTabId) {
        handleExport();
      }
    };
    window.addEventListener('calentask:note-export', onExportEvent);
    return () => window.removeEventListener('calentask:note-export', onExportEvent);
  }, [activeTabId, handleExport]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && (e.key === 'k' || e.key === 'n')) return;
    e.stopPropagation();
  }, []);

  if (!isClient) return null;

  return (
    <TooltipProvider delay={300}>
      <div
        className="w-full h-full flex flex-col relative spreadsheet-container overflow-hidden bg-[var(--ct-bg-canvas)]"
        ref={containerRef}
      >
        {/* 툴바 */}
        <div className="px-3 md:px-4 h-12 bg-[var(--ct-bg-canvas)] flex items-center justify-between gap-3 shrink-0 border-b border-[var(--ct-border-hairline)] z-10">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <MacIcon kind="board-sheet" size={20} />
            <Input
              type="text"
              value={localTitle}
              onChange={handleTitleChange}
              onBlur={() => setTitleDraft(null)}
              className="h-8 text-ct-body font-semibold bg-transparent border-transparent hover:border-[var(--ct-border-hairline)] focus-visible:bg-[var(--ct-bg-canvas)] max-w-[240px]"
              placeholder="스프레드시트 이름"
            />
          </div>

          <div className="flex gap-2.5 items-center shrink-0">
            <div className="hidden md:flex items-center gap-0.5 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-control)] px-1 py-0.5 border border-[var(--ct-border-hairline)]">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      flushPendingSave();
                      setZoom((z) => Math.max(50, z - 10));
                    }}
                    className="p-0.5 hover:bg-[var(--ct-bg-hover)] rounded text-[var(--ct-text-secondary)] transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>축소</TooltipContent>
              </Tooltip>
              <span className="text-ct-micro font-semibold w-11 text-center text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                {zoom}%
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      flushPendingSave();
                      setZoom((z) => Math.min(200, z + 10));
                    }}
                    className="p-0.5 hover:bg-[var(--ct-bg-hover)] rounded text-[var(--ct-text-secondary)] transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>확대</TooltipContent>
              </Tooltip>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] text-ct-control-sm font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden md:inline">가져오기</span>
                <input type="file" accept=".xlsx" className="hidden" onChange={handleImport} />
              </label>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleExport}
                className="whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">내보내기</span>
              </Button>
            </div>
          </div>
        </div>

        {/* 시트 캔버스 */}
        <div
          className="flex-1 w-full relative overflow-hidden bg-[var(--ct-bg-canvas)]"
          style={{ minHeight: 0 }}
          onKeyDown={handleKeyDown}
        >
          <div className="fortune-sheet-wrapper w-full h-full relative">
            <Workbook
              key={`workbook-${zoom}-${importVersion}`}
              // @ts-expect-error FortuneSheet WorkbookInstance ref aligns with getAllSheets()
              ref={workbookRef}
              // @ts-expect-error FortuneSheet Sheet type allows normalized celldata
              data={sheetData}
              onChange={handleOnChange}
              lang="ko"
            />
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
