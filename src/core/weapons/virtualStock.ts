import type { DominantHand, Vec3 } from '@core/types';

export interface VirtualStockConfig {
  /** Distance from support hand to weapon foregrip to engage two-handed hold via proximity (m) */
  foregripEngageRadiusM: number;
  /** Extended distance from support hand to foregrip to engage when grip button is pressed (m) */
  foregripGripEngageRadiusM: number;
  /** Distance from support hand to weapon foregrip before releasing two-handed hold (m) */
  foregripReleaseRadiusM: number;
  /** Support grip value required to engage at extended radius (0..1) */
  gripEngageThreshold: number;
  /** Support grip value below which a grip-engaged hold releases (0..1, hysteresis) */
  gripReleaseThreshold: number;
  /** Grace period (sec) to keep two-handed hold across brief Quest 3 controller occlusion */
  trackingLossGraceSec: number;
  /** Distance from dominant hand to virtual shoulder pocket where stock anchoring engages (m) */
  shoulderSnapRadiusM: number;
  /** Maximum blend toward virtual shoulder pocket [0..1] to stabilize cheek-weld aiming */
  shoulderBlendMax: number;
  /** Exponential smoothing rate for head-relative weapon position when two-handing (1/s) */
  positionSmoothRate: number;
  /** Exponential smoothing rate for aim direction to filter Quest 3 occlusion jitter (1/s) */
  directionSmoothRate: number;
}

export const DEFAULT_VIRTUAL_STOCK_CONFIG: Readonly<VirtualStockConfig> = {
  foregripEngageRadiusM: 0.24,
  foregripGripEngageRadiusM: 0.28,
  foregripReleaseRadiusM: 0.36,
  gripEngageThreshold: 0.5,
  gripReleaseThreshold: 0.22,
  trackingLossGraceSec: 0.14,
  shoulderSnapRadiusM: 0.38,
  shoulderBlendMax: 0.48,
  positionSmoothRate: 26,
  directionSmoothRate: 20,
};

export interface VirtualStockState {
  twoHandedActive: boolean;
  initialized: boolean;
  smoothedPos: Vec3;
  smoothedRelPos: Vec3;
  smoothedDir: Vec3;
  shoulderBlend: number;
  lastRigYaw: number;
  hasRigYaw: boolean;
  trackingLossTimer: number;
  engagedByGrip: boolean;
  gripReleasedLatch: boolean;
}

export interface VirtualStockInput {
  canTwoHand: boolean;
  dominantHandPos: Vec3;
  dominantHandForward: Vec3;
  /** Optional dominant hand local +Y up axis in world space (defaults to world +Y) */
  dominantHandUp?: Vec3;
  supportHandPos: Vec3;
  supportHandGrip: number; // 0..1
  supportHandTracked: boolean;
  foregripWorldPos: Vec3;
  /** Weapon local grip-to-foregrip vertical offset (m, positive when foregrip is above pistol grip) */
  foregripOffsetY?: number;
  headWorldPos: Vec3;
  torsoYaw: number;
  /** Player rig yaw (radians) so snap/smooth turns rotate smoothed state with zero lag */
  rigYaw?: number;
  dominantHand: DominantHand;
}

