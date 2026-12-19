import type { ComfortSettings, InputPoseState, NoiseEvent, Quat, Team, Vec3 } from '@core/types';
import type { ColliderBox } from '@world/map/dust2Layout';

export const CAPSULE_STANDING_HEIGHT = 1.7;
export const CAPSULE_CROUCH_HEIGHT = 1.02;
export const CAPSULE_RADIUS = 0.28;

export const RUN_SPEED_MPS = 4.6;
export const STEALTH_SPEED_MPS = 2.15;
export const CROUCH_SPEED_MPS = 1.75;

export const GRAVITY_MPS2 = 9.81;
export const JUMP_VELOCITY_MPS = 4.85;
export const MAX_FALL_SPEED_MPS = 22.0;
export const AUTOSTEP_MAX_HEIGHT_M = 0.35;

export const CROUCH_START_RATIO = 0.82;
export const CROUCH_FULL_RATIO = 0.55;
export const CROUCH_STEALTH_THRESHOLD = 0.35;

export const PHYSICAL_JUMP_VEL_Y_MPS = 1.35;
export const PHYSICAL_JUMP_HEIGHT_MARGIN_M = 0.08;
export const JUMP_COOLDOWN_SEC = 0.45;
export const STANDUP_JUMP_SUPPRESS_SEC = 0.35;

export const MOVE_DEADZONE = 0.06;
export const STEALTH_AXIS_THRESHOLD = 0.5;

export const SNAP_TURN_ENGAGE_THRESHOLD = 0.72;
export const SNAP_TURN_RELEASE_THRESHOLD = 0.35;
export const SMOOTH_TURN_DEADZONE = 0.15;

export const FOOTSTEP_STRIDE_M = 2.05;
export const FOOTSTEP_NOISE_RADIUS_M = 14.0;

export const HEAD_WALL_RADIUS_M = 0.16;
export const WALL_FADE_START_M = 0.01;
export const WALL_FADE_FULL_M = 0.12;
export const MAX_HEAD_WALL_PUSHBACK_M = 0.35;

export interface LocomotionState {
  verticalVelocity: number;
  jumpCooldownTimer: number;
  standupSuppressTimer: number;
  prevJumpBtn: boolean;
  snapTurnLatched: boolean;
  footstepDistanceAccum: number;
  rigYaw: number;
  vignetteIntensity: number;
  crouchRatio: number;
  isStealth: boolean;
}

export interface LocomotionStepResult {
  desiredDelta: Vec3;
  turnDeltaRad: number;
  crouchRatio: number;
  capsuleHeight: number;
  capsuleHalfHeight: number;
  isStealth: boolean;
  jumped: boolean;
  horizontalSpeed: number;
  shouldEmitFootstep: boolean;
  footstepRadius: number;
  vignetteIntensity: number;
}

export interface AntiWallhackResult {
  penetration: number;
  wallFade: number;
  pushback: Vec3;
}

export function createLocomotionState(initialYaw = 0): LocomotionState {
  return {
    verticalVelocity: 0,
    jumpCooldownTimer: 0,
    standupSuppressTimer: 0,
    prevJumpBtn: false,
    snapTurnLatched: false,
    footstepDistanceAccum: 0,
    rigYaw: initialYaw,
    vignetteIntensity: 0,
    crouchRatio: 0,
    isStealth: false,
  };
}

