import type {
  HitboxZone,
  HolsterSlot,
  Team,
  Vec3,
  WeaponCategory,
  WeaponId,
} from '@core/types';

export type FireMode = 'auto' | 'semi' | 'melee' | 'none';

export interface WeaponSpreadProfile {
  /** Base standing still spread (radians) — CS2 first-bullet & 2-tap precision */
  baseStandingRad: number;
  /** Multiplier applied at full crouch (crouchRatio = 1) */
  crouchMultiplier: number;
  /** Maximum additional spread (radians) at full run speed */
  moveMaxBonusRad: number;
  /** Multiplier applied when firing one-handed without virtual stock */
  oneHandedMultiplier: number;
  /** Bloom added per consecutive shot from shot 3+ (radians) */
  perShotBloomRad: number;
  /** Maximum accumulated spray bloom (radians) */
  maxBloomRad: number;
  /** Linear bloom recovery per second (radians/sec) */
  bloomDecayPerSec: number;
}

/** Deterministic [pitchRad (+up), yawRad (+right / -left)] offset per spray shot index */
export type SprayPatternPoint = readonly [pitchRad: number, yawRad: number];

export interface WeaponSprayProfile {
  /** Seconds without firing before sprayShotIndex smoothly finishes resetting to 0 */
  resetTimeSec: number;
  /** Ordered per-shot deterministic spray offsets (shots 0 & 1 are [0, 0] for CS2 2-shot accuracy) */
  pattern: readonly SprayPatternPoint[];
}

export interface WeaponRecoilProfile {
  /** Visual upward pitch kick applied ONLY to weapon/hand transform (never camera) */
  pitchRad: number;
  /** Visual horizontal yaw kick jitter (radians) */
  yawJitterRad: number;
  /** Visual rearward kickback along +Z in weapon local space (meters) */
  kickbackM: number;
  /** Clamp on cumulative visual pitch (radians) */
  maxPitchRad: number;
  /** Clamp on cumulative visual kickback (meters) */
  maxKickbackM: number;
  /** Exponential decay rate (1/sec) back to resting pose */
  recoveryRate: number;
  /** Multiplier when stabilized with two-handed virtual stock */
  twoHandedScale: number;
  /** Multiplier when crouched */
  crouchScale: number;
}

export interface WeaponHapticsProfile {
  intensity: number; // 0..1
  durationMs: number;
  supportHandScale: number; // 0..1 relative pulse on offhand
}

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  category: WeaponCategory;
  slot: HolsterSlot;
  teamRestriction: Team | null;
  fireMode: FireMode;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  reloadTimeSec: number;
  baseDamage: number;
  headshotMultiplier: number;
  torsoMultiplier: number;
  legsMultiplier: number;
  armorPenetration: number;
  rangeM: number;
  silenced: boolean;
  /** Barrel length checked from breech to muzzle for anti-barrel-clipping */
  barrelLengthM: number;
  /** Local offset of breech/receiver relative to dominant hand grip */
  breechOffset: Vec3;
  /** Local offset of muzzle tip relative to dominant hand grip (-Z is forward) */
  muzzleOffset: Vec3;
  /** Local offset of casing ejection port relative to grip */
  ejectionOffset: Vec3;
  /** Local offset of support hand foregrip (null if not a two-handed rifle) */
  foregripOffset: Vec3 | null;
  /** Iron sight line height above grip origin (aligned with Desktop ADS offset) */
  sightHeightM: number;
  spread: WeaponSpreadProfile;
  spray: WeaponSprayProfile;
  recoil: WeaponRecoilProfile;
  noiseRadiusM: number;
  tracerInterval: number;
  lowAmmoThreshold: number;
  ejectsCasing: boolean;
  haptics: WeaponHapticsProfile;
}

const AK47_SPRAY_PATTERN: readonly SprayPatternPoint[] = [
  // Shots 1-2: dead straight tap/burst accuracy
  [0.0, 0.0],
  [0.0, 0.0],
  // Shots 3-8: controlled progressive vertical climb (~0.008-0.009 rad/shot up to ~0.052 rad)
  [0.008, 0.0],
  [0.017, 0.001],
  [0.026, -0.001],
  [0.035, 0.002],
  [0.044, 0.004],
  [0.052, 0.006],
  // Shots 9-15: CS2 AK-47 "7 / T" top bar — sweep right first
  [0.055, 0.013],
  [0.056, 0.021],
  [0.056, 0.028],
  [0.055, 0.032],
  [0.055, 0.024],
  [0.055, 0.014],
  [0.055, 0.002],
  // Shots 16-22: sweep across to the left
  [0.056, -0.01],
  [0.056, -0.02],
  [0.057, -0.029],
  [0.056, -0.033],
  [0.055, -0.026],
  [0.055, -0.016],
  [0.054, -0.005],
  // Shots 23-30: return right then finish left
  [0.054, 0.008],
  [0.055, 0.018],
  [0.056, 0.025],
  [0.056, 0.02],
  [0.055, 0.01],
  [0.055, -0.002],
  [0.054, -0.012],
  [0.054, -0.018],
];

