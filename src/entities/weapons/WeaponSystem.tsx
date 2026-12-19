import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { gameEvents, liveFrameState, useUiStore } from '@core/runtimeStore';
import type { HolsterSlot, WeaponId } from '@core/types';
import type { HapticPulse } from '@input/InputAdapter';
import {
  ALL_HOLSTER_SLOTS,
  ALL_WEAPON_IDS,
  getWeaponDefinition,
} from '@core/weapons/weaponCatalog';
import {
  applySprayAndSpreadToDirection,
  createTeamLoadout,
  createWeaponStepResult,
  getActiveWeaponState,
  stepWeaponState,
  switchActiveSlot,
  type WeaponLoadoutState,
} from '@core/weapons/weaponState';
import {
  computeHolsterSlotLocalPositions,
  computeHolsterSlotWorldPositions,
  createHolsterSlotPositions,
  extractHeadYawPitch,
  resolveHolsterInteraction,
  updateVirtualTorsoYaw,
  type HolsterInteractionResult,
} from '@core/weapons/holster';
import {
  createVirtualStockResult,
  createVirtualStockState,
  stepVirtualStock,
} from '@core/weapons/virtualStock';
import { checkBarrelClipping, raycastTargets, resolveShotBallistics } from '@core/weapons/ballistics';
import { raycastBlocks, raycastWorldBoxes } from '@world/map/dust2Layout';
import { targetRegistry } from './targetRegistry';
import {
  TacticalGloveModel,
  WEAPON_HAND_SOCKETS,
  WeaponModel,
  useWeaponMaterials,
} from './WeaponModels';

// ============================================================================
// Object Pool Limits (InstancedMesh, zero per-frame allocations)
// ============================================================================
const TRACER_POOL_SIZE = 16;
const CASING_POOL_SIZE = 32;
const SPARK_POOL_SIZE = 48;
const IMPACT_MARK_POOL_SIZE = 32;

interface TracerInstance {
  active: boolean;
  life: number;
  maxLife: number;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
}

interface CasingInstance {
  active: boolean;
  life: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  groundY: number;
}

interface SparkInstance {
  active: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
}

interface ImpactMarkInstance {
  active: boolean;
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
}

// ============================================================================
// Pre-allocated module scratch objects (STRICTLY ZERO allocations in useFrame)
// ============================================================================
const _domQuat = new THREE.Quaternion();
const _supQuat = new THREE.Quaternion();
const _aimQuat = new THREE.Quaternion();
const _targetAimQuat = new THREE.Quaternion();
const _weaponQuat = new THREE.Quaternion();
const _recoilQuat = new THREE.Quaternion();
const _reloadQuat = new THREE.Quaternion();
const _swayQuat = new THREE.Quaternion();
const _holsterQuat = new THREE.Quaternion();
const _slotOffsetQuat = new THREE.Quaternion();
const _alignQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpMatrix = new THREE.Matrix4();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _posZAxis = new THREE.Vector3(0, 0, 1);
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

const _headYawPitch = { yaw: 0, pitch: 0 };
const _torsoAnchor = { x: 0, y: 0, z: 0 };
const _slotLocal = createHolsterSlotPositions();
const _slotWorld = createHolsterSlotPositions();
const _filledSlots: Record<HolsterSlot, boolean> = {
  primary: false,
  secondary: false,
  melee: false,
  bomb: false,
};
const _holsterInteractionOut: HolsterInteractionResult = {
  requestedSlot: null,
  hoveredSlot: null,
};
const _stockResult = createVirtualStockResult();
const _weaponStepOut = createWeaponStepResult();

const _domPos = { x: 0, y: 0, z: 0 };
const _domFwd = { x: 0, y: 0, z: -1 };
const _domUp = { x: 0, y: 1, z: 0 };
const _supPos = { x: 0, y: 0, z: 0 };
const _foregripWorld = { x: 0, y: 0, z: 0 };
const _breechWorld = { x: 0, y: 0, z: 0 };
const _muzzleWorld = { x: 0, y: 0, z: 0 };
const _visualMuzzleWorld = { x: 0, y: 0, z: 0 };
const _ejectionWorld = { x: 0, y: 0, z: 0 };
const _aimDir = { x: 0, y: 0, z: -1 };
const _localNegZ = { x: 0, y: 0, z: -1 };
const _localShotDir = { x: 0, y: 0, z: -1 };
const _spreadDir = { x: 0, y: 0, z: -1 };

const HOLSTER_SLOT_ROTATIONS: Record<HolsterSlot, [number, number, number]> = {
  primary: [0.35, Math.PI, -0.35], // Slung across dominant shoulder
  secondary: [Math.PI * 0.48, 0, 0], // Barrel pointing down on dominant hip
  melee: [Math.PI * 0.45, Math.PI, 0], // Sheathed on non-dominant hip
  bomb: [0, Math.PI, 0], // Flat against lower/mid back
};

