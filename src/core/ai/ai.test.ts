import { describe, expect, it } from 'vitest';
import { raycastBlocks, raycastWorldBoxes } from '@world/map/dust2Layout';
import { isPointInZone } from '@world/zones/zones';
import type { NoiseEvent, Vec3 } from '@core/types';
import {
  BOMBSITE_A_PLANT_WAYPOINT_ID,
  BOMBSITE_B_PLANT_WAYPOINT_ID,
  CT_HOLD_WAYPOINT_IDS,
  DUST2_NAV_GRAPH,
  findNearestWaypoint,
  findPath,
  getUniqueNavEdges,
  getWaypoint,
} from './navGraph';
import {
  StaggeredVisionScheduler,
  canHearNoise,
  createEmptyHeardNoise,
  createVisionResult,
  evaluateVision,
  isPointInVisionCone,
  processNoiseForListener,
  type PerceivedEntity,
} from './perception';
import {
  BOT_DEFUSE_DURATION_SEC,
  BOT_PLANT_DURATION_SEC,
  applyBotDamage,
  assignBotRoundStrategy,
  createBotAgent,
  createBotStepOutput,
  notifyBotOfNoise,
  pickRoundStrategy,
  stepBotFSM,
} from './botFSM';

function worldHasLineOfSight(from: Vec3, to: Vec3): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastWorldBoxes(from, { x: dx, y: dy, z: dz }, dist - 0.08, raycastBlocks);
  return hit === null;
}

