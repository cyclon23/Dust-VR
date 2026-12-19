import type { Vec3 } from '@core/types';

export const MAX_AUDIO_VOICES = 14;
export const HRTF_DISTANCE_THRESHOLD_M = 22;

export type PanningChoice = 'HRTF' | 'equalpower';

export function selectPanningModel(
  listenerPos: Vec3,
  sourcePos: Vec3,
  forceHrtf = false
): PanningChoice {
  if (forceHrtf) return 'HRTF';
  const dist = Math.hypot(
    sourcePos.x - listenerPos.x,
    sourcePos.y - listenerPos.y,
    sourcePos.z - listenerPos.z
  );
  return dist <= HRTF_DISTANCE_THRESHOLD_M ? 'HRTF' : 'equalpower';
}

export function shouldPlayLowAmmoCue(ammoRemaining: number, magSize: number): boolean {
  return magSize > 5 && ammoRemaining >= 0 && ammoRemaining <= 5;
}

/**
 * Pure voice-slot tracker to enforce Quest 3 mobile CPU budget (<= MAX_AUDIO_VOICES).
 */
export class VoicePoolTracker {
  private activeEndTimes: number[] = [];

  constructor(private readonly maxVoices = MAX_AUDIO_VOICES) {}

  tryAcquire(nowSec: number, durationSec: number): boolean {
    // Reclaim expired voices
    let write = 0;
    for (let i = 0; i < this.activeEndTimes.length; i++) {
      if (this.activeEndTimes[i] > nowSec) {
        this.activeEndTimes[write++] = this.activeEndTimes[i];
      }
    }
    this.activeEndTimes.length = write;

    if (this.activeEndTimes.length >= this.maxVoices) {
      return false;
    }

    this.activeEndTimes.push(nowSec + Math.max(0.02, durationSec));
    return true;
  }

  getActiveCount(nowSec: number): number {
    let count = 0;
    for (let i = 0; i < this.activeEndTimes.length; i++) {
      if (this.activeEndTimes[i] > nowSec) count++;
    }
    return count;
  }
}
