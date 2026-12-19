import type { DominantHand, HolsterSlot, Quat, Vec3 } from '@core/types';
import { ALL_HOLSTER_SLOTS } from './weaponCatalog';

/** 45 deg deadzone: virtual torso ignores small head glances inside +-45 deg */
export const TORSO_DEADZONE_RAD = (45 * Math.PI) / 180; // ~0.785398 rad

/** -35 deg pitch freeze: looking down at waist/chest locks torso yaw so holster never runs away */
export const TORSO_PITCH_FREEZE_RAD = (-35 * Math.PI) / 180; // ~-0.610865 rad

export const TORSO_FOLLOW_RATE_IDLE = 6.5;
export const TORSO_FOLLOW_RATE_MOVING = 9.0;
export const HOLSTER_GRAB_RADIUS_M = 0.24;

export interface HeadYawPitch {
  yaw: number;
  pitch: number;
}

export type HolsterSlotPositions = Record<HolsterSlot, Vec3>;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Normalizes an angle in radians to (-PI, PI].
 */
export function normalizeAngleRad(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Extracts world-space yaw (0 facing -Z, positive CCW left) and pitch (positive up, negative down)
 * from a world-space head quaternion without allocations.
 */
export function extractHeadYawPitch(headWorldQuat: Quat, out: HeadYawPitch): HeadYawPitch {
  const { x, y, z, w } = headWorldQuat;
  // Rotate forward (0, 0, -1) by headWorldQuat
  const fx = -2 * (x * z + w * y);
  const fy = -2 * (y * z - w * x);
  const fz = -(1 - 2 * (x * x + y * y));

  out.pitch = Math.asin(clamp(fy, -1, 1));
  const horizLen = Math.hypot(fx, fz);
  if (horizLen > 1e-4) {
    // At yaw = 0, forward = (0, 0, -1); at yaw = +PI/2, forward = (-1, 0, 0)
    out.yaw = Math.atan2(-fx, -fz);
  }
  return out;
}

/**
 * Smart virtual torso yaw controller:
 * - Freezes completely when looking down (`headPitch < -35 deg`) so the waist holster never escapes.
 * - While stationary, holds steady inside a +-45 deg deadzone around the head yaw.
 * - Outside the deadzone or while moving, smoothly aligns toward the head yaw.
 */
export function updateVirtualTorsoYaw(
  currentTorsoYaw: number,
  headYaw: number,
  headPitch: number,
  isMoving: boolean,
  dt: number
): number {
  const safeDt = clamp(dt, 0.001, 0.1);

  // Pitch freeze: never rotate torso while player looks down toward waist/holster
  if (headPitch < TORSO_PITCH_FREEZE_RAD) {
    return normalizeAngleRad(currentTorsoYaw);
  }

  const diff = normalizeAngleRad(headYaw - currentTorsoYaw);

  if (isMoving) {
    const alpha = 1 - Math.exp(-TORSO_FOLLOW_RATE_MOVING * safeDt);
    return normalizeAngleRad(currentTorsoYaw + diff * alpha);
  }

  // Stationary deadzone
  if (Math.abs(diff) <= TORSO_DEADZONE_RAD) {
    return normalizeAngleRad(currentTorsoYaw);
  }

  // Pull smoothly toward the edge of the deadzone
  const excess = diff - Math.sign(diff) * TORSO_DEADZONE_RAD;
  const alpha = 1 - Math.exp(-TORSO_FOLLOW_RATE_IDLE * safeDt);
  return normalizeAngleRad(currentTorsoYaw + excess * alpha);
}

export function createHolsterSlotPositions(): HolsterSlotPositions {
  return {
    primary: { x: 0, y: 0, z: 0 },
    secondary: { x: 0, y: 0, z: 0 },
    melee: { x: 0, y: 0, z: 0 },
    bomb: { x: 0, y: 0, z: 0 },
  };
}

/**
 * Computes torso-local offsets for the 4 body holster slots relative to floor anchor
 * `(headWorldX, playerFootY, headWorldZ)` in torso space (-Z forward, +X right, +Y up):
 * - `primary`: dominant shoulder (rifle)
 * - `secondary`: dominant hip (pistol)
 * - `melee`: non-dominant hip (knife)
 * - `bomb`: lower/mid back (C4)
 */
export function computeHolsterSlotLocalPositions(
  dominantHand: DominantHand,
  standingHeight: number,
  crouchRatio: number,
  out: HolsterSlotPositions = createHolsterSlotPositions()
): HolsterSlotPositions {
  const domSign = dominantHand === 'right' ? 1 : -1;
  const safeStanding = clamp(standingHeight, 1.2, 2.2);
  const crouchT = clamp(crouchRatio, 0, 1);

  // Shrink vertical slot heights smoothly as player crouches
  const effectiveHeight = safeStanding * (1 - 0.36 * crouchT);
  const shoulderY = effectiveHeight * 0.81;
  const hipY = effectiveHeight * 0.54;
  const backY = effectiveHeight * 0.65;

  // Dominant shoulder (primary rifle)
  out.primary.x = domSign * 0.22;
  out.primary.y = shoulderY;
  out.primary.z = 0.12;

  // Dominant hip (secondary pistol)
  out.secondary.x = domSign * 0.23;
  out.secondary.y = hipY;
  out.secondary.z = -0.02;

  // Non-dominant hip (melee knife)
  out.melee.x = -domSign * 0.23;
  out.melee.y = hipY;
  out.melee.z = -0.02;

  // Back (C4)
  out.bomb.x = 0;
  out.bomb.y = backY;
  out.bomb.z = 0.22;

  return out;
}

/**
 * Transforms torso-local slot positions to world space using the torso anchor `(headX, footY, headZ)`
 * and `torsoYaw` without heap allocations.
 */
export function computeHolsterSlotWorldPositions(
  torsoAnchorPos: Vec3,
  torsoYaw: number,
  localPositions: HolsterSlotPositions,
  out: HolsterSlotPositions
): HolsterSlotPositions {
  const cosY = Math.cos(torsoYaw);
  const sinY = Math.sin(torsoYaw);

  for (let i = 0; i < ALL_HOLSTER_SLOTS.length; i++) {
    const slot = ALL_HOLSTER_SLOTS[i];
    const loc = localPositions[slot];
    const dst = out[slot];
    dst.x = torsoAnchorPos.x + loc.x * cosY + loc.z * sinY;
    dst.y = torsoAnchorPos.y + loc.y;
    dst.z = torsoAnchorPos.z - loc.x * sinY + loc.z * cosY;
  }

  return out;
}

/**
 * Finds the nearest valid holster slot within `grabRadiusM` of `handWorldPos`.
 */
export function findNearestHolsterSlot(
  handWorldPos: Vec3,
  slotWorldPositions: HolsterSlotPositions,
  filledSlots: Readonly<Record<HolsterSlot, boolean>>,
  grabRadiusM = HOLSTER_GRAB_RADIUS_M
): HolsterSlot | null {
  const maxDistSq = grabRadiusM * grabRadiusM;
  let bestSlot: HolsterSlot | null = null;
  let bestDistSq = maxDistSq;

  for (let i = 0; i < ALL_HOLSTER_SLOTS.length; i++) {
    const slot = ALL_HOLSTER_SLOTS[i];
    if (!filledSlots[slot]) continue;

    const p = slotWorldPositions[slot];
    const dx = handWorldPos.x - p.x;
    const dy = handWorldPos.y - p.y;
    const dz = handWorldPos.z - p.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq <= bestDistSq) {
      bestDistSq = distSq;
      bestSlot = slot;
    }
  }

  return bestSlot;
}