export interface VirtualStockResult {
  twoHandedActive: boolean;
  weaponPos: Vec3;
  aimDir: Vec3;
  shoulderBlend: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createVirtualStockState(): VirtualStockState {
  return {
    twoHandedActive: false,
    initialized: false,
    smoothedPos: { x: 0, y: 0, z: 0 },
    smoothedRelPos: { x: 0, y: 0, z: 0 },
    smoothedDir: { x: 0, y: 0, z: -1 },
    shoulderBlend: 0,
    lastRigYaw: 0,
    hasRigYaw: false,
    trackingLossTimer: 0,
    engagedByGrip: false,
    gripReleasedLatch: false,
  };
}

export function createVirtualStockResult(): VirtualStockResult {
  return {
    twoHandedActive: false,
    weaponPos: { x: 0, y: 0, z: 0 },
    aimDir: { x: 0, y: 0, z: -1 },
    shoulderBlend: 0,
  };
}

/**
 * Computes the virtual shoulder pocket position in world space relative to the head & torso yaw.
 */
export function computeVirtualShoulderPos(
  headWorldPos: Vec3,
  torsoYaw: number,
  dominantHand: DominantHand,
  out: Vec3
): Vec3 {
  const domSign = dominantHand === 'right' ? 1 : -1;
  const localX = domSign * 0.16;
  const localY = -0.17;
  const localZ = 0.05;

  const cosY = Math.cos(torsoYaw);
  const sinY = Math.sin(torsoYaw);

  out.x = headWorldPos.x + localX * cosY + localZ * sinY;
  out.y = headWorldPos.y + localY;
  out.z = headWorldPos.z - localX * sinY + localZ * cosY;
  return out;
}

const _shoulderPos: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Pure two-handed virtual stock solver with distance/grip hysteresis,
 * grip-to-foregrip vertical offset compensation, head-relative zero-locomotion-lag smoothing,
 * and Quest 3 occlusion grace handling. Zero heap allocations per call.
 */
export function stepVirtualStock(
  input: VirtualStockInput,
  dt: number,
  state: VirtualStockState,
  out: VirtualStockResult,
  config: VirtualStockConfig = DEFAULT_VIRTUAL_STOCK_CONFIG
): VirtualStockResult {
  const safeDt = clamp(dt, 0.001, 0.1);
  const rigYaw = input.rigYaw ?? 0;

  // Rotate cached head-relative position & aim direction across rig snap/smooth turns so turns have 0 lag
  if (state.initialized && state.hasRigYaw) {
    const dYaw = rigYaw - state.lastRigYaw;
    if (Math.abs(dYaw) > 1e-6) {
      const cosY = Math.cos(dYaw);
      const sinY = Math.sin(dYaw);

      const rx = state.smoothedRelPos.x;
      const rz = state.smoothedRelPos.z;
      state.smoothedRelPos.x = rx * cosY + rz * sinY;
      state.smoothedRelPos.z = -rx * sinY + rz * cosY;

      const dx = state.smoothedDir.x;
      const dz = state.smoothedDir.z;
      state.smoothedDir.x = dx * cosY + dz * sinY;
      state.smoothedDir.z = -dx * sinY + dz * cosY;
    }
  }
  state.lastRigYaw = rigYaw;
  state.hasRigYaw = true;

  // 1. Hysteresis engagement/release for support hand grabbing foregrip
  if (!input.canTwoHand) {
    state.twoHandedActive = false;
    state.trackingLossTimer = 0;
    state.engagedByGrip = false;
    state.gripReleasedLatch = false;
  } else {
    const dx = input.supportHandPos.x - input.foregripWorldPos.x;
    const dy = input.supportHandPos.y - input.foregripWorldPos.y;
    const dz = input.supportHandPos.z - input.foregripWorldPos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (state.twoHandedActive) {
      if (!input.supportHandTracked) {
        state.trackingLossTimer += safeDt;
        if (state.trackingLossTimer > config.trackingLossGraceSec) {
          state.twoHandedActive = false;
          state.engagedByGrip = false;
        }
      } else {
        state.trackingLossTimer = 0;
        if (!state.engagedByGrip && input.supportHandGrip >= config.gripEngageThreshold) {
          state.engagedByGrip = true;
        }

        const gripReleased =
          state.engagedByGrip && input.supportHandGrip < config.gripReleaseThreshold;
        const pulledAway = dist > config.foregripReleaseRadiusM;

        if (gripReleased) {
          state.twoHandedActive = false;
          state.engagedByGrip = false;
          state.gripReleasedLatch = true;
        } else if (pulledAway) {
          state.twoHandedActive = false;
          state.engagedByGrip = false;
        }
      }
    } else {
      state.trackingLossTimer = 0;
      if (
        dist > config.foregripEngageRadiusM + 0.04 ||
        input.supportHandGrip >= config.gripEngageThreshold
      ) {
        state.gripReleasedLatch = false;
      }

      if (input.supportHandTracked) {
        const gripEngage =
          input.supportHandGrip >= config.gripEngageThreshold &&
          dist <= config.foregripGripEngageRadiusM;
        const proximityEngage =
          !state.gripReleasedLatch && dist <= config.foregripEngageRadiusM;

        if (gripEngage) {
          state.twoHandedActive = true;
          state.engagedByGrip = true;
        } else if (proximityEngage) {
          state.twoHandedActive = true;
          state.engagedByGrip = false;
        }
      }
    }
  }

  const targetRelX = input.dominantHandPos.x - input.headWorldPos.x;
  const targetRelY = input.dominantHandPos.y - input.headWorldPos.y;
  const targetRelZ = input.dominantHandPos.z - input.headWorldPos.z;

  // 2. One-handed pass-through (no smoothing lag when hip/single-handing)
  if (!state.twoHandedActive) {
    const fLen =
      Math.hypot(
        input.dominantHandForward.x,
        input.dominantHandForward.y,
        input.dominantHandForward.z
      ) || 1;
    const fx = input.dominantHandForward.x / fLen;
    const fy = input.dominantHandForward.y / fLen;
    const fz = input.dominantHandForward.z / fLen;

    state.smoothedRelPos.x = targetRelX;
    state.smoothedRelPos.y = targetRelY;
    state.smoothedRelPos.z = targetRelZ;
    state.smoothedPos.x = input.dominantHandPos.x;
    state.smoothedPos.y = input.dominantHandPos.y;
    state.smoothedPos.z = input.dominantHandPos.z;
    state.smoothedDir.x = fx;
    state.smoothedDir.y = fy;
    state.smoothedDir.z = fz;
    state.shoulderBlend = 0;
    state.initialized = true;

    out.twoHandedActive = false;
    out.weaponPos.x = input.dominantHandPos.x;
    out.weaponPos.y = input.dominantHandPos.y;
    out.weaponPos.z = input.dominantHandPos.z;
    out.aimDir.x = fx;
    out.aimDir.y = fy;
    out.aimDir.z = fz;
    out.shoulderBlend = 0;
    return out;
  }

  // 3. Virtual shoulder anchor blend (horizontal XZ cheek-weld stabilization; never pulls rearY down!)
  computeVirtualShoulderPos(input.headWorldPos, input.torsoYaw, input.dominantHand, _shoulderPos);
  const sdx = input.dominantHandPos.x - _shoulderPos.x;
  const sdy = input.dominantHandPos.y - _shoulderPos.y;
  const sdz = input.dominantHandPos.z - _shoulderPos.z;
  const distToShoulder = Math.hypot(sdx, sdy, sdz);

  const shoulderBlend =
    clamp(1 - distToShoulder / config.shoulderSnapRadiusM, 0, 1) * config.shoulderBlendMax;
  state.shoulderBlend = shoulderBlend;

  // Rear virtual stock anchor stabilizes horizontally toward virtual shoulder pocket while keeping
  // rearY at dominantHandPos.y so raising the rifle to eye-level ADS never pitches the barrel upward.
  const rearX = input.dominantHandPos.x + (_shoulderPos.x - input.dominantHandPos.x) * shoulderBlend;
  const rearY = input.dominantHandPos.y;
  const rearZ = input.dominantHandPos.z + (_shoulderPos.z - input.dominantHandPos.z) * shoulderBlend;

  // Direction from rear anchor toward support hand (foregrip)
  let rawDirX: number;
  let rawDirY: number;
  let rawDirZ: number;

  if (!input.supportHandTracked && state.initialized) {
    // Hold last valid aim axis across brief Quest 3 occlusion grace window
    rawDirX = state.smoothedDir.x;
    rawDirY = state.smoothedDir.y;
    rawDirZ = state.smoothedDir.z;
  } else {
    rawDirX = input.supportHandPos.x - rearX;
    rawDirY = input.supportHandPos.y - rearY;
    rawDirZ = input.supportHandPos.z - rearZ;
    const rawLen = Math.hypot(rawDirX, rawDirY, rawDirZ);

    if (rawLen > 0.06) {
      rawDirX /= rawLen;
      rawDirY /= rawLen;
      rawDirZ /= rawLen;

      // Compensate for the weapon's local grip-to-foregrip vertical offset (`foregripOffsetY`)
      // so holding a rifle naturally (pistol grip lower, foregrip ~4-6 cm higher) keeps the barrel level.
      const foregripOffsetY = input.foregripOffsetY ?? 0;
      if (Math.abs(foregripOffsetY) > 1e-5) {
        let refUpX = 0;
        let refUpY = 1;
        let refUpZ = 0;
        if (input.dominantHandUp) {
          const uLen = Math.hypot(
            input.dominantHandUp.x,
            input.dominantHandUp.y,
            input.dominantHandUp.z
          );
          if (uLen > 1e-4) {
            refUpX = input.dominantHandUp.x / uLen;
            refUpY = input.dominantHandUp.y / uLen;
            refUpZ = input.dominantHandUp.z / uLen;
          }
        }

        // Orthonormal up perpendicular to rawDir in the weapon pitch plane
        const dotUp = refUpX * rawDirX + refUpY * rawDirY + refUpZ * rawDirZ;
        let upX = refUpX - dotUp * rawDirX;
        let upY = refUpY - dotUp * rawDirY;
        let upZ = refUpZ - dotUp * rawDirZ;
        const upLen = Math.hypot(upX, upY, upZ);
        if (upLen > 1e-4) {
          upX /= upLen;
          upY /= upLen;
          upZ /= upLen;

          const sinTheta = clamp(foregripOffsetY / rawLen, -0.45, 0.45);
          const cosTheta = Math.sqrt(1 - sinTheta * sinTheta);
          const cx = rawDirX * cosTheta - upX * sinTheta;
          const cy = rawDirY * cosTheta - upY * sinTheta;
          const cz = rawDirZ * cosTheta - upZ * sinTheta;
          const cLen = Math.hypot(cx, cy, cz) || 1;
          rawDirX = cx / cLen;
          rawDirY = cy / cLen;
          rawDirZ = cz / cLen;
        }
      }
    } else {
      // Fallback if hands are overlapping
      const fLen =
        Math.hypot(
          input.dominantHandForward.x,
          input.dominantHandForward.y,
          input.dominantHandForward.z
        ) || 1;
      rawDirX = input.dominantHandForward.x / fLen;
      rawDirY = input.dominantHandForward.y / fLen;
      rawDirZ = input.dominantHandForward.z / fLen;
    }
  }

  // 4. Head-relative exponential smoothing (zero locomotion lag when walking, filters controller jitter)
  if (!state.initialized) {
    state.smoothedRelPos.x = targetRelX;
    state.smoothedRelPos.y = targetRelY;
    state.smoothedRelPos.z = targetRelZ;
    state.smoothedDir.x = rawDirX;
    state.smoothedDir.y = rawDirY;
    state.smoothedDir.z = rawDirZ;
    state.initialized = true;
  } else {
    const posAlpha = 1 - Math.exp(-config.positionSmoothRate * safeDt);
    const dirAlpha = 1 - Math.exp(-config.directionSmoothRate * safeDt);

    state.smoothedRelPos.x += (targetRelX - state.smoothedRelPos.x) * posAlpha;
    state.smoothedRelPos.y += (targetRelY - state.smoothedRelPos.y) * posAlpha;
    state.smoothedRelPos.z += (targetRelZ - state.smoothedRelPos.z) * posAlpha;

    let nx = state.smoothedDir.x + (rawDirX - state.smoothedDir.x) * dirAlpha;
    let ny = state.smoothedDir.y + (rawDirY - state.smoothedDir.y) * dirAlpha;
    let nz = state.smoothedDir.z + (rawDirZ - state.smoothedDir.z) * dirAlpha;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    state.smoothedDir.x = nx;
    state.smoothedDir.y = ny;
    state.smoothedDir.z = nz;
  }

  state.smoothedPos.x = input.headWorldPos.x + state.smoothedRelPos.x;
  state.smoothedPos.y = input.headWorldPos.y + state.smoothedRelPos.y;
  state.smoothedPos.z = input.headWorldPos.z + state.smoothedRelPos.z;

  out.twoHandedActive = true;
  out.weaponPos.x = state.smoothedPos.x;
  out.weaponPos.y = state.smoothedPos.y;
  out.weaponPos.z = state.smoothedPos.z;
  out.aimDir.x = state.smoothedDir.x;
  out.aimDir.y = state.smoothedDir.y;
  out.aimDir.z = state.smoothedDir.z;
  out.shoulderBlend = shoulderBlend;
  return out;
}
