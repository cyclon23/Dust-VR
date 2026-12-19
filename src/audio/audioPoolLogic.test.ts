import { describe, it, expect } from 'vitest';
import {
  HRTF_DISTANCE_THRESHOLD_M,
  MAX_AUDIO_VOICES,
  VoicePoolTracker,
  selectPanningModel,
  shouldPlayLowAmmoCue,
} from './audioPoolLogic';

describe('audioPoolLogic', () => {
  it('selects HRTF for nearby or critical sources and equalpower for distant ones', () => {
    const listener = { x: 0, y: 1.7, z: 0 };
    expect(selectPanningModel(listener, { x: 5, y: 1.7, z: -5 })).toBe('HRTF');
    expect(
      selectPanningModel(listener, { x: HRTF_DISTANCE_THRESHOLD_M + 10, y: 1.7, z: 0 })
    ).toBe('equalpower');
    expect(
      selectPanningModel(listener, { x: 50, y: 1.7, z: 0 }, true)
    ).toBe('HRTF');
  });

  it('enforces max simultaneous voices and reclaims expired slots', () => {
    const pool = new VoicePoolTracker(MAX_AUDIO_VOICES);
    for (let i = 0; i < MAX_AUDIO_VOICES; i++) {
      expect(pool.tryAcquire(1.0, 0.25)).toBe(true);
    }
    expect(pool.tryAcquire(1.05, 0.25)).toBe(false);
    expect(pool.getActiveCount(1.1)).toBe(MAX_AUDIO_VOICES);
    expect(pool.tryAcquire(1.3, 0.25)).toBe(true);
  });

  it('triggers low-ammo metallic cue on last 5 rounds', () => {
    expect(shouldPlayLowAmmoCue(5, 30)).toBe(true);
    expect(shouldPlayLowAmmoCue(0, 30)).toBe(true);
    expect(shouldPlayLowAmmoCue(6, 30)).toBe(false);
    expect(shouldPlayLowAmmoCue(0, 0)).toBe(false);
  });
});
