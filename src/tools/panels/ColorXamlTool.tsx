import React, { useMemo, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const PRESETS = [
  { name: 'Indigo', hex: '#818CF8' },
  { name: 'Sky', hex: '#38BDF8' },
  { name: 'Violet', hex: '#A78BFA' },
  { name: 'Emerald', hex: '#34D399' },
  { name: 'Amber', hex: '#FBBF24' },
  { name: 'Rose', hex: '#FB7185' },
  { name: 'Obsidian', hex: '#05060B' },
  { name: 'Pure White', hex: '#FFFFFF' },
];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function toHex2(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).toUpperCase().padStart(2, '0');
}

function parseHexColor(input: string): { rgb: Rgb; alpha?: number } | null {
  const s = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return {
      rgb: {
        r: parseInt(s[0] + s[0], 16),
        g: parseInt(s[1] + s[1], 16),
        b: parseInt(s[2] + s[2], 16),
      },
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return {
      rgb: {
        r: parseInt(s.slice(0, 2), 16),
        g: parseInt(s.slice(2, 4), 16),
        b: parseInt(s.slice(4, 6), 16),
      },
    };
  }
  if (/^[0-9a-fA-F]{8}$/.test(s)) {
    // 支持 WPF #AARRGGBB 格式直接粘贴
    return {
      alpha: Math.round((parseInt(s.slice(0, 2), 16) / 255) * 100),
      rgb: {
        r: parseInt(s.slice(2, 4), 16),
        g: parseInt(s.slice(4, 6), 16),
        b: parseInt(s.slice(6, 8), 16),
      },
    };
  }
  return null;
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        break;
      case gn:
        h = ((bn - rn) / d + 2) / 6;
        break;
      default:
        h = ((rn - gn) / d + 4) / 6;
        break;
    }
  }
  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function blendOver(fg: Rgb, alpha01: number, bg: Rgb): Rgb {
  return {
    r: fg.r * alpha01 + bg.r * (1 - alpha01),
    g: fg.g * alpha01 + bg.g * (1 - alpha01),
    b: fg.b * alpha01 + bg.b * (1 - alpha01),
  };
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(c1: Rgb, c2: Rgb): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function wcagLevel(ratio: number): { label: string; colorClass: string } {
  if (ratio >= 7) {
    return { label: 'AAA', colorClass: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200' };
  }
  if (ratio >= 4.5) {
    return { label: 'AA', colorClass: 'border-sky-400/35 bg-sky-500/15 text-sky-200' };
  }
  if (ratio >= 3) {
    return { label: 'AA Large', colorClass: 'border-amber-400/35 bg-amber-500/15 text-amber-200' };
  }
  return { label: 'Fail', colorClass: 'border-rose-400/35 bg-rose-500/15 text-rose-200' };
}

const ColorXamlTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [rgb, setRgb] = useState<Rgb>({ r: 129, g: 140, b: 248 });
  const [hexInput, setHexInput] = useState('#818CF8');
  const [alphaPct, setAlphaPct] = useState(100);
  const [brushKey, setBrushKey] = useState('AccentBrush');

  const copyText = (val: string, label: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(val);
    onNotify(`${pick('已复制', 'Copied')} ${label}`);
  };

  const handleHexChange = (val: string) => {
    setHexInput(val);
    const parsed = parseHexColor(val);
    if (parsed) {
      setRgb(parsed.rgb);
      if (parsed.alpha !== undefined) setAlphaPct(parsed.alpha);
    }
  };

  const applyHex = (hex: string) => {
    setHexInput(hex);
    const parsed = parseHexColor(hex);
    if (parsed) setRgb(parsed.rgb);
  };

  const derived = useMemo(() => {
    const a255 = Math.round((alphaPct / 100) * 255);
    const a01 = Number((alphaPct / 100).toFixed(2));
    const rrggbb = `${toHex2(rgb.r)}${toHex2(rgb.g)}${toHex2(rgb.b)}`;
    const aa = toHex2(a255);
    const cssHex = alphaPct < 100 ? `#${rrggbb}${aa}` : `#${rrggbb}`;
    const wpfHex = `#${aa}${rrggbb}`;
    const hsl = rgbToHsl(rgb);
    const safeKey = brushKey.trim() || 'AccentBrush';

    const rgbaStr =
      alphaPct < 100
        ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a01})`
        : `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    const hslStr =
      alphaPct < 100
        ? `hsla(${hsl.h}, ${hsl.s}%, ${hsl.l}%, ${a01})`
        : `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
    const xamlBrush = `<SolidColorBrush x:Key="${safeKey}" Color="${wpfHex}" />`;
    const csharpColor = `Color.FromArgb(${a255}, ${rgb.r}, ${rgb.g}, ${rgb.b})`;

    const darkBg: Rgb = { r: 5, g: 6, b: 11 };
    const whiteBg: Rgb = { r: 255, g: 255, b: 255 };
    const overDark = blendOver(rgb, a01, darkBg);
    const overLight = blendOver(rgb, a01, whiteBg);

    const ratioDark = contrastRatio(overDark, darkBg);
    const ratioLight = contrastRatio(overLight, whiteBg);

    return {
      pickerHex: `#${rrggbb}`,
      cssHex,
      wpfHex,
      rgbaStr,
      hslStr,
      xamlBrush,
      csharpColor,
      ratioDark,
      ratioLight,
      levelDark: wcagLevel(ratioDark),
      levelLight: wcagLevel(ratioLight),
    };
  }, [alphaPct, brushKey, rgb]);

  const formats = [
    { label: 'CSS HEX', value: derived.cssHex },
    { label: 'WPF #AARRGGBB', value: derived.wpfHex },
    { label: 'WPF XAML SolidColorBrush', value: derived.xamlBrush },
    { label: 'C# Color.FromArgb', value: derived.csharpColor },
    { label: 'CSS RGB / RGBA', value: derived.rgbaStr },
    { label: 'CSS HSL / HSLA', value: derived.hslStr },
  ];

  return (
    <div className="space-y-5">
      {/* 取色与透明度控制 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
          {/* 实时色块 + 原生取色器 */}
          <div className="flex items-center gap-4 lg:col-span-5">
            <label className="relative h-20 w-20 shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-white/20 shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
              <span
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
                  backgroundSize: '12px 12px',
                  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                }}
              />
              <span
                className="absolute inset-0 transition-colors"
                style={{ backgroundColor: derived.rgbaStr }}
              />
              <input
                type="color"
                value={derived.pickerHex}
                onChange={(e) => applyHex(e.target.value.toUpperCase())}
                aria-label={pick('选择颜色', 'Pick color')}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>

            <div className="min-w-0 flex-1 space-y-2">
              <label className="block text-[11px] uppercase tracking-wider text-slate-400">
                {pick('HEX / WPF #AARRGGBB 输入', 'HEX or WPF #AARRGGBB')}
              </label>
              <input
                value={hexInput}
                onChange={(e) => handleHexChange(e.target.value)}
                placeholder="#818CF8 or #CC818CF8"
                className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400/60"
              />
            </div>
          </div>

          {/* 透明度与 XAML Key */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
            <div className="rounded-xl border border-white/8 bg-black/30 p-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>{pick('不透明度 (Alpha)', 'Opacity (Alpha)')}</span>
                <span className="font-mono-tabular text-sky-300">{alphaPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={alphaPct}
                onChange={(e) => setAlphaPct(Number(e.target.value))}
                className="mt-2.5 w-full accent-indigo-400 cursor-pointer"
              />
            </div>

            <div className="rounded-xl border border-white/8 bg-black/30 p-3">
              <label className="block text-xs text-slate-300">
                {pick('WPF x:Key 资源名', 'WPF x:Key Name')}
              </label>
              <input
                value={brushKey}
                onChange={(e) => setBrushKey(e.target.value)}
                className="font-mono-tabular mt-1.5 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1 text-xs text-indigo-100 outline-none focus:border-indigo-400/60"
              />
            </div>
          </div>
        </div>

        {/* 快捷色板 */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/8 pt-3.5">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 mr-1">
            <Sparkles className="h-3 w-3 text-indigo-300" />
            {pick('常用色板', 'Presets')}
          </span>
          {PRESETS.map((p) => (
            <button
              key={p.hex}
              type="button"
              onClick={() => applyHex(p.hex)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:border-white/25 hover:text-white cursor-pointer transition-colors"
            >
              <span
                className="h-2.5 w-2.5 rounded-full border border-white/25"
                style={{ backgroundColor: p.hex }}
              />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 格式代码一键复制 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {formats.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 px-3.5 py-3"
          >
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400">{item.label}</div>
              <div className="font-mono-tabular mt-1 truncate text-xs sm:text-sm text-indigo-100">
                {item.value}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyText(item.value, item.label)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{pick('复制', 'Copy')}</span>
            </button>
          </div>
        ))}
      </div>

      {/* WCAG 2.1 实时可读性对比度检测 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#05060B] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              {pick('深色背景对比度 (#05060B)', 'On Dark Surface (#05060B)')}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${derived.levelDark.colorClass}`}
            >
              {derived.ratioDark.toFixed(2)} : 1 · {derived.levelDark.label}
            </span>
          </div>
          <p className="mt-3 text-base font-semibold" style={{ color: derived.rgbaStr }}>
            StoplessLab 无限实验室 · Industrial UI 100%
          </p>
          <p className="mt-1 text-xs" style={{ color: derived.rgbaStr }}>
            {pick('正文小字可读性实时预览 (12px)', 'Body copy legibility preview at 12px')}
          </p>
        </div>

        <div className="rounded-2xl border border-white/15 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600">
              {pick('浅色背景对比度 (#FFFFFF)', 'On Light Surface (#FFFFFF)')}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                derived.ratioLight >= 4.5
                  ? 'border-emerald-600/30 bg-emerald-600/15 text-emerald-800'
                  : 'border-rose-600/30 bg-rose-600/15 text-rose-800'
              }`}
            >
              {derived.ratioLight.toFixed(2)} : 1 · {derived.levelLight.label}
            </span>
          </div>
          <p className="mt-3 text-base font-semibold" style={{ color: derived.rgbaStr }}>
            StoplessLab 无限实验室 · Industrial UI 100%
          </p>
          <p className="mt-1 text-xs" style={{ color: derived.rgbaStr }}>
            {pick('正文小字可读性实时预览 (12px)', 'Body copy legibility preview at 12px')}
          </p>
        </div>
      </div>
    </div>
  );
};

export default ColorXamlTool;
