import { describe, expect, it, vi } from 'vitest';
import {
  ALL_WEAPON_IDS,
  WEAPON_CATALOG,
  canTeamEquipWeapon,
  computeZoneDamage,
  getTeamDefaultWeaponIds,
} from './weaponCatalog';
import {
  SPRAY_RESET_DELAY_SEC,
  applySprayAndSpreadToDirection,
  applySpreadToDirection,
  computeSprayOffsetRad,
  computeWeaponSpreadRad,
  createTeamLoadout,
  createWeaponRuntimeState,
  createWeaponStepResult,
  isWeaponLowAmmo,
  stepWeaponState,
  switchActiveSlot,
} from './weaponState';
import {
  HOLSTER_GRAB_RADIUS_M,
  TORSO_DEADZONE_RAD,
  TORSO_PITCH_FREEZE_RAD,
  computeHolsterSlotLocalPositions,
  computeHolsterSlotWorldPositions,
  createHolsterSlotPositions,
  extractHeadYawPitch,
  findNearestHolsterSlot,
  resolveHolsterInteraction,
  updateVirtualTorsoYaw,
} from './holster';
import {
  computeVirtualShoulderPos,
  createVirtualStockResult,
  createVirtualStockState,
  stepVirtualStock,
} from './virtualStock';
import {
  checkBarrelClipping,
  createTargetRegistry,
  resolveShotBallistics,
  type ShootableTarget,
} from './ballistics';
import type { ColliderBox } from '@world/map/dust2Layout';

describe('weaponCatalog', () => {
  it('defines all 6 tactical weapons with accurate stats and team loadouts', () => {
    expect(ALL_WEAPON_IDS).toEqual(['ak47', 'm4a4', 'glock', 'usp', 'knife', 'c4']);

    expect(WEAPON_CATALOG.ak47.magSize).toBe(30);
    expect(WEAPON_CATALOG.ak47.reserveAmmo).toBe(90);
    expect(WEAPON_CATALOG.ak47.rpm).toBe(600);
    expect(WEAPON_CATALOG.ak47.baseDamage).toBe(36);
    expect(WEAPON_CATALOG.ak47.headshotMultiplier).toBe(4);
    expect(computeZoneDamage('ak47', 'head')).toBe(144);

    expect(WEAPON_CATALOG.m4a4.magSize).toBe(30);
    expect(WEAPON_CATALOG.m4a4.reserveAmmo).toBe(90);
    expect(WEAPON_CATALOG.m4a4.rpm).toBe(666);
    expect(WEAPON_CATALOG.m4a4.baseDamage).toBe(33);
    expect(computeZoneDamage('m4a4', 'head')).toBe(132);

    expect(WEAPON_CATALOG.glock.magSize).toBe(20);
    expect(WEAPON_CATALOG.glock.reserveAmmo).toBe(120);
    expect(WEAPON_CATALOG.glock.fireMode).toBe('semi');

    expect(WEAPON_CATALOG.usp.magSize).toBe(12);
    expect(WEAPON_CATALOG.usp.reserveAmmo).toBe(24);
    expect(WEAPON_CATALOG.usp.fireMode).toBe('semi');
    expect(WEAPON_CATALOG.usp.silenced).toBe(true);
    expect(WEAPON_CATALOG.usp.noiseRadiusM).toBeLessThan(WEAPON_CATALOG.glock.noiseRadiusM);

    expect(WEAPON_CATALOG.knife.rangeM).toBeCloseTo(1.6, 5);
    expect(WEAPON_CATALOG.c4.fireMode).toBe('none');
    expect(canTeamEquipWeapon('T', 'c4')).toBe(true);
    expect(canTeamEquipWeapon('CT', 'c4')).toBe(false);

    expect(getTeamDefaultWeaponIds('T')).toEqual({
      primary: 'ak47',
      secondary: 'glock',
      melee: 'knife',
      bomb: 'c4',
    });
    expect(getTeamDefaultWeaponIds('CT')).toEqual({
      primary: 'm4a4',
      secondary: 'usp',
      melee: 'knife',
      bomb: null,
    });
  });
});

