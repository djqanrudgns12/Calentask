'use client'

import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { EmptyState, MacIcon, UiIcon } from '@/components/system';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface GraphHubNode {
  id: string;
  name: string;
  group: 'hub';
  val: number;
  tabId: string;
  itemCount: number;
  x?: number;
  y?: number;
}

interface GraphSatelliteNode {
  id: string;
  name: string;
  group: 'satellite';
  val: number;
  boardId: string;
  snippet: string;
  createdAt: string;
  keywords: string[];
  rawItem: BoardItem;
  x?: number;
  y?: number;
}

type GraphNode = GraphHubNode | GraphSatelliteNode;

interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  value: number;
  type: 'gravity' | 'crosslink';
  commonWords?: string[];
}

interface ForceGraphHandle {
  d3Force: (name: string) => {
    strength?: (v: number) => void;
    distance?: (fn: (link: GraphLink) => number) => void;
  };
  zoomToFit: (durationMs?: number, padding?: number) => void;
  centerAt: (x?: number, y?: number, ms?: number) => void;
  zoom: (k?: number, ms?: number) => void;
}

const ForceGraph2D = dynamic(() => import('react-force-graph-2d'), { ssr: false });

interface CatalogGroupProps {
  boardName: string;
  satellites: GraphSatelliteNode[];
  selectedNode: GraphNode | null;
  handleCardClick: (nodeId: string) => void;
  setActiveTabId: (id: string) => void;
  onClose?: () => void;
}

