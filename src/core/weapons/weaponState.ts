import type { HolsterSlot, Team, Vec3, WeaponId } from '@core/types';
import {
  getTeamDefaultWeaponIds,
  getWeaponDefinition,
} from './weaponCatalog';

export const TRIGGER_ENGAGE_THRESHOLD = 0.65;
export const TRIGGER_RELEASE_THRESHOLD = 0.35;
export const REFERENCE_RUN_SPEED_MPS = 4.6;
/** CS2-style stationary / counter-strafe threshold (m/s) for laser-accurate 2-shot bursts */
export const STATIONARY_SPEED_THRESHOLD_MPS = 0.35;
/** Stealth walk threshold (m/s) with near-instant accuracy retention */
export const STEALTH_SPEED_THRESHOLD_MPS = 0.55;
/** Running speed threshold (m/s) above which CS2 movement inaccuracy ramps strongly */
export const RUN_PENALTY_START_SPEED_MPS = 1.2;
/** Time without firing (s) before continuous spray index finishes resetting to 0 */
export const SPRAY_RESET_DELAY_SEC = 0.32;
/** Hold window (s) before spray index starts smoothly decaying back toward 0 */
const SPRAY_DECAY_HOLD_SEC = 0.22;

export interface WeaponRuntimeState {
  weaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
  shotCount: number;
  /** Continuous spray shot index (0 = first bullet, 1 = second bullet, 2+ = spray pattern). Smoothly resets to 0 after ~0.32s without firing. */
  sprayShotIndex: number;
  /** Elapsed time since the previous shot fired (seconds) */
  timeSinceLastShotSec: number;
  cooldownSec: number;
  isReloading: boolean;
  reloadTimerSec: number;
  bloomRad: number;
  /** Visual-only weapon recoil pitch (radians) — NEVER applied to camera */
  recoilPitchRad: number;
  /** Visual-only weapon recoil yaw jitter (radians) — NEVER applied to camera */
  recoilYawRad: number;
  /** Visual-only weapon rearward kickback (meters) — NEVER applied to camera */
  recoilKickbackM: number;
  triggerReleased: boolean;
}

export interface WeaponLoadoutState {
  team: Team;
  activeSlot: HolsterSlot;
  slots: Record<HolsterSlot, WeaponRuntimeState | null>;
  laserEnabled: boolean;
}

export interface WeaponStanceInput {
  crouchRatio: number; // 0 = standing, 1 = fully crouched
  horizontalSpeed: number; // m/s
  twoHandedActive: boolean;
}

export interface WeaponStepInput extends WeaponStanceInput {
  triggerValue: number; // 0..1
  reloadPressed: boolean; // edge trigger
  /** Deterministic [-1..1] yaw sign override for unit tests; falls back to Math.random()*2-1 */
  randomYawFactor?: number;
}

export interface WeaponStepResult {
  fired: boolean;
  isMelee: boolean;
  dryFired: boolean;
  reloadStarted: boolean;
  reloadDurationSec: number;
  reloadFinished: boolean;
  isTracer: boolean;
  isLowAmmo: boolean;
  ejectCasing: boolean;
  /** Legacy alias equal to `effectiveSpreadRad` */
  spreadRad: number;
  /** Effective random cone spread half-angle (radians) for this shot */
  effectiveSpreadRad: number;
  /** Deterministic CS2 vertical spray offset (+up, radians) for this shot */
  sprayPitchRad: number;
  /** Deterministic CS2 horizontal spray offset (+right / -left, radians) for this shot */
  sprayYawRad: number;
  /** 0-based shot index in the current burst/spray for the shot that just fired */
  sprayShotIndex: number;
  noiseRadiusM: number;
}

export type WeaponStepOutput = WeaponStepResult;

