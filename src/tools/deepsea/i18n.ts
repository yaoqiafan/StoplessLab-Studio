/**
 * ASCII 深海生态中英双语映射、物种清单与生态预设
 * Based on ascii-deepsea (MIT License © 2026 Alex Lou / drewdi)
 */
import type { Kind } from './creatures';

export type OceanLocale = 'zh' | 'en';
export type OceanPhase = 'day' | 'dusk' | 'night' | 'dawn';
export type OceanTimeMode = 'auto' | OceanPhase;

export interface CreatureMeta {
  kind: Kind;
  emoji: string;
  nameZh: string;
  nameEn: string;
  zone: 'pelagic' | 'midwater' | 'seabed';
  defaultCount: number;
  maxCount: number;
  /** 只在大海模式出现（水缸保持原来的 16 种） */
  oceanOnly?: boolean;
}

export const CREATURE_CATALOG: readonly CreatureMeta[] = [
  { kind: 'sperm', emoji: '🐋', nameZh: '抹香鲸', nameEn: 'Sperm whale', zone: 'pelagic', defaultCount: 1, maxCount: 6 },
  { kind: 'humpback', emoji: '🐳', nameZh: '座头鲸', nameEn: 'Humpback whale', zone: 'pelagic', defaultCount: 1, maxCount: 6 },
  { kind: 'orca', emoji: '🖤', nameZh: '虎鲸', nameEn: 'Orca', zone: 'pelagic', defaultCount: 3, maxCount: 10 },
  { kind: 'dolphin', emoji: '🐬', nameZh: '宽吻海豚', nameEn: 'Bottlenose dolphin', zone: 'pelagic', defaultCount: 4, maxCount: 12 },
  { kind: 'white', emoji: '🦈', nameZh: '大白鲨', nameEn: 'Great white shark', zone: 'pelagic', defaultCount: 1, maxCount: 8 },
  { kind: 'hammer', emoji: '🔨', nameZh: '双髻鲨', nameEn: 'Hammerhead shark', zone: 'pelagic', defaultCount: 2, maxCount: 10 },
  { kind: 'sword', emoji: '🗡️', nameZh: '剑鱼', nameEn: 'Swordfish', zone: 'midwater', defaultCount: 1, maxCount: 8 },
  { kind: 'manta', emoji: '🪽', nameZh: '蝠鲼', nameEn: 'Manta ray', zone: 'midwater', defaultCount: 1, maxCount: 8 },
  { kind: 'turtle', emoji: '🐢', nameZh: '海龟', nameEn: 'Sea turtle', zone: 'midwater', defaultCount: 1, maxCount: 10 },
  { kind: 'squid', emoji: '🦑', nameZh: '大王乌贼', nameEn: 'Giant squid', zone: 'midwater', defaultCount: 1, maxCount: 8 },
  { kind: 'jelly', emoji: '🪼', nameZh: '海月水母', nameEn: 'Moon jellyfish', zone: 'midwater', defaultCount: 6, maxCount: 20 },
  { kind: 'angler', emoji: '🎣', nameZh: '鮟鱇鱼', nameEn: 'Anglerfish', zone: 'seabed', defaultCount: 1, maxCount: 8 },
  { kind: 'octopus', emoji: '🐙', nameZh: '章鱼', nameEn: 'Octopus', zone: 'seabed', defaultCount: 1, maxCount: 8 },
  { kind: 'moray', emoji: '🐍', nameZh: '海鳗', nameEn: 'Moray eel', zone: 'seabed', defaultCount: 1, maxCount: 8 },
  { kind: 'seahorse', emoji: '🌿', nameZh: '海马', nameEn: 'Seahorse', zone: 'seabed', defaultCount: 2, maxCount: 16 },
  { kind: 'crab', emoji: '🦀', nameZh: '螃蟹', nameEn: 'Crab', zone: 'seabed', defaultCount: 3, maxCount: 16 },
  { kind: 'puffer', emoji: '🐡', nameZh: '河豚', nameEn: 'Pufferfish', zone: 'midwater', defaultCount: 1, maxCount: 12, oceanOnly: true },
  { kind: 'nautilus', emoji: '🐚', nameZh: '鹦鹉螺', nameEn: 'Chambered nautilus', zone: 'midwater', defaultCount: 1, maxCount: 10, oceanOnly: true },
  { kind: 'lobster', emoji: '🦞', nameZh: '龙虾', nameEn: 'Spiny lobster', zone: 'seabed', defaultCount: 1, maxCount: 10, oceanOnly: true },
  { kind: 'starfish', emoji: '⭐', nameZh: '海星', nameEn: 'Starfish', zone: 'seabed', defaultCount: 2, maxCount: 16, oceanOnly: true },
  { kind: 'stingray', emoji: '🫓', nameZh: '魟鱼', nameEn: 'Stingray', zone: 'seabed', defaultCount: 1, maxCount: 10, oceanOnly: true },
];