const M4A4_SPRAY_PATTERN: readonly SprayPatternPoint[] = [
  // Shots 1-2: dead straight tap/burst accuracy
  [0.0, 0.0],
  [0.0, 0.0],
  // Shots 3-8: tighter progressive vertical climb
  [0.007, 0.0],
  [0.014, 0.0],
  [0.022, 0.001],
  [0.03, -0.001],
  [0.038, 0.002],
  [0.045, 0.004],
  // Shots 9-15: controlled sweep right
  [0.048, 0.01],
  [0.049, 0.016],
  [0.049, 0.022],
  [0.048, 0.024],
  [0.048, 0.018],
  [0.048, 0.01],
  [0.048, 0.001],
  // Shots 16-22: controlled sweep left
  [0.049, -0.008],
  [0.049, -0.016],
  [0.05, -0.022],
  [0.049, -0.025],
  [0.048, -0.019],
  [0.048, -0.011],
  [0.047, -0.003],
  // Shots 23-30: settle back right then center
  [0.047, 0.006],
  [0.048, 0.014],
  [0.049, 0.019],
  [0.049, 0.014],
  [0.048, 0.007],
  [0.048, -0.002],
  [0.047, -0.009],
  [0.047, -0.013],
];

const GLOCK_SPRAY_PATTERN: readonly SprayPatternPoint[] = [
  [0.0, 0.0],
  [0.0, 0.0],
  [0.006, 0.0],
  [0.012, 0.002],
  [0.018, -0.002],
  [0.024, 0.003],
  [0.029, -0.003],
  [0.032, 0.004],
];

const USP_SPRAY_PATTERN: readonly SprayPatternPoint[] = [
  [0.0, 0.0],
  [0.0, 0.0],
  [0.005, 0.0],
  [0.01, 0.001],
  [0.015, -0.001],
  [0.02, 0.002],
  [0.024, -0.002],
  [0.026, 0.002],
];

const EMPTY_SPRAY_PATTERN: readonly SprayPatternPoint[] = [[0.0, 0.0]];

