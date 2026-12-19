import { describe, expect, it, vi } from 'vitest';
import {
  ALL_WEAPON_IDS,
  WEAPON_CATALOG,
  canTeamEquipWeapon,
  computeZoneDamage,
  getTeamDefaultWeaponIds,
} from './weaponCatalog';
import {
  applySpreadToDirection,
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
