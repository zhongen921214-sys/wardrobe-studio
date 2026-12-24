/**
 * 純演算法影像像素處理核心（零 DOM 依賴）。
 * 可直接在 Web Worker、瀏覽器主執行緒降級模式與 Node 效能基準測試中共用。
 */

export interface PixelLightingGains {
  rGain: number;
  gGain: number;
  bGain: number;
}

export interface LightingLUTs {
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
}

export interface WhitePointSampleResult {
  r: number;
  g: number;
  b: number;
  warning?: string;
}

// 模組載入時一次性預建 sRGB <-> 線性空間查表，完全消除 Math.pow 熱迴圈開銷
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  const s = i / 255;
  SRGB_TO_LIN[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

const LIN_LUT_SIZE = 4096;
const LIN_TO_SRGB = new Uint8Array(LIN_LUT_SIZE + 1);
for (let i = 0; i <= LIN_LUT_SIZE; i += 1) {
  const l = i / LIN_LUT_SIZE;
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  const v = Math.round(s * 255);
  LIN_TO_SRGB[i] = v < 0 ? 0 : v > 255 ? 255 : v;
}

// 偵測小端序以安全使用 Uint32Array 打包像素（一次讀寫 RGBA 四通道）
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

// 可重用預位移 32-bit LUT 緩衝，避免每次套用白平衡配置新 TypedArray
const reusableLutR = new Uint8Array(256);
const reusableLutG = new Uint8Array(256);
const reusableLutB = new Uint8Array(256);
const reusableLutGShifted = new Uint32Array(256);
const reusableLutBShifted = new Uint32Array(256);
let cachedGainR = NaN;
let cachedGainG = NaN;
let cachedGainB = NaN;

function fillGainLUT(lut: Uint8Array, gain: number): void {
  const safeGain = Number.isFinite(gain) ? Math.min(1.5, Math.max(0.65, gain)) : 1;
  for (let i = 0; i < 256; i += 1) {
    let lin = SRGB_TO_LIN[i] * safeGain;
    // 柔和高光滾降，避免高光衣物通道硬截斷失真
    if (lin > 0.92) {
      const over = lin - 0.92;
      lin = 0.92 + over / (1 + over * 4.5);
    }
    const idx = lin <= 0 ? 0 : lin >= 1 ? LIN_LUT_SIZE : (lin * LIN_LUT_SIZE + 0.5) | 0;
    lut[i] = LIN_TO_SRGB[idx];
  }
}

function ensureReusableLUTs(profile: PixelLightingGains): void {
  if (
    profile.rGain === cachedGainR &&
    profile.gGain === cachedGainG &&
    profile.bGain === cachedGainB
  ) {
    return;
  }
  fillGainLUT(reusableLutR, profile.rGain);
  fillGainLUT(reusableLutG, profile.gGain);
  fillGainLUT(reusableLutB, profile.bGain);
  for (let i = 0; i < 256; i += 1) {
    reusableLutGShifted[i] = reusableLutG[i] << 8;
    reusableLutBShifted[i] = reusableLutB[i] << 16;
  }
  cachedGainR = profile.rGain;
  cachedGainG = profile.gGain;
  cachedGainB = profile.bGain;
}

/**
 * 建立三通道 256 階線性 sRGB 白平衡查表（LUT）。
 */
export function buildLightingLUTs(profile: PixelLightingGains): LightingLUTs {
  const r = new Uint8Array(256);
  const g = new Uint8Array(256);
  const b = new Uint8Array(256);
  fillGainLUT(r, profile.rGain);
  fillGainLUT(g, profile.gGain);
  fillGainLUT(b, profile.bGain);
  return { r, g, b };
}

/**
 * 以純 Uint32Array + 2x 展開無分支查表套用線性 sRGB 白平衡（小端序快速路徑）。
 * 相比逐像素 Math.round/min/max 乘法大幅加速，且色彩在線性空間更準確。
 */
export function applyLightingLUT(
  data: Uint8ClampedArray,
  profile: PixelLightingGains
): void {
  if (
    Math.abs(profile.rGain - 1) < 0.004 &&
    Math.abs(profile.gGain - 1) < 0.004 &&
    Math.abs(profile.bGain - 1) < 0.004
  ) {
    return;
  }

  ensureReusableLUTs(profile);
  const lutR = reusableLutR;
  const len = data.length;

  // alpha === 0 維持完全透明（alpha 位元原樣保留），消除分支預測失敗
  if (IS_LITTLE_ENDIAN && (data.byteOffset & 3) === 0 && (len & 3) === 0) {
    const lutGShifted = reusableLutGShifted;
    const lutBShifted = reusableLutBShifted;
    const u32 = new Uint32Array(data.buffer, data.byteOffset, len >>> 2);
    const pixelCount = u32.length;
    const pairEnd = pixelCount & ~1;
    for (let i = 0; i < pairEnd; i += 2) {
      const p0 = u32[i];
      const p1 = u32[i + 1];
      u32[i] =
        (p0 & 0xff000000) |
        lutR[p0 & 0xff] |
        lutGShifted[(p0 >>> 8) & 0xff] |
        lutBShifted[(p0 >>> 16) & 0xff];
      u32[i + 1] =
        (p1 & 0xff000000) |
        lutR[p1 & 0xff] |
        lutGShifted[(p1 >>> 8) & 0xff] |
        lutBShifted[(p1 >>> 16) & 0xff];
    }
    if (pairEnd < pixelCount) {
      const px = u32[pairEnd];
      u32[pairEnd] =
        (px & 0xff000000) |
        lutR[px & 0xff] |
        lutGShifted[(px >>> 8) & 0xff] |
        lutBShifted[(px >>> 16) & 0xff];
    }
    return;
  }

  const lutG = reusableLutG;
  const lutB = reusableLutB;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = lutR[data[i]];
    data[i + 1] = lutG[data[i + 1]];
    data[i + 2] = lutB[data[i + 2]];
  }
}

