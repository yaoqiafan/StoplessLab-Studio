import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Check, CheckCircle2, Copy, Info, Palette, Sliders, TriangleAlert } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';

type ThemePresetId = 'obsidian' | 'daylight' | 'amber' | 'cyber';

interface ThemePreset {
  id: ThemePresetId;
  zh: string;
  en: string;
  isLight: boolean;
  primary: string;
  accent: string;
  surface: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  xamlDict: string;
}

interface GrowlToast {
  id: number;
  kind: 'info' | 'success' | 'warning';
  title: string;
  desc: string;
}

const THEMES: ThemePreset[] = [
  {
    id: 'obsidian',
    zh: '黑曜深空',
    en: 'Obsidian Dark',
    isLight: false,
    primary: '#38BDF8',
    accent: '#818CF8',
    surface: '#090D18',
    card: '#111827',
    border: 'rgba(148,163,184,0.22)',
    text: '#F8FAFC',
    muted: '#94A3B8',
    xamlDict: 'PF.UI.Themes.DarkTheme.xaml',
  },
  {
    id: 'daylight',
    zh: '极简浅灰',
    en: 'Daylight Light',
    isLight: true,
    primary: '#4F46E5',
    accent: '#0284C7',
    surface: '#F1F5F9',
    card: '#FFFFFF',
    border: 'rgba(15,23,42,0.12)',
    text: '#0F172A',
    muted: '#475569',
    xamlDict: 'PF.UI.Themes.LightTheme.xaml',
  },
  {
    id: 'amber',
    zh: '工控琥珀',
    en: 'Industrial Amber',
    isLight: false,
    primary: '#F59E0B',
    accent: '#FB923C',
    surface: '#110E09',
    card: '#1C160E',
    border: 'rgba(251,191,36,0.24)',
    text: '#FEF3C7',
    muted: '#D6B88D',
    xamlDict: 'PF.UI.Themes.IndustrialAmber.xaml',
  },
  {
    id: 'cyber',
    zh: '霓虹紫晶',
    en: 'Cyber Violet',
    isLight: false,
    primary: '#C084FC',
    accent: '#F472B6',
    surface: '#0E0819',
    card: '#180E2B',
    border: 'rgba(192,132,252,0.28)',
    text: '#FAF5FF',
    muted: '#C4B5FD',
    xamlDict: 'PF.UI.Themes.CyberViolet.xaml',
  },
];

