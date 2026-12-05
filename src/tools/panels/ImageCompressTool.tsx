import React, { useEffect, useRef, useState } from 'react';
import { Download, ImageUp, ShieldCheck } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

type OutputMime = 'image/webp' | 'image/jpeg' | 'image/png';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const ImageCompressTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceDims, setSourceDims] = useState<{ w: number; h: number } | null>(null);
  const [format, setFormat] = useState<OutputMime>('image/webp');
  const [quality, setQuality] = useState(0.82);
  const [maxWidth, setMaxWidth] = useState(1920);
  const [outUrl, setOutUrl] = useState<string | null>(null);
  const [outSize, setOutSize] = useState<number>(0);
  const [outDims, setOutDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!sourceFile) return;
    let active = true;
    const srcUrl = URL.createObjectURL(sourceFile);
    const img = new Image();

    img.onload = () => {
      if (!active) return;
      setSourceDims({ w: img.naturalWidth, h: img.naturalHeight });
      const scale = maxWidth > 0 && img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
      setOutDims({ w: targetW, h: targetH });

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (format === 'image/jpeg') {
        ctx.fillStyle = '#05060b';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      canvas.toBlob(
        (blob) => {
          if (!active || !blob) return;
          setOutSize(blob.size);
          setOutUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        },
        format,
        format === 'image/png' ? undefined : quality,
      );
    };
    img.src = srcUrl;

    return () => {
      active = false;
      URL.revokeObjectURL(srcUrl);
    };
  }, [sourceFile, format, quality, maxWidth]);

  useEffect(() => {
    return () => {
      if (outUrl) URL.revokeObjectURL(outUrl);
    };
  }, [outUrl]);

  const handleFile = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    setSourceFile(file);
  };

  const ext = format === 'image/webp' ? 'webp' : format === 'image/jpeg' ? 'jpg' : 'png';
  const savings =
    sourceFile && outSize > 0
      ? Math.round(((sourceFile.size - outSize) / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* 隐私声明与控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-500/8 px-4 py-2.5 text-xs text-emerald-200">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
          <span>
            {pick(
              '100% 在你的浏览器本地完成压缩与转码，图片绝不上传任何服务器。',
              '100% processed locally in your browser Canvas—images never leave your device.',
            )}
          </span>
        </span>
      </div>

      {/* 拖拽上传区 */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFile(e.dataTransfer.files[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.025] px-4 py-7 text-center hover:border-indigo-400/60 hover:bg-indigo-500/8 transition-colors cursor-pointer"
      >
        <ImageUp className="h-7 w-7 text-indigo-300" />
        <p className="text-sm font-medium text-white">
          {sourceFile
            ? sourceFile.name
            : pick('点击选择图片，或直接拖拽 PNG / JPG / WebP 到此处', 'Click or drop any PNG / JPG / WebP image here')}
        </p>
        <p className="text-xs text-slate-400">
          {sourceFile && sourceDims
            ? `${formatBytes(sourceFile.size)} · ${sourceDims.w}×${sourceDims.h}`
            : pick('适合压缩博客封面、网站截图与朋友圈素材', 'Ideal for blog covers, screenshots & lightweight VPS assets')}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </div>

      {/* 参数调节栏 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs">
        <div>
          <label className="text-slate-400 block mb-1.5">{pick('输出格式', 'Format')}</label>
          <div className="flex gap-1">
            {([
              { id: 'image/webp', label: 'WebP' },
              { id: 'image/jpeg', label: 'JPG' },
              { id: 'image/png', label: 'PNG' },
            ] as const).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFormat(f.id)}
                className={`flex-1 rounded-lg py-1.5 font-semibold cursor-pointer ${
                  format === f.id
                    ? 'bg-indigo-300 text-[#05060B]'
                    : 'border border-white/10 bg-black/40 text-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-slate-400 block mb-1.5">
            {pick('压缩质量', 'Quality')}：{format === 'image/png' ? 'Lossless' : `${Math.round(quality * 100)}%`}
          </label>
          <input
            type="range"
            min={0.35}
            max={0.98}
            step={0.01}
            disabled={format === 'image/png'}
            value={quality}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="w-full accent-indigo-400 mt-1.5"
          />
        </div>

        <div>
          <label className="text-slate-400 block mb-1.5">{pick('最大宽度限制', 'Max Width')}</label>
          <select
            value={maxWidth}
            onChange={(e) => setMaxWidth(Number(e.target.value))}
            className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-white outline-none"
          >
            <option value={0}>{pick('保持原尺寸', 'Original')}</option>
            <option value={1920}>1920 px (Full HD)</option>
            <option value={1280}>1280 px (Web Cover)</option>
            <option value={800}>800 px (Compact)</option>
          </select>
        </div>
      </div>

      {/* 压缩结果与下载 */}
      {sourceFile && outUrl && (
        <div className="flex flex-col sm:flex-row items-center gap-3.5 sm:gap-4 rounded-2xl border border-white/12 bg-black/45 p-4">
          <img
            src={outUrl}
            alt="compressed preview"
            className="h-28 w-full max-w-[220px] sm:h-24 sm:w-36 rounded-xl border border-white/10 object-cover bg-[#05060B]"
          />
          <div className="flex-1 text-center sm:text-left space-y-1">
            <div className="text-sm font-bold text-white">
              {formatBytes(sourceFile.size)} →{' '}
              <span className="text-emerald-300">{formatBytes(outSize)}</span>
              {savings > 0 && (
                <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs text-emerald-200">
                  -{savings}%
                </span>
              )}
            </div>
            {outDims && (
              <p className="font-mono-tabular text-xs text-slate-400">
                {outDims.w}×{outDims.h} · {ext.toUpperCase()}
              </p>
            )}
          </div>
          <a
            href={outUrl}
            download={`${sourceFile.name.replace(/\.[^.]+$/, '')}-compressed.${ext}`}
            onClick={() => onNotify(pick('已保存压缩后的图片', 'Downloaded compressed image'))}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-5 py-2.5 text-xs font-semibold text-[#05060B]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{pick('下载成品', 'Download')}</span>
          </a>
        </div>
      )}
    </div>
  );
};

export default ImageCompressTool;