function medianOfSmallArray(arr: number[], count: number): number {
  if (count === 0) return 0;
  for (let i = 1; i < count; i += 1) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j -= 1;
    }
    arr[j + 1] = key;
  }
  const mid = count >> 1;
  return (count & 1) === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) * 0.5;
}

/**
 * 穩健的四角背景色取樣：先算各角落平均，再以中位數剔除被衣袖／陰影遮住的離群角落。
 */
export function sampleCornerBackgroundFast(
  data: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number] {
  const minDim = width < height ? width : height;
  let patch = (minDim * 0.04) | 0;
  if (patch < 4) patch = 4;
  if (patch > 16) patch = 16;

  const xs = [0, Math.max(0, width - patch), 0, Math.max(0, width - patch)];
  const ys = [0, 0, Math.max(0, height - patch), Math.max(0, height - patch)];

  const cR = [0, 0, 0, 0];
  const cG = [0, 0, 0, 0];
  const cB = [0, 0, 0, 0];
  let validCorners = 0;

  for (let c = 0; c < 4; c += 1) {
    const x0 = xs[c];
    const y0 = ys[c];
    const xEnd = Math.min(width, x0 + patch);
    const yEnd = Math.min(height, y0 + patch);
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    for (let y = y0; y < yEnd; y += 1) {
      let idx = (y * width + x0) * 4;
      for (let x = x0; x < xEnd; x += 1) {
        if (data[idx + 3] >= 200) {
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
          count += 1;
        }
        idx += 4;
      }
    }

    if (count > 0) {
      cR[validCorners] = sumR / count;
      cG[validCorners] = sumG / count;
      cB[validCorners] = sumB / count;
      validCorners += 1;
    }
  }

  if (validCorners === 0) return [248, 247, 244];

  const medR = medianOfSmallArray([cR[0], cR[1], cR[2], cR[3]], validCorners);
  const medG = medianOfSmallArray([cG[0], cG[1], cG[2], cG[3]], validCorners);
  const medB = medianOfSmallArray([cB[0], cB[1], cB[2], cB[3]], validCorners);

  let outR = 0;
  let outG = 0;
  let outB = 0;
  let kept = 0;
  const maxDistSq = 36 * 36 * 256;

  for (let i = 0; i < validCorners; i += 1) {
    const dr = cR[i] - medR;
    const dg = cG[i] - medG;
    const db = cB[i] - medB;
    const distSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
    if (distSq <= maxDistSq) {
      outR += cR[i];
      outG += cG[i];
      outB += cB[i];
      kept += 1;
    }
  }

  if (kept === 0) return [medR, medG, medB];
  return [outR / kept, outG / kept, outB / kept];
}

