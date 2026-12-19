import type { ComfortSettings } from '@core/types';

export const COMFORT_SETTINGS_STORAGE_KEY = 'dust_vr_comfort_settings_v1';

export const DEFAULT_COMFORT_SETTINGS: ComfortSettings = {
  turnMode: 'snap',
  snapAngleDeg: 45,
  smoothTurnSpeedDeg: 110,
  vignetteEnabled: true,
  dominantHand: 'right',
  locomotionBasis: 'head',
  standingHeight: 1.72,
  seatedMode: false,
  autoAdsOnFire: true,
  desktopCrosshair: true,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function clampStandingHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_COMFORT_SETTINGS.standingHeight;
  return Math.max(1.2, Math.min(2.2, height));
}

export function sanitizeComfortSettings(partial: Partial<ComfortSettings>): ComfortSettings {
  return {
    turnMode: partial.turnMode === 'smooth' ? 'smooth' : 'snap',
    snapAngleDeg: partial.snapAngleDeg === 30 ? 30 : 45,
    smoothTurnSpeedDeg:
      typeof partial.smoothTurnSpeedDeg === 'number' && Number.isFinite(partial.smoothTurnSpeedDeg)
        ? Math.max(45, Math.min(240, partial.smoothTurnSpeedDeg))
        : DEFAULT_COMFORT_SETTINGS.smoothTurnSpeedDeg,
    vignetteEnabled:
      typeof partial.vignetteEnabled === 'boolean'
        ? partial.vignetteEnabled
        : DEFAULT_COMFORT_SETTINGS.vignetteEnabled,
    dominantHand: partial.dominantHand === 'left' ? 'left' : 'right',
    locomotionBasis: partial.locomotionBasis === 'hand' ? 'hand' : 'head',
    standingHeight: clampStandingHeight(
      partial.standingHeight ?? DEFAULT_COMFORT_SETTINGS.standingHeight
    ),
    seatedMode:
      typeof partial.seatedMode === 'boolean'
        ? partial.seatedMode
        : DEFAULT_COMFORT_SETTINGS.seatedMode,
    autoAdsOnFire:
      typeof partial.autoAdsOnFire === 'boolean'
        ? partial.autoAdsOnFire
        : DEFAULT_COMFORT_SETTINGS.autoAdsOnFire,
    desktopCrosshair:
      typeof partial.desktopCrosshair === 'boolean'
        ? partial.desktopCrosshair
        : DEFAULT_COMFORT_SETTINGS.desktopCrosshair,
  };
}

export function loadComfortSettings(storage?: StorageLike | null): ComfortSettings {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return { ...DEFAULT_COMFORT_SETTINGS };

  try {
    const raw = store.getItem(COMFORT_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COMFORT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ComfortSettings>;
    return sanitizeComfortSettings(parsed);
  } catch {
    return { ...DEFAULT_COMFORT_SETTINGS };
  }
}

export function saveComfortSettings(
  settings: ComfortSettings,
  storage?: StorageLike | null
): ComfortSettings {
  const clean = sanitizeComfortSettings(settings);
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (store) {
    try {
      store.setItem(COMFORT_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }
  return clean;
}
