import type { ClothingCategory, ClothingColor, Season } from '../types/wardrobe';
import {
  classifyColor,
  deltaE,
  featuresFromImageSource,
  rgbToLab,
  type GarmentFeatures,
} from './garmentFeatures';
import { decodeImageFromFile, encodeCanvas } from './imageUtils';
import { loadTasksVision, type ImageSegmenter, type PoseLandmarker } from './mediapipeLoader';

/**
 * 從對鏡自拍／全身照中，純本機抓出上衣、褲裙與鞋子。
 *
 * 1. MediaPipe Pose 找出肩、髖、膝、踝、腳尖的位置
 * 2. MediaPipe 多類別人像分割（selfie_multiclass）標出「衣物」像素
 * 3. 依骨架位置與上下身顏色差異，把衣物像素切成上衣／褲裙／鞋子
 * 4. 去背、置中輸出成衣櫃卡片圖，並計算外觀特徵供重複比對
 */

const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const SEGMENTER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';

const WORK_MAX = 960;
const OUT_W = 640;
const OUT_H = 800;

// selfie_multiclass_256x256 category indices
const CLS_BODY_SKIN = 2;
const CLS_CLOTHES = 4;
const CLS_OTHERS = 5;

export interface DetectedGarment {
  category: ClothingCategory;
  color: ClothingColor;
  seasons: Season[];
  imageDataUrl: string;
  features: GarmentFeatures;
}

export interface PhotoDetectionResult {
  garments: DetectedGarment[];
  notes: string[];
}

interface Models {
  pose: PoseLandmarker;
  segmenter: ImageSegmenter;
}

let modelsPromise: Promise<Models> | null = null;

async function createModels(delegate: 'GPU' | 'CPU'): Promise<Models> {
  const { vision, fileset } = await loadTasksVision();
  const [pose, segmenter] = await Promise.all([
    vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
      runningMode: 'IMAGE',
      numPoses: 1,
    }),
    vision.ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: SEGMENTER_MODEL_URL, delegate },
      runningMode: 'IMAGE',
      outputCategoryMask: true,
      outputConfidenceMasks: false,
    }),
  ]);
  return { pose, segmenter };
}

export function loadOutfitModels(): Promise<Models> {
  if (!modelsPromise) {
    modelsPromise = createModels('GPU')
      .catch(() => createModels('CPU'))
      .catch((err) => {
        modelsPromise = null;
        throw new Error(
          `辨識模型載入失敗，請確認網路連線後再試一次（首次使用需下載約 10MB 模型）。${
            err instanceof Error ? `\n${err.message}` : ''
          }`
        );
      });
  }
  return modelsPromise;
}

interface Point {
  x: number;
  y: number;
  ok: boolean;
}

function avgY(points: Point[]): number | null {
  const ok = points.filter((p) => p.ok);
  if (ok.length === 0) return null;
  return ok.reduce((s, p) => s + p.y, 0) / ok.length;
}

/** Keep connected components of `mask` whose area ≥ ratio × largest (max `maxKeep`). Returns kept area. */
function keepMainComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  ratio: number,
  maxKeep: number
): number {
  const labels = new Int32Array(width * height);
  const queue = new Int32Array(width * height);
  const areas: number[] = [0];
  let next = 1;

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = next;
    let area = 0;
    while (head < tail) {
      const p = queue[head++];
      area += 1;
      const x = p % width;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        p >= width ? p - width : -1,
        p < mask.length - width ? p + width : -1,
      ];
      for (const q of neighbors) {
        if (q >= 0 && mask[q] && !labels[q]) {
          labels[q] = next;
          queue[tail++] = q;
        }
      }
    }
    areas.push(area);
    next += 1;
  }

  if (next === 1) return 0;
  const order = areas
    .map((a, i) => ({ a, i }))
    .slice(1)
    .sort((m, n) => n.a - m.a);
  const largest = order[0].a;
  const keep = new Set<number>();
  let kept = 0;
  for (const { a, i } of order) {
    if (keep.size >= maxKeep || a < largest * ratio) break;
    keep.add(i);
    kept += a;
  }
  for (let p = 0; p < mask.length; p += 1) {
    if (mask[p] && !keep.has(labels[p])) mask[p] = 0;
  }
  return kept;
}

function meanLab(
  data: Uint8ClampedArray,
  cls: Uint8Array,
  width: number,
  y0: number,
  y1: number,
  x0: number,
  x1: number
): [number, number, number] | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.floor(y1); y += 1) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, Math.floor(x1)); x += 1) {
      const p = y * width + x;
      if (cls[p] !== CLS_CLOTHES) continue;
      const i = p * 4;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
  }
  if (n < 60) return null;
  return rgbToLab(r / n, g / n, b / n);
}