export interface HolsterInteractionInput {
  quickSlot: HolsterSlot | null;
  dominantHandPos: Vec3;
  dominantGripPressed: boolean;
  dominantGripEdge: boolean;
  slotWorldPositions: HolsterSlotPositions;
  filledSlots: Readonly<Record<HolsterSlot, boolean>>;
  activeSlot: HolsterSlot;
  grabRadiusM?: number;
}

export interface HolsterInteractionResult {
  /** Non-null when the active slot should switch to this slot */
  requestedSlot: HolsterSlot | null;
  /** Slot currently highlighted by hand proximity (for subtle diegetic VR cue) */
  hoveredSlot: HolsterSlot | null;
}

/**
 * Resolves Desktop quickSlot (1-4) and VR hand-to-holster grip swaps cleanly.
 */
export function resolveHolsterInteraction(
  input: HolsterInteractionInput,
  out: HolsterInteractionResult
): HolsterInteractionResult {
  out.requestedSlot = null;
  out.hoveredSlot = findNearestHolsterSlot(
    input.dominantHandPos,
    input.slotWorldPositions,
    input.filledSlots,
    input.grabRadiusM ?? HOLSTER_GRAB_RADIUS_M
  );

  // 1. Desktop quick-slot keys (1-4)
  if (input.quickSlot && input.filledSlots[input.quickSlot]) {
    if (input.quickSlot !== input.activeSlot) {
      out.requestedSlot = input.quickSlot;
    }
    return out;
  }

  // 2. VR holster draw/swap on dominant hand grip edge near a filled slot
  if (input.dominantGripEdge && out.hoveredSlot && out.hoveredSlot !== input.activeSlot) {
    out.requestedSlot = out.hoveredSlot;
  }

  return out;
}
