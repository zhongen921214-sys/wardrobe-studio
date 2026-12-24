import { COLOR_HEX_MAP } from '../constants/wardrobe';
import type { ClothingCategory, ClothingColor, ClothingItem } from '../types/wardrobe';

/**
 * 輕量的本機衣物外觀特徵，用來判斷「這件是不是衣櫃裡已經有的那件」。
 * 全部在瀏覽器內計算，不需要任何雲端服務。
 */
export interface GarmentFeatures {
  /** 正規化的色彩直方圖（無彩色 5 格 + 色相 12 × 彩度 2 × 明度 2 = 53 格） */
  hist: Float32Array;
  /** 主色（Lab） */
  dominantLab: [number, number, number];
  /** 紋理強度 0..1（素色低、條紋/印花高） */
  texture: number;
}

const ACHROMATIC_BINS = 5;
const HIST_BINS = ACHROMATIC_BINS + 12 * 2 * 2;
const FEATURE_SIZE = 128;

export const DUPLICATE_THRESHOLD = 0.8;

type Lab = [number, number, number];

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047;
  const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722;
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: Lab, b: Lab): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

function colorBin(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const v = max / 255;
  const s = max === 0 ? 0 : (max - min) / max;
  if (s < 0.18 || v < 0.16) {
    return Math.min(ACHROMATIC_BINS - 1, Math.floor(v * ACHROMATIC_BINS));
  }
  let h: number;
  const d = max - min;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const hb = Math.floor(h / 30) % 12;
  const sb = s < 0.5 ? 0 : 1;
  const vb = v < 0.55 ? 0 : 1;
  return ACHROMATIC_BINS + hb * 4 + sb * 2 + vb;
}

/**
 * Compute features from RGBA pixels. `weightAt` returns 0..1 for how much a pixel belongs to the garment.
 */
export function computeFeatures(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  weightAt: (idx: number) => number
): GarmentFeatures | null {
  const hist = new Float32Array(HIST_BINS);
  const binSums = new Float64Array(HIST_BINS * 3);
  let total = 0;
  let gradSum = 0;
  let gradCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      const w = weightAt(p);
      if (w < 0.5) continue;
      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const bin = colorBin(r, g, b);
      hist[bin] += 1;
      binSums[bin * 3] += r;
      binSums[bin * 3 + 1] += g;
      binSums[bin * 3 + 2] += b;
      total += 1;

      if (x + 1 < width && y + 1 < height && weightAt(p + 1) >= 0.5 && weightAt(p + width) >= 0.5) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const ir = i + 4;
        const id = i + width * 4;
        const grayR = 0.299 * data[ir] + 0.587 * data[ir + 1] + 0.114 * data[ir + 2];
        const grayD = 0.299 * data[id] + 0.587 * data[id + 1] + 0.114 * data[id + 2];
        gradSum += Math.abs(gray - grayR) + Math.abs(gray - grayD);
        gradCount += 1;
      }
    }
  }

  if (total < 40) return null;

  let bestBin = 0;
  for (let k = 0; k < HIST_BINS; k += 1) {
    if (hist[k] > hist[bestBin]) bestBin = k;
  }
  const n = hist[bestBin];
  const dominantLab = rgbToLab(
    binSums[bestBin * 3] / n,
    binSums[bestBin * 3 + 1] / n,
    binSums[bestBin * 3 + 2] / n
  );

  for (let k = 0; k < HIST_BINS; k += 1) hist[k] /= total;

  const texture = gradCount > 0 ? Math.min(1, (gradSum / gradCount / 255) * 4) : 0;
  return { hist, dominantLab, texture };
}

function drawToFeatureCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number
): { data: Uint8ClampedArray; width: number; height: number } | null {
  const scale = Math.min(1, FEATURE_SIZE / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/**
 * Features from an image whose garment is defined by alpha (cut-out). If the image has no
 * meaningful transparency (a regular photo), fall back to the centre region of the frame.
 */
export function featuresFromImageSource(
  source: CanvasImageSource,
  srcW: number,
  srcH: number
): GarmentFeatures | null {
  const drawn = drawToFeatureCanvas(source, srcW, srcH);
  if (!drawn) return null;
  const { data, width, height } = drawn;

  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 128) transparent += 1;
  }
  const hasAlphaCutout = transparent / (width * height) > 0.03;

  if (hasAlphaCutout) {
    return computeFeatures(data, width, height, (p) => data[p * 4 + 3] / 255);
  }

  const x0 = width * 0.2;
  const x1 = width * 0.8;
  const y0 = height * 0.15;
  const y1 = height * 0.85;
  return computeFeatures(data, width, height, (p) => {
    const x = p % width;
    const y = (p - x) / width;
    return x >= x0 && x < x1 && y >= y0 && y < y1 ? 1 : 0;
  });
}

const itemFeatureCache = new Map<string, Promise<GarmentFeatures | null>>();

export function getItemFeatures(item: ClothingItem): Promise<GarmentFeatures | null> {
  const key = `${item.id}:${item.updatedAt}`;
  const cached = itemFeatureCache.get(key);
  if (cached) return cached;

  const promise = new Promise<GarmentFeatures | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(
          featuresFromImageSource(img, img.naturalWidth || img.width || 300, img.naturalHeight || img.height || 300)
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = item.imageDataUrl;
  });
  itemFeatureCache.set(key, promise);
  return promise;
}

export function featureSimilarity(a: GarmentFeatures, b: GarmentFeatures): number {
  let inter = 0;
  for (let k = 0; k < HIST_BINS; k += 1) inter += Math.min(a.hist[k], b.hist[k]);
  const colorSim = Math.max(0, 1 - deltaE(a.dominantLab, b.dominantLab) / 35);
  const texSim = 1 - Math.min(1, Math.abs(a.texture - b.texture) / 0.25);
  return 0.55 * inter + 0.3 * colorSim + 0.15 * texSim;
}

/** 本機辨識分不太出上衣與外套，所以比對時視為同一組。 */
export function categoryGroup(category: ClothingCategory): string {
  return category === 'outerwear' ? 'top' : category;
}

const PALETTE: { color: ClothingColor; lab: Lab }[] = (
  Object.keys(COLOR_HEX_MAP) as ClothingColor[]
)
  .filter((c) => c !== 'other')
  .map((color) => {
    const hex = COLOR_HEX_MAP[color];
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return { color, lab: rgbToLab(r, g, b) };
  });

export function classifyColor(lab: Lab): ClothingColor {
  let best: ClothingColor = 'other';
  let bestDist = Infinity;
  for (const entry of PALETTE) {
    const d = deltaE(lab, entry.lab);
    if (d < bestDist) {
      bestDist = d;
      best = entry.color;
    }
  }
  return bestDist > 45 ? 'other' : best;
}