describe('weaponState', () => {
  it('enforces auto cadence, emits tracer every 3rd shot, and flags low ammo on last 5 bullets', () => {
    const ak = createWeaponRuntimeState('ak47');
    const out = createWeaponStepResult();
    const tracers: number[] = [];

    // Fire 26 shots by stepping 0.1s (600 RPM = 10 shots/sec)
    for (let i = 0; i < 26; i++) {
      stepWeaponState(
        ak,
        {
          triggerValue: 1,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: true,
          randomYawFactor: 0.5,
        },
        0.1,
        out
      );
      expect(out.fired).toBe(true);
      if (out.isTracer) tracers.push(ak.shotCount);

      // Next immediate tiny step should respect cooldown and NOT fire
      stepWeaponState(
        ak,
        {
          triggerValue: 1,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: true,
        },
        0.02,
        out
      );
      expect(out.fired).toBe(false);

      // Finish remaining 0.08s cooldown before next shot
      stepWeaponState(
        ak,
        {
          triggerValue: 0,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: true,
        },
        0.08,
        out
      );
    }

    expect(ak.ammoInMag).toBe(4);
    expect(isWeaponLowAmmo(ak)).toBe(true);
    expect(tracers).toEqual([3, 6, 9, 12, 15, 18, 21, 24]);
  });

  it('enforces semi-auto pistols and latches dry-fire on empty magazine', () => {
    const usp = createWeaponRuntimeState('usp');
    const out = createWeaponStepResult();

    // Holding trigger on semi-auto fires only once until released
    stepWeaponState(
      usp,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.016,
      out
    );
    expect(out.fired).toBe(true);
    expect(usp.ammoInMag).toBe(11);

    // Keep holding past cooldown: still must not fire
    stepWeaponState(
      usp,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.1,
      out
    );
    stepWeaponState(
      usp,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.1,
      out
    );
    expect(out.fired).toBe(false);

    // Empty magazine -> dry fire once per trigger press
    usp.ammoInMag = 0;
    usp.cooldownSec = 0;
    usp.triggerReleased = true;

    stepWeaponState(
      usp,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.016,
      out
    );
    expect(out.fired).toBe(false);
    expect(out.dryFired).toBe(true);

    // Holding trigger must not spam dryFire
    stepWeaponState(
      usp,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.1,
      out
    );
    expect(out.dryFired).toBe(false);
  });

  it('completes MVP reload after duration and refills magazine from reserve', () => {
    const ak = createWeaponRuntimeState('ak47');
    const out = createWeaponStepResult();
    ak.ammoInMag = 10;
    ak.ammoReserve = 90;

    stepWeaponState(
      ak,
      {
        triggerValue: 0,
        reloadPressed: true,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: true,
      },
      0.016,
      out
    );
    expect(out.reloadStarted).toBe(true);
    expect(ak.isReloading).toBe(true);

    // Cannot fire mid-reload
    stepWeaponState(
      ak,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: true,
      },
      0.1,
      out
    );
    expect(out.fired).toBe(false);

    // Advance until reload completes (~2.45s)
    let finished = false;
    for (let i = 0; i < 30; i++) {
      stepWeaponState(
        ak,
        {
          triggerValue: 0,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: true,
        },
        0.1,
        out
      );
      if (out.reloadFinished) {
        finished = true;
        break;
      }
    }

    expect(finished).toBe(true);
    expect(ak.isReloading).toBe(false);
    expect(ak.ammoInMag).toBe(30);
    expect(ak.ammoReserve).toBe(70);
  });

  it('scales spread with stance (crouch < standing < running/one-handed) and decays visual recoil exponentially', () => {
    const ak = createWeaponRuntimeState('ak47');
    const out = createWeaponStepResult();

    const crouchTwoHand = computeWeaponSpreadRad(ak, {
      crouchRatio: 1,
      horizontalSpeed: 0,
      twoHandedActive: true,
    });
    const standTwoHand = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 0,
      twoHandedActive: true,
    });
    const standOneHand = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 0,
      twoHandedActive: false,
    });
    const running = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 4.6,
      twoHandedActive: true,
    });

    expect(crouchTwoHand).toBeLessThan(standTwoHand);
    expect(standTwoHand).toBeLessThan(standOneHand);
    expect(standTwoHand).toBeLessThan(running);

    // Verify spread helper produces unit vector within cone
    const spreadDir = { x: 0, y: 0, z: 0 };
    applySpreadToDirection({ x: 0, y: 0, z: -1 }, 0.05, 0.7, 1, spreadDir);
    expect(Math.hypot(spreadDir.x, spreadDir.y, spreadDir.z)).toBeCloseTo(1, 5);
    expect(spreadDir.z).toBeLessThan(-0.99);

    // Fire one shot and verify visual weapon recoil kicks then decays exponentially
    stepWeaponState(
      ak,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: true,
        randomYawFactor: 0,
      },
      0.016,
      out
    );
    const initialPitch = ak.recoilPitchRad;
    const initialKick = ak.recoilKickbackM;
    expect(initialPitch).toBeGreaterThan(0);
    expect(initialKick).toBeGreaterThan(0);

    stepWeaponState(
      ak,
      {
        triggerValue: 0,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: true,
      },
      0.1,
      out
    );
    expect(ak.recoilPitchRad).toBeLessThan(initialPitch * 0.5);
    expect(ak.recoilKickbackM).toBeLessThan(initialKick * 0.5);
  });

  it('delivers CS2-accurate first 2 shots (< 0.0008 rad spread, 0 spray) when stationary across all firearms', () => {
    const firearms = ['ak47', 'm4a4', 'glock', 'usp'] as const;
    const out = createWeaponStepResult();
    const shotDir = { x: 0, y: 0, z: -1 };

    for (const wid of firearms) {
      const state = createWeaponRuntimeState(wid);
      const isSemi = WEAPON_CATALOG[wid].fireMode === 'semi';

      // Shot 1 & Shot 2 standing still (horizontalSpeed < 0.35)
      for (let shot = 0; shot < 2; shot++) {
        if (shot > 0) {
          // Advance past weapon fire cooldown (< 0.20s spray decay hold window) with trigger released
          const waitSteps = isSemi ? 2 : 1;
          for (let k = 0; k < waitSteps; k++) {
            stepWeaponState(
              state,
              {
                triggerValue: 0,
                reloadPressed: false,
                crouchRatio: 0,
                horizontalSpeed: 0.2,
                twoHandedActive: wid === 'ak47' || wid === 'm4a4',
              },
              0.095,
              out
            );
          }
        }

        stepWeaponState(
          state,
          {
            triggerValue: 1,
            reloadPressed: false,
            crouchRatio: 0,
            horizontalSpeed: 0.2,
            twoHandedActive: wid === 'ak47' || wid === 'm4a4',
          },
          0.016,
          out
        );

        expect(out.fired).toBe(true);
        expect(out.sprayShotIndex).toBe(shot);
        expect(out.sprayPitchRad).toBe(0);
        expect(out.sprayYawRad).toBe(0);
        expect(out.effectiveSpreadRad).toBeLessThanOrEqual(0.0008);

        // Even at worst-case spread radiusFrac = 1, angular deviation must be < 0.002 rad
        applySprayAndSpreadToDirection(
          { x: 0, y: 0, z: -1 },
          out.sprayPitchRad,
          out.sprayYawRad,
          out.effectiveSpreadRad,
          0.7,
          1.0,
          shotDir
        );
        const angleRad = Math.acos(Math.min(1, Math.max(-1, -shotDir.z)));
        expect(angleRad).toBeLessThan(0.002);
      }
    }
  });

  it('follows deterministic CS2 spray climb (shots 3-8), right-then-left T-sweep (shots 9+), stance reduction, and ~0.32s reset', () => {
    const ak = createWeaponRuntimeState('ak47');
    const out = createWeaponStepResult();
    const pitches: number[] = [];
    const yaws: number[] = [];

    // Fire 20 continuous full-auto rounds (one-handed standing to check raw pattern)
    for (let i = 0; i < 20; i++) {
      stepWeaponState(
        ak,
        {
          triggerValue: 1,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: false,
          randomYawFactor: 0,
        },
        0.1,
        out
      );
      expect(out.fired).toBe(true);
      expect(out.sprayShotIndex).toBe(i);
      pitches.push(out.sprayPitchRad);
      yaws.push(out.sprayYawRad);
    }

    // Shots 1-2: strictly zero spray
    expect(pitches[0]).toBe(0);
    expect(pitches[1]).toBe(0);
    expect(yaws[0]).toBe(0);
    expect(yaws[1]).toBe(0);

    // Shots 3-8 (indices 2..7): strictly increasing vertical climb up to ~0.052 rad
    for (let i = 2; i <= 7; i++) {
      expect(pitches[i]).toBeGreaterThan(pitches[i - 1]);
    }
    expect(pitches[7]).toBeGreaterThanOrEqual(0.048);
    expect(pitches[7]).toBeLessThanOrEqual(0.058);

    // Shots 9-14: horizontal sweep RIGHT (+yaw); shots 16-20: sweep LEFT (-yaw)
    expect(Math.max(...yaws.slice(8, 14))).toBeGreaterThan(0.02);
    expect(Math.min(...yaws.slice(15, 20))).toBeLessThan(-0.02);

    // Stance reduction: crouching or two-handed reduces spray by 30%
    const rawOffset = { pitchRad: 0, yawRad: 0 };
    const crouchOffset = { pitchRad: 0, yawRad: 0 };
    const twoHandOffset = { pitchRad: 0, yawRad: 0 };
    computeSprayOffsetRad(
      'ak47',
      6,
      { crouchRatio: 0, horizontalSpeed: 0, twoHandedActive: false },
      rawOffset
    );
    computeSprayOffsetRad(
      'ak47',
      6,
      { crouchRatio: 1, horizontalSpeed: 0, twoHandedActive: false },
      crouchOffset
    );
    computeSprayOffsetRad(
      'ak47',
      6,
      { crouchRatio: 0, horizontalSpeed: 0, twoHandedActive: true },
      twoHandOffset
    );
    expect(crouchOffset.pitchRad).toBeCloseTo(rawOffset.pitchRad * 0.7, 5);
    expect(twoHandOffset.pitchRad).toBeCloseTo(rawOffset.pitchRad * 0.7, 5);

    // Pause > 0.32s without firing -> sprayShotIndex resets cleanly to 0 for next burst
    for (let s = 0; s < 4; s++) {
      stepWeaponState(
        ak,
        {
          triggerValue: 0,
          reloadPressed: false,
          crouchRatio: 0,
          horizontalSpeed: 0,
          twoHandedActive: true,
        },
        SPRAY_RESET_DELAY_SEC / 3,
        out
      );
    }
    expect(ak.sprayShotIndex).toBe(0);

    // Next shot after reset must be dead straight again
    stepWeaponState(
      ak,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: true,
      },
      0.016,
      out
    );
    expect(out.fired).toBe(true);
    expect(out.sprayShotIndex).toBe(0);
    expect(out.sprayPitchRad).toBe(0);
    expect(out.sprayYawRad).toBe(0);
    expect(out.effectiveSpreadRad).toBeLessThanOrEqual(0.0008);
  });

  it('penalizes running (> 1.2 m/s) while counter-strafing (< 0.35 m/s) and stealth (< 0.5 m/s) stay accurate', () => {
    const ak = createWeaponRuntimeState('ak47');

    const counterStrafed = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 0.25,
      twoHandedActive: true,
    });
    const stealthWalk = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 0.45,
      twoHandedActive: true,
    });
    const running = computeWeaponSpreadRad(ak, {
      crouchRatio: 0,
      horizontalSpeed: 3.8,
      twoHandedActive: true,
    });

    expect(counterStrafed).toBeLessThanOrEqual(0.0008);
    expect(stealthWalk).toBeLessThan(0.002);
    expect(running).toBeGreaterThan(0.025);
    expect(counterStrafed).toBeLessThan(stealthWalk);
    expect(stealthWalk).toBeLessThan(running);
  });

  it('cancels reload when switching active slot and forbids C4 firing', () => {
    const loadout = createTeamLoadout('T');
    const primary = loadout.slots.primary!;
    primary.ammoInMag = 10;
    primary.isReloading = true;
    primary.reloadTimerSec = 2.0;

    expect(switchActiveSlot(loadout, 'bomb')).toBe(true);
    expect(primary.isReloading).toBe(false);
    expect(loadout.activeSlot).toBe('bomb');

    const c4 = loadout.slots.bomb!;
    const out = createWeaponStepResult();
    stepWeaponState(
      c4,
      {
        triggerValue: 1,
        reloadPressed: false,
        crouchRatio: 0,
        horizontalSpeed: 0,
        twoHandedActive: false,
      },
      0.016,
      out
    );
    expect(out.fired).toBe(false);
    expect(out.dryFired).toBe(false);
  });
});

