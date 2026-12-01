'use client'

import { useState, useCallback, useEffect, useRef } from 'react';
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type NodeProps,
  BackgroundVariant,
  Handle,
  Position,
  type Connection,
  addEdge,
  MarkerType,
  applyNodeChanges,
  applyEdgeChanges,
  type Viewport,
  ControlButton,
} from 'reactflow';
import 'reactflow/dist/style.css';
import {
  MousePointer2,
  Type,
  Square,
  Circle,
  Trash2,
  RectangleHorizontal,
  Maximize,
  Minimize,
  GripHorizontal,
  GripVertical,
  RotateCcw,
} from 'lucide-react';
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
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

const STICKY_COLORS = ['#fef9c3', '#dcfce7', '#dbeafe', '#fce7f3', '#eef0f4', '#ffffff'] as const;

interface CanvasNodeData {
  item: BoardItem;
  updateItem: (id: string, updates: Partial<BoardItem>) => void;
  deleteItem: (id: string) => void;
}

const EMPTY_ARRAY: BoardItem[] = [];

// --- Sticky Node ---
const StickyNode = ({ data, selected }: NodeProps<CanvasNodeData>) => {
  const { item, updateItem, deleteItem } = data;
  const itemColor = String(item.data?.color || STICKY_COLORS[0]);
  const textAlign = (item.data?.textAlign as 'left' | 'center' | 'right') || 'left';

  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [contentDraft, setContentDraft] = useState<string | null>(null);
  const displayTitle = titleDraft !== null ? titleDraft : item.title || '';
  const displayContent = contentDraft !== null ? contentDraft : item.content || '';

  return (
    <div
      className={cn(
        'relative p-4 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-xs)] transition-shadow',
        selected ? 'ring-2 ring-[var(--ct-accent)] shadow-[var(--ct-shadow-popover)]' : 'hover:shadow-[var(--ct-shadow-popover)]',
      )}
      style={{
        width: (item.data?.width as number) || 240,
        height: (item.data?.height as number) || 200,
        backgroundColor: itemColor,
        color: '#111318',
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="w-16 h-2 !bg-[var(--ct-accent)] rounded-full border-none -top-1 opacity-0 hover:opacity-100 transition-opacity cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Left}
        className="w-2 h-16 !bg-[var(--ct-accent)] rounded-full border-none -left-1 opacity-0 hover:opacity-100 transition-opacity cursor-crosshair"
      />

      {selected && (
        <div className="absolute -top-12 left-1/2 -translate-x-1/2 ct-elevated rounded-[var(--ct-radius-card)] flex items-center gap-1.5 p-1.5 z-30 pointer-events-auto cursor-default">
          {STICKY_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                updateItem(item.id, { data: { ...item.data, color: c } });
              }}
              className={cn(
                'w-5 h-5 rounded-full border transition-transform hover:scale-110',
                c === itemColor
                  ? 'border-[var(--ct-accent)] ring-2 ring-[var(--ct-accent-soft)]'
                  : 'border-[var(--ct-border-strong)]',
              )}
              style={{ backgroundColor: c }}
              aria-label={`노트 배경색 ${c}`}
            />
          ))}
          <div className="w-px h-4 bg-[var(--ct-border-hairline)] mx-0.5" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteItem(item.id);
            }}
            className="p-1 hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] rounded-[var(--ct-radius-control)] text-[var(--ct-text-secondary)] transition-colors"
            aria-label="스티키 노트 삭제"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <input
        type="text"
        value={displayTitle}
        onFocus={() => setTitleDraft(item.title || '')}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={() => {
          if (titleDraft !== null) {
            updateItem(item.id, { title: titleDraft });
            setTitleDraft(null);
          }
        }}
        className="w-full bg-transparent border-none focus:outline-none focus:ring-0 font-bold text-[15px] mb-1.5 nodrag placeholder:opacity-45"
        placeholder="제목..."
        style={{ textAlign, color: '#111318' }}
      />
      <textarea
        value={displayContent}
        onFocus={() => setContentDraft(item.content || '')}
        onChange={(e) => setContentDraft(e.target.value)}
        onBlur={() => {
          if (contentDraft !== null) {
            updateItem(item.id, { content: contentDraft });
            setContentDraft(null);
          }
        }}
        className="w-full h-[calc(100%-2.25rem)] bg-transparent border-none focus:outline-none focus:ring-0 text-[13.5px] font-medium resize-none leading-relaxed nodrag placeholder:opacity-45"
        placeholder="내용을 자유롭게 입력하세요..."
        style={{ textAlign, color: '#18191c' }}
      />

      <Handle
        type="source"
        position={Position.Bottom}
        className="w-16 h-2 !bg-[var(--ct-accent)] rounded-full border-none -bottom-1 opacity-0 hover:opacity-100 transition-opacity cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="w-2 h-16 !bg-[var(--ct-accent)] rounded-full border-none -right-1 opacity-0 hover:opacity-100 transition-opacity cursor-crosshair"
      />
    </div>
  );
};

