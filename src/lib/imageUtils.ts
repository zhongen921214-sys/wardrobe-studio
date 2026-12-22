import { createLightingProfileFromRGB, type LightingProfile } from './lightingProfile';

const MAX_DIMENSION = 800;
const TARGET_MAX_BYTES = 120 * 1024;
const BG_FILL_HEX = '#F8F7F4';

export interface CompressedImageResult {
  dataUrl: string;
  sizeKB: number;
  format: 'webp' | 'jpeg' | 'png';
}

export interface ImageProcessOptions {
  lightingProfile?: LightingProfile | null;
  removeBackground?: boolean;
  /** 18 = gentle, 32 = balanced, 50 = strong */
  bgTolerance?: number;
}

export interface DecodedImageSource {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

export async function decodeImageFromFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise<DecodedImageSource>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const isHeic =
        file.type.toLowerCase().includes('heic') ||
        file.type.toLowerCase().includes('heif') ||
        /\.(heic|heif)$/i.test(file.name);
      if (isHeic) {
        reject(
          new Error(
            '這張照片是 HEIC/HEIF 格式，目前的瀏覽器無法直接讀取。請先在手機相簿轉存為 JPG／PNG，或改用 iPhone Safari 開啟。'
          )
        );
        return;
      }
      reject(new Error('無法讀取這張圖片檔案，請確認格式為 JPG、PNG 或 WebP 後再試一次。'));
    };
    img.src = objectUrl;
  });
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入圖片進行處理，請重選照片試試看。'));
    img.src = dataUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('圖片轉換格式失敗，請再試一次。'));
      }
    };
    reader.onerror = () => reject(new Error('讀取壓縮後的圖片時發生錯誤。'));
    reader.readAsDataURL(blob);
  });
}

function applyLightingBalance(data: Uint8ClampedArray, profile: LightingProfile): void {
  const { rGain, gGain, bGain } = profile;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = Math.min(255, Math.max(0, Math.round(data[i] * rGain)));
    data[i + 1] = Math.min(255, Math.max(0, Math.round(data[i + 1] * gGain)));
    data[i + 2] = Math.min(255, Math.max(0, Math.round(data[i + 2] * bGain)));
  }
}

function sampleCornerBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number] {
  const patch = Math.max(4, Math.min(16, Math.floor(Math.min(width, height) * 0.04)));
  const corners = [
    [0, 0],
    [width - patch, 0],
    [0, height - patch],
    [width - patch, height - patch],
  ];

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (const [cx, cy] of corners) {
    for (let y = cy; y < Math.min(height, cy + patch); y += 1) {
      for (let x = cx; x < Math.min(width, cx + patch); x += 1) {
        const idx = (y * width + x) * 4;
        if (data[idx + 3] < 200) continue;
        sumR += data[idx];
        sumG += data[idx + 1];
        sumB += data[idx + 2];
        count += 1;
      }
    }
  }

  if (count === 0) return [248, 247, 244];
  return [sumR / count, sumG / count, sumB / count];
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // Weighted Euclidean distance closer to human perception
  return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
}

/**
 * Edge-connected flood-fill background removal for solid/light backgrounds.
 * Softly feathers adjacent edge pixels so garments look clean on the mannequin stage.
 */
