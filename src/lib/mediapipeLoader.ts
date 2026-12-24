/**
 * MediaPipe Tasks Vision 於執行時從 CDN 動態載入（只有使用「穿搭照抓衣服」時才會下載），
 * 不會增加 App 首次載入的體積，也不需要額外安裝 npm 套件。
 * 照片本身只在瀏覽器內分析，不會上傳。
 */

const TASKS_VISION_VERSION = '0.10.14';
const CDN_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}`;

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseLandmarkerResult {
  landmarks: NormalizedLandmark[][];
}

export interface MPMask {
  width: number;
  height: number;
  getAsUint8Array(): Uint8Array;
}

export interface ImageSegmenterResult {
  categoryMask?: MPMask;
  close(): void;
}

export interface PoseLandmarker {
  detect(image: HTMLCanvasElement): PoseLandmarkerResult;
}

export interface ImageSegmenter {
  segment(image: HTMLCanvasElement): ImageSegmenterResult;
}

interface WasmFileset {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
}

interface BaseOptions {
  modelAssetPath: string;
  delegate?: 'GPU' | 'CPU';
}

interface TasksVisionModule {
  FilesetResolver: {
    forVisionTasks(basePath: string): Promise<WasmFileset>;
  };
  PoseLandmarker: {
    createFromOptions(
      fileset: WasmFileset,
      options: { baseOptions: BaseOptions; runningMode: 'IMAGE'; numPoses?: number }
    ): Promise<PoseLandmarker>;
  };
  ImageSegmenter: {
    createFromOptions(
      fileset: WasmFileset,
      options: {
        baseOptions: BaseOptions;
        runningMode: 'IMAGE';
        outputCategoryMask?: boolean;
        outputConfidenceMasks?: boolean;
      }
    ): Promise<ImageSegmenter>;
  };
}

let modulePromise: Promise<{ vision: TasksVisionModule; fileset: WasmFileset }> | null = null;

export function loadTasksVision(): Promise<{ vision: TasksVisionModule; fileset: WasmFileset }> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const vision = (await import(
        /* @vite-ignore */ `${CDN_BASE}/vision_bundle.mjs`
      )) as TasksVisionModule;
      const fileset = await vision.FilesetResolver.forVisionTasks(`${CDN_BASE}/wasm`);
      return { vision, fileset };
    })().catch((err) => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}