// --- Shape Node ---
const ShapeNode = ({ data, selected }: NodeProps<CanvasNodeData>) => {
  const { item, updateItem, deleteItem } = data;
  const itemColor = item.data?.color ? String(item.data.color) : 'var(--ct-bg-canvas)';
  const isCustomHex = typeof item.data?.color === 'string' && item.data.color.startsWith('#');
  const shapeType = item.data?.shape === 'circle' ? 'circle' : 'square';

  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const displayTitle = titleDraft !== null ? titleDraft : item.title || '';

  return (
    <div
      className={cn(
        'relative flex items-center justify-center p-4 border-2 border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-xs)] transition-all',
        selected ? 'ring-2 ring-[var(--ct-accent)] shadow-[var(--ct-shadow-popover)]' : 'hover:shadow-[var(--ct-shadow-popover)]',
        shapeType === 'circle' ? 'rounded-full aspect-square' : 'rounded-[var(--ct-radius-panel)]',
      )}
      style={{
        width: (item.data?.width as number) || 180,
        height: (item.data?.height as number) || (shapeType === 'circle' ? 180 : 120),
        backgroundColor: itemColor,
        color: isCustomHex ? '#111318' : 'var(--ct-text-primary)',
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="w-3.5 h-3.5 !bg-[var(--ct-accent)] rounded-full border-2 border-[var(--ct-bg-canvas)] -top-2 opacity-0 hover:opacity-100 transition-opacity"
      />
      <Handle
        type="target"
        position={Position.Left}
        className="w-3.5 h-3.5 !bg-[var(--ct-accent)] rounded-full border-2 border-[var(--ct-bg-canvas)] -left-2 opacity-0 hover:opacity-100 transition-opacity"
      />

      {selected && (
        <div className="absolute -top-12 left-1/2 -translate-x-1/2 ct-elevated rounded-[var(--ct-radius-card)] flex items-center gap-1 p-1 z-30 pointer-events-auto cursor-default">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateItem(item.id, { data: { ...item.data, shape: 'square' } });
            }}
            className={cn(
              'p-1.5 rounded-[var(--ct-radius-control)] transition-colors',
              shapeType === 'square'
                ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)]'
                : 'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)]',
            )}
            aria-label="사각형"
          >
            <RectangleHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateItem(item.id, { data: { ...item.data, shape: 'circle' } });
            }}
            className={cn(
              'p-1.5 rounded-[var(--ct-radius-control)] transition-colors',
              shapeType === 'circle'
                ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)]'
                : 'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)]',
            )}
            aria-label="원형"
          >
            <Circle className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-[var(--ct-border-hairline)] mx-0.5" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteItem(item.id);
            }}
            className="p-1.5 hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] rounded-[var(--ct-radius-control)] text-[var(--ct-text-muted)] transition-colors"
            aria-label="도형 삭제"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <textarea
        value={displayTitle}
        onFocus={() => setTitleDraft(item.title || '')}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={() => {
          if (titleDraft !== null) {
            updateItem(item.id, { title: titleDraft });
            setTitleDraft(null);
          }
        }}
        className="w-full bg-transparent border-none focus:outline-none focus:ring-0 font-semibold text-[13.5px] text-center resize-none nodrag placeholder:opacity-45"
        placeholder="텍스트 입력"
        rows={2}
      />

      <Handle
        type="source"
        position={Position.Bottom}
        className="w-3.5 h-3.5 !bg-[var(--ct-accent)] rounded-full border-2 border-[var(--ct-bg-canvas)] -bottom-2 opacity-0 hover:opacity-100 transition-opacity"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="w-3.5 h-3.5 !bg-[var(--ct-accent)] rounded-full border-2 border-[var(--ct-bg-canvas)] -right-2 opacity-0 hover:opacity-100 transition-opacity"
      />
    </div>
  );
};