describe('holster & smart virtual torso', () => {
  it('holds torso yaw inside 45 deg deadzone when idle, follows outside deadzone & when moving', () => {
    const insideDeadzone = TORSO_DEADZONE_RAD * 0.8;
    expect(updateVirtualTorsoYaw(0, insideDeadzone, 0, false, 0.05)).toBeCloseTo(0, 5);

    // Outside deadzone (70 deg): smoothly pulls toward head
    const outsideDeadzone = (70 * Math.PI) / 180;
    const pulled = updateVirtualTorsoYaw(0, outsideDeadzone, 0, false, 0.05);
    expect(pulled).toBeGreaterThan(0);
    expect(pulled).toBeLessThan(outsideDeadzone);

    // Moving aligns torso even inside deadzone
    const moving = updateVirtualTorsoYaw(0, insideDeadzone, 0, true, 0.05);
    expect(moving).toBeGreaterThan(0);
  });

  it('freezes virtual torso rotation when looking down (headPitch < -35 deg)', () => {
    const lookingDownPitch = TORSO_PITCH_FREEZE_RAD - 0.15;
    const farYaw = (110 * Math.PI) / 180;

    // Must remain strictly locked whether idle or moving
    expect(updateVirtualTorsoYaw(0.2, farYaw, lookingDownPitch, false, 0.05)).toBeCloseTo(0.2, 5);
    expect(updateVirtualTorsoYaw(0.2, farYaw, lookingDownPitch, true, 0.05)).toBeCloseTo(0.2, 5);

    // Extract head yaw/pitch sanity check (identity quat looks down -Z -> yaw=0, pitch=0)
    const yp = extractHeadYawPitch({ x: 0, y: 0, z: 0, w: 1 }, { yaw: 1, pitch: 1 });
    expect(yp.yaw).toBeCloseTo(0, 5);
    expect(yp.pitch).toBeCloseTo(0, 5);
  });

  it('mirrors dominant hand slots, lowers slots when crouched, and resolves VR grab / Desktop quickSlot', () => {
    const rightStand = computeHolsterSlotLocalPositions('right', 1.72, 0);
    const leftStand = computeHolsterSlotLocalPositions('left', 1.72, 0);
    const rightCrouch = computeHolsterSlotLocalPositions('right', 1.72, 1);

    expect(rightStand.primary.x).toBeGreaterThan(0);
    expect(leftStand.primary.x).toBeLessThan(0);
    expect(rightStand.secondary.x).toBeGreaterThan(0);
    expect(rightStand.melee.x).toBeLessThan(0);
    expect(rightStand.bomb.z).toBeGreaterThan(0); // behind back
    expect(rightCrouch.secondary.y).toBeLessThan(rightStand.secondary.y);

    const worldSlots = createHolsterSlotPositions();
    computeHolsterSlotWorldPositions({ x: 10, y: 0, z: -5 }, 0, rightStand, worldSlots);

    const filled = { primary: true, secondary: true, melee: true, bomb: true };
    const handNearPistol = {
      x: worldSlots.secondary.x + 0.05,
      y: worldSlots.secondary.y,
      z: worldSlots.secondary.z,
    };
    expect(findNearestHolsterSlot(handNearPistol, worldSlots, filled, HOLSTER_GRAB_RADIUS_M)).toBe(
      'secondary'
    );

    const res = { requestedSlot: null, hoveredSlot: null };
    resolveHolsterInteraction(
      {
        quickSlot: null,
        dominantHandPos: handNearPistol,
        dominantGripPressed: true,
        dominantGripEdge: true,
        slotWorldPositions: worldSlots,
        filledSlots: filled,
        activeSlot: 'primary',
      },
      res
    );
    expect(res.requestedSlot).toBe('secondary');

    // Desktop quickSlot switches directly
    resolveHolsterInteraction(
      {
        quickSlot: 'melee',
        dominantHandPos: { x: 0, y: 0, z: 0 },
        dominantGripPressed: false,
        dominantGripEdge: false,
        slotWorldPositions: worldSlots,
        filledSlots: filled,
        activeSlot: 'primary',
      },
      res
    );
    expect(res.requestedSlot).toBe('melee');
  });
});