export type SpeciesCounts = Record<Kind, number>;

export const DEFAULT_SPECIES_COUNTS: SpeciesCounts = Object.fromEntries(
  CREATURE_CATALOG.map((c) => [c.kind, c.defaultCount]),
) as SpeciesCounts;

export function buildPresetCounts(only?: readonly Kind[]): SpeciesCounts {
  if (!only) return { ...DEFAULT_SPECIES_COUNTS };
  const allow = new Set<Kind>(only);
  return Object.fromEntries(
    CREATURE_CATALOG.map((c) => [c.kind, allow.has(c.kind) ? c.defaultCount : 0]),
  ) as SpeciesCounts;
}

export interface OceanPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  /** undefined 表示完整 20 物种；否则为指定大型生物列表（鱼群始终游动） */
  only?: Kind[];
  suggestedTime?: OceanTimeMode;
}

export const OCEAN_PRESETS: readonly OceanPreset[] = [
  {
    id: 'full',
    labelZh: '完整深海',
    labelEn: 'Full Ocean',
    descZh: '全部 20 种海洋生物完整生态链',
    descEn: 'All 20 marine species & food web',
    only: undefined,
  },
  {
    id: 'biolum',
    labelZh: '静谧发光缸',
    labelEn: 'Bioluminescent',
    descZh: '水母、鮟鱇鱼、章鱼、海马与荧光鱼群，适合专注解压',
    descEn: 'Jellyfish, anglerfish, octopus, seahorse & glowing schools',
    only: ['jelly', 'angler', 'octopus', 'seahorse', 'crab'],
    suggestedTime: 'night',
  },
  {
    id: 'cetaceans',
    labelZh: '鲸豚舰队',
    labelEn: 'Whales & Dolphins',
    descZh: '抹香鲸声呐猎大王乌贼、座头鲸气泡网与追鼠标海豚',
    descEn: 'Sperm & humpback whales, orcas, dolphins & giant squid',
    only: ['sperm', 'humpback', 'orca', 'dolphin', 'squid'],
  },
  {
    id: 'predators',
    labelZh: '远洋猎手',
    labelEn: 'Apex Predators',
    descZh: '虎鲸、大白鲨、双髻鲨、剑鱼、翻滚蝠鲼与海龟',
    descEn: 'Orcas, great white, hammerhead, swordfish, manta & turtle',
    only: ['orca', 'white', 'hammer', 'sword', 'manta', 'turtle'],
  },
  {
    id: 'seabed',
    labelZh: '海底奇观',
    labelEn: 'Seabed Life',
    descZh: '章鱼伪装喷墨、海鳗伏击、鮟鱇鱼诱饵、海马共舞与螃蟹',
    descEn: 'Octopus, moray eel, anglerfish, seahorse dance & crabs',
    only: ['octopus', 'moray', 'angler', 'seahorse', 'crab', 'jelly', 'turtle'],
  },
];

const CREATURE_NAME_ZH: Record<string, string> = {
  'Sperm whale': '抹香鲸',
  'Humpback whale': '座头鲸',
  Orca: '虎鲸',
  'Bottlenose dolphin': '宽吻海豚',
  'Great white shark': '大白鲨',
  'Hammerhead shark': '双髻鲨',
  Swordfish: '剑鱼',
  'Manta ray': '蝠鲼',
  'Sea turtle': '海龟',
  'Giant squid': '大王乌贼',
  Octopus: '章鱼',
  'Moon jellyfish': '海月水母',
  'Moray eel': '海鳗',
  Anglerfish: '鮟鱇鱼',
  Seahorse: '海马',
  Crab: '螃蟹',
  Pufferfish: '河豚',
  'Chambered nautilus': '鹦鹉螺',
  'Spiny lobster': '龙虾',
  Starfish: '海星',
  Stingray: '魟鱼',
  Sardine: '沙丁鱼',
  Anchovy: '凤尾鱼',
  Lanternfish: '灯笼鱼',
  Krill: '磷虾',
};