async function renderGarment(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number
): Promise<{ dataUrl: string; features: GarmentFeatures } | null> {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const crop = new ImageData(bw, bh);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const sx = x + minX;
      const sy = y + minY;
      // 3x3 box feather on the mask edge
      let sum = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = sx + dx;
          const ny = sy + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && mask[ny * width + nx]) sum += 1;
        }
      }
      const si = (sy * width + sx) * 4;
      const di = (y * bw + x) * 4;
      crop.data[di] = data[si];
      crop.data[di + 1] = data[si + 1];
      crop.data[di + 2] = data[si + 2];
      crop.data[di + 3] = Math.round((sum / 9) * 255);
    }
  }

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = bw;
  cropCanvas.height = bh;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) return null;
  cropCtx.putImageData(crop, 0, 0);

  const features = featuresFromImageSource(cropCanvas, bw, bh);
  if (!features) return null;

  const out = document.createElement('canvas');
  out.width = OUT_W;
  out.height = OUT_H;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  const scale = Math.min((OUT_W * 0.84) / bw, (OUT_H * 0.84) / bh, 3);
  const dw = bw * scale;
  const dh = bh * scale;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(cropCanvas, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);

  const encoded = await encodeCanvas(out, true);
  return { dataUrl: encoded.dataUrl, features };
}

