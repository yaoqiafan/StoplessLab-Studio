import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Compass, Copy, Download, Link2, QrCode, Share2, Sparkles, X } from 'lucide-react';
import QRCode from 'qrcode';
import { siteConfig } from '../data/site';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';
import { DampedBottomSheet } from './DampedBottomSheet';
import { needsGyroPermission, requestGyroPermission, SpotlightCard } from './SpotlightCard';

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

type PosterMode = 'landscape' | 'portrait';
type QrTargetMode = 'home' | 'tools' | 'vault';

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
 * 纯前端 Canvas 2D 实时合成 1080×1440 竖版暗黑朋友圈/小红书名片海报（含可扫描深空二维码，0 服务器带宽消耗）
 */
async function exportVerticalPosterPng(
  displayHost: string,
  targetUrl: string,
  targetLabel: string,
): Promise<void> {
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

  const g1 = ctx.createRadialGradient(540, 410, 20, 540, 410, 520);
  g1.addColorStop(0, 'rgba(99, 102, 241, 0.42)');
  g1.addColorStop(0.5, 'rgba(56, 189, 248, 0.14)');
  g1.addColorStop(1, 'rgba(5, 6, 11, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(780, 1040, 10, 780, 1040, 420);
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
  drawRoundedRect(ctx, 326, 94, 428, 52, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.arc(364, 120, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 18px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ETHEN.GE  ·  无限实验室', 552, 121);

  // 5. 居中渲染 V1 莫比乌斯头像
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = '/avatar-1024.png';
  });

  ctx.save();
  ctx.strokeStyle = 'rgba(165, 180, 252, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(540, 405, 214, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
  ctx.beginPath();
  ctx.arc(540, 405, 184, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(540, 405, 158, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, 540 - 158, 405 - 158, 316, 316);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(540, 405, 158, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 6. 巨幅品牌文字
  const titleGrad = ctx.createLinearGradient(0, 650, 0, 748);
  titleGrad.addColorStop(0, '#FFFFFF');
  titleGrad.addColorStop(0.75, '#E2E8F0');
  titleGrad.addColorStop(1, '#94A3B8');
  ctx.fillStyle = titleGrad;
  ctx.font = '900 88px "Segoe UI", "SF Pro Display", Inter, sans-serif';
  ctx.fillText('STOPLESSLAB', 540, 706);

  const subGrad = ctx.createLinearGradient(240, 780, 840, 780);
  subGrad.addColorStop(0, '#BAE6FD');
  subGrad.addColorStop(0.5, '#C7D2FE');
  subGrad.addColorStop(1, '#F0ABFC');
  ctx.fillStyle = subGrad;
  ctx.font = '700 40px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('无限实验室 · Studio', 540, 786);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 23px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('工业自动化架构 · 企业级 UI 系统 · AI 驾驶舱 · 3D 光学视觉', 540, 854);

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
    drawRoundedRect(ctx, curX, 912, p.w, 54, 20);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(curX + 26, 939, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 20px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(p.text, curX + 44, 940);
    curX += p.w + gap;
  }

  // 8. 底部高定名片区（左：站点信息；右：可扫描高清二维码）
  drawRoundedRect(ctx, 102, 1034, W - 204, 282, 34);
  ctx.fillStyle = 'rgba(255,255,255,0.038)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#7DD3FC';
  ctx.font = '600 18px Consolas, monospace';
  ctx.fillText(`SCAN TO VISIT · ${targetLabel.toUpperCase()}`, 148, 1094);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 32px Consolas, monospace';
  ctx.fillText(displayHost, 148, 1152);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 20px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('长按识别或微信扫一扫，直达在线实验室', 148, 1206);

  ctx.fillStyle = '#A5B4FC';
  ctx.font = '400 19px Consolas, monospace';
  ctx.fillText(`${siteConfig.email} · github.com/yaoqiafan`, 148, 1262);

  // 绘制高清二维码（柔白圆角底托 + 深海曜石码点，确保弱光下 100% 秒扫）
  try {
    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, targetUrl, {
      width: 210,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#070B18', light: '#F8FAFC' },
    });
    const qrBoxX = W - 102 - 246;
    const qrBoxY = 1062;
    drawRoundedRect(ctx, qrBoxX, qrBoxY, 226, 226, 24);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.drawImage(qrCanvas, qrBoxX + 8, qrBoxY + 8, 210, 210);
  } catch {
    // ignore QR fallback error
  }

  // 触发下载 PNG
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = 'stoplesslab-share-card-vertical.png';
  a.click();
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({ open, onClose, onNotify }) => {
  const { pick } = useLocale();
  const [mode, setMode] = useState<PosterMode>('portrait');
  const [qrMode, setQrMode] = useState<QrTargetMode>('home');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [gyroEnabled, setGyroEnabled] = useState(() => !needsGyroPermission());

  const liveOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://stoplesslab.studio';
  const displayHost =
    typeof window !== 'undefined' ? window.location.host || 'stoplesslab.studio' : 'stoplesslab.studio';

  const qrTarget = useMemo(() => {
    if (qrMode === 'tools') {
      return { url: `${liveOrigin}/#tools`, label: pick('工具箱直达', 'Toolkit') };
    }
    if (qrMode === 'vault') {
      return { url: `${liveOrigin}/#tool/vault`, label: pick('项目笔记本', 'Project Vault') };
    }
    return { url: liveOrigin, label: pick('实验室首页', 'Lab Home') };
  }, [liveOrigin, pick, qrMode]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    QRCode.toDataURL(qrTarget.url, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#070B18', light: '#F8FAFC' },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, qrTarget.url]);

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
      void navigator.clipboard.writeText(qrTarget.url);
    }
    sfx.success();
    setCopiedUrl(true);
    onNotify?.(`${pick('已复制网站链接：', 'Copied URL: ')}${qrTarget.url}`);
    window.setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleDownloadVertical = async () => {
    sfx.pop();
    setExporting(true);
    try {
      await exportVerticalPosterPng(displayHost, qrTarget.url, qrTarget.label);
      sfx.success();
      onNotify?.(
        pick('已导出 1080×1440 带二维码竖版名片海报', 'Exported 1080×1440 vertical poster PNG with QR'),
      );
    } finally {
      setExporting(false);
    }
  };

  const handleEnableGyro = async () => {
    const granted = await requestGyroPermission();
    setGyroEnabled(granted);
    if (granted) {
      sfx.success();
      onNotify?.(pick('已开启陀螺仪金属光泽，轻晃手机试试！', 'Gyroscope metallic glare enabled!'));
    } else {
      onNotify?.(pick('未获得陀螺仪权限', 'Gyroscope permission declined'));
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
                <span>SHARE CARD · LIVE QR</span>
              </div>
              <h3 id="share-modal-title" className="font-display mt-1.5 text-xl sm:text-2xl font-bold text-white">
                {pick('无限实验室 · 专属分享名片', 'StoplessLab · Digital Share Card')}
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {pick(
                  '内置实时可扫描深空二维码与 3D 金属倾斜掠光（手机端支持陀螺仪感应），一键导出 1080×1440 竖版海报。',
                  'Live scannable QR code with 3D metallic glare (mobile gyroscope supported) and instant 1080×1440 poster export.',
                )}
              </p>
            </div>

            {/* 横版 / 竖版预览切换 + 二维码直达目标 */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1 w-fit">
                <button
                  type="button"
                  onClick={() => {
                    sfx.switch();
                    setMode('portrait');
                  }}
                  className={`press-tactile rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    mode === 'portrait'
                      ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {pick('竖版二维码海报', 'Vertical QR Poster')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx.switch();
                    setMode('landscape');
                  }}
                  className={`press-tactile rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    mode === 'landscape'
                      ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {pick('横版 OG 封面', 'Landscape OG')}
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-[11px]">
                <QrCode className="ml-1.5 h-3.5 w-3.5 text-sky-300" />
                {(
                  [
                    ['home', pick('首页', 'Home')],
                    ['tools', pick('工具箱', 'Tools')],
                    ['vault', pick('笔记本', 'Vault')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      sfx.tap();
                      setQrMode(id);
                    }}
                    className={`press-tactile rounded-lg px-2 py-1 font-medium cursor-pointer ${
                      qrMode === id
                        ? 'bg-sky-400/20 text-sky-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* 预览舞台（3D 倾斜金属镜面名片 + 手机端陀螺仪掠光 + 流光边缘） */}
            <div className="mt-4 flex flex-col items-center gap-2.5">
              {mode === 'landscape' ? (
                <SpotlightCard
                  tiltGlare
                  gyroTilt={gyroEnabled}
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
                  gyroTilt={gyroEnabled}
                  maxTilt={6}
                  conicGlow
                  className="relative w-full max-w-[316px] rounded-3xl bg-[#05060B] p-5 flex flex-col items-center justify-between gap-4 text-center shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
                >
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_26%,rgba(99,102,241,0.36),transparent_58%),radial-gradient(circle_at_75%_82%,rgba(192,132,252,0.22),transparent_55%)]" />
                  <div className="relative inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-semibold tracking-widest text-slate-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>ETHEN.GE · 无限实验室</span>
                  </div>

                  <div className="relative flex flex-col items-center">
                    <div className="h-20 w-20 rounded-full p-[2px] bg-gradient-to-br from-sky-300/60 via-indigo-400/50 to-fuchsia-400/50 shadow-[0_0_40px_rgba(99,102,241,0.45)]">
                      <img
                        src="/avatar.svg"
                        alt="StoplessLab"
                        className="h-full w-full rounded-full object-cover"
                      />
                    </div>
                    <h4 className="font-display mt-3 text-2xl font-extrabold tracking-tight text-white">
                      STOPLESSLAB
                    </h4>
                    <p className="text-xs font-semibold text-transparent bg-clip-text bg-gradient-to-r from-sky-200 via-indigo-200 to-fuchsia-200">
                      无限实验室 · Studio
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      工业架构 · 企业级 UI · AI 驾驶舱 · 3D 光学
                    </p>
                  </div>

                  {/* 底部二维码 + 直达地址栏 */}
                  <div className="relative flex w-full items-center justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.045] p-3 text-left">
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="inline-block rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200">
                        {qrTarget.label}
                      </span>
                      <div className="font-mono-tabular text-[11px] font-semibold text-white truncate">
                        {displayHost}
                      </div>
                      <div className="font-mono-tabular text-[10px] text-indigo-300/90 truncate">
                        {siteConfig.email}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {pick('扫码直达实验室', 'Scan to open lab')}
                      </div>
                    </div>
                    {qrDataUrl ? (
                      <div className="shrink-0 rounded-xl border border-indigo-300/45 bg-slate-50 p-1 shadow-[0_0_20px_rgba(129,140,248,0.3)]">
                        <img
                          src={qrDataUrl}
                          alt="Share QR Code"
                          className="h-[72px] w-[72px] block rounded-md"
                        />
                      </div>
                    ) : (
                      <div className="h-[78px] w-[78px] shrink-0 rounded-xl border border-white/10 bg-white/5" />
                    )}
                  </div>
                </SpotlightCard>
              )}

              {needsGyroPermission() && !gyroEnabled && (
                <button
                  type="button"
                  onClick={() => void handleEnableGyro()}
                  className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/12 px-3 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>{pick('开启手机陀螺仪金属光泽', 'Enable Gyro Metallic Glare')}</span>
                </button>
              )}
            </div>

            {/* 一键操作按钮栏 */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-5">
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
                    <span>{pick('复制目标链接', 'Copy Target URL')}</span>
                  </>
                )}
              </motion.button>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/og-cover.png"
                  download="stoplesslab-og-1200x630.png"
                  onClick={() => {
                    sfx.success();
                    onNotify?.(pick('已下载 1200×630 横版分享封面', 'Downloaded 1200×630 cover PNG'));
                  }}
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
                      : pick('下载竖版二维码海报', 'Export QR Poster PNG')}
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Copy className="h-3 w-3 shrink-0" />
              <span>
                {pick(
                  '提示：竖版海报已自动嵌入高清可扫描二维码，桌面悬停或手机轻倾均可触发 3D 金属光泽。',
                  'Tip: Vertical poster exports with an embedded scannable QR code; hover or tilt your phone for 3D metallic sheen.',
                )}
              </span>
            </div>
          </DampedBottomSheet>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