// --- Text Block Node ---
const TextNode = ({ data, selected }: NodeProps<CanvasNodeData>) => {
  const { item, updateItem, deleteItem } = data;
  const [contentDraft, setContentDraft] = useState<string | null>(null);
  const displayContent = contentDraft !== null ? contentDraft : item.content || '';

  return (
    <div
      className={cn(
        'relative min-w-[200px] p-2 transition-all rounded-[var(--ct-radius-control)]',
        selected && 'ring-1 ring-dashed ring-[var(--ct-accent)] bg-[var(--ct-accent-soft)]',
      )}
    >
      <Handle type="target" position={Position.Left} className="opacity-0" />

      {selected && (
        <div className="absolute -top-11 left-1/2 -translate-x-1/2 ct-elevated rounded-[var(--ct-radius-card)] flex items-center gap-1 p-1 z-30 pointer-events-auto cursor-default">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteItem(item.id);
            }}
            className="p-1.5 hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] rounded-[var(--ct-radius-control)] text-[var(--ct-text-muted)] transition-colors"
            aria-label="텍스트 삭제"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <textarea
        value={displayContent}
        onFocus={() => setContentDraft(item.content || '')}
        onChange={(e) => setContentDraft(e.target.value)}
        onBlur={() => {
          if (contentDraft !== null) {
            updateItem(item.id, { content: contentDraft });
            setContentDraft(null);
          }
        }}
        className="w-full bg-transparent border-none focus:outline-none focus:ring-0 font-display font-bold text-[var(--ct-text-primary)] text-[22px] resize-none nodrag text-center placeholder:text-[var(--ct-text-muted)]"
        placeholder="큰 제목 텍스트"
        rows={1}
      />

      <Handle type="source" position={Position.Right} className="opacity-0" />
    </div>
  );
};

const nodeTypes = {
  sticky: StickyNode,
  shape: ShapeNode,
  text: TextNode,
};