describe('Stage 4 Core AI — Navigation Graph & A*', () => {
  it('finds a valid A* path from T Spawn to Bombsite A plant spot (18, 0.9, -26)', () => {
    const plantWp = getWaypoint(BOMBSITE_A_PLANT_WAYPOINT_ID);
    expect(plantWp).toBeDefined();
    expect(plantWp?.position).toEqual({ x: 18, y: 0.9, z: -26 });
    expect(isPointInZone(plantWp!.position, 'BombsiteA')).toBe(true);

    const path = findPath('t_spawn_center', BOMBSITE_A_PLANT_WAYPOINT_ID);
    expect(path.length).toBeGreaterThan(5);
    expect(path[0]).toBe('t_spawn_center');
    expect(path[path.length - 1]).toBe(BOMBSITE_A_PLANT_WAYPOINT_ID);
    expect(path).toContain('long_doors_north');
    expect(path).toContain('a_ramp_mid');
  });

  it('finds valid A* paths from CT Spawn to Bombsite A, Short A, Car, and Pit', () => {
    const ctToPlant = findPath('ct_spawn_center', BOMBSITE_A_PLANT_WAYPOINT_ID);
    expect(ctToPlant.length).toBeGreaterThan(3);
    expect(ctToPlant[0]).toBe('ct_spawn_center');
    expect(ctToPlant[ctToPlant.length - 1]).toBe(BOMBSITE_A_PLANT_WAYPOINT_ID);

    const ctToShort = findPath('ct_spawn_center', 'short_a_catwalk');
    expect(ctToShort.length).toBeGreaterThan(2);
    expect(ctToShort[ctToShort.length - 1]).toBe('short_a_catwalk');

    const ctToCar = findPath('ct_spawn_center', 'long_a_car');
    expect(ctToCar.length).toBeGreaterThan(4);
    expect(ctToCar[ctToCar.length - 1]).toBe('long_a_car');

    const tToPit = findPath('t_spawn_center', 'pit_deep');
    expect(tToPit.length).toBeGreaterThan(4);
    expect(tToPit[tToPit.length - 1]).toBe('pit_deep');
  });

  it('finds valid A* paths from T Spawn and CT Spawn to Bombsite B, Mid Doors, Catwalk & Tunnels', () => {
    const plantBWp = getWaypoint(BOMBSITE_B_PLANT_WAYPOINT_ID);
    expect(plantBWp).toBeDefined();
    expect(isPointInZone(plantBWp!.position, 'BombsiteB')).toBe(true);

    // T Spawn -> Upper Tunnels -> Bombsite B
    const tToSiteB = findPath('t_spawn_center', BOMBSITE_B_PLANT_WAYPOINT_ID);
    expect(tToSiteB.length).toBeGreaterThan(6);
    expect(tToSiteB[0]).toBe('t_spawn_center');
    expect(tToSiteB[tToSiteB.length - 1]).toBe(BOMBSITE_B_PLANT_WAYPOINT_ID);

    // CT Spawn -> CT Mid -> B Doors -> Bombsite B
    const ctToSiteB = findPath('ct_spawn_center', BOMBSITE_B_PLANT_WAYPOINT_ID);
    expect(ctToSiteB.length).toBeGreaterThan(4);
    expect(ctToSiteB[0]).toBe('ct_spawn_center');
    expect(ctToSiteB[ctToSiteB.length - 1]).toBe(BOMBSITE_B_PLANT_WAYPOINT_ID);
    expect(ctToSiteB).toContain('b_doors_gap');

    // T Spawn -> Catwalk -> Bombsite A (via Short A)
    const tToCatwalk = findPath('t_spawn_center', 'catwalk_mid');
    expect(tToCatwalk.length).toBeGreaterThan(3);
    const catwalkToSiteA = findPath('catwalk_mid', BOMBSITE_A_PLANT_WAYPOINT_ID);
    expect(catwalkToSiteA.length).toBeGreaterThan(3);
    expect(catwalkToSiteA).toContain('short_a_catwalk');

    // Upper Tunnels <-> Lower Tunnels <-> Mid Doors <-> CT Mid
    const tunnelsToCtMid = findPath('upper_tunnels_mid', 'mid_doors_ct');
    expect(tunnelsToCtMid.length).toBeGreaterThan(4);
    expect(tunnelsToCtMid).toContain('lower_tunnels_mid');
    expect(tunnelsToCtMid).toContain('mid_doors_gap');

    // CT hold assignments span Site A, Site B, and Mid
    const holdZones = new Set(
      CT_HOLD_WAYPOINT_IDS.map((id) => getWaypoint(id)?.zone).filter(Boolean)
    );
    expect(holdZones.has('BombsiteB')).toBe(true);
    expect(holdZones.has('CTMid')).toBe(true);
    expect(holdZones.has('BombsiteA') || holdZones.has('LongA')).toBe(true);
  });

  it('snaps findNearestWaypoint to the right elevation & zone', () => {
    const nearPlant = findNearestWaypoint({ x: 18.2, y: 0.9, z: -25.8 });
    expect(nearPlant.id).toBe(BOMBSITE_A_PLANT_WAYPOINT_ID);

    const nearTSpawn = findNearestWaypoint({ x: -1.5, y: 0, z: 22.0 });
    expect(nearTSpawn.id).toBe('t_spawn_center');

    const nearCatwalk = findNearestWaypoint({ x: 6.2, y: 0.9, z: -20.5 });
    expect(nearCatwalk.id).toBe('short_a_catwalk');
  });

  it('verifies every Dust 2 navGraph edge has clear torso-height passage against real world walls/crates', () => {
    const edges = getUniqueNavEdges(DUST2_NAV_GRAPH);
    expect(edges.length).toBeGreaterThan(20);

    for (const { from, to } of edges) {
      const start: Vec3 = { x: from.position.x, y: from.position.y + 1.05, z: from.position.z };
      const end: Vec3 = { x: to.position.x, y: to.position.y + 1.05, z: to.position.z };
      const clear = worldHasLineOfSight(start, end);
      expect(clear, `Edge ${from.id} -> ${to.id} should not clip walls/crates`).toBe(true);
    }
  });
});

