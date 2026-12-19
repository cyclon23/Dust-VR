import { describe, it, expect } from 'vitest';
import {
  COMFORT_SETTINGS_STORAGE_KEY,
  DEFAULT_COMFORT_SETTINGS,
  loadComfortSettings,
  saveComfortSettings,
  sanitizeComfortSettings,
  type StorageLike,
} from './comfortSettings';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('comfortSettings', () => {
  it('returns defaults when storage is empty or invalid JSON', () => {
    const storage = createMemoryStorage();
    expect(loadComfortSettings(storage)).toEqual(DEFAULT_COMFORT_SETTINGS);

    storage.setItem(COMFORT_SETTINGS_STORAGE_KEY, '{bad json');
    expect(loadComfortSettings(storage)).toEqual(DEFAULT_COMFORT_SETTINGS);
  });

  it('persists and reloads valid settings', () => {
    const storage = createMemoryStorage();
    const saved = saveComfortSettings(
      {
        ...DEFAULT_COMFORT_SETTINGS,
        turnMode: 'smooth',
        snapAngleDeg: 30,
        dominantHand: 'left',
        standingHeight: 1.82,
        autoAdsOnFire: false,
        desktopCrosshair: false,
      },
      storage
    );

    expect(saved.turnMode).toBe('smooth');
    expect(saved.autoAdsOnFire).toBe(false);
    expect(saved.desktopCrosshair).toBe(false);
    expect(loadComfortSettings(storage)).toEqual(saved);
  });

  it('clamps out-of-range standing height and smooth turn speed', () => {
    const sanitized = sanitizeComfortSettings({
      standingHeight: 5.0,
      smoothTurnSpeedDeg: 10,
    });
    expect(sanitized.standingHeight).toBe(2.2);
    expect(sanitized.smoothTurnSpeedDeg).toBe(45);
    expect(sanitized.autoAdsOnFire).toBe(true);
    expect(sanitized.desktopCrosshair).toBe(true);
  });
});
