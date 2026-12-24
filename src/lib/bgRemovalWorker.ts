import {
  applyLightingLUT,
  removeEdgeBackgroundFast,
  type PixelLightingGains,
} from './imagePixels';

export interface BgWorkerRequest {
  jobId: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  lightingProfile?: PixelLightingGains | null;
  removeBackground?: boolean;
  bgTolerance?: number;
}

export interface BgWorkerResponse {
  jobId: number;
  ok: boolean;
  buffer?: ArrayBuffer;
  width?: number;
  height?: number;
  error?: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<BgWorkerRequest>) => void) | null;
  postMessage: (message: BgWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (ev: MessageEvent<BgWorkerRequest>) => {
  const { jobId, buffer, width, height, lightingProfile, removeBackground, bgTolerance } =
    ev.data;
  try {
    const data = new Uint8ClampedArray(buffer);
    if (lightingProfile) {
      applyLightingLUT(data, lightingProfile);
    }
    if (removeBackground) {
      removeEdgeBackgroundFast(data, width, height, bgTolerance ?? 32);
    }
    workerScope.postMessage(
      { jobId, ok: true, buffer: data.buffer, width, height },
      [data.buffer]
    );
  } catch (err) {
    workerScope.postMessage({
      jobId,
      ok: false,
      error: err instanceof Error ? err.message : '影像背景處理失敗',
    });
  }
};