describe('virtualStock', () => {
  it('engages two-handed stock near foregrip, anchors near virtual shoulder, and smooths occlusion jitter', () => {
    const state = createVirtualStockState();
    const out = createVirtualStockResult();

    const headPos = { x: 0, y: 1.7, z: 0 };
    const shoulder = computeVirtualShoulderPos(headPos, 0, 'right', { x: 0, y: 0, z: 0 });
    expect(shoulder.x).toBeGreaterThan(0);
    expect(shoulder.y).toBeLessThan(headPos.y);

    const domPos = { x: 0.14, y: 1.52, z: -0.12 };
    const foregripPos = { x: 0.14, y: 1.52, z: -0.42 };

    // Engage two-handed grip
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: 0.14, y: 1.52, z: -0.44 },
        supportHandGrip: 1,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );

    expect(out.twoHandedActive).toBe(true);
    expect(out.shoulderBlend).toBeGreaterThan(0);
    const baselineDirX = out.aimDir.x;

    // Inject sudden Quest 3 occlusion jitter spike on support hand (+10cm sideways in 1 frame)
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: 0.24, y: 1.52, z: -0.44 },
        supportHandGrip: 1,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.014,
      state,
      out
    );

    // Raw unsmoothed deflection would be ~0.30 rad; smoothed deflection must be much smaller
    expect(Math.abs(out.aimDir.x - baselineDirX)).toBeLessThan(0.12);

    // Release grip -> drops back to one-handed
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: 0.14, y: 1.52, z: -0.44 },
        supportHandGrip: 0,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(false);
  });

  it('compensates foregrip vertical offset (foregripOffsetY) and ADS shoulder height so rifle barrel stays dead level', () => {
    const state = createVirtualStockState();
    const out = createVirtualStockResult();

    // Eye-level ADS: head at 1.70m, dominant pistol grip at 1.63m (well above shoulder at 1.53m),
    // support hand cradling AK-47 foregrip 4.8cm higher (1.678m) and 28cm forward (-0.40m).
    const headPos = { x: 0, y: 1.7, z: 0 };
    const domPos = { x: 0.14, y: 1.63, z: -0.12 };
    const fgOffsetY = WEAPON_CATALOG.ak47.foregripOffset!.y;
    const foregripPos = { x: 0.14, y: domPos.y + fgOffsetY, z: domPos.z - 0.28 };

    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        dominantHandUp: { x: 0, y: 1, z: 0 },
        supportHandPos: foregripPos,
        supportHandGrip: 1,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        foregripOffsetY: fgOffsetY,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );

    expect(out.twoHandedActive).toBe(true);
    expect(out.shoulderBlend).toBeGreaterThan(0);
    // Without compensation, barrel would pitch upward by > +0.17 rad (~10-15 deg);
    // with foregripOffsetY & level rearY, barrel stays dead level (|aimDir.y| < 0.005).
    expect(Math.abs(out.aimDir.y)).toBeLessThan(0.005);
    expect(out.aimDir.z).toBeLessThan(-0.98);
  });

  it('applies distance/grip hysteresis, occlusion grace, and zero locomotion lag while walking two-handed', () => {
    const state = createVirtualStockState();
    const out = createVirtualStockResult();
    const headPos = { x: 0, y: 1.7, z: 0 };
    const domPos = { x: 0.14, y: 1.55, z: -0.12 };
    const foregripPos = { x: 0.14, y: 1.6, z: -0.4 };

    // 0.26m away without grip (> 0.24m proximity radius) -> does NOT engage
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.26, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(false);

    // 0.26m away WITH grip pressed (<= 0.28m grip engage radius) -> ENGAGES
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.26, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0.7,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(true);

    // Hysteresis: drifts to 0.33m (< 0.36m release) and grip dips to 0.32 (>= 0.22 release) -> stays ENGAGED
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.33, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0.32,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(true);

    // Brief 1-frame Quest 3 tracking occlusion -> stays smoothly ENGAGED
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.33, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0.7,
        supportHandTracked: false,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(true);

    // Walking forward at 4.6 m/s (head + hands move together) -> ZERO locomotion lag on weaponPos
    for (let i = 1; i <= 15; i++) {
      const dz = -4.6 * (i * 0.014);
      const walkHead = { x: headPos.x, y: headPos.y, z: headPos.z + dz };
      const walkDom = { x: domPos.x, y: domPos.y, z: domPos.z + dz };
      const walkFg = { x: foregripPos.x, y: foregripPos.y, z: foregripPos.z + dz };
      stepVirtualStock(
        {
          canTwoHand: true,
          dominantHandPos: walkDom,
          dominantHandForward: { x: 0, y: 0, z: -1 },
          supportHandPos: walkFg,
          supportHandGrip: 0.8,
          supportHandTracked: true,
          foregripWorldPos: walkFg,
          headWorldPos: walkHead,
          torsoYaw: 0,
          dominantHand: 'right',
        },
        0.014,
        state,
        out
      );
      expect(out.twoHandedActive).toBe(true);
      expect(Math.hypot(out.weaponPos.x - walkDom.x, out.weaponPos.y - walkDom.y, out.weaponPos.z - walkDom.z)).toBeLessThan(0.002);
    }

    // Pulling off-hand past 0.36m release radius -> cleanly disengages
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.4, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0.8,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(false);

    // Proximity engage within 0.24m (without grip button) -> engages cleanly
    stepVirtualStock(
      {
        canTwoHand: true,
        dominantHandPos: domPos,
        dominantHandForward: { x: 0, y: 0, z: -1 },
        supportHandPos: { x: foregripPos.x + 0.2, y: foregripPos.y, z: foregripPos.z },
        supportHandGrip: 0,
        supportHandTracked: true,
        foregripWorldPos: foregripPos,
        headWorldPos: headPos,
        torsoYaw: 0,
        dominantHand: 'right',
      },
      0.016,
      state,
      out
    );
    expect(out.twoHandedActive).toBe(true);
  });
});

