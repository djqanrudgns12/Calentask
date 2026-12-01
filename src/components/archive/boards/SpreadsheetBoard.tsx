'use client'

import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { Workbook } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';
import './SpreadsheetBoard.css';
import { useArchiveStore } from '@/store/useArchiveStore';
import { Download, Upload, ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import LuckyExcel from 'luckyexcel';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

// ============================================================
// 헬퍼: data(2D 밀집 배열) → celldata(희소 배열) 변환
// ============================================================
function dataToCelldata(data: any[][] | undefined): any[] {
  if (!data) return [];
  const celldata: any[] = [];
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

// ============================================================
// 헬퍼: 저장된 시트 데이터를 FortuneSheet 초기화 형식으로 정규화
// ============================================================
function normalizeSheetForInit(sheet: any): any {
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

export function SpreadsheetBoard() {
  const { activeTabId, tabs, spreadsheetData, updateSpreadsheetData, updateTab } = useArchiveStore();
  const workbookRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [isClient, setIsClient] = useState(false);
  useEffect(() => { setIsClient(true); }, []);

  const currentTab = tabs.find(t => t.id === activeTabId);
  const savedData = activeTabId ? spreadsheetData[activeTabId] : null;

  const [localTitle, setLocalTitle] = useState(currentTab?.name || '스프레드시트');
  useEffect(() => {
    if (currentTab) setLocalTitle(currentTab.name || '');
  }, [currentTab?.name]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setLocalTitle(newTitle);
    if (activeTabId) {
      updateTab(activeTabId, { name: newTitle });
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

  // Zoom Logic (Wheel + Touch)
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const zoomChange = Math.abs(e.deltaY) >= 50 
          ? -Math.sign(e.deltaY) * 10 // 일반 마우스 휠: 10%씩 조절
          : -e.deltaY * 0.5;          // 트랙패드 핀치 줌: 부드러운 조절
        flushPendingSave();
        setZoom(z => Math.min(200, Math.max(50, Math.round(z + zoomChange))));
      } else {
        const target = e.target as HTMLElement;
        if (containerRef.current && containerRef.current.contains(target)) {
          // FortuneSheet 내부 스크롤바 래퍼 찾기
          const scrollY = containerRef.current.querySelector('.luckysheet-scrollbar-y') as HTMLElement;
          const scrollX = containerRef.current.querySelector('.luckysheet-scrollbar-x') as HTMLElement;
          
          if (scrollY || scrollX) {
            // 이벤트 전파 차단하여 내부 휠 이벤트 핸들러 비활성화
            e.stopPropagation();
            e.preventDefault();
            
            // 휠 민감도 조절 (25% 수준)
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
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialPinchDistance !== null) {
        // e.preventDefault() can be risky on document level, but we want to prevent browser zoom
        if (e.cancelable) e.preventDefault(); 
        const currentDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        
        const ratio = currentDistance / initialPinchDistance;
        flushPendingSave();
        setZoom(currentZoom => Math.min(200, Math.max(50, Math.round(currentZoom * ratio))));
        
        // Update distance for next move
        initialPinchDistance = currentDistance;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialPinchDistance = null;
      }
    };
    
    // Add to document to capture globally on the board (capture mode required to intercept events)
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


  const defaultData = useMemo(() => [{
    name: 'Sheet1',
    color: '',
    status: 1,
    order: 0,
    celldata: [],
    row: 100,
    column: 20,
    config: {},
    id: 'sheet_01',
  }], []);

  const sheetData = useMemo(() => {
    let result = defaultData;
    if (savedData && savedData.length > 0) {
      result = savedData.map(normalizeSheetForInit);
    }
    return result.map(sheet => ({
      ...sheet,
      zoomRatio: zoom / 100
    }));
  }, [savedData, defaultData, zoom]);

  const handleOnChange = useCallback((updatedData: any) => {
    if (!activeTabId) return;
    pendingSaveRef.current = { tabId: activeTabId, data: updatedData };
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flushPendingSave, SHEET_SAVE_DELAY_MS);
  }, [activeTabId, flushPendingSave]);

  // 탭 전환·잠금·화면 이동으로 사라질 때 예약된 편집을 버리지 않고 바로 저장한다.
  useEffect(() => flushPendingSave, [flushPendingSave]);

  const handleImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeTabId) return;

    LuckyExcel.transformExcelToLucky(file, function(exportJson: any) {
      if (!exportJson.sheets || exportJson.sheets.length === 0) {
        alert("파일을 읽을 수 없습니다. 올바른 .xlsx 파일인지 확인해 주세요.");
        return;
      }
      // 가져온 시트가 대기 중이던 이전 편집 저장에 덮이지 않게 예약을 지운다.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      updateSpreadsheetData(activeTabId, exportJson.sheets);
      setImportVersion(version => version + 1);
    });
    e.target.value = '';
  }, [activeTabId, updateSpreadsheetData]);

  const handleExport = useCallback(() => {
    const wb = XLSX.utils.book_new();
    let sheets: any[] | null = null;
    try {
      if (workbookRef.current?.getAllSheets) {
        sheets = workbookRef.current.getAllSheets();
      }
    } catch {}
    
    const sourceData = sheets || sheetData;
    if (!sourceData || sourceData.length === 0) return;
    
    sourceData.forEach((sheet: any) => {
      const wsData: any[][] = [];
      if (sheet.data) {
        sheet.data.forEach((row: any[]) => {
          const rowData: any[] = [];
          if (row) {
            row.forEach((cell: any) => {
              if (cell && typeof cell === 'object') {
                rowData.push(cell.f ? cell.f : (cell.m !== undefined ? cell.m : cell.v ?? null));
              } else {
                rowData.push(cell ?? null);
              }
            });
          }
          wsData.push(rowData);
        });
      } else if (sheet.celldata) {
        let maxR = 0, maxC = 0;
        sheet.celldata.forEach((cell: any) => {
          if (cell.r > maxR) maxR = cell.r;
          if (cell.c > maxC) maxC = cell.c;
        });
        for (let r = 0; r <= maxR; r++) {
          wsData.push(new Array(maxC + 1).fill(null));
        }
        sheet.celldata.forEach((cell: any) => {
          const v = cell.v;
          if (v && typeof v === 'object') {
            wsData[cell.r][cell.c] = v.f ? v.f : (v.m !== undefined ? v.m : v.v ?? null);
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
    saveAs(blob, `spreadsheet_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
  }, [sheetData]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && (e.key === 'k' || e.key === 'n')) return;
    e.stopPropagation();
  }, []);

  if (!isClient) return null;

  return (
    <TooltipProvider delay={500}>
      <div className="w-full h-full flex flex-col relative spreadsheet-container overflow-hidden bg-white" ref={containerRef}>
        {/* 툴바 (다크모드 지원 UI) */}
        <div className="px-4 py-2.5 bg-card/95 backdrop-blur-sm flex items-center justify-between shrink-0 border-b border-border/60 z-10">
           <div className="flex items-center gap-3">
              {/* 제목 동기화 Input */}
              <input 
                type="text" 
                value={localTitle}
                onChange={handleTitleChange}
                className="text-sm font-bold bg-transparent border border-transparent hover:border-border focus:border-indigo-500 focus:outline-none rounded px-2 py-1 max-w-[200px] transition-colors"
                placeholder="스프레드시트 이름"
              />
           </div>
           
           <div className="flex gap-4 items-center">
             {/* Zoom Controls */}
             <div className="hidden md:flex items-center gap-1 bg-muted rounded-lg px-1.5 py-0.5 border border-border/60">
               <Tooltip><TooltipTrigger onClick={() => { flushPendingSave(); setZoom(z => Math.max(50, z - 10)); }} className="p-0.5 hover:bg-card hover:shadow-sm rounded text-muted-foreground transition-colors"><ZoomOut className="w-3.5 h-3.5" /></TooltipTrigger><TooltipContent className="text-xs font-bold text-white bg-slate-800 border-none">축소</TooltipContent></Tooltip>
               <span className="text-[11px] font-bold w-9 text-center text-foreground tabular-nums">{zoom}%</span>
               <Tooltip><TooltipTrigger onClick={() => { flushPendingSave(); setZoom(z => Math.min(200, z + 10)); }} className="p-0.5 hover:bg-card hover:shadow-sm rounded text-muted-foreground transition-colors"><ZoomIn className="w-3.5 h-3.5" /></TooltipTrigger><TooltipContent className="text-xs font-bold text-white bg-slate-800 border-none">확대</TooltipContent></Tooltip>
             </div>
             
             <div className="flex gap-2">
               <label className="flex items-center gap-1.5 px-2.5 py-2 md:px-3 md:py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs md:text-sm font-bold rounded-lg shadow-sm cursor-pointer transition-colors active:scale-95 whitespace-nowrap">
                 <Upload className="w-4 h-4 md:w-3.5 md:h-3.5" /> <span className="hidden md:inline">가져오기</span>
                 <input type="file" accept=".xlsx" className="hidden" onChange={handleImport} />
               </label>
               <button 
                 onClick={handleExport}
                 className="flex items-center gap-1.5 px-2.5 py-2 md:px-3 md:py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs md:text-sm font-bold rounded-lg shadow-sm transition-colors active:scale-95 whitespace-nowrap"
               >
                 <Download className="w-4 h-4 md:w-3.5 md:h-3.5" /> <span className="hidden md:inline">내보내기</span>
               </button>
             </div>
           </div>
        </div>
        
        {/* 시트 캔버스 (Zoom Scale 적용 제거, 내부 zoomRatio 사용) */}
        <div 
          className="flex-1 w-full relative overflow-hidden bg-white" 
          style={{ minHeight: 0 }}
          onKeyDown={handleKeyDown}
        >
          <div className="fortune-sheet-wrapper w-full h-full relative">
            <Workbook 
              key={`workbook-${zoom}-${importVersion}`}
              ref={workbookRef}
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