export const WEAPON_CATALOG: Readonly<Record<WeaponId, WeaponDefinition>> = {
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    category: 'rifle',
    slot: 'primary',
    teamRestriction: 'T',
    fireMode: 'auto',
    rpm: 600,
    magSize: 30,
    reserveAmmo: 90,
    reloadTimeSec: 2.45,
    baseDamage: 36,
    headshotMultiplier: 4.0,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.75,
    armorPenetration: 0.775,
    rangeM: 120,
    silenced: false,
    barrelLengthM: 0.535,
    breechOffset: { x: 0, y: 0.016, z: -0.04 },
    muzzleOffset: { x: 0, y: 0.016, z: -0.575 },
    ejectionOffset: { x: 0.025, y: 0.028, z: -0.07 },
    foregripOffset: { x: 0, y: 0.048, z: -0.28 },
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.00045,
      crouchMultiplier: 0.5,
      moveMaxBonusRad: 0.048,
      oneHandedMultiplier: 1.65,
      perShotBloomRad: 0.0024,
      maxBloomRad: 0.022,
      bloomDecayPerSec: 0.12,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: AK47_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: 0.028,
      yawJitterRad: 0.006,
      kickbackM: 0.022,
      maxPitchRad: 0.11,
      maxKickbackM: 0.048,
      recoveryRate: 16,
      twoHandedScale: 0.65,
      crouchScale: 0.78,
    },
    noiseRadiusM: 48,
    tracerInterval: 3,
    lowAmmoThreshold: 5,
    ejectsCasing: true,
    haptics: {
      intensity: 0.85,
      durationMs: 55,
      supportHandScale: 0.55,
    },
  },

  m4a4: {
    id: 'm4a4',
    name: 'M4A4',
    category: 'rifle',
    slot: 'primary',
    teamRestriction: 'CT',
    fireMode: 'auto',
    rpm: 666,
    magSize: 30,
    reserveAmmo: 90,
    reloadTimeSec: 2.3,
    baseDamage: 33,
    headshotMultiplier: 4.0,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.75,
    armorPenetration: 0.7,
    rangeM: 120,
    silenced: false,
    barrelLengthM: 0.522,
    breechOffset: { x: 0, y: 0.003, z: -0.04 },
    muzzleOffset: { x: 0, y: 0.003, z: -0.562 },
    ejectionOffset: { x: 0.025, y: 0.018, z: -0.07 },
    foregripOffset: { x: 0, y: 0.042, z: -0.28 },
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.00038,
      crouchMultiplier: 0.5,
      moveMaxBonusRad: 0.042,
      oneHandedMultiplier: 1.6,
      perShotBloomRad: 0.002,
      maxBloomRad: 0.018,
      bloomDecayPerSec: 0.14,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: M4A4_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: 0.022,
      yawJitterRad: 0.005,
      kickbackM: 0.018,
      maxPitchRad: 0.09,
      maxKickbackM: 0.042,
      recoveryRate: 18,
      twoHandedScale: 0.62,
      crouchScale: 0.78,
    },
    noiseRadiusM: 44,
    tracerInterval: 3,
    lowAmmoThreshold: 5,
    ejectsCasing: true,
    haptics: {
      intensity: 0.75,
      durationMs: 48,
      supportHandScale: 0.5,
    },
  },

  glock: {
    id: 'glock',
    name: 'Glock-18',
    category: 'pistol',
    slot: 'secondary',
    teamRestriction: 'T',
    fireMode: 'semi',
    rpm: 400,
    magSize: 20,
    reserveAmmo: 120,
    reloadTimeSec: 1.85,
    baseDamage: 32,
    headshotMultiplier: 4.0,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.75,
    armorPenetration: 0.62,
    rangeM: 80,
    silenced: false,
    barrelLengthM: 0.158,
    breechOffset: { x: 0, y: 0.044, z: -0.02 },
    muzzleOffset: { x: 0, y: 0.044, z: -0.178 },
    ejectionOffset: { x: 0.018, y: 0.048, z: -0.04 },
    foregripOffset: null,
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.00055,
      crouchMultiplier: 0.55,
      moveMaxBonusRad: 0.022,
      oneHandedMultiplier: 1.35,
      perShotBloomRad: 0.0028,
      maxBloomRad: 0.02,
      bloomDecayPerSec: 0.16,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: GLOCK_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: 0.03,
      yawJitterRad: 0.005,
      kickbackM: 0.014,
      maxPitchRad: 0.11,
      maxKickbackM: 0.032,
      recoveryRate: 18,
      twoHandedScale: 0.75,
      crouchScale: 0.85,
    },
    noiseRadiusM: 32,
    tracerInterval: 3,
    lowAmmoThreshold: 5,
    ejectsCasing: true,
    haptics: {
      intensity: 0.48,
      durationMs: 32,
      supportHandScale: 0.25,
    },
  },

  usp: {
    id: 'usp',
    name: 'USP-S',
    category: 'pistol',
    slot: 'secondary',
    teamRestriction: 'CT',
    fireMode: 'semi',
    rpm: 352,
    magSize: 12,
    reserveAmmo: 24,
    reloadTimeSec: 1.9,
    baseDamage: 35,
    headshotMultiplier: 4.0,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.75,
    armorPenetration: 0.505,
    rangeM: 85,
    silenced: true,
    barrelLengthM: 0.298,
    breechOffset: { x: 0, y: 0.046, z: -0.02 },
    muzzleOffset: { x: 0, y: 0.046, z: -0.318 },
    ejectionOffset: { x: 0.018, y: 0.048, z: -0.04 },
    foregripOffset: null,
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.0004,
      crouchMultiplier: 0.5,
      moveMaxBonusRad: 0.018,
      oneHandedMultiplier: 1.3,
      perShotBloomRad: 0.0022,
      maxBloomRad: 0.016,
      bloomDecayPerSec: 0.18,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: USP_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: 0.024,
      yawJitterRad: 0.004,
      kickbackM: 0.012,
      maxPitchRad: 0.09,
      maxKickbackM: 0.028,
      recoveryRate: 20,
      twoHandedScale: 0.75,
      crouchScale: 0.85,
    },
    noiseRadiusM: 12,
    tracerInterval: 3,
    lowAmmoThreshold: 5,
    ejectsCasing: true,
    haptics: {
      intensity: 0.42,
      durationMs: 28,
      supportHandScale: 0.2,
    },
  },

  knife: {
    id: 'knife',
    name: 'Tactical Knife',
    category: 'melee',
    slot: 'melee',
    teamRestriction: null,
    fireMode: 'melee',
    rpm: 120,
    magSize: 0,
    reserveAmmo: 0,
    reloadTimeSec: 0,
    baseDamage: 55,
    headshotMultiplier: 1.5,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.85,
    armorPenetration: 0.85,
    rangeM: 1.6,
    silenced: true,
    barrelLengthM: 0.22,
    breechOffset: { x: 0, y: 0.02, z: 0 },
    muzzleOffset: { x: 0, y: 0.02, z: -0.24 },
    ejectionOffset: { x: 0, y: 0, z: 0 },
    foregripOffset: null,
    sightHeightM: 0.04,
    spread: {
      baseStandingRad: 0,
      crouchMultiplier: 1,
      moveMaxBonusRad: 0,
      oneHandedMultiplier: 1,
      perShotBloomRad: 0,
      maxBloomRad: 0,
      bloomDecayPerSec: 1,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: EMPTY_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: -0.38,
      yawJitterRad: 0.06,
      kickbackM: -0.06,
      maxPitchRad: 0.5,
      maxKickbackM: 0.08,
      recoveryRate: 10,
      twoHandedScale: 1,
      crouchScale: 1,
    },
    noiseRadiusM: 4,
    tracerInterval: 0,
    lowAmmoThreshold: 0,
    ejectsCasing: false,
    haptics: {
      intensity: 0.35,
      durationMs: 35,
      supportHandScale: 0,
    },
  },

  c4: {
    id: 'c4',
    name: 'C4 Explosive',
    category: 'c4',
    slot: 'bomb',
    teamRestriction: 'T',
    fireMode: 'none',
    rpm: 0,
    magSize: 0,
    reserveAmmo: 0,
    reloadTimeSec: 0,
    baseDamage: 0,
    headshotMultiplier: 1,
    torsoMultiplier: 1,
    legsMultiplier: 1,
    armorPenetration: 0,
    rangeM: 0,
    silenced: true,
    barrelLengthM: 0.14,
    breechOffset: { x: 0, y: 0.02, z: 0 },
    muzzleOffset: { x: 0, y: 0.02, z: -0.14 },
    ejectionOffset: { x: 0, y: 0, z: 0 },
    foregripOffset: null,
    sightHeightM: 0.04,
    spread: {
      baseStandingRad: 0,
      crouchMultiplier: 1,
      moveMaxBonusRad: 0,
      oneHandedMultiplier: 1,
      perShotBloomRad: 0,
      maxBloomRad: 0,
      bloomDecayPerSec: 1,
    },
    spray: {
      resetTimeSec: 0.32,
      pattern: EMPTY_SPRAY_PATTERN,
    },
    recoil: {
      pitchRad: 0,
      yawJitterRad: 0,
      kickbackM: 0,
      maxPitchRad: 0,
      maxKickbackM: 0,
      recoveryRate: 10,
      twoHandedScale: 1,
      crouchScale: 1,
    },
    noiseRadiusM: 0,
    tracerInterval: 0,
    lowAmmoThreshold: 0,
    ejectsCasing: false,
    haptics: {
      intensity: 0.2,
      durationMs: 20,
      supportHandScale: 0,
    },
  },
};

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  'ak47',
  'm4a4',
  'glock',
  'usp',
  'knife',
  'c4',
];