export async function detectGarmentsFromFile(file: File): Promise<PhotoDetectionResult> {
  const models = await loadOutfitModels();
  const decoded = await decodeImageFromFile(file);
  const scale = Math.min(1, WORK_MAX / Math.max(decoded.width, decoded.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(decoded.width * scale));
  canvas.height = Math.max(1, Math.round(decoded.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    decoded.cleanup();
    throw new Error('瀏覽器無法初始化圖片處理畫布。');
  }
  try {
    decoded.draw(ctx, canvas.width, canvas.height);
  } finally {
    decoded.cleanup();
  }

  const W = canvas.width;
  const H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H).data;

  // ---- Pose ----
  const poseResult = models.pose.detect(canvas);
  const landmarks = poseResult.landmarks?.[0];
  if (!landmarks || landmarks.length < 33) {
    throw new Error('照片中找不到人物。請用能看到肩膀到腳的全身照或對鏡自拍。');
  }
  const pt = (i: number): Point => {
    const lm = landmarks[i];
    const vis = lm.visibility ?? 1;
    return {
      x: lm.x * W,
      y: lm.y * H,
      ok: vis > 0.5 && lm.y > -0.02 && lm.y < 1.02 && lm.x > -0.02 && lm.x < 1.02,
    };
  };

  const shoulderY = avgY([pt(11), pt(12)]);
  if (shoulderY === null) {
    throw new Error('看不到肩膀位置，請確認上半身有完整入鏡。');
  }
  const hipY = avgY([pt(23), pt(24)]);
  const kneeY = avgY([pt(25), pt(26)]);
  const ankleY = avgY([pt(27), pt(28)]);
  const feet = [pt(29), pt(30), pt(31), pt(32), pt(27), pt(28)].filter((p) => p.ok);

  // ---- Segmentation ----
  const seg = models.segmenter.segment(canvas);
  const catMask = seg.categoryMask;
  if (!catMask) {
    seg.close();
    throw new Error('衣物分割失敗，請換一張照片再試。');
  }
  const mw = catMask.width;
  const mh = catMask.height;
  const raw = catMask.getAsUint8Array().slice();
  seg.close();

  const cls = new Uint8Array(W * H);
  let personArea = 0;
  for (let y = 0; y < H; y += 1) {
    const my = Math.min(mh - 1, Math.floor((y * mh) / H));
    for (let x = 0; x < W; x += 1) {
      const mx = Math.min(mw - 1, Math.floor((x * mw) / W));
      const c = raw[my * mw + mx];
      cls[y * W + x] = c;
      if (c !== 0) personArea += 1;
    }
  }
  if (personArea < W * H * 0.03) {
    throw new Error('人物在照片中太小，請拍近一點或裁切後再上傳。');
  }

  const notes: string[] = [];
  const torso = hipY !== null ? Math.max(20, hipY - shoulderY) : H * 0.25;
  const personTop = shoulderY - torso * 0.35;

  // ---- Shoe zone ----
  let shoeZone: { x0: number; x1: number; y0: number; y1: number } | null = null;
  if (ankleY !== null && feet.length >= 2) {
    const legSpan = kneeY !== null ? Math.max(10, ankleY - kneeY) : torso * 0.9;
    const footMaxY = Math.max(...feet.map((p) => p.y));
    shoeZone = {
      y0: ankleY - legSpan * 0.18,
      y1: Math.min(H, footMaxY + torso * 0.15),
      x0: Math.min(...feet.map((p) => p.x)) - torso * 0.22,
      x1: Math.max(...feet.map((p) => p.x)) + torso * 0.22,
    };
  } else {
    notes.push('沒拍到腳，略過鞋子');
  }
  const inShoeZone = (x: number, y: number) =>
    !!shoeZone && y >= shoeZone.y0 && y < shoeZone.y1 && x >= shoeZone.x0 && x < shoeZone.x1;

  // ---- Upper / lower split ----
  let split = H;
  let upperRef: [number, number, number] | null = null;
  let lowerRef: [number, number, number] | null = null;
  const hasLower = hipY !== null && (kneeY !== null || ankleY !== null);

  if (hipY !== null) {
    split = hipY - torso * 0.1;
    upperRef = meanLab(data, cls, W, shoulderY + torso * 0.15, shoulderY + torso * 0.6, 0, W);
    const lowerEnd = kneeY ?? hipY + torso * 0.7;
    lowerRef = meanLab(data, cls, W, hipY + torso * 0.25, lowerEnd, 0, W);

    if (upperRef && lowerRef && deltaE(upperRef, lowerRef) > 18) {
      const from = Math.max(0, Math.floor(hipY - torso * 0.45));
      const to = Math.min(H - 1, Math.floor(hipY + torso * 0.25));
      const fracs: number[] = [];
      for (let y = from; y <= to; y += 1) {
        let up = 0;
        let n = 0;
        for (let x = 0; x < W; x += 1) {
          const p = y * W + x;
          if (cls[p] !== CLS_CLOTHES) continue;
          const i = p * 4;
          const lab = rgbToLab(data[i], data[i + 1], data[i + 2]);
          if (deltaE(lab, upperRef) < deltaE(lab, lowerRef)) up += 1;
          n += 1;
        }
        fracs.push(n > 0 ? up / n : 0.5);
      }
      for (let k = 0; k < fracs.length; k += 1) {
        let s = 0;
        let c = 0;
        for (let j = Math.max(0, k - 3); j <= Math.min(fracs.length - 1, k + 3); j += 1) {
          s += fracs[j];
          c += 1;
        }
        if (s / c < 0.5) {
          split = from + k;
          break;
        }
      }
    }
  }
  const colorsDistinct = !!upperRef && !!lowerRef && deltaE(upperRef, lowerRef) > 18;
  const lowerEndY = shoeZone ? shoeZone.y0 : H;

  // ---- Build masks ----
  const topMask = new Uint8Array(W * H);
  const bottomMask = new Uint8Array(W * H);
  const shoeMask = new Uint8Array(W * H);
  let upperSkin = 0;
  let lowerSkin = 0;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = y * W + x;
      const c = cls[p];
      if (inShoeZone(x, y)) {
        if (c === CLS_CLOTHES || c === CLS_OTHERS) shoeMask[p] = 1;
        continue;
      }
      if (c === CLS_BODY_SKIN) {
        if (y >= shoulderY && y < split) upperSkin += 1;
        else if (y >= split && y < lowerEndY) lowerSkin += 1;
        continue;
      }
      if (c !== CLS_CLOTHES) continue;
      if (y >= personTop && y < split) {
        topMask[p] = 1;
      } else if (hasLower && y >= split && y < lowerEndY) {
        // Sleeves hanging beside the hips belong to the top, not the pants
        if (colorsDistinct) {
          const i = p * 4;
          const lab = rgbToLab(data[i], data[i + 1], data[i + 2]);
          if (deltaE(lab, upperRef!) + 6 < deltaE(lab, lowerRef!)) {
            topMask[p] = 1;
            continue;
          }
        }
        bottomMask[p] = 1;
      }
    }
  }

  const garments: DetectedGarment[] = [];
  const minArea = personArea * 0.03;

  const topArea = keepMainComponents(topMask, W, H, 0.2, 4);
  if (topArea >= minArea) {
    const rendered = await renderGarment(data, topMask, W, H);
    if (rendered) {
      const shortSleeve = upperSkin / (upperSkin + topArea) > 0.22;
      garments.push({
        category: 'top',
        color: classifyColor(rendered.features.dominantLab),
        seasons: shortSleeve ? ['spring', 'summer'] : ['spring', 'autumn', 'winter'],
        imageDataUrl: rendered.dataUrl,
        features: rendered.features,
      });
    }
  } else {
    notes.push('上衣區域太小，未擷取');
  }

  if (hasLower) {
    const bottomArea = keepMainComponents(bottomMask, W, H, 0.2, 3);
    if (bottomArea >= minArea) {
      const rendered = await renderGarment(data, bottomMask, W, H);
      if (rendered) {
        const shortLegs = lowerSkin / (lowerSkin + bottomArea) > 0.25;
        garments.push({
          category: 'bottom',
          color: classifyColor(rendered.features.dominantLab),
          seasons: shortLegs ? ['spring', 'summer'] : ['spring', 'autumn', 'winter'],
          imageDataUrl: rendered.dataUrl,
          features: rendered.features,
        });
      }
    } else {
      notes.push('褲裙區域太小，未擷取');
    }
  } else {
    notes.push('沒拍到下半身，略過褲裙');
  }

  if (shoeZone) {
    const shoeArea = keepMainComponents(shoeMask, W, H, 0.25, 2);
    if (shoeArea >= personArea * 0.004) {
      const rendered = await renderGarment(data, shoeMask, W, H);
      if (rendered) {
        garments.push({
          category: 'shoes',
          color: classifyColor(rendered.features.dominantLab),
          seasons: ['spring', 'summer', 'autumn', 'winter'],
          imageDataUrl: rendered.dataUrl,
          features: rendered.features,
        });
      }
    } else {
      notes.push('鞋子不夠清楚，未擷取');
    }
  }

  return { garments, notes };
}