describe('Stage 4 Core AI — Perception & Staggered Time-Slicing', () => {
  it('blocks vision when enemy is behind FOV cone or blocked by walls', () => {
    const observerPos: Vec3 = { x: 16.7, y: 0, z: -1.5 };
    const observerYaw = 0; // Facing -Z (down Long A toward Site A)

    const enemyAhead: PerceivedEntity = {
      id: 'enemy-1',
      team: 'CT',
      position: { x: 16.7, y: 0, z: -12.0 },
      headPosition: { x: 16.7, y: 1.6, z: -12.0 },
      alive: true,
    };

    const enemyBehind: PerceivedEntity = {
      id: 'enemy-2',
      team: 'CT',
      position: { x: 16.7, y: 0, z: 8.0 },
      headPosition: { x: 16.7, y: 1.6, z: 8.0 },
      alive: true,
    };

    expect(isPointInVisionCone(observerPos, observerYaw, enemyAhead.headPosition)).toBe(true);
    expect(isPointInVisionCone(observerPos, observerYaw, enemyBehind.headPosition)).toBe(false);

    // Wall blocking LOS -> not visible even inside cone
    const outBlocked = createVisionResult();
    evaluateVision(
      observerPos,
      observerYaw,
      'T',
      'bot-t-0',
      [enemyAhead],
      () => false,
      outBlocked
    );
    expect(outBlocked.hasTarget).toBe(false);
    expect(outBlocked.visibleTargetId).toBeNull();

    // Clear LOS inside cone -> visible
    const outVisible = createVisionResult();
    evaluateVision(
      observerPos,
      observerYaw,
      'T',
      'bot-t-0',
      [enemyBehind, enemyAhead],
      () => true,
      outVisible
    );
    expect(outVisible.hasTarget).toBe(true);
    expect(outVisible.visibleTargetId).toBe('enemy-1');

    // Real Dust 2 wall test: central building between Mid (x=-4) and Long A (x=17) blocks vision
    const outWall = createVisionResult();
    evaluateVision(
      { x: 17.0, y: 0, z: -2.0 },
      Math.PI / 2, // Facing -X toward central building
      'T',
      'bot-t-0',
      [
        {
          id: 'enemy-mid',
          team: 'CT',
          position: { x: -4.0, y: 0, z: -2.0 },
          headPosition: { x: -4.0, y: 1.6, z: -2.0 },
          alive: true,
        },
      ],
      worldHasLineOfSight,
      outWall
    );
    expect(outWall.hasTarget).toBe(false);
  });

  it('prioritizes the closest visible enemy when multiple enemies are in sight', () => {
    const out = createVisionResult();
    evaluateVision(
      { x: 0, y: 0, z: 0 },
      0, // Facing -Z
      'CT',
      'bot-ct-0',
      [
        {
          id: 'far-t',
          team: 'T',
          position: { x: 0, y: 0, z: -25 },
          headPosition: { x: 0, y: 1.6, z: -25 },
          alive: true,
        },
        {
          id: 'near-t',
          team: 'T',
          position: { x: 1, y: 0, z: -8 },
          headPosition: { x: 1, y: 1.6, z: -8 },
          alive: true,
        },
      ],
      () => true,
      out
    );
    expect(out.hasTarget).toBe(true);
    expect(out.visibleTargetId).toBe('near-t');
  });

  it('detects audible enemy NoiseEvents while respecting stealth (radius 0) and team filtering', () => {
    const listenerPos: Vec3 = { x: 18, y: 0.9, z: -26 };

    const stealthEvent: NoiseEvent = {
      position: { x: 19, y: 0.9, z: -24 },
      radius: 0,
      sourceId: 'player',
      team: 'T',
      kind: 'footstep',
      timestamp: 1000,
    };
    expect(canHearNoise(listenerPos, 'CT', 'bot-ct-0', stealthEvent)).toBe(false);

    const gunshotEvent: NoiseEvent = {
      position: { x: 18, y: 0, z: -10 },
      radius: 44,
      sourceId: 'player',
      team: 'T',
      kind: 'gunshot',
      timestamp: 1000,
    };
    expect(canHearNoise(listenerPos, 'CT', 'bot-ct-0', gunshotEvent)).toBe(true);
    expect(canHearNoise(listenerPos, 'T', 'bot-t-1', gunshotEvent)).toBe(false);

    const memory = createEmptyHeardNoise();
    const heard = processNoiseForListener(listenerPos, 'CT', 'bot-ct-0', gunshotEvent, memory);
    expect(heard).toBe(true);
    expect(memory.active).toBe(true);
    expect(memory.kind).toBe('gunshot');
  });

  it('staggers vision checks across bots at 5–8 Hz and never runs multiple bots on the same frame', () => {
    const botCount = 5;
    const scheduler = new StaggeredVisionScheduler(botCount, 6, 1);
    const checksPerBot = new Array<number>(botCount).fill(0);

    // Simulate 1.0 second at 72 FPS (Quest 3 cadence)
    const dt = 1 / 72;
    for (let frame = 0; frame < 72; frame++) {
      scheduler.beginFrame(dt);
      let frameChecks = 0;
      for (let b = 0; b < botCount; b++) {
        if (scheduler.shouldCheckVision(b)) {
          checksPerBot[b] += 1;
          frameChecks += 1;
        }
      }
      // Strict guarantee: never more than 1 bot raycasting per frame
      expect(frameChecks).toBeLessThanOrEqual(1);
    }

    // Every bot should have received roughly 5-7 vision checks in 1 second
    for (let b = 0; b < botCount; b++) {
      expect(checksPerBot[b]).toBeGreaterThanOrEqual(5);
      expect(checksPerBot[b]).toBeLessThanOrEqual(8);
    }
  });
});

