import React, { useRef, useState } from 'react';
import { Copy, ImagePlus, Trash2, UploadCloud } from 'lucide-react';
import { cmsApi } from '../../cms/api';
import { optimizeImageForUpload } from '../../cms/imageOptimize';
import type { MediaItem } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';

interface MediaManagerProps {
  media: MediaItem[];
  onMediaChange: (media: MediaItem[]) => void;
  onNotify: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const MediaManager: React.FC<MediaManagerProps> = ({
  media,
  onMediaChange,
  onNotify,
}) => {
  const { pick } = useLocale();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [maxWidth, setMaxWidth] = useState(1600);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let latestMedia = media;
    let uploadedCount = 0;

    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const optimized = await optimizeImageForUpload(file, { maxWidth, quality: 0.84 });
        const res = await cmsApi.uploadImage({
          originalName: optimized.originalName,
          dataUrl: optimized.dataUrl,
          width: optimized.width,
          height: optimized.height,
        });
        latestMedia = res.media;
        uploadedCount += 1;
        const savedPct =
          optimized.originalBytes > 0
            ? Math.max(
                0,
                Math.round((1 - optimized.optimizedBytes / optimized.originalBytes) * 100),
              )
            : 0;
        onNotify(
          pick(
            `已压缩并上传 ${optimized.originalName}（${formatBytes(optimized.optimizedBytes)}${
              savedPct > 0 ? `，省 ${savedPct}%` : ''
            }）`,
            `Uploaded ${optimized.originalName} (${formatBytes(optimized.optimizedBytes)})`,
          ),
        );
      }
      if (uploadedCount > 0) {
        onMediaChange(latestMedia);
      }
    } catch (err) {
      onNotify(
        `${pick('上传失败：', 'Upload failed: ')}${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (item: MediaItem) => {
    try {
      const res = await cmsApi.deleteMedia(item.id);
      onMediaChange(res.media);
      onNotify(pick(`已删除图片：${item.originalName}`, `Deleted ${item.originalName}`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const copyText = (val: string, label: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(val);
    onNotify(`${pick('已复制', 'Copied')} ${label}`);
  };

  return (
    <div className="space-y-5">
      {/* 拖拽上传与 WebP 压缩档位 */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
          dragging
            ? 'border-sky-400 bg-sky-500/12'
            : 'border-white/15 bg-white/[0.02] hover:border-indigo-400/50 hover:bg-white/[0.04]'
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => void handleFiles(e.target.files)}
          className="hidden"
        />
        <UploadCloud className="h-8 w-8 text-sky-300" />
        <p className="mt-2.5 text-sm font-semibold text-white">
          {uploading
            ? pick('正在本地转 WebP 并上传服务器...', 'Optimizing WebP & uploading...')
            : pick('点击或拖拽图片到此处上传（支持批量）', 'Click or drop images here (batch supported)')}
        </p>
        <p className="mt-1 text-xs text-slate-400">
          {pick(
            '浏览器本地自动缩放并压缩为 WebP 后上传，大幅节省轻量云带宽',
            'Client-side Canvas auto-resizes and compresses to WebP before uploading',
          )}
        </p>

        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-4 flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3 py-1 text-[11px] text-slate-300"
        >
          <span>{pick('最大宽度限制：', 'Max width:')}</span>
          {[1200, 1600, 2400].map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setMaxWidth(w)}
              className={`rounded-full px-2 py-0.5 font-mono-tabular cursor-pointer ${
                maxWidth === w ? 'bg-sky-300 text-[#05060B] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {w}px
            </button>
          ))}
        </div>
      </div>

      {/* 图库列表 */}
      {media.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/8 bg-white/[0.02] py-14 text-slate-500">
          <ImagePlus className="h-7 w-7 opacity-60" />
          <p className="mt-2 text-xs">
            {pick('图库暂无上传图片，拖一张封面或配图试试吧', 'No uploaded images yet')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {media.map((item) => (
            <div
              key={item.id}
              className="group overflow-hidden rounded-2xl border border-white/10 bg-black/35 flex flex-col"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#060811]">
                <img
                  src={item.url}
                  alt={item.originalName}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <span className="font-mono-tabular absolute top-2 right-2 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-sky-200 backdrop-blur-md">
                  {formatBytes(item.sizeBytes)}
                </span>
              </div>

              <div className="p-3 space-y-2.5">
                <div>
                  <p className="truncate text-xs font-semibold text-white" title={item.originalName}>
                    {item.originalName}
                  </p>
                  <p className="font-mono-tabular text-[10px] text-slate-500">
                    {item.width && item.height ? `${item.width}×${item.height} · ` : ''}
                    {item.url}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyText(item.url, 'URL')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{pick('复制链接', 'URL')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(`![${item.originalName}](${item.url})`, 'Markdown')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-[11px] text-indigo-200 hover:bg-white/12 cursor-pointer"
                  >
                    <span>MD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    aria-label={pick('删除图片', 'Delete image')}
                    className="inline-flex items-center justify-center rounded-lg border border-rose-400/20 bg-rose-500/10 px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