export function createLocomotionStepResult(): LocomotionStepResult {
  return {
    desiredDelta: { x: 0, y: 0, z: 0 },
    turnDeltaRad: 0,
    crouchRatio: 0,
    capsuleHeight: CAPSULE_STANDING_HEIGHT,
    capsuleHalfHeight: computeCapsuleHalfHeight(CAPSULE_STANDING_HEIGHT),
    isStealth: false,
    jumped: false,
    horizontalSpeed: 0,
    shouldEmitFootstep: false,
    footstepRadius: FOOTSTEP_NOISE_RADIUS_M,
    vignetteIntensity: 0,
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Computes continuous crouch ratio in [0..1] from physical HMD height relative
 * to calibrated standingHeight (0.82 -> 0.55) with optional button fallback.
 */
export function computeCrouchRatio(
  headY: number,
  standingHeight: number,
  crouchBtn: boolean
): number {
  if (crouchBtn) return 1;
  const safeStanding = Math.max(1.2, standingHeight);
  const ratio = headY / safeStanding;
  if (ratio >= CROUCH_START_RATIO) return 0;
  if (ratio <= CROUCH_FULL_RATIO) return 1;
  return (CROUCH_START_RATIO - ratio) / (CROUCH_START_RATIO - CROUCH_FULL_RATIO);
}

/**
 * Dynamically shrinks physical capsule height from 1.70 m (standing) to 1.02 m (crouched).
 */
export function computeCapsuleHeight(crouchRatio: number): number {
  const t = clamp(crouchRatio, 0, 1);
  return CAPSULE_STANDING_HEIGHT + (CAPSULE_CROUCH_HEIGHT - CAPSULE_STANDING_HEIGHT) * t;
}

/**
 * Converts total capsule height to Rapier's halfHeight parameter (`2 * halfHeight + 2 * radius = height`).
 */
export function computeCapsuleHalfHeight(
  capsuleHeight: number,
  radius = CAPSULE_RADIUS
): number {
  return Math.max(0.05, (capsuleHeight - 2 * radius) * 0.5);
}

/**
 * Evaluates analog stealth state:
 * - Crouched (ratio >= 0.35) -> always stealth (silent movement)
 * - Moving with moveAxis magnitude < 0.5 -> stealth walk (no footstep NoiseEvents)
 * - Standing still (<= deadzone) -> not stealth stance (silent anyway since speed = 0)
 * - Running (axisMag >= 0.5 while standing) -> loud (emits periodic NoiseEvents)
 */
export function computeIsStealth(axisMagnitude: number, crouchRatio: number): boolean {
  if (crouchRatio >= CROUCH_STEALTH_THRESHOLD) return true;
  if (axisMagnitude > MOVE_DEADZONE && axisMagnitude < STEALTH_AXIS_THRESHOLD) return true;
  return false;
}

/**
 * Computes horizontal movement speed (m/s) respecting analog stealth, running, and crouch penalties.
 */
export function computeMoveSpeed(axisMagnitude: number, crouchRatio: number): number {
  const mag = clamp(axisMagnitude, 0, 1);
  if (mag <= MOVE_DEADZONE) return 0;

  let standingSpeed: number;
  if (mag < STEALTH_AXIS_THRESHOLD) {
    standingSpeed = (mag / STEALTH_AXIS_THRESHOLD) * STEALTH_SPEED_MPS;
  } else {
    const runT = (mag - STEALTH_AXIS_THRESHOLD) / (1 - STEALTH_AXIS_THRESHOLD);
    standingSpeed = STEALTH_SPEED_MPS + runT * (RUN_SPEED_MPS - STEALTH_SPEED_MPS);
  }

  const crouchT = clamp(crouchRatio, 0, 1);
  const crouchCap = CROUCH_SPEED_MPS * mag;
  return standingSpeed + (crouchCap - standingSpeed) * crouchT;
}

/**
 * Computes assisted turn delta (radians) from right stick axis according to ComfortSettings.
 * Positive turnAxis (pushing right) produces negative yaw delta (clockwise from above).
 * Snap turn uses hysteresis (engage >= 0.72, release <= 0.35) to prevent double-snaps.
 */
export function computeTurnDeltaRad(
  turnAxis: number,
  settings: ComfortSettings,
  dt: number,
  state: LocomotionState
): number {
  const absAxis = Math.abs(turnAxis);

  if (settings.turnMode === 'snap') {
    if (state.snapTurnLatched) {
      if (absAxis <= SNAP_TURN_RELEASE_THRESHOLD) {
        state.snapTurnLatched = false;
      }
      return 0;
    }

    if (absAxis >= SNAP_TURN_ENGAGE_THRESHOLD) {
      state.snapTurnLatched = true;
      const angleRad = (settings.snapAngleDeg * Math.PI) / 180;
      return -Math.sign(turnAxis) * angleRad;
    }
    return 0;
  }

  // Smooth turn mode
  state.snapTurnLatched = false;
  if (absAxis <= SMOOTH_TURN_DEADZONE) return 0;
  const speedRad = (settings.smoothTurnSpeedDeg * Math.PI) / 180;
  return -turnAxis * speedRad * dt;
}

/**
 * Extracts normalized horizontal forward vector (XZ plane) from a quaternion + rigYaw
 * without allocating any objects.
 */
export function extractForwardXZ(quat: Quat, rigYaw: number, out: Vec3): void {
  const { x, y, z, w } = quat;
  // Rotate (0, 0, -1) by quaternion:
  // v' = v + 2 * cross(q.xyz, cross(q.xyz, v) + w * v)
  let lx = -2 * (x * z + w * y);
  let lz = -(1 - 2 * (x * x + y * y));

  let len = Math.hypot(lx, lz);
  if (len < 1e-4) {
    // Fallback when looking straight up/down: use rotated +Y axis projected to XZ
    const ly = 2 * (y * z - w * x);
    lx = 2 * (x * y - w * z);
    lz = ly < 0 ? -(1 - 2 * (x * x + z * z)) : 1 - 2 * (x * x + z * z);
    len = Math.hypot(lx, lz);
    if (len < 1e-4) {
      lx = 0;
      lz = -1;
      len = 1;
    }
  }

  lx /= len;
  lz /= len;

  if (Math.abs(rigYaw) > 1e-6) {
    const cosY = Math.cos(rigYaw);
    const sinY = Math.sin(rigYaw);
    out.x = lx * cosY + lz * sinY;
    out.y = 0;
    out.z = -lx * sinY + lz * cosY;
  } else {
    out.x = lx;
    out.y = 0;
    out.z = lz;
  }
}

/**
 * Pure anti-wallhack mapping: given a positive penetration depth and outward normal,
 * computes screen wallFade [0..1] and horizontal pushback vector.
 */
export function computeAntiWallhack(
  penetrationDepth: number,
  outwardNormal: Vec3,
  outPushback?: Vec3
): AntiWallhackResult {
  const pushback = outPushback ?? { x: 0, y: 0, z: 0 };

  if (penetrationDepth <= 0) {
    pushback.x = 0;
    pushback.y = 0;
    pushback.z = 0;
    return { penetration: 0, wallFade: 0, pushback };
  }

  const wallFade = clamp(
    (penetrationDepth - WALL_FADE_START_M) / (WALL_FADE_FULL_M - WALL_FADE_START_M),
    0,
    1
  );

  const clampedPush = Math.min(penetrationDepth, MAX_HEAD_WALL_PUSHBACK_M);
  const nLen = Math.hypot(outwardNormal.x, outwardNormal.z);
  if (nLen > 1e-6) {
    pushback.x = (outwardNormal.x / nLen) * clampedPush;
    pushback.y = 0;
    pushback.z = (outwardNormal.z / nLen) * clampedPush;
  } else {
    pushback.x = 0;
    pushback.y = 0;
    pushback.z = 0;
  }

  return {
    penetration: penetrationDepth,
    wallFade,
    pushback,
  };
}

const _tmpNormal: Vec3 = { x: 0, y: 0, z: 0 };
const _tmpForward: Vec3 = { x: 0, y: 0, z: -1 };

/**
 * Tests the player's world-space head sphere against axis-aligned world walls/cover
 * to detect wall-peeking attempts and return wallFade [0..1] + horizontal pushback.
 * Zero heap allocations when `outResult` is provided.
 */
export function resolveHeadWallCollision(
  headWorldPos: Vec3,
  wallBoxes: readonly ColliderBox[],
  headRadius = HEAD_WALL_RADIUS_M,
  outResult?: AntiWallhackResult
): AntiWallhackResult {
  const result = outResult ?? {
    penetration: 0,
    wallFade: 0,
    pushback: { x: 0, y: 0, z: 0 },
  };

  let maxPen = 0;
  let accumPushX = 0;
  let accumPushZ = 0;

  for (let i = 0; i < wallBoxes.length; i++) {
    const b = wallBoxes[i];
    if (!b.blocksWallhack) continue;

    // Vertical overlap check first (fast reject for crouch cover below head or roofs above)
    if (headWorldPos.y + headRadius <= b.min.y || headWorldPos.y - headRadius >= b.max.y) {
      continue;
    }

    // Closest point on AABB XZ to head center
    const closestX = clamp(headWorldPos.x, b.min.x, b.max.x);
    const closestZ = clamp(headWorldPos.z, b.min.z, b.max.z);

    const dx = headWorldPos.x - closestX;
    const dz = headWorldPos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= headRadius * headRadius) continue;

    let pen = 0;
    let nx = 0;
    let nz = 0;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      pen = headRadius - dist;
      nx = dx / dist;
      nz = dz / dist;
    } else {
      // Head center is strictly inside the wall box -> push out along nearest XZ face
      const distLeft = headWorldPos.x - b.min.x;
      const distRight = b.max.x - headWorldPos.x;
      const distFront = headWorldPos.z - b.min.z;
      const distBack = b.max.z - headWorldPos.z;

      const minFace = Math.min(distLeft, distRight, distFront, distBack);
      pen = minFace + headRadius;
      if (minFace === distLeft) {
        nx = -1;
      } else if (minFace === distRight) {
        nx = 1;
      } else if (minFace === distFront) {
        nz = -1;
      } else {
        nz = 1;
      }
    }

    if (pen > maxPen) {
      maxPen = pen;
    }
    accumPushX += nx * pen;
    accumPushZ += nz * pen;
  }

  if (maxPen <= 0) {
    result.penetration = 0;
    result.wallFade = 0;
    result.pushback.x = 0;
    result.pushback.y = 0;
    result.pushback.z = 0;
    return result;
  }

  _tmpNormal.x = accumPushX;
  _tmpNormal.y = 0;
  _tmpNormal.z = accumPushZ;
  const computed = computeAntiWallhack(maxPen, _tmpNormal, result.pushback);
  result.penetration = computed.penetration;
  result.wallFade = computed.wallFade;
  return result;
}