describe('ballistics & anti-barrel clipping', () => {
  const testWall: ColliderBox = {
    id: 'test-wall',
    min: { x: -2, y: 0, z: -1.1 },
    max: { x: 2, y: 3, z: -1.0 },
    center: { x: 0, y: 1.5, z: -1.05 },
    halfExtents: { x: 2, y: 1.5, z: 0.05 },
    isAxisAligned: true,
    surface: 'concrete',
    category: 'wall',
    blocksWallhack: true,
  };

  it('blocks shots via anti-barrel clipping when rifle barrel penetrates a wall', () => {
    const enemyBehindWall: ShootableTarget = {
      id: 'bot-behind-wall',
      team: 'CT',
      active: true,
      hitboxes: [
        {
          zone: 'head',
          shape: { kind: 'sphere', center: { x: 0, y: 1.5, z: -2.0 }, radius: 0.2 },
        },
      ],
    };

    // Breech is at z = -0.8, muzzle pokes THROUGH the thin wall at z = -1.36!
    const clipHit = checkBarrelClipping(
      { x: 0, y: 1.5, z: -0.8 },
      { x: 0, y: 0, z: -1 },
      0.56,
      [testWall]
    );
    expect(clipHit).not.toBeNull();
    expect(clipHit?.blockId).toBe('test-wall');

    const shot = resolveShotBallistics({
      weaponId: 'ak47',
      breechPos: { x: 0, y: 1.5, z: -0.8 },
      muzzlePos: { x: 0, y: 1.5, z: -1.36 },
      aimDir: { x: 0, y: 0, z: -1 },
      attackerId: 'player',
      attackerTeam: 'T',
      worldBoxes: [testWall],
      targets: [enemyBehindWall],
    });

    // Must hit the wall via barrelClipped = true, NOT the enemy behind the wall!
    expect(shot.kind).toBe('world');
    expect(shot.barrelClipped).toBe(true);
    if (shot.kind === 'world') {
      expect(shot.blockId).toBe('test-wall');
      expect(shot.point.z).toBeCloseTo(-1.0, 3);
    }
  });

  it('resolves headshots/torso hits against TargetRegistry and respects friendlyFire = false', () => {
    const registry = createTargetRegistry();
    const onHit = vi.fn();

    const unregister = registry.register({
      id: 'diana-1',
      active: true,
      hitboxes: [
        {
          zone: 'head',
          shape: { kind: 'sphere', center: { x: 0, y: 1.56, z: -8 }, radius: 0.15 },
        },
        {
          zone: 'torso',
          shape: {
            kind: 'box',
            center: { x: 0, y: 1.04, z: -8 },
            halfExtents: { x: 0.24, y: 0.36, z: 0.1 },
          },
        },
      ],
      onHit,
    });

    // Headshot with AK-47 -> 36 * 4 = 144 damage
    const hsShot = resolveShotBallistics({
      weaponId: 'ak47',
      breechPos: { x: 0, y: 1.56, z: 0 },
      muzzlePos: { x: 0, y: 1.56, z: -0.56 },
      aimDir: { x: 0, y: 0, z: -1 },
      attackerId: 'player',
      attackerTeam: 'T',
      worldBoxes: [],
      targets: registry.getTargets(),
    });
    expect(hsShot.kind).toBe('target');
    if (hsShot.kind === 'target') {
      expect(hsShot.hitInfo.isHeadshot).toBe(true);
      expect(hsShot.hitInfo.damage).toBe(144);
      expect(hsShot.hitInfo.zone).toBe('head');
    }

    // Friendly bot is ignored when friendlyFire = false
    registry.register({
      id: 'friendly-t',
      team: 'T',
      active: true,
      hitboxes: [
        {
          zone: 'torso',
          shape: { kind: 'sphere', center: { x: 0, y: 1.04, z: -4 }, radius: 0.3 },
        },
      ],
    });

    const torsoShot = resolveShotBallistics({
      weaponId: 'ak47',
      breechPos: { x: 0, y: 1.04, z: 0 },
      muzzlePos: { x: 0, y: 1.04, z: -0.56 },
      aimDir: { x: 0, y: 0, z: -1 },
      attackerId: 'player',
      attackerTeam: 'T',
      worldBoxes: [],
      targets: registry.getTargets(),
      friendlyFire: false,
    });
    // Should pass through friendly-t and hit diana-1 torso
    expect(torsoShot.kind).toBe('target');
    if (torsoShot.kind === 'target') {
      expect(torsoShot.hitInfo.targetId).toBe('diana-1');
      expect(torsoShot.hitInfo.zone).toBe('torso');
      expect(torsoShot.hitInfo.damage).toBe(36);
    }

    unregister();
    expect(registry.getTargets().some((t) => t.id === 'diana-1')).toBe(false);
    registry.clear();
    expect(registry.getTargets().length).toBe(0);
  });
});
