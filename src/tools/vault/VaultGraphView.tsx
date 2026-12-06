import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  GitBranch,
  LocateFixed,
  Network,
  Search,
  Sparkles,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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

type EdgeKind = 'wiki' | 'tag' | 'project';

interface GraphNode {
  id: string;
  noteId?: string;
  label: string;
  projectId: string;
  projectName: string;
  color: string;
  rgb: [number, number, number];
  tags: string[];
  pinned: boolean;
  ghost: boolean;
  wikiIn: number;
  wikiOut: number;
  degree: number;
  clusterX: number;
  clusterY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  twinklePhase: number;
  twinkleSpeed: number;
}

interface GraphEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  curveSign: number;
  curveBend: number;
  pulseOffset: number;
  pulseSpeed: number;
  tagLabel?: string;
}

interface BgStar {
  nx: number;
  ny: number;
  depth: number;
  size: number;
  alpha: number;
  color: string;
  phase: number;
  speed: number;
}

const STAR_PALETTE = ['#FFFFFF', '#CBE8FF', '#DCE7FF', '#E3D5FF', '#FFE6C4', '#BFDFFF'];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [129, 140, 248];
}

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}

/** 确定性伪随机，保证星空背景与初始星位自然且不抖动 */
function seeded(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** 二次贝塞尔曲线上 t∈[0,1] 的坐标点 */
function quadPoint(
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
  t: number,
): [number, number] {
  const mt = 1 - t;
  return [
    mt * mt * ax + 2 * mt * t * cx + t * t * bx,
    mt * mt * ay + 2 * mt * t * cy + t * t * by,
  ];
}

/** 为同项目星系构建干净的最小生成树（MST）星座骨架，避免网状杂乱 */
function buildProjectConstellationMst(nodes: GraphNode[]): Array<[GraphNode, GraphNode]> {
  if (nodes.length < 2) return [];
  const connected = new Set<number>([0]);
  const pairs: Array<[GraphNode, GraphNode]> = [];
  while (connected.size < nodes.length) {
    let bestI = -1;
    let bestJ = -1;
    let bestDist = Infinity;
    for (const i of connected) {
      for (let j = 0; j < nodes.length; j++) {
        if (connected.has(j)) continue;
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI < 0 || bestJ < 0) break;
    connected.add(bestJ);
    pairs.push([nodes[bestI], nodes[bestJ]]);
  }
  return pairs;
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
  const [showConstellations, setShowConstellations] = useState(true);
  const [showTagLinks, setShowTagLinks] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoomUi, setZoomUi] = useState(1);

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  // 1. 构建三层星图拓扑（恒星节点 + 显式双链星丝 + 星座 MST 骨架 + 标签共振线）
  const graphData = useMemo(() => {
    const visibleNotes =
      projectFilter === 'all'
        ? state.notes
        : state.notes.filter((n) => n.projectId === projectFilter);

    const activeProjIds = Array.from(new Set(visibleNotes.map((n) => n.projectId)));
    const projAnchors = new Map<string, { x: number; y: number }>();

    // 按项目星系分配舒展的宽幅星域中心（16:9 椭圆展开，避免中心拥挤）
    activeProjIds.forEach((pid, idx) => {
      if (activeProjIds.length === 1) {
        projAnchors.set(pid, { x: 0, y: 0 });
      } else if (activeProjIds.length === 2) {
        projAnchors.set(pid, { x: idx === 0 ? -240 : 240, y: idx === 0 ? -36 : 36 });
      } else {
        const angle = (idx / activeProjIds.length) * Math.PI * 2 - Math.PI / 6;
        projAnchors.set(pid, {
          x: Math.cos(angle) * 290,
          y: Math.sin(angle) * 165,
        });
      }
    });

    const nodeMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const wikiEdgeSet = new Set<string>();
    const pairUsedSet = new Set<string>();

    const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

    // 按项目分组以便给每个星系做黄金角螺旋分布
    const notesByProj = new Map<string, typeof visibleNotes>();
    visibleNotes.forEach((n) => {
      const list = notesByProj.get(n.projectId) ?? [];
      list.push(n);
      notesByProj.set(n.projectId, list);
    });

    const goldenAngle = 2.399963229728653;
    let seedIdx = 1;

    notesByProj.forEach((list, pid) => {
      const anchor = projAnchors.get(pid) ?? { x: 0, y: 0 };
      const proj = projMap.get(pid);
      const color = proj?.color ?? '#818CF8';
      const rgb = hexToRgb(color);
      const spreadScale = activeProjIds.length === 1 ? 1.25 : 0.92;

      list.forEach((note, i) => {
        const s = seedIdx++;
        const r = (90 + Math.sqrt(i + 0.5) * 98) * spreadScale;
        const theta = i * goldenAngle + seeded(s * 3) * 0.65;
        nodeMap.set(note.id, {
          id: note.id,
          noteId: note.id,
          label: note.title || pick('未命名笔记', 'Untitled'),
          projectId: pid,
          projectName: proj?.name ?? pick('未分组', 'Unassigned'),
          color,
          rgb,
          tags: note.tags,
          pinned: Boolean(note.pinned),
          ghost: false,
          wikiIn: 0,
          wikiOut: 0,
          degree: 0,
          clusterX: anchor.x,
          clusterY: anchor.y,
          x: anchor.x + Math.cos(theta) * r * 1.22,
          y: anchor.y + Math.sin(theta) * r * 0.78,
          vx: 0,
          vy: 0,
          radius: 5.5,
          twinklePhase: seeded(s * 7) * Math.PI * 2,
          twinkleSpeed: 1.1 + seeded(s * 11) * 1.6,
        });
      });
    });

    // Tier 1：显式 [[双向链接]] 核心星链
    let edgeSeed = 1;
    visibleNotes.forEach((note) => {
      const links = extractWikiLinks(note.content);
      links.forEach((lnk) => {
        const matched = findNoteByWikiTarget(lnk.target, state.notes);
        if (matched && nodeMap.has(matched.id) && matched.id !== note.id) {
          const k = `${note.id}-->${matched.id}`;
          if (!wikiEdgeSet.has(k)) {
            wikiEdgeSet.add(k);
            pairUsedSet.add(pairKey(note.id, matched.id));
            const es = edgeSeed++;
            edges.push({
              source: note.id,
              target: matched.id,
              kind: 'wiki',
              curveSign: es % 2 === 0 ? 1 : -1,
              curveBend: 0.14 + seeded(es * 5) * 0.08,
              pulseOffset: seeded(es * 13),
              pulseSpeed: 0.24 + seeded(es * 17) * 0.12,
            });
          }
        } else if (!matched && showGhosts) {
          const ghostId = `ghost:${lnk.target.toLowerCase()}`;
          if (!nodeMap.has(ghostId)) {
            const srcNode = nodeMap.get(note.id)!;
            const gs = seedIdx++;
            const jitter = seeded(gs * 19) * Math.PI * 2;
            nodeMap.set(ghostId, {
              id: ghostId,
              label: lnk.target,
              projectId: srcNode.projectId,
              projectName: pick('待建原恒星', 'Unresolved Protostar'),
              color: '#94A3B8',
              rgb: [148, 163, 184],
              tags: [],
              pinned: false,
              ghost: true,
              wikiIn: 0,
              wikiOut: 0,
              degree: 0,
              clusterX: srcNode.clusterX,
              clusterY: srcNode.clusterY,
              x: srcNode.x + Math.cos(jitter) * 155,
              y: srcNode.y + Math.sin(jitter) * 115,
              vx: 0,
              vy: 0,
              radius: 4.5,
              twinklePhase: seeded(gs * 23) * Math.PI * 2,
              twinkleSpeed: 2.0,
            });
          }
          const k = `${note.id}-->${ghostId}`;
          if (!wikiEdgeSet.has(k)) {
            wikiEdgeSet.add(k);
            pairUsedSet.add(pairKey(note.id, ghostId));
            const es = edgeSeed++;
            edges.push({
              source: note.id,
              target: ghostId,
              kind: 'wiki',
              curveSign: es % 2 === 0 ? 1 : -1,
              curveBend: 0.16,
              pulseOffset: seeded(es * 29),
              pulseSpeed: 0.22,
            });
          }
        }
      });
    });

    // Tier 2：同 #tag 标签共振微星丝
    if (showTagLinks) {
      const notesByTag = new Map<string, string[]>();
      visibleNotes.forEach((n) => {
        n.tags.forEach((t) => {
          const norm = t.trim().toLowerCase();
          if (!norm) return;
          const list = notesByTag.get(norm) ?? [];
          list.push(n.id);
          notesByTag.set(norm, list);
        });
      });

      notesByTag.forEach((ids, tag) => {
        if (ids.length < 2 || ids.length > 10) return;
        for (let i = 0; i < ids.length - 1; i++) {
          const a = ids[i];
          const b = ids[i + 1];
          const pk = pairKey(a, b);
          if (pairUsedSet.has(pk)) continue;
          pairUsedSet.add(pk);
          const es = edgeSeed++;
          edges.push({
            source: a,
            target: b,
            kind: 'tag',
            curveSign: es % 2 === 0 ? 1 : -1,
            curveBend: 0.1,
            pulseOffset: seeded(es * 31),
            pulseSpeed: 0.14,
            tagLabel: tag,
          });
        }
      });
    }

    // Tier 3：同项目星系 MST 星座骨架（干净优雅，绝不乱连）
    if (showConstellations) {
      notesByProj.forEach((list) => {
        const projNodes = list
          .map((n) => nodeMap.get(n.id))
          .filter((x): x is GraphNode => Boolean(x));
        const mst = buildProjectConstellationMst(projNodes);
        mst.forEach(([a, b]) => {
          const pk = pairKey(a.id, b.id);
          if (pairUsedSet.has(pk)) return;
          pairUsedSet.add(pk);
          const es = edgeSeed++;
          edges.push({
            source: a.id,
            target: b.id,
            kind: 'project',
            curveSign: es % 2 === 0 ? 1 : -1,
            curveBend: 0.06,
            pulseOffset: seeded(es * 37),
            pulseSpeed: 0.09,
          });
        });
      });
    }

    // 统计度数与恒星亮度半径
    edges.forEach((e) => {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (e.kind === 'wiki') {
        if (s) s.wikiOut += 1;
        if (t) t.wikiIn += 1;
      }
      if (s) s.degree += e.kind === 'wiki' ? 2 : 1;
      if (t) t.degree += e.kind === 'wiki' ? 2 : 1;
    });

    const nodes = Array.from(nodeMap.values()).map((n) => ({
      ...n,
      radius: n.ghost
        ? 4.2
        : Math.min(10.5, 4.8 + Math.sqrt(n.degree) * 1.45 + (n.pinned ? 1.4 : 0)),
    }));

    const neighborMap = new Map<string, Set<string>>();
    nodes.forEach((n) => neighborMap.set(n.id, new Set([n.id])));
    edges.forEach((e) => {
      neighborMap.get(e.source)?.add(e.target);
      neighborMap.get(e.target)?.add(e.source);
    });

    const wikiLinkCount = edges.filter((e) => e.kind === 'wiki').length;
    const constellationCount = edges.filter((e) => e.kind !== 'wiki').length;

    return { nodes, edges, neighborMap, wikiLinkCount, constellationCount };
  }, [pick, projMap, projectFilter, showConstellations, showGhosts, showTagLinks, state.notes]);

  // 2. 运行时可变物理与平滑相机状态
  const simRef = useRef<{
    nodes: GraphNode[];
    edges: GraphEdge[];
    camX: number;
    camY: number;
    zoom: number;
    targetCamX: number;
    targetCamY: number;
    targetZoom: number;
    needsAutoFit: boolean;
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
    targetCamX: 0,
    targetCamY: 0,
    targetZoom: 1,
    needsAutoFit: true,
    dragNodeId: null,
    panning: false,
    pointerDownPos: null,
    lastPointer: { x: 0, y: 0 },
    moved: false,
    hoveredId: null,
    energy: 1,
  });

  const computeAutoFit = useCallback(() => {
    const wrap = wrapRef.current;
    const nodes = simRef.current.nodes;
    if (!wrap || nodes.length === 0) return;
    const w = wrap.clientWidth || 960;
    const h = wrap.clientHeight || 540;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    nodes.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    });

    const spanX = Math.max(260, maxX - minX + 240);
    const spanY = Math.max(200, maxY - minY + 190);
    const fitZoom = Math.max(0.55, Math.min(1.45, Math.min(w / spanX, h / spanY) * 0.88));
    simRef.current.targetCamX = -(minX + maxX) / 2;
    simRef.current.targetCamY = -(minY + maxY) / 2;
    simRef.current.targetZoom = fitZoom;
    setZoomUi(Number(fitZoom.toFixed(2)));
  }, []);

  useEffect(() => {
    const prevPos = new Map(simRef.current.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    simRef.current.nodes = graphData.nodes.map((n) => {
      const old = prevPos.get(n.id);
      return old ? { ...n, x: old.x, y: old.y } : { ...n };
    });
    simRef.current.edges = graphData.edges;
    simRef.current.energy = 1;
    simRef.current.needsAutoFit = true;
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
    computeAutoFit();
  };

  const adjustZoom = (factor: number) => {
    sfx.tap();
    const next = Math.max(0.42, Math.min(2.6, simRef.current.targetZoom * factor));
    simRef.current.targetZoom = next;
    setZoomUi(Number(next.toFixed(2)));
  };

  // 3. 光学星空 + 力导向物理 + Additive 星链光子流主循环
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const screenToWorld = (sx: number, sy: number) => {
      const w = wrap.clientWidth || 800;
      const h = wrap.clientHeight || 520;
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
        const hitR = Math.max(n.radius * 2.2, 16) / Math.sqrt(simRef.current.zoom);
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
      simRef.current.needsAutoFit = false;
      if (hit) {
        simRef.current.dragNodeId = hit.id;
        simRef.current.energy = Math.max(simRef.current.energy, 0.55);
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
        if (
          Math.hypot(sx - simRef.current.pointerDownPos.x, sy - simRef.current.pointerDownPos.y) > 5
        ) {
          simRef.current.moved = true;
        }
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
        simRef.current.targetCamX += dx / simRef.current.zoom;
        simRef.current.targetCamY += dy / simRef.current.zoom;
        simRef.current.camX = simRef.current.targetCamX;
        simRef.current.camY = simRef.current.targetCamY;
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
      simRef.current.needsAutoFit = false;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const next = Math.max(0.42, Math.min(2.6, simRef.current.targetZoom * factor));
      simRef.current.targetZoom = next;
      setZoomUi(Number(next.toFixed(2)));
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // 生成 220 颗三层景深微闪真实色温背景恒星
    const bgStars: BgStar[] = Array.from({ length: 220 }, (_, i) => {
      const tier = i % 10 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
      return {
        nx: seeded(i * 17 + 3),
        ny: seeded(i * 29 + 7),
        depth: tier === 2 ? 0.34 : tier === 1 ? 0.18 : 0.08,
        size: tier === 2 ? 1.45 + seeded(i * 5) * 0.7 : tier === 1 ? 0.9 + seeded(i * 7) * 0.5 : 0.55 + seeded(i * 11) * 0.35,
        alpha: tier === 2 ? 0.72 : tier === 1 ? 0.42 : 0.24,
        color: STAR_PALETTE[i % STAR_PALETTE.length],
        phase: seeded(i * 43) * Math.PI * 2,
        speed: 0.55 + seeded(i * 53) * 1.45,
      };
    });

    const startTime = performance.now();
    let frameCount = 0;
    let rafId = 0;

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);
      const t = (now - startTime) * 0.001;
      frameCount += 1;

      const w = wrap.clientWidth || 800;
      const h = wrap.clientHeight || 520;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const sim = simRef.current;
      const { nodes, edges } = sim;
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      // 物理力学步进（宽幅星系斥力 + 弹性星链张力 + 柔和星系锚点引力）
      if (sim.energy > 0.003 && nodes.length > 0) {
        const repulsion = 6400;

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy + 140;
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
          const restLen = e.kind === 'wiki' ? 190 : e.kind === 'tag' ? 210 : 170;
          const k = e.kind === 'wiki' ? 0.022 : e.kind === 'tag' ? 0.011 : 0.013;
          const delta = (dist - restLen) * k;
          const fx = (dx / dist) * delta;
          const fy = (dy / dist) * delta;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        });

        nodes.forEach((n) => {
          if (n.id === sim.dragNodeId) return;
          // 柔和星系归属引力（保留 16:9 横向舒展度）
          n.vx += (n.clusterX - n.x) * 0.0042;
          n.vy += (n.clusterY - n.y) * 0.0068;
          n.vx *= 0.84;
          n.vy *= 0.84;
          const step = Math.min(1, sim.energy * 1.35);
          n.x += n.vx * step;
          n.y += n.vy * step;
        });

        if (!sim.dragNodeId) {
          sim.energy *= 0.982;
        }
      }

      // 布局初步舒展后自动适配相机居中铺满全屏
      if (sim.needsAutoFit && (frameCount === 18 || frameCount === 48 || sim.energy < 0.08)) {
        computeAutoFit();
        if (sim.energy < 0.08 || frameCount >= 48) {
          sim.needsAutoFit = false;
        }
      }

      // 相机阻尼插值
      sim.camX += (sim.targetCamX - sim.camX) * 0.12;
      sim.camY += (sim.targetCamY - sim.camY) * 0.12;
      sim.zoom += (sim.targetZoom - sim.zoom) * 0.14;

      // ---- 开始绘制深空光学星空画布 ----
      ctx.save();
      ctx.scale(dpr, dpr);

      // 0. 深空宇宙底色 + 隐约银河尘带
      const bgGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.46,
        20,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.78,
      );
      bgGrad.addColorStop(0, '#0a0f22');
      bgGrad.addColorStop(0.52, '#050814');
      bgGrad.addColorStop(1, '#020308');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // 斜向银河微尘光带
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(-0.34);
      const milky = ctx.createLinearGradient(0, -h * 0.42, 0, h * 0.42);
      milky.addColorStop(0, 'rgba(0,0,0,0)');
      milky.addColorStop(0.45, 'rgba(67, 56, 202, 0.055)');
      milky.addColorStop(0.5, 'rgba(56, 189, 248, 0.065)');
      milky.addColorStop(0.56, 'rgba(139, 92, 246, 0.045)');
      milky.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = milky;
      ctx.fillRect(-w, -h * 0.42, w * 2, h * 0.84);
      ctx.restore();

      // 1. 三层视差微闪背景恒星
      for (let i = 0; i < bgStars.length; i++) {
        const st = bgStars[i];
        const px = ((st.nx * w + sim.camX * st.depth * sim.zoom) % w + w) % w;
        const py = ((st.ny * h + sim.camY * st.depth * sim.zoom) % h + h) % h;
        const twinkle = 0.58 + 0.42 * Math.sin(t * st.speed + st.phase);
        ctx.globalAlpha = st.alpha * twinkle;
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.arc(px, py, st.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 进入世界坐标系
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(sim.zoom, sim.zoom);
      ctx.translate(sim.camX, sim.camY);

      // 2. 项目星系体积星云团（Additive 光叠加）
      const clusterAccum = new Map<
        string,
        { sumX: number; sumY: number; count: number; rgb: [number, number, number] }
      >();
      nodes.forEach((n) => {
        if (n.ghost) return;
        const acc = clusterAccum.get(n.projectId) ?? {
          sumX: 0,
          sumY: 0,
          count: 0,
          rgb: n.rgb,
        };
        acc.sumX += n.x;
        acc.sumY += n.y;
        acc.count += 1;
        clusterAccum.set(n.projectId, acc);
      });

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      clusterAccum.forEach((c) => {
        const cx = c.sumX / c.count;
        const cy = c.sumY / c.count;
        const nebR = Math.min(360, 175 + c.count * 26);
        const breath = 1 + Math.sin(t * 0.5 + cx * 0.01) * 0.04;
        const neb = ctx.createRadialGradient(cx, cy, 8, cx, cy, nebR * breath);
        neb.addColorStop(0, rgba(c.rgb, 0.11));
        neb.addColorStop(0.45, rgba(c.rgb, 0.042));
        neb.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = neb;
        ctx.beginPath();
        ctx.arc(cx, cy, nebR * breath, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      const focusId = sim.hoveredId;
      const focusNeighbors = focusId ? graphData.neighborMap.get(focusId) : null;

      // 3. 绘制三层光学弧形星链 + 流动光子脉冲（Additive 发光叠加）
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      edges.forEach((e) => {
        const a = nodeById.get(e.source);
        const b = nodeById.get(e.target);
        if (!a || !b) return;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        // 垂直法向弯曲控制点，让星链像真实引力弧线一样优雅舒展
        const nx = (-dy / dist) * e.curveSign * dist * e.curveBend;
        const ny = (dx / dist) * e.curveSign * dist * e.curveBend;
        const cx = (a.x + b.x) / 2 + nx;
        const cy = (a.y + b.y) / 2 + ny;

        const isLit = !focusId || e.source === focusId || e.target === focusId;
        const isSearchDim =
          matchedIds && !matchedIds.has(e.source) && !matchedIds.has(e.target);
        const dimFactor = isSearchDim ? 0.14 : isLit ? 1 : 0.16;

        if (e.kind === 'wiki') {
          // 显式 [[双链]] 核心星链：外层光晕 + 白热精细光丝 + 持续流动双光子拖尾
          const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
          grad.addColorStop(0, rgba(a.rgb, 0.78 * dimFactor));
          grad.addColorStop(0.5, `rgba(224, 242, 254, ${0.9 * dimFactor})`);
          grad.addColorStop(1, rgba(b.rgb, 0.78 * dimFactor));

          // 柔光外晕
          ctx.strokeStyle = rgba(a.rgb, (focusId && isLit ? 0.34 : 0.18) * dimFactor);
          ctx.lineWidth = (focusId && isLit ? 6.5 : 4.2) / Math.sqrt(sim.zoom);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, b.x, b.y);
          ctx.stroke();

          // 细锐内芯光丝
          ctx.strokeStyle = grad;
          ctx.lineWidth = (focusId && isLit ? 1.75 : 1.15) / Math.sqrt(sim.zoom);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, b.x, b.y);
          ctx.stroke();

          // 沿弧线从源恒星流向目标恒星的光子脉冲（带拖尾渐变）
          if (dimFactor > 0.3) {
            for (let p = 0; p < 2; p++) {
              const prog = (t * e.pulseSpeed + e.pulseOffset + p * 0.5) % 1;
              const [px, py] = quadPoint(a.x, a.y, cx, cy, b.x, b.y, prog);
              const tailT = Math.max(0, prog - 0.11);
              const [tx, ty] = quadPoint(a.x, a.y, cx, cy, b.x, b.y, tailT);
              const fade = Math.sin(prog * Math.PI);

              const tailGrad = ctx.createLinearGradient(tx, ty, px, py);
              tailGrad.addColorStop(0, 'rgba(255,255,255,0)');
              tailGrad.addColorStop(1, `rgba(224,242,254,${0.85 * fade})`);
              ctx.strokeStyle = tailGrad;
              ctx.lineWidth = 2.1 / Math.sqrt(sim.zoom);
              ctx.beginPath();
              ctx.moveTo(tx, ty);
              ctx.lineTo(px, py);
              ctx.stroke();

              const pGlow = ctx.createRadialGradient(px, py, 0.2, px, py, 6.5 / Math.sqrt(sim.zoom));
              pGlow.addColorStop(0, `rgba(255,255,255,${0.95 * fade})`);
              pGlow.addColorStop(0.45, rgba(b.rgb, 0.55 * fade));
              pGlow.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = pGlow;
              ctx.beginPath();
              ctx.arc(px, py, 6.5 / Math.sqrt(sim.zoom), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (e.kind === 'tag') {
          // 共享 #tag 微共振星丝
          ctx.setLineDash([4, 6]);
          ctx.strokeStyle = `rgba(196, 181, 253, ${(focusId && isLit ? 0.52 : 0.2) * dimFactor})`;
          ctx.lineWidth = (focusId && isLit ? 1.25 : 0.85) / Math.sqrt(sim.zoom);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, b.x, b.y);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // 同项目 MST 星座骨架（如天文星图的极细引力连线）
          const spineGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
          spineGrad.addColorStop(0, rgba(a.rgb, (focusId && isLit ? 0.44 : 0.16) * dimFactor));
          spineGrad.addColorStop(0.5, `rgba(199, 210, 254, ${(focusId && isLit ? 0.48 : 0.13) * dimFactor})`);
          spineGrad.addColorStop(1, rgba(b.rgb, (focusId && isLit ? 0.44 : 0.16) * dimFactor));
          ctx.strokeStyle = spineGrad;
          ctx.lineWidth = (focusId && isLit ? 1.2 : 0.78) / Math.sqrt(sim.zoom);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, b.x, b.y);
          ctx.stroke();

          // 极缓慢星尘微光点沿星座骨架漂移
          if (dimFactor > 0.3) {
            const prog = (t * e.pulseSpeed + e.pulseOffset) % 1;
            const [px, py] = quadPoint(a.x, a.y, cx, cy, b.x, b.y, prog);
            const fade = Math.sin(prog * Math.PI) * 0.48;
            ctx.fillStyle = rgba(a.rgb, fade);
            ctx.beginPath();
            ctx.arc(px, py, 1.8 / Math.sqrt(sim.zoom), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      });

      ctx.restore();

      // 4. 绘制光学真实恒星节点（多层辉光 + 十字星芒 + 白热星核 + 瞄准刻度环）
      nodes.forEach((n) => {
        const isHovered = n.id === focusId;
        const isCurrent = Boolean(n.noteId && n.noteId === activeNoteId);
        const isNeighbor = !focusNeighbors || focusNeighbors.has(n.id);
        const isMatched = !matchedIds || matchedIds.has(n.id);
        const dimmed = !isNeighbor || !isMatched;
        const alpha = dimmed ? 0.18 : 1;

        // 细微宇宙呼吸偏移（极克制，让星图充满生命感）
        const driftX = sim.dragNodeId === n.id ? 0 : Math.sin(t * 0.65 + n.twinklePhase) * 0.6;
        const driftY = sim.dragNodeId === n.id ? 0 : Math.cos(t * 0.55 + n.twinklePhase) * 0.6;
        const sx = n.x + driftX;
        const sy = n.y + driftY;
        const shimmer = 0.88 + 0.12 * Math.sin(t * n.twinkleSpeed + n.twinklePhase);

        ctx.save();
        ctx.globalAlpha = alpha;

        if (n.ghost) {
          // 待建 [[双链]] 原恒星：淡光虚线轨道环 + 微弱星核
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const gHalo = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 18 * shimmer);
          gHalo.addColorStop(0, 'rgba(186, 230, 253, 0.32)');
          gHalo.addColorStop(0.5, 'rgba(129, 140, 248, 0.12)');
          gHalo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = gHalo;
          ctx.beginPath();
          ctx.arc(sx, sy, 18 * shimmer, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(t * 0.35);
          ctx.setLineDash([3, 3.5]);
          ctx.strokeStyle = isHovered ? '#7DD3FC' : 'rgba(148, 163, 184, 0.62)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          ctx.fillStyle = isHovered ? '#E0F2FE' : 'rgba(203, 213, 225, 0.82)';
          ctx.beginPath();
          ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 真实恒星体：Additive 光学辉光 + 4向衍射星芒 + 白热星核
          const r = n.radius * (isHovered ? 1.24 : isCurrent ? 1.14 : 1);

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';

          // 4a. 广域大气光晕
          const coronaR = r * (isHovered ? 6.4 : isCurrent ? 5.6 : 4.6) * shimmer;
          const corona = ctx.createRadialGradient(sx, sy, r * 0.15, sx, sy, coronaR);
          corona.addColorStop(0, rgba(n.rgb, 0.42));
          corona.addColorStop(0.32, rgba(n.rgb, 0.15));
          corona.addColorStop(0.7, rgba(n.rgb, 0.035));
          corona.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = corona;
          ctx.beginPath();
          ctx.arc(sx, sy, coronaR, 0, Math.PI * 2);
          ctx.fill();

          // 4b. 内层色球辉光
          const innerR = r * 2.35;
          const inner = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, innerR);
          inner.addColorStop(0, 'rgba(255,255,255,0.96)');
          inner.addColorStop(0.35, rgba(n.rgb, 0.78));
          inner.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = inner;
          ctx.beginPath();
          ctx.arc(sx, sy, innerR, 0, Math.PI * 2);
          ctx.fill();

          // 4c. 光学十字衍射星芒（Hubble / JWST 质感）
          const spikeLen =
            r *
            (isHovered ? 5.4 : isCurrent || n.pinned || n.wikiIn + n.wikiOut > 0 ? 4.2 : 2.9) *
            shimmer;
          const drawSpike = (angle: number, len: number, thick: number, peakAlpha: number) => {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(angle);
            const sg = ctx.createLinearGradient(-len, 0, len, 0);
            sg.addColorStop(0, 'rgba(255,255,255,0)');
            sg.addColorStop(0.42, rgba(n.rgb, peakAlpha * 0.48));
            sg.addColorStop(0.5, `rgba(255,255,255,${peakAlpha})`);
            sg.addColorStop(0.58, rgba(n.rgb, peakAlpha * 0.48));
            sg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.moveTo(-len, 0);
            ctx.quadraticCurveTo(0, -thick, len, 0);
            ctx.quadraticCurveTo(0, thick, -len, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          };

          drawSpike(0, spikeLen, Math.max(0.9, r * 0.2), isHovered ? 0.92 : 0.72);
          drawSpike(Math.PI / 2, spikeLen, Math.max(0.9, r * 0.2), isHovered ? 0.92 : 0.72);
          if (isHovered || isCurrent || n.pinned || n.wikiIn + n.wikiOut >= 1) {
            drawSpike(Math.PI / 4, spikeLen * 0.52, Math.max(0.55, r * 0.12), 0.36);
            drawSpike(-Math.PI / 4, spikeLen * 0.52, Math.max(0.55, r * 0.12), 0.36);
          }

          // 4d. 白热恒星内核
          const core = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.85);
          core.addColorStop(0, '#FFFFFF');
          core.addColorStop(0.55, '#F0F9FF');
          core.addColorStop(1, rgba(n.rgb, 0.15));
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.arc(sx, sy, r * 0.85, 0, Math.PI * 2);
          ctx.fill();

          ctx.restore();

          // 4e. 当前笔记 / 悬停恒星的精密天文刻度轨道环
          if (isHovered || isCurrent) {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(t * (isHovered ? 0.55 : 0.25));
            ctx.strokeStyle = isHovered ? 'rgba(255,255,255,0.68)' : rgba(n.rgb, 0.55);
            ctx.lineWidth = 1.05 / Math.sqrt(sim.zoom);
            const ringR = r * 2.55;
            for (let arc = 0; arc < 3; arc++) {
              const a0 = (arc * Math.PI * 2) / 3 + 0.22;
              const a1 = ((arc + 1) * Math.PI * 2) / 3 - 0.22;
              ctx.beginPath();
              ctx.arc(0, 0, ringR, a0, a1);
              ctx.stroke();
            }
            ctx.restore();
          }
        }

        // 5. 清晰耐看的恒星名称标签
        const showLabel =
          sim.zoom >= 0.62 || isHovered || isCurrent || n.wikiIn + n.wikiOut >= 1;
        if (showLabel) {
          const label = n.label.length > 20 ? `${n.label.slice(0, 20)}…` : n.label;
          const fontSize = Math.max(10.5, 12 / Math.sqrt(sim.zoom));
          ctx.font = `${isHovered || isCurrent ? '600' : '500'} ${fontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          const ly = sy + (n.ghost ? 13 : n.radius * 2.1 + 7);

          if (isHovered || isCurrent) {
            const metrics = ctx.measureText(label);
            const padX = 7 / Math.sqrt(sim.zoom);
            const padY = 3 / Math.sqrt(sim.zoom);
            const boxW = metrics.width + padX * 2;
            const boxH = fontSize + padY * 2;
            ctx.fillStyle = 'rgba(5, 8, 18, 0.82)';
            ctx.strokeStyle = isHovered ? 'rgba(186, 230, 253, 0.45)' : rgba(n.rgb, 0.4);
            ctx.lineWidth = 0.9 / Math.sqrt(sim.zoom);
            ctx.beginPath();
            ctx.roundRect(sx - boxW / 2, ly - padY, boxW, boxH, 6 / Math.sqrt(sim.zoom));
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.shadowColor = 'rgba(2, 4, 12, 0.95)';
            ctx.shadowBlur = 8;
          }

          ctx.fillStyle = isHovered
            ? '#FFFFFF'
            : isCurrent
              ? '#E0F2FE'
              : n.ghost
                ? 'rgba(148, 163, 184, 0.82)'
                : 'rgba(226, 232, 240, 0.88)';
          ctx.fillText(label, sx, ly);
          ctx.shadowBlur = 0;
        }

        ctx.restore();
      });

      ctx.restore();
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
  }, [
    activeNoteId,
    computeAutoFit,
    graphData.neighborMap,
    matchedIds,
    onOpenNote,
    onOpenWikiTarget,
  ]);

  const hoveredNode = useMemo(
    () => (hoveredId ? graphData.nodes.find((n) => n.id === hoveredId) ?? null : null),
    [graphData.nodes, hoveredId],
  );

  return (
    <div className="space-y-3">
      {/* 顶部星图控制条 */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={pick('搜索星辰 / 标签...', 'Search star or tag...')}
              className="w-32 sm:w-40 bg-transparent text-xs text-white placeholder-slate-500 outline-none"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/55 px-2.5 py-1.5 text-xs text-slate-200 outline-none cursor-pointer"
          >
            <option value="all">{pick('全部项目星系', 'All Galaxies')}</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              sfx.tap();
              setShowConstellations((v) => !v);
            }}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
              showConstellations
                ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-100'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <Compass className="h-3 w-3 text-sky-300" />
            <span>{pick('星座骨架', 'Constellations')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfx.tap();
              setShowTagLinks((v) => !v);
            }}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
              showTagLinks
                ? 'border-violet-400/40 bg-violet-500/15 text-violet-100'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <Tag className="h-3 w-3 text-violet-300" />
            <span>{pick('标签共振', 'Tag Links')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfx.tap();
              setShowGhosts((v) => !v);
            }}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
              showGhosts
                ? 'border-sky-400/40 bg-sky-500/12 text-sky-100'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <GitBranch className="h-3 w-3 text-sky-300" />
            <span>{pick('待建 [[原星]]', 'Protostars')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5">
          <div className="font-mono-tabular flex items-center gap-2 text-[11px] text-slate-400">
            <span>
              {pick('恒星', 'Stars')}:{' '}
              <strong className="text-white">{graphData.nodes.length}</strong>
            </span>
            <span className="text-white/20">·</span>
            <span>
              {pick('显式星链', 'Wikilinks')}:{' '}
              <strong className="text-sky-300">{graphData.wikiLinkCount}</strong>
            </span>
            <span className="text-white/20">·</span>
            <span>
              {pick('引力线', 'Affinity')}:{' '}
              <strong className="text-indigo-300">{graphData.constellationCount}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => adjustZoom(0.84)}
              title={pick('缩小星域', 'Zoom out')}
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
              title={pick('放大星域', 'Zoom in')}
              className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetCamera}
              title={pick('自适应居中铺满', 'Auto-fit constellation')}
              className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <LocateFixed className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 天文级光学星链画布（随全屏工作台自适应铺满） */}
      <div
        ref={wrapRef}
        className="relative h-[54vh] min-h-[430px] sm:h-[calc(100dvh-230px)] sm:min-h-[540px] w-full overflow-hidden rounded-2xl border border-white/12 bg-[#020308] shadow-[inset_0_0_80px_rgba(0,0,0,0.85)]"
      >
        <canvas
          ref={canvasRef}
          style={{ touchAction: 'none' }}
          className="block h-full w-full"
        />

        {/* 左上角：星系色标图例 */}
        <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-wrap gap-1.5 max-w-[70%]">
          {state.projects.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/55 px-2.5 py-0.5 text-[10px] text-slate-200 backdrop-blur-md"
            >
              <span
                className="h-2 w-2 rounded-full shadow-[0_0_8px_currentColor]"
                style={{ backgroundColor: p.color, color: p.color }}
              />
              <span>{p.name}</span>
            </span>
          ))}
        </div>

        {/* 右上角：星链图例说明 */}
        <div className="pointer-events-none absolute top-3.5 right-3.5 hidden md:flex items-center gap-3 rounded-full border border-white/8 bg-black/50 px-3 py-1 text-[10px] text-slate-400 backdrop-blur-md">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded-full bg-gradient-to-r from-sky-400 via-white to-indigo-400 shadow-[0_0_6px_#38bdf8]" />
            <span>{pick('[[双链]] 光丝', '[[Wiki]] Filament')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-px w-4 bg-indigo-300/45" />
            <span>{pick('星座骨架', 'Constellation')}</span>
          </span>
        </div>

        {/* 左下角：悬停星辰遥测卡 */}
        {hoveredNode && (
          <div className="pointer-events-none absolute bottom-3.5 left-3.5 right-3.5 sm:right-auto sm:max-w-xs rounded-2xl border border-sky-300/30 bg-[#050814]/88 px-3.5 py-2.5 text-xs shadow-[0_14px_40px_rgba(0,0,0,0.8)] backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full shadow-[0_0_10px_currentColor]"
                style={{ backgroundColor: hoveredNode.color, color: hoveredNode.color }}
              />
              <span className="truncate font-semibold text-white">{hoveredNode.label}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>{hoveredNode.projectName}</span>
              <span>·</span>
              <span>
                {pick(
                  `显式入链 ${hoveredNode.wikiIn} / 出链 ${hoveredNode.wikiOut}`,
                  `${hoveredNode.wikiIn} in / ${hoveredNode.wikiOut} out`,
                )}
              </span>
            </div>
            {hoveredNode.tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {hoveredNode.tags.slice(0, 4).map((tg) => (
                  <span
                    key={tg}
                    className="rounded-md border border-violet-400/25 bg-violet-500/12 px-1.5 py-0.5 text-[10px] text-violet-200"
                  >
                    #{tg}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-1.5 text-[10px] font-medium text-sky-300">
              {hoveredNode.ghost
                ? pick('点击点亮此原恒星并创建双链笔记 →', 'Click to ignite this protostar & create note →')
                : pick('点击跃迁至编辑视图 · 拖拽可自由编排星位 →', 'Click to open note · drag to sculpt layout →')}
            </div>
          </div>
        )}

        {/* 右下角轻提示 */}
        {graphData.nodes.length > 0 && graphData.wikiLinkCount === 0 && (
          <div className="pointer-events-none absolute bottom-3.5 right-3.5 hidden sm:inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/12 px-3 py-1.5 text-[11px] text-indigo-200 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            <span>
              {pick('在笔记正文中输入 [[标题]] 即可发射光子星链', 'Type [[Note Title]] inside any note to fire luminous starlinks')}
            </span>
          </div>
        )}

        {graphData.nodes.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-slate-400">
            <Network className="h-8 w-8 text-indigo-300/60" />
            <p className="text-xs">
              {pick('当前星系下暂无笔记星辰', 'No stars in the selected galaxy yet')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