export const PfUiPlayground: React.FC<{ onCopy?: (code: string) => void }> = ({ onCopy }) => {
  const { locale, pick } = useLocale();
  const [themeId, setThemeId] = useState<ThemePresetId>('obsidian');
  const [hwAccel, setHwAccel] = useState(true);
  const [autoFollow, setAutoFollow] = useState(true);
  const [progress, setProgress] = useState(74);
  const [copiedXaml, setCopiedXaml] = useState(false);
  const [growls, setGrowls] = useState<GrowlToast[]>([]);
  const seqRef = useRef(1);

  const theme = useMemo(
    () => THEMES.find((t) => t.id === themeId) ?? THEMES[0],
    [themeId],
  );

  const pushGrowl = (kind: GrowlToast['kind']) => {
    const id = ++seqRef.current;
    if (kind === 'warning') sfx.guard();
    else if (kind === 'success') sfx.success();
    else sfx.pop();

    const payload: Record<GrowlToast['kind'], { title: string; desc: string }> = {
      info: {
        title: pick('PF.UI Growl · 主题已同步', 'PF.UI Growl · Theme Synced'),
        desc: `${theme.xamlDict} · HW=${hwAccel ? 'On' : 'Off'}`,
      },
      success: {
        title: pick('工控配置已应用', 'Configuration Applied'),
        desc: pick(`当前进度 ${progress}% · 0 帧掉帧`, `Progress ${progress}% · 0 dropped frames`),
      },
      warning: {
        title: pick('硬件联锁预检提示', 'Interlock Pre-Check'),
        desc: pick('演示 WPF 悬浮告警气泡（自动消散）', 'Live WPF floating warning Growl demo'),
      },
    };
    const item: GrowlToast = { id, kind, ...payload[kind] };
    setGrowls((prev) => [item, ...prev.slice(0, 2)]);
    window.setTimeout(() => {
      setGrowls((prev) => prev.filter((g) => g.id !== id));
    }, 2600);
  };

  const xamlSnippet = useMemo(() => {
    return `<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
                    xmlns:pf="clr-namespace:PF.UI.Controls;assembly=PF.UI">
  <!-- Theme: ${theme.xamlDict} -->
  <SolidColorBrush x:Key="PrimaryBrush" Color="${theme.primary}"/>
  <SolidColorBrush x:Key="AccentBrush"  Color="${theme.accent}"/>
  <SolidColorBrush x:Key="SurfaceBrush" Color="${theme.surface}"/>
  <pf:ToggleSwitch IsChecked="${hwAccel}" Content="Hardware Acceleration"/>
  <pf:ProgressBar  Value="${progress}" Maximum="100" Foreground="{DynamicResource PrimaryBrush}"/>
</ResourceDictionary>`;
  }, [hwAccel, progress, theme]);

  const handleCopyXaml = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(xamlSnippet);
    }
    sfx.success();
    setCopiedXaml(true);
    onCopy?.(xamlSnippet);
    window.setTimeout(() => setCopiedXaml(false), 1800);
  };

  return (
    <div className="rounded-2xl border border-indigo-400/25 bg-[#060914]/90 p-3.5 sm:p-5 space-y-3.5">
      {/* 顶部标题 + 4 套实时主题切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200">
          <Palette className="h-3.5 w-3.5 text-sky-300" />
          <span>{pick('PF.UI 实时主题与 WPF 控件游乐场', 'PF.UI Live Theme & Control Playground')}</span>
        </span>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {THEMES.map((t) => {
            const active = t.id === themeId;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  sfx.switch();
                  setThemeId(t.id);
                }}
                className={`press-tactile inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  active
                    ? 'bg-white text-[#05060B] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full border border-black/20"
                  style={{ backgroundColor: t.primary }}
                />
                <span>{locale === 'zh' ? t.zh : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* WPF 实时控件模拟舞台 */}
      <div
        style={{
          backgroundColor: theme.surface,
          borderColor: theme.border,
          color: theme.text,
        }}
        className="relative overflow-hidden rounded-2xl border p-4 sm:p-5 transition-colors duration-300"
      >
        {/* 右上角实时 WPF Growl 浮动通知容器 */}
        <div className="pointer-events-none absolute top-3 right-3 z-20 flex w-60 max-w-[80%] flex-col gap-1.5">
          <AnimatePresence>
            {growls.map((g) => (
              <motion.div
                key={g.id}
                initial={{ opacity: 0, x: 28, scale: 0.94 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                style={{
                  backgroundColor: theme.card,
                  borderColor:
                    g.kind === 'warning'
                      ? '#F59E0B'
                      : g.kind === 'success'
                        ? '#10B981'
                        : theme.primary,
                }}
                className="rounded-xl border px-3 py-2 text-[11px] shadow-lg"
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {g.kind === 'success' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : g.kind === 'warning' ? (
                    <TriangleAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Info className="h-3.5 w-3.5 shrink-0" style={{ color: theme.primary }} />
                  )}
                  <span className="truncate">{g.title}</span>
                </div>
                <div style={{ color: theme.muted }} className="mt-0.5 truncate text-[10px]">
                  {g.desc}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {/* 左侧：ToggleSwitch + 进度滑块 */}
          <div
            style={{ backgroundColor: theme.card, borderColor: theme.border }}
            className="rounded-xl border p-3.5 space-y-3 transition-colors duration-300"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">{pick('ToggleSwitch 控件', 'PF:ToggleSwitch')}</span>
              <span
                style={{ backgroundColor: `${theme.primary}22`, color: theme.primary }}
                className="rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-semibold"
              >
                .NET 8 WPF
              </span>
            </div>

            {(
              [
                [hwAccel, setHwAccel, pick('硬件渲染加速', 'Hardware Acceleration')],
                [autoFollow, setAutoFollow, pick('跟随系统明暗主题', 'Follow System Theme')],
              ] as const
            ).map(([checked, setter, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  sfx.switch();
                  setter(!checked);
                }}
                className="flex w-full items-center justify-between text-xs cursor-pointer"
              >
                <span style={{ color: theme.muted }}>{label}</span>
                <span
                  style={{
                    backgroundColor: checked ? theme.primary : theme.isLight ? '#CBD5E1' : 'rgba(255,255,255,0.16)',
                  }}
                  className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors"
                >
                  <motion.span
                    layout
                    transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                    className={`h-4 w-4 rounded-full bg-white shadow ${checked ? 'ml-auto' : 'mr-auto'}`}
                  />
                </span>
              </button>
            ))}

            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span style={{ color: theme.muted }} className="inline-flex items-center gap-1">
                  <Sliders className="h-3 w-3" />
                  {pick('工控负载进度条', 'ProgressBar Value')}
                </span>
                <span className="font-mono-tabular font-semibold" style={{ color: theme.primary }}>
                  {progress}%
                </span>
              </div>
              <div
                style={{ backgroundColor: theme.isLight ? '#E2E8F0' : 'rgba(255,255,255,0.1)' }}
                className="h-2 w-full overflow-hidden rounded-full"
              >
                <div
                  style={{
                    width: `${progress}%`,
                    background: `linear-gradient(90deg, ${theme.primary}, ${theme.accent})`,
                  }}
                  className="h-full rounded-full transition-all duration-150"
                />
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                style={{ accentColor: theme.primary }}
                className="w-full cursor-pointer"
              />
            </div>
          </div>

          {/* 右侧：Growl 气泡触发器 + Button / Badge 矩阵 */}
          <div
            style={{ backgroundColor: theme.card, borderColor: theme.border }}
            className="rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors duration-300"
          >
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Bell className="h-3.5 w-3.5" style={{ color: theme.primary }} />
                <span>{pick('Growl 悬浮通知演示', 'Live Growl Dispatcher')}</span>
              </div>
              <p style={{ color: theme.muted }} className="mt-1 text-[11px]">
                {pick('点击下方按钮在预览框右上角弹出 WPF Growl 通知：', 'Trigger animated WPF Growl notifications in this stage:')}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => pushGrowl('info')}
                  style={{ backgroundColor: theme.primary, color: theme.isLight ? '#FFFFFF' : '#05060B' }}
                  className="press-tactile rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
                >
                  Growl.Info
                </button>
                <button
                  type="button"
                  onClick={() => pushGrowl('success')}
                  className="press-tactile rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-[11px] font-semibold text-emerald-400 cursor-pointer"
                >
                  Growl.Success
                </button>
                <button
                  type="button"
                  onClick={() => pushGrowl('warning')}
                  className="press-tactile rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1.5 text-[11px] font-semibold text-amber-400 cursor-pointer"
                >
                  Growl.Warn
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5" style={{ borderColor: theme.border }}>
              {['90+ Controls', '700+ Icons', '33 Converters'].map((tag) => (
                <span
                  key={tag}
                  style={{
                    borderColor: `${theme.primary}44`,
                    backgroundColor: `${theme.primary}15`,
                    color: theme.primary,
                  }}
                  className="rounded-md border px-2 py-0.5 font-mono-tabular text-[10px] font-medium"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 实时生成的 WPF XAML 代码片段 */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-black/55">
        <div className="flex items-center justify-between border-b border-white/8 bg-white/[0.03] px-3.5 py-2 text-[11px]">
          <span className="font-mono-tabular text-slate-400">
            XAML · {theme.xamlDict}
          </span>
          <motion.button
            layout
            type="button"
            onClick={handleCopyXaml}
            className={`press-tactile inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              copiedXaml
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                : 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/12'
            }`}
          >
            {copiedXaml ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
            <span>{copiedXaml ? pick('已复制 XAML', 'Copied XAML') : pick('复制 XAML', 'Copy XAML')}</span>
          </motion.button>
        </div>
        <pre className="overflow-x-auto p-3 font-mono-tabular text-[11px] leading-relaxed text-sky-100/90">
          <code>{xamlSnippet}</code>
        </pre>
      </div>
    </div>
  );
};