export function CanvasBoard() {
  const {
    activeTabId,
    items: storeItems,
    updateItem,
    addItem,
    deleteItem,
    boardConfigs,
    setBoardConfig,
    flushPendingUpdates,
  } = useArchiveStore();
  const items = activeTabId ? storeItems[activeTabId] || EMPTY_ARRAY : EMPTY_ARRAY;
  const config = activeTabId ? boardConfigs[activeTabId] : null;

  const [nodes, setNodes] = useState<Node<CanvasNodeData>[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarOrientation, setToolbarOrientation] = useState<'horizontal' | 'vertical'>('vertical');
  const [editingEdge, setEditingEdge] = useState<Edge | null>(null);
  const [edgeLabelInput, setEdgeLabelInput] = useState('');

  const constraintsRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const prevItemsRef = useRef<BoardItem[]>(items);

  useEffect(() => {
    if (!activeTabId) return;
    if (isDraggingRef.current) {
      prevItemsRef.current = items;
      return;
    }

    setNodes((prevNodes) => {
      const prevPositionMap = new Map(prevNodes.map((n) => [n.id, n.position]));

      const newNodes: Node<CanvasNodeData>[] = items.map((item) => {
        const storePos = { x: Number(item.data?.x) || 0, y: Number(item.data?.y) || 0 };
        const prevNode = prevNodes.find((n) => n.id === item.id);
        const prevPos = prevPositionMap.get(item.id);

        const prevItem = prevItemsRef.current.find((i) => i.id === item.id);
        const prevStorePos = prevItem
          ? { x: Number(prevItem.data?.x) || 0, y: Number(prevItem.data?.y) || 0 }
          : null;

        let position: { x: number; y: number };
        if (!prevPos) {
          position = storePos;
        } else if (
          prevStorePos &&
          (prevStorePos.x !== storePos.x || prevStorePos.y !== storePos.y)
        ) {
          if (Math.abs(prevPos.x - storePos.x) < 1 && Math.abs(prevPos.y - storePos.y) < 1) {
            position = prevPos;
          } else {
            position = storePos;
          }
        } else {
          position = prevPos;
        }

        return {
          id: item.id,
          type: (item.data?.type as string) || 'sticky',
          position,
          selected: prevNode?.selected,
          dragging: prevNode?.dragging,
          width: prevNode?.width,
          height: prevNode?.height,
          data: {
            item,
            updateItem: (id: string, updates: Partial<BoardItem>) =>
              void updateItem(activeTabId, id, updates),
            deleteItem: (id: string) => void deleteItem(activeTabId, id),
          },
        };
      });

      return newNodes;
    });

    prevItemsRef.current = items;

    if (config?.edges) {
      setEdges(config.edges as Edge[]);
    } else {
      setEdges([]);
    }
  }, [items, config?.edges, activeTabId, updateItem, deleteItem]);

  useEffect(() => {
    return () => {
      void flushPendingUpdates();
    };
  }, [flushPendingUpdates]);

  const onNodesChangeWrapper = useCallback(
    (changes: NodeChange[]) => {
      setNodes((nds) => applyNodeChanges(changes, nds));
      changes.forEach((change) => {
        if (change.type === 'remove' && activeTabId) {
          void deleteItem(activeTabId, change.id);
        }
      });
    },
    [activeTabId, deleteItem],
  );

  const onNodeDragStart = useCallback(() => {
    isDraggingRef.current = true;
  }, []);

  const onNodeDrag = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (activeTabId) {
        const item = items.find((i) => i.id === node.id);
        if (item) {
          void updateItem(activeTabId, item.id, {
            data: { ...item.data, x: node.position.x, y: node.position.y },
          });
        }
      }
    },
    [activeTabId, items, updateItem],
  );

  const onNodeDragStop = useCallback(
    (_: React.MouseEvent, node: Node) => {
      isDraggingRef.current = false;
      if (activeTabId) {
        const item = items.find((i) => i.id === node.id);
        if (item) {
          void updateItem(activeTabId, item.id, {
            data: { ...item.data, x: node.position.x, y: node.position.y },
          });
        }
      }
    },
    [activeTabId, items, updateItem],
  );

  const onEdgesChangeWrapper = useCallback(
    (changes: EdgeChange[]) => {
      setEdges((eds) => {
        const newEdges = applyEdgeChanges(changes, eds);
        if (activeTabId && changes.some((c) => c.type === 'remove')) {
          setBoardConfig(activeTabId, { edges: newEdges });
        }
        return newEdges;
      });
    },
    [activeTabId, setBoardConfig],
  );

  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) => {
        const newEdges = addEdge(
          {
            ...params,
            type: 'smoothstep',
            animated: true,
            style: { stroke: 'var(--ct-accent)', strokeWidth: 2 },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#0071e3' },
          },
          eds,
        );
        if (activeTabId) {
          setBoardConfig(activeTabId, { edges: newEdges });
        }
        return newEdges;
      });
    },
    [activeTabId, setBoardConfig],
  );

  const onEdgeDoubleClick = useCallback((event: React.MouseEvent, edge: Edge) => {
    event.stopPropagation();
    setEditingEdge(edge);
    setEdgeLabelInput(typeof edge.label === 'string' ? edge.label : '');
  }, []);

  const handleSaveEdgeLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEdge) return;
    const trimmed = edgeLabelInput.trim();
    setEdges((eds) => {
      const newEdges = eds.map((edgeItem) =>
        edgeItem.id === editingEdge.id
          ? {
              ...edgeItem,
              label: trimmed || undefined,
              labelStyle: { fill: '#0071e3', fontWeight: 600, fontSize: 12 },
              labelBgStyle: { fill: '#eef0f4', fillOpacity: 0.9, rx: 4 },
            }
          : edgeItem,
      );
      if (activeTabId) setBoardConfig(activeTabId, { edges: newEdges });
      return newEdges;
    });
    setEditingEdge(null);
  };

  const onMoveEnd = useCallback(
    (_: unknown, viewport: Viewport) => {
      if (activeTabId) {
        setBoardConfig(activeTabId, { viewport });
      }
    },
    [activeTabId, setBoardConfig],
  );

  const getCenterOffset = (index: number) => {
    const centerNodeX = (typeof window !== 'undefined' ? window.innerWidth : 1024) / 2 - 120 + index * 20;
    const centerNodeY = (typeof window !== 'undefined' ? window.innerHeight : 768) / 2 - 100 + index * 20;
    return { x: centerNodeX, y: centerNodeY };
  };

  const handleAddSticky = () => {
    if (!activeTabId) return;
    const pos = getCenterOffset(items.length % 5);
    void addItem(activeTabId, {
      title: '새 스티키 노트',
      content: '',
      data: { type: 'sticky', x: pos.x, y: pos.y, color: STICKY_COLORS[0], width: 240, height: 200 },
    });
  };

  const handleAddShape = () => {
    if (!activeTabId) return;
    const pos = getCenterOffset(items.length % 5);
    void addItem(activeTabId, {
      title: '프로세스',
      content: '',
      data: { type: 'shape', shape: 'square', x: pos.x, y: pos.y },
    });
  };

  const handleAddText = () => {
    if (!activeTabId) return;
    const pos = getCenterOffset(items.length % 5);
    void addItem(activeTabId, {
      title: '',
      content: '큰 제목',
      data: { type: 'text', x: pos.x, y: pos.y },
    });
  };

  return (
    <div
      ref={constraintsRef}
      className={cn(
        'w-full h-full overflow-hidden bg-[var(--ct-bg-well)] transition-all duration-200',
        isFullscreen ? 'fixed inset-0 z-[100] rounded-none' : 'relative',
      )}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChangeWrapper}
        onEdgesChange={onEdgesChangeWrapper}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onEdgeDoubleClick={onEdgeDoubleClick}
        onMoveEnd={onMoveEnd}
        nodeTypes={nodeTypes}
        defaultViewport={(config?.viewport as Viewport) || { x: 0, y: 0, zoom: 1 }}
        fitView={!config?.viewport}
        className="bg-[var(--ct-bg-well)]"
        deleteKeyCode={['Backspace', 'Delete']}
        zoomOnPinch={true}
        panOnScroll={true}
        zoomOnDoubleClick={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={28} size={1.75} color="var(--ct-border-strong)" />
        <Controls
          className="!bg-[var(--ct-bg-elevated)] !border !border-[var(--ct-border-hairline)] !shadow-[var(--ct-shadow-popover)] !rounded-[var(--ct-radius-card)] overflow-hidden mb-5 ml-4"
          showInteractive={false}
          showFitView={false}
        >
          <ControlButton onClick={() => setIsFullscreen(!isFullscreen)} title="전체화면 전환">
            {isFullscreen ? (
              <Minimize className="w-4 h-4 text-[var(--ct-text-primary)] mx-auto" />
            ) : (
              <Maximize className="w-4 h-4 text-[var(--ct-text-primary)] mx-auto" />
            )}
          </ControlButton>
        </Controls>
        <MiniMap
          nodeColor={(node) => {
            if (node.type === 'text') return 'transparent';
            const c = node.data?.item?.data?.color as string | undefined;
            return c || '#eef0f4';
          }}
          className="hidden md:block !bg-[var(--ct-bg-elevated)] !shadow-[var(--ct-shadow-popover)] !rounded-[var(--ct-radius-card)] !border !border-[var(--ct-border-hairline)] overflow-hidden mb-5 mr-5"
          maskColor="var(--ct-bg-backdrop)"
          zoomable
          pannable
        />
      </ReactFlow>

      {/* Floating Action Toolbar */}
      <motion.div
        drag
        dragMomentum={false}
        dragConstraints={constraintsRef}
        initial={{ x: 16, y: 80 }}
        style={{ position: 'absolute', top: 0, left: 0, zIndex: 50 }}
      >
        <div
          className={cn(
            'ct-elevated rounded-[var(--ct-radius-panel)] p-1.5 flex items-center gap-1',
            toolbarOrientation === 'vertical' ? 'flex-col' : 'flex-row',
          )}
        >
          <div
            className={cn(
              'flex items-center justify-center cursor-grab active:cursor-grabbing text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
              toolbarOrientation === 'vertical' ? 'w-full py-1' : 'h-full px-1',
            )}
          >
            {toolbarOrientation === 'vertical' ? (
              <GripHorizontal className="w-4 h-4" />
            ) : (
              <GripVertical className="w-4 h-4" />
            )}
          </div>

          <div
            className={cn(
              'bg-[var(--ct-border-hairline)]',
              toolbarOrientation === 'vertical' ? 'w-full h-px' : 'h-5 w-px',
            )}
          />

          <button
            type="button"
            className="p-2 bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] rounded-[var(--ct-radius-control)] transition-colors"
            title="선택 도구"
          >
            <MousePointer2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleAddSticky}
            className="p-2 hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] rounded-[var(--ct-radius-control)] transition-colors"
            title="스티키 노트 추가"
          >
            <Square className="w-4 h-4 text-[var(--ct-warning)]" />
          </button>
          <button
            type="button"
            onClick={handleAddShape}
            className="p-2 hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] rounded-[var(--ct-radius-control)] transition-colors"
            title="다이어그램 도형 추가"
          >
            <Circle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleAddText}
            className="p-2 hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)] rounded-[var(--ct-radius-control)] transition-colors"
            title="텍스트 블록 추가"
          >
            <Type className="w-4 h-4" />
          </button>

          <div
            className={cn(
              'bg-[var(--ct-border-hairline)]',
              toolbarOrientation === 'vertical' ? 'w-full h-px' : 'h-5 w-px',
            )}
          />

          <button
            type="button"
            onClick={() =>
              setToolbarOrientation((prev) => (prev === 'vertical' ? 'horizontal' : 'vertical'))
            }
            className="p-1.5 hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)] rounded-[var(--ct-radius-control)] transition-colors"
            title="툴바 방향 전환"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.div>

      {/* 연결선 레이블 입력 Dialog (DEF-12) */}
      <Dialog
        open={Boolean(editingEdge)}
        onOpenChange={(open) => {
          if (!open) setEditingEdge(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>연결선 레이블 편집</DialogTitle>
            <DialogDescription>화살표 위에 표시할 텍스트를 입력하세요.</DialogDescription>
          </DialogHeader>
          <form id="edge-label-form" onSubmit={handleSaveEdgeLabel} className="space-y-2">
            <Label htmlFor="canvas-edge-label" className="text-[12px] font-semibold">
              레이블
            </Label>
            <Input
              id="canvas-edge-label"
              autoFocus
              value={edgeLabelInput}
              onChange={(e) => setEdgeLabelInput(e.target.value)}
              placeholder="예: 다음 단계"
            />
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingEdge(null)}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
            <Button
              type="submit"
              form="edge-label-form"
              variant="default"
              size="sm"
              className="whitespace-nowrap shrink-0"
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
