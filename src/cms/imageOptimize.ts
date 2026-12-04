export interface OptimizedUploadImage {
  dataUrl: string;
  originalName: string;
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid image file'));
    img.src = src;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

/**
 * 上传前在浏览器端自动缩放并压缩为 WebP，显著降低轻量云服务器带宽与磁盘占用
 * 动图 GIF 直接透传避免丢失动画帧
 */
export async function optimizeImageForUpload(
  file: File,
  opts: { maxWidth?: number; quality?: number } = {},
): Promise<OptimizedUploadImage> {
  const maxWidth = opts.maxWidth ?? 1600;
  const quality = opts.quality ?? 0.84;

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  if (file.type === 'image/gif') {
    return {
      dataUrl: rawDataUrl,
      originalName: file.name,
      width: img.naturalWidth,
      height: img.naturalHeight,
      originalBytes: file.size,
      optimizedBytes: file.size,
    };
  }

  const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D unavailable');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  const optimizedBytes = estimateBase64Bytes(dataUrl);

  // 如果原图本身就是更小的 WebP/PNG 且没缩放，保留原图
  if (
    scale === 1 &&
    optimizedBytes >= file.size &&
    ['image/webp', 'image/png', 'image/jpeg'].includes(file.type)
  ) {
    return {
      dataUrl: rawDataUrl,
      originalName: file.name,
      width,
      height,
      originalBytes: file.size,
      optimizedBytes: file.size,
    };
  }

  const baseName = file.name.replace(/\.[^.]+$/, '');
  return {
    dataUrl,
    originalName: `${baseName}.webp`,
    width,
    height,
    originalBytes: file.size,
    optimizedBytes,
  };
}
