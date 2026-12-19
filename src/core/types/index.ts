export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Pose6DoF {
  position: Vec3;
  quaternion: Quat;
  linearVelocity: Vec3;
}

export type Team = 'T' | 'CT';

export type HitboxZone = 'head' | 'torso' | 'legs';

export type WeaponId = 'ak47' | 'm4a4' | 'glock' | 'usp' | 'knife' | 'c4';

export type WeaponCategory = 'rifle' | 'pistol' | 'melee' | 'c4';

export type HolsterSlot = 'primary' | 'secondary' | 'melee' | 'bomb';

export type MatchPhase = 'Warmup' | 'FreezeTime' | 'Live' | 'BombPlanted' | 'RoundEnd';

export type BombState = 'Idle' | 'Planting' | 'Armed' | 'Defused' | 'Exploded';

export type SurfaceType = 'sand' | 'concrete' | 'metal' | 'wood';

export type ZoneId =
  | 'BombsiteA'
  | 'BombsiteB'
  | 'TSpawn'
  | 'CTSpawn'
  | 'LongA'
  | 'Pit'
  | 'ShortA'
  | 'Mid'
  | 'CTMid'
  | 'UpperTunnels'
  | 'LowerTunnels';

export type DominantHand = 'right' | 'left';

export type TurnMode = 'snap' | 'smooth';

export type LocomotionBasis = 'head' | 'hand';

export interface ComfortSettings {
  turnMode: TurnMode;
  snapAngleDeg: 30 | 45;
  smoothTurnSpeedDeg: number;
  vignetteEnabled: boolean;
  dominantHand: DominantHand;
  locomotionBasis: LocomotionBasis;
  standingHeight: number;
  seatedMode: boolean;
  autoAdsOnFire: boolean;
  desktopCrosshair: boolean;
}

export interface HandInputState {
  pose: Pose6DoF;
  trigger: number; // 0..1
  grip: number; // 0..1
  primaryBtn: boolean; // A / X
  secondaryBtn: boolean; // B / Y
  thumbstickClick: boolean;
  tracked: boolean;
}

export interface InputPoseState {
  mode: 'desktop' | 'vr';
  head: Pose6DoF;
  leftHand: HandInputState;
  rightHand: HandInputState;
  moveAxis: { x: number; y: number }; // x: strafe (-1..1), y: forward (-1..1)
  turnAxis: number; // -1..1
  crouchBtn: boolean;
  jumpBtn: boolean;
  reloadBtn: boolean;
  laserToggleBtn: boolean;
  adsActive: boolean; // Desktop right-click physical iron-sight raise
  quickSlot: HolsterSlot | null; // Desktop 1/2/3/4 weapon equip
  interactBtn: boolean; // Plant / defuse / keypad
  calibrateHeightBtn: boolean;
  skipRoundBtn: boolean;
}

export interface PerformanceMetrics {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  sessionMode: 'desktop' | 'vr';
  paused: boolean;
}

export interface NoiseEvent {
  position: Vec3;
  radius: number;
  sourceId: string;
  team: Team;
  kind: 'footstep' | 'gunshot' | 'bomb_beep' | 'reload';
  timestamp: number;
}

export interface DamageEvent {
  attackerId: string;
  attackerTeam: Team;
  victimId: string;
  victimTeam: Team;
  weaponId: WeaponId;
  zone: HitboxZone;
  damage: number;
  origin: Vec3;
  isKill: boolean;
  isHeadshot: boolean;
}

export function createVec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function createQuat(x = 0, y = 0, z = 0, w = 1): Quat {
  return { x, y, z, w };
}

export function createPose6DoF(y = 0): Pose6DoF {
  return {
    position: createVec3(0, y, 0),
    quaternion: createQuat(0, 0, 0, 1),
    linearVelocity: createVec3(0, 0, 0),
  };
}

export function createEmptyInputPoseState(): InputPoseState {
  return {
    mode: 'desktop',
    head: createPose6DoF(1.7),
    leftHand: {
      pose: createPose6DoF(1.3),
      trigger: 0,
      grip: 0,
      primaryBtn: false,
      secondaryBtn: false,
      thumbstickClick: false,
      tracked: true,
    },
    rightHand: {
      pose: createPose6DoF(1.3),
      trigger: 0,
      grip: 0,
      primaryBtn: false,
      secondaryBtn: false,
      thumbstickClick: false,
      tracked: true,
    },
    moveAxis: { x: 0, y: 0 },
    turnAxis: 0,
    crouchBtn: false,
    jumpBtn: false,
    reloadBtn: false,
    laserToggleBtn: false,
    adsActive: false,
    quickSlot: null,
    interactBtn: false,
    calibrateHeightBtn: false,
    skipRoundBtn: false,
  };
}
