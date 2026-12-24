export interface LightingProfile {
  rGain: number;
  gGain: number;
  bGain: number;
  calibratedAt: number;
  /** 取樣光源色票 Hex（供 UI 顯示） */
  sampledHex: string;
  /** 預估色溫（Kelvin，McCamy 近似） */
  estimatedKelvin?: number;
  /** 取樣異常提醒（例如過亮、過暗或點到有色區塊） */
  warning?: string;
}

const STORAGE_KEY = 'wardrobe-room-lighting-v1';
const CHANGE_EVENT = 'wardrobe-lighting-profile-change';
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

type ProfileListener = (profile: LightingProfile | null) => void;

const listeners = new Set<ProfileListener>();
/** undefined 表示尚未從 localStorage 讀取；null 表示已確認無紀錄 */
let cachedProfile: LightingProfile | null | undefined = undefined;
let storageBridgeAttached = false;

function clampGain(value: number): number {
  return Math.min(1.5, Math.max(0.65, value));
}

function toHexByte(n: number): string {
  return Math.min(255, Math.max(0, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

function srgbByteToLinear(c: number): number {
  const s = Math.min(1, Math.max(0, c / 255));
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * 透過 McCamy 公式從 sRGB 近似計算光源色溫（Kelvin）
 */
function estimateColorTempKelvin(r: number, g: number, b: number): number {
  const linR = srgbByteToLinear(r);
  const linG = srgbByteToLinear(g);
  const linB = srgbByteToLinear(b);

  // sRGB -> CIE XYZ (D65)
  const X = linR * 0.4124564 + linG * 0.3575761 + linB * 0.1804375;
  const Y = linR * 0.2126729 + linG * 0.7151522 + linB * 0.072175;
  const Z = linR * 0.0193339 + linG * 0.119192 + linB * 0.9503041;
  const sum = X + Y + Z;
  if (sum <= 1e-6) return 5500;

  const x = X / sum;
  const y = Y / sum;
  const denom = 0.1858 - y;
  if (Math.abs(denom) < 1e-6) return 5500;

  const n = (x - 0.332) / denom;
  const cct = 449 * n * n * n + 3525 * n * n + 6823.3 * n + 5520.33;
  if (!Number.isFinite(cct)) return 5500;
  return Math.round(Math.min(12000, Math.max(2000, cct)));
}

function validateWarning(r: number, g: number, b: number): string | undefined {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (minC >= 250) {
    return '這個位置過亮（可能反光或過曝），建議改點柔和燈光下的白紙。';
  }
  if (maxC <= 38) {
    return '這個位置太暗，校正結果可能不準確，建議改點照到光的白紙或白牆。';
  }
  const saturation = maxC > 0 ? (maxC - minC) / maxC : 0;
  if (saturation > 0.42) {
    return '取樣位置帶有明顯顏色，可能誤點到衣物或雜物，建議改點純白紙。';
  }
  return undefined;
}

function parseProfileObject(raw: unknown): LightingProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<LightingProfile>;
  if (
    typeof parsed.rGain !== 'number' ||
    typeof parsed.gGain !== 'number' ||
    typeof parsed.bGain !== 'number' ||
    !Number.isFinite(parsed.rGain) ||
    !Number.isFinite(parsed.gGain) ||
    !Number.isFinite(parsed.bGain)
  ) {
    return null;
  }

  const sampledHex =
    typeof parsed.sampledHex === 'string' && HEX_RE.test(parsed.sampledHex)
      ? parsed.sampledHex
      : '#F5F2EB';

  const result: LightingProfile = {
    rGain: clampGain(parsed.rGain),
    gGain: clampGain(parsed.gGain),
    bGain: clampGain(parsed.bGain),
    calibratedAt:
      typeof parsed.calibratedAt === 'number' && Number.isFinite(parsed.calibratedAt)
        ? parsed.calibratedAt
        : Date.now(),
    sampledHex,
  };

  if (typeof parsed.estimatedKelvin === 'number' && Number.isFinite(parsed.estimatedKelvin)) {
    result.estimatedKelvin = Math.round(parsed.estimatedKelvin);
  }
  if (typeof parsed.warning === 'string' && parsed.warning.length > 0) {
    result.warning = parsed.warning;
  }
  return result;
}

function emitChange(profile: LightingProfile | null): void {
  for (const listener of listeners) {
    try {
      listener(profile);
    } catch {
      // 忽略單一訂閱者的錯誤，避免影響其他元件同步
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: profile }));
    } catch {
      // 忽略不支援 CustomEvent 的環境
    }
  }
}

