import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  ExternalLink,
  GitBranch,
  LocateFixed,
  Network,
  Search,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { loadUserPrefs, saveUserPrefs } from '../../utils/userPrefs';
import { extractWikiLinks, findNoteByWikiTarget } from './backlinks';
import { hashString, kelvinToRgb, seeded, spectralClass } from './starfield';
import { createStarMap, type StarEdge, type StarMap, type StarNode } from './starMap3d';
import type { VaultState } from './types';

interface VaultGraphViewProps {
  state: VaultState;
  activeNoteId: string | null;
  onOpenNote: (noteId: string) => void;
  onOpenWikiTarget: (target: string) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [129, 140, 248];
}

/** 笔记“年龄” → 恒星色温：刚编辑的是炽热蓝白年轻星，久未触碰的冷却为橙红 */
function noteKelvin(updatedAt: string | undefined, seed: number): number {
  const ts = updatedAt ? Date.parse(updatedAt) : NaN;
  const ageDays = Number.isFinite(ts) ? Math.max(0, (Date.now() - ts) / 86400000) : 120;
  const base = 3300 + 8700 * Math.exp(-ageDays / 45);
  return base * (0.92 + seeded(seed * 61) * 0.16);
}

/** 为同项目星系构建最小生成树（MST）星座骨架，避免网状杂乱 */
function buildProjectConstellationMst(nodes: StarNode[]): Array<[StarNode, StarNode]> {
  if (nodes.length < 2) return [];
  const connected = new Set<number>([0]);
  const pairs: Array<[StarNode, StarNode]> = [];
  while (connected.size < nodes.length) {
    let bestI = -1;
    let bestJ = -1;
    let bestDist = Infinity;
    for (const i of connected) {
      for (let j = 0; j < nodes.length; j++) {
        if (connected.has(j)) continue;
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dz = nodes[i].z - nodes[j].z;
        const d = dx * dx + dy * dy + dz * dz;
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
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<StarMap | null>(null);

  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showGhosts, setShowGhostsState] = useState(() => loadUserPrefs().vaultGraph.showGhosts);
  const [showConstellations, setShowConstellationsState] = useState(
    () => loadUserPrefs().vaultGraph.showConstellations,
  );
  const [showTagLinks, setShowTagLinksState] = useState(
    () => loadUserPrefs().vaultGraph.showTagLinks,
  );
  const setShowConstellations = (updater: (v: boolean) => boolean) => {
    setShowConstellationsState((prev) => {
      const next = updater(prev);
      saveUserPrefs({
        vaultGraph: { ...loadUserPrefs().vaultGraph, showConstellations: next },
      });
      return next;
    });
  };
  const setShowTagLinks = (updater: (v: boolean) => boolean) => {
    setShowTagLinksState((prev) => {
      const next = updater(prev);
      saveUserPrefs({
        vaultGraph: { ...loadUserPrefs().vaultGraph, showTagLinks: next },
      });
      return next;
    });
  };
  const setShowGhosts = (updater: (v: boolean) => boolean) => {
    setShowGhostsState((prev) => {
      const next = updater(prev);
      saveUserPrefs({
        vaultGraph: { ...loadUserPrefs().vaultGraph, showGhosts: next },
      });
      return next;
    });
  };
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoomUi, setZoomUi] = useState(1);
  const [webglError, setWebglError] = useState(false);

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  // 1. 构建 3D 星图拓扑（恒星 + 显式双链星丝 + 星座 MST 骨架 + 标签共振线）
  const graphData = useMemo(() => {
    const visibleNotes =
      projectFilter === 'all'
        ? state.notes
        : state.notes.filter((n) => n.projectId === projectFilter);

    const activeProjIds = Array.from(new Set(visibleNotes.map((n) => n.projectId)));
    const projAnchors = new Map<string, { x: number; y: number; z: number }>();

    // 各项目星系分布在一条倾斜的银盘环带上，彼此有真实的纵深距离
    activeProjIds.forEach((pid, idx) => {
      if (activeProjIds.length === 1) {
        projAnchors.set(pid, { x: 0, y: 0, z: 0 });
        return;
      }
      const angle = (idx / activeProjIds.length) * Math.PI * 2 + 0.4;
      const ring = activeProjIds.length === 2 ? 260 : 300 + activeProjIds.length * 18;
      projAnchors.set(pid, {
        x: Math.cos(angle) * ring,
        y: Math.sin(angle * 2) * 50 + (idx % 2 === 0 ? 40 : -40),
        z: Math.sin(angle) * ring,
      });
    });

    const nodeMap = new Map<string, StarNode>();
    const edges: StarEdge[] = [];
    const wikiEdgeSet = new Set<string>();
    const pairUsedSet = new Set<string>();
    const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

    const notesByProj = new Map<string, typeof visibleNotes>();
    visibleNotes.forEach((n) => {
      const list = notesByProj.get(n.projectId) ?? [];
      list.push(n);
      notesByProj.set(n.projectId, list);
    });

    const goldenAngle = 2.399963229728653;
    let seedIdx = 1;

    notesByProj.forEach((list, pid) => {
      const anchor = projAnchors.get(pid) ?? { x: 0, y: 0, z: 0 };
      const proj = projMap.get(pid);
      const color = proj?.color ?? '#818CF8';
      const rgb = hexToRgb(color);
      const spread = activeProjIds.length === 1 ? 1.2 : 0.9;

      list.forEach((note, i) => {
        const s = seedIdx++;
        // 黄金螺旋球面分布，压扁成星系盘
        const yUnit = 1 - (2 * (i + 0.5)) / Math.max(1, list.length);
        const ringR = Math.sqrt(Math.max(0, 1 - yUnit * yUnit));
        const theta = i * goldenAngle + seeded(s * 3) * 0.5;
        const r = (60 + Math.sqrt(i + 0.5) * 62) * spread;
        const kelvin = noteKelvin(note.updatedAt, hashString(note.id));
        nodeMap.set(note.id, {
          id: note.id,
          noteId: note.id,
          label: note.title || pick('未命名笔记', 'Untitled'),
          projectId: pid,
          projectName: proj?.name ?? pick('未分组', 'Unassigned'),
          color,
          rgb,
          starRgb: kelvinToRgb(kelvin),
          kelvin,
          tags: note.tags,
          pinned: Boolean(note.pinned),
          ghost: false,
          wikiIn: 0,
          wikiOut: 0,
          degree: 0,
          clusterX: anchor.x,
          clusterY: anchor.y,
          clusterZ: anchor.z,
          x: anchor.x + Math.cos(theta) * ringR * r,
          y: anchor.y + yUnit * r * 0.55,
          z: anchor.z + Math.sin(theta) * ringR * r,
          vx: 0,
          vy: 0,
          vz: 0,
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
            const a = seeded(gs * 19) * Math.PI * 2;
            const b = Math.acos(seeded(gs * 29) * 2 - 1);
            nodeMap.set(ghostId, {
              id: ghostId,
              label: lnk.target,
              projectId: srcNode.projectId,
              projectName: pick('待建原恒星', 'Unresolved Protostar'),
              color: '#94A3B8',
              rgb: [148, 163, 184],
              // 原恒星仍被尘埃茧包裹，只透出暗红外光
              starRgb: [255, 150, 112],
              kelvin: 2400,
              tags: [],
              pinned: false,
              ghost: true,
              wikiIn: 0,
              wikiOut: 0,
              degree: 0,
              clusterX: srcNode.clusterX,
              clusterY: srcNode.clusterY,
              clusterZ: srcNode.clusterZ,
              x: srcNode.x + Math.sin(b) * Math.cos(a) * 140,
              y: srcNode.y + Math.cos(b) * 90,
              z: srcNode.z + Math.sin(b) * Math.sin(a) * 140,
              vx: 0,
              vy: 0,
              vz: 0,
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
          const pk = pairKey(ids[i], ids[i + 1]);
          if (pairUsedSet.has(pk)) continue;
          pairUsedSet.add(pk);
          const es = edgeSeed++;
          edges.push({
            source: ids[i],
            target: ids[i + 1],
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

    // Tier 3：同项目星系 MST 星座骨架
    if (showConstellations) {
      notesByProj.forEach((list) => {
        const projNodes = list
          .map((n) => nodeMap.get(n.id))
          .filter((x): x is StarNode => Boolean(x));
        buildProjectConstellationMst(projNodes).forEach(([a, b]) => {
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

  const nodeByIdRef = useRef(new Map<string, StarNode>());
  nodeByIdRef.current = new Map(graphData.nodes.map((n) => [n.id, n]));

  const openRef = useRef<(id: string) => void>(() => {});
  const lastOpenRef = useRef(0);
  openRef.current = (id: string) => {
    const n = nodeByIdRef.current.get(id);
    if (!n) return;
    // 防抖：快速连点 / 卡片按钮与画布同时触发时只打开一次（原恒星不会被重复创建）
    const now = performance.now();
    if (now - lastOpenRef.current < 700) return;
    lastOpenRef.current = now;
    sfx.pop();
    if (n.ghost) onOpenWikiTarget(n.label);
    else if (n.noteId) onOpenNote(n.noteId);
  };

  // 2. 挂载 3D 引擎（仅一次）
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let engine: StarMap;
    try {
      engine = createStarMap(stage, {
        onHover: (id) => setHoveredId(id),
        onSelect: (id) => {
          if (id) sfx.tap();
          setSelectedId(id);
        },
        onOpen: (id) => openRef.current(id),
        onZoom: (z) => setZoomUi(Number(z.toFixed(2))),
      });
    } catch {
      setWebglError(true);
      return;
    }
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // 切换项目筛选时无论星数多少都重新取景（小笔记库下变化量可能低于阈值）
  const lastFilterRef = useRef(projectFilter);
  useEffect(() => {
    const refit = lastFilterRef.current !== projectFilter;
    lastFilterRef.current = projectFilter;
    engineRef.current?.setGraph(graphData.nodes, graphData.edges, graphData.neighborMap, { refit });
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

  useEffect(() => {
    engineRef.current?.setHighlight(activeNoteId, matchedIds);
  }, [activeNoteId, matchedIds, graphData]);

  // Esc：先取消选中恒星，而不是直接关闭整个工作台
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) {
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      engineRef.current?.select(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedId]);

  const resetCamera = () => {
    sfx.tap();
    engineRef.current?.resetView();
  };

  const adjustZoom = (factor: number) => {
    sfx.tap();
    engineRef.current?.zoomBy(factor);
  };

  const cardNode = useMemo(() => {
    const id = hoveredId ?? selectedId;
    return id ? graphData.nodes.find((n) => n.id === id) ?? null : null;
  }, [graphData.nodes, hoveredId, selectedId]);
  const cardIsSelected = Boolean(cardNode && cardNode.id === selectedId);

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
              {pick('恒星', 'Stars')}: <strong className="text-white">{graphData.nodes.length}</strong>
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
              onClick={() => adjustZoom(0.7)}
              title={pick('远离星域', 'Fly out')}
              className="press-tactile flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-tabular w-11 text-center text-[10px] text-slate-400">
              {Math.round(zoomUi * 100)}%
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(1.4)}
              title={pick('飞入星域', 'Fly in')}
              className="press-tactile flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetCamera}
              title={pick('返回全景', 'Overview')}
              className="press-tactile flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <LocateFixed className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 3D 星际画布（随全屏工作台自适应铺满） */}
      <div className="relative h-[60vh] min-h-[min(430px,85dvh)] sm:h-[calc(100dvh-230px)] sm:min-h-[min(540px,85dvh)] w-full overflow-hidden rounded-2xl border border-white/12 bg-[#010207]">
        <div
          ref={stageRef}
          role="img"
          aria-label={pick(
            `笔记 3D 星图：${graphData.nodes.length} 颗恒星，${graphData.wikiLinkCount} 条双链`,
            `3D note star map: ${graphData.nodes.length} stars, ${graphData.wikiLinkCount} wikilinks`,
          )}
          className="absolute inset-0"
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

        {/* 右上角：操作与图例说明 */}
        <div className="pointer-events-none absolute top-3.5 right-3.5 hidden md:flex flex-col items-end gap-1.5 text-[10px] text-slate-400">
          <div className="flex items-center gap-3 rounded-full border border-white/8 bg-black/50 px-3 py-1 backdrop-blur-md">
            <span>{pick('拖拽环绕', 'Drag to orbit')}</span>
            <span className="text-white/20">·</span>
            <span>{pick('滚轮向光标穿梭', 'Scroll to fly toward cursor')}</span>
            <span className="text-white/20">·</span>
            <span>{pick('右键 / Shift 平移', 'Right-drag / Shift to pan')}</span>
            <span className="text-white/20">·</span>
            <span>{pick('单击飞向恒星，再次单击打开 · Esc 取消', 'Click to fly, click again to open · Esc to deselect')}</span>
          </div>
          <div className="flex items-center gap-3 rounded-full border border-white/8 bg-black/50 px-3 py-1 backdrop-blur-md">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-px w-4 bg-gradient-to-r from-sky-300 to-amber-200" />
              <span>{pick('[[双链]] 光丝', '[[Wiki]] filament')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-px w-4 bg-indigo-300/45" />
              <span>{pick('星座骨架', 'Constellation')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-6 rounded-full bg-gradient-to-r from-[#c9d9ff] via-[#fff4e8] to-[#ffb98a]" />
              <span>{pick('星色：新编辑 → 久未编辑', 'Star color: recent → old')}</span>
            </span>
          </div>
        </div>

        {/* 左下角：恒星遥测卡（悬停预览；选中后可操作） */}
        {cardNode && (
          <div
            className={`absolute bottom-3.5 left-3.5 right-3.5 sm:right-auto sm:max-w-xs rounded-2xl border border-sky-300/30 bg-[#050814]/88 px-3.5 py-2.5 text-xs shadow-[0_14px_40px_rgba(0,0,0,0.8)] backdrop-blur-xl ${
              cardIsSelected ? '' : 'pointer-events-none'
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full shadow-[0_0_10px_currentColor]"
                style={{ backgroundColor: cardNode.color, color: cardNode.color }}
              />
              <span className="truncate font-semibold text-white">{cardNode.label}</span>
              {cardIsSelected && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.select(null)}
                  className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                  title={pick('取消选中', 'Deselect')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>{cardNode.projectName}</span>
              <span>·</span>
              <span>
                {pick(
                  `显式入链 ${cardNode.wikiIn} / 出链 ${cardNode.wikiOut}`,
                  `${cardNode.wikiIn} in / ${cardNode.wikiOut} out`,
                )}
              </span>
              {!cardNode.ghost && (
                <>
                  <span>·</span>
                  <span className="font-mono-tabular inline-flex items-center gap-1">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: `rgb(${cardNode.starRgb.join(',')})` }}
                    />
                    {spectralClass(cardNode.kelvin)} · {Math.round(cardNode.kelvin / 100) * 100}K
                  </span>
                </>
              )}
            </div>
            {cardNode.tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {cardNode.tags.slice(0, 4).map((tg) => (
                  <span
                    key={tg}
                    className="rounded-md border border-violet-400/25 bg-violet-500/12 px-1.5 py-0.5 text-[10px] text-violet-200"
                  >
                    #{tg}
                  </span>
                ))}
              </div>
            )}
            {cardIsSelected ? (
              <button
                type="button"
                onClick={() => openRef.current(cardNode.id)}
                className="press-tactile mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-[11px] font-medium text-sky-100 hover:bg-sky-500/25 cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {cardNode.ghost
                  ? pick('点亮原恒星：创建这篇笔记', 'Ignite protostar: create note')
                  : pick('打开笔记', 'Open note')}
              </button>
            ) : (
              <div className="mt-1.5 text-[10px] font-medium text-sky-300">
                {pick('单击飞向这颗恒星 · 再次单击打开', 'Click to fly here · click again to open')}
              </div>
            )}
          </div>
        )}

        {/* 右下角轻提示 */}
        {graphData.nodes.length > 0 && graphData.wikiLinkCount === 0 && !cardNode && (
          <div className="pointer-events-none absolute bottom-3.5 right-3.5 hidden sm:inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/12 px-3 py-1.5 text-[11px] text-indigo-200 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            <span>
              {pick('在笔记正文中输入 [[标题]] 即可连起星链', 'Type [[Note Title]] inside any note to link stars')}
            </span>
          </div>
        )}

        {graphData.nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-slate-400">
            <Network className="h-8 w-8 text-indigo-300/60" />
            <p className="text-xs">{pick('当前星系下暂无笔记星辰', 'No stars in the selected galaxy yet')}</p>
          </div>
        )}

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-slate-400">
            {pick('当前浏览器不支持 WebGL，无法显示 3D 星图。', 'WebGL is unavailable, so the 3D star map cannot be shown.')}
          </div>
        )}
      </div>
    </div>
  );
};
