export interface LightingProfile {
  rGain: number;
  gGain: number;
  bGain: number;
  calibratedAt: number;
  /** Preview hex of the sampled light tint (for UI display) */
  sampledHex: string;
}

const STORAGE_KEY = 'wardrobe-room-lighting-v1';

function clampGain(value: number): number {
  return Math.min(1.5, Math.max(0.65, value));
}

function toHexByte(n: number): string {
  return Math.min(255, Math.max(0, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function createLightingProfileFromRGB(
  r: number,
  g: number,
  b: number
): LightingProfile {
  const safeR = Math.max(20, r);
  const safeG = Math.max(20, g);
  const safeB = Math.max(20, b);
  const target = (safeR + safeG + safeB) / 3;

  return {
    rGain: clampGain(target / safeR),
    gGain: clampGain(target / safeG),
    bGain: clampGain(target / safeB),
    calibratedAt: Date.now(),
    sampledHex: `#${toHexByte(safeR)}${toHexByte(safeG)}${toHexByte(safeB)}`,
  };
}

export function loadLightingProfile(): LightingProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LightingProfile>;
    if (
      typeof parsed.rGain === 'number' &&
      typeof parsed.gGain === 'number' &&
      typeof parsed.bGain === 'number' &&
      Number.isFinite(parsed.rGain) &&
      Number.isFinite(parsed.gGain) &&
      Number.isFinite(parsed.bGain)
    ) {
      return {
        rGain: clampGain(parsed.rGain),
        gGain: clampGain(parsed.gGain),
        bGain: clampGain(parsed.bGain),
        calibratedAt:
          typeof parsed.calibratedAt === 'number' ? parsed.calibratedAt : Date.now(),
        sampledHex:
          typeof parsed.sampledHex === 'string' ? parsed.sampledHex : '#F5F2EB',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLightingProfile(profile: LightingProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function clearLightingProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore silently
  }
}

export function describeLightingTint(profile: LightingProfile): string {
  const diff = profile.bGain - profile.rGain;
  if (diff > 0.08) return '已記住：房間偏暖黃燈，會自動拉回自然白';
  if (diff < -0.08) return '已記住：房間偏冷白燈，會自動補足暖色調';
  return '已記住：房間光線接近自然光，微調白平衡';
}