function ensureStorageBridge(): void {
  if (storageBridgeAttached || typeof window === 'undefined') return;
  storageBridgeAttached = true;

  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY && ev.key !== null) return;
    if (!ev.newValue) {
      cachedProfile = null;
      emitChange(null);
      return;
    }
    try {
      cachedProfile = parseProfileObject(JSON.parse(ev.newValue));
    } catch {
      cachedProfile = null;
    }
    emitChange(cachedProfile);
  });
}

/**
 * 依據取樣的白點 RGB 建立燈光白平衡設定檔。
 * 使用線性 sRGB + Rec.709 亮度作為目標，避免直接乘算 gamma 值造成的色偏與過飽和。
 */
export function createLightingProfileFromRGB(
  r: number,
  g: number,
  b: number,
  externalWarning?: string
): LightingProfile {
  const safeR = Math.min(255, Math.max(12, r));
  const safeG = Math.min(255, Math.max(12, g));
  const safeB = Math.min(255, Math.max(12, b));

  const linR = Math.max(0.008, srgbByteToLinear(safeR));
  const linG = Math.max(0.008, srgbByteToLinear(safeG));
  const linB = Math.max(0.008, srgbByteToLinear(safeB));

  // Rec.709 亮度目標：維持整體明度平衡
  const targetLum = 0.2126 * linR + 0.7152 * linG + 0.0722 * linB;

  let rGain = targetLum / linR;
  let gGain = targetLum / linG;
  let bGain = targetLum / linB;

  // 若增益超過安全區間，先以等比微調避免單通道硬截斷導致灰階偏品紅／偏綠
  const maxGain = Math.max(rGain, gGain, bGain);
  if (maxGain > 1.5) {
    const scale = 1.5 / maxGain;
    // 適度拉回（保留 50% 亮度補償，避免整張圖明顯變暗）
    const blend = 0.5 + 0.5 * scale;
    rGain *= blend;
    gGain *= blend;
    bGain *= blend;
  }

  const warning = externalWarning ?? validateWarning(safeR, safeG, safeB);
  const estimatedKelvin = estimateColorTempKelvin(safeR, safeG, safeB);

  return {
    rGain: Number(clampGain(rGain).toFixed(4)),
    gGain: Number(clampGain(gGain).toFixed(4)),
    bGain: Number(clampGain(bGain).toFixed(4)),
    calibratedAt: Date.now(),
    sampledHex: `#${toHexByte(safeR)}${toHexByte(safeG)}${toHexByte(safeB)}`,
    estimatedKelvin,
    ...(warning ? { warning } : {}),
  };
}

export function loadLightingProfile(): LightingProfile | null {
  if (typeof window === 'undefined') return null;
  ensureStorageBridge();
  if (cachedProfile !== undefined) return cachedProfile;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedProfile = null;
      return null;
    }
    cachedProfile = parseProfileObject(JSON.parse(raw));
    return cachedProfile;
  } catch {
    cachedProfile = null;
    return null;
  }
}

export function saveLightingProfile(profile: LightingProfile): void {
  if (typeof window === 'undefined') return;
  ensureStorageBridge();
  const normalized = parseProfileObject(profile) ?? profile;
  cachedProfile = normalized;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 忽略儲存空間不足錯誤，仍維持記憶體狀態同步
  }
  emitChange(normalized);
}