// 可重用緩衝區，避免反覆配置百萬級 TypedArray
let scratchVisited = new Uint8Array(0);
let scratchStackX = new Int32Array(0);
let scratchStackY = new Int32Array(0);
let scratchFringeIdx = new Int32Array(0);

function ensureScratchCapacity(pixelCount: number): void {
  if (scratchVisited.length < pixelCount) {
    scratchVisited = new Uint8Array(pixelCount);
  } else {
    scratchVisited.fill(0, 0, pixelCount);
  }
  const stackCap = Math.max(4096, pixelCount >> 1);
  if (scratchStackX.length < stackCap) {
    scratchStackX = new Int32Array(stackCap);
    scratchStackY = new Int32Array(stackCap);
  }
  const fringeCap = Math.max(4096, pixelCount >> 2);
  if (scratchFringeIdx.length < fringeCap) {
    scratchFringeIdx = new Int32Array(fringeCap);
  }
}

function growStacks(): void {
  const newCap = scratchStackX.length * 2;
  const gx = new Int32Array(newCap);
  const gy = new Int32Array(newCap);
  gx.set(scratchStackX);
  gy.set(scratchStackY);
  scratchStackX = gx;
  scratchStackY = gy;
}

function growFringe(): void {
  const grown = new Int32Array(scratchFringeIdx.length * 2);
  grown.set(scratchFringeIdx);
  scratchFringeIdx = grown;
}

/**
 * Uint32 打包像素掃描線 Flood-Fill 去背（零閉包、零 div/mod、純整數平方距離 + RGB 去白邊）。
 */
