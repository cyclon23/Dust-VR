import { describe, expect, it } from 'vitest';
import { createEmptyInputPoseState, type ComfortSettings } from '@core/types';
import { DEFAULT_COMFORT_SETTINGS } from '@core/settings/comfortSettings';
import { wallColliderBoxes } from '@world/map/dust2Layout';
import {
  CAPSULE_CROUCH_HEIGHT,
  CAPSULE_STANDING_HEIGHT,
  FOOTSTEP_STRIDE_M,
  JUMP_VELOCITY_MPS,
  MAX_HEAD_WALL_PUSHBACK_M,
  RUN_SPEED_MPS,
  computeAntiWallhack,
  computeCapsuleHeight,
  computeCrouchRatio,
  computeIsStealth,
  computeTurnDeltaRad,
  createLocomotionState,
  createLocomotionStepResult,
  resolveHeadWallCollision,
  stepLocomotion,
} from './locomotion';

function makeSettings(overrides: Partial<ComfortSettings> = {}): ComfortSettings {
  return { ...DEFAULT_COMFORT_SETTINGS, ...overrides };
}

describe('Tactical VR locomotion (pure core)', () => {
  describe('Physical & button crouch', () => {
    it('returns 0 when standing above 82% of standingHeight and 1 at or below 55%', () => {
      const standing = 1.72;
      expect(computeCrouchRatio(1.72, standing, false)).toBe(0);
      expect(computeCrouchRatio(standing * 0.83, standing, false)).toBe(0);
      expect(computeCrouchRatio(standing * 0.55, standing, false)).toBe(1);
      expect(computeCrouchRatio(0.8, standing, false)).toBe(1);
    });

    it('interpolates continuously between 0.82 and 0.55 ratios and shrinks capsule 1.70m -> 1.02m', () => {
      const standing = 1.72;
      const midHeight = standing * ((0.82 + 0.55) / 2);
      const ratio = computeCrouchRatio(midHeight, standing, false);
      expect(ratio).toBeCloseTo(0.5, 4);

      expect(computeCapsuleHeight(0)).toBeCloseTo(CAPSULE_STANDING_HEIGHT, 4);
      expect(computeCapsuleHeight(1)).toBeCloseTo(CAPSULE_CROUCH_HEIGHT, 4);
      expect(computeCapsuleHeight(0.5)).toBeCloseTo(1.36, 4);
    });

    it('forces full crouch when crouchBtn fallback is pressed', () => {
      expect(computeCrouchRatio(1.72, 1.72, true)).toBe(1);
    });
  });

  describe('Physical jump & anti-false-positive stand-up suppression', () => {
    it('triggers physical jump when grounded with headVelY > 1.35 and headY > standingHeight + 0.08', () => {
      const input = createEmptyInputPoseState();
      const settings = makeSettings({ standingHeight: 1.72 });
      const state = createLocomotionState();
      const out = createLocomotionStepResult();

      input.head.position.y = 1.85; // > 1.72 + 0.08 = 1.80
      input.head.linearVelocity.y = 1.6; // > 1.35

      stepLocomotion(input, settings, true, 1 / 72, state, out);
      expect(out.jumped).toBe(true);
      expect(state.verticalVelocity).toBeCloseTo(JUMP_VELOCITY_MPS, 4);
    });

    it('suppresses physical jump false positives right after standing up from crouch', () => {
      const input = createEmptyInputPoseState();
      const settings = makeSettings({ standingHeight: 1.72 });
      const state = createLocomotionState();
      const out = createLocomotionStepResult();

      // Step 1: player is physically crouched behind cover (<= 55% of 1.72m = 0.946m)
      input.head.position.y = 0.92;
      input.head.linearVelocity.y = 0;
      stepLocomotion(input, settings, true, 1 / 72, state, out);
      expect(out.crouchRatio).toBe(1);
      expect(state.standupSuppressTimer).toBeGreaterThan(0);

      // Step 2: player stands up rapidly with upward velocity spike -> must NOT jump
      input.head.position.y = 1.85;
      input.head.linearVelocity.y = 1.8;
      stepLocomotion(input, settings, true, 0.05, state, out);
      expect(out.jumped).toBe(false);

      // Step 3: after suppression window expires (> 0.35s), an actual physical jump works
      input.head.position.y = 1.72;
      input.head.linearVelocity.y = 0;
      for (let i = 0; i < 10; i++) {
        stepLocomotion(input, settings, true, 0.05, state, out);
      }
      expect(state.standupSuppressTimer).toBe(0);

      input.head.position.y = 1.84;
      input.head.linearVelocity.y = 1.5;
      stepLocomotion(input, settings, true, 1 / 72, state, out);
      expect(out.jumped).toBe(true);
    });

    it('supports jumpBtn fallback with edge-trigger and cooldown', () => {
      const input = createEmptyInputPoseState();
      const settings = makeSettings();
      const state = createLocomotionState();
      const out = createLocomotionStepResult();

      input.jumpBtn = true;
      stepLocomotion(input, settings, true, 1 / 72, state, out);
      expect(out.jumped).toBe(true);

      // Holding button does not immediately re-trigger even if grounded
      stepLocomotion(input, settings, true, 1 / 72, state, out);
      expect(out.jumped).toBe(false);
    });
  });

  describe('Analog stealth & footstep noise emission', () => {
    it('classifies slow analog movement (< 0.5) and crouched movement as stealth with zero footsteps', () => {
      expect(computeIsStealth(0.35, 0)).toBe(true);
      expect(computeIsStealth(0.85, 0)).toBe(false);
      expect(computeIsStealth(1.0, 0.8)).toBe(true);

      const input = createEmptyInputPoseState();
      const settings = makeSettings();
      const state = createLocomotionState();
      const out = createLocomotionStepResult();

      // Walk slowly (axis = 0.42) for 2 seconds -> zero footsteps
      input.moveAxis.y = 0.42;
      let footsteps = 0;
      for (let i = 0; i < 120; i++) {
        stepLocomotion(input, settings, true, 1 / 60, state, out);
        expect(out.isStealth).toBe(true);
        if (out.shouldEmitFootstep) footsteps++;
      }
      expect(footsteps).toBe(0);

      // Run while crouched (axis = 1.0, crouchBtn = true) -> still stealth & zero footsteps
      input.moveAxis.y = 1.0;
      input.crouchBtn = true;
      for (let i = 0; i < 120; i++) {
        stepLocomotion(input, settings, true, 1 / 60, state, out);
        expect(out.isStealth).toBe(true);
        if (out.shouldEmitFootstep) footsteps++;
      }
      expect(footsteps).toBe(0);
    });

    it('emits periodic footstep noise events when running upright', () => {
      const input = createEmptyInputPoseState();
      const settings = makeSettings();
      const state = createLocomotionState();
      const out = createLocomotionStepResult();

      input.moveAxis.y = 1.0;
      let footsteps = 0;
      const totalSec = 2.0;
      const steps = 120;
      for (let i = 0; i < steps; i++) {
        stepLocomotion(input, settings, true, totalSec / steps, state, out);
        expect(out.isStealth).toBe(false);
        if (out.shouldEmitFootstep) footsteps++;
      }

      const expectedApprox = Math.floor((RUN_SPEED_MPS * totalSec) / FOOTSTEP_STRIDE_M);
      expect(footsteps).toBe(expectedApprox);
      expect(footsteps).toBeGreaterThanOrEqual(3);
    });
  });

  describe('Assisted turning (snap with hysteresis & smooth)', () => {
    it('snaps by 30° or 45° with hysteresis so stick jitter never double-snaps', () => {
      const settings = makeSettings({ turnMode: 'snap', snapAngleDeg: 45 });
      const state = createLocomotionState();

      // Below engage threshold -> no turn
      expect(computeTurnDeltaRad(0.5, settings, 0.016, state)).toBe(0);

      // Engage right (+0.85) -> -45 deg in radians
      const delta1 = computeTurnDeltaRad(0.85, settings, 0.016, state);
      expect(delta1).toBeCloseTo((-45 * Math.PI) / 180, 5);

      // Still held above release threshold (0.5) -> latched, returns 0
      expect(computeTurnDeltaRad(0.5, settings, 0.016, state)).toBe(0);

      // Drops below 0.35 -> unlatches
      expect(computeTurnDeltaRad(0.2, settings, 0.016, state)).toBe(0);

      // Left flick (-0.9) with 30° setting -> +30 deg
      const settings30 = makeSettings({ turnMode: 'snap', snapAngleDeg: 30 });
      const delta2 = computeTurnDeltaRad(-0.9, settings30, 0.016, state);
      expect(delta2).toBeCloseTo((30 * Math.PI) / 180, 5);
    });

    it('rotates continuously in smooth mode scaled by smoothTurnSpeedDeg and dt', () => {
      const settings = makeSettings({ turnMode: 'smooth', smoothTurnSpeedDeg: 90 });
      const state = createLocomotionState();

      // Inside deadzone -> 0
      expect(computeTurnDeltaRad(0.1, settings, 0.5, state)).toBe(0);

      // Full right for 0.5s at 90 deg/s -> -45 deg
      const delta = computeTurnDeltaRad(1.0, settings, 0.5, state);
      expect(delta).toBeCloseTo((-45 * Math.PI) / 180, 5);
    });
  });

  describe('Anti-wallhack fade and pushback', () => {
    it('computes wallFade (0..1) and horizontal pushback from penetration depth', () => {
      const clear = computeAntiWallhack(0, { x: 1, y: 0, z: 0 });
      expect(clear.wallFade).toBe(0);
      expect(clear.pushback).toEqual({ x: 0, y: 0, z: 0 });

      const partial = computeAntiWallhack(0.065, { x: -1, y: 0, z: 0 });
      expect(partial.wallFade).toBeGreaterThan(0.4);
      expect(partial.wallFade).toBeLessThan(0.6);
      expect(partial.pushback.x).toBeCloseTo(-0.065, 5);
      expect(partial.pushback.y).toBe(0);

      const deep = computeAntiWallhack(0.18, { x: 0, y: 0, z: 1 });
      expect(deep.wallFade).toBe(1);
      expect(deep.pushback.z).toBeCloseTo(0.18, 5);
    });

    it('detects head penetration against Dust 2 walls and stays clear in open Long A', () => {
      // Open air in Long A
      const open = resolveHeadWallCollision({ x: 17.0, y: 1.65, z: -8.0 }, wallColliderBoxes);
      expect(open.penetration).toBe(0);
      expect(open.wallFade).toBe(0);

      // Pressing head into central building East wall (x = 11.5)
      const wallPeek = resolveHeadWallCollision({ x: 11.55, y: 1.65, z: -5.0 }, wallColliderBoxes);
      expect(wallPeek.penetration).toBeGreaterThan(0.05);
      expect(wallPeek.wallFade).toBeGreaterThan(0.5);
      expect(wallPeek.pushback.x).toBeGreaterThan(0); // Pushes back East (+X) out of wall
    });

    it('clamps head-wall pushback magnitude to <= 0.35m so leaning into thick walls never flings XROrigin', () => {
      const extreme = computeAntiWallhack(1.25, { x: 1, y: 0, z: 0 });
      expect(extreme.wallFade).toBe(1);
      expect(Math.hypot(extreme.pushback.x, extreme.pushback.z)).toBeLessThanOrEqual(
        MAX_HEAD_WALL_PUSHBACK_M + 1e-6
      );

      const thickWall = {
        id: 'thick-test-wall',
        min: { x: -2, y: 0, z: -2 },
        max: { x: 2, y: 3, z: 2 },
        center: { x: 0, y: 1.5, z: 0 },
        halfExtents: { x: 2, y: 1.5, z: 2 },
        isAxisAligned: true,
        surface: 'concrete' as const,
        category: 'wall' as const,
        blocksWallhack: true,
      };
      const deepInside = resolveHeadWallCollision({ x: 0, y: 1.65, z: 0 }, [thickWall]);
      const pushLen = Math.hypot(deepInside.pushback.x, deepInside.pushback.z);
      expect(pushLen).toBeGreaterThan(0.3);
      expect(pushLen).toBeLessThanOrEqual(MAX_HEAD_WALL_PUSHBACK_M + 1e-6);
    });
  });

  describe('Head vs Hand locomotion basis', () => {
    it('moves along head XZ forward by default and left-hand XZ forward when hand-oriented', () => {
      const input = createEmptyInputPoseState();
      input.moveAxis.y = 1.0;

      // Head faces -Z (identity), left hand rotated +90 deg around Y (faces -X)
      const sin45 = Math.SQRT1_2;
      input.leftHand.pose.quaternion = { x: 0, y: sin45, z: 0, w: sin45 };
      input.leftHand.tracked = true;

      const outHead = createLocomotionStepResult();
      stepLocomotion(
        input,
        makeSettings({ locomotionBasis: 'head' }),
        true,
        0.1,
        createLocomotionState(),
        outHead
      );
      expect(outHead.desiredDelta.z).toBeLessThan(-0.3);
      expect(Math.abs(outHead.desiredDelta.x)).toBeLessThan(0.01);

      const outHand = createLocomotionStepResult();
      stepLocomotion(
        input,
        makeSettings({ locomotionBasis: 'hand' }),
        true,
        0.1,
        createLocomotionState(),
        outHand
      );
      expect(outHand.desiredDelta.x).toBeLessThan(-0.3);
      expect(Math.abs(outHand.desiredDelta.z)).toBeLessThan(0.01);
    });
  });
});
