import React from 'react';
import type { VisualPreset } from '../data/site';

interface ProjectVisualProps {
  preset: VisualPreset;
  coverImage?: string;
  alt: string;
  className?: string;
}

/**
 * 零外部图床依赖的高辨识度视觉封面组件：
 * - 若在 site.ts 配置了 coverImage，自动渲染你的真实封面图（支持懒加载）；
 * - 否则渲染专属定制的暗黑矢量架构图 / AI 驾驶舱 / PF.UI 控件面板 / 电影光影封面，确保轻量云秒开且永不裂图。
 */
export const ProjectVisual: React.FC<ProjectVisualProps> = ({
  preset,
  coverImage,
  alt,
  className = '',
}) => {
  if (coverImage) {
    return (
      <img
        src={coverImage}
        alt={alt}
        loading="lazy"
        decoding="async"
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }

  return (
    <div className={`relative h-full w-full overflow-hidden bg-[#060913] ${className}`}>
      {/* PF.AutoFramework 专属：9层工控架构 + 8状态机 + Halcon/SECS-GEM 拓扑 */}
      {preset === 'pf-autofw' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_24%_24%,rgba(56,189,248,0.34),transparent_55%),radial-gradient(circle_at_80%_78%,rgba(99,102,241,0.35),transparent_55%),linear-gradient(145deg,#060913_0%,#0d1224_100%)]" />
          <svg
            viewBox="0 0 600 320"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <g stroke="rgba(125,211,252,0.38)" strokeWidth="1.5" fill="none">
              <path d="M150 92 L248 92 L248 160 L328 160" />
              <path d="M150 160 L328 160" />
              <path d="M150 228 L248 228 L248 160" />
              <path d="M352 160 L446 105" />
              <path d="M352 160 L446 215" />
            </g>

            {/* 左侧三级硬件抽象 */}
            <rect x="36" y="70" width="118" height="44" rx="11" fill="rgba(11,16,30,0.88)" stroke="rgba(56,189,248,0.65)" />
            <text x="95" y="96" textAnchor="middle" fill="#e0f2fe" fontSize="13" fontFamily="monospace">BaseDevice</text>

            <rect x="36" y="138" width="118" height="44" rx="11" fill="rgba(11,16,30,0.88)" stroke="rgba(129,140,248,0.65)" />
            <text x="95" y="164" textAnchor="middle" fill="#e0e7ff" fontSize="13" fontFamily="monospace">Mechanism</text>

            <rect x="36" y="206" width="118" height="44" rx="11" fill="rgba(11,16,30,0.88)" stroke="rgba(167,139,250,0.65)" />
            <text x="95" y="232" textAnchor="middle" fill="#ede9fe" fontSize="13" fontFamily="monospace">StationBase</text>

            {/* 中心 8 状态机 */}
            <circle cx="322" cy="160" r="64" fill="rgba(56,189,248,0.08)" stroke="rgba(56,189,248,0.65)" strokeWidth="1.8" strokeDasharray="6 4" />
            <circle cx="322" cy="160" r="41" fill="rgba(9,13,26,0.94)" stroke="#38bdf8" strokeWidth="1.6" />
            <text x="322" y="155" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">8-STATE</text>
            <text x="322" y="174" textAnchor="middle" fill="#7dd3fc" fontSize="12" fontFamily="monospace">FSM CORE</text>

            {/* 右侧视觉 & 协议节点 */}
            <rect x="444" y="78" width="124" height="54" rx="12" fill="rgba(11,16,30,0.9)" stroke="rgba(56,189,248,0.58)" />
            <text x="506" y="101" textAnchor="middle" fill="#7dd3fc" fontSize="13" fontWeight="600">HALCON 视觉</text>
            <text x="506" y="120" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">.vpk · LineScan</text>

            <rect x="444" y="188" width="124" height="54" rx="12" fill="rgba(11,16,30,0.9)" stroke="rgba(129,140,248,0.58)" />
            <text x="506" y="211" textAnchor="middle" fill="#c7d2fe" fontSize="13" fontWeight="600">SECS / GEM</text>
            <text x="506" y="230" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">Modbus · TCP</text>
          </svg>
        </>
      )}

      {/* AI.Cockpit 专属：微缩多 AI 编程驾驶舱界面 */}
      {preset === 'ai-cockpit' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_72%_25%,rgba(129,140,248,0.38),transparent_55%),radial-gradient(circle_at_24%_82%,rgba(52,211,153,0.22),transparent_55%),#070914]" />
          <svg
            viewBox="0 0 600 320"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect x="40" y="34" width="520" height="252" rx="18" fill="rgba(10,13,24,0.88)" stroke="rgba(255,255,255,0.14)" />
            <circle cx="66" cy="58" r="5" fill="#fb7185" />
            <circle cx="84" cy="58" r="5" fill="#fbbf24" />
            <circle cx="102" cy="58" r="5" fill="#34d399" />
            <text x="124" y="63" fill="#94a3b8" fontSize="12" fontFamily="monospace">aicockpit-go // 127.0.0.1:17860</text>
            <line x1="40" y1="80" x2="560" y2="80" stroke="rgba(255,255,255,0.08)" />

            <rect x="64" y="102" width="146" height="44" rx="11" fill="rgba(129,140,248,0.18)" stroke="rgba(129,140,248,0.6)" />
            <text x="137" y="129" textAnchor="middle" fill="#e0e7ff" fontSize="13" fontWeight="600">Claude Code</text>

            <rect x="226" y="102" width="146" height="44" rx="11" fill="rgba(56,189,248,0.15)" stroke="rgba(56,189,248,0.55)" />
            <text x="299" y="129" textAnchor="middle" fill="#e0f2fe" fontSize="13" fontWeight="600">Antigravity CLI</text>

            <rect x="388" y="102" width="148" height="44" rx="11" fill="rgba(192,132,252,0.15)" stroke="rgba(192,132,252,0.55)" />
            <text x="462" y="129" textAnchor="middle" fill="#f3e8ff" fontSize="13" fontWeight="600">opencode · ZCode</text>

            <rect x="64" y="166" width="472" height="40" rx="11" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
            <text x="300" y="191" textAnchor="middle" fill="#a5b4fc" fontSize="12" fontFamily="monospace">Model Router · Proxy Split · Skills Junction</text>

            <rect x="64" y="224" width="228" height="38" rx="10" fill="rgba(16,185,129,0.14)" stroke="rgba(52,211,153,0.45)" />
            <text x="178" y="248" textAnchor="middle" fill="#6ee7b7" fontSize="12">DPAPI 密钥加密已启用</text>

            <rect x="308" y="224" width="228" height="38" rx="10" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.12)" />
            <text x="422" y="248" textAnchor="middle" fill="#cbd5e1" fontSize="12" fontFamily="monospace">DeepSeek · GLM · Gemini</text>
          </svg>
        </>
      )}

      {/* PF.UI 专属：WPF 深浅双主题控件展板 */}
      {preset === 'pf-ui' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(192,132,252,0.4),transparent_55%),radial-gradient(circle_at_80%_75%,rgba(56,189,248,0.28),transparent_55%),#080714]" />
          <svg
            viewBox="0 0 600 320"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect x="42" y="42" width="254" height="236" rx="18" fill="rgba(14,16,28,0.92)" stroke="rgba(192,132,252,0.48)" />
            <text x="66" y="78" fill="#f8fafc" fontSize="14" fontWeight="700">PF.UI · Dark Theme</text>

            <rect x="66" y="102" width="206" height="9" rx="4.5" fill="rgba(255,255,255,0.12)" />
            <rect x="102" y="102" width="112" height="9" rx="4.5" fill="#a78bfa" />
            <circle cx="102" cy="106.5" r="8.5" fill="#ffffff" />
            <circle cx="214" cy="106.5" r="8.5" fill="#ffffff" />

            <rect x="66" y="138" width="96" height="32" rx="16" fill="rgba(129,140,248,0.24)" stroke="#818cf8" />
            <text x="114" y="159" textAnchor="middle" fill="#e0e7ff" fontSize="12">90+ 控件</text>

            <rect x="174" y="138" width="98" height="32" rx="16" fill="rgba(56,189,248,0.2)" stroke="#38bdf8" />
            <text x="223" y="159" textAnchor="middle" fill="#e0f2fe" fontSize="12">700+ Icons</text>

            <rect x="66" y="194" width="206" height="54" rx="12" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.1)" />
            <text x="169" y="226" textAnchor="middle" fill="#cbd5e1" fontSize="12" fontFamily="monospace">Growl · Drawer · Dialog</text>

            <rect x="318" y="42" width="240" height="126" rx="18" fill="rgba(241,245,249,0.95)" stroke="rgba(255,255,255,0.7)" />
            <text x="342" y="78" fill="#0f172a" fontSize="14" fontWeight="700">Light Theme Sync</text>
            <rect x="342" y="100" width="94" height="36" rx="10" fill="#4f46e5" />
            <text x="389" y="123" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="600">Primary</text>
            <rect x="448" y="100" width="92" height="36" rx="10" fill="#e2e8f0" />
            <text x="494" y="123" textAnchor="middle" fill="#334155" fontSize="12">33 转换器</text>

            <rect x="318" y="186" width="240" height="92" rx="18" fill="rgba(14,20,38,0.9)" stroke="rgba(56,189,248,0.48)" />
            <text x="342" y="222" fill="#7dd3fc" fontSize="13" fontFamily="monospace">NuGet Packages × 3</text>
            <text x="342" y="250" fill="#cbd5e1" fontSize="12">Controls · Resources · Shared</text>
          </svg>
        </>
      )}

      {preset === 'liquid-chrome' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(129,140,248,0.42),transparent_55%),radial-gradient(circle_at_75%_75%,rgba(56,189,248,0.36),transparent_55%),linear-gradient(135deg,#070912_0%,#0f1326_100%)]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full opacity-95"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id="lc1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.95" />
                <stop offset="35%" stopColor="#818cf8" stopOpacity="0.9" />
                <stop offset="70%" stopColor="#38bdf8" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#c084fc" stopOpacity="0.7" />
              </linearGradient>
              <filter id="lcBlur">
                <feGaussianBlur stdDeviation="12" />
              </filter>
            </defs>
            <path
              d="M-30,250 C90,110 210,320 330,170 C440,30 530,210 640,120"
              fill="none"
              stroke="url(#lc1)"
              strokeWidth="44"
              strokeLinecap="round"
              filter="url(#lcBlur)"
              opacity="0.45"
            />
            <path
              d="M-30,250 C90,110 210,320 330,170 C440,30 530,210 640,120"
              fill="none"
              stroke="url(#lc1)"
              strokeWidth="22"
              strokeLinecap="round"
            />
          </svg>
        </>
      )}

      {preset === 'cinema-noir' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,rgba(226,232,240,0.22),transparent_50%),radial-gradient(circle_at_25%_85%,rgba(99,102,241,0.3),transparent_55%),linear-gradient(160deg,#06070c_0%,#11131d_65%,#05060b_100%)]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <ellipse cx="310" cy="205" rx="220" ry="68" fill="none" stroke="rgba(226,232,240,0.5)" strokeWidth="1.8" />
            <ellipse cx="310" cy="205" rx="158" ry="44" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.16)" strokeWidth="1.2" />
            <path d="M80 230 Q300 95 520 220" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="2.5" />
            <circle cx="448" cy="148" r="24" fill="rgba(248,113,113,0.18)" />
            <circle cx="448" cy="148" r="5" fill="#f87171" />
          </svg>
        </>
      )}

      {preset === 'neural-prism' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_60%_30%,rgba(192,132,252,0.42),transparent_52%),radial-gradient(circle_at_25%_75%,rgba(56,189,248,0.35),transparent_55%),#070812]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id="npGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f0abfc" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#818cf8" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.85" />
              </linearGradient>
            </defs>
            <polygon
              points="300,46 435,282 165,282"
              fill="url(#npGrad)"
              fillOpacity="0.22"
              stroke="url(#npGrad)"
              strokeWidth="2.2"
            />
            <polygon
              points="300,98 390,256 210,256"
              fill="rgba(255,255,255,0.05)"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.2"
            />
            <line x1="80" y1="190" x2="520" y2="155" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
          </svg>
        </>
      )}

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05060B]/70 via-transparent to-transparent" />
    </div>
  );
};
