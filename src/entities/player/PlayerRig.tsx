import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  CapsuleCollider,
  RigidBody,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from '@react-three/rapier';
import { XROrigin } from '@react-three/xr';
import * as THREE from 'three';
import type { KinematicCharacterController } from '@dimforge/rapier3d-compat';
import { gameEvents, liveFrameState, useUiStore } from '@core/runtimeStore';
import {
  AUTOSTEP_MAX_HEIGHT_M,
  CAPSULE_RADIUS,
  CAPSULE_STANDING_HEIGHT,
  HEAD_WALL_RADIUS_M,
  computeCapsuleHalfHeight,
  createFootstepNoiseEvent,
  createLocomotionState,
  createLocomotionStepResult,
  resolveHeadWallCollision,
  stepLocomotion,
  type AntiWallhackResult,
} from '@core/player/locomotion';
import { wallColliderBoxes } from '@world/map/dust2Layout';
import { getSpawnSlot, getZoneAt, isPointInZone } from '@world/zones/zones';

// ============================================================================
// Pre-allocated scratch objects (STRICTLY ZERO ALLOCATIONS inside useFrame)
// ============================================================================
const _desiredMove = { x: 0, y: 0, z: 0 };
const _nextBodyPos = { x: 0, y: 0, z: 0 };
const _colliderOffset = { x: 0, y: CAPSULE_STANDING_HEIGHT * 0.5, z: 0 };
const _headWorld = { x: 0, y: 1.72, z: 0 };
const _rawLeanHead = { x: 0, y: 1.72, z: 0 };
const _wallResult: AntiWallhackResult = {
  penetration: 0,
  wallFade: 0,
  pushback: { x: 0, y: 0, z: 0 },
};
const _locomotionStep = createLocomotionStepResult();
const _rigQuat = new THREE.Quaternion();
const _handQuat = new THREE.Quaternion();
const _worldQuat = new THREE.Quaternion();
const _handPos = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

const INITIAL_HALF_HEIGHT = computeCapsuleHalfHeight(CAPSULE_STANDING_HEIGHT);
const CHARACTER_SKIN_OFFSET = 0.02;
const MAX_SLOPE_CLIMB_RAD = (50 * Math.PI) / 180;
const MIN_SLOPE_SLIDE_RAD = (55 * Math.PI) / 180;
const MAX_FRAME_HORIZ_STEP_M = 0.6;
const MAX_FRAME_UP_STEP_M = 1.2;
const MAX_FRAME_DOWN_STEP_M = 2.5;
const SAFETY_FLOOR_Y = -4.5;

export interface PlayerRigProps {
  /** Invoked on spawn/respawn so DesktopAdapter aligns look yaw with the spawn slot. */
  onSpawnLookYaw?: (yaw: number) => void;
  /** Increment to force a respawn at the active team's spawn slot. */
  respawnSignal?: number;
}

/**
 * Unified VR (Meta Quest 3 WebXR) & Desktop Player Rig:
 * - Rapier KinematicCharacterController with 0.35 m autostep, ramps, gravity, and jump.
 * - Free-body-in-restricted-space VR locomotion: left-stick movement (head or hand oriented),
 *   360° physical turning & peeking (roomscale), physical & button crouch shrinking the capsule
 *   from 1.70 m to 1.02 m, physical & button jump, analog stealth, and anti-wallhack pushback/fade.
 * - Zero React setState and zero heap allocations in `useFrame`.
 */
