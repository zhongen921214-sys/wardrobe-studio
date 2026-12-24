import {
  clearAllImageCaches,
  getCachedRawPixels,
  makeSourceKey,
  preloadImageUrl,
  setCachedRawPixels,
} from './imageCache';
import {
  applyLightingLUT,
  removeEdgeBackgroundFast,
  sampleWhitePointFromPixels,
} from './imagePixels';
import type { BgWorkerRequest, BgWorkerResponse } from './bgRemovalWorker';
import { createLightingProfileFromRGB, type LightingProfile } from './lightingProfile';

const MAX_DIMENSION = 800;
const DEFAULT_THUMB_DIMENSION = 320;
const TARGET_MAX_BYTES = 120 * 1024;
const THUMB_MAX_BYTES = 24 * 1024;
const BG_FILL_HEX = '#F8F7F4';

export interface CompressedImageResult {
  dataUrl: string;
  sizeKB: number;
  format: 'webp' | 'jpeg' | 'png';
  thumbDataUrl?: string;
  width?: number;
  height?: number;
}

export interface ImageProcessOptions {
  lightingProfile?: LightingProfile | null;
  removeBackground?: boolean;
  /** 18 = 輕微, 32 = 標準, 50 = 強 */
  bgTolerance?: number;
  /** 自訂最大邊長（預覽時可傳入較小尺寸以換取即時反應） */
  maxDimension?: number;
  /** 是否同時產生清單用縮圖（預設 320px） */
  generateThumb?: boolean;
  /** 縮圖最大邊長（預設 320px） */
  thumbDimension?: number;
  /** 取消信號（快速連點切換選項時避免舊結果覆蓋） */
  signal?: AbortSignal;
}

export interface WhitePointSampleDetailed {
  profile: LightingProfile;
  warning?: string;
}

export interface DecodedImageSource {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

function toImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageData {
  if (data.buffer instanceof ArrayBuffer) {
    return new ImageData(
      new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
      width,
      height
    );
  }
  const copy = new Uint8ClampedArray(data.length);
  copy.set(data);
  return new ImageData(copy, width, height);
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('已取消圖片處理', 'AbortError');
  }
  const err = new Error('已取消圖片處理');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function isHeicFile(file: File): boolean {
  const type = file.type.toLowerCase();
  return type.includes('heic') || type.includes('heif') || /\.(heic|heif)$/i.test(file.name);
}

// ---------- 可重用畫布與 WebP 支援偵測快取 ----------

let webpSupportPromise: Promise<boolean> | null = null;
let scratchWorkCanvas: HTMLCanvasElement | null = null;
let scratchJpegBgCanvas: HTMLCanvasElement | null = null;
let scratchThumbCanvas: HTMLCanvasElement | null = null;

function getWorkCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  if (!scratchWorkCanvas) {
    scratchWorkCanvas = document.createElement('canvas');
  }
  scratchWorkCanvas.width = width;
  scratchWorkCanvas.height = height;
  const ctx = scratchWorkCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('瀏覽器無法初始化圖片處理畫布。');
  }
  return [scratchWorkCanvas, ctx];
}

function getJpegBgCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  if (!scratchJpegBgCanvas) {
    scratchJpegBgCanvas = document.createElement('canvas');
  }
  scratchJpegBgCanvas.width = width;
  scratchJpegBgCanvas.height = height;
  const ctx = scratchJpegBgCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('瀏覽器無法初始化 JPEG 背景填色畫布。');
  }
  return [scratchJpegBgCanvas, ctx];
}

function getThumbCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  if (!scratchThumbCanvas) {
    scratchThumbCanvas = document.createElement('canvas');
  }
  scratchThumbCanvas.width = width;
  scratchThumbCanvas.height = height;
  const ctx = scratchThumbCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('瀏覽器無法初始化縮圖畫布。');
  }
  return [scratchThumbCanvas, ctx];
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