export const ALL_HOLSTER_SLOTS: readonly HolsterSlot[] = [
  'primary',
  'secondary',
  'melee',
  'bomb',
];

export function getWeaponDefinition(weaponId: WeaponId): WeaponDefinition {
  return WEAPON_CATALOG[weaponId];
}

export function getTeamDefaultWeaponIds(team: Team): Record<HolsterSlot, WeaponId | null> {
  if (team === 'T') {
    return {
      primary: 'ak47',
      secondary: 'glock',
      melee: 'knife',
      bomb: 'c4',
    };
  }
  return {
    primary: 'm4a4',
    secondary: 'usp',
    melee: 'knife',
    bomb: null,
  };
}

export function canTeamEquipWeapon(team: Team, weaponId: WeaponId): boolean {
  const restriction = WEAPON_CATALOG[weaponId].teamRestriction;
  return restriction === null || restriction === team;
}

export function computeZoneDamage(weaponId: WeaponId, zone: HitboxZone): number {
  const def = WEAPON_CATALOG[weaponId];
  if (def.baseDamage <= 0) return 0;
  switch (zone) {
    case 'head':
      return Math.round(def.baseDamage * def.headshotMultiplier);
    case 'legs':
      return Math.round(def.baseDamage * def.legsMultiplier);
    case 'torso':
    default:
      return Math.round(def.baseDamage * def.torsoMultiplier);
  }
}