function CatalogGroup({
  boardName,
  satellites,
  selectedNode,
  handleCardClick,
  setActiveTabId,
  onClose,
}: CatalogGroupProps) {
  const [isOpen, setIsOpen] = useState(satellites.length <= 5);
  const hasSelectedChild = Boolean(selectedNode && satellites.some((sat) => sat.id === selectedNode.id));

  return (
    <div className="mb-2.5 rounded-[var(--ct-radius-card)] overflow-hidden border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-left bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)] transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0 font-semibold text-[13.5px] text-[var(--ct-text-primary)]">
          <span className="truncate">{boardName}</span>
          <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
            {satellites.length}
          </Badge>
        </span>
        {isOpen || hasSelectedChild ? (
          <UiIcon name="chevronUp" size={16} className="text-[var(--ct-text-muted)] shrink-0" />
        ) : (
          <UiIcon name="chevronDown" size={16} className="text-[var(--ct-text-muted)] shrink-0" />
        )}
      </button>

      <AnimatePresence>
        {(isOpen || hasSelectedChild) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-2 pb-2 bg-[var(--ct-bg-canvas)]"
          >
            <div className="space-y-1.5 mt-2">
              {satellites.map((sat) => {
                const isCardSelected = selectedNode?.id === sat.id;
                return (
                  <div
                    key={sat.id}
                    id={`card-${sat.id}`}
                    className={cn(
                      'w-full text-left p-2.5 rounded-[var(--ct-radius-control)] border transition-colors',
                      isCardSelected
                        ? 'bg-[var(--ct-accent-soft)] border-[var(--ct-accent-border)]'
                        : 'bg-[var(--ct-bg-canvas)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)]',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleCardClick(sat.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h4 className="font-semibold text-[13.5px] text-[var(--ct-text-primary)] truncate min-w-0">
                          {sat.name}
                        </h4>
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[var(--ct-bg-well)] text-[12px] font-medium text-[var(--ct-text-muted)] whitespace-nowrap">
                          <UiIcon name="fileText" size={12} />
                          항목
                        </span>
                      </div>
                      {sat.snippet && (
                        <p className="text-[12px] text-[var(--ct-text-secondary)] line-clamp-2 leading-relaxed mb-2">
                          {sat.snippet}
                        </p>
                      )}
                    </button>
                    <div className="flex items-center justify-between pt-1.5 border-t border-[var(--ct-border-hairline)]">
                      <div className="flex items-center gap-1 text-[12px] font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                        <UiIcon name="calendar" size={12} />
                        <span>{new Date(sat.createdAt).toLocaleDateString()}</span>
                      </div>
                      {isCardSelected && (
                        <Button
                          type="button"
                          variant="accent"
                          size="xs"
                          onClick={() => {
                            setActiveTabId(sat.boardId);
                            onClose?.();
                          }}
                          className="whitespace-nowrap shrink-0"
                        >
                          노트로 이동
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function GraphBoard({ onClose }: { onClose?: () => void }) {
  const { items, tabs, setActiveTabId } = useArchiveStore();
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  const graphRef = useRef<ForceGraphHandle | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = document.getElementById('graph-container');
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setDimensions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });

    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [isMobileDrawerOpen]);

  const graphData = useMemo(() => {
    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];
    const allItems = Object.values(items).flat();

    tabs.forEach((tab) => {
      const tabItems = allItems.filter((item) => item.boardId === tab.id);
      nodes.push({
        id: `hub-${tab.id}`,
        name: tab.name || '제목 없음',
        group: 'hub',
        val: Math.max(8, tabItems.length * 3),
        tabId: tab.id,
        itemCount: tabItems.length,
      });
    });

    const stopWords = new Set(['이', '가', '은', '는', '에', '를', '의', '도', '및', '또는', '수', '할', '것']);
    const getKeywords = (text: string) => {
      if (!text) return [];
      return text.split(/[\s,.'"]+/).filter((w) => w.length > 1 && !stopWords.has(w));
    };

    const satelliteMap = new Map<string, GraphSatelliteNode>();

    allItems.forEach((item) => {
      const satelliteId = `sat-${item.id}`;
      const rawText = item.content ? String(item.content).replace(/<[^>]+>/g, '') : '';
      const keywords = getKeywords((item.title || '') + ' ' + rawText);

      const satellite: GraphSatelliteNode = {
        id: satelliteId,
        name: item.title || '무제',
        group: 'satellite',
        val: 3,
        boardId: item.boardId,
        snippet: rawText.substring(0, 80) + (rawText.length > 80 ? '...' : ''),
        createdAt: item.createdAt,
        keywords,
        rawItem: item,
      };

      nodes.push(satellite);
      satelliteMap.set(satelliteId, satellite);

      links.push({
        source: satelliteId,
        target: `hub-${item.boardId}`,
        value: 1,
        type: 'gravity',
      });
    });

    const satellites = Array.from(satelliteMap.values());
    for (let i = 0; i < satellites.length; i++) {
      for (let j = i + 1; j < satellites.length; j++) {
        const satA = satellites[i];
        const satB = satellites[j];
        if (satA.boardId === satB.boardId) continue;

        const commonKeywords = satA.keywords.filter((k) => satB.keywords.includes(k));
        if (commonKeywords.length > 0) {
          links.push({
            source: satA.id,
            target: satB.id,
            value: 0.1,
            type: 'crosslink',
            commonWords: commonKeywords,
          });
        }
      }
    }

    return { nodes, links, satellites };
  }, [items, tabs]);

  useEffect(() => {
    if (graphRef.current) {
      const fg = graphRef.current;
      fg.d3Force('charge').strength?.(-50);
      fg.d3Force('link').distance?.((link) => (link.type === 'gravity' ? 20 : 80));

      const timer = setTimeout(() => {
        if (graphRef.current) {
          const isMobile = window.innerWidth < 768;
          graphRef.current.zoomToFit(400, isMobile ? 30 : 60);
        }
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [graphData]);

  const handleNodeClick = useCallback(
    (nodeObj: object) => {
      const node = nodeObj as GraphNode;
      setSelectedNode(node);

      if (graphRef.current) {
        const yOffset = window.innerWidth < 768 && isMobileDrawerOpen ? -150 : 0;
        graphRef.current.centerAt(node.x, (node.y ?? 0) + yOffset, 600);
        graphRef.current.zoom(2.4, 600);
      }

      if (panelRef.current) {
        const el = document.getElementById(`card-${node.id}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    [isMobileDrawerOpen],
  );

  const handleCardClick = useCallback(
    (nodeId: string) => {
      const node = graphData.nodes.find((n) => n.id === nodeId);
      if (node) handleNodeClick(node);
    },
    [graphData.nodes, handleNodeClick],
  );

  const themeColors = useMemo(
    () => ({
      hubCore: isDarkMode ? '#409cff' : '#0071e3',
      hubDim: isDarkMode ? 'rgba(64, 156, 255, 0.16)' : 'rgba(0, 113, 227, 0.14)',
      hubText: isDarkMode ? '#409cff' : '#0071e3',
      satCore: isDarkMode ? '#b4b9c4' : '#4e5462',
      satDim: isDarkMode ? 'rgba(180, 185, 196, 0.16)' : 'rgba(78, 84, 98, 0.16)',
      satText: isDarkMode ? '#f2f3f5' : '#111318',
      linkGravity: isDarkMode ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
      linkCross: isDarkMode ? 'rgba(64, 156, 255, 0.22)' : 'rgba(0, 113, 227, 0.18)',
      particleGravity: isDarkMode ? 'rgba(242, 243, 245, 0.7)' : 'rgba(0, 113, 227, 0.55)',
      particleCross: isDarkMode ? 'rgba(64, 156, 255, 0.65)' : 'rgba(59, 116, 212, 0.5)',
      pillBg: isDarkMode ? 'rgba(27, 28, 32, 0.9)' : 'rgba(255, 255, 255, 0.9)',
    }),
    [isDarkMode],
  );

  const drawNode = useCallback(
    (nodeObj: object, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const node = nodeObj as GraphNode;
      const isHub = node.group === 'hub';
      const x = node.x ?? 0;
      const y = node.y ?? 0;

      let isSelected = false;
      if (selectedNode) {
        if (selectedNode.id === node.id) isSelected = true;
        else if (selectedNode.group === 'hub' && node.group === 'satellite' && node.boardId === selectedNode.tabId)
          isSelected = true;
        else if (selectedNode.group === 'satellite' && node.group === 'hub' && node.tabId === selectedNode.boardId)
          isSelected = true;
      } else {
        isSelected = true;
      }

      const dim = Boolean(selectedNode && !isSelected);
      const r = Math.sqrt(Math.max(0, node.val)) * (isHub ? 1.5 : 1);

      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI, false);
      ctx.fillStyle = isHub
        ? dim
          ? themeColors.hubDim
          : themeColors.hubCore
        : dim
          ? themeColors.satDim
          : themeColors.satCore;
      ctx.fill();

      if (!dim && globalScale > 1.2) {
        const baseSize = isHub ? 13 : 10.5;
        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        const fontSize = (baseSize * (isMobile ? 1.25 : 1)) / Math.pow(globalScale, 0.5);

        ctx.font = `600 ${fontSize}px sans-serif`;
        const textWidth = ctx.measureText(node.name).width;
        const bgPaddingX = 6 / globalScale;
        const bgPaddingY = 3 / globalScale;
        const yPos = y + r + 10 / globalScale + fontSize / 2;

        ctx.fillStyle = themeColors.pillBg;
        ctx.beginPath();
        ctx.roundRect(
          x - textWidth / 2 - bgPaddingX,
          yPos - fontSize / 2 - bgPaddingY,
          textWidth + bgPaddingX * 2,
          fontSize + bgPaddingY * 2,
          4 / globalScale,
        );
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isHub ? themeColors.hubText : themeColors.satText;
        ctx.fillText(node.name, x, yPos);
      }
    },
    [selectedNode, themeColors],
  );

  const CatalogContent = (
    <>
      <div className="p-4 border-b border-[var(--ct-border-hairline)] shrink-0">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-[15.5px] font-bold tracking-[-0.015em] flex items-center gap-2 text-[var(--ct-text-primary)]">
            <UiIcon name="search" size={16} className="text-[var(--ct-accent)] shrink-0" />
            <span>아카이브 카탈로그</span>
          </h3>
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              className="hidden md:inline-flex"
              aria-label="닫기"
            >
              <UiIcon name="close" size={16} />
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[var(--ct-radius-card)] p-2.5 border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
            <p className="text-[12px] font-semibold text-[var(--ct-text-muted)] mb-0.5">총 항목</p>
            <p className="text-[18px] font-bold text-[var(--ct-text-primary)] ct-tnum">
              {graphData.satellites.length}
              <span className="text-[12px] font-medium text-[var(--ct-text-muted)] ml-1">개</span>
            </p>
          </div>
          <div className="rounded-[var(--ct-radius-card)] p-2.5 border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
            <p className="text-[12px] font-semibold text-[var(--ct-text-muted)] mb-0.5">연결선</p>
            <p className="text-[18px] font-bold text-[var(--ct-accent)] ct-tnum">
              {graphData.links.length}
              <span className="text-[12px] font-medium text-[var(--ct-text-muted)] ml-1">개</span>
            </p>
          </div>
        </div>
      </div>

      <div ref={panelRef} className="flex-1 overflow-y-auto p-3 space-y-2">
        {graphData.satellites.length === 0 ? (
          <EmptyState compact icon="notes" title="기록된 항목이 없습니다" />
        ) : (
          (() => {
            const grouped: Record<string, GraphSatelliteNode[]> = {};
            graphData.satellites.forEach((sat) => {
              if (!grouped[sat.boardId]) grouped[sat.boardId] = [];
              grouped[sat.boardId].push(sat);
            });

            return Object.entries(grouped).map(([boardId, groupSats]) => {
              const tab = tabs.find((t) => t.id === boardId);
              const boardName = tab?.name || '기타';
              return (
                <CatalogGroup
                  key={boardId}
                  boardName={boardName}
                  satellites={groupSats}
                  selectedNode={selectedNode}
                  handleCardClick={handleCardClick}
                  setActiveTabId={setActiveTabId}
                  onClose={onClose}
                />
              );
            });
          })()
        )}
      </div>
    </>
  );

  return (
    <div
      className={cn(
        'w-full h-full overflow-hidden relative flex bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] border border-[var(--ct-border-hairline)] transition-colors duration-200',
        isDarkMode && 'dark',
      )}
    >
      {/* Main Graph Area */}
      <div
        id="graph-container"
        className="flex-1 h-full relative bg-[var(--ct-bg-well)]"
        onClick={() => setSelectedNode(null)}
      >
        {/* Header Overlay */}
        <div className="absolute top-4 left-4 z-10 flex items-center gap-2.5 pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto bg-[var(--ct-bg-elevated)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] px-3 py-1.5 shadow-[var(--ct-shadow-xs)]">
            <MacIcon kind="board-graph" size={20} />
            <h2 className="font-display text-[15.5px] font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] whitespace-nowrap">
              시냅스
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={(e) => {
                e.stopPropagation();
                setIsDarkMode(!isDarkMode);
              }}
              title={isDarkMode ? '라이트 캔버스' : '다크 캔버스'}
              aria-label="테마 전환"
            >
              {isDarkMode ? <UiIcon name="sun" size={14} /> : <UiIcon name="moon" size={14} />}
            </Button>
            {onClose && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onClose}
                className="md:hidden"
                aria-label="닫기"
              >
                <UiIcon name="close" size={14} />
              </Button>
            )}
          </div>
          <p className="hidden lg:block text-[12.5px] font-medium text-[var(--ct-text-muted)]">
            노트와 키워드 간의 연결 구조를 탐색합니다.
          </p>
        </div>

        {graphData.nodes.length > 0 ? (
          <ForceGraph2D
            // @ts-expect-error next/dynamic wraps react-force-graph-2d without forwarding ref in type signature
            ref={graphRef}
            width={dimensions.width}
            height={dimensions.height}
            graphData={graphData}
            nodeCanvasObject={drawNode}
            linkColor={(linkObj: object) => {
              const link = linkObj as GraphLink;
              if (selectedNode) {
                const srcId = typeof link.source === 'string' ? link.source : link.source.id;
                const tgtId = typeof link.target === 'string' ? link.target : link.target.id;
                if (selectedNode.id !== srcId && selectedNode.id !== tgtId) return 'transparent';
              }
              return link.type === 'gravity' ? themeColors.linkGravity : themeColors.linkCross;
            }}
            linkWidth={(linkObj: object) => ((linkObj as GraphLink).type === 'gravity' ? 1.5 : 0.75)}
            linkDirectionalParticles={(linkObj: object) => {
              const link = linkObj as GraphLink;
              if (selectedNode) {
                const srcId = typeof link.source === 'string' ? link.source : link.source.id;
                const tgtId = typeof link.target === 'string' ? link.target : link.target.id;
                if (selectedNode.id !== srcId && selectedNode.id !== tgtId) return 0;
              }
              return link.type === 'gravity' ? 2 : 1;
            }}
            linkDirectionalParticleWidth={(linkObj: object) =>
              (linkObj as GraphLink).type === 'gravity' ? 2 : 1.25
            }
            linkDirectionalParticleColor={(linkObj: object) =>
              (linkObj as GraphLink).type === 'gravity'
                ? themeColors.particleGravity
                : themeColors.particleCross
            }
            linkDirectionalParticleSpeed={(linkObj: object) =>
              (linkObj as GraphLink).type === 'gravity' ? 0.005 : 0.002
            }
            backgroundColor="transparent"
            nodeLabel="name"
            onNodeClick={handleNodeClick}
            onNodeHover={(node: object | null) => {
              const canvas = document.querySelector('#graph-container canvas') as HTMLCanvasElement | null;
              if (canvas) canvas.style.cursor = node ? 'pointer' : 'default';
            }}
            d3VelocityDecay={0.2}
          />
        ) : (
          <div className="flex items-center justify-center h-full p-6">
            <EmptyState
              icon="notes"
              title="연결할 지식 데이터가 없습니다"
              description="보관함에서 노트를 작성하면 관계망이 자동으로 구성됩니다."
            />
          </div>
        )}
      </div>

      {/* Desktop Panel */}
      <div className="hidden md:flex w-80 lg:w-96 h-full flex-col z-20 shrink-0 border-l border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)]">
        {CatalogContent}
      </div>

      {/* Mobile Bottom Sheet Drawer */}
      <AnimatePresence>
        <motion.div
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.2}
          onDragEnd={(_, info) => {
            if (info.offset.y > 50) setIsMobileDrawerOpen(false);
            else if (info.offset.y < -50) setIsMobileDrawerOpen(true);
          }}
          initial={{ y: 'calc(100% - 56px)' }}
          animate={{ y: isMobileDrawerOpen ? 0 : 'calc(100% - 56px)' }}
          transition={{ type: 'spring', bounce: 0.15, duration: 0.45 }}
          className="md:hidden absolute bottom-0 left-0 right-0 h-[70vh] flex flex-col z-30 rounded-t-[var(--ct-radius-panel)] shadow-[var(--ct-shadow-modal)] border-t border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)]"
        >
          <div
            className="w-full flex flex-col items-center justify-center pt-2.5 pb-2 cursor-grab active:cursor-grabbing shrink-0"
            onClick={() => setIsMobileDrawerOpen(!isMobileDrawerOpen)}
          >
            <div className="w-10 h-1 rounded-full mb-1.5 bg-[var(--ct-border-strong)]" />
            <div className="text-[12px] font-semibold flex items-center gap-1 text-[var(--ct-text-muted)] whitespace-nowrap">
              {isMobileDrawerOpen ? <UiIcon name="chevronDown" size={12} /> : <UiIcon name="chevronUp" size={12} />}
              <span>{isMobileDrawerOpen ? '카탈로그 닫기' : '카탈로그 열기'}</span>
            </div>
          </div>

          <div className="flex-1 overflow-hidden flex flex-col pointer-events-auto">
            {CatalogContent}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