function removeEdgeBackground(
  imageData: ImageData,
  tolerance = 32
): void {
  const { data, width, height } = imageData;
  const [bgR, bgG, bgB] = sampleCornerBackground(data, width, height);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const hardThreshold = Math.max(10, tolerance);
  const softThreshold = hardThreshold + 18;

  const pushIfMatch = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;

    const idx = p * 4;
    if (data[idx + 3] < 40) {
      queue[tail++] = p;
      return;
    }

    const d = colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB);
    if (d <= hardThreshold) {
      data[idx + 3] = 0;
      queue[tail++] = p;
    } else if (d <= softThreshold) {
      // Soft feather alpha for fringe pixels touching background
      const ratio = (d - hardThreshold) / (softThreshold - hardThreshold);
      data[idx + 3] = Math.round(data[idx + 3] * ratio * ratio);
    }
  };

  for (let x = 0; x < width; x += 1) {
    pushIfMatch(x, 0);
    pushIfMatch(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    pushIfMatch(0, y);
    pushIfMatch(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;

    pushIfMatch(x - 1, y);
    pushIfMatch(x + 1, y);
    pushIfMatch(x, y - 1);
    pushIfMatch(x, y + 1);
  }
}

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  preserveAlpha: boolean
): Promise<CompressedImageResult> {
  const webpProbe = await canvasToBlob(canvas, 'image/webp', 0.8);
  const supportsWebp = Boolean(webpProbe && webpProbe.type === 'image/webp');

  let format: 'webp' | 'jpeg' | 'png';
  let finalBlob: Blob | null = null;

  if (supportsWebp) {
    format = 'webp';
    finalBlob = webpProbe;
  } else if (preserveAlpha) {
    format = 'png';
    finalBlob = await canvasToBlob(canvas, 'image/png', 1);
  } else {
    format = 'jpeg';
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const tmp = document.createElement('canvas');
      tmp.width = canvas.width;
      tmp.height = canvas.height;
      const tCtx = tmp.getContext('2d');
      if (tCtx) {
        tCtx.fillStyle = BG_FILL_HEX;
        tCtx.fillRect(0, 0, tmp.width, tmp.height);
        tCtx.drawImage(canvas, 0, 0);
        finalBlob = await canvasToBlob(tmp, 'image/jpeg', 0.82);
      }
    }
    if (!finalBlob) {
      finalBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    }
  }

  const mimeType =
    format === 'webp' ? 'image/webp' : format === 'png' ? 'image/png' : 'image/jpeg';

  if (format !== 'png') {
    for (const q of [0.68, 0.56]) {
      if (finalBlob && finalBlob.size <= TARGET_MAX_BYTES) break;
      const nextBlob = await canvasToBlob(canvas, mimeType, q);
      if (nextBlob) finalBlob = nextBlob;
    }
  }

  if (!finalBlob) {
    throw new Error('圖片壓縮失敗，請換一張照片再試一次。');
  }

  const dataUrl = await blobToDataUrl(finalBlob);
  const sizeKB = Math.max(1, Math.round(finalBlob.size / 1024));
  return { dataUrl, sizeKB, format };
}

export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  if (!file) {
    throw new Error('沒有選擇圖片檔案。');
  }

  const isHeic =
    file.type.toLowerCase().includes('heic') ||
    file.type.toLowerCase().includes('heif') ||
    /\.(heic|heif)$/i.test(file.name);

  let decoded: DecodedImageSource;
  try {
    decoded = await decodeImageFromFile(file);
  } catch (err) {
    if (isHeic && err instanceof Error) {
      throw err;
    }
    throw err instanceof Error
      ? err
      : new Error('無法讀取這張圖片，請換一張 JPG、PNG 或 WebP 照片試試看。');
  }

  try {
    const srcWidth = decoded.width;
    const srcHeight = decoded.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('圖片尺寸異常，無法處理。');
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器無法初始化圖片處理畫布。');
    }

    ctx.clearRect(0, 0, targetWidth, targetHeight);
    decoded.draw(ctx, targetWidth, targetHeight);
    return await encodeCanvas(canvas, false);
  } finally {
    decoded.cleanup();
  }
}

export async function processImageDataUrl(
  sourceDataUrl: string,
  options: ImageProcessOptions
): Promise<CompressedImageResult> {
  const img = await loadImageFromDataUrl(sourceDataUrl);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('圖片尺寸異常，無法處理。');
  }

  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('瀏覽器無法初始化圖片處理畫布。');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (options.lightingProfile || options.removeBackground) {
    const imageData = ctx.getImageData(0, 0, width, height);
    if (options.lightingProfile) {
      applyLightingBalance(imageData.data, options.lightingProfile);
    }
    if (options.removeBackground) {
      removeEdgeBackground(imageData, options.bgTolerance ?? 32);
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return encodeCanvas(canvas, Boolean(options.removeBackground));
}

/**
 * Sample a 9x9 patch around normalized (0..1) coordinates on an image to calibrate white balance.
 */
export async function sampleWhitePointFromDataUrl(
  sourceDataUrl: string,
  normX: number,
  normY: number
): Promise<LightingProfile> {
  const img = await loadImageFromDataUrl(sourceDataUrl);
  const width = Math.min(400, img.naturalWidth || img.width || 400);
  const height = Math.min(400, img.naturalHeight || img.height || 400);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('瀏覽器無法讀取圖片色彩。');
  }

  ctx.drawImage(img, 0, 0, width, height);
  const cx = Math.min(width - 1, Math.max(0, Math.round(normX * width)));
  const cy = Math.min(height - 1, Math.max(0, Math.round(normY * height)));
  const radius = 4;

  const startX = Math.max(0, cx - radius);
  const startY = Math.max(0, cy - radius);
  const sampleW = Math.min(width - startX, radius * 2 + 1);
  const sampleH = Math.min(height - startY, radius * 2 + 1);

  const data = ctx.getImageData(startX, startY, sampleW, sampleH).data;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 120) continue;
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
    count += 1;
  }

  if (count === 0) {
    throw new Error('點擊的位置沒有足夠的影像資料，請改點白紙或牆面。');
  }

  return createLightingProfileFromRGB(sumR / count, sumG / count, sumB / count);
}
