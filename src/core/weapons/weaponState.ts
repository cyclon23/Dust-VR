import type { HolsterSlot, Team, Vec3, WeaponId } from '@core/types';
import {
  getTeamDefaultWeaponIds,
  getWeaponDefinition,
} from './weaponCatalog';

export const TRIGGER_ENGAGE_THRESHOLD = 0.65;
export const TRIGGER_RELEASE_THRESHOLD = 0.35;
export const REFERENCE_RUN_SPEED_MPS = 4.6;

export interface WeaponRuntimeState {
  weaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
  shotCount: number;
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
  spreadRad: number;
  noiseRadiusM: number;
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
 * Computes instantaneous weapon spread cone half-angle (radians) based on stance:
 * - Lowest when crouched & stationary with two-handed virtual stock
 * - Higher when running or one-handing a rifle
 * - Increases with accumulated spray bloom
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

  // Movement inaccuracy (reduced somewhat when crouched)
  const speedRatio = clamp(stance.horizontalSpeed / REFERENCE_RUN_SPEED_MPS, 0, 1.35);
  const moveCrouchAtten = 1 - 0.35 * crouchT;
  spread += speedRatio * sp.moveMaxBonusRad * moveCrouchAtten;

  // One-handed penalty for rifles/pistols
  if (!stance.twoHandedActive) {
    spread *= sp.oneHandedMultiplier;
  }

  spread += state.bloomRad;
  return Math.max(0, spread);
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
  const len = Math.hypot(aimDir.x, aimDir.y, aimDir.z);
  const dx = len > 1e-8 ? aimDir.x / len : 0;
  const dy = len > 1e-8 ? aimDir.y / len : 0;
  const dz = len > 1e-8 ? aimDir.z / len : -1;

  if (spreadRad <= 1e-6 || radiusFrac <= 1e-6) {
    out.x = dx;
    out.y = dy;
    out.z = dz;
    return out;
  }

  // Construct orthonormal tangent basis (u, v) perpendicular to aimDir
  const upX = Math.abs(dy) < 0.95 ? 0 : 1;
  const upY = Math.abs(dy) < 0.95 ? 1 : 0;
  const upZ = 0;

  // u = normalize(cross(up, dir))
  let ux = upY * dz - upZ * dy;
  let uy = upZ * dx - upX * dz;
  let uz = upX * dy - upY * dx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  // v = cross(dir, u)
  const vx = dy * uz - dz * uy;
  const vy = dz * ux - dx * uz;
  const vz = dx * uy - dy * ux;

  const deflection = Math.tan(spreadRad * clamp(radiusFrac, 0, 1));
  const cosA = Math.cos(angleRad) * deflection;
  const sinA = Math.sin(angleRad) * deflection;

  const rx = dx + ux * cosA + vx * sinA;
  const ry = dy + uy * cosA + vy * sinA;
  const rz = dz + uz * cosA + vz * sinA;
  const rLen = Math.hypot(rx, ry, rz) || 1;

  out.x = rx / rLen;
  out.y = ry / rLen;
  out.z = rz / rLen;
  return out;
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
  }

  loadout.activeSlot = targetSlot;
  nextWeapon.triggerReleased = false; // Require fresh pull after draw
  return true;
}

/**
 * Pure per-frame weapon state machine step (zero heap allocations).
 * Handles cadence, MVP reload timer, dry-fire, low-ammo flag, every-3rd-shot tracer,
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
  out.noiseRadiusM = 0;

  // 1. Decay fire cooldown & spray bloom
  if (state.cooldownSec > 0) {
    state.cooldownSec = Math.max(0, state.cooldownSec - safeDt);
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

  // Compute spread BEFORE adding this shot's bloom so first tap is accurate
  const spreadRad = computeWeaponSpreadRad(state, input);

  // Consume ammo & advance fire counters
  state.ammoInMag -= 1;
  state.shotCount += 1;
  state.cooldownSec = def.rpm > 0 ? 60 / def.rpm : 0.1;
  if (def.fireMode === 'semi') {
    state.triggerReleased = false;
  }

  // Accumulate spray bloom
  state.bloomRad = Math.min(def.spread.maxBloomRad, state.bloomRad + def.spread.perShotBloomRad);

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
    -0.08,
    0.08
  );
  state.recoilKickbackM = Math.min(
    def.recoil.maxKickbackM,
    state.recoilKickbackM + def.recoil.kickbackM * totalRecoilScale
  );

  out.fired = true;
  out.isTracer = def.tracerInterval > 0 && state.shotCount % def.tracerInterval === 0;
  out.isLowAmmo = isWeaponLowAmmo(state);
  out.ejectCasing = def.ejectsCasing;
  out.spreadRad = spreadRad;
  out.noiseRadiusM = def.noiseRadiusM;

  return out;
}
