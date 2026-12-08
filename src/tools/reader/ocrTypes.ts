/**
 * 本地看图划字（PP-OCRv4 Phase 1）公共数据结构与 Worker 消息协议
 * 注意：保持纯类型，不依赖首页模块，供 ImageEditorPane / ocrEngine / ocr.worker / 单元测试共享。
 */

export interface OcrRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 识别结果中的单个字符区间（原图水平坐标，单位：原图像素） */
export interface OcrCharSpan {
  ch: string;
  x0: number;
  x1: number;
  /**
   * 字符的纵向范围。识别结果里省略（等于所在行的上下边）；
   * 旋转 90°/270° 后再烘焙时，一行字变成竖排，每个字的上下范围各不相同，必须保留。
   */
  y0?: number;
  y1?: number;
}

/** 识别出的一行文字（保存在原图未变换坐标系中） */
export interface OcrLine {
  text: string;
  box: OcrRect;
  chars: OcrCharSpan[];
  score: number;
}

/** 换算到当前画布（旋转 / 翻转 / 裁剪后）的字符矩形 */
export interface CanvasOcrChar {
  ch: string;
  rect: OcrRect;
}

/** 换算到当前画布坐标的一行文字（供命中测试与 SVG 高亮绘制） */
export interface CanvasOcrLine {
  lineIdx: number;
  text: string;
  box: OcrRect;
  chars: CanvasOcrChar[];
}

export interface OcrResult {
  /** 原图尺寸（像素） */
  width: number;
  height: number;
  lines: OcrLine[];
  durationMs: number;
}

export interface OcrPos {
  lineIdx: number;
  /** 字符索引（0..chars.length-1） */
  charIdx: number;
}

export interface OcrSelection {
  anchor: OcrPos;
  focus: OcrPos;
}

export interface ImageGeoTransform {
  srcW: number;
  srcH: number;
  crop: OcrRect | null;
  flipX: boolean;
  flipY: boolean;
  /** 顺时针旋转角度：0 / 90 / 180 / 270 */
  rotation: number;
}

export type OcrStage =
  | 'idle'
  | 'needs-consent'
  | 'downloading'
  | 'initializing'
  | 'recognizing'
  | 'ready'
  | 'error';

export interface OcrState {
  stage: OcrStage;
  /** 0..100 下载进度 */
  progress: number;
  /** 模型文件是否已缓存到 CacheStorage */
  modelsCached: boolean;
  result: OcrResult | null;
  error: string | null;
}

// ---------------------------------------------------------------------------
// Worker 消息协议
// ---------------------------------------------------------------------------

export type OcrWorkerRequest =
  | { type: 'checkCache'; id: number }
  | { type: 'clearCache'; id: number }
  | { type: 'warmup'; id: number; allowDownload: boolean }
  | {
      type: 'recognize';
      id: number;
      allowDownload: boolean;
      width: number;
      height: number;
      /** 原图 RGBA 像素（Transferable ArrayBuffer） */
      rgba: ArrayBuffer;
    };

export type OcrWorkerResponse =
  | { type: 'cacheStatus'; id: number; cached: boolean }
  | { type: 'cacheCleared'; id: number }
  | { type: 'progress'; id: number; stage: 'downloading' | 'initializing' | 'recognizing'; pct: number; file?: string }
  | { type: 'warmedUp'; id: number }
  | { type: 'result'; id: number; result: OcrResult }
  | { type: 'error'; id: number; code: 'NEEDS_DOWNLOAD' | 'DOWNLOAD_FAILED' | 'INFERENCE_FAILED' | 'SUPERSEDED'; message: string };