const STATE_ZH: Record<string, string> = {
  // 鲸豚
  cruising: '深海巡游',
  'diving to hunt squid': '声呐下潜猎捕大王乌贼',
  'surfacing to breathe': '上浮换气',
  'breathing at the surface': '在水面换气喷气',
  'leaping out of the water': '跃出水面',
  'drift-sleeping upright': '垂直悬停小憩',
  singing: '鲸歌低吟',
  'diving under a school': '潜入鱼群下方',
  'blowing a bubble net': '吐出螺旋气泡网围猎',
  'lunge feeding': '冲刺张口吞食鱼群',
  'traveling as a pod': '家族编队巡游',
  'carousel herding': '旋转围栏驱赶鱼群',
  'carousel feeding': '协同围猎捕食',
  'tail-slapping the bait ball': '甩尾拍晕饵球鱼群',
  'porpoising along': '结伴跃水前行',
  'playing with you (curious)': '好奇地追逐你的鼠标嬉戏',
  'bow-riding the whale': '乘鲸首浪滑行',
  'herding fish to hunt': '协力围赶鱼群',
  // 鲨鱼与远洋鱼类
  patrolling: '巡航搜寻猎物',
  'fleeing orcas!': '发现虎鲸，紧急避逃！',
  'stalking from below': '潜伏鱼群下方伺机突袭',
  'ambush strike from below': '自下而上高速伏击',
  schooling: '成群编队游动',
  'scanning the seabed (electroreception)': '电感受器贴底扫描沙床',
  'resting in the deep by day': '白天潜伏深水休憩',
  'feeding near the surface at night': '夜间上浮浅层觅食',
  'slashing through a school': '长吻突刺劈散鱼群',
  'circling back for stunned fish': '折返吞食震晕的小鱼',
  gliding: '舒展双翼滑翔',
  'somersault feeding on krill': '在磷虾群中后空翻滤食',
  // 海龟、头足类与水母
  'diving back down': '换气后潜回深海',
  'hunting jellyfish': '追踪猎捕水母',
  'munching a jellyfish': '大口啃食水母',
  'lurking in the deep': '潜伏幽暗深渊',
  'hunting (arms first)': '伸展触腕潜近突袭',
  'jetting away, inked': '喷墨掩护喷射逃离',
  crawling: '触手贴底爬行',
  'foraging with its arms': '伸腕探石缝觅食',
  camouflaged: '体色伪装融入海底',
  'stalking a crab': '悄悄潜近螃蟹',
  'eating a crab': '捕食螃蟹',
  'jetting away (ink!)': '遇险喷墨急速喷射！',
  'settling back down': '缓缓落回海床',
  'pulsing its bell': '伞盖律动推进',
  'drifting with the current': '随洋流轻盈漂浮',
  // 海底生物
  'peeking out (gaping to breathe)': '洞口探头张口呼吸',
  'lunging at a fish!': '出洞猛扑小鱼！',
  'pulling back into its den': '缩回岩洞潜伏',
  'luring with its glowing esca': '悬停亮起发光钓饵诱敌',
  digesting: '饱餐静卧消化',
  'tail anchored to kelp': '卷尾勾住海藻随波摇曳',
  'swimming to another kelp': '慢悠悠游向另一株海藻',
  'courtship dance': '双双同步求偶共舞',
  'scuttling sideways': '横行沙床巡逻',
  'picking at the sand': '钳子翻拣细沙觅食',
  'scavenging food scraps': '捡食沉落的碎屑残渣',
  'fleeing the octopus!': '躲避章鱼追捕！',
  // 大海模式新增生物
  'drifting over the reef': '在礁石上方慢悠悠漂游',
  'puffed up!': '受惊鼓成刺球！',
  'creeping over the seabed': '用管足在海床上缓缓挪动',
  resting: '静静趴着休息',
  'feeding on scraps': '趴在碎屑上慢慢进食',
  'walking the rocky shelf': '在岩礁陆架上踱步',
  'probing with its antennae': '挥动长触角探路',
  'tail-flipping backwards!': '猛甩尾巴向后弹射逃跑！',
  'hovering on the deep slope': '白天悬停在深海斜坡',
  'rising to feed at night': '夜里调节浮力上浮觅食',
  'buried in the sand': '埋在沙里只露出眼睛',
  'gliding over the sand': '贴着沙底扇动胸鳍滑行',
  'gliding away': '受惊扬起沙子滑走',
  'settling into the sand': '落下钻进沙里',
  // 鱼群通用
  fleeing: '受惊四散逃离',
  'migrating with the light': '随昼夜光线垂直迁徙',
};

const PHASE_LABEL: Record<OceanPhase, { zh: string; en: string }> = {
  day: { zh: '白昼', en: 'day' },
  dusk: { zh: '黄昏', en: 'dusk' },
  night: { zh: '深夜', en: 'night' },
  dawn: { zh: '黎明', en: 'dawn' },
};

export function translatePhase(phase: OceanPhase, locale: OceanLocale): string {
  return PHASE_LABEL[phase][locale];
}

export function translateAnimalName(englishName: string, locale: OceanLocale): string {
  if (locale === 'en') return englishName;
  return CREATURE_NAME_ZH[englishName] ?? englishName;
}

export function translateBehaviorState(englishState: string, locale: OceanLocale): string {
  if (locale === 'en') return englishState;
  return STATE_ZH[englishState] ?? englishState;
}