function clampNumber(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Pure magazine drop curve for visual reload animation (0 = seated, 1 = fully extracted):
 * - [0.00..0.40]: Smooth extraction downward
 * - (0.40..0.60): Brief pause while swapping magazines
 * - [0.60..1.00]: Smooth re-insertion with crisp seating at the end
 */
function computeReloadMagDrop(progress: number): number {
  const p = clampNumber(progress, 0, 1);
  if (p <= 0.4) {
    const t = p / 0.4;
    return t * t * (3 - 2 * t);
  }
  if (p < 0.6) {
    return 1;
  }
  const t = (p - 0.6) / 0.4;
  return Math.pow(1 - t, 2.2);
}

export interface WeaponSystemProps {
  onTriggerHaptics?: (pulse: HapticPulse) => void;
  resetSignal?: number;
}

/**
 * Full VR & Desktop Weapon, Holster, Virtual Stock, Laser & Pooled VFX System:
 * - Modular 3D weapons (AK-47, M4A4, Glock, USP-S, Knife, C4) with aligned tritium iron sights
 * - Smart virtual torso (45° deadzone + -35° pitch freeze) & 4-slot body holster
 * - Two-handed virtual stock with Quest 3 occlusion smoothing (VR) & Bodycam ADS (Desktop)
 * - Anti-barrel-clipping ballistics against world boxes + `targetRegistry`
 * - Zero-GC InstancedMesh object pools for tracers, brass casings, sparks & bullet marks
 * - Zero `new THREE.Vector3/Quaternion` and zero `setState` in `useFrame`
 */
export function WeaponSystem({ onTriggerHaptics, resetSignal = 0 }: WeaponSystemProps) {
  const materials = useWeaponMaterials();
  const playerTeam = useUiStore((s) => s.playerTeam);

  // Refs for hands, active weapon & holstered weapon groups
  const leftHandGroupRef = useRef<THREE.Group>(null);
  const rightHandGroupRef = useRef<THREE.Group>(null);
  const activeWeaponRootRef = useRef<THREE.Group>(null);
  const activeWeaponModelRefs = useRef<Record<WeaponId, THREE.Group | null>>({
    ak47: null,
    m4a4: null,
    glock: null,
    usp: null,
    knife: null,
    c4: null,
  });
  const activeMagGroupRefs = useRef<Record<WeaponId, THREE.Object3D | null>>({
    ak47: null,
    m4a4: null,
    glock: null,
    usp: null,
    knife: null,
    c4: null,
  });

  const holsterSlotGroupRefs = useRef<Record<HolsterSlot, THREE.Group | null>>({
    primary: null,
    secondary: null,
    melee: null,
    bomb: null,
  });
  const holsterModelRefs = useRef<
    Record<HolsterSlot, Partial<Record<WeaponId, THREE.Group | null>>>
  >({
    primary: {},
    secondary: {},
    melee: {},
    bomb: {},
  });
  const holsterPadMeshRefs = useRef<Record<HolsterSlot, THREE.Mesh | null>>({
    primary: null,
    secondary: null,
    melee: null,
    bomb: null,
  });

  // Laser & Muzzle flash refs
  const laserBeamRef = useRef<THREE.Mesh>(null);
  const laserDotRef = useRef<THREE.Mesh>(null);
  const muzzleFlashRef = useRef<THREE.Group>(null);
  const muzzleFlashTimerRef = useRef(0);

  // InstancedMesh pool refs
  const tracerMeshRef = useRef<THREE.InstancedMesh>(null);
  const casingMeshRef = useRef<THREE.InstancedMesh>(null);
  const sparkMeshRef = useRef<THREE.InstancedMesh>(null);
  const impactMarkMeshRef = useRef<THREE.InstancedMesh>(null);

  // Mutable gameplay state (outside React render cycle)
  const loadoutRef = useRef<WeaponLoadoutState>(
    createTeamLoadout(useUiStore.getState().playerTeam)
  );
  const virtualStockStateRef = useRef(createVirtualStockState());
  const smoothedAimQuatRef = useRef(new THREE.Quaternion());
  const aimQuatInitRef = useRef(false);
  const prevTwoHandedRef = useRef(false);
  const twoHandReleaseBlendRef = useRef(0);
  const lastRigYawWeaponRef = useRef(0);
  const hasRigYawWeaponRef = useRef(false);
  const torsoYawRef = useRef(0);
  const prevDomGripRef = useRef(false);
  const reloadTiltRef = useRef(0);
  const reloadSnapRef = useRef(0);

  // Desktop-only weapon sway & walk bobbing state (strictly zero allocations in useFrame)
  const walkPhaseRef = useRef(0);
  const bobAmpRef = useRef(0);
  const idleTimeRef = useRef(0);
  const prevHeadYawRef = useRef(0);
  const prevHeadPitchRef = useRef(0);
  const headPoseInitRef = useRef(false);
  const swayYawRef = useRef(0);
  const swayPitchRef = useRef(0);
  const swayRollRef = useRef(0);

  // Pre-allocated pool ring buffers
  const tracersRef = useRef<TracerInstance[]>([]);
  const tracerCursorRef = useRef(0);
  const casingsRef = useRef<CasingInstance[]>([]);
  const casingCursorRef = useRef(0);
  const sparksRef = useRef<SparkInstance[]>([]);
  const sparkCursorRef = useRef(0);
  const impactMarksRef = useRef<ImpactMarkInstance[]>([]);
  const impactMarkCursorRef = useRef(0);
  const impactMarksDirtyRef = useRef(true);

  if (tracersRef.current.length === 0) {
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      tracersRef.current.push({
        active: false,
        life: 0,
        maxLife: 0.075,
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
      });
    }
    for (let i = 0; i < CASING_POOL_SIZE; i++) {
      casingsRef.current.push({
        active: false,
        life: 0,
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        avx: 0,
        avy: 0,
        groundY: 0,
      });
    }
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      sparksRef.current.push({
        active: false,
        life: 0,
        maxLife: 0.16,
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }
    for (let i = 0; i < IMPACT_MARK_POOL_SIZE; i++) {
      impactMarksRef.current.push({
        active: false,
        px: 0,
        py: 0,
        pz: 0,
        nx: 0,
        ny: 1,
        nz: 0,
      });
    }
  }

  // Shared VFX geometries & materials
  const vfx = useMemo(() => {
    const tracerGeo = new THREE.BoxGeometry(0.007, 0.007, 1);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });

    const casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6);
    const casingMat = new THREE.MeshStandardMaterial({
      color: '#d4a64a',
      roughness: 0.35,
      metalness: 0.85,
    });

    const sparkGeo = new THREE.BoxGeometry(0.012, 0.012, 0.036);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#fb923c',
      toneMapped: false,
    });

    const impactGeo = new THREE.CircleGeometry(0.032, 8);
    const impactMat = new THREE.MeshBasicMaterial({
      color: '#18181b',
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const laserBeamGeo = new THREE.CylinderGeometry(0.0014, 0.0014, 1, 6);
    laserBeamGeo.rotateX(Math.PI / 2); // Align cylinder along Z axis
    const laserBeamMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.55,
      toneMapped: false,
    });

    const laserDotGeo = new THREE.SphereGeometry(0.011, 8, 8);
    const laserDotMat = new THREE.MeshBasicMaterial({
      color: '#ff2222',
      toneMapped: false,
    });

    // Procedural AAA additive-blended radial star-burst & fiery flame plume textures (zero external fetches)
    const starCanvas = document.createElement('canvas');
    starCanvas.width = 256;
    starCanvas.height = 256;
    const sCtx = starCanvas.getContext('2d')!;
    sCtx.clearRect(0, 0, 256, 256);
    // Fiery 5-spike star burst
    sCtx.save();
    sCtx.translate(128, 128);
    for (let k = 0; k < 5; k++) {
      sCtx.save();
      sCtx.rotate((k * Math.PI * 2) / 5 + 0.2);
      const grad = sCtx.createLinearGradient(0, 0, 0, -122);
      grad.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)');
      grad.addColorStop(0.28, 'rgba(255, 210, 95, 0.92)');
      grad.addColorStop(0.65, 'rgba(255, 110, 20, 0.45)');
      grad.addColorStop(1.0, 'rgba(255, 60, 0, 0.0)');
      sCtx.fillStyle = grad;
      sCtx.beginPath();
      sCtx.moveTo(-16, 0);
      sCtx.quadraticCurveTo(-5, -62, 0, -122);
      sCtx.quadraticCurveTo(5, -62, 16, 0);
      sCtx.closePath();
      sCtx.fill();
      sCtx.restore();
    }
    // Hot incandescent core
    const coreGrad = sCtx.createRadialGradient(0, 0, 2, 0, 0, 68);
    coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    coreGrad.addColorStop(0.32, 'rgba(255, 232, 145, 0.95)');
    coreGrad.addColorStop(0.68, 'rgba(255, 130, 30, 0.45)');
    coreGrad.addColorStop(1.0, 'rgba(255, 60, 0, 0.0)');
    sCtx.fillStyle = coreGrad;
    sCtx.beginPath();
    sCtx.arc(0, 0, 68, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.restore();
    const muzzleStarTex = new THREE.CanvasTexture(starCanvas);
    muzzleStarTex.colorSpace = THREE.SRGBColorSpace;

    // Longitudinal jet flame plume (pointing along -Z from barrel tip)
    const plumeCanvas = document.createElement('canvas');
    plumeCanvas.width = 256;
    plumeCanvas.height = 128;
    const pCtx = plumeCanvas.getContext('2d')!;
    pCtx.clearRect(0, 0, 256, 128);
    const pGrad = pCtx.createRadialGradient(28, 64, 4, 96, 64, 132);
    pGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    pGrad.addColorStop(0.22, 'rgba(255, 224, 120, 0.95)');
    pGrad.addColorStop(0.55, 'rgba(255, 122, 24, 0.55)');
    pGrad.addColorStop(0.85, 'rgba(220, 55, 10, 0.16)');
    pGrad.addColorStop(1.0, 'rgba(180, 30, 0, 0.0)');
    pCtx.fillStyle = pGrad;
    pCtx.beginPath();
    pCtx.moveTo(8, 64);
    pCtx.quadraticCurveTo(75, 14, 248, 64);
    pCtx.quadraticCurveTo(75, 114, 8, 64);
    pCtx.closePath();
    pCtx.fill();
    const muzzlePlumeTex = new THREE.CanvasTexture(plumeCanvas);
    muzzlePlumeTex.colorSpace = THREE.SRGBColorSpace;

    const muzzleStarGeo = new THREE.PlaneGeometry(0.15, 0.15);
    const muzzleStarMat = new THREE.MeshBasicMaterial({
      map: muzzleStarTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const muzzlePlumeGeo = new THREE.PlaneGeometry(0.24, 0.11);
    const muzzlePlumeMat = new THREE.MeshBasicMaterial({
      map: muzzlePlumeTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const padGeo = new THREE.RingGeometry(0.032, 0.045, 16);
    const padMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    return {
      tracerGeo,
      tracerMat,
      casingGeo,
      casingMat,
      sparkGeo,
      sparkMat,
      impactGeo,
      impactMat,
      laserBeamGeo,
      laserBeamMat,
      laserDotGeo,
      laserDotMat,
      muzzleStarGeo,
      muzzleStarMat,
      muzzleStarTex,
      muzzlePlumeGeo,
      muzzlePlumeMat,
      muzzlePlumeTex,
      padGeo,
      padMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(vfx).forEach((item) => item.dispose());
    };
  }, [vfx]);

  // Cache weapon magazine subgroup refs (`name="weapon-mag"`) once on mount for O(1) reload animation
  useEffect(() => {
    for (let i = 0; i < ALL_WEAPON_IDS.length; i++) {
      const wid = ALL_WEAPON_IDS[i];
      const modelGroup = activeWeaponModelRefs.current[wid];
      activeMagGroupRefs.current[wid] = modelGroup ? modelGroup.getObjectByName('weapon-mag') ?? null : null;
    }
  }, []);

  // Initialize InstancedMeshes hidden at scale 0
  useEffect(() => {
    const meshes = [
      { mesh: tracerMeshRef.current, count: TRACER_POOL_SIZE },
      { mesh: casingMeshRef.current, count: CASING_POOL_SIZE },
      { mesh: sparkMeshRef.current, count: SPARK_POOL_SIZE },
      { mesh: impactMarkMeshRef.current, count: IMPACT_MARK_POOL_SIZE },
    ];
    for (const { mesh, count } of meshes) {
      if (!mesh) continue;
      for (let i = 0; i < count; i++) {
        mesh.setMatrixAt(i, _zeroMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }, []);

  // Sync team loadout on team change or match restart (zero re-renders)
  useEffect(() => {
    const syncTeamLoadout = (team: 'T' | 'CT') => {
      const prevLaser = loadoutRef.current.laserEnabled;
      const nextLoadout = createTeamLoadout(team);
      nextLoadout.laserEnabled = prevLaser;
      loadoutRef.current = nextLoadout;
      virtualStockStateRef.current.twoHandedActive = false;
      virtualStockStateRef.current.initialized = false;
      virtualStockStateRef.current.hasRigYaw = false;
      virtualStockStateRef.current.trackingLossTimer = 0;
      virtualStockStateRef.current.engagedByGrip = false;
      virtualStockStateRef.current.gripReleasedLatch = false;
      aimQuatInitRef.current = false;
      prevTwoHandedRef.current = false;
      twoHandReleaseBlendRef.current = 0;
      hasRigYawWeaponRef.current = false;
      reloadTiltRef.current = 0;
      reloadSnapRef.current = 0;
      for (let i = 0; i < ALL_WEAPON_IDS.length; i++) {
        const mag = activeMagGroupRefs.current[ALL_WEAPON_IDS[i]];
        if (mag) {
          mag.position.set(0, 0, 0);
          mag.rotation.set(0, 0, 0);
        }
      }

      const active = getActiveWeaponState(nextLoadout);
      if (active) {
        const def = getWeaponDefinition(active.weaponId);
        liveFrameState.activeWeaponId = active.weaponId;
        liveFrameState.activeSlot = nextLoadout.activeSlot;
        liveFrameState.ammoInMag = active.ammoInMag;
        liveFrameState.ammoReserve = active.ammoReserve;
        liveFrameState.magSize = def.magSize;
        liveFrameState.isReloading = false;
      }
    };

    syncTeamLoadout(useUiStore.getState().playerTeam);

    let prevTeam = useUiStore.getState().playerTeam;
    const unsub = useUiStore.subscribe((state) => {
      if (state.playerTeam !== prevTeam) {
        prevTeam = state.playerTeam;
        syncTeamLoadout(state.playerTeam);
      }
    });

    return () => unsub();
  }, [resetSignal]);

  useFrame((_, delta) => {
    const clampedDt = Math.min(0.1, Math.max(0.001, delta));
    const uiState = useUiStore.getState();
    const settings = uiState.settings;
    const input = liveFrameState.input;
    const loadout = loadoutRef.current;

    const dominantHand = settings.dominantHand;
    const isRightDom = dominantHand === 'right';
    const domInput = isRightDom ? input.rightHand : input.leftHand;
    const supInput = isRightDom ? input.leftHand : input.rightHand;
    const domWorldPos = isRightDom
      ? liveFrameState.rightHandWorldPos
      : liveFrameState.leftHandWorldPos;
    const domWorldQuat = isRightDom
      ? liveFrameState.rightHandWorldQuat
      : liveFrameState.leftHandWorldQuat;
    const supWorldPos = isRightDom
      ? liveFrameState.leftHandWorldPos
      : liveFrameState.rightHandWorldPos;
    const supWorldQuat = isRightDom
      ? liveFrameState.leftHandWorldQuat
      : liveFrameState.rightHandWorldQuat;

    // 1. Smart Virtual Torso Yaw (45° deadzone + -35° pitch freeze)
    extractHeadYawPitch(liveFrameState.playerHeadWorldQuat, _headYawPitch);
    const horizontalSpeed = Math.hypot(
      liveFrameState.playerVelocity.x,
      liveFrameState.playerVelocity.z
    );
    torsoYawRef.current = updateVirtualTorsoYaw(
      torsoYawRef.current,
      _headYawPitch.yaw,
      _headYawPitch.pitch,
      horizontalSpeed > 0.25,
      clampedDt
    );
    liveFrameState.torsoYaw = torsoYawRef.current;

    // 2. Compute 4 body holster slot positions in world space
    _torsoAnchor.x = liveFrameState.playerHeadWorldPos.x;
    _torsoAnchor.y = liveFrameState.playerWorldPos.y;
    _torsoAnchor.z = liveFrameState.playerHeadWorldPos.z;

    computeHolsterSlotLocalPositions(
      dominantHand,
      settings.standingHeight,
      liveFrameState.playerCrouchRatio,
      _slotLocal
    );
    computeHolsterSlotWorldPositions(_torsoAnchor, torsoYawRef.current, _slotLocal, _slotWorld);

    for (let i = 0; i < ALL_HOLSTER_SLOTS.length; i++) {
      const slot = ALL_HOLSTER_SLOTS[i];
      _filledSlots[slot] = loadout.slots[slot] !== null;
    }

    // 3. Resolve holster swaps (Desktop 1-4 quickSlot or VR dominant grip near holster slot)
    const frozen = uiState.paused || !liveFrameState.playerAlive;
    const domGripPressed = domInput.grip >= 0.65;
    const domGripEdge = domGripPressed && !prevDomGripRef.current;
    prevDomGripRef.current = domGripPressed;

    if (!frozen) {
      resolveHolsterInteraction(
        {
          quickSlot: input.quickSlot,
          dominantHandPos: domWorldPos,
          dominantGripPressed: domGripPressed,
          dominantGripEdge: input.mode === 'vr' ? domGripEdge : false,
          slotWorldPositions: _slotWorld,
          filledSlots: _filledSlots,
          activeSlot: loadout.activeSlot,
        },
        _holsterInteractionOut
      );

      if (_holsterInteractionOut.requestedSlot) {
        const prevActive = getActiveWeaponState(loadout);
        const switched = switchActiveSlot(loadout, _holsterInteractionOut.requestedSlot);
        if (switched) {
          if (prevActive) {
            const prevMag = activeMagGroupRefs.current[prevActive.weaponId];
            if (prevMag) {
              prevMag.position.set(0, 0, 0);
              prevMag.rotation.set(0, 0, 0);
            }
          }
          reloadSnapRef.current = 0;
          virtualStockStateRef.current.twoHandedActive = false;
          virtualStockStateRef.current.initialized = false;
          virtualStockStateRef.current.hasRigYaw = false;
          virtualStockStateRef.current.trackingLossTimer = 0;
          virtualStockStateRef.current.engagedByGrip = false;
          virtualStockStateRef.current.gripReleasedLatch = false;
          aimQuatInitRef.current = false;
          prevTwoHandedRef.current = false;
          twoHandReleaseBlendRef.current = 0;
          onTriggerHaptics?.({ hand: dominantHand, intensity: 0.25, durationMs: 25 });
        }
      }

      if (input.laserToggleBtn) {
        loadout.laserEnabled = !loadout.laserEnabled;
        onTriggerHaptics?.({ hand: dominantHand, intensity: 0.18, durationMs: 18 });
      }
    }

    const activeState = getActiveWeaponState(loadout);
    const activeDef = activeState ? getWeaponDefinition(activeState.weaponId) : null;

    // 4. Compute dominant/support hand orientations & Two-Handed Virtual Stock
    _domPos.x = domWorldPos.x;
    _domPos.y = domWorldPos.y;
    _domPos.z = domWorldPos.z;
    _domQuat.set(domWorldQuat.x, domWorldQuat.y, domWorldQuat.z, domWorldQuat.w);

    _supPos.x = supWorldPos.x;
    _supPos.y = supWorldPos.y;
    _supPos.z = supWorldPos.z;
    _supQuat.set(supWorldQuat.x, supWorldQuat.y, supWorldQuat.z, supWorldQuat.w);

    // Dominant hand forward (-Z) and local up (+Y)
    _tmpVecA.set(0, 0, -1).applyQuaternion(_domQuat);
    _domFwd.x = _tmpVecA.x;
    _domFwd.y = _tmpVecA.y;
    _domFwd.z = _tmpVecA.z;

    _tmpVecA.set(0, 1, 0).applyQuaternion(_domQuat);
    _domUp.x = _tmpVecA.x;
    _domUp.y = _tmpVecA.y;
    _domUp.z = _tmpVecA.z;

    const currentRigYaw = liveFrameState.playerRigYaw;
    if (aimQuatInitRef.current && hasRigYawWeaponRef.current) {
      const dYaw = currentRigYaw - lastRigYawWeaponRef.current;
      if (Math.abs(dYaw) > 1e-6) {
        _slotOffsetQuat.setFromAxisAngle(_upAxis, dYaw);
        smoothedAimQuatRef.current.premultiply(_slotOffsetQuat);
      }
    }
    lastRigYawWeaponRef.current = currentRigYaw;
    hasRigYawWeaponRef.current = true;

    const canTwoHand = activeDef !== null && activeDef.foregripOffset !== null;
    let twoHandedActive = false;

    if (activeDef && canTwoHand && activeDef.foregripOffset) {
      // Compute foregrip world position along actual rifle orientation while already two-handed
      // (prevents dominant wrist twist from swinging foregrip away and falsely dropping two-hand grip)
      const foregripBasisQuat =
        virtualStockStateRef.current.twoHandedActive && aimQuatInitRef.current
          ? smoothedAimQuatRef.current
          : _domQuat;
      _tmpVecB
        .set(activeDef.foregripOffset.x, activeDef.foregripOffset.y, activeDef.foregripOffset.z)
        .applyQuaternion(foregripBasisQuat);
      _foregripWorld.x = _domPos.x + _tmpVecB.x;
      _foregripWorld.y = _domPos.y + _tmpVecB.y;
      _foregripWorld.z = _domPos.z + _tmpVecB.z;

      if (input.mode === 'vr') {
        // Full 6DoF VR two-handed virtual stock with hysteresis, vertical foregrip compensation & smoothing
        stepVirtualStock(
          {
            canTwoHand: true,
            dominantHandPos: _domPos,
            dominantHandForward: _domFwd,
            dominantHandUp: _domUp,
            supportHandPos: _supPos,
            supportHandGrip: supInput.grip,
            supportHandTracked: supInput.tracked,
            foregripWorldPos: _foregripWorld,
            foregripOffsetY: activeDef.foregripOffset.y,
            headWorldPos: liveFrameState.playerHeadWorldPos,
            torsoYaw: torsoYawRef.current,
            rigYaw: currentRigYaw,
            dominantHand,
          },
          clampedDt,
          virtualStockStateRef.current,
          _stockResult
        );
        twoHandedActive = _stockResult.twoHandedActive;
      } else {
        // Desktop mode: rifle is stabilized two-handed along camera/head axis (Bodycam ADS/hip)
        twoHandedActive = true;
        _stockResult.twoHandedActive = true;
        _stockResult.weaponPos.x = _domPos.x;
        _stockResult.weaponPos.y = _domPos.y;
        _stockResult.weaponPos.z = _domPos.z;
        _stockResult.aimDir.x = _domFwd.x;
        _stockResult.aimDir.y = _domFwd.y;
        _stockResult.aimDir.z = _domFwd.z;
        _stockResult.shoulderBlend = input.adsActive ? 0.45 : 0.2;
      }
    } else {
      virtualStockStateRef.current.twoHandedActive = false;
      virtualStockStateRef.current.engagedByGrip = false;
      virtualStockStateRef.current.trackingLossTimer = 0;
      _stockResult.twoHandedActive = false;
      _stockResult.weaponPos.x = _domPos.x;
      _stockResult.weaponPos.y = _domPos.y;
      _stockResult.weaponPos.z = _domPos.z;
      _stockResult.aimDir.x = _domFwd.x;
      _stockResult.aimDir.y = _domFwd.y;
      _stockResult.aimDir.z = _domFwd.z;
      _stockResult.shoulderBlend = 0;
    }

    // Build clean true aim orientation `_targetAimQuat` (preserves dominant roll when two-handing in VR)
    // Visual sway, recoil kick, and reload tilt are applied ONLY to `_weaponQuat`, NEVER to `_aimQuat`
    if (twoHandedActive && input.mode === 'vr') {
      _tmpVecA.set(_stockResult.aimDir.x, _stockResult.aimDir.y, _stockResult.aimDir.z).normalize();
      _tmpVecB.set(_domUp.x, _domUp.y, _domUp.z);
      // Orthonormal basis: forward = -Z = aimDir -> +Z = -aimDir
      _tmpVecC.crossVectors(_tmpVecB, _tmpVecA);
      if (_tmpVecC.lengthSq() < 1e-4) {
        _tmpVecC.set(1, 0, 0);
      } else {
        _tmpVecC.normalize();
      }
      // Note: right = cross(aimDir, up), so invert cross(up, aimDir)
      _tmpVecC.negate();
      _tmpVecB.crossVectors(_tmpVecC, _tmpVecA).normalize();
      // Basis columns: X = right (_tmpVecC), Y = up (_tmpVecB), Z = -aimDir
      _tmpMatrix.makeBasis(_tmpVecC, _tmpVecB, _tmpVecA.negate());
      _targetAimQuat.setFromRotationMatrix(_tmpMatrix);
    } else {
      _targetAimQuat.copy(_domQuat);
    }

    if (twoHandedActive !== prevTwoHandedRef.current) {
      prevTwoHandedRef.current = twoHandedActive;
      if (!twoHandedActive && input.mode === 'vr') {
        twoHandReleaseBlendRef.current = 1.0;
      }
    }

    // Smoothly slerp VR two-handed orientation & 1-hand <-> 2-hand transitions (zero sudden jumps)
    if (input.mode === 'vr' && aimQuatInitRef.current) {
      if (twoHandedActive) {
        twoHandReleaseBlendRef.current = 0;
        const orientAlpha = 1 - Math.exp(-28 * clampedDt);
        smoothedAimQuatRef.current.slerp(_targetAimQuat, orientAlpha);
      } else if (twoHandReleaseBlendRef.current > 0.005) {
        const releaseAlpha = 1 - Math.exp(-22 * clampedDt);
        smoothedAimQuatRef.current.slerp(_targetAimQuat, releaseAlpha);
        twoHandReleaseBlendRef.current *= Math.exp(-16 * clampedDt);
        if (smoothedAimQuatRef.current.angleTo(_targetAimQuat) < 0.004) {
          twoHandReleaseBlendRef.current = 0;
        }
      } else {
        smoothedAimQuatRef.current.copy(_targetAimQuat);
      }
    } else {
      smoothedAimQuatRef.current.copy(_targetAimQuat);
      aimQuatInitRef.current = true;
      twoHandReleaseBlendRef.current = 0;
    }

    _aimQuat.copy(smoothedAimQuatRef.current);
    _weaponQuat.copy(_aimQuat);

    // 5. Step pure weapon state machine (cadence, reload, dry-fire, visual recoil)
    if (activeState && activeDef && !frozen) {
      const triggerVal = domInput.trigger;
      stepWeaponState(
        activeState,
        {
          triggerValue: triggerVal,
          reloadPressed: input.reloadBtn,
          crouchRatio: liveFrameState.playerCrouchRatio,
          horizontalSpeed,
          twoHandedActive,
        },
        clampedDt,
        _weaponStepOut
      );

      // Desktop-only subtle weapon sway (walk bobbing X/Y + rotational camera-turn inertia).
      // Reduced to 25% during ADS; disabled in VR where 6DoF hands already have natural motion.
      let bobX = 0;
      let bobY = 0;
      if (!headPoseInitRef.current) {
        prevHeadYawRef.current = _headYawPitch.yaw;
        prevHeadPitchRef.current = _headYawPitch.pitch;
        headPoseInitRef.current = true;
      }
      const deltaHeadYaw = wrapAngleRad(_headYawPitch.yaw - prevHeadYawRef.current);
      const deltaHeadPitch = _headYawPitch.pitch - prevHeadPitchRef.current;
      prevHeadYawRef.current = _headYawPitch.yaw;
      prevHeadPitchRef.current = _headYawPitch.pitch;

      if (input.mode === 'desktop') {
        const adsBlend = clampNumber(liveFrameState.adsBlend, 0, 1);
        const adsSwayScale = 1 - 0.75 * adsBlend; // 100% hip, 25% ADS
        const yawVel = deltaHeadYaw / clampedDt;
        const pitchVel = deltaHeadPitch / clampedDt;

        const targetSwayYaw = clampNumber(-yawVel * 0.014, -0.055, 0.055) * adsSwayScale;
        const targetSwayPitch = clampNumber(-pitchVel * 0.011, -0.04, 0.04) * adsSwayScale;
        const targetSwayRoll = clampNumber(yawVel * 0.018, -0.065, 0.065) * adsSwayScale;

        const swayAlpha = 1 - Math.exp(-12 * clampedDt);
        swayYawRef.current += (targetSwayYaw - swayYawRef.current) * swayAlpha;
        swayPitchRef.current += (targetSwayPitch - swayPitchRef.current) * swayAlpha;
        swayRollRef.current += (targetSwayRoll - swayRollRef.current) * swayAlpha;

        const speedRatio = liveFrameState.playerGrounded
          ? clampNumber(horizontalSpeed / 4.6, 0, 1)
          : 0;
        bobAmpRef.current += (speedRatio - bobAmpRef.current) * Math.min(1, clampedDt * 10);
        if (speedRatio > 0.05) {
          walkPhaseRef.current += clampedDt * (7.5 + speedRatio * 3.0);
        }
        idleTimeRef.current += clampedDt;

        const breathY = Math.sin(idleTimeRef.current * 1.7) * 0.0012 * (1 - 0.85 * adsBlend);
        bobX = Math.cos(walkPhaseRef.current * 0.5) * 0.0085 * bobAmpRef.current * adsSwayScale;
        bobY =
          -Math.abs(Math.sin(walkPhaseRef.current * 0.5)) * 0.0065 * bobAmpRef.current * adsSwayScale +
          breathY;

        if (
          Math.abs(swayPitchRef.current) > 1e-4 ||
          Math.abs(swayYawRef.current) > 1e-4 ||
          Math.abs(swayRollRef.current) > 1e-4
        ) {
          _tmpEuler.set(swayPitchRef.current, swayYawRef.current, swayRollRef.current, 'YXZ');
          _swayQuat.setFromEuler(_tmpEuler);
          _weaponQuat.multiply(_swayQuat);
        }
      } else {
        swayYawRef.current = 0;
        swayPitchRef.current = 0;
        swayRollRef.current = 0;
        bobAmpRef.current = 0;
      }

      // Trigger upward seating snap when reload finishes
      if (_weaponStepOut.reloadFinished) {
        reloadSnapRef.current = 1;
      } else if (reloadSnapRef.current > 0) {
        reloadSnapRef.current *= Math.exp(-14 * clampedDt);
        if (reloadSnapRef.current < 0.002) {
          reloadSnapRef.current = 0;
        }
      }

      // Apply reload tilt (~20° sideways roll) & magazine drop/insert animation (Desktop + VR)
      const targetReloadTilt = activeState.isReloading ? 1 : 0;
      reloadTiltRef.current += (targetReloadTilt - reloadTiltRef.current) * Math.min(1, clampedDt * 10);

      // Compute final visual weapon orientation = base * sway * visualRecoil * reloadTilt
      // STRICTLY on the weapon/hand transform — NEVER on the camera!
      _tmpEuler.set(activeState.recoilPitchRad, activeState.recoilYawRad, 0, 'YXZ');
      _recoilQuat.setFromEuler(_tmpEuler);
      _weaponQuat.multiply(_recoilQuat);

      if (reloadTiltRef.current > 0.005 || reloadSnapRef.current > 0.002) {
        const tiltSide = isRightDom ? 1 : -1;
        const reloadPitch = 0.14 * reloadTiltRef.current + 0.048 * reloadSnapRef.current;
        const reloadYaw = 0.12 * tiltSide * reloadTiltRef.current;
        const reloadRoll = 0.35 * tiltSide * reloadTiltRef.current; // ~20° sideways tilt
        _tmpEuler.set(reloadPitch, reloadYaw, reloadRoll, 'YXZ');
        _reloadQuat.setFromEuler(_tmpEuler);
        _weaponQuat.multiply(_reloadQuat);
      }

      // Animate magazine subgroup (`name="weapon-mag"`) without React re-renders
      const activeMag = activeMagGroupRefs.current[activeState.weaponId];
      if (activeMag) {
        if (activeState.isReloading && activeDef.reloadTimeSec > 0) {
          const reloadProgress = clampNumber(
            1 - activeState.reloadTimerSec / activeDef.reloadTimeSec,
            0,
            1
          );
          const magDrop = computeReloadMagDrop(reloadProgress);
          if (activeDef.category === 'pistol') {
            activeMag.position.set(0, -0.16 * magDrop, 0.042 * magDrop);
            activeMag.rotation.set(0, 0, 0);
          } else {
            activeMag.position.set(0, -0.22 * magDrop, -0.038 * magDrop);
            activeMag.rotation.set(0.14 * magDrop, 0, 0);
          }
        } else {
          activeMag.position.set(0, 0, 0);
          activeMag.rotation.set(0, 0, 0);
        }
      }

      // Apply visual kickback (+Z), Desktop walk bob (X/Y), and reload finish snap (+Y) in weapon space
      const snapY = 0.01 * reloadSnapRef.current;
      _tmpVecA
        .set(bobX, bobY + snapY, activeState.recoilKickbackM)
        .applyQuaternion(_weaponQuat);
      const weaponPosX = _stockResult.weaponPos.x + _tmpVecA.x;
      const weaponPosY = _stockResult.weaponPos.y + _tmpVecA.y;
      const weaponPosZ = _stockResult.weaponPos.z + _tmpVecA.z;

      // Update active weapon root transform
      const activeRoot = activeWeaponRootRef.current;
      if (activeRoot) {
        activeRoot.visible = domInput.tracked;
        activeRoot.position.set(weaponPosX, weaponPosY, weaponPosZ);
        activeRoot.quaternion.copy(_weaponQuat);
      }

      // Compute TRUE un-recoiled breech, muzzle & aim direction for ballistics and tactical laser
      // (strictly from `_stockResult.weaponPos` + `_aimQuat` so visual recoil never skews shots 1-2 or the laser)
      _tmpVecA
        .set(activeDef.breechOffset.x, activeDef.breechOffset.y, activeDef.breechOffset.z)
        .applyQuaternion(_aimQuat);
      _breechWorld.x = _stockResult.weaponPos.x + _tmpVecA.x;
      _breechWorld.y = _stockResult.weaponPos.y + _tmpVecA.y;
      _breechWorld.z = _stockResult.weaponPos.z + _tmpVecA.z;

      _tmpVecA
        .set(activeDef.muzzleOffset.x, activeDef.muzzleOffset.y, activeDef.muzzleOffset.z)
        .applyQuaternion(_aimQuat);
      _muzzleWorld.x = _stockResult.weaponPos.x + _tmpVecA.x;
      _muzzleWorld.y = _stockResult.weaponPos.y + _tmpVecA.y;
      _muzzleWorld.z = _stockResult.weaponPos.z + _tmpVecA.z;

      _tmpVecA.set(0, 0, -1).applyQuaternion(_aimQuat).normalize();
      _aimDir.x = _tmpVecA.x;
      _aimDir.y = _tmpVecA.y;
      _aimDir.z = _tmpVecA.z;

      // Visual muzzle & ejection port (follows rendered 3D weapon transform for muzzle flash & brass casings)
      _tmpVecA
        .set(activeDef.muzzleOffset.x, activeDef.muzzleOffset.y, activeDef.muzzleOffset.z)
        .applyQuaternion(_weaponQuat);
      _visualMuzzleWorld.x = weaponPosX + _tmpVecA.x;
      _visualMuzzleWorld.y = weaponPosY + _tmpVecA.y;
      _visualMuzzleWorld.z = weaponPosZ + _tmpVecA.z;

      _tmpVecA
        .set(activeDef.ejectionOffset.x, activeDef.ejectionOffset.y, activeDef.ejectionOffset.z)
        .applyQuaternion(_weaponQuat);
      _ejectionWorld.x = weaponPosX + _tmpVecA.x;
      _ejectionWorld.y = weaponPosY + _tmpVecA.y;
      _ejectionWorld.z = weaponPosZ + _tmpVecA.z;

      // Reload events & light haptics
      if (_weaponStepOut.reloadStarted) {
        gameEvents.emit('reloadStarted', {
          weaponId: activeState.weaponId,
          position: { x: weaponPosX, y: weaponPosY, z: weaponPosZ },
          durationSec: _weaponStepOut.reloadDurationSec,
        });
        gameEvents.emit('noise', {
          position: { x: weaponPosX, y: weaponPosY, z: weaponPosZ },
          radius: 10,
          sourceId: 'player',
          team: loadout.team,
          kind: 'reload',
          timestamp: performance.now(),
        });
        onTriggerHaptics?.({ hand: dominantHand, intensity: 0.25, durationMs: 30 });
      }
      if (_weaponStepOut.reloadFinished) {
        gameEvents.emit('reloadFinished', {
          weaponId: activeState.weaponId,
          position: { x: weaponPosX, y: weaponPosY, z: weaponPosZ },
        });
        onTriggerHaptics?.({ hand: dominantHand, intensity: 0.35, durationMs: 35 });
      }

      // Dry-fire event & crisp click haptics
      if (_weaponStepOut.dryFired) {
        gameEvents.emit('dryFire', {
          weaponId: activeState.weaponId,
          position: { x: _breechWorld.x, y: _breechWorld.y, z: _breechWorld.z },
        });
        onTriggerHaptics?.({ hand: dominantHand, intensity: 0.22, durationMs: 18 });
      }

      // Firing ballistics + VFX + Events + Differentiated Haptics
      if (_weaponStepOut.fired) {
        const randAngle = Math.random() * Math.PI * 2;
        const randRadius = Math.sqrt(Math.random());
        // Apply CS2 deterministic spray (pitch +up, yaw +right/-left) + effectiveSpreadRad
        // in local weapon space (-Z forward), then rotate into world space via clean `_aimQuat`
        applySprayAndSpreadToDirection(
          _localNegZ,
          _weaponStepOut.sprayPitchRad,
          _weaponStepOut.sprayYawRad,
          _weaponStepOut.effectiveSpreadRad,
          randAngle,
          randRadius,
          _localShotDir
        );
        _tmpVecA
          .set(_localShotDir.x, _localShotDir.y, _localShotDir.z)
          .applyQuaternion(_aimQuat)
          .normalize();
        _spreadDir.x = _tmpVecA.x;
        _spreadDir.y = _tmpVecA.y;
        _spreadDir.z = _tmpVecA.z;

        const shotResult = resolveShotBallistics({
          weaponId: activeState.weaponId,
          breechPos: _breechWorld,
          muzzlePos: _muzzleWorld,
          aimDir: _spreadDir,
          attackerId: 'player',
          attackerTeam: loadout.team,
          worldBoxes: raycastBlocks,
          targets: targetRegistry.getTargets(),
          friendlyFire: false,
        });

        gameEvents.emit('weaponFired', {
          shooterId: 'player',
          team: loadout.team,
          weaponId: activeState.weaponId,
          origin: { x: _muzzleWorld.x, y: _muzzleWorld.y, z: _muzzleWorld.z },
          direction: { x: _spreadDir.x, y: _spreadDir.y, z: _spreadDir.z },
          ammoRemaining: activeState.ammoInMag,
          magSize: activeDef.magSize,
          isPlayer: true,
        });

        if (_weaponStepOut.noiseRadiusM > 0) {
          gameEvents.emit('noise', {
            position: { x: _muzzleWorld.x, y: _muzzleWorld.y, z: _muzzleWorld.z },
            radius: _weaponStepOut.noiseRadiusM,
            sourceId: 'player',
            team: loadout.team,
            kind: 'gunshot',
            timestamp: performance.now(),
          });
        }

        // Differentiated haptics (stronger on rifle, medium on pistol, subtle offhand kick)
        onTriggerHaptics?.({
          hand: dominantHand,
          intensity: activeDef.haptics.intensity,
          durationMs: activeDef.haptics.durationMs,
        });
        if (twoHandedActive && activeDef.haptics.supportHandScale > 0) {
          onTriggerHaptics?.({
            hand: isRightDom ? 'left' : 'right',
            intensity: activeDef.haptics.intensity * activeDef.haptics.supportHandScale,
            durationMs: Math.round(activeDef.haptics.durationMs * 0.75),
          });
        }

        // Muzzle flash for firearms (attached to rendered visual muzzle)
        if (!_weaponStepOut.isMelee) {
          muzzleFlashTimerRef.current = activeDef.silenced ? 0.02 : 0.036;
          const flash = muzzleFlashRef.current;
          if (flash) {
            flash.visible = true;
            flash.position.set(_visualMuzzleWorld.x, _visualMuzzleWorld.y, _visualMuzzleWorld.z);
            flash.quaternion.copy(_weaponQuat);
            flash.rotateZ(Math.random() * Math.PI * 2);
            const flashScale = activeDef.silenced ? 0.45 : activeDef.category === 'rifle' ? 1.15 : 0.78;
            flash.scale.set(flashScale, flashScale, flashScale * 1.4);
          }
        }

        // Subtle tracer every 3rd bullet
        if (_weaponStepOut.isTracer) {
          const idx = tracerCursorRef.current;
          tracerCursorRef.current = (idx + 1) % TRACER_POOL_SIZE;
          const tr = tracersRef.current[idx];
          tr.active = true;
          tr.life = 0;
          tr.maxLife = 0.07;
          tr.startX = _visualMuzzleWorld.x;
          tr.startY = _visualMuzzleWorld.y;
          tr.startZ = _visualMuzzleWorld.z;
          tr.endX = shotResult.point.x;
          tr.endY = shotResult.point.y;
          tr.endZ = shotResult.point.z;
        }

        // Brass casing ejection with simple ballistic arc
        if (_weaponStepOut.ejectCasing) {
          const idx = casingCursorRef.current;
          casingCursorRef.current = (idx + 1) % CASING_POOL_SIZE;
          const c = casingsRef.current[idx];
          c.active = true;
          c.life = 1.25;
          c.px = _ejectionWorld.x;
          c.py = _ejectionWorld.y;
          c.pz = _ejectionWorld.z;
          // Eject right (+X) and slightly up (+Y) & back (+Z) in weapon space
          _tmpVecA
            .set(1.4 + Math.random() * 0.5, 1.1 + Math.random() * 0.4, 0.35 + Math.random() * 0.3)
            .applyQuaternion(_weaponQuat);
          c.vx = _tmpVecA.x + liveFrameState.playerVelocity.x * 0.4;
          c.vy = _tmpVecA.y;
          c.vz = _tmpVecA.z + liveFrameState.playerVelocity.z * 0.4;
          c.rx = Math.random() * Math.PI;
          c.ry = Math.random() * Math.PI;
          c.rz = Math.random() * Math.PI;
          c.avx = 12 + Math.random() * 10;
          c.avy = 9 + Math.random() * 10;
          c.groundY = liveFrameState.playerWorldPos.y + 0.015;
        }

        // Impact sparks, marks & target callbacks
        if (shotResult.kind === 'target') {
          shotResult.target.onHit?.(shotResult.hitInfo);
          gameEvents.emit('targetHit', {
            targetId: shotResult.hitInfo.targetId,
            isHeadshot: shotResult.hitInfo.isHeadshot,
            position: shotResult.hitInfo.point,
          });
          spawnSparks(
            sparksRef.current,
            sparkCursorRef,
            shotResult.point.x,
            shotResult.point.y,
            shotResult.point.z,
            shotResult.normal.x,
            shotResult.normal.y,
            shotResult.normal.z,
            shotResult.hitInfo.isHeadshot ? 5 : 3
          );
        } else if (shotResult.kind === 'world') {
          spawnSparks(
            sparksRef.current,
            sparkCursorRef,
            shotResult.point.x,
            shotResult.point.y,
            shotResult.point.z,
            shotResult.normal.x,
            shotResult.normal.y,
            shotResult.normal.z,
            4
          );

          const mIdx = impactMarkCursorRef.current;
          impactMarkCursorRef.current = (mIdx + 1) % IMPACT_MARK_POOL_SIZE;
          const mark = impactMarksRef.current[mIdx];
          mark.active = true;
          mark.px = shotResult.point.x + shotResult.normal.x * 0.008;
          mark.py = shotResult.point.y + shotResult.normal.y * 0.008;
          mark.pz = shotResult.point.z + shotResult.normal.z * 0.008;
          mark.nx = shotResult.normal.x;
          mark.ny = shotResult.normal.y;
          mark.nz = shotResult.normal.z;
          impactMarksDirtyRef.current = true;
        }
      }

      // 6. Toggle visible active 3D weapon model (zero React re-renders)
      for (let i = 0; i < ALL_WEAPON_IDS.length; i++) {
        const wid = ALL_WEAPON_IDS[i];
        const grp = activeWeaponModelRefs.current[wid];
        if (grp) {
          grp.visible = wid === activeState.weaponId;
        }
      }

      // 7. Tactical Laser Sight (beam + dot on raycast hit)
      const showLaser =
        loadout.laserEnabled &&
        !activeState.isReloading &&
        (activeDef.category === 'rifle' || activeDef.category === 'pistol') &&
        domInput.tracked;

      const beam = laserBeamRef.current;
      const dot = laserDotRef.current;
      if (showLaser && beam && dot) {
        const clipHit = checkBarrelClipping(
          _breechWorld,
          _aimDir,
          activeDef.barrelLengthM,
          raycastBlocks
        );
        if (clipHit) {
          beam.visible = false;
          dot.visible = true;
          dot.position.set(
            clipHit.point.x + clipHit.normal.x * 0.006,
            clipHit.point.y + clipHit.normal.y * 0.006,
            clipHit.point.z + clipHit.normal.z * 0.006
          );
        } else {
          const laserRange = 60;
          const worldHit = raycastWorldBoxes(_muzzleWorld, _aimDir, laserRange, raycastBlocks);
          const maxTargetDist = worldHit ? worldHit.distance : laserRange;
          const targetHit = raycastTargets(
            _muzzleWorld,
            _aimDir,
            maxTargetDist,
            targetRegistry.getTargets()
          );
          const hitPoint = targetHit ? targetHit.point : worldHit?.point;
          const hitNormal = targetHit ? targetHit.normal : worldHit?.normal;
          const dist = targetHit ? targetHit.distance : worldHit ? worldHit.distance : laserRange;

          beam.visible = true;
          beam.position.set(
            _muzzleWorld.x + _aimDir.x * dist * 0.5,
            _muzzleWorld.y + _aimDir.y * dist * 0.5,
            _muzzleWorld.z + _aimDir.z * dist * 0.5
          );
          // laserBeamGeo is rotated along local Z; copying `_aimQuat` directly aligns it
          // 100% collinearly with `_aimDir` (-Z) at every angle (no setFromUnitVectors flip).
          beam.quaternion.copy(_aimQuat);
          beam.scale.set(1, 1, Math.max(0.02, dist));

          if (hitPoint && hitNormal) {
            dot.visible = true;
            dot.position.set(
              hitPoint.x + hitNormal.x * 0.008,
              hitPoint.y + hitNormal.y * 0.008,
              hitPoint.z + hitNormal.z * 0.008
            );
            const dotScale = clampNumber(0.85 + dist * 0.03, 0.85, 2.2);
            dot.scale.set(dotScale, dotScale, dotScale);
          } else {
            dot.visible = false;
          }
        }
      } else {
        if (beam) beam.visible = false;
        if (dot) dot.visible = false;
      }

      // 8. Sync liveFrameState weapon telemetry (zero React re-renders)
      liveFrameState.activeWeaponId = activeState.weaponId;
      liveFrameState.activeSlot = loadout.activeSlot;
      liveFrameState.ammoInMag = activeState.ammoInMag;
      liveFrameState.ammoReserve = activeState.ammoReserve;
      liveFrameState.magSize = activeDef.magSize;
      liveFrameState.isReloading = activeState.isReloading;
      liveFrameState.laserEnabled = loadout.laserEnabled;
      liveFrameState.twoHandedActive = twoHandedActive;
    }

    // 9. Update tactical gloved hands using calibrated weapon grip & foregrip sockets
    const rightGroup = rightHandGroupRef.current;
    const leftGroup = leftHandGroupRef.current;
    const domGroup = isRightDom ? rightGroup : leftGroup;
    const supGroup = isRightDom ? leftGroup : rightGroup;
    const sockets = activeState ? WEAPON_HAND_SOCKETS[activeState.weaponId] : null;
    const handMirror = isRightDom ? 1 : -1;

    if (domGroup) {
      domGroup.visible = domInput.tracked;
      if (activeWeaponRootRef.current && sockets) {
        const dp = sockets.dominant.position;
        const dr = sockets.dominant.rotation;
        _tmpVecA.set(dp[0] * handMirror, dp[1], dp[2]).applyQuaternion(_weaponQuat);
        domGroup.position.set(
          activeWeaponRootRef.current.position.x + _tmpVecA.x,
          activeWeaponRootRef.current.position.y + _tmpVecA.y,
          activeWeaponRootRef.current.position.z + _tmpVecA.z
        );
        _tmpEuler.set(dr[0], dr[1] * handMirror, dr[2] * handMirror, 'XYZ');
        _slotOffsetQuat.setFromEuler(_tmpEuler);
        domGroup.quaternion.copy(_weaponQuat).multiply(_slotOffsetQuat);
      } else {
        domGroup.position.set(_domPos.x, _domPos.y, _domPos.z);
        domGroup.quaternion.copy(_domQuat);
      }
    }

    if (supGroup) {
      supGroup.visible = supInput.tracked;
      if (twoHandedActive && sockets?.support && activeWeaponRootRef.current) {
        const sp = sockets.support.position;
        const sr = sockets.support.rotation;
        _tmpVecA.set(sp[0] * handMirror, sp[1], sp[2]).applyQuaternion(_weaponQuat);
        supGroup.position.set(
          activeWeaponRootRef.current.position.x + _tmpVecA.x,
          activeWeaponRootRef.current.position.y + _tmpVecA.y,
          activeWeaponRootRef.current.position.z + _tmpVecA.z
        );
        _tmpEuler.set(sr[0], sr[1] * handMirror, sr[2] * handMirror, 'XYZ');
        _slotOffsetQuat.setFromEuler(_tmpEuler);
        supGroup.quaternion.copy(_weaponQuat).multiply(_slotOffsetQuat);
      } else {
        supGroup.position.set(_supPos.x, _supPos.y, _supPos.z);
        supGroup.quaternion.copy(_supQuat);
      }
    }

    // 10. Position body holster weapons & proximity grab indicators
    _holsterQuat.setFromAxisAngle(_upAxis, torsoYawRef.current);
    for (let i = 0; i < ALL_HOLSTER_SLOTS.length; i++) {
      const slot = ALL_HOLSTER_SLOTS[i];
      const slotGroup = holsterSlotGroupRefs.current[slot];
      const slotWeapon = loadout.slots[slot];
      const isHolstered = slotWeapon !== null && slot !== loadout.activeSlot;

      if (slotGroup) {
        const sp = _slotWorld[slot];
        slotGroup.position.set(sp.x, sp.y, sp.z);
        const rot = HOLSTER_SLOT_ROTATIONS[slot];
        _tmpEuler.set(rot[0], rot[1], rot[2], 'YXZ');
        _slotOffsetQuat.setFromEuler(_tmpEuler);
        slotGroup.quaternion.copy(_holsterQuat).multiply(_slotOffsetQuat);
        slotGroup.visible = isHolstered;

        if (isHolstered && slotWeapon) {
          const modelMap = holsterModelRefs.current[slot];
          for (let w = 0; w < ALL_WEAPON_IDS.length; w++) {
            const wid = ALL_WEAPON_IDS[w];
            const modelGrp = modelMap[wid];
            if (modelGrp) {
              modelGrp.visible = wid === slotWeapon.weaponId;
            }
          }
        }
      }

      const pad = holsterPadMeshRefs.current[slot];
      if (pad) {
        const hovered =
          input.mode === 'vr' &&
          _holsterInteractionOut.hoveredSlot === slot &&
          slot !== loadout.activeSlot;
        pad.visible = hovered;
        if (hovered) {
          const sp = _slotWorld[slot];
          pad.position.set(sp.x, sp.y, sp.z);
          pad.quaternion.copy(_holsterQuat);
        }
      }
    }

    // 11. Update Muzzle Flash & InstancedMesh Object Pools (zero GC allocations)
    if (muzzleFlashTimerRef.current > 0) {
      muzzleFlashTimerRef.current -= clampedDt;
      if (muzzleFlashTimerRef.current <= 0 && muzzleFlashRef.current) {
        muzzleFlashRef.current.visible = false;
      }
    }

    // 11a. Tracers pool
    const tracerMesh = tracerMeshRef.current;
    if (tracerMesh) {
      let dirty = false;
      const list = tracersRef.current;
      for (let i = 0; i < TRACER_POOL_SIZE; i++) {
        const tr = list[i];
        if (!tr.active) continue;
        dirty = true;
        tr.life += clampedDt;
        if (tr.life >= tr.maxLife) {
          tr.active = false;
          tracerMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }

        const t = tr.life / tr.maxLife;
        _tmpVecA.set(tr.endX - tr.startX, tr.endY - tr.startY, tr.endZ - tr.startZ);
        const totalDist = _tmpVecA.length();
        if (totalDist < 0.05) {
          tr.active = false;
          tracerMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }
        _tmpVecA.multiplyScalar(1 / totalDist);

        // Streak flies rapidly from muzzle toward impact
        const segLen = Math.min(totalDist, Math.max(0.4, totalDist * 0.28));
        const headDist = Math.min(totalDist, t * (totalDist + segLen));
        const centerDist = Math.max(segLen * 0.5, headDist - segLen * 0.5);

        _tmpVecB.set(
          tr.startX + _tmpVecA.x * centerDist,
          tr.startY + _tmpVecA.y * centerDist,
          tr.startZ + _tmpVecA.z * centerDist
        );
        _alignQuat.setFromUnitVectors(_posZAxis, _tmpVecA);
        const thickness = 1 - t * 0.65;
        _tmpScale.set(thickness, thickness, segLen);
        _tmpMatrix.compose(_tmpVecB, _alignQuat, _tmpScale);
        tracerMesh.setMatrixAt(i, _tmpMatrix);
      }
      if (dirty) tracerMesh.instanceMatrix.needsUpdate = true;
    }

    // 11b. Brass casings pool
    const casingMesh = casingMeshRef.current;
    if (casingMesh) {
      let dirty = false;
      const list = casingsRef.current;
      for (let i = 0; i < CASING_POOL_SIZE; i++) {
        const c = list[i];
        if (!c.active) continue;
        dirty = true;
        c.life -= clampedDt;
        if (c.life <= 0) {
          c.active = false;
          casingMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }

        c.vy -= 9.81 * clampedDt;
        c.px += c.vx * clampedDt;
        c.py += c.vy * clampedDt;
        c.pz += c.vz * clampedDt;

        if (c.py < c.groundY) {
          c.py = c.groundY;
          c.vy = Math.abs(c.vy) * 0.35;
          c.vx *= 0.6;
          c.vz *= 0.6;
          c.avx *= 0.5;
          c.avy *= 0.5;
        }

        c.rx += c.avx * clampedDt;
        c.ry += c.avy * clampedDt;
        _tmpVecA.set(c.px, c.py, c.pz);
        _tmpEuler.set(c.rx, c.ry, c.rz, 'XYZ');
        _alignQuat.setFromEuler(_tmpEuler);
        const fadeScale = c.life < 0.25 ? c.life / 0.25 : 1;
        _tmpScale.set(fadeScale, fadeScale, fadeScale);
        _tmpMatrix.compose(_tmpVecA, _alignQuat, _tmpScale);
        casingMesh.setMatrixAt(i, _tmpMatrix);
      }
      if (dirty) casingMesh.instanceMatrix.needsUpdate = true;
    }

    // 11c. Impact sparks pool
    const sparkMesh = sparkMeshRef.current;
    if (sparkMesh) {
      let dirty = false;
      const list = sparksRef.current;
      for (let i = 0; i < SPARK_POOL_SIZE; i++) {
        const s = list[i];
        if (!s.active) continue;
        dirty = true;
        s.life += clampedDt;
        if (s.life >= s.maxLife) {
          s.active = false;
          sparkMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }

        s.vy -= 8.5 * clampedDt;
        s.px += s.vx * clampedDt;
        s.py += s.vy * clampedDt;
        s.pz += s.vz * clampedDt;

        const shrink = 1 - s.life / s.maxLife;
        _tmpVecA.set(s.px, s.py, s.pz);
        _tmpVecB.set(s.vx, s.vy, s.vz);
        if (_tmpVecB.lengthSq() > 1e-4) {
          _tmpVecB.normalize();
          _alignQuat.setFromUnitVectors(_posZAxis, _tmpVecB);
        } else {
          _alignQuat.identity();
        }
        _tmpScale.set(shrink, shrink, shrink);
        _tmpMatrix.compose(_tmpVecA, _alignQuat, _tmpScale);
        sparkMesh.setMatrixAt(i, _tmpMatrix);
      }
      if (dirty) sparkMesh.instanceMatrix.needsUpdate = true;
    }

    // 11d. Bullet impact marks ring buffer (only updates GPU buffer when new mark added)
    const markMesh = impactMarkMeshRef.current;
    if (markMesh && impactMarksDirtyRef.current) {
      impactMarksDirtyRef.current = false;
      const list = impactMarksRef.current;
      for (let i = 0; i < IMPACT_MARK_POOL_SIZE; i++) {
        const m = list[i];
        if (!m.active) {
          markMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }
        _tmpVecA.set(m.px, m.py, m.pz);
        _tmpVecB.set(m.nx, m.ny, m.nz).normalize();
        _alignQuat.setFromUnitVectors(_posZAxis, _tmpVecB);
        _tmpScale.set(1, 1, 1);
        _tmpMatrix.compose(_tmpVecA, _alignQuat, _tmpScale);
        markMesh.setMatrixAt(i, _tmpMatrix);
      }
      markMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group name="weapon-system">
      {/* Tactical gloved hands & forearms (differentiated by team T/CT) */}
      <group ref={leftHandGroupRef} name="player-hand-left">
        <TacticalGloveModel side="left" team={playerTeam} materials={materials} />
      </group>
      <group ref={rightHandGroupRef} name="player-hand-right">
        <TacticalGloveModel side="right" team={playerTeam} materials={materials} />
      </group>

      {/* Active weapon held in dominant hand (pre-mounted models toggled via .visible) */}
      <group ref={activeWeaponRootRef} name="active-weapon-root">
        {ALL_WEAPON_IDS.map((wid) => (
          <group
            key={wid}
            ref={(el) => {
              activeWeaponModelRefs.current[wid] = el;
            }}
            visible={wid === 'ak47'}
          >
            <WeaponModel weaponId={wid} materials={materials} />
          </group>
        ))}
      </group>

      {/* 4 Body Holster slots (primary shoulder, secondary hip, melee hip, bomb back) */}
      {ALL_HOLSTER_SLOTS.map((slot) => (
        <group
          key={slot}
          ref={(el) => {
            holsterSlotGroupRefs.current[slot] = el;
          }}
          visible={false}
          name={`holster-slot-${slot}`}
        >
          {ALL_WEAPON_IDS.filter((wid) => getWeaponDefinition(wid).slot === slot).map((wid) => (
            <group
              key={wid}
              ref={(el) => {
                holsterModelRefs.current[slot][wid] = el;
              }}
              visible={false}
            >
              <WeaponModel weaponId={wid} materials={materials} />
            </group>
          ))}
        </group>
      ))}

      {/* Subtle VR holster proximity highlight rings */}
      {ALL_HOLSTER_SLOTS.map((slot) => (
        <mesh
          key={`pad-${slot}`}
          ref={(el) => {
            holsterPadMeshRefs.current[slot] = el;
          }}
          geometry={vfx.padGeo}
          material={vfx.padMat}
          visible={false}
          frustumCulled={false}
        />
      ))}

      {/* Optional Tactical Laser Sight (beam + emissive impact dot) */}
      <mesh
        ref={laserBeamRef}
        geometry={vfx.laserBeamGeo}
        material={vfx.laserBeamMat}
        visible={false}
        frustumCulled={false}
        name="tactical-laser-beam"
      />
      <mesh
        ref={laserDotRef}
        geometry={vfx.laserDotGeo}
        material={vfx.laserDotMat}
        visible={false}
        frustumCulled={false}
        name="tactical-laser-dot"
      />

      {/* AAA Volumetric Additive Muzzle Flash (3 crossed fiery planes + dynamic point light) */}
      <group
        ref={muzzleFlashRef}
        visible={false}
        name="weapon-muzzle-flash"
      >
        <mesh
          geometry={vfx.muzzleStarGeo}
          material={vfx.muzzleStarMat}
          position={[0, 0, -0.02]}
          frustumCulled={false}
        />
        <mesh
          geometry={vfx.muzzlePlumeGeo}
          material={vfx.muzzlePlumeMat}
          position={[0, 0, -0.11]}
          rotation={[0, Math.PI / 2, 0]}
          frustumCulled={false}
        />
        <mesh
          geometry={vfx.muzzlePlumeGeo}
          material={vfx.muzzlePlumeMat}
          position={[0, 0, -0.11]}
          rotation={[Math.PI / 2, Math.PI / 2, 0]}
          frustumCulled={false}
        />
        <pointLight color="#ffaa42" intensity={7.5} distance={7.5} decay={2} />
      </group>

      {/* Object-Pooled InstancedMesh VFX (4 draw calls total) */}
      <instancedMesh
        ref={tracerMeshRef}
        args={[vfx.tracerGeo, vfx.tracerMat, TRACER_POOL_SIZE]}
        frustumCulled={false}
        name="vfx-tracers"
      />
      <instancedMesh
        ref={casingMeshRef}
        args={[vfx.casingGeo, vfx.casingMat, CASING_POOL_SIZE]}
        frustumCulled={false}
        name="vfx-casings"
      />
      <instancedMesh
        ref={sparkMeshRef}
        args={[vfx.sparkGeo, vfx.sparkMat, SPARK_POOL_SIZE]}
        frustumCulled={false}
        name="vfx-sparks"
      />
      <instancedMesh
        ref={impactMarkMeshRef}
        args={[vfx.impactGeo, vfx.impactMat, IMPACT_MARK_POOL_SIZE]}
        frustumCulled={false}
        name="vfx-impact-marks"
      />
    </group>
  );
}

function spawnSparks(
  pool: SparkInstance[],
  cursorRef: { current: number },
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  count: number
): void {
  for (let k = 0; k < count; k++) {
    const idx = cursorRef.current;
    cursorRef.current = (idx + 1) % SPARK_POOL_SIZE;
    const sp = pool[idx];
    sp.active = true;
    sp.life = 0;
    sp.maxLife = 0.12 + Math.random() * 0.08;
    sp.px = px;
    sp.py = py;
    sp.pz = pz;
    const speed = 2.4 + Math.random() * 2.8;
    sp.vx = (nx + (Math.random() - 0.5) * 1.1) * speed;
    sp.vy = (ny + 0.35 + Math.random() * 0.8) * speed;
    sp.vz = (nz + (Math.random() - 0.5) * 1.1) * speed;
  }
}
