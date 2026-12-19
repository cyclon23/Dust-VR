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
  /** Base standing still spread (radians) */
  baseStandingRad: number;
  /** Multiplier applied at full crouch (crouchRatio = 1) */
  crouchMultiplier: number;
  /** Maximum additional spread (radians) at full run speed */
  moveMaxBonusRad: number;
  /** Multiplier applied when firing one-handed without virtual stock */
  oneHandedMultiplier: number;
  /** Bloom added per consecutive shot (radians) */
  perShotBloomRad: number;
  /** Maximum accumulated spray bloom (radians) */
  maxBloomRad: number;
  /** Linear bloom recovery per second (radians/sec) */
  bloomDecayPerSec: number;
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
  recoil: WeaponRecoilProfile;
  noiseRadiusM: number;
  tracerInterval: number;
  lowAmmoThreshold: number;
  ejectsCasing: boolean;
  haptics: WeaponHapticsProfile;
}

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
    barrelLengthM: 0.56,
    breechOffset: { x: 0, y: 0.044, z: -0.04 },
    muzzleOffset: { x: 0, y: 0.044, z: -0.60 },
    ejectionOffset: { x: 0.025, y: 0.045, z: -0.07 },
    foregripOffset: { x: 0, y: 0.015, z: -0.30 },
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.0055,
      crouchMultiplier: 0.45,
      moveMaxBonusRad: 0.055,
      oneHandedMultiplier: 1.75,
      perShotBloomRad: 0.0085,
      maxBloomRad: 0.068,
      bloomDecayPerSec: 0.14,
    },
    recoil: {
      pitchRad: 0.052,
      yawJitterRad: 0.016,
      kickbackM: 0.026,
      maxPitchRad: 0.24,
      maxKickbackM: 0.055,
      recoveryRate: 14,
      twoHandedScale: 0.62,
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
    barrelLengthM: 0.54,
    breechOffset: { x: 0, y: 0.044, z: -0.04 },
    muzzleOffset: { x: 0, y: 0.044, z: -0.58 },
    ejectionOffset: { x: 0.025, y: 0.045, z: -0.07 },
    foregripOffset: { x: 0, y: 0.015, z: -0.28 },
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.0045,
      crouchMultiplier: 0.45,
      moveMaxBonusRad: 0.048,
      oneHandedMultiplier: 1.65,
      perShotBloomRad: 0.007,
      maxBloomRad: 0.056,
      bloomDecayPerSec: 0.16,
    },
    recoil: {
      pitchRad: 0.04,
      yawJitterRad: 0.012,
      kickbackM: 0.021,
      maxPitchRad: 0.2,
      maxKickbackM: 0.048,
      recoveryRate: 16,
      twoHandedScale: 0.6,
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
    baseDamage: 28,
    headshotMultiplier: 4.0,
    torsoMultiplier: 1.0,
    legsMultiplier: 0.75,
    armorPenetration: 0.47,
    rangeM: 80,
    silenced: false,
    barrelLengthM: 0.2,
    breechOffset: { x: 0, y: 0.044, z: -0.02 },
    muzzleOffset: { x: 0, y: 0.044, z: -0.22 },
    ejectionOffset: { x: 0.018, y: 0.048, z: -0.04 },
    foregripOffset: null,
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.0075,
      crouchMultiplier: 0.55,
      moveMaxBonusRad: 0.032,
      oneHandedMultiplier: 1.2,
      perShotBloomRad: 0.01,
      maxBloomRad: 0.052,
      bloomDecayPerSec: 0.18,
    },
    recoil: {
      pitchRad: 0.045,
      yawJitterRad: 0.01,
      kickbackM: 0.015,
      maxPitchRad: 0.18,
      maxKickbackM: 0.035,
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
    barrelLengthM: 0.3,
    breechOffset: { x: 0, y: 0.044, z: -0.02 },
    muzzleOffset: { x: 0, y: 0.044, z: -0.32 },
    ejectionOffset: { x: 0.018, y: 0.048, z: -0.04 },
    foregripOffset: null,
    sightHeightM: 0.068,
    spread: {
      baseStandingRad: 0.0045,
      crouchMultiplier: 0.5,
      moveMaxBonusRad: 0.028,
      oneHandedMultiplier: 1.15,
      perShotBloomRad: 0.0085,
      maxBloomRad: 0.045,
      bloomDecayPerSec: 0.2,
    },
    recoil: {
      pitchRad: 0.038,
      yawJitterRad: 0.008,
      kickbackM: 0.013,
      maxPitchRad: 0.16,
      maxKickbackM: 0.03,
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
