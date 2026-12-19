import type { InputPoseState } from '@core/types';

export interface HapticPulse {
  hand: 'left' | 'right' | 'both';
  intensity: number; // 0..1
  durationMs: number;
}

/**
 * Unified 6DoF input adapter interface.
 * Implementations MUST write into the provided pre-allocated `out` state
 * to guarantee zero GC allocations per frame.
 */
export interface InputAdapter {
  readonly mode: 'desktop' | 'vr';
  attach(element?: HTMLElement | null): void;
  detach(): void;
  poll(dt: number, out: InputPoseState): void;
  triggerHaptics(pulse: HapticPulse): void;
}
