import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CornerDownLeft, Terminal, X } from 'lucide-react';
import type { HeroModelId } from '../data/heroModels';
import { HERO_MODELS } from '../data/heroModels';
import type { LabNoteItem } from '../data/notes';
import type { ProjectItem } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { TOOL_REGISTRY } from '../tools/registry';
import { getSfxEnabled, setSfxEnabled, sfx } from '../utils/sfx';

interface GeekTerminalProps {
  open: boolean;
  onClose: () => void;
  modelId: HeroModelId;
  onSelectModel: (id: HeroModelId) => void;
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  audioPlaying: boolean;
  onToggleAudio: () => void;
  onOpenTool: (toolId: string) => void;
  onSelectProject: (project: ProjectItem) => void;
  onSelectNote: (note: LabNoteItem) => void;
  onOpenShareCard: () => void;
  onOpenAdmin: () => void;
}

interface TermLine {
  id: number;
  kind: 'cmd' | 'out' | 'accent' | 'ok' | 'err';
  text: string;
}

const QUICK_CMDS = [
  'neofetch',
  'ls works',
  'ls tools',
  'open vault',
  'open sketch',
  'model singularity',
  'ping',
  'help',
];

function detectGpuRenderer(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'Software / Unavailable';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const val = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof val === 'string' && val.trim()) return val.trim().slice(0, 64);
    }
    return String(gl.getParameter(gl.RENDERER) || 'WebGL GPU');
  } catch {
    return 'WebGL GPU';
  }
}