describe('Stage 4 Core AI — Bot FSM Transitions & Fair Combat', () => {
  it('keeps bots Idle during FreezeTime and advances T bomb carrier to plant C4 at Bombsite A', () => {
    const tCarrier = createBotAgent({
      id: 'bot-t-0',
      name: 'BOT Viper',
      botIndex: 0,
      teamSlotIndex: 0,
      team: 'T',
      spawnPosition: { x: 19.5, y: 0.9, z: -20.8 }, // Top of A-Ramp
      spawnYaw: 0,
      isBombCarrier: true,
    });

    const out = createBotStepOutput();
    const dt = 0.05;

    // 1. FreezeTime -> Idle
    stepBotFSM(
      tCarrier,
      {
        matchPhase: 'FreezeTime',
        bombState: 'Idle',
        bombPosition: { x: 18, y: 0.9, z: -26 },
        shouldRunVisionCheck: true,
        candidates: [],
        hasLineOfSight: () => true,
        anotherCtDefusing: false,
        rng: () => 0.5,
      },
      dt,
      out
    );
    expect(tCarrier.state).toBe('Idle');

    // 2. Live -> Advance -> PlantBomb -> plantedBomb = true
    let sawAdvance = false;
    let sawPlanting = false;
    let planted = false;
    let plantedAt: Vec3 | null = null;

    for (let i = 0; i < 300 && !planted; i++) {
      stepBotFSM(
        tCarrier,
        {
          matchPhase: 'Live',
          bombState: 'Idle',
          bombPosition: { x: 18, y: 0.9, z: -26 },
          shouldRunVisionCheck: i % 4 === 0,
          candidates: [],
          hasLineOfSight: () => true,
          anotherCtDefusing: false,
          rng: () => 0.5,
        },
        dt,
        out
      );
      if (tCarrier.state === 'Advance') sawAdvance = true;
      if (tCarrier.state === 'PlantBomb') sawPlanting = true;
      if (out.plantedBomb) {
        planted = true;
        plantedAt = { ...out.plantPosition };
      }
    }

    expect(sawAdvance).toBe(true);
    expect(sawPlanting).toBe(true);
    expect(planted).toBe(true);
    expect(plantedAt).not.toBeNull();
    expect(isPointInZone(plantedAt!, 'BombsiteA')).toBe(true);
    expect(BOT_PLANT_DURATION_SEC).toBeGreaterThan(0);
  });

  it('rotates CT bot when C4 is Armed, defuses on arrival, and investigates noises before plant', () => {
    const ctBot = createBotAgent({
      id: 'bot-ct-0',
      name: 'BOT Ward',
      botIndex: 1,
      teamSlotIndex: 0,
      team: 'CT',
      spawnPosition: { x: 14.0, y: 0.9, z: -29.0 }, // Top of CT Ramp
      spawnYaw: -1.57,
      holdWaypointId: 'site_a_goose',
    });

    const out = createBotStepOutput();
    const dt = 0.05;

    // 1. Live with Idle bomb + gunshot noise -> InvestigateNoise
    notifyBotOfNoise(ctBot, {
      position: { x: 19.5, y: 0.9, z: -20.8 },
      radius: 45,
      sourceId: 'player',
      team: 'T',
      kind: 'gunshot',
      timestamp: 1000,
    });

    stepBotFSM(
      ctBot,
      {
        matchPhase: 'Live',
        bombState: 'Idle',
        bombPosition: { x: 18, y: 0.9, z: -26 },
        shouldRunVisionCheck: true,
        candidates: [],
        hasLineOfSight: () => true,
        anotherCtDefusing: false,
        rng: () => 0.5,
      },
      dt,
      out
    );
    // First frame enters Advance from Idle, next frame reacts to noise -> InvestigateNoise
    stepBotFSM(
      ctBot,
      {
        matchPhase: 'Live',
        bombState: 'Idle',
        bombPosition: { x: 18, y: 0.9, z: -26 },
        shouldRunVisionCheck: false,
        candidates: [],
        hasLineOfSight: () => true,
        anotherCtDefusing: false,
        rng: () => 0.5,
      },
      dt,
      out
    );
    expect(ctBot.state).toBe('InvestigateNoise');

    // 2. Bomb becomes Armed -> RotateToBomb -> DefuseBomb -> defusedBomb = true
    let sawRotate = false;
    let sawDefuse = false;
    let defused = false;
    const bombPos: Vec3 = { x: 18, y: 0.9, z: -26 };

    for (let i = 0; i < 400 && !defused; i++) {
      stepBotFSM(
        ctBot,
        {
          matchPhase: 'BombPlanted',
          bombState: 'Armed',
          bombPosition: bombPos,
          shouldRunVisionCheck: i % 4 === 0,
          candidates: [],
          hasLineOfSight: () => true,
          anotherCtDefusing: false,
          rng: () => 0.5,
        },
        dt,
        out
      );
      if (ctBot.state === 'RotateToBomb') sawRotate = true;
      if (ctBot.state === 'DefuseBomb') sawDefuse = true;
      if (out.defusedBomb) defused = true;
    }

    expect(sawRotate).toBe(true);
    expect(sawDefuse).toBe(true);
    expect(defused).toBe(true);
    expect(BOT_DEFUSE_DURATION_SEC).toBeGreaterThan(0);
  });

  it('enforces human reaction time before firing and transitions to Dead at 0 HP', () => {
    const ctBot = createBotAgent({
      id: 'bot-ct-1',
      name: 'BOT Rook',
      botIndex: 2,
      teamSlotIndex: 1,
      team: 'CT',
      spawnPosition: { x: 18.0, y: 0, z: -10.5 },
      spawnYaw: Math.PI, // Facing +Z toward Long Doors
      combatProfile: { reactionTimeSec: 0.45 },
    });

    const enemy: PerceivedEntity = {
      id: 'player',
      team: 'T',
      position: { x: 18.0, y: 0, z: -2.0 },
      headPosition: { x: 18.0, y: 1.65, z: -2.0 },
      alive: true,
    };

    const out = createBotStepOutput();
    const dt = 0.05;
    let elapsed = 0;
    let firstShotTime = -1;

    for (let i = 0; i < 40; i++) {
      elapsed += dt;
      stepBotFSM(
        ctBot,
        {
          matchPhase: 'Live',
          bombState: 'Idle',
          bombPosition: { x: 18, y: 0.9, z: -26 },
          shouldRunVisionCheck: i === 0 || i % 3 === 0,
          candidates: [enemy],
          hasLineOfSight: () => true,
          anotherCtDefusing: false,
          rng: () => 0.5,
        },
        dt,
        out
      );
      if (out.firedShot && firstShotTime < 0) {
        firstShotTime = elapsed;
      }
    }

    expect(ctBot.state).toBe('Engage');
    // Must wait at least reactionTimeSec (~0.45s) before firing first shot
    expect(firstShotTime).toBeGreaterThanOrEqual(0.45);
    expect(firstShotTime).toBeLessThan(1.0);

    // Lethal headshot kills bot and transitions cleanly to Dead
    const dmgRes = applyBotDamage(ctBot, 'T', 144, 'head', enemy.headPosition, false);
    expect(dmgRes.applied).toBe(true);
    expect(dmgRes.killed).toBe(true);
    expect(ctBot.vitals.hp).toBe(0);
    expect(ctBot.vitals.alive).toBe(false);
    expect(ctBot.state).toBe('Dead');

    // Dead bot no longer fires
    stepBotFSM(
      ctBot,
      {
        matchPhase: 'Live',
        bombState: 'Idle',
        bombPosition: { x: 18, y: 0.9, z: -26 },
        shouldRunVisionCheck: true,
        candidates: [enemy],
        hasLineOfSight: () => true,
        anotherCtDefusing: false,
        rng: () => 0.5,
      },
      dt,
      out
    );
    expect(out.firedShot).toBe(false);
    expect(ctBot.state).toBe('Dead');
  });

  it('supports multi-site T strategy planting at Bombsite B and dynamic CT rotation from Site A to Site B', () => {
    const stratA = pickRoundStrategy(0);
    const stratB = pickRoundStrategy(1);
    const stratShortA = pickRoundStrategy(2);
    expect(stratA.targetSite).toBe('A');
    expect(stratB.targetSite).toBe('B');
    expect(stratShortA).toEqual({ targetSite: 'A', route: 'short_a' });

    // T bomb carrier assigned Site B strategy via Upper Tunnels
    const tCarrierB = createBotAgent({
      id: 'bot-t-b',
      name: 'BOT Scorch',
      botIndex: 3,
      teamSlotIndex: 0,
      team: 'T',
      spawnPosition: { x: -29.0, y: 0.9, z: 0.0 }, // Upper Tunnels Mid
      spawnYaw: 0,
      isBombCarrier: true,
    });
    assignBotRoundStrategy(tCarrierB, stratB, 1);

    const out = createBotStepOutput();
    const dt = 0.05;
    let plantedAt: Vec3 | null = null;
    for (let i = 0; i < 400 && !plantedAt; i++) {
      stepBotFSM(
        tCarrierB,
        {
          matchPhase: 'Live',
          bombState: 'Idle',
          bombPosition: { x: 18, y: 0.9, z: -26 },
          shouldRunVisionCheck: false,
          candidates: [],
          hasLineOfSight: () => true,
          anotherCtDefusing: false,
          rng: () => 0.5,
        },
        dt,
        out
      );
      if (out.plantedBomb) {
        plantedAt = { ...out.plantPosition };
      }
    }

    expect(plantedAt).not.toBeNull();
    expect(isPointInZone(plantedAt!, 'BombsiteB')).toBe(true);

    // CT bot holding Site A dynamically rotates to the real bombPosition in Bombsite B and defuses
    const ctRotator = createBotAgent({
      id: 'bot-ct-rotator',
      name: 'BOT Atlas',
      botIndex: 4,
      teamSlotIndex: 0,
      team: 'CT',
      spawnPosition: { x: 14.0, y: 0.9, z: -29.0 }, // Site A CT Ramp
      spawnYaw: -1.57,
      holdWaypointId: 'site_a_goose',
    });

    let defused = false;
    for (let i = 0; i < 650 && !defused; i++) {
      stepBotFSM(
        ctRotator,
        {
          matchPhase: 'BombPlanted',
          bombState: 'Armed',
          bombPosition: plantedAt!,
          shouldRunVisionCheck: false,
          candidates: [],
          hasLineOfSight: () => true,
          anotherCtDefusing: false,
          rng: () => 0.5,
        },
        dt,
        out
      );
      if (out.defusedBomb) {
        defused = true;
      }
    }

    expect(defused).toBe(true);
    expect(isPointInZone(ctRotator.position, 'BombsiteB')).toBe(true);
  });
});
