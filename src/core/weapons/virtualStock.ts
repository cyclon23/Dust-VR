import type { DominantHand, Vec3 } from '@core/types';

export interface VirtualStockConfig {
  /** Distance from support hand to weapon foregrip to engage two-handed hold (m) */
  foregripEngageRadiusM: number;
  /** Distance from support hand to weapon foregrip before releasing two-handed hold (m) */
  foregripReleaseRadiusM: number;
  /** Distance from dominant hand to virtual shoulder pocket where stock anchoring engages (m) */
  shoulderSnapRadiusM: number;
  /** Maximum blend toward virtual shoulder pocket [0..1] to stabilize cheek-weld aiming */
  shoulderBlendMax: number;
  /** Exponential smoothing rate for weapon position when two-handing (1/s) */
  positionSmoothRate: number;
  /** Exponential smoothing rate for aim direction to filter Quest 3 occlusion jitter (1/s) */
  directionSmoothRate: number;
}

export const DEFAULT_VIRTUAL_STOCK_CONFIG: Readonly<VirtualStockConfig> = {
  foregripEngageRadiusM: 0.22,
  foregripReleaseRadiusM: 0.34,
  shoulderSnapRadiusM: 0.38,
  shoulderBlendMax: 0.48,
  positionSmoothRate: 26,
  directionSmoothRate: 18,
};

export interface VirtualStockState {
  twoHandedActive: boolean;
  initialized: boolean;
  smoothedPos: Vec3;
  smoothedDir: Vec3;
  shoulderBlend: number;
}

export interface VirtualStockInput {
  canTwoHand: boolean;
  dominantHandPos: Vec3;
  dominantHandForward: Vec3;
  supportHandPos: Vec3;
  supportHandGrip: number; // 0..1
  supportHandTracked: boolean;
  foregripWorldPos: Vec3;
  headWorldPos: Vec3;
  torsoYaw: number;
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
    smoothedDir: { x: 0, y: 0, z: -1 },
    shoulderBlend: 0,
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
 * Pure two-handed virtual stock solver with hysteresis & Quest 3 occlusion jitter smoothing.
 * Zero heap allocations per call.
 */
export function stepVirtualStock(
  input: VirtualStockInput,
  dt: number,
  state: VirtualStockState,
  out: VirtualStockResult,
  config: VirtualStockConfig = DEFAULT_VIRTUAL_STOCK_CONFIG
): VirtualStockResult {
  const safeDt = clamp(dt, 0.001, 0.1);

  // 1. Hysteresis engagement for support hand grabbing foregrip
  if (!input.canTwoHand || !input.supportHandTracked || input.supportHandGrip < 0.5) {
    state.twoHandedActive = false;
  } else {
    const dx = input.supportHandPos.x - input.foregripWorldPos.x;
    const dy = input.supportHandPos.y - input.foregripWorldPos.y;
    const dz = input.supportHandPos.z - input.foregripWorldPos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (!state.twoHandedActive) {
      if (dist <= config.foregripEngageRadiusM) {
        state.twoHandedActive = true;
      }
    } else if (dist > config.foregripReleaseRadiusM) {
      state.twoHandedActive = false;
    }
  }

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

  // 3. Virtual shoulder anchor blend when dominant hand is close to chest/cheek
  computeVirtualShoulderPos(input.headWorldPos, input.torsoYaw, input.dominantHand, _shoulderPos);
  const sdx = input.dominantHandPos.x - _shoulderPos.x;
  const sdy = input.dominantHandPos.y - _shoulderPos.y;
  const sdz = input.dominantHandPos.z - _shoulderPos.z;
  const distToShoulder = Math.hypot(sdx, sdy, sdz);

  const shoulderBlend =
    clamp(1 - distToShoulder / config.shoulderSnapRadiusM, 0, 1) * config.shoulderBlendMax;
  state.shoulderBlend = shoulderBlend;

  // Rear virtual stock anchor blends dominant hand toward virtual shoulder pocket
  const rearX = input.dominantHandPos.x + (_shoulderPos.x - input.dominantHandPos.x) * shoulderBlend;
  const rearY = input.dominantHandPos.y + (_shoulderPos.y - input.dominantHandPos.y) * shoulderBlend;
  const rearZ = input.dominantHandPos.z + (_shoulderPos.z - input.dominantHandPos.z) * shoulderBlend;

  // Direction from rear anchor toward support hand (foregrip)
  let rawDirX = input.supportHandPos.x - rearX;
  let rawDirY = input.supportHandPos.y - rearY;
  let rawDirZ = input.supportHandPos.z - rearZ;
  const rawLen = Math.hypot(rawDirX, rawDirY, rawDirZ);

  if (rawLen > 0.06) {
    rawDirX /= rawLen;
    rawDirY /= rawLen;
    rawDirZ /= rawLen;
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

  // 4. Frame-rate independent exponential smoothing to filter Quest 3 controller occlusion jitter
  if (!state.initialized) {
    state.smoothedPos.x = input.dominantHandPos.x;
    state.smoothedPos.y = input.dominantHandPos.y;
    state.smoothedPos.z = input.dominantHandPos.z;
    state.smoothedDir.x = rawDirX;
    state.smoothedDir.y = rawDirY;
    state.smoothedDir.z = rawDirZ;
    state.initialized = true;
  } else {
    const posAlpha = 1 - Math.exp(-config.positionSmoothRate * safeDt);
    const dirAlpha = 1 - Math.exp(-config.directionSmoothRate * safeDt);

    state.smoothedPos.x += (input.dominantHandPos.x - state.smoothedPos.x) * posAlpha;
    state.smoothedPos.y += (input.dominantHandPos.y - state.smoothedPos.y) * posAlpha;
    state.smoothedPos.z += (input.dominantHandPos.z - state.smoothedPos.z) * posAlpha;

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
