import {
  createTargetRegistry,
  type HitboxShape,
  type ShootableTarget,
  type TargetHitInfo,
  type TargetHitbox,
  type TargetRegistry,
} from '@core/weapons/ballistics';

/**
 * Shared runtime target registry (zero React state).
 * Stage 2 reactive calibration targets and Stage 4 articulated bot hitboxes
 * register their `ShootableTarget` descriptors here so weapon ballistics work
 * identically for both without coupling or rewrites.
 */
export const targetRegistry: TargetRegistry = createTargetRegistry();

export type { HitboxShape, ShootableTarget, TargetHitInfo, TargetHitbox, TargetRegistry };