function detectWebpSupport(): Promise<boolean> {
  if (webpSupportPromise) return webpSupportPromise;
  webpSupportPromise = new Promise<boolean>((resolve) => {
    try {
      const probe = document.createElement('canvas');
      probe.width = 2;
      probe.height = 2;
      probe.toBlob(
        (blob) => {
          resolve(Boolean(blob && blob.type === 'image/webp'));
        },
        'image/webp',
        0.8
      );
    } catch {
      resolve(false);
    }
  });
  return webpSupportPromise;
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

// ---------- Web Worker 像素管線（零主執行緒阻塞 + 自動降級） ----------

interface PendingJob {
  resolve: (data: Uint8ClampedArray) => void;
  reject: (err: Error) => void;
}

let bgWorker: Worker | null = null;
let bgWorkerDisabled = false;
let nextJobId = 1;
const pendingJobs = new Map<number, PendingJob>();

function disableWorkerAndRejectPending(reason: string): void {
  bgWorkerDisabled = true;
  if (bgWorker) {
    try {
      bgWorker.terminate();
    } catch {
      // 忽略 terminate 錯誤
    }
    bgWorker = null;
  }
  const err = new Error(reason);
  for (const job of pendingJobs.values()) {
    job.reject(err);
  }
  pendingJobs.clear();
}

function getOrCreateBgWorker(): Worker | null {
  if (bgWorkerDisabled || typeof Worker === 'undefined') return null;
  if (bgWorker) return bgWorker;

  try {
    const worker = new Worker(new URL('./bgRemovalWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (ev: MessageEvent<BgWorkerResponse>) => {
      const msg = ev.data;
      const pending = pendingJobs.get(msg.jobId);
      if (!pending) return;
      pendingJobs.delete(msg.jobId);
      if (msg.ok && msg.buffer) {
        pending.resolve(new Uint8ClampedArray(msg.buffer));
      } else {
        pending.reject(new Error(msg.error || '背景處理失敗'));
      }
    };
    worker.onerror = () => {
      disableWorkerAndRejectPending('Worker 發生錯誤，已切換至內建處理模式');
    };
    bgWorker = worker;
    return worker;
  } catch {
    bgWorkerDisabled = true;
    return null;
  }
}

async function runPixelOpsOffThread(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options: ImageProcessOptions
): Promise<Uint8ClampedArray> {
  throwIfAborted(options.signal);
  const worker = getOrCreateBgWorker();
  const needLight = Boolean(options.lightingProfile);
  const needBg = Boolean(options.removeBackground);
  if (!needLight && !needBg) return pixels;

  if (worker) {
    // 複製獨立 buffer 供 Transferable 零拷貝傳輸，確保快取原始像素不被清空
    const transferCopy = pixels.slice();
    const jobId = nextJobId++;
    try {
      const result = await new Promise<Uint8ClampedArray>((resolve, reject) => {
        const signal = options.signal;
        const onAbort = () => {
          pendingJobs.delete(jobId);
          reject(createAbortError());
        };
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        pendingJobs.set(jobId, {
          resolve: (res) => {
            signal?.removeEventListener('abort', onAbort);
            resolve(res);
          },
          reject: (err) => {
            signal?.removeEventListener('abort', onAbort);
            reject(err);
          },
        });

        const payload: BgWorkerRequest = {
          jobId,
          buffer: transferCopy.buffer,
          width,
          height,
          lightingProfile: options.lightingProfile
            ? {
                rGain: options.lightingProfile.rGain,
                gGain: options.lightingProfile.gGain,
                bGain: options.lightingProfile.bGain,
              }
            : null,
          removeBackground: needBg,
          bgTolerance: options.bgTolerance ?? 32,
        };
        worker.postMessage(payload, [transferCopy.buffer]);
      });
      throwIfAborted(options.signal);
      return result;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      // 若 Worker 異常（例如受限 WebView），自動平滑降級至主執行緒快速演算法
    }
  }

  throwIfAborted(options.signal);
  const out = pixels.slice();
  if (options.lightingProfile) {
    applyLightingLUT(out, options.lightingProfile);
  }
  if (needBg) {
    removeEdgeBackgroundFast(out, width, height, options.bgTolerance ?? 32);
  }
  return out;
}

// ---------- 解碼工具 ----------

export async function decodeImageFromFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // 某些舊版瀏覽器不支援 imageOrientation 選項，退回無參數或 <img>
      try {
        const bitmap = await createImageBitmap(file);
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => bitmap.close(),
        };
      } catch {
        // 退回 HTMLImageElement
      }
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
      if (isHeicFile(file)) {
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
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入圖片進行處理，請重選照片試試看。'));
    img.src = dataUrl;
  });
}