export function PlayerRig({ onSpawnLookYaw, respawnSignal = 0 }: PlayerRigProps) {
  const { gl, camera } = useThree();
  const { world } = useRapier();

  const bodyRef = useRef<RapierRigidBody>(null);
  const colliderRef = useRef<RapierCollider>(null);
  const xrOriginRef = useRef<THREE.Group>(null);
  const vrFadeMeshRef = useRef<THREE.Mesh>(null);
  const vrDeathBannerRef = useRef<THREE.Mesh>(null);
  const deathCanvasAccumRef = useRef(0);

  const controllerRef = useRef<KinematicCharacterController | null>(null);
  const locomotionStateRef = useRef(createLocomotionState(0));
  const groundedRef = useRef(true);
  const lastHalfHeightRef = useRef(INITIAL_HALF_HEIGHT);
  const prevHeadLocalRef = useRef({ x: 0, z: 0, initialized: false });
  const wasPresentingRef = useRef(false);
  const pendingTeleportRef = useRef<{ x: number; y: number; z: number; yaw: number } | null>(null);

  const initialSpawn = useMemo(() => getSpawnSlot(useUiStore.getState().playerTeam, 0), []);
  // Continuous local kinematic position prevents Rapier 60 Hz vs Quest 3 72/90 Hz micro-stutter
  const kinematicPosRef = useRef({
    x: initialSpawn.position.x,
    y: initialSpawn.position.y,
    z: initialSpawn.position.z,
  });
  const lastValidGroundPosRef = useRef({
    x: initialSpawn.position.x,
    y: initialSpawn.position.y,
    z: initialSpawn.position.z,
  });

  const { fadeGeometry, fadeMaterial, deathCanvas, deathCtx, deathTexture } = useMemo(() => {
    const fGeo = new THREE.SphereGeometry(0.14, 16, 12);
    const fMat = new THREE.MeshBasicMaterial({
      color: '#000000',
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return {
      fadeGeometry: fGeo,
      fadeMaterial: fMat,
      deathCanvas: c,
      deathCtx: ctx,
      deathTexture: tex,
    };
  }, []);

  useEffect(() => {
    return () => {
      fadeGeometry.dispose();
      fadeMaterial.dispose();
      deathTexture.dispose();
    };
  }, [fadeGeometry, fadeMaterial, deathTexture]);

  // Create and configure Rapier KinematicCharacterController
  useEffect(() => {
    const controller = world.createCharacterController(CHARACTER_SKIN_OFFSET);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(AUTOSTEP_MAX_HEIGHT_M, 0.25, false);
    controller.enableSnapToGround(0.32);
    controller.setMaxSlopeClimbAngle(MAX_SLOPE_CLIMB_RAD);
    controller.setMinSlopeSlideAngle(MIN_SLOPE_SLIDE_RAD);
    controller.setSlideEnabled(true);
    controllerRef.current = controller;

    return () => {
      controllerRef.current = null;
      world.removeCharacterController(controller);
    };
  }, [world]);

  // Initialize spawn position & subscribe to team switches outside the render loop
  useEffect(() => {
    const scheduleSpawn = (team: 'T' | 'CT') => {
      const slot = getSpawnSlot(team, 0);
      pendingTeleportRef.current = {
        x: slot.position.x,
        y: slot.position.y,
        z: slot.position.z,
        yaw: slot.yaw,
      };
      onSpawnLookYaw?.(slot.yaw);
    };

    scheduleSpawn(useUiStore.getState().playerTeam);

    let prevTeam = useUiStore.getState().playerTeam;
    const unsubTeam = useUiStore.subscribe((state) => {
      if (state.playerTeam !== prevTeam) {
        prevTeam = state.playerTeam;
        scheduleSpawn(state.playerTeam);
      }
    });

    return () => {
      unsubTeam();
    };
  }, [onSpawnLookYaw, respawnSignal]);

  useFrame((_, delta) => {
    const body = bodyRef.current;
    const collider = colliderRef.current;
    const controller = controllerRef.current;
    if (!body || !collider || !controller) return;

    const clampedDt = Math.min(0.1, Math.max(0.001, delta));
    const uiState = useUiStore.getState();
    const settings = uiState.settings;
    const input = liveFrameState.input;
    const locoState = locomotionStateRef.current;
    const isPresenting = gl.xr.isPresenting;

    // 0. Handle deferred spawn / team-switch teleport cleanly on physics frame
    const pending = pendingTeleportRef.current;
    if (pending) {
      pendingTeleportRef.current = null;
      kinematicPosRef.current.x = pending.x;
      kinematicPosRef.current.y = pending.y;
      kinematicPosRef.current.z = pending.z;
      _nextBodyPos.x = pending.x;
      _nextBodyPos.y = pending.y;
      _nextBodyPos.z = pending.z;
      body.setTranslation(_nextBodyPos, true);
      body.setNextKinematicTranslation(_nextBodyPos);

      locoState.verticalVelocity = 0;
      locoState.footstepDistanceAccum = 0;
      locoState.jumpCooldownTimer = 0;
      locoState.rigYaw = isPresenting ? pending.yaw : 0;
      groundedRef.current = true;
      prevHeadLocalRef.current.initialized = false;

      liveFrameState.playerWorldPos.x = pending.x;
      liveFrameState.playerWorldPos.y = pending.y;
      liveFrameState.playerWorldPos.z = pending.z;
      lastValidGroundPosRef.current.x = pending.x;
      lastValidGroundPosRef.current.y = pending.y;
      lastValidGroundPosRef.current.z = pending.z;
      liveFrameState.playerVelocity.x = 0;
      liveFrameState.playerVelocity.y = 0;
      liveFrameState.playerVelocity.z = 0;
      liveFrameState.playerWallFade = 0;
    }

    // Detect transitions between Desktop and VR sessions
    if (isPresenting !== wasPresentingRef.current) {
      wasPresentingRef.current = isPresenting;
      prevHeadLocalRef.current.initialized = false;
      if (!isPresenting) {
        locoState.rigYaw = 0;
      }
    }

    // Update VR 3D Death Banner & crimson death tint BEFORE early freeze return
    const deathBanner = vrDeathBannerRef.current;
    if (!liveFrameState.playerAlive) {
      if (isPresenting && vrFadeMeshRef.current) {
        vrFadeMeshRef.current.visible = true;
        vrFadeMeshRef.current.position.set(
          liveFrameState.playerHeadWorldPos.x,
          liveFrameState.playerHeadWorldPos.y,
          liveFrameState.playerHeadWorldPos.z
        );
        fadeMaterial.color.set('#380505');
        fadeMaterial.opacity = 0.52;
      }
      if (deathBanner) {
        deathBanner.visible = isPresenting;
        if (isPresenting) {
          _handQuat.set(
            liveFrameState.playerHeadWorldQuat.x,
            liveFrameState.playerHeadWorldQuat.y,
            liveFrameState.playerHeadWorldQuat.z,
            liveFrameState.playerHeadWorldQuat.w
          );
          _handPos.set(0, -0.02, -0.9).applyQuaternion(_handQuat);
          deathBanner.position.set(
            liveFrameState.playerHeadWorldPos.x + _handPos.x,
            liveFrameState.playerHeadWorldPos.y + _handPos.y,
            liveFrameState.playerHeadWorldPos.z + _handPos.z
          );
          deathBanner.quaternion.copy(_handQuat);

          deathCanvasAccumRef.current += clampedDt;
          if (deathCanvasAccumRef.current >= 0.1) {
            deathCanvasAccumRef.current = 0;
            deathCtx.fillStyle = 'rgba(18, 8, 10, 0.92)';
            deathCtx.fillRect(0, 0, deathCanvas.width, deathCanvas.height);
            deathCtx.strokeStyle = '#ef4444';
            deathCtx.lineWidth = 6;
            deathCtx.strokeRect(3, 3, deathCanvas.width - 6, deathCanvas.height - 6);
            deathCtx.fillStyle = '#f87171';
            deathCtx.font = 'bold 44px monospace';
            deathCtx.textAlign = 'center';
            deathCtx.fillText('ELIMINADO', 256, 68);
            deathCtx.fillStyle = '#fef2f2';
            deathCtx.font = 'bold 26px monospace';
            const sec = Math.max(0.1, liveFrameState.playerRespawnTimer).toFixed(1);
            deathCtx.fillText(`Reapareciendo en ${sec}s...`, 256, 122);
            deathTexture.needsUpdate = true;
          }
        }
      }
    } else if (deathBanner) {
      deathBanner.visible = false;
      deathCanvasAccumRef.current = 1;
    }

    // Pause motion while paused or eliminated
    const freezeMotion = uiState.paused || !liveFrameState.playerAlive;
    if (freezeMotion) {
      liveFrameState.playerVelocity.x = 0;
      liveFrameState.playerVelocity.y = 0;
      liveFrameState.playerVelocity.z = 0;
      return;
    }

    // 1. Run pure core locomotion step (zero allocations)
    stepLocomotion(input, settings, groundedRef.current, clampedDt, locoState, _locomotionStep);

    // 2. Dynamically resize Rapier capsule height on physical/button crouch (1.70 m <-> 1.02 m)
    if (Math.abs(_locomotionStep.capsuleHalfHeight - lastHalfHeightRef.current) > 0.004) {
      collider.setHalfHeight(_locomotionStep.capsuleHalfHeight);
      _colliderOffset.x = 0;
      _colliderOffset.y = _locomotionStep.capsuleHeight * 0.5;
      _colliderOffset.z = 0;
      collider.setTranslationWrtParent(_colliderOffset);
      lastHalfHeightRef.current = _locomotionStep.capsuleHalfHeight;
    }

    // 3. Compute roomscale physical head delta in XZ (VR only)
    let roomDeltaWorldX = 0;
    let roomDeltaWorldZ = 0;
    const headLocalX = input.head.position.x;
    const headLocalY = input.head.position.y;
    const headLocalZ = input.head.position.z;

    if (isPresenting) {
      if (!prevHeadLocalRef.current.initialized) {
        prevHeadLocalRef.current.x = headLocalX;
        prevHeadLocalRef.current.z = headLocalZ;
        prevHeadLocalRef.current.initialized = true;
      } else {
        const dLocalX = headLocalX - prevHeadLocalRef.current.x;
        const dLocalZ = headLocalZ - prevHeadLocalRef.current.z;
        prevHeadLocalRef.current.x = headLocalX;
        prevHeadLocalRef.current.z = headLocalZ;

        // Ignore sudden tracking jumps (> 0.6 m in a single frame)
        if (dLocalX * dLocalX + dLocalZ * dLocalZ < 0.36) {
          const cosY = Math.cos(locoState.rigYaw);
          const sinY = Math.sin(locoState.rigYaw);
          roomDeltaWorldX = dLocalX * cosY + dLocalZ * sinY;
          roomDeltaWorldZ = -dLocalX * sinY + dLocalZ * cosY;
        }
      }
    }

    // 4. Solve collision + autostep + ramps via Rapier CharacterController
    _desiredMove.x = Number.isFinite(_locomotionStep.desiredDelta.x + roomDeltaWorldX)
      ? _locomotionStep.desiredDelta.x + roomDeltaWorldX
      : 0;
    _desiredMove.y = Number.isFinite(_locomotionStep.desiredDelta.y)
      ? _locomotionStep.desiredDelta.y
      : 0;
    _desiredMove.z = Number.isFinite(_locomotionStep.desiredDelta.z + roomDeltaWorldZ)
      ? _locomotionStep.desiredDelta.z + roomDeltaWorldZ
      : 0;

    controller.computeColliderMovement(collider, _desiredMove);
    const computed = controller.computedMovement();
    const grounded = controller.computedGrounded();
    groundedRef.current = grounded;

    // Sanitize non-finite values & clamp single-frame displacement so Rapier corner edge-cases
    // can never launch the player out of bounds or trigger the safety floor teleport.
    let cx = Number.isFinite(computed.x) ? computed.x : 0;
    let cy = Number.isFinite(computed.y) ? computed.y : 0;
    let cz = Number.isFinite(computed.z) ? computed.z : 0;

    const horizDisp = Math.hypot(cx, cz);
    if (horizDisp > MAX_FRAME_HORIZ_STEP_M) {
      const scale = MAX_FRAME_HORIZ_STEP_M / horizDisp;
      cx *= scale;
      cz *= scale;
    }
    if (cy > MAX_FRAME_UP_STEP_M) {
      cy = MAX_FRAME_UP_STEP_M;
    } else if (cy < -MAX_FRAME_DOWN_STEP_M) {
      cy = -MAX_FRAME_DOWN_STEP_M;
    }

    // Reset upward velocity if hitting a ceiling
    if (locoState.verticalVelocity > 0 && cy < _desiredMove.y * 0.25) {
      locoState.verticalVelocity = 0;
    }

    // Accumulate onto continuous local kinematicPosRef (eliminates 60 Hz vs 72/90 Hz stutter)
    const kinPos = kinematicPosRef.current;
    kinPos.x += cx;
    kinPos.y += cy;
    kinPos.z += cz;
    _nextBodyPos.x = kinPos.x;
    _nextBodyPos.y = kinPos.y;
    _nextBodyPos.z = kinPos.z;

    const posFinite =
      Number.isFinite(_nextBodyPos.x) &&
      Number.isFinite(_nextBodyPos.y) &&
      Number.isFinite(_nextBodyPos.z);

    // Record last valid grounded / stable-floor position (above Pit floor y = -1.20)
    if (
      posFinite &&
      _nextBodyPos.y >= -2.5 &&
      (grounded || (Math.abs(cy) < 0.05 && Math.abs(locoState.verticalVelocity) <= 0.5))
    ) {
      lastValidGroundPosRef.current.x = _nextBodyPos.x;
      lastValidGroundPosRef.current.y = _nextBodyPos.y;
      lastValidGroundPosRef.current.z = _nextBodyPos.z;
    }

    // Safety floor: only recover if player genuinely fell below y = -4.5 (or became non-finite)
    if (!posFinite || _nextBodyPos.y < SAFETY_FLOOR_Y) {
      const safe = lastValidGroundPosRef.current;
      const safeValid =
        Number.isFinite(safe.x) &&
        Number.isFinite(safe.y) &&
        Number.isFinite(safe.z) &&
        safe.y >= -2.5;
      if (safeValid) {
        _nextBodyPos.x = safe.x;
        _nextBodyPos.y = safe.y + 0.08;
        _nextBodyPos.z = safe.z;
      } else {
        const safeSpawn = getSpawnSlot(uiState.playerTeam, 0);
        _nextBodyPos.x = safeSpawn.position.x;
        _nextBodyPos.y = safeSpawn.position.y + 0.08;
        _nextBodyPos.z = safeSpawn.position.z;
      }
      kinPos.x = _nextBodyPos.x;
      kinPos.y = _nextBodyPos.y;
      kinPos.z = _nextBodyPos.z;
      locoState.verticalVelocity = 0;
      groundedRef.current = true;
      body.setTranslation(_nextBodyPos, true);
      body.setNextKinematicTranslation(_nextBodyPos);
    } else {
      body.setTranslation(_nextBodyPos, false);
      body.setNextKinematicTranslation(_nextBodyPos);
    }

    // 5. Anti-wallhack head penetration check & pushback
    _headWorld.x = _nextBodyPos.x;
    _headWorld.y = _nextBodyPos.y + headLocalY;
    _headWorld.z = _nextBodyPos.z;

    if (isPresenting) {
      // Check intended roomscale lean against wall boxes without attributing blocked stick movement
      const rawBlockedX = roomDeltaWorldX - (cx - _locomotionStep.desiredDelta.x);
      const rawBlockedZ = roomDeltaWorldZ - (cz - _locomotionStep.desiredDelta.z);
      const blockedRoomX =
        roomDeltaWorldX > 1e-5
          ? Math.max(0, Math.min(roomDeltaWorldX, rawBlockedX))
          : roomDeltaWorldX < -1e-5
            ? Math.min(0, Math.max(roomDeltaWorldX, rawBlockedX))
            : 0;
      const blockedRoomZ =
        roomDeltaWorldZ > 1e-5
          ? Math.max(0, Math.min(roomDeltaWorldZ, rawBlockedZ))
          : roomDeltaWorldZ < -1e-5
            ? Math.min(0, Math.max(roomDeltaWorldZ, rawBlockedZ))
            : 0;
      _rawLeanHead.x = _headWorld.x + blockedRoomX;
      _rawLeanHead.y = _headWorld.y;
      _rawLeanHead.z = _headWorld.z + blockedRoomZ;
      resolveHeadWallCollision(_rawLeanHead, wallColliderBoxes, HEAD_WALL_RADIUS_M, _wallResult);
    } else {
      resolveHeadWallCollision(_headWorld, wallColliderBoxes, HEAD_WALL_RADIUS_M, _wallResult);
    }

    // 6. Sync XROrigin (VR) or Camera (Desktop)
    const origin = xrOriginRef.current;
    const cosYaw = Math.cos(locoState.rigYaw);
    const sinYaw = Math.sin(locoState.rigYaw);

    let originX = _nextBodyPos.x;
    let originY = _nextBodyPos.y;
    let originZ = _nextBodyPos.z;

    if (isPresenting) {
      // Position XROrigin so player's physical HMD XZ sits over the collision capsule
      const headOffsetWorldX = headLocalX * cosYaw + headLocalZ * sinYaw;
      const headOffsetWorldZ = -headLocalX * sinYaw + headLocalZ * cosYaw;
      originX = _nextBodyPos.x - headOffsetWorldX + _wallResult.pushback.x;
      originY = _nextBodyPos.y;
      originZ = _nextBodyPos.z - headOffsetWorldZ + _wallResult.pushback.z;

      if (origin) {
        origin.position.set(originX, originY, originZ);
        origin.rotation.set(0, locoState.rigYaw, 0);
      }

      // VR in-headset anti-wallhack fade sphere ONLY on genuine wall penetration (never on walking!)
      const fadeMesh = vrFadeMeshRef.current;
      if (fadeMesh) {
        const wallAlpha = _wallResult.wallFade > 0.28 ? Math.min(0.92, (_wallResult.wallFade - 0.28) * 1.4) : 0;
        if (wallAlpha > 0.02) {
          fadeMesh.visible = true;
          fadeMesh.position.set(
            _headWorld.x + _wallResult.pushback.x,
            _headWorld.y,
            _headWorld.z + _wallResult.pushback.z
          );
          fadeMaterial.color.set('#000000');
          fadeMaterial.opacity = wallAlpha;
        } else {
          fadeMesh.visible = false;
        }
      }
    } else {
      if (origin) {
        origin.position.set(_nextBodyPos.x, _nextBodyPos.y, _nextBodyPos.z);
        origin.rotation.set(0, 0, 0);
      }
      camera.position.set(
        _nextBodyPos.x + headLocalX + _wallResult.pushback.x,
        _nextBodyPos.y + headLocalY,
        _nextBodyPos.z + headLocalZ + _wallResult.pushback.z
      );
      camera.quaternion.set(
        input.head.quaternion.x,
        input.head.quaternion.y,
        input.head.quaternion.z,
        input.head.quaternion.w
      );
      if (vrFadeMeshRef.current) {
        vrFadeMeshRef.current.visible = false;
      }
    }

    // 7. Compute world-space 6DoF poses for head & hands (shared with WeaponSystem & Wrist HUD)
    const activeRigYaw = isPresenting ? locoState.rigYaw : 0;
    _rigQuat.setFromAxisAngle(_upAxis, activeRigYaw);

    // Head world quaternion
    _handQuat.set(
      input.head.quaternion.x,
      input.head.quaternion.y,
      input.head.quaternion.z,
      input.head.quaternion.w
    );
    _worldQuat.copy(_rigQuat).multiply(_handQuat);
    liveFrameState.playerHeadWorldQuat.x = _worldQuat.x;
    liveFrameState.playerHeadWorldQuat.y = _worldQuat.y;
    liveFrameState.playerHeadWorldQuat.z = _worldQuat.z;
    liveFrameState.playerHeadWorldQuat.w = _worldQuat.w;

    // Left hand world pose
    {
      const lp = input.leftHand.pose;
      _handPos.set(lp.position.x, lp.position.y, lp.position.z);
      if (isPresenting) _handPos.applyQuaternion(_rigQuat);
      liveFrameState.leftHandWorldPos.x = originX + _handPos.x;
      liveFrameState.leftHandWorldPos.y = originY + _handPos.y;
      liveFrameState.leftHandWorldPos.z = originZ + _handPos.z;
      _handQuat.set(lp.quaternion.x, lp.quaternion.y, lp.quaternion.z, lp.quaternion.w);
      _worldQuat.copy(_rigQuat).multiply(_handQuat);
      liveFrameState.leftHandWorldQuat.x = _worldQuat.x;
      liveFrameState.leftHandWorldQuat.y = _worldQuat.y;
      liveFrameState.leftHandWorldQuat.z = _worldQuat.z;
      liveFrameState.leftHandWorldQuat.w = _worldQuat.w;
    }

    // Right hand world pose
    {
      const rp = input.rightHand.pose;
      _handPos.set(rp.position.x, rp.position.y, rp.position.z);
      if (isPresenting) _handPos.applyQuaternion(_rigQuat);
      liveFrameState.rightHandWorldPos.x = originX + _handPos.x;
      liveFrameState.rightHandWorldPos.y = originY + _handPos.y;
      liveFrameState.rightHandWorldPos.z = originZ + _handPos.z;
      _handQuat.set(rp.quaternion.x, rp.quaternion.y, rp.quaternion.z, rp.quaternion.w);
      _worldQuat.copy(_rigQuat).multiply(_handQuat);
      liveFrameState.rightHandWorldQuat.x = _worldQuat.x;
      liveFrameState.rightHandWorldQuat.y = _worldQuat.y;
      liveFrameState.rightHandWorldQuat.z = _worldQuat.z;
      liveFrameState.rightHandWorldQuat.w = _worldQuat.w;
    }

    // 8. Sync liveFrameState (zero React re-renders)
    liveFrameState.playerWorldPos.x = _nextBodyPos.x;
    liveFrameState.playerWorldPos.y = _nextBodyPos.y;
    liveFrameState.playerWorldPos.z = _nextBodyPos.z;

    liveFrameState.playerOriginWorldPos.x = originX;
    liveFrameState.playerOriginWorldPos.y = originY;
    liveFrameState.playerOriginWorldPos.z = originZ;
    liveFrameState.playerRigYaw = activeRigYaw;

    liveFrameState.playerHeadWorldPos.x = _headWorld.x + _wallResult.pushback.x;
    liveFrameState.playerHeadWorldPos.y = _headWorld.y;
    liveFrameState.playerHeadWorldPos.z = _headWorld.z + _wallResult.pushback.z;

    liveFrameState.playerVelocity.x = cx / clampedDt;
    liveFrameState.playerVelocity.y = cy / clampedDt;
    liveFrameState.playerVelocity.z = cz / clampedDt;

    liveFrameState.playerCrouchRatio = _locomotionStep.crouchRatio;
    liveFrameState.playerIsStealth = _locomotionStep.isStealth;
    liveFrameState.playerGrounded = grounded;
    liveFrameState.playerWallFade = _wallResult.wallFade;
    liveFrameState.playerVignette = _locomotionStep.vignetteIntensity;
    const inSiteA = isPointInZone(_nextBodyPos, 'BombsiteA');
    const inSiteB = !inSiteA && isPointInZone(_nextBodyPos, 'BombsiteB');
    liveFrameState.inBombsite = inSiteA || inSiteB;
    liveFrameState.activeBombsite = inSiteA ? 'BombsiteA' : inSiteB ? 'BombsiteB' : null;
    liveFrameState.currentZone = getZoneAt(_nextBodyPos);

    // 9. Emit periodic footstep NoiseEvent when running (never when stealth or crouched)
    if (_locomotionStep.shouldEmitFootstep) {
      gameEvents.emit(
        'noise',
        createFootstepNoiseEvent(
          _nextBodyPos,
          liveFrameState.playerTeam,
          'player',
          performance.now(),
          _locomotionStep.footstepRadius
        )
      );
    }
  });

  return (
    <>
      <XROrigin
        ref={xrOriginRef}
        position={[initialSpawn.position.x, initialSpawn.position.y, initialSpawn.position.z]}
      />

      <RigidBody
        ref={bodyRef}
        type="kinematicPosition"
        colliders={false}
        position={[initialSpawn.position.x, initialSpawn.position.y, initialSpawn.position.z]}
        enabledRotations={[false, false, false]}
        name="player-character-body"
      >
        <CapsuleCollider
          ref={colliderRef}
          args={[INITIAL_HALF_HEIGHT, CAPSULE_RADIUS]}
          position={[0, CAPSULE_STANDING_HEIGHT * 0.5, 0]}
        />
      </RigidBody>

      {/* VR in-headset anti-wallhack / death fade sphere (0 draw calls when hidden) */}
      <mesh
        ref={vrFadeMeshRef}
        geometry={fadeGeometry}
        material={fadeMaterial}
        visible={false}
        renderOrder={999}
        frustumCulled={false}
        name="vr-wallhack-fade"
      />

      {/* VR 3D diegetic death countdown banner (visible inside Quest 3 when eliminated) */}
      <mesh
        ref={vrDeathBannerRef}
        visible={false}
        renderOrder={1000}
        frustumCulled={false}
        name="vr-death-banner"
      >
        <planeGeometry args={[0.64, 0.2]} />
        <meshBasicMaterial
          map={deathTexture}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}