export const GeekTerminal: React.FC<GeekTerminalProps> = ({
  open,
  onClose,
  modelId,
  onSelectModel,
  autoRotate,
  onToggleAutoRotate,
  audioPlaying,
  onToggleAudio,
  onOpenTool,
  onSelectProject,
  onSelectNote,
  onOpenShareCard,
  onOpenAdmin,
}) => {
  const { pick } = useLocale();
  const { profile, projects, notes } = useSiteContent();
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState<number>(-1);
  const seqRef = useRef(10);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [lines, setLines] = useState<TermLine[]>(() => [
    {
      id: 1,
      kind: 'accent',
      text: 'STOPLESSLAB OS v2.6 // Deep-Space Interactive Shell (Press ` or ESC to hide)',
    },
    {
      id: 2,
      kind: 'out',
      text: 'Type `help` for commands, or try `neofetch`, `ls tools`, `open vault`, `ping`.',
    },
  ]);

  const appendLines = useCallback((entries: Array<{ kind: TermLine['kind']; text: string }>) => {
    setLines((prev) => [
      ...prev.slice(-90),
      ...entries.map((e) => ({ id: ++seqRef.current, kind: e.kind, text: e.text })),
    ]);
  }, []);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  const runCommand = useCallback(
    async (raw: string) => {
      const cmdLine = raw.trim();
      if (!cmdLine) return;

      appendLines([{ kind: 'cmd', text: `stopless@lab:~$ ${cmdLine}` }]);
      setHistory((prev) => [cmdLine, ...prev.filter((h) => h !== cmdLine).slice(0, 29)]);
      setHistIdx(-1);
      setInput('');

      const parts = cmdLine.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const arg = parts.slice(1).join(' ').trim();
      const argLower = arg.toLowerCase();

      if (cmd === 'clear' || cmd === 'cls') {
        sfx.tap();
        setLines([]);
        return;
      }

      if (cmd === 'exit' || cmd === 'quit') {
        sfx.tap();
        onClose();
        return;
      }

      if (cmd === 'help' || cmd === '?') {
        sfx.tap();
        appendLines([
          { kind: 'accent', text: 'Available commands:' },
          { kind: 'out', text: '  neofetch              Show StoplessLab ASCII card & live GPU telemetry' },
          { kind: 'out', text: '  whoami                Display founder identity & ecosystem overview' },
          { kind: 'out', text: '  ls [works|tools|notes] List projects, local tools, or lab notes' },
          { kind: 'out', text: '  open <id>             Launch a tool (vault/sketch/focus/modbus...), project, share, or admin' },
          { kind: 'out', text: '  model <id>            Switch 3D Hero sculpture (mobius/liquid/singularity/gyroscope/prism)' },
          { kind: 'out', text: '  orbit                 Toggle 3D Hero auto-orbit' },
          { kind: 'out', text: '  music [on|off]        Toggle procedural WebAudio ambient synth (3D reactive)' },
          { kind: 'out', text: '  sfx [on|off]          Toggle ceramic tactile micro-SFX' },
          { kind: 'out', text: '  ping                  Measure live latency to /api/health' },
          { kind: 'out', text: '  date / echo <msg>     Print current timestamp or echo text' },
          { kind: 'out', text: '  clear / exit          Clear buffer or slide terminal up' },
        ]);
        return;
      }

      if (cmd === 'neofetch') {
        sfx.pop();
        const gpu = detectGpuRenderer();
        const vp = `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio.toFixed(1)}x`;
        const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
        const activeModel = HERO_MODELS.find((m) => m.id === modelId)?.enLabel ?? modelId;
        appendLines([
          { kind: 'accent', text: '   ▄▀▀▀▀▀▄   stopless@lab' },
          { kind: 'accent', text: '  █  ▄▄▄  █  ──────────────────────────────' },
          { kind: 'out', text: `  █ █   █ █  Studio:   ${profile.brandCn} (${profile.brand} ${profile.brandSuffix})` },
          { kind: 'out', text: `  █  ▀▀▀  █  Founder:  ${profile.ownerName} · ${profile.city}` },
          { kind: 'out', text: `  ▀▄▄▄▄▄▀    3D Core:  ${activeModel} (Orbit: ${autoRotate ? 'ON' : 'PAUSED'})` },
          { kind: 'out', text: `             GPU:      ${gpu}` },
          { kind: 'out', text: `             Viewport: ${vp}${mem ? ` · RAM ~${mem}GB` : ''}` },
          { kind: 'out', text: `             Audio:    Ambient ${audioPlaying ? 'PLAYING' : 'IDLE'} · Ceramic SFX ${getSfxEnabled() ? 'ON' : 'OFF'}` },
          { kind: 'ok', text: `             Toolkit:  ${TOOL_REGISTRY.length} local-first offline modules · PWA Ready` },
        ]);
        return;
      }

      if (cmd === 'whoami') {
        sfx.tap();
        appendLines([
          { kind: 'accent', text: `${profile.ownerName} — ${profile.ownerRole}` },
          { kind: 'out', text: profile.bio },
          { kind: 'ok', text: `GitHub: ${profile.githubUrl}  |  Email: ${profile.email}` },
        ]);
        return;
      }

      if (cmd === 'ls') {
        sfx.tap();
        if (!argLower || argLower === 'all') {
          appendLines([
            { kind: 'accent', text: 'Directories:  works/  tools/  notes/' },
            { kind: 'out', text: 'Tip: run `ls works`, `ls tools`, or `ls notes`' },
          ]);
          return;
        }
        if (argLower.startsWith('work') || argLower.startsWith('proj')) {
          appendLines([
            { kind: 'accent', text: `Projects (${projects.length}):` },
            ...projects.map((p) => ({
              kind: 'out' as const,
              text: `  ${p.id.padEnd(20)} ${p.title.padEnd(18)} [${p.category}]`,
            })),
          ]);
          return;
        }
        if (argLower.startsWith('tool')) {
          appendLines([
            { kind: 'accent', text: `Local Toolkit Modules (${TOOL_REGISTRY.length}):` },
            ...TOOL_REGISTRY.map((t) => ({
              kind: 'out' as const,
              text: `  ${t.id.padEnd(14)} ${t.name} (${t.badge})`,
            })),
          ]);
          return;
        }
        if (argLower.startsWith('note')) {
          appendLines([
            { kind: 'accent', text: `Lab Notes (${notes.length}):` },
            ...notes.map((n) => ({
              kind: 'out' as const,
              text: `  ${n.id.padEnd(26)} ${n.date}  ${n.title}`,
            })),
          ]);
          return;
        }
        appendLines([{ kind: 'err', text: `ls: unknown target "${arg}"` }]);
        return;
      }

      if (cmd === 'open' || cmd === 'cd') {
        if (!argLower) {
          appendLines([{ kind: 'err', text: 'Usage: open <vault|sketch|focus|modbus|pf-autoframework|pf-ui|share|admin>' }]);
          return;
        }
        if (argLower === 'share' || argLower === 'card') {
          sfx.pop();
          onClose();
          onOpenShareCard();
          return;
        }
        if (argLower === 'admin' || argLower === 'cms') {
          sfx.pop();
          onClose();
          onOpenAdmin();
          return;
        }
        const tool = TOOL_REGISTRY.find(
          (t) => t.id === argLower || t.name.toLowerCase().includes(argLower),
        );
        if (tool) {
          sfx.pop();
          onClose();
          onOpenTool(tool.id);
          return;
        }
        const proj = projects.find(
          (p) => p.id.toLowerCase() === argLower || p.title.toLowerCase().includes(argLower),
        );
        if (proj) {
          sfx.pop();
          onClose();
          onSelectProject(proj);
          return;
        }
        const note = notes.find(
          (n) => n.id.toLowerCase() === argLower || n.title.toLowerCase().includes(argLower),
        );
        if (note) {
          sfx.pop();
          onClose();
          onSelectNote(note);
          return;
        }
        const sectionEl = document.getElementById(argLower);
        if (sectionEl) {
          sfx.tap();
          onClose();
          sectionEl.scrollIntoView({ behavior: 'smooth' });
          return;
        }
        sfx.guard();
        appendLines([{ kind: 'err', text: `open: "${arg}" not found. Try \`ls tools\` or \`ls works\`.` }]);
        return;
      }

      if (cmd === 'model') {
        const match = HERO_MODELS.find(
          (m) => m.id === argLower || m.enLabel.toLowerCase().includes(argLower),
        );
        if (!match) {
          appendLines([
            {
              kind: 'out',
              text: `Available 3D models: ${HERO_MODELS.map((m) => m.id).join(', ')}`,
            },
          ]);
          return;
        }
        sfx.switch();
        onSelectModel(match.id);
        appendLines([{ kind: 'ok', text: `Switched Hero 3D optical sculpture → ${match.label} (${match.id})` }]);
        return;
      }

      if (cmd === 'orbit') {
        sfx.switch();
        onToggleAutoRotate();
        appendLines([{ kind: 'ok', text: `3D Auto-Orbit → ${autoRotate ? 'PAUSED' : 'ON'}` }]);
        return;
      }

      if (cmd === 'music' || cmd === 'audio') {
        const wantOn = argLower === 'on' || argLower === 'play';
        const wantOff = argLower === 'off' || argLower === 'stop' || argLower === 'pause';
        if ((wantOn && !audioPlaying) || (wantOff && audioPlaying) || (!wantOn && !wantOff)) {
          onToggleAudio();
        }
        appendLines([
          {
            kind: 'ok',
            text: `Ambient Synth → ${wantOn ? 'ON' : wantOff ? 'OFF' : audioPlaying ? 'OFF' : 'ON'}`,
          },
        ]);
        return;
      }

      if (cmd === 'sfx') {
        const next =
          argLower === 'on' ? true : argLower === 'off' ? false : !getSfxEnabled();
        setSfxEnabled(next);
        appendLines([{ kind: 'ok', text: `Ceramic Tactile Micro-SFX → ${next ? 'ON' : 'OFF'}` }]);
        return;
      }

      if (cmd === 'ping') {
        const t0 = performance.now();
        try {
          const res = await fetch('/api/health', { cache: 'no-store' });
          const ms = (performance.now() - t0).toFixed(1);
          if (res.ok) {
            const data = (await res.json()) as { engine?: string };
            sfx.success();
            appendLines([
              {
                kind: 'ok',
                text: `PONG from /api/health · ${ms} ms · HTTP 200 · storage=${data.engine ?? 'sqlite'}`,
              },
            ]);
          } else {
            appendLines([{ kind: 'err', text: `HTTP ${res.status} (${ms} ms)` }]);
          }
        } catch {
          appendLines([{ kind: 'err', text: 'Offline or pure-static deployment (/api/health unreachable).' }]);
        }
        return;
      }

      if (cmd === 'date') {
        sfx.tap();
        appendLines([{ kind: 'out', text: new Date().toLocaleString() }]);
        return;
      }

      if (cmd === 'echo') {
        sfx.tap();
        appendLines([{ kind: 'out', text: arg || '' }]);
        return;
      }

      sfx.guard();
      appendLines([
        { kind: 'err', text: `command not found: ${cmd}. Type \`help\` to inspect available commands.` },
      ]);
    },
    [
      appendLines,
      audioPlaying,
      autoRotate,
      modelId,
      notes,
      onClose,
      onOpenAdmin,
      onOpenShareCard,
      onOpenTool,
      onSelectModel,
      onSelectNote,
      onSelectProject,
      onToggleAudio,
      onToggleAutoRotate,
      profile,
      projects,
    ],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' || e.key === '`') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void runCommand(input);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, histIdx + 1);
      setHistIdx(nextIdx);
      setInput(history[nextIdx]);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setInput('');
      } else {
        const nextIdx = histIdx - 1;
        setHistIdx(nextIdx);
        setInput(history[nextIdx]);
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const lower = input.trim().toLowerCase();
      if (!lower) return;
      const allCompletions = [
        'help',
        'neofetch',
        'whoami',
        'ls works',
        'ls tools',
        'ls notes',
        'ping',
        'music on',
        'music off',
        'sfx on',
        'sfx off',
        'orbit',
        'clear',
        'exit',
        ...TOOL_REGISTRY.map((t) => `open ${t.id}`),
        ...HERO_MODELS.map((m) => `model ${m.id}`),
      ];
      const hit = allCompletions.find((c) => c.startsWith(lower));
      if (hit) setInput(hit);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-sm"
        >
          <motion.div
            initial={{ y: '-100%', opacity: 0.5 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '-100%', opacity: 0.4 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={pick('无限实验室极客下拉终端', 'StoplessLab Geek Terminal')}
            className="mx-auto w-full max-w-4xl overflow-hidden rounded-b-3xl border-x border-b border-sky-400/25 bg-[#060913]/94 shadow-[0_28px_90px_rgba(0,0,0,0.88),0_0_40px_rgba(56,189,248,0.12)] backdrop-blur-2xl"
          >
            {/* 顶部终端栏 */}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-300/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                </span>
                <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200">
                  <Terminal className="h-3.5 w-3.5 text-sky-300" />
                  <span>stopless@lab:~ — Quake Shell</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden sm:inline font-mono-tabular text-[10px] text-slate-500">
                  Tab 补全 · ↑↓ 历史 · ` / ESC 收起
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={pick('收起终端', 'Close terminal')}
                  className="press-tactile flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 输出缓冲 */}
            <div
              ref={scrollRef}
              onClick={() => inputRef.current?.focus()}
              className="h-64 sm:h-72 overflow-y-auto px-4 py-3 font-mono-tabular text-xs leading-relaxed space-y-1"
            >
              {lines.map((line) => (
                <pre
                  key={line.id}
                  className={`whitespace-pre-wrap break-all font-mono-tabular ${
                    line.kind === 'cmd'
                      ? 'text-white font-semibold'
                      : line.kind === 'accent'
                        ? 'text-sky-300'
                        : line.kind === 'ok'
                          ? 'text-emerald-300'
                          : line.kind === 'err'
                            ? 'text-rose-300'
                            : 'text-slate-300/90'
                  }`}
                >
                  {line.text}
                </pre>
              ))}
            </div>

            {/* 快捷指令胶囊 */}
            <div className="flex items-center gap-1.5 overflow-x-auto border-t border-white/8 bg-black/30 px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {QUICK_CMDS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void runCommand(q)}
                  className="press-tactile shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-tabular text-[11px] text-slate-300 hover:border-sky-300/40 hover:bg-sky-500/12 hover:text-sky-100 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* 输入行 */}
            <div className="flex items-center gap-2 border-t border-white/10 bg-black/50 px-4 py-2.5 font-mono-tabular text-xs">
              <span className="shrink-0 font-semibold text-emerald-300">stopless@lab:~$</span>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={pick('输入指令，如 neofetch / open vault / ping...', 'Type a command (neofetch, open vault, ping)...')}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 bg-transparent text-white placeholder-slate-600 outline-none"
              />
              <button
                type="button"
                onClick={() => void runCommand(input)}
                className="press-tactile inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/25 cursor-pointer"
              >
                <CornerDownLeft className="h-3 w-3" />
                <span>Run</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