// ---------- 編碼工具（已修復 JPEG 透明區黑底 Bug） ----------

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  preserveAlpha: boolean,
  targetMaxBytes = TARGET_MAX_BYTES,
  initialQuality = 0.8
): Promise<CompressedImageResult> {
  const supportsWebp = await detectWebpSupport();

  let format: 'webp' | 'jpeg' | 'png';
  let sourceForRetry: HTMLCanvasElement = canvas;
  let finalBlob: Blob | null = null;

  if (supportsWebp) {
    format = 'webp';
    finalBlob = await canvasToBlob(canvas, 'image/webp', initialQuality);
  } else if (preserveAlpha) {
    format = 'png';
    finalBlob = await canvasToBlob(canvas, 'image/png', 1);
  } else {
    format = 'jpeg';
    // 先鋪上米白底色到獨立畫布，後續降質重試一律編碼這張鋪底畫布（避免透明區變全黑）
    const [bgCanvas, bgCtx] = getJpegBgCanvas(canvas.width, canvas.height);
    bgCtx.fillStyle = BG_FILL_HEX;
    bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
    bgCtx.drawImage(canvas, 0, 0);
    sourceForRetry = bgCanvas;
    finalBlob = await canvasToBlob(sourceForRetry, 'image/jpeg', Math.min(0.84, initialQuality + 0.02));
  }

  const mimeType =
    format === 'webp' ? 'image/webp' : format === 'png' ? 'image/png' : 'image/jpeg';

  if (format !== 'png') {
    for (const q of [0.68, 0.56]) {
      if (finalBlob && finalBlob.size <= targetMaxBytes) break;
      const nextBlob = await canvasToBlob(sourceForRetry, mimeType, q);
      if (nextBlob) finalBlob = nextBlob;
    }
  }

  if (!finalBlob) {
    throw new Error('圖片壓縮失敗，請換一張照片再試一次。');
  }

  const dataUrl = await blobToDataUrl(finalBlob);
  const sizeKB = Math.max(1, Math.round(finalBlob.size / 1024));
  return {
    dataUrl,
    sizeKB,
    format,
    width: canvas.width,
    height: canvas.height,
  };
}

async function encodeThumbnailFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  preserveAlpha: boolean,
  thumbDim = DEFAULT_THUMB_DIMENSION
): Promise<string> {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const scale = Math.min(1, thumbDim / Math.max(srcW, srcH));
  const tw = Math.max(1, Math.round(srcW * scale));
  const th = Math.max(1, Math.round(srcH * scale));

  const [tCanvas, tCtx] = getThumbCanvas(tw, th);
  tCtx.clearRect(0, 0, tw, th);
  tCtx.imageSmoothingEnabled = true;
  tCtx.imageSmoothingQuality = 'high';
  tCtx.drawImage(sourceCanvas, 0, 0, tw, th);

  const thumbResult = await encodeCanvas(tCanvas, preserveAlpha, THUMB_MAX_BYTES, 0.72);
  return thumbResult.dataUrl;
}

// ---------- 對外 API ----------

/**
 * 單次解碼處理上傳圖片檔案（縮放 + 可選燈光校正／去背 + 可選縮圖產生）。
 * 相比舊版 compressImageFile + processImageDataUrl 兩次往返，省下整整一輪解碼／編碼。
 */
export async function processImageFile(
  file: File,
  options: ImageProcessOptions = {}
): Promise<CompressedImageResult> {
  if (!file) {
    throw new Error('沒有選擇圖片檔案。');
  }
  throwIfAborted(options.signal);

  const decoded = await decodeImageFromFile(file);
  try {
    throwIfAborted(options.signal);
    const srcWidth = decoded.width;
    const srcHeight = decoded.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('圖片尺寸異常，無法處理。');
    }

    const maxDim = options.maxDimension ?? MAX_DIMENSION;
    const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    const [canvas, ctx] = getWorkCanvas(width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, width, height);

    if (options.lightingProfile || options.removeBackground) {
      const imageData = ctx.getImageData(0, 0, width, height);
      const processed = await runPixelOpsOffThread(
        imageData.data,
        width,
        height,
        options
      );
      throwIfAborted(options.signal);
      ctx.putImageData(toImageData(processed, width, height), 0, 0);
    }

    throwIfAborted(options.signal);
    const preserveAlpha = Boolean(options.removeBackground);
    const fullResult = await encodeCanvas(canvas, preserveAlpha);
    throwIfAborted(options.signal);

    if (options.generateThumb) {
      fullResult.thumbDataUrl = await encodeThumbnailFromCanvas(
        canvas,
        preserveAlpha,
        options.thumbDimension ?? DEFAULT_THUMB_DIMENSION
      );
    }

    return fullResult;
  } finally {
    decoded.cleanup();
  }
}

export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  return processImageFile(file);
}

/**
 * 處理既有 dataUrl 圖片（支援原始像素 LRU 快取、Web Worker 離線執行、AbortSignal 取消與縮圖輸出）。
 */