export function removeEdgeBackgroundFast(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 32
): void {
  const pixelCount = width * height;
  if (pixelCount === 0) return;

  const [bgRf, bgGf, bgBf] = sampleCornerBackgroundFast(data, width, height);
  const bgR = (bgRf + 0.5) | 0;
  const bgG = (bgGf + 0.5) | 0;
  const bgB = (bgBf + 0.5) | 0;

  const hardThreshold = tolerance < 10 ? 10 : tolerance;
  const softThreshold = hardThreshold + 18;
  const softSpan = softThreshold - hardThreshold;

  // 加權整數平方距離（77+150+29 = 256 ≈ 0.30/0.59/0.11）
  const hardSq = (hardThreshold * hardThreshold * 256) | 0;
  const softSq = (softThreshold * softThreshold * 256) | 0;

  ensureScratchCapacity(pixelCount);
  const visited = scratchVisited;
  let stackTop = 0;
  let fringeCount = 0;
  const lastY = height - 1;
  const lastX = width - 1;

  if (IS_LITTLE_ENDIAN && (data.byteOffset & 3) === 0 && (data.length & 3) === 0) {
    const u32 = new Uint32Array(data.buffer, data.byteOffset, pixelCount);
    const bgRGB = bgR | (bgG << 8) | (bgB << 16);

    // 播種四邊像素
    const borderNeeded = width * 2 + height * 2;
    while (scratchStackX.length < borderNeeded) growStacks();
    for (let x = 0; x < width; x += 1) {
      scratchStackX[stackTop] = x;
      scratchStackY[stackTop] = 0;
      stackTop += 1;
      if (lastY > 0) {
        scratchStackX[stackTop] = x;
        scratchStackY[stackTop] = lastY;
        stackTop += 1;
      }
    }
    for (let y = 1; y < lastY; y += 1) {
      scratchStackX[stackTop] = 0;
      scratchStackY[stackTop] = y;
      stackTop += 1;
      if (lastX > 0) {
        scratchStackX[stackTop] = lastX;
        scratchStackY[stackTop] = y;
        stackTop += 1;
      }
    }

    while (stackTop > 0) {
      stackTop -= 1;
      const sx = scratchStackX[stackTop];
      const y = scratchStackY[stackTop];
      const rowStart = y * width;
      const startP = rowStart + sx;
      if (visited[startP]) continue;

      const p0 = u32[startP];
      const p0Rgb = p0 & 0xffffff;
      if (p0Rgb !== bgRGB && (p0 >>> 24) >= 40) {
        const dr = (p0 & 0xff) - bgR;
        const dg = ((p0 >>> 8) & 0xff) - bgG;
        const db = ((p0 >>> 16) & 0xff) - bgB;
        const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
        if (dSq > hardSq) {
          if (dSq <= softSq) {
            visited[startP] = 2;
            if (fringeCount >= scratchFringeIdx.length) growFringe();
            scratchFringeIdx[fringeCount++] = startP;
          } else {
            visited[startP] = 1;
          }
          continue;
        }
      }

      visited[startP] = 1;
      u32[startP] = p0Rgb;

      let lx = sx;
      while (lx > 0) {
        const np = rowStart + lx - 1;
        if (visited[np]) break;
        const px = u32[np];
        const rgb = px & 0xffffff;
        if (rgb !== bgRGB && (px >>> 24) >= 40) {
          const dr = (px & 0xff) - bgR;
          const dg = ((px >>> 8) & 0xff) - bgG;
          const db = ((px >>> 16) & 0xff) - bgB;
          const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
          if (dSq > hardSq) {
            if (dSq <= softSq) {
              visited[np] = 2;
              if (fringeCount >= scratchFringeIdx.length) growFringe();
              scratchFringeIdx[fringeCount++] = np;
            } else {
              visited[np] = 1;
            }
            break;
          }
        }
        visited[np] = 1;
        u32[np] = rgb;
        lx -= 1;
      }

      let rx = sx;
      while (rx < lastX) {
        const np = rowStart + rx + 1;
        if (visited[np]) break;
        const px = u32[np];
        const rgb = px & 0xffffff;
        if (rgb !== bgRGB && (px >>> 24) >= 40) {
          const dr = (px & 0xff) - bgR;
          const dg = ((px >>> 8) & 0xff) - bgG;
          const db = ((px >>> 16) & 0xff) - bgB;
          const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
          if (dSq > hardSq) {
            if (dSq <= softSq) {
              visited[np] = 2;
              if (fringeCount >= scratchFringeIdx.length) growFringe();
              scratchFringeIdx[fringeCount++] = np;
            } else {
              visited[np] = 1;
            }
            break;
          }
        }
        visited[np] = 1;
        u32[np] = rgb;
        rx += 1;
      }

      for (let dir = -1; dir <= 1; dir += 2) {
        const ny = y + dir;
        if (ny < 0 || ny > lastY) continue;
        const nRow = ny * width;
        let inSpan = false;
        for (let x = lx; x <= rx; x += 1) {
          const np = nRow + x;
          if (visited[np]) {
            inSpan = false;
            continue;
          }
          const px = u32[np];
          const rgb = px & 0xffffff;
          if (rgb === bgRGB || (px >>> 24) < 40) {
            if (!inSpan) {
              if (stackTop >= scratchStackX.length) growStacks();
              scratchStackX[stackTop] = x;
              scratchStackY[stackTop] = ny;
              stackTop += 1;
              inSpan = true;
            }
          } else {
            const dr = (px & 0xff) - bgR;
            const dg = ((px >>> 8) & 0xff) - bgG;
            const db = ((px >>> 16) & 0xff) - bgB;
            const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
            if (dSq <= hardSq) {
              if (!inSpan) {
                if (stackTop >= scratchStackX.length) growStacks();
                scratchStackX[stackTop] = x;
                scratchStackY[stackTop] = ny;
                stackTop += 1;
                inSpan = true;
              }
            } else {
              inSpan = false;
              if (dSq <= softSq) {
                visited[np] = 2;
                if (fringeCount >= scratchFringeIdx.length) growFringe();
                scratchFringeIdx[fringeCount++] = np;
              } else {
                visited[np] = 1;
              }
            }
          }
        }
      }
    }
  } else {
    // 非對齊或大端序環境的位元組降級路徑
    const borderNeeded = width * 2 + height * 2;
    while (scratchStackX.length < borderNeeded) growStacks();
    for (let x = 0; x < width; x += 1) {
      scratchStackX[stackTop] = x;
      scratchStackY[stackTop] = 0;
      stackTop += 1;
      if (lastY > 0) {
        scratchStackX[stackTop] = x;
        scratchStackY[stackTop] = lastY;
        stackTop += 1;
      }
    }
    for (let y = 1; y < lastY; y += 1) {
      scratchStackX[stackTop] = 0;
      scratchStackY[stackTop] = y;
      stackTop += 1;
      if (lastX > 0) {
        scratchStackX[stackTop] = lastX;
        scratchStackY[stackTop] = y;
        stackTop += 1;
      }
    }

    while (stackTop > 0) {
      stackTop -= 1;
      const sx = scratchStackX[stackTop];
      const y = scratchStackY[stackTop];
      const rowStart = y * width;
      const startP = rowStart + sx;
      if (visited[startP]) continue;

      const sIdx = startP * 4;
      if (data[sIdx + 3] >= 40) {
        const dr = data[sIdx] - bgR;
        const dg = data[sIdx + 1] - bgG;
        const db = data[sIdx + 2] - bgB;
        const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
        if (dSq > hardSq) {
          if (dSq <= softSq) {
            visited[startP] = 2;
            if (fringeCount >= scratchFringeIdx.length) growFringe();
            scratchFringeIdx[fringeCount++] = startP;
          } else {
            visited[startP] = 1;
          }
          continue;
        }
      }

      visited[startP] = 1;
      data[sIdx + 3] = 0;

      let lx = sx;
      while (lx > 0) {
        const np = rowStart + lx - 1;
        if (visited[np]) break;
        const nIdx = np * 4;
        if (data[nIdx + 3] >= 40) {
          const dr = data[nIdx] - bgR;
          const dg = data[nIdx + 1] - bgG;
          const db = data[nIdx + 2] - bgB;
          const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
          if (dSq > hardSq) {
            if (dSq <= softSq) {
              visited[np] = 2;
              if (fringeCount >= scratchFringeIdx.length) growFringe();
              scratchFringeIdx[fringeCount++] = np;
            } else {
              visited[np] = 1;
            }
            break;
          }
        }
        visited[np] = 1;
        data[nIdx + 3] = 0;
        lx -= 1;
      }

      let rx = sx;
      while (rx < lastX) {
        const np = rowStart + rx + 1;
        if (visited[np]) break;
        const nIdx = np * 4;
        if (data[nIdx + 3] >= 40) {
          const dr = data[nIdx] - bgR;
          const dg = data[nIdx + 1] - bgG;
          const db = data[nIdx + 2] - bgB;
          const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
          if (dSq > hardSq) {
            if (dSq <= softSq) {
              visited[np] = 2;
              if (fringeCount >= scratchFringeIdx.length) growFringe();
              scratchFringeIdx[fringeCount++] = np;
            } else {
              visited[np] = 1;
            }
            break;
          }
        }
        visited[np] = 1;
        data[nIdx + 3] = 0;
        rx += 1;
      }

      for (let dir = -1; dir <= 1; dir += 2) {
        const ny = y + dir;
        if (ny < 0 || ny > lastY) continue;
        const nRow = ny * width;
        let inSpan = false;
        for (let x = lx; x <= rx; x += 1) {
          const np = nRow + x;
          if (visited[np]) {
            inSpan = false;
            continue;
          }
          const nIdx = np * 4;
          if (data[nIdx + 3] < 40) {
            if (!inSpan) {
              if (stackTop >= scratchStackX.length) growStacks();
              scratchStackX[stackTop] = x;
              scratchStackY[stackTop] = ny;
              stackTop += 1;
              inSpan = true;
            }
            continue;
          }
          const dr = data[nIdx] - bgR;
          const dg = data[nIdx + 1] - bgG;
          const db = data[nIdx + 2] - bgB;
          const dSq = 77 * dr * dr + 150 * dg * dg + 29 * db * db;
          if (dSq <= hardSq) {
            if (!inSpan) {
              if (stackTop >= scratchStackX.length) growStacks();
              scratchStackX[stackTop] = x;
              scratchStackY[stackTop] = ny;
              stackTop += 1;
              inSpan = true;
            }
          } else {
            inSpan = false;
            if (dSq <= softSq) {
              visited[np] = 2;
              if (fringeCount >= scratchFringeIdx.length) growFringe();
              scratchFringeIdx[fringeCount++] = np;
            } else {
              visited[np] = 1;
            }
          }
        }
      }
    }
  }

  // 僅針對邊緣柔化像素做 Alpha 羽化 + RGB 去背景色混色（de-fringing），消除白邊光暈
  for (let i = 0; i < fringeCount; i += 1) {
    const p = scratchFringeIdx[i];
    const idx = p * 4;
    const origR = data[idx];
    const origG = data[idx + 1];
    const origB = data[idx + 2];
    const origA = data[idx + 3];

    const dr = origR - bgR;
    const dg = origG - bgG;
    const db = origB - bgB;
    const dist = Math.sqrt((77 * dr * dr + 150 * dg * dg + 29 * db * db) / 256);
    const ratio = (dist - hardThreshold) / softSpan;
    const clamped = ratio < 0 ? 0 : ratio > 1 ? 1 : ratio;
    const newAlphaFactor = clamped * clamped;
    const newA = Math.round(origA * newAlphaFactor);
    data[idx + 3] = newA;

    if (newA > 0 && newAlphaFactor < 0.96) {
      const invA = 1 / Math.max(0.28, newAlphaFactor);
      const bgMix = 1 - newAlphaFactor;
      const nr = (origR - bgMix * bgR) * invA;
      const ng = (origG - bgMix * bgG) * invA;
      const nb = (origB - bgMix * bgB) * invA;
      data[idx] = nr < 0 ? 0 : nr > 255 ? 255 : Math.round(nr);
      data[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : Math.round(ng);
      data[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : Math.round(nb);
    }
  }
}

/**
 * 以截尾平均數（去除最亮/最暗 15%）從正規化座標 (0..1) 周圍 9x9 區域取樣白點 RGB，
 * 避免灰塵、反光點或陰影污染校正值，並回傳品質警告。
 */
export function sampleWhitePointFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  normX: number,
  normY: number
): WhitePointSampleResult {
  const cx = Math.min(width - 1, Math.max(0, Math.round(normX * (width - 1))));
  const cy = Math.min(height - 1, Math.max(0, Math.round(normY * (height - 1))));
  const radius = 4;

  const startX = Math.max(0, cx - radius);
  const startY = Math.max(0, cy - radius);
  const endX = Math.min(width, cx + radius + 1);
  const endY = Math.min(height, cy + radius + 1);

  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];
  for (let y = startY; y < endY; y += 1) {
    let idx = (y * width + startX) * 4;
    for (let x = startX; x < endX; x += 1) {
      if (data[idx + 3] >= 120) {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        samples.push({ r, g, b, lum: 0.2126 * r + 0.7152 * g + 0.0722 * b });
      }
      idx += 4;
    }
  }

  if (samples.length === 0) {
    throw new Error('點擊的位置沒有足夠的影像資料，請改點白紙或牆面。');
  }

  samples.sort((a, b) => a.lum - b.lum);
  const trim = samples.length >= 10 ? Math.floor(samples.length * 0.15) : 0;
  const from = trim;
  const to = samples.length - trim;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = from; i < to; i += 1) {
    sumR += samples[i].r;
    sumG += samples[i].g;
    sumB += samples[i].b;
    count += 1;
  }

  const r = sumR / count;
  const g = sumG / count;
  const b = sumB / count;

  let warning: string | undefined;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (minC >= 250) {
    warning = '這個位置過亮（可能反光或過曝），建議改點柔和燈光下的白紙。';
  } else if (maxC <= 38) {
    warning = '這個位置太暗，校正結果可能不準確，建議改點照到光的白紙或白牆。';
  } else if (maxC > 0 && (maxC - minC) / maxC > 0.42) {
    warning = '取樣位置帶有明顯顏色，可能誤點到衣物或雜物，建議改點純白紙。';
  }

  return warning ? { r, g, b, warning } : { r, g, b };
}