/**
 * Pure per-frame tactical locomotion step (zero heap allocations).
 * Computes posture (physical + button crouch), physical + button jump with stand-up
 * anti-false-positive suppression, analog stealth, footstep cadence, assisted turning,
 * gravity, and desired XZ/Y displacement for Rapier's CharacterController.
 */
export function stepLocomotion(
  input: InputPoseState,
  settings: ComfortSettings,
  grounded: boolean,
  dt: number,
  state: LocomotionState,
  out: LocomotionStepResult
): LocomotionStepResult {
  const safeDt = clamp(dt, 0.001, 0.1);

  // 1. Decay timers
  if (state.jumpCooldownTimer > 0) {
    state.jumpCooldownTimer = Math.max(0, state.jumpCooldownTimer - safeDt);
  }
  if (state.standupSuppressTimer > 0) {
    state.standupSuppressTimer = Math.max(0, state.standupSuppressTimer - safeDt);
  }

  // 2. Posture (physical HMD crouch + button fallback)
  const crouchRatio = computeCrouchRatio(
    input.head.position.y,
    settings.standingHeight,
    input.crouchBtn
  );
  state.crouchRatio = crouchRatio;

  // Suppress physical jump detection briefly after standing up from a crouch
  if (crouchRatio > 0.25) {
    state.standupSuppressTimer = STANDUP_JUMP_SUPPRESS_SEC;
  }

  const capsuleHeight = computeCapsuleHeight(crouchRatio);
  const capsuleHalfHeight = computeCapsuleHalfHeight(capsuleHeight);

  // 3. Assisted turn (snap with hysteresis or smooth)
  const turnDeltaRad = computeTurnDeltaRad(input.turnAxis, settings, safeDt, state);
  state.rigYaw += turnDeltaRad;

  // 4. Horizontal locomotion basis (head-oriented by default, or left-hand oriented)
  const basisQuat =
    settings.locomotionBasis === 'hand' && input.leftHand.tracked
      ? input.leftHand.pose.quaternion
      : input.head.quaternion;

  extractForwardXZ(basisQuat, state.rigYaw, _tmpForward);
  const rightX = -_tmpForward.z;
  const rightZ = _tmpForward.x;

  const rawAxisMag = Math.hypot(input.moveAxis.x, input.moveAxis.y);
  const clampedAxisMag = Math.min(1, rawAxisMag);
  const isStealth = computeIsStealth(clampedAxisMag, crouchRatio);
  state.isStealth = isStealth;

  const moveSpeed = computeMoveSpeed(clampedAxisMag, crouchRatio);
  let vx = 0;
  let vz = 0;
  if (moveSpeed > 0 && rawAxisMag > 1e-6) {
    const normX = input.moveAxis.x / rawAxisMag;
    const normY = input.moveAxis.y / rawAxisMag;
    vx = (_tmpForward.x * normY + rightX * normX) * moveSpeed;
    vz = (_tmpForward.z * normY + rightZ * normX) * moveSpeed;
  }

  // 5. Physical jump + button fallback
  const jumpBtnEdge = input.jumpBtn && !state.prevJumpBtn;
  state.prevJumpBtn = input.jumpBtn;

  const physicalJumpTriggered =
    grounded &&
    state.jumpCooldownTimer <= 0 &&
    state.standupSuppressTimer <= 0 &&
    input.head.linearVelocity.y > PHYSICAL_JUMP_VEL_Y_MPS &&
    input.head.position.y > settings.standingHeight + PHYSICAL_JUMP_HEIGHT_MARGIN_M;

  const buttonJumpTriggered = grounded && state.jumpCooldownTimer <= 0 && jumpBtnEdge;
  const jumped = physicalJumpTriggered || buttonJumpTriggered;

  if (jumped) {
    state.verticalVelocity = JUMP_VELOCITY_MPS;
    state.jumpCooldownTimer = JUMP_COOLDOWN_SEC;
  } else if (grounded && state.verticalVelocity < 0) {
    // Small downward bias keeps Rapier's grounded contact & snap-to-ground stable
    state.verticalVelocity = -0.35;
  } else {
    state.verticalVelocity = Math.max(
      -MAX_FALL_SPEED_MPS,
      state.verticalVelocity - GRAVITY_MPS2 * safeDt
    );
  }

  // 6. Footstep noise cadence (running only; silent when stealth or crouched)
  let shouldEmitFootstep = false;
  if (grounded && !isStealth && moveSpeed > STEALTH_SPEED_MPS + 0.1) {
    state.footstepDistanceAccum += moveSpeed * safeDt;
    if (state.footstepDistanceAccum >= FOOTSTEP_STRIDE_M) {
      state.footstepDistanceAccum -= FOOTSTEP_STRIDE_M;
      shouldEmitFootstep = true;
    }
  } else if (!grounded || moveSpeed <= MOVE_DEADZONE) {
    // Keep partial stride from immediately triggering on next tiny nudge
    state.footstepDistanceAccum = Math.min(state.footstepDistanceAccum, FOOTSTEP_STRIDE_M * 0.5);
  }

  // 7. Comfort vignette (optional tunneling on artificial locomotion / smooth turn)
  const targetVignette = settings.vignetteEnabled
    ? clamp(
        (moveSpeed / RUN_SPEED_MPS) * 0.35 +
          (settings.turnMode === 'smooth' ? Math.abs(input.turnAxis) * 0.25 : 0),
        0,
        0.55
      )
    : 0;
  state.vignetteIntensity +=
    (targetVignette - state.vignetteIntensity) * Math.min(1, safeDt * 10);

  out.desiredDelta.x = vx * safeDt;
  out.desiredDelta.y = state.verticalVelocity * safeDt;
  out.desiredDelta.z = vz * safeDt;
  out.turnDeltaRad = turnDeltaRad;
  out.crouchRatio = crouchRatio;
  out.capsuleHeight = capsuleHeight;
  out.capsuleHalfHeight = capsuleHalfHeight;
  out.isStealth = isStealth;
  out.jumped = jumped;
  out.horizontalSpeed = moveSpeed;
  out.shouldEmitFootstep = shouldEmitFootstep;
  out.footstepRadius = FOOTSTEP_NOISE_RADIUS_M;
  out.vignetteIntensity = state.vignetteIntensity;

  return out;
}

/**
 * Helper to construct a footstep NoiseEvent payload cleanly.
 */
export function createFootstepNoiseEvent(
  position: Vec3,
  team: Team,
  sourceId = 'player',
  timestamp = Date.now(),
  radius = FOOTSTEP_NOISE_RADIUS_M
): NoiseEvent {
  return {
    position: { x: position.x, y: position.y, z: position.z },
    radius,
    sourceId,
    team,
    kind: 'footstep',
    timestamp,
  };
}
