export type HeroModelId = 'mobius' | 'liquid' | 'singularity' | 'gyroscope' | 'prism';

export interface HeroModelOption {
  id: HeroModelId;
  label: string;
  enLabel: string;
  desc: string;
  enDesc: string;
}

export const HERO_MODELS: HeroModelOption[] = [
  {
    id: 'mobius',
    label: '无限莫比乌斯',
    enLabel: 'Stopless Möbius',
    desc: '源自无限实验室标志的斜置立体莫比乌斯光学玻璃丝带 + 永动穿梭流光脊线',
    enDesc: 'Signature sculpted optical-glass Möbius infinity ribbon with perpetual luminous pulse',
  },
  {
    id: 'singularity',
    label: '引力黑洞',
    enLabel: 'Gravity Lens',
    desc: '高折射率引力透镜奇点 + 半透明流光吸积盘与星尘漩涡',
    enDesc: 'Raymarched gravitational lensing singularity with luminous accretion disk & orbital stardust',
  },
  {
    id: 'liquid',
    label: '液态水晶',
    enLabel: 'Liquid Glass',
    desc: '实时呼吸变形的液态光学玻璃，像水银透镜般扭曲折射背后 STOPLESSLAB 字样',
    enDesc: 'Real-time GPU morphing optical liquid crystal refracting STOPLESSLAB with RGB dispersion',
  },
  {
    id: 'gyroscope',
    label: '水晶星环',
    enLabel: 'Crystal Gyro',
    desc: '三层半透明刻度水晶星环 + 中心折面折射钻石核心',
    enDesc: 'Three precision-beveled translucent crystal gimbal rings orbiting a faceted diamond core',
  },
  {
    id: 'prism',
    label: '神经棱镜',
    enLabel: 'Neural Prism',
    desc: '折面折射黑曜石棱镜 + 发光测地线神经网络与浮游晶簇',
    enDesc: 'Layered refractive crystal prism inside a pulsing geodesic neural filament constellation',
  },
];