export async function processImageDataUrl(
  sourceDataUrl: string,
  options: ImageProcessOptions
): Promise<CompressedImageResult> {
  throwIfAborted(options.signal);

  const maxDim = options.maxDimension ?? MAX_DIMENSION;
  const cacheKey = makeSourceKey(sourceDataUrl, maxDim);
  const needPixelOps = Boolean(options.lightingProfile || options.removeBackground);
  const preserveAlpha = Boolean(options.removeBackground);

  let cached = getCachedRawPixels(cacheKey);
  if (!cached) {
    const img = await loadImageFromDataUrl(sourceDataUrl);
    throwIfAborted(options.signal);
    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('圖片尺寸異常，無法處理。');
    }

    const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    const [, ctx] = getWorkCanvas(width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    // 存入 LRU 快取，下次切換燈光／去背／容許度完全跳過解碼
    setCachedRawPixels(cacheKey, width, height, new Uint8ClampedArray(imageData.data));
    cached = { width, height, pixels: imageData.data, byteLength: imageData.data.byteLength };
  }

  const { width, height, pixels } = cached;
  const [canvas, ctx] = getWorkCanvas(width, height);

  if (needPixelOps) {
    const processed = await runPixelOpsOffThread(pixels, width, height, options);
    throwIfAborted(options.signal);
    ctx.putImageData(toImageData(processed, width, height), 0, 0);
  } else {
    ctx.putImageData(toImageData(pixels.slice(), width, height), 0, 0);
  }

  throwIfAborted(options.signal);
  const fullResult = await encodeCanvas(canvas, preserveAlpha);
  throwIfAborted(options.signal);

  if (options.generateThumb) {
    fullResult.thumbDataUrl = await encodeThumbnailFromCanvas(
      canvas,
      preserveAlpha,
      options.thumbDimension ?? DEFAULT_THUMB_DIMENSION
    );
  }

  return fullResult;
}

/**
 * 產生清單／調色盤用輕量縮圖（SVG 直接原樣回傳）。
 */
export async function generateThumbnailDataUrl(
  sourceDataUrl: string,
  maxDim = DEFAULT_THUMB_DIMENSION
): Promise<string> {
  if (!sourceDataUrl || sourceDataUrl.startsWith('data:image/svg+xml')) {
    return sourceDataUrl;
  }

  const img = await loadImageFromDataUrl(sourceDataUrl);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) return sourceDataUrl;

  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const [tCanvas, tCtx] = getThumbCanvas(width, height);
  tCtx.clearRect(0, 0, width, height);
  tCtx.imageSmoothingEnabled = true;
  tCtx.imageSmoothingQuality = 'high';
  tCtx.drawImage(img, 0, 0, width, height);

  const preserveAlpha = sourceDataUrl.startsWith('data:image/webp') || sourceDataUrl.startsWith('data:image/png');
  const res = await encodeCanvas(tCanvas, preserveAlpha, THUMB_MAX_BYTES, 0.72);
  return res.dataUrl;
}

/**
 * 從圖片正規化座標 (0..1) 取樣白點並回傳完整燈光設定檔與取樣品質提示。
 * 已修正舊版寬高各自截斷 400px 造成的長寬比變形問題。
 */
export async function sampleWhitePointDetailed(
  sourceDataUrl: string,
  normX: number,
  normY: number
): Promise<WhitePointSampleDetailed> {
  const sampleMaxDim = 400;
  const cacheKey = makeSourceKey(sourceDataUrl, sampleMaxDim);
  let cached = getCachedRawPixels(cacheKey);

  if (!cached) {
    // 若已有 800px 原始快取，直接從快取像素取樣即可（完全免解碼）
    const fullCached = getCachedRawPixels(makeSourceKey(sourceDataUrl, MAX_DIMENSION));
    if (fullCached) {
      cached = fullCached;
    } else {
      const img = await loadImageFromDataUrl(sourceDataUrl);
      const srcWidth = img.naturalWidth || img.width;
      const srcHeight = img.naturalHeight || img.height;
      if (!srcWidth || !srcHeight) {
        throw new Error('圖片尺寸異常，無法讀取色彩。');
      }

      // 保持原始長寬比縮放
      const scale = Math.min(1, sampleMaxDim / Math.max(srcWidth, srcHeight));
      const width = Math.max(1, Math.round(srcWidth * scale));
      const height = Math.max(1, Math.round(srcHeight * scale));

      const [, ctx] = getWorkCanvas(width, height);
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      setCachedRawPixels(cacheKey, width, height, new Uint8ClampedArray(imageData.data));
      cached = { width, height, pixels: imageData.data, byteLength: imageData.data.byteLength };
    }
  }

  const sample = sampleWhitePointFromPixels(
    cached.pixels,
    cached.width,
    cached.height,
    normX,
    normY
  );
  const profile = createLightingProfileFromRGB(sample.r, sample.g, sample.b, sample.warning);
  return { profile, ...(sample.warning ? { warning: sample.warning } : {}) };
}

export async function sampleWhitePointFromDataUrl(
  sourceDataUrl: string,
  normX: number,
  normY: number
): Promise<LightingProfile> {
  const { profile } = await sampleWhitePointDetailed(sourceDataUrl, normX, normY);
  return profile;
}

export function clearImageProcessingCache(): void {
  clearAllImageCaches();
}

export { preloadImageUrl };
