import { create } from 'zustand';
import {
  createEmptyInputPoseState,
  type BombState,
  type ComfortSettings,
  type DamageEvent,
  type HolsterSlot,
  type InputPoseState,
  type MatchPhase,
  type NoiseEvent,
  type PerformanceMetrics,
  type Quat,
  type Team,
  type Vec3,
  type WeaponId,
  type ZoneId,
} from '@core/types';
import { loadComfortSettings, saveComfortSettings } from '@core/settings/comfortSettings';
import { TypedEventBus } from '@core/events/eventBus';

export interface GameEventMap {
  noise: NoiseEvent;
  damage: DamageEvent;
  weaponFired: {
    shooterId: string;
    team: Team;
    weaponId: WeaponId;
    origin: Vec3;
    direction: Vec3;
    ammoRemaining: number;
    magSize: number;
    isPlayer: boolean;
  };
  dryFire: { weaponId: WeaponId; position: Vec3 };
  reloadStarted: { weaponId: WeaponId; position: Vec3; durationSec: number };
  reloadFinished: { weaponId: WeaponId; position: Vec3 };
  bombStateChanged: { state: BombState; position: Vec3; timeRemaining: number };
  bombBeep: { position: Vec3; urgency: number };
  roundPhaseChanged: { phase: MatchPhase; roundNumber: number; winner?: Team; reason?: string };
  radioCallout: { key: string; text: string };
  targetHit: { targetId: string; isHeadshot: boolean; position: Vec3 };
  playerDamaged: { damage: number; directionAngleRad: number; hpRemaining: number };
  playerDied: { killerId: string };
  [key: string]: unknown;
}

export const gameEvents = new TypedEventBus<GameEventMap>();

/**
 * Mutable high-frequency frame state mutated inside `useFrame` without
 * triggering React re-renders. Components read this via refs or direct access.
 */
export const liveFrameState = {
  input: createEmptyInputPoseState() as InputPoseState,
  metrics: {
    fps: 72,
    frameTimeMs: 13.8,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    sessionMode: 'desktop',
    paused: false,
  } as PerformanceMetrics,
  playerWorldPos: { x: 0, y: 0, z: 0 } as Vec3,
  playerOriginWorldPos: { x: 0, y: 0, z: 0 } as Vec3,
  playerRigYaw: 0,
  playerHeadWorldPos: { x: 0, y: 1.72, z: 0 } as Vec3,
  playerHeadWorldQuat: { x: 0, y: 0, z: 0, w: 1 } as Quat,
  leftHandWorldPos: { x: -0.2, y: 1.3, z: -0.35 } as Vec3,
  leftHandWorldQuat: { x: 0, y: 0, z: 0, w: 1 } as Quat,
  rightHandWorldPos: { x: 0.2, y: 1.3, z: -0.35 } as Vec3,
  rightHandWorldQuat: { x: 0, y: 0, z: 0, w: 1 } as Quat,
  playerVelocity: { x: 0, y: 0, z: 0 } as Vec3,
  playerCrouchRatio: 0, // 0 = standing, 1 = fully crouched
  playerIsStealth: false,
  playerGrounded: true,
  playerWallFade: 0, // 0..1 anti-wallhack head-in-wall fade
  playerVignette: 0, // 0..1 comfort vignette intensity
  playerDamageFlash: 0, // 0..1 directional damage flash
  playerDamageAngle: 0, // radians relative to player forward
  torsoYaw: 0, // Deadzone virtual torso yaw for holster
  activeWeaponId: 'ak47' as WeaponId,
  activeSlot: 'primary' as HolsterSlot,
  ammoInMag: 30,
  ammoReserve: 90,
  magSize: 30,
  isReloading: false,
  laserEnabled: false,
  twoHandedActive: false,
  adsBlend: 0, // 0..1 smooth Desktop ADS blend (always 0 in VR)
  playerHp: 100,
  playerArmor: 100,
  playerAlive: true,
  playerRespawnTimer: 0,
  playerTeam: 'T' as Team,
  bombState: 'Idle' as BombState,
  bombTimeRemaining: 40,
  bombPlantProgress: 0,
  bombDefuseProgress: 0,
  bombPosition: { x: 18, y: 0.1, z: -26 } as Vec3,
  inBombsite: false,
  activeBombsite: null as 'BombsiteA' | 'BombsiteB' | null,
  currentZone: 'TSpawn' as ZoneId | null,
  matchPhase: 'FreezeTime' as MatchPhase,
  phaseTimeRemaining: 5,
  roundNumber: 1,
  scoreT: 0,
  scoreCT: 0,
  lastBannerText: '',
  lastBannerTimer: 0,
};

interface UiStoreState {
  settings: ComfortSettings;
  paused: boolean;
  showDebugHud: boolean;
  showSettings: boolean;
  sessionMode: 'desktop' | 'vr';
  pointerLocked: boolean;
  playerTeam: Team;
  updateSettings: (partial: Partial<ComfortSettings>) => void;
  setPaused: (paused: boolean) => void;
  toggleDebugHud: () => void;
  toggleSettings: () => void;
  setSessionMode: (mode: 'desktop' | 'vr') => void;
  setPointerLocked: (locked: boolean) => void;
  setPlayerTeam: (team: Team) => void;
}

export const useUiStore = create<UiStoreState>((set, get) => ({
  settings: loadComfortSettings(),
  paused: false,
  showDebugHud: true,
  showSettings: false,
  sessionMode: 'desktop',
  pointerLocked: false,
  playerTeam: 'T',
  updateSettings: (partial) => {
    const next = saveComfortSettings({ ...get().settings, ...partial });
    set({ settings: next });
  },
  setPaused: (paused) => {
    liveFrameState.metrics.paused = paused;
    set({ paused });
  },
  toggleDebugHud: () => set((s) => ({ showDebugHud: !s.showDebugHud })),
  toggleSettings: () => set((s) => ({ showSettings: !s.showSettings })),
  setSessionMode: (sessionMode) => {
    liveFrameState.metrics.sessionMode = sessionMode;
    set({ sessionMode });
  },
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  setPlayerTeam: (playerTeam) => {
    liveFrameState.playerTeam = playerTeam;
    set({ playerTeam });
  },
}));