export function clearLightingProfile(): void {
  if (typeof window === 'undefined') return;
  ensureStorageBridge();
  cachedProfile = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 忽略儲存空間錯誤
  }
  emitChange(null);
}

/**
 * 訂閱房間燈光校正設定檔變更（同時支援同分頁與跨分頁即時同步）
 */
export function subscribeLightingProfile(listener: ProfileListener): () => void {
  if (typeof window === 'undefined') return () => {};
  ensureStorageBridge();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function describeLightingTint(profile: LightingProfile): string {
  const kelvinText = profile.estimatedKelvin ? `（約 ${profile.estimatedKelvin}K）` : '';
  const rbDiff = profile.bGain - profile.rGain;
  const gBias = profile.gGain - (profile.rGain + profile.bGain) * 0.5;

  if (rbDiff > 0.08) {
    if (gBias < -0.06) return `已記住：房間偏暖黃偏綠${kelvinText}，會自動拉回自然白`;
    return `已記住：房間偏暖黃燈${kelvinText}，會自動拉回自然白`;
  }
  if (rbDiff < -0.08) {
    if (gBias < -0.06) return `已記住：房間偏冷白偏綠${kelvinText}，會自動補足自然暖色`;
    return `已記住：房間偏冷白燈${kelvinText}，會自動補足暖色調`;
  }
  if (gBias < -0.06) {
    return `已記住：房間偏綠日光燈${kelvinText}，會自動修飾膚色與衣色`;
  }
  if (gBias > 0.06) {
    return `已記住：房間偏洋紅燈光${kelvinText}，會自動校正回中性光`;
  }
  return `已記住：房間光線接近自然光${kelvinText}，微調白平衡`;
}

/**
 * 產生零重繪成本的純 CSS filter 預覽字串（供 OutfitStudio 即時顯示燈光對齊效果）
 */
export function lightingProfileToCssFilter(
  profile: LightingProfile | null
): string | undefined {
  if (!profile) return undefined;
  const rbDiff = profile.bGain - profile.rGain;
  const gBias = profile.gGain - (profile.rGain + profile.bGain) * 0.5;

  if (Math.abs(rbDiff) < 0.025 && Math.abs(gBias) < 0.025) {
    return undefined;
  }

  // 以低成本 GPU filter 近似呈現冷暖／綠偏修正方向（僅用於預覽，不修改原始影像）
  const filters: string[] = [];
  if (rbDiff > 0.025) {
    // 原圖偏暖黃 -> 預覽稍微降低暖度並微調亮度
    const strength = Math.min(0.18, rbDiff * 0.25);
    filters.push(`sepia(${strength.toFixed(3)})`);
    filters.push(`hue-rotate(185deg)`);
    filters.push(`saturate(${(1 + strength * 0.6).toFixed(3)})`);
  } else if (rbDiff < -0.025) {
    // 原圖偏冷藍 -> 預覽微補暖色調
    const strength = Math.min(0.16, Math.abs(rbDiff) * 0.28);
    filters.push(`sepia(${strength.toFixed(3)})`);
    filters.push(`saturate(${(1 + strength * 0.35).toFixed(3)})`);
  }

  if (gBias > 0.03) {
    filters.push(`hue-rotate(${Math.min(8, gBias * 35).toFixed(1)}deg)`);
  } else if (gBias < -0.03) {
    filters.push(`hue-rotate(${Math.max(-8, gBias * 35).toFixed(1)}deg)`);
  }

  const avgGain = (profile.rGain + profile.gGain + profile.bGain) / 3;
  const brightness = Math.min(1.06, Math.max(0.94, 0.9 + avgGain * 0.1));
  if (Math.abs(brightness - 1) > 0.01) {
    filters.push(`brightness(${brightness.toFixed(3)})`);
  }

  return filters.length > 0 ? filters.join(' ') : undefined;
}
