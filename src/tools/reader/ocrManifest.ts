/**
 * PP-OCRv4 轻量化模型清单（Apache-2.0 许可：PaddleOCR / RapidOCR）
 *
 * 所有下载源均已在开发阶段实测确认：
 * - 固定 commit / tag（禁止使用可变分支如 resolve/main）
 * - 每跳重定向均返回有效 CORS 头（Access-Control-Allow-Origin）
 * - 下载后逐字节校验 SHA-256，不一致则拒绝写入 CacheStorage 并自动切换下一源
 */

export interface OcrModelAsset {
  id: 'det' | 'rec' | 'dict';
  filename: string;
  /** 精确字节数 */
  bytes: number;
  /** 小写 hex SHA-256 */
  sha256: string;
  /** 优先查找同源 /ocr/<filename>（便于私有内网部署），再按顺序尝试以下已验证 CORS 源 */
  urls: string[];
}

/** CacheStorage 独立命名空间（不进入 sw.js 的 stoplesslab-pwa-* 缓存） */
export const OCR_CACHE_NAME = 'stopless-ocr-v1';

/** 固定 SWHL/RapidOCR 仓库提交哈希 */
export const RAPIDOCR_COMMIT = '1cfba2e90fc938db55889873735088de210cc173';

/** 同源打包的 onnxruntime-web@1.31.1 WASM 引擎精确体积（ort-wasm-simd-threaded.wasm） */
export const ORT_WASM_BYTES = 14_848_852;

export const OCR_MODEL_ASSETS: readonly OcrModelAsset[] = [
  {
    id: 'det',
    filename: 'ch_PP-OCRv4_det_infer.onnx',
    bytes: 4_745_517,
    sha256: 'd2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9',
    urls: [
      `https://huggingface.co/SWHL/RapidOCR/resolve/${RAPIDOCR_COMMIT}/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx`,
    ],
  },
  {
    id: 'rec',
    filename: 'ch_PP-OCRv4_rec_infer.onnx',
    bytes: 10_857_958,
    sha256: '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b',
    urls: [
      `https://huggingface.co/SWHL/RapidOCR/resolve/${RAPIDOCR_COMMIT}/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx`,
    ],
  },
  {
    id: 'dict',
    filename: 'ppocr_keys_v1.txt',
    bytes: 26_249,
    sha256: '28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7',
    urls: [
      'https://cdn.jsdelivr.net/gh/PaddlePaddle/PaddleOCR@v2.7.5/ppocr/utils/ppocr_keys_v1.txt',
      'https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/v2.7.5/ppocr/utils/ppocr_keys_v1.txt',
    ],
  },
] as const;

/** 模型总字节数（det + rec + dict ≈ 14.91 MB） */
export const OCR_MODELS_TOTAL_BYTES = OCR_MODEL_ASSETS.reduce((sum, a) => sum + a.bytes, 0);

/** 首次使用总下载量（模型 14.91 MB + 同源 WASM 引擎 14.16 MB ≈ 29.07 MB） */
export const OCR_FIRST_LOAD_TOTAL_BYTES = OCR_MODELS_TOTAL_BYTES + ORT_WASM_BYTES;

/** UI 提示展示用的整数 MB（如「约 29 MB」） */
export const OCR_FIRST_LOAD_MB = Math.round(OCR_FIRST_LOAD_TOTAL_BYTES / (1024 * 1024));

/** CacheStorage 内部规范缓存键（按版本号 + 文件名隔离） */
export function ocrCacheRequestUrl(filename: string): string {
  return `https://stopless-ocr.local/${RAPIDOCR_COMMIT.slice(0, 10)}/${filename}`;
}
