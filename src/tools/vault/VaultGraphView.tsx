import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Network, Search, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { extractWikiLinks, findNoteByWikiTarget } from './backlinks';
import type { VaultState } from './types';

interface VaultGraphViewProps {
  state: VaultState;
  activeNoteId: string | null;
  onOpenNote: (noteId: string) => void;
  onOpenWikiTarget: (target: string) => void;
}

interface GraphNode {
  id: string;
  noteId?: string;
  label: string;
  projectId?: string;
  projectName: string;
  color: string;
  tags: string[];
  pinned: boolean;
  ghost: boolean;
  inCount: number;
  outCount: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

interface GraphEdge {
  source: string;
  target: string;
}

export const VaultGraphView: React.FC<VaultGraphViewProps> = ({
  state,
  activeNoteId,
  onOpenNote,
  onOpenWikiTarget,
}) => {
  const { pick } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showGhosts, setShowGhosts] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoomUi, setZoomUi] = useState(1);

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  // 构建图谱节点与双向引用边
  const graphData = useMemo(() => {
    const visibleNotes =
      projectFilter === 'all'
        ? state.notes
        : state.notes.filter((n) => n.projectId === projectFilter);

    const nodeMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const edgeSet = new Set<string>();

    const projOrder = new Map(state.projects.map((p, idx) => [p.id, idx]));
    const total = Math.max(1, visibleNotes.length);

    visibleNotes.forEach((note, idx) => {
      const proj = projMap.get(note.projectId);
      const clusterIdx = projOrder.get(note.projectId) ?? 0;
      const angle = (idx / total) * Math.PI * 2 + clusterIdx * 0.45;
      const ring = 95 + (idx % 3) * 42;
      nodeMap.set(note.id, {
        id: note.id,
        noteId: note.id,
        label: note.title || pick('未命名笔记', 'Untitled'),
        projectId: note.projectId,
        projectName: proj?.name ?? pick('未分组', 'Unassigned'),
        color: proj?.color ?? '#818CF8',
        tags: note.tags,
        pinned: Boolean(note.pinned),
        ghost: false,
        inCount: 0,
        outCount: 0,
        x: Math.cos(angle) * ring,
        y: Math.sin(angle) * ring,
        vx: 0,
        vy: 0,
        radius: 8,
      });
    });

    visibleNotes.forEach((note) => {
      const links = extractWikiLinks(note.content);
      links.forEach((lnk) => {
        const matched = findNoteByWikiTarget(lnk.target, state.notes);
        if (matched && nodeMap.has(matched.id) && matched.id !== note.id) {
          const key = `${note.id}-->${matched.id}`;
          if (!edgeSet.has(key)) {
            edgeSet.add(key);
            edges.push({ source: note.id, target: matched.id });
          }
        } else if (!matched && showGhosts) {
          const ghostId = `ghost:${lnk.target.toLowerCase()}`;
          if (!nodeMap.has(ghostId)) {
            const srcNode = nodeMap.get(note.id)!;
            const jitter = (nodeMap.size * 1.9) % (Math.PI * 2);
            nodeMap.set(ghostId, {
              id: ghostId,
              label: lnk.target,
              projectName: pick('待建双链节点', 'Unresolved Link'),
              color: '#94A3B8',
              tags: [],
              pinned: false,
              ghost: true,
              inCount: 0,
              outCount: 0,
              x: srcNode.x + Math.cos(jitter) * 85,
              y: srcNode.y + Math.sin(jitter) * 85,
              vx: 0,
              vy: 0,
              radius: 6,
            });
          }
          const key = `${note.id}-->${ghostId}`;
          if (!edgeSet.has(key)) {
            edgeSet.add(key);
            edges.push({ source: note.id, target: ghostId });
          }
        }
      });
    });

    edges.forEach((e) => {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (s) s.outCount += 1;
      if (t) t.inCount += 1;
    });

    const nodes = Array.from(nodeMap.values()).map((n) => ({
      ...n,
      radius: n.ghost ? 6 : Math.min(15, 7.5 + (n.inCount + n.outCount) * 1.45 + (n.pinned ? 1.5 : 0)),
    }));

    const neighborMap = new Map<string, Set<string>>();
    nodes.forEach((n) => neighborMap.set(n.id, new Set([n.id])));
    edges.forEach((e) => {
      neighborMap.get(e.source)?.add(e.target);
      neighborMap.get(e.target)?.add(e.source);
    });

    const orphanCount = nodes.filter((n) => !n.ghost && n.inCount === 0 && n.outCount === 0).length;

    return { nodes, edges, neighborMap, orphanCount };
  }, [pick, projMap, projectFilter, showGhosts, state.notes, state.projects]);

  // 运行时可变物理状态（不触发 React 重渲染）
  const simRef = useRef<{
    nodes: GraphNode[];
    edges: GraphEdge[];
    camX: number;
    camY: number;
    zoom: number;
    dragNodeId: string | null;
    panning: boolean;
    pointerDownPos: { x: number; y: number } | null;
    lastPointer: { x: number; y: number };
    moved: boolean;
    hoveredId: string | null;
    energy: number;
  }>({
    nodes: [],
    edges: [],
    camX: 0,
    camY: 0,
    zoom: 1,
    dragNodeId: null,
    panning: false,
    pointerDownPos: null,
    lastPointer: { x: 0, y: 0 },
    moved: false,
    hoveredId: null,
    energy: 1,
  });

  useEffect(() => {
    // 尽量保留已有节点位置，切换筛选/新增连线时平滑过渡
    const prevPos = new Map(simRef.current.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    simRef.current.nodes = graphData.nodes.map((n) => {
      const old = prevPos.get(n.id);
      return old ? { ...n, x: old.x, y: old.y } : { ...n };
    });
    simRef.current.edges = graphData.edges;
    simRef.current.energy = 1;
  }, [graphData]);

  const searchNorm = search.trim().toLowerCase();
  const matchedIds = useMemo(() => {
    if (!searchNorm) return null;
    const set = new Set<string>();
    graphData.nodes.forEach((n) => {
      if (
        n.label.toLowerCase().includes(searchNorm) ||
        n.projectName.toLowerCase().includes(searchNorm) ||
        n.tags.some((t) => t.toLowerCase().includes(searchNorm))
      ) {
        set.add(n.id);
      }
    });
    return set;
  }, [graphData.nodes, searchNorm]);

  const resetCamera = () => {
    sfx.tap();
    simRef.current.camX = 0;
    simRef.current.camY = 0;
    simRef.current.zoom = 1;
    setZoomUi(1);
  };

  const adjustZoom = (factor: number) => {
    sfx.tap();
    const next = Math.max(0.45, Math.min(2.4, simRef.current.zoom * factor));
    simRef.current.zoom = next;
    setZoomUi(Number(next.toFixed(2)));
  };

  // 力导向仿真 + Canvas 2D 星空渲染循环
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const screenToWorld = (sx: number, sy: number) => {
      const w = wrap.clientWidth || 640;
      const h = wrap.clientHeight || 420;
      const { camX, camY, zoom } = simRef.current;
      return {
        x: (sx - w / 2) / zoom - camX,
        y: (sy - h / 2) / zoom - camY,
      };
    };

    const hitTest = (sx: number, sy: number): GraphNode | null => {
      const pt = screenToWorld(sx, sy);
      const nodes = simRef.current.nodes;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        const dx = pt.x - n.x;
        const dy = pt.y - n.y;
        const hitR = n.radius + 9 / simRef.current.zoom;
        if (dx * dx + dy * dy <= hitR * hitR) return n;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = hitTest(sx, sy);
      simRef.current.pointerDownPos = { x: sx, y: sy };
      simRef.current.lastPointer = { x: sx, y: sy };
      simRef.current.moved = false;
      if (hit) {
        simRef.current.dragNodeId = hit.id;
        simRef.current.energy = Math.max(simRef.current.energy, 0.5);
      } else {
        simRef.current.panning = true;
      }
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const dx = sx - simRef.current.lastPointer.x;
      const dy = sy - simRef.current.lastPointer.y;
      simRef.current.lastPointer = { x: sx, y: sy };

      if (simRef.current.pointerDownPos) {
        const totalDist = Math.hypot(
          sx - simRef.current.pointerDownPos.x,
          sy - simRef.current.pointerDownPos.y,
        );
        if (totalDist > 5) simRef.current.moved = true;
      }

      if (simRef.current.dragNodeId) {
        const world = screenToWorld(sx, sy);
        const node = simRef.current.nodes.find((n) => n.id === simRef.current.dragNodeId);
        if (node) {
          node.x = world.x;
          node.y = world.y;
          node.vx = 0;
          node.vy = 0;
          simRef.current.energy = 0.65;
        }
        canvas.style.cursor = 'grabbing';
        return;
      }

      if (simRef.current.panning) {
        simRef.current.camX += dx / simRef.current.zoom;
        simRef.current.camY += dy / simRef.current.zoom;
        canvas.style.cursor = 'grabbing';
        return;
      }

      const hit = hitTest(sx, sy);
      const nextHover = hit?.id ?? null;
      if (simRef.current.hoveredId !== nextHover) {
        simRef.current.hoveredId = nextHover;
        setHoveredId(nextHover);
      }
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wasClick = !simRef.current.moved;
      const hit = wasClick ? hitTest(sx, sy) : null;

      simRef.current.dragNodeId = null;
      simRef.current.panning = false;
      simRef.current.pointerDownPos = null;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (hit) {
        sfx.pop();
        if (hit.ghost) {
          onOpenWikiTarget(hit.label);
        } else if (hit.noteId) {
          onOpenNote(hit.noteId);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const next = Math.max(0.45, Math.min(2.4, simRef.current.zoom * factor));
      simRef.current.zoom = next;
      setZoomUi(Number(next.toFixed(2)));
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // 生成背景微星尘（固定种子，视觉稳定）
    const bgStars = Array.from({ length: 48 }, (_, i) => ({
      rx: ((i * 73 + 19) % 100) / 100,
      ry: ((i * 41 + 37) % 100) / 100,
      r: 0.7 + (i % 3) * 0.45,
      a: 0.14 + (i % 5) * 0.06,
    }));

    let rafId = 0;
    const render = () => {
      rafId = window.requestAnimationFrame(render);
      const w = wrap.clientWidth || 640;
      const h = wrap.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const sim = simRef.current;
      const { nodes, edges } = sim;
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      // 物理力学步进（逐渐降温节能）
      if (sim.energy > 0.004 && nodes.length > 0) {
        const repulsion = 2100;
        const springLen = 112;
        const springK = 0.022;
        const centerK = 0.0085;

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy + 60;
            const dist = Math.sqrt(distSq);
            const force = repulsion / distSq;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }

        edges.forEach((e) => {
          const a = nodeById.get(e.source);
          const b = nodeById.get(e.target);
          if (!a || !b) return;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const delta = (dist - springLen) * springK;
          const fx = (dx / dist) * delta;
          const fy = (dy / dist) * delta;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        });

        nodes.forEach((n) => {
          if (n.id === sim.dragNodeId) return;
          n.vx -= n.x * centerK;
          n.vy -= n.y * centerK;
          n.vx *= 0.84;
          n.vy *= 0.84;
          n.x += n.vx * Math.min(1, sim.energy * 1.4);
          n.y += n.vy * Math.min(1, sim.energy * 1.4);
        });

        if (!sim.dragNodeId) {
          sim.energy *= 0.986;
        }
      }

      // 绘制深空画布
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // 星空微尘背景
      bgStars.forEach((st) => {
        ctx.fillStyle = `rgba(199, 210, 254, ${st.a})`;
        ctx.beginPath();
        ctx.arc(st.rx * w, st.ry * h, st.r, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.translate(w / 2, h / 2);
      ctx.scale(sim.zoom, sim.zoom);
      ctx.translate(sim.camX, sim.camY);

      const focusId = sim.hoveredId;
      const focusNeighbors = focusId ? graphData.neighborMap.get(focusId) : null;

      // 1. 绘制连线
      edges.forEach((e) => {
        const a = nodeById.get(e.source);
        const b = nodeById.get(e.target);
        if (!a || !b) return;
        const isLit = !focusId || e.source === focusId || e.target === focusId;
        const isSearchDim =
          matchedIds && !matchedIds.has(e.source) && !matchedIds.has(e.target);
        const alpha = isSearchDim ? 0.08 : isLit ? (focusId ? 0.78 : 0.34) : 0.08;

        ctx.strokeStyle = isLit && focusId ? '#7DD3FC' : `rgba(165, 180, 252, ${alpha})`;
        ctx.lineWidth = isLit && focusId ? 1.8 / sim.zoom : 1.1 / sim.zoom;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // 细微方向箭头
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const tipX = b.x - Math.cos(angle) * (b.radius + 4);
        const tipY = b.y - Math.sin(angle) * (b.radius + 4);
        const head = 5.5 / Math.sqrt(sim.zoom);
        ctx.fillStyle = isLit && focusId ? '#7DD3FC' : `rgba(165, 180, 252, ${alpha * 1.15})`;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle - 0.42), tipY - head * Math.sin(angle - 0.42));
        ctx.lineTo(tipX - head * Math.cos(angle + 0.42), tipY - head * Math.sin(angle + 0.42));
        ctx.closePath();
        ctx.fill();
      });

      // 2. 绘制星图节点
      nodes.forEach((n) => {
        const isHovered = n.id === focusId;
        const isCurrent = n.noteId && n.noteId === activeNoteId;
        const isNeighbor = !focusNeighbors || focusNeighbors.has(n.id);
        const isMatched = !matchedIds || matchedIds.has(n.id);
        const dimmed = !isNeighbor || !isMatched;

        ctx.save();
        ctx.globalAlpha = dimmed ? 0.2 : 1;

        // 光晕层
        if (isHovered || isCurrent || n.pinned) {
          const glowR = n.radius * (isHovered ? 3.2 : 2.5);
          const grad = ctx.createRadialGradient(n.x, n.y, n.radius * 0.3, n.x, n.y, glowR);
          grad.addColorStop(0, `${n.color}70`);
          grad.addColorStop(1, 'rgba(5, 6, 11, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
          ctx.fill();
        }

        // 节点本体
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        if (n.ghost) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fill();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = '#94A3B8';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = n.color;
          ctx.fill();
          ctx.strokeStyle = isHovered || isCurrent ? '#FFFFFF' : 'rgba(255,255,255,0.45)';
          ctx.lineWidth = isHovered || isCurrent ? 2 : 1;
          ctx.stroke();
        }

        // 标签文字（缩放过小时仅显示高亮节点与高连接度节点）
        if (sim.zoom >= 0.72 || isHovered || isCurrent || n.inCount + n.outCount >= 2) {
          const label = n.label.length > 18 ? `${n.label.slice(0, 18)}…` : n.label;
          ctx.font = `${isHovered || isCurrent ? '600' : '500'} ${Math.max(10, 11.5 / Math.sqrt(sim.zoom))}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isHovered || isCurrent ? '#FFFFFF' : n.ghost ? '#94A3B8' : '#CBD5E1';
          ctx.fillText(label, n.x, n.y + n.radius + 5);
        }

        ctx.restore();
      });

      ctx.restore();
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [activeNoteId, graphData.neighborMap, matchedIds, onOpenNote, onOpenWikiTarget]);

  const hoveredNode = useMemo(
    () => (hoveredId ? graphData.nodes.find((n) => n.id === hoveredId) ?? null : null),
    [graphData.nodes, hoveredId],
  );

  return (
    <div className="space-y-3">
      {/* 顶部控制栏：搜索高亮 + 项目筛选 + 统计 + 缩放控制 */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={pick('高亮节点/标签...', 'Highlight node or tag...')}
              className="w-32 sm:w-40 bg-transparent text-xs text-white placeholder-slate-500 outline-none"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-slate-200 outline-none cursor-pointer"
          >
            <option value="all">{pick('全部项目星系', 'All Projects')}</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showGhosts}
              onChange={(e) => setShowGhosts(e.target.checked)}
              className="accent-sky-400 cursor-pointer"
            />
            <span>{pick('显示待建 [[双链]]', 'Show unresolved [[links]]')}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
          <div className="font-mono-tabular flex items-center gap-2 text-[11px] text-slate-400">
            <span>
              {pick('节点', 'Nodes')}: <strong className="text-white">{graphData.nodes.length}</strong>
            </span>
            <span className="text-white/20">·</span>
            <span>
              {pick('双链', 'Links')}: <strong className="text-sky-300">{graphData.edges.length}</strong>
            </span>
            <span className="text-white/20">·</span>
            <span>
              {pick('孤立', 'Orphans')}: <strong className="text-slate-300">{graphData.orphanCount}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => adjustZoom(0.85)}
              title={pick('缩小', 'Zoom out')}
              className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-tabular w-10 text-center text-[10px] text-slate-400">
              {Math.round(zoomUi * 100)}%
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(1.18)}
              title={pick('放大', 'Zoom in')}
              className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetCamera}
              title={pick('居中复位', 'Reset view')}
              className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <LocateFixed className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 星空双链画布舞台（随全屏工作台自适应铺满） */}
      <div
        ref={wrapRef}
        className="relative h-[52vh] min-h-[420px] sm:h-[calc(100dvh-230px)] sm:min-h-[540px] w-full overflow-hidden rounded-2xl border border-white/12 bg-[radial-gradient(circle_at_50%_45%,rgba(99,102,241,0.14),rgba(5,7,15,0.98)_70%)]"
      >
        <canvas
          ref={canvasRef}
          style={{ touchAction: 'none' }}
          className="block h-full w-full"
        />

        {/* 项目星系图例 */}
        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5 max-w-[75%]">
          {state.projects.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-2.5 py-0.5 text-[10px] text-slate-200 backdrop-blur-md"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
              <span>{p.name}</span>
            </span>
          ))}
        </div>

        {/* 悬停节点悬浮详情卡 */}
        {hoveredNode && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-xs rounded-2xl border border-indigo-300/30 bg-[#080c18]/92 px-3.5 py-2.5 text-xs shadow-[0_12px_36px_rgba(0,0,0,0.75)] backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: hoveredNode.color }}
              />
              <span className="truncate font-semibold text-white">{hoveredNode.label}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>{hoveredNode.projectName}</span>
              <span>·</span>
              <span>
                {pick(
                  `入链 ${hoveredNode.inCount} / 出链 ${hoveredNode.outCount}`,
                  `${hoveredNode.inCount} in / ${hoveredNode.outCount} out`,
                )}
              </span>
            </div>
            <div className="mt-1.5 text-[10px] font-medium text-sky-300">
              {hoveredNode.ghost
                ? pick('点击立即创建并跳转到此双链笔记 →', 'Click to create & open this linked note →')
                : pick('点击直接打开笔记编辑 · 拖拽可调整布局 →', 'Click to open note · drag to reposition →')}
            </div>
          </div>
        )}

        {/* 空连线提示 */}
        {graphData.nodes.length > 0 && graphData.edges.length === 0 && (
          <div className="pointer-events-none absolute bottom-3 right-3 hidden sm:inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/12 px-3 py-1.5 text-[11px] text-indigo-200 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            <span>
              {pick('在笔记正文中输入 [[标题]] 即可点亮双向星图连线', 'Type [[Note Title]] inside any note to light up constellation links')}
            </span>
          </div>
        )}

        {graphData.nodes.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-slate-400">
            <Network className="h-8 w-8 text-indigo-300/60" />
            <p className="text-xs">
              {pick('当前筛选下暂无笔记节点', 'No notes in the selected filter yet')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
