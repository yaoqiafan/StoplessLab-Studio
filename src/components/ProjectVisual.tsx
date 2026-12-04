import React from 'react';
import type { VisualPreset } from '../data/site';

interface ProjectVisualProps {
  preset: VisualPreset;
  coverImage?: string;
  alt: string;
  className?: string;
}

/**
 * 零外部依赖的高质感电影视觉封面组件：
 * - 如果在 site.ts 配置了 coverImage，自动渲染你的真实封面图（支持懒加载）；
 * - 否则渲染对应主题的纯矢量/CSS 电影级抽象光影封面，确保开箱即惊艳且零带宽压力。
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
    <div className={`relative h-full w-full overflow-hidden bg-[#070912] ${className}`}>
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
            <path
              d="M-20,242 C100,104 216,308 336,162 C445,25 536,200 645,112"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="3"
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
            <defs>
              <linearGradient id="cnLine" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="50%" stopColor="#e2e8f0" stopOpacity="0.8" />
                <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
              </linearGradient>
            </defs>
            <ellipse
              cx="310"
              cy="205"
              rx="230"
              ry="72"
              fill="none"
              stroke="url(#cnLine)"
              strokeWidth="2"
            />
            <ellipse
              cx="310"
              cy="205"
              rx="165"
              ry="48"
              fill="rgba(255,255,255,0.03)"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1.2"
            />
            <path
              d="M80 230 Q300 95 520 220"
              fill="none"
              stroke="rgba(255,255,255,0.75)"
              strokeWidth="2.5"
            />
            <circle cx="448" cy="148" r="24" fill="rgba(248,113,113,0.18)" />
            <circle cx="448" cy="148" r="5" fill="#f87171" />
          </svg>
        </>
      )}

      {preset === 'aurora-wave' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(167,139,250,0.42),transparent_55%),radial-gradient(circle_at_80%_70%,rgba(56,189,248,0.38),transparent_55%),linear-gradient(145deg,#05060b_0%,#0d1021_100%)]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <g stroke="rgba(255,255,255,0.12)" fill="none">
              <rect x="48" y="48" width="165" height="264" rx="22" fill="rgba(255,255,255,0.04)" />
              <rect x="232" y="48" width="320" height="122" rx="22" fill="rgba(129,140,248,0.12)" />
              <rect x="232" y="188" width="152" height="124" rx="22" fill="rgba(56,189,248,0.1)" />
              <rect x="400" y="188" width="152" height="124" rx="22" fill="rgba(255,255,255,0.04)" />
            </g>
          </svg>
        </>
      )}

      {preset === 'orbital-space' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(56,189,248,0.34),transparent_55%),radial-gradient(circle_at_80%_20%,rgba(99,102,241,0.3),transparent_48%),#060911]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <g fill="none" stroke="rgba(148,163,184,0.22)">
              <circle cx="300" cy="180" r="135" strokeDasharray="4 6" />
              <circle cx="300" cy="180" r="95" stroke="rgba(56,189,248,0.5)" strokeWidth="1.5" />
              <circle cx="300" cy="180" r="54" fill="rgba(56,189,248,0.14)" stroke="rgba(255,255,255,0.55)" />
            </g>
            <circle cx="300" cy="180" r="18" fill="#e0f2fe" />
            <circle cx="395" cy="180" r="5" fill="#38bdf8" />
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

      {preset === 'velvet-frame' && (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(244,114,182,0.3),transparent_52%),radial-gradient(circle_at_75%_75%,rgba(129,140,248,0.36),transparent_55%),#08070f]" />
          <svg
            viewBox="0 0 600 360"
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            <text
              x="50%"
              y="55%"
              textAnchor="middle"
              fill="rgba(255,255,255,0.12)"
              fontSize="118"
              fontWeight="800"
              letterSpacing="-4"
            >
              TYPE
            </text>
            <rect
              x="92"
              y="72"
              width="416"
              height="216"
              rx="18"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.5"
            />
            <line x1="92" y1="180" x2="508" y2="180" stroke="rgba(167,139,250,0.45)" strokeWidth="1" />
          </svg>
        </>
      )}

      {/* Subtle cinema vignette */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05060B]/75 via-transparent to-transparent" />
    </div>
  );
};