export interface SprayOffsetOut {
  pitchRad: number;
  yawRad: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createWeaponRuntimeState(weaponId: WeaponId): WeaponRuntimeState {
  const def = getWeaponDefinition(weaponId);
  return {
    weaponId,
    ammoInMag: def.magSize,
    ammoReserve: def.reserveAmmo,
    shotCount: 0,
    sprayShotIndex: 0,
    timeSinceLastShotSec: SPRAY_RESET_DELAY_SEC,
    cooldownSec: 0,
    isReloading: false,
    reloadTimerSec: 0,
    bloomRad: 0,
    recoilPitchRad: 0,
    recoilYawRad: 0,
    recoilKickbackM: 0,
    triggerReleased: true,
  };
}

export function createTeamLoadout(team: Team): WeaponLoadoutState {
  const ids = getTeamDefaultWeaponIds(team);
  return {
    team,
    activeSlot: 'primary',
    slots: {
      primary: ids.primary ? createWeaponRuntimeState(ids.primary) : null,
      secondary: ids.secondary ? createWeaponRuntimeState(ids.secondary) : null,
      melee: ids.melee ? createWeaponRuntimeState(ids.melee) : null,
      bomb: ids.bomb ? createWeaponRuntimeState(ids.bomb) : null,
    },
    laserEnabled: false,
  };
}

export function createWeaponStepResult(): WeaponStepResult {
  return {
    fired: false,
    isMelee: false,
    dryFired: false,
    reloadStarted: false,
    reloadDurationSec: 0,
    reloadFinished: false,
    isTracer: false,
    isLowAmmo: false,
    ejectCasing: false,
    spreadRad: 0,
    effectiveSpreadRad: 0,
    sprayPitchRad: 0,
    sprayYawRad: 0,
    sprayShotIndex: 0,
    noiseRadiusM: 0,
  };
}

export function getActiveWeaponState(loadout: WeaponLoadoutState): WeaponRuntimeState | null {
  return loadout.slots[loadout.activeSlot];
}

/**
 * True when a firearm is down to its final `lowAmmoThreshold` (5) rounds or fewer.
 */
export function isWeaponLowAmmo(state: WeaponRuntimeState): boolean {
  const def = getWeaponDefinition(state.weaponId);
  if (def.magSize <= 0 || def.lowAmmoThreshold <= 0) return false;
  return state.ammoInMag <= def.lowAmmoThreshold;
}

/**
 * Computes deterministic CS2-style angular spray offset (pitch +up, yaw +right/-left)
 * for a given continuous shot index (0-based):
 * - Shots 1-2 (index 0..1): strictly 0 (dead straight tap/burst accuracy)
 * - Shots 3-8: controlled progressive vertical climb
 * - Shots 9+: iconic horizontal "7 / T" sweep (right then left)
 * - Reduced by 30% when crouched or stabilized two-handed
 */
export function computeSprayOffsetRad(
  weaponId: WeaponId,
  sprayShotIndex: number,
  stance: WeaponStanceInput,
  out: SprayOffsetOut
): SprayOffsetOut {
  const def = getWeaponDefinition(weaponId);
  const pattern = def.spray.pattern;
  const idx = Math.max(0, Math.floor(sprayShotIndex));

  if (def.fireMode === 'melee' || def.fireMode === 'none' || idx < 2 || pattern.length === 0) {
    out.pitchRad = 0;
    out.yawRad = 0;
    return out;
  }

  const point = pattern[Math.min(idx, pattern.length - 1)];
  const crouchT = clamp(stance.crouchRatio, 0, 1);

  // 30% spray reduction when crouched OR stabilized two-handed (extra 15% when doing both)
  let stanceScale = 1.0;
  if (stance.twoHandedActive) {
    stanceScale = 0.7 * (1 - 0.15 * crouchT);
  } else {
    stanceScale = 1 - 0.3 * crouchT;
  }

  out.pitchRad = point[0] * stanceScale;
  out.yawRad = point[1] * stanceScale;
  return out;
}

/**
 * Computes instantaneous CS2-style weapon spread cone half-angle (radians):
 * - Stationary / counter-strafed (horizontalSpeed < 0.35 m/s) shots 1-2: <= 0.0008 rad (< 2.5 cm @ 30 m)
 * - Stealth walk (< 0.55 m/s): retains near-instant tap accuracy
 * - Running (> 1.2 m/s): strong CS2 movement inaccuracy that resets immediately on counter-strafe
 * - Spray bloom only accumulates from shot 3+ so 2-shot bursts stay razor-tight
 */
export function computeWeaponSpreadRad(
  state: WeaponRuntimeState,
  stance: WeaponStanceInput
): number {
  const def = getWeaponDefinition(state.weaponId);
  if (def.fireMode === 'melee' || def.fireMode === 'none') return 0;

  const sp = def.spread;
  const crouchT = clamp(stance.crouchRatio, 0, 1);
  const crouchScale = 1 + (sp.crouchMultiplier - 1) * crouchT;

  let spread = sp.baseStandingRad * crouchScale;

  // One-handed penalty on base precision (still <= 0.0008 rad when stationary)
  if (!stance.twoHandedActive) {
    spread *= sp.oneHandedMultiplier;
  }

  // CS2 movement inaccuracy curve with instant counter-strafe recovery
  const speed = Math.max(0, stance.horizontalSpeed);
  if (speed >= STATIONARY_SPEED_THRESHOLD_MPS) {
    const moveCrouchAtten = 1 - 0.45 * crouchT;
    let moveBonus = 0;

    if (speed <= STEALTH_SPEED_THRESHOLD_MPS) {
      // Stealth walk / near-stopped: tiny ramp up to 0.0012 rad
      const t =
        (speed - STATIONARY_SPEED_THRESHOLD_MPS) /
        (STEALTH_SPEED_THRESHOLD_MPS - STATIONARY_SPEED_THRESHOLD_MPS);
      moveBonus = t * 0.0012;
    } else if (speed <= RUN_PENALTY_START_SPEED_MPS) {
      // Slow walk: modest ramp up to 15% of full run penalty
      const t =
        (speed - STEALTH_SPEED_THRESHOLD_MPS) /
        (RUN_PENALTY_START_SPEED_MPS - STEALTH_SPEED_THRESHOLD_MPS);
      moveBonus = 0.0012 + t * (sp.moveMaxBonusRad * 0.15 - 0.0012);
    } else {
      // Running (> 1.2 m/s): steep CS2 run inaccuracy penalty
      const runSpan = Math.max(0.1, REFERENCE_RUN_SPEED_MPS - RUN_PENALTY_START_SPEED_MPS);
      const t = clamp((speed - RUN_PENALTY_START_SPEED_MPS) / runSpan, 0, 1.35);
      moveBonus = sp.moveMaxBonusRad * (0.15 + 0.85 * t);
    }

    spread += moveBonus * moveCrouchAtten;
  }

  // Spray bloom applies only from bullet 3 onward (sprayShotIndex >= 2)
  if (Math.floor(state.sprayShotIndex) >= 2) {
    spread += state.bloomRad;
  }

  return Math.max(0, spread);
}

/**
 * Applies deterministic CS2 spray angular offset (+pitch up, +yaw right) AND random cone spread
 * around a unit `aimDir` with zero heap allocations.
 * `angleRad` in [0, 2*PI), `radiusFrac` in [0, 1].
 */
export function applySprayAndSpreadToDirection(
  aimDir: Vec3,
  sprayPitchRad: number,
  sprayYawRad: number,
  spreadRad: number,
  angleRad: number,
  radiusFrac: number,
  out: Vec3
): Vec3 {
  const len = Math.hypot(aimDir.x, aimDir.y, aimDir.z);
  const dx = len > 1e-8 ? aimDir.x / len : 0;
  const dy = len > 1e-8 ? aimDir.y / len : 0;
  const dz = len > 1e-8 ? aimDir.z / len : -1;

  const hasSpray = Math.abs(sprayPitchRad) > 1e-6 || Math.abs(sprayYawRad) > 1e-6;
  const hasSpread = spreadRad > 1e-6 && radiusFrac > 1e-6;
  if (!hasSpray && !hasSpread) {
    out.x = dx;
    out.y = dy;
    out.z = dz;
    return out;
  }

  // Construct right-handed orthonormal basis (right, up) perpendicular to aimDir
  const refUpX = Math.abs(dy) < 0.95 ? 0 : 1;
  const refUpY = Math.abs(dy) < 0.95 ? 1 : 0;
  const refUpZ = 0;

  // right = normalize(cross(dir, refUp)) -> (+1, 0, 0) when dir = (0, 0, -1)
  let rxAxis = dy * refUpZ - dz * refUpY;
  let ryAxis = dz * refUpX - dx * refUpZ;
  let rzAxis = dx * refUpY - dy * refUpX;
  const rAxisLen = Math.hypot(rxAxis, ryAxis, rzAxis) || 1;
  rxAxis /= rAxisLen;
  ryAxis /= rAxisLen;
  rzAxis /= rAxisLen;

  // up = cross(right, dir) -> (0, +1, 0) when dir = (0, 0, -1)
  const uxAxis = ryAxis * dz - rzAxis * dy;
  const uyAxis = rzAxis * dx - rxAxis * dz;
  const uzAxis = rxAxis * dy - ryAxis * dx;

  const spreadDefl = hasSpread ? Math.tan(spreadRad * clamp(radiusFrac, 0, 1)) : 0;
  const rightOffset =
    (Math.abs(sprayYawRad) > 1e-6 ? Math.tan(sprayYawRad) : 0) + Math.cos(angleRad) * spreadDefl;
  const upOffset =
    (Math.abs(sprayPitchRad) > 1e-6 ? Math.tan(sprayPitchRad) : 0) +
    Math.sin(angleRad) * spreadDefl;

  const ox = dx + rxAxis * rightOffset + uxAxis * upOffset;
  const oy = dy + ryAxis * rightOffset + uyAxis * upOffset;
  const oz = dz + rzAxis * rightOffset + uzAxis * upOffset;
  const oLen = Math.hypot(ox, oy, oz) || 1;

  out.x = ox / oLen;
  out.y = oy / oLen;
  out.z = oz / oLen;
  return out;
}

/**
 * Applies a cone spread perturbation around a unit `aimDir` without allocations.
 * `angleRad` in [0, 2*PI), `radiusFrac` in [0, 1].
 */
export function applySpreadToDirection(
  aimDir: Vec3,
  spreadRad: number,
  angleRad: number,
  radiusFrac: number,
  out: Vec3
): Vec3 {
  return applySprayAndSpreadToDirection(aimDir, 0, 0, spreadRad, angleRad, radiusFrac, out);
}

export function startWeaponReload(state: WeaponRuntimeState): {
  started: boolean;
  durationSec: number;
} {
  const def = getWeaponDefinition(state.weaponId);
  if (
    def.magSize <= 0 ||
    def.reloadTimeSec <= 0 ||
    state.isReloading ||
    state.ammoInMag >= def.magSize ||
    state.ammoReserve <= 0
  ) {
    return { started: false, durationSec: 0 };
  }

  state.isReloading = true;
  state.reloadTimerSec = def.reloadTimeSec;
  return { started: true, durationSec: def.reloadTimeSec };
}

export function cancelWeaponReload(state: WeaponRuntimeState): void {
  state.isReloading = false;
  state.reloadTimerSec = 0;
}

export function switchActiveSlot(loadout: WeaponLoadoutState, targetSlot: HolsterSlot): boolean {
  if (loadout.activeSlot === targetSlot) return false;
  const nextWeapon = loadout.slots[targetSlot];
  if (!nextWeapon) return false;

  const currentWeapon = loadout.slots[loadout.activeSlot];
  if (currentWeapon) {
    cancelWeaponReload(currentWeapon);
    currentWeapon.recoilPitchRad = 0;
    currentWeapon.recoilYawRad = 0;
    currentWeapon.recoilKickbackM = 0;
    currentWeapon.sprayShotIndex = 0;
    currentWeapon.timeSinceLastShotSec = SPRAY_RESET_DELAY_SEC;
    currentWeapon.bloomRad = 0;
  }

  loadout.activeSlot = targetSlot;
  nextWeapon.triggerReleased = false; // Require fresh pull after draw
  nextWeapon.sprayShotIndex = 0;
  nextWeapon.timeSinceLastShotSec = SPRAY_RESET_DELAY_SEC;
  nextWeapon.bloomRad = 0;
  return true;
}

const _sprayOffsetScratch: SprayOffsetOut = { pitchRad: 0, yawRad: 0 };

/**
 * Pure per-frame weapon state machine step (zero heap allocations).
 * Handles cadence, CS2 deterministic spray pattern + 2-shot burst precision,
 * MVP reload timer, dry-fire, low-ammo flag, every-3rd-shot tracer,
 * posture-dependent spread, and exponentially decaying visual-only weapon recoil.
 */
export function stepWeaponState(
  state: WeaponRuntimeState,
  input: WeaponStepInput,
  dt: number,
  out: WeaponStepResult
): WeaponStepResult {
  const safeDt = clamp(dt, 0.001, 0.1);
  const def = getWeaponDefinition(state.weaponId);

  out.fired = false;
  out.isMelee = false;
  out.dryFired = false;
  out.reloadStarted = false;
  out.reloadDurationSec = 0;
  out.reloadFinished = false;
  out.isTracer = false;
  out.isLowAmmo = isWeaponLowAmmo(state);
  out.ejectCasing = false;
  out.spreadRad = 0;
  out.effectiveSpreadRad = 0;
  out.sprayPitchRad = 0;
  out.sprayYawRad = 0;
  out.sprayShotIndex = Math.floor(state.sprayShotIndex);
  out.noiseRadiusM = 0;

  // 1. Decay fire cooldown, spray bloom, and smooth CS2 spray reset (~0.32s without firing)
  if (state.cooldownSec > 0) {
    state.cooldownSec = Math.max(0, state.cooldownSec - safeDt);
  }
  state.timeSinceLastShotSec += safeDt;

  const sprayResetSec = def.spray.resetTimeSec || SPRAY_RESET_DELAY_SEC;
  if (state.sprayShotIndex > 0) {
    if (state.timeSinceLastShotSec >= sprayResetSec) {
      state.sprayShotIndex = 0;
      state.bloomRad = 0;
    } else if (state.timeSinceLastShotSec > SPRAY_DECAY_HOLD_SEC) {
      const remaining = Math.max(safeDt, sprayResetSec - state.timeSinceLastShotSec);
      const frac = clamp(safeDt / remaining, 0, 1);
      state.sprayShotIndex = Math.max(0, state.sprayShotIndex * (1 - frac));
      if (state.sprayShotIndex < 0.05) {
        state.sprayShotIndex = 0;
      }
    }
  }

  if (state.bloomRad > 0 && def.spread.bloomDecayPerSec > 0) {
    state.bloomRad = Math.max(0, state.bloomRad - def.spread.bloomDecayPerSec * safeDt);
  }

  // 2. Exponentially decay visual-only weapon recoil (NEVER moves camera)
  const decay = Math.exp(-def.recoil.recoveryRate * safeDt);
  state.recoilPitchRad *= decay;
  state.recoilYawRad *= decay;
  state.recoilKickbackM *= decay;
  if (Math.abs(state.recoilPitchRad) < 1e-4) state.recoilPitchRad = 0;
  if (Math.abs(state.recoilYawRad) < 1e-4) state.recoilYawRad = 0;
  if (Math.abs(state.recoilKickbackM) < 1e-4) state.recoilKickbackM = 0;

  // 3. Reload timer progression
  if (state.isReloading) {
    state.reloadTimerSec -= safeDt;
    if (state.reloadTimerSec <= 0) {
      const needed = Math.max(0, def.magSize - state.ammoInMag);
      const loaded = Math.min(needed, state.ammoReserve);
      state.ammoInMag += loaded;
      state.ammoReserve -= loaded;
      state.isReloading = false;
      state.reloadTimerSec = 0;
      state.sprayShotIndex = 0;
      state.timeSinceLastShotSec = sprayResetSec;
      state.bloomRad = 0;
      out.reloadFinished = true;
      out.isLowAmmo = isWeaponLowAmmo(state);
    }
  }

  // 4. Manual MVP reload trigger
  if (input.reloadPressed && !state.isReloading) {
    const reload = startWeaponReload(state);
    if (reload.started) {
      out.reloadStarted = true;
      out.reloadDurationSec = reload.durationSec;
    }
  }

  // 5. Trigger edge tracking with hysteresis
  if (input.triggerValue <= TRIGGER_RELEASE_THRESHOLD) {
    state.triggerReleased = true;
  }
  const triggerPulled = input.triggerValue >= TRIGGER_ENGAGE_THRESHOLD;

  if (!triggerPulled || state.isReloading || def.fireMode === 'none') {
    return out;
  }

  // 6. Melee swing
  if (def.fireMode === 'melee') {
    if (state.triggerReleased && state.cooldownSec <= 0) {
      state.triggerReleased = false;
      state.cooldownSec = def.rpm > 0 ? 60 / def.rpm : 0.5;
      state.shotCount += 1;
      state.recoilPitchRad = def.recoil.pitchRad;
      state.recoilKickbackM = def.recoil.kickbackM;

      out.fired = true;
      out.isMelee = true;
      out.noiseRadiusM = def.noiseRadiusM;
    }
    return out;
  }

  // 7. Firearm fire / dry-fire
  const canPull =
    def.fireMode === 'auto' ? state.cooldownSec <= 0 : state.triggerReleased && state.cooldownSec <= 0;

  if (state.ammoInMag <= 0) {
    if (state.triggerReleased && state.cooldownSec <= 0) {
      state.triggerReleased = false;
      state.cooldownSec = 0.22;
      out.dryFired = true;
      out.isLowAmmo = true;
    }
    return out;
  }

  if (!canPull) {
    return out;
  }

  // Compute deterministic CS2 spray offset & spread BEFORE advancing spray index / bloom
  // so shots 1 and 2 (index 0..1) fire dead straight when stationary
  const shotSprayIdx = Math.floor(state.sprayShotIndex);
  computeSprayOffsetRad(state.weaponId, shotSprayIdx, input, _sprayOffsetScratch);
  const effectiveSpreadRad = computeWeaponSpreadRad(state, input);

  // Consume ammo & advance fire counters
  state.ammoInMag -= 1;
  state.shotCount += 1;
  state.sprayShotIndex = shotSprayIdx + 1;
  state.timeSinceLastShotSec = 0;
  state.cooldownSec = def.rpm > 0 ? 60 / def.rpm : 0.1;
  if (def.fireMode === 'semi') {
    state.triggerReleased = false;
  }

  // Accumulate spray bloom starting after the 2nd bullet (so bullets 1 & 2 stay razor-accurate)
  if (shotSprayIdx >= 1) {
    state.bloomRad = Math.min(def.spread.maxBloomRad, state.bloomRad + def.spread.perShotBloomRad);
  }

  // Visual recoil on weapon/hand ONLY (attenuated by two-handed virtual stock & crouch)
  const crouchT = clamp(input.crouchRatio, 0, 1);
  const crouchRecoilScale = 1 + (def.recoil.crouchScale - 1) * crouchT;
  const handRecoilScale = input.twoHandedActive ? def.recoil.twoHandedScale : 1.0;
  const totalRecoilScale = crouchRecoilScale * handRecoilScale;

  const yawSign =
    input.randomYawFactor !== undefined ? clamp(input.randomYawFactor, -1, 1) : Math.random() * 2 - 1;

  state.recoilPitchRad = Math.min(
    def.recoil.maxPitchRad,
    state.recoilPitchRad + def.recoil.pitchRad * totalRecoilScale
  );
  state.recoilYawRad = clamp(
    state.recoilYawRad + yawSign * def.recoil.yawJitterRad * totalRecoilScale,
    -0.06,
    0.06
  );
  state.recoilKickbackM = Math.min(
    def.recoil.maxKickbackM,
    state.recoilKickbackM + def.recoil.kickbackM * totalRecoilScale
  );

  out.fired = true;
  out.isTracer = def.tracerInterval > 0 && state.shotCount % def.tracerInterval === 0;
  out.isLowAmmo = isWeaponLowAmmo(state);
  out.ejectCasing = def.ejectsCasing;
  out.spreadRad = effectiveSpreadRad;
  out.effectiveSpreadRad = effectiveSpreadRad;
  out.sprayPitchRad = _sprayOffsetScratch.pitchRad;
  out.sprayYawRad = _sprayOffsetScratch.yawRad;
  out.sprayShotIndex = shotSprayIdx;
  out.noiseRadiusM = def.noiseRadiusM;

  return out;
}
