import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Download, Link2, Share2, Sparkles, X } from 'lucide-react';
import { siteConfig } from '../data/site';
import { useLocale } from '../i18n/LocaleContext';
import { DampedBottomSheet } from './DampedBottomSheet';
import { SpotlightCard } from './SpotlightCard';

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

type PosterMode = 'landscape' | 'portrait';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * 纯前端 Canvas 2D 实时合成 1080×1440 竖版暗黑朋友圈/小红书名片海报（0 服务器带宽消耗）
 */
async function exportVerticalPosterPng(displayHost: string): Promise<void> {
  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. 深空黑曜石底色 + 多层极光
  ctx.fillStyle = '#05060B';
  ctx.fillRect(0, 0, W, H);

  const g1 = ctx.createRadialGradient(540, 420, 20, 540, 420, 520);
  g1.addColorStop(0, 'rgba(99, 102, 241, 0.42)');
  g1.addColorStop(0.5, 'rgba(56, 189, 248, 0.14)');
  g1.addColorStop(1, 'rgba(5, 6, 11, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(780, 1020, 10, 780, 1020, 420);
  g2.addColorStop(0, 'rgba(192, 132, 252, 0.28)');
  g2.addColorStop(1, 'rgba(5, 6, 11, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // 2. 极细网格
  ctx.strokeStyle = 'rgba(255,255,255,0.038)';
  ctx.lineWidth = 1;
  for (let x = 90; x < W; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 90; y < H; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 3. 高定外框
  drawRoundedRect(ctx, 42, 42, W - 84, H - 84, 44);
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4. 顶部状态胶囊
  drawRoundedRect(ctx, 326, 98, 428, 52, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.arc(364, 124, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 18px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ETHEN.GE  ·  无限实验室', 552, 125);

  // 5. 居中渲染无缝 V1 莫比乌斯头像（载入 /avatar-1024.png 或 /avatar.svg）
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = '/avatar-1024.png';
  });

  // 轨道虚线圈
  ctx.save();
  ctx.strokeStyle = 'rgba(165, 180, 252, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(540, 425, 224, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
  ctx.beginPath();
  ctx.arc(540, 425, 194, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(540, 425, 168, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, 540 - 168, 425 - 168, 336, 336);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(540, 425, 168, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 6. 巨幅品牌文字
  const titleGrad = ctx.createLinearGradient(0, 680, 0, 780);
  titleGrad.addColorStop(0, '#FFFFFF');
  titleGrad.addColorStop(0.75, '#E2E8F0');
  titleGrad.addColorStop(1, '#94A3B8');
  ctx.fillStyle = titleGrad;
  ctx.font = '900 92px "Segoe UI", "SF Pro Display", Inter, sans-serif';
  ctx.fillText('STOPLESSLAB', 540, 738);

  const subGrad = ctx.createLinearGradient(240, 810, 840, 810);
  subGrad.addColorStop(0, '#BAE6FD');
  subGrad.addColorStop(0.5, '#C7D2FE');
  subGrad.addColorStop(1, '#F0ABFC');
  ctx.fillStyle = subGrad;
  ctx.font = '700 42px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('无限实验室 · Studio', 540, 822);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 24px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('工业自动化架构 · 企业级 UI 系统 · AI 驾驶舱 · 3D 光学视觉', 540, 896);

  // 7. 3 个真实开源项目徽章
  const pills = [
    { text: 'PF.AutoFramework', color: '#38BDF8', bg: 'rgba(56,189,248,0.13)', border: 'rgba(56,189,248,0.45)', w: 274 },
    { text: 'AI.Cockpit', color: '#818CF8', bg: 'rgba(129,140,248,0.14)', border: 'rgba(129,140,248,0.45)', w: 196 },
    { text: 'PF.UI', color: '#C084FC', bg: 'rgba(192,132,252,0.14)', border: 'rgba(192,132,252,0.45)', w: 146 },
  ];
  const gap = 20;
  const totalW = pills.reduce((acc, p) => acc + p.w, 0) + gap * (pills.length - 1);
  let curX = (W - totalW) / 2;
  for (const p of pills) {
    drawRoundedRect(ctx, curX, 956, p.w, 56, 20);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(curX + 26, 984, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 20px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(p.text, curX + 44, 985);
    curX += p.w + gap;
  }

  // 8. 底部网址卡片区
  drawRoundedRect(ctx, 110, 1086, W - 220, 214, 30);
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px Consolas, monospace';
  ctx.fillText('VISIT ONLINE LAB', 540, 1138);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 32px Consolas, monospace';
  ctx.fillText(displayHost, 540, 1192);

  ctx.fillStyle = '#A5B4FC';
  ctx.font = '400 20px Consolas, monospace';
  ctx.fillText(`${siteConfig.email}   ·   github.com/yaoqiafan`, 540, 1252);

  // 触发下载 PNG
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = 'stoplesslab-share-card-vertical.png';
  a.click();
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({ open, onClose, onNotify }) => {
  const { pick } = useLocale();
  const [mode, setMode] = useState<PosterMode>('landscape');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [exporting, setExporting] = useState(false);

  const liveUrl = typeof window !== 'undefined' ? window.location.origin : 'https://stoplesslab.studio';
  const displayHost =
    typeof window !== 'undefined' ? window.location.host || 'stoplesslab.studio' : 'stoplesslab.studio';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const handleCopyLink = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(liveUrl);
    }
    setCopiedUrl(true);
    onNotify?.(`${pick('已复制网站链接：', 'Copied URL: ')}${liveUrl}`);
    window.setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleDownloadVertical = async () => {
    setExporting(true);
    try {
      await exportVerticalPosterPng(displayHost);
      onNotify?.(pick('已导出 1080×1440 竖版朋友圈名片海报', 'Exported 1080×1440 vertical poster PNG'));
    } finally {
      setExporting(false);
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/78 p-0 sm:p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-modal-title"
        >
          <DampedBottomSheet
            onClose={onClose}
            className="relative max-h-[92dvh] sm:max-h-[92vh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl rounded-b-none sm:rounded-3xl border-t sm:border border-white/15 bg-[#090c16]/96 px-5 pb-7 pt-1 sm:p-7 shadow-[0_32px_100px_rgba(0,0,0,0.9)]"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={pick('关闭分享卡片', 'Close share card')}
              className="press-tactile absolute top-9 right-4 sm:top-4 sm:right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/65 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="pr-10">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">
                <Share2 className="h-3.5 w-3.5" />
                <span>SHARE CARD</span>
              </div>
              <h3 id="share-modal-title" className="font-display mt-1.5 text-xl sm:text-2xl font-bold text-white">
                {pick('无限实验室 · 专属分享名片', 'StoplessLab · Digital Share Card')}
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {pick(
                  '已内置 1200×630 社交链接预览图（微信 / QQ / X / Discord），也可一键导出竖版名片海报发朋友圈。',
                  'Includes a 1200×630 Open Graph preview card and on-demand 1080×1440 vertical poster export.',
                )}
              </p>
            </div>

            {/* 横版 / 竖版预览切换 */}
            <div className="mt-5 flex items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 w-fit">
              <button
                type="button"
                onClick={() => setMode('landscape')}
                className={`press-tactile rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                  mode === 'landscape'
                    ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {pick('横版链接卡 (1200×630)', 'Landscape OG (1200×630)')}
              </button>
              <button
                type="button"
                onClick={() => setMode('portrait')}
                className={`press-tactile rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                  mode === 'portrait'
                    ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {pick('竖版朋友圈海报 (1080×1440)', 'Vertical Poster (1080×1440)')}
              </button>
            </div>

            {/* 预览舞台（3D 倾斜金属镜面名片 + 流光边缘） */}
            <div className="mt-4 flex justify-center">
              {mode === 'landscape' ? (
                <SpotlightCard
                  tiltGlare
                  maxTilt={5}
                  conicGlow
                  className="w-full rounded-2xl bg-[#05060B] shadow-2xl"
                >
                  <img
                    src="/og-cover.png"
                    alt="StoplessLab Studio 1200x630 Share Card"
                    className="block w-full h-auto"
                  />
                </SpotlightCard>
              ) : (
                <SpotlightCard
                  tiltGlare
                  maxTilt={6}
                  conicGlow
                  className="relative w-full max-w-[300px] aspect-[3/4] rounded-3xl bg-[#05060B] p-5 flex flex-col items-center justify-between text-center shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
                >
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(99,102,241,0.36),transparent_58%),radial-gradient(circle_at_75%_80%,rgba(192,132,252,0.22),transparent_55%)]" />
                  <div className="relative inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-semibold tracking-widest text-slate-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>ETHEN.GE · 无限实验室</span>
                  </div>

                  <div className="relative my-2 flex flex-col items-center">
                    <div className="h-24 w-24 rounded-full p-[2px] bg-gradient-to-br from-sky-300/60 via-indigo-400/50 to-fuchsia-400/50 shadow-[0_0_40px_rgba(99,102,241,0.45)]">
                      <img
                        src="/avatar.svg"
                        alt="StoplessLab"
                        className="h-full w-full rounded-full object-cover"
                      />
                    </div>
                    <h4 className="font-display mt-4 text-2xl font-extrabold tracking-tight text-white">
                      STOPLESSLAB
                    </h4>
                    <p className="text-xs font-semibold text-transparent bg-clip-text bg-gradient-to-r from-sky-200 via-indigo-200 to-fuchsia-200">
                      无限实验室 · Studio
                    </p>
                    <p className="mt-1.5 text-[10px] text-slate-400">
                      工业架构 · 企业级 UI · AI 驾驶舱 · 3D 光学
                    </p>
                  </div>

                  <div className="relative w-full rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 space-y-1">
                    <div className="font-mono-tabular text-[11px] font-semibold text-white truncate">
                      {displayHost}
                    </div>
                    <div className="font-mono-tabular text-[10px] text-indigo-300/90 truncate">
                      {siteConfig.email}
                    </div>
                  </div>
                </SpotlightCard>
              )}
            </div>

            {/* 一键操作按钮栏 */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-5">
              <motion.button
                layout
                type="button"
                onClick={handleCopyLink}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                className={`press-tactile inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-medium cursor-pointer ${
                  copiedUrl
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/15 bg-white/[0.06] text-white hover:bg-white/12'
                }`}
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{pick('已复制链接', 'Link Copied')}</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5 text-sky-300" />
                    <span>{pick('复制网址链接', 'Copy Site URL')}</span>
                  </>
                )}
              </motion.button>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/og-cover.png"
                  download="stoplesslab-og-1200x630.png"
                  onClick={() =>
                    onNotify?.(pick('已下载 1200×630 横版分享封面', 'Downloaded 1200×630 cover PNG'))
                  }
                  className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/12 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5 text-indigo-300" />
                  <span>{pick('下载横版 PNG', 'Save 1200×630')}</span>
                </a>

                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleDownloadVertical()}
                  className="press-tactile inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-4 py-2.5 text-xs font-semibold text-[#05060B] shadow-[0_0_28px_rgba(129,140,248,0.4)] hover:-translate-y-0.5 cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {exporting
                      ? pick('合成中...', 'Exporting...')
                      : pick('下载竖版海报 PNG', 'Export Vertical PNG')}
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Copy className="h-3 w-3 shrink-0" />
              <span>
                {pick(
                  '提示：把网址发到微信 / QQ / X / Discord 时会自动抓取 1200×630 高清 PNG 预览卡片。',
                  'Tip: Sharing the link on X, Discord, WeChat or Telegram automatically displays the 1200×630 PNG card.',
                )}
              </span>
            </div>
          </DampedBottomSheet>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
