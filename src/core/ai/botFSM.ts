import {
  applyDamage,
  createCombatantVitals,
  type CombatantVitals,
  type DamageResult,
} from '@core/combat/combatSystem';
import type {
  BombState,
  HitboxZone,
  MatchPhase,
  NoiseEvent,
  Team,
  Vec3,
  WeaponId,
} from '@core/types';
import {
  BOMBSITE_A_PLANT_WAYPOINT_ID,
  BOMBSITE_B_PLANT_WAYPOINT_ID,
  CT_HOLD_WAYPOINT_IDS,
  DUST2_NAV_GRAPH,
  T_POSTPLANT_B_HOLD_WAYPOINT_IDS,
  T_POSTPLANT_HOLD_WAYPOINT_IDS,
  distance3D,
  findNearestWaypoint,
  findPath,
  getWaypoint,
  type NavGraph,
} from './navGraph';
import {
  DEFAULT_VISION_CONFIG,
  NOISE_MEMORY_SEC,
  createEmptyHeardNoise,
  createVisionResult,
  evaluateVision,
  normalizeAngleRad,
  processNoiseForListener,
  yawFromDirectionXZ,
  type HeardNoise,
  type LineOfSightFn,
  type PerceivedEntity,
  type VisionConfig,
  type VisionResult,
} from './perception';

export type BotState =
  | 'Idle'
  | 'Advance'
  | 'HoldAngle'
  | 'InvestigateNoise'
  | 'Engage'
  | 'PlantBomb'
  | 'RotateToBomb'
  | 'DefuseBomb'
  | 'Dead';

export type AttackSite = 'A' | 'B';
export type AttackRoute = 'long_a' | 'short_a' | 'b_tunnels';

export interface RoundStrategy {
  targetSite: AttackSite;
  route: AttackRoute;
}

const ROUND_STRATEGY_ROTATION: readonly RoundStrategy[] = [
  { targetSite: 'A', route: 'long_a' },
  { targetSite: 'B', route: 'b_tunnels' },
  { targetSite: 'A', route: 'short_a' },
  { targetSite: 'B', route: 'b_tunnels' },
];

export function pickRoundStrategy(roundSeed: number): RoundStrategy {
  const idx = ((roundSeed % ROUND_STRATEGY_ROTATION.length) + ROUND_STRATEGY_ROTATION.length) %
    ROUND_STRATEGY_ROTATION.length;
  return ROUND_STRATEGY_ROTATION[idx];
}

export const BOT_MOVE_SPEED_MPS = 3.55;
export const BOT_COMBAT_STRAFE_MPS = 1.45;
export const BOT_TURN_SPEED_RAD_PS = 6.2;
export const BOT_WAYPOINT_ARRIVAL_M = 0.65;
export const BOT_PLANT_RANGE_M = 1.5;
export const BOT_DEFUSE_RANGE_M = 1.85;
export const BOT_PLANT_DURATION_SEC = 3.0;
export const BOT_DEFUSE_DURATION_SEC = 5.0;
export const BOT_FOOTSTEP_STRIDE_M = 2.05;
export const BOT_MAG_SIZE = 30;
export const BOT_RELOAD_DURATION_SEC = 2.3;

export interface BotCombatProfile {
  /** Human-like reaction delay before first shot upon acquiring target (0.35 - 0.55 s) */
  reactionTimeSec: number;
  /** Seconds between shots within a controlled burst */
  shotIntervalSec: number;
  /** Number of shots per controlled burst */
  burstShotsMax: number;
  /** Recovery pause between bursts (seconds) */
  burstPauseSec: number;
  /** Base angular spread in radians (fair non-aimbot accuracy) */
  baseSpreadRad: number;
  /** Additional spread when moving/strafing */
  moveSpreadBonusRad: number;
}

export interface BotAgent {
  readonly id: string;
  readonly name: string;
  readonly botIndex: number;
  readonly teamSlotIndex: number;
  readonly team: Team;
  readonly weaponId: WeaponId;
  readonly isBombCarrier: boolean;
  readonly combatProfile: BotCombatProfile;

  vitals: CombatantVitals;
  state: BotState;

  // Spatial transform (mutated in-place)
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  targetYaw: number;
  isCrouching: boolean;
  speed: number;

  // Navigation & multi-site strategy
  assignedHoldWaypointId: string;
  postPlantWaypointId: string;
  targetSite: AttackSite;
  stagingWaypointId: string | null;
  reachedStaging: boolean;
  path: string[];
  pathIndex: number;
  pathGoalId: string | null;
  repathCooldownSec: number;

  // Perception & Memory
  vision: VisionResult;
  heardNoise: HeardNoise;
  targetId: string | null;
  lastKnownTargetPos: Vec3;
  lastKnownTargetHeadPos: Vec3;
  targetLostTimerSec: number;

  // Fair Combat & Burst Control
  reactionTimerSec: number;
  burstShotsRemaining: number;
  shotCooldownSec: number;
  burstPauseTimerSec: number;
  ammoInMag: number;
  reloadTimerSec: number;
  strafeSign: number;
  strafeSwitchTimerSec: number;
  holdLookTimerSec: number;
  holdLookOffsetRad: number;

  // Objective progress
  plantTimerSec: number;
  defuseTimerSec: number;

  // Locomotion audio & visual animation timers
  footstepDistAccum: number;
  muzzleFlashTimerSec: number;
  hitFlashTimerSec: number;
  deathAnimProgress: number;
  animTimeSec: number;
}

export interface CreateBotConfig {
  id: string;
  name: string;
  botIndex: number;
  teamSlotIndex: number;
  team: Team;
  spawnPosition: Vec3;
  spawnYaw: number;
  isBombCarrier?: boolean;
  holdWaypointId?: string;
  postPlantWaypointId?: string;
  targetSite?: AttackSite;
  stagingWaypointId?: string | null;
  combatProfile?: Partial<BotCombatProfile>;
}

export interface BotStepContext {
  matchPhase: MatchPhase;
  bombState: BombState;
  bombPosition: Vec3;
  shouldRunVisionCheck: boolean;
  candidates: readonly PerceivedEntity[];
  hasLineOfSight: LineOfSightFn;
  anotherCtDefusing: boolean;
  graph?: NavGraph;
  visionConfig?: VisionConfig;
  rng?: () => number;
}

export interface BotStepOutput {
  firedShot: boolean;
  shotOrigin: Vec3;
  shotDir: Vec3;
  shotTargetId: string | null;
  emittedFootstep: boolean;
  plantedBomb: boolean;
  plantPosition: Vec3;
  defusedBomb: boolean;
}

export function createBotStepOutput(): BotStepOutput {
  return {
    firedShot: false,
    shotOrigin: { x: 0, y: 0, z: 0 },
    shotDir: { x: 0, y: 0, z: -1 },
    shotTargetId: null,
    emittedFootstep: false,
    plantedBomb: false,
    plantPosition: { x: 0, y: 0, z: 0 },
    defusedBomb: false,
  };
}

export function createDefaultCombatProfile(botIndex: number): BotCombatProfile {
  // Varied human reaction times strictly within 0.38s .. 0.52s
  const reactionTimeSec = 0.38 + (botIndex % 4) * 0.045;
  return {
    reactionTimeSec,
    shotIntervalSec: 0.145,
    burstShotsMax: 3 + (botIndex % 2), // 3 or 4 shot controlled bursts
    burstPauseSec: 0.5 + (botIndex % 3) * 0.08,
    baseSpreadRad: 0.052, // ~3.0 deg realistic spread
    moveSpreadBonusRad: 0.042,
  };
}

export function createBotAgent(config: CreateBotConfig): BotAgent {
  const defaultProfile = createDefaultCombatProfile(config.botIndex);
  const combatProfile: BotCombatProfile = {
    ...defaultProfile,
    ...config.combatProfile,
  };

  const targetSite: AttackSite = config.targetSite ?? 'A';
  const ctHoldId =
    config.holdWaypointId ??
    CT_HOLD_WAYPOINT_IDS[config.teamSlotIndex % CT_HOLD_WAYPOINT_IDS.length];
  const defaultPostPlantList =
    targetSite === 'B' ? T_POSTPLANT_B_HOLD_WAYPOINT_IDS : T_POSTPLANT_HOLD_WAYPOINT_IDS;
  const tPostPlantId =
    config.postPlantWaypointId ??
    defaultPostPlantList[config.teamSlotIndex % defaultPostPlantList.length];

  return {
    id: config.id,
    name: config.name,
    botIndex: config.botIndex,
    teamSlotIndex: config.teamSlotIndex,
    team: config.team,
    weaponId: config.team === 'T' ? 'ak47' : 'm4a4',
    isBombCarrier: Boolean(config.isBombCarrier && config.team === 'T'),
    combatProfile,

    vitals: createCombatantVitals(config.id, config.team),
    state: 'Idle',

    position: {
      x: config.spawnPosition.x,
      y: config.spawnPosition.y,
      z: config.spawnPosition.z,
    },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: config.spawnYaw,
    targetYaw: config.spawnYaw,
    isCrouching: false,
    speed: 0,

    assignedHoldWaypointId: ctHoldId,
    postPlantWaypointId: tPostPlantId,
    targetSite,
    stagingWaypointId: config.stagingWaypointId ?? null,
    reachedStaging: !config.stagingWaypointId,
    path: [],
    pathIndex: 0,
    pathGoalId: null,
    repathCooldownSec: 0,

    vision: createVisionResult(),
    heardNoise: createEmptyHeardNoise(),
    targetId: null,
    lastKnownTargetPos: { x: 0, y: 0, z: 0 },
    lastKnownTargetHeadPos: { x: 0, y: 0, z: 0 },
    targetLostTimerSec: 0,

    reactionTimerSec: combatProfile.reactionTimeSec,
    burstShotsRemaining: combatProfile.burstShotsMax,
    shotCooldownSec: 0,
    burstPauseTimerSec: 0,
    ammoInMag: BOT_MAG_SIZE,
    reloadTimerSec: 0,
    strafeSign: config.botIndex % 2 === 0 ? 1 : -1,
    strafeSwitchTimerSec: 1.2,
    holdLookTimerSec: 2.0 + (config.botIndex % 3) * 0.7,
    holdLookOffsetRad: 0,

    plantTimerSec: 0,
    defuseTimerSec: 0,

    footstepDistAccum: 0,
    muzzleFlashTimerSec: 0,
    hitFlashTimerSec: 0,
    deathAnimProgress: 0,
    animTimeSec: config.botIndex * 0.85,
  };
}

/**
 * Assigns a round-level site & route strategy to a Terrorist bot (or rotates CT hold assignment).
 */
export function assignBotRoundStrategy(
  bot: BotAgent,
  strategy: RoundStrategy,
  roundIndex = 0
): void {
  if (bot.team === 'T') {
    bot.targetSite = strategy.targetSite;
    const postList =
      strategy.targetSite === 'B'
        ? T_POSTPLANT_B_HOLD_WAYPOINT_IDS
        : T_POSTPLANT_HOLD_WAYPOINT_IDS;
    bot.postPlantWaypointId = postList[bot.teamSlotIndex % postList.length];

    if (strategy.route === 'b_tunnels') {
      // Main squad pushes Upper Tunnels; 3rd T splits via Mid -> B Doors
      bot.stagingWaypointId =
        bot.teamSlotIndex === 2 && !bot.isBombCarrier ? 'mid_doors_gap' : 'upper_tunnels_mid';
    } else if (strategy.route === 'short_a') {
      // Main squad pushes Catwalk / Short A; 3rd T splits Long A
      bot.stagingWaypointId =
        bot.teamSlotIndex === 2 && !bot.isBombCarrier ? 'long_doors_north' : 'catwalk_mid';
    } else {
      // Main squad pushes Long A; 3rd T splits Catwalk / Short A
      bot.stagingWaypointId =
        bot.teamSlotIndex === 2 && !bot.isBombCarrier ? 'catwalk_mid' : 'long_doors_north';
    }
    bot.reachedStaging = false;
  } else {
    // Rotate CT hold distribution across A, B, and Mid each round
    const idx = (bot.teamSlotIndex + (roundIndex % 2) * 3) % CT_HOLD_WAYPOINT_IDS.length;
    bot.assignedHoldWaypointId = CT_HOLD_WAYPOINT_IDS[idx];
  }
}

/**
 * Resets an existing bot back to spawn for a fresh round (reuses object without allocations).
 */
export function resetBotAgent(
  bot: BotAgent,
  spawnPosition: Vec3,
  spawnYaw: number
): void {
  bot.vitals.hp = 100;
  bot.vitals.armor = 100;
  bot.vitals.alive = true;
  bot.state = 'Idle';

  bot.position.x = spawnPosition.x;
  bot.position.y = spawnPosition.y;
  bot.position.z = spawnPosition.z;
  bot.velocity.x = 0;
  bot.velocity.y = 0;
  bot.velocity.z = 0;
  bot.yaw = spawnYaw;
  bot.targetYaw = spawnYaw;
  bot.isCrouching = false;
  bot.speed = 0;

  bot.reachedStaging = !bot.stagingWaypointId;
  bot.path.length = 0;
  bot.pathIndex = 0;
  bot.pathGoalId = null;
  bot.repathCooldownSec = 0;

  bot.vision.visibleTargetId = null;
  bot.vision.hasTarget = false;
  bot.vision.distance = Infinity;
  bot.heardNoise.active = false;
  bot.heardNoise.ageSec = Infinity;
  bot.targetId = null;
  bot.targetLostTimerSec = 0;

  bot.reactionTimerSec = bot.combatProfile.reactionTimeSec;
  bot.burstShotsRemaining = bot.combatProfile.burstShotsMax;
  bot.shotCooldownSec = 0;
  bot.burstPauseTimerSec = 0;
  bot.ammoInMag = BOT_MAG_SIZE;
  bot.reloadTimerSec = 0;

  bot.plantTimerSec = 0;
  bot.defuseTimerSec = 0;
  bot.footstepDistAccum = 0;
  bot.muzzleFlashTimerSec = 0;
  bot.hitFlashTimerSec = 0;
  bot.deathAnimProgress = 0;
}

/**
 * Feeds an external `NoiseEvent` into a bot's auditory memory.
 */
export function notifyBotOfNoise(bot: BotAgent, noise: NoiseEvent): boolean {
  if (bot.state === 'Dead' || !bot.vitals.alive) return false;
  return processNoiseForListener(bot.position, bot.team, bot.id, noise, bot.heardNoise);
}

/**
 * Applies combat damage to a bot using the shared core `applyDamage` rules.
 * If killed, transitions immediately to `'Dead'`. If damaged while alive, alerts the bot toward the attacker.
 */
export function applyBotDamage(
  bot: BotAgent,
  attackerTeam: Team,
  rawDamage: number,
  zone: HitboxZone,
  attackerOrigin: Vec3,
  friendlyFire = false
): DamageResult {
  const result = applyDamage(bot.vitals, attackerTeam, rawDamage, zone, friendlyFire);
  if (!result.applied) return result;

  bot.hitFlashTimerSec = 0.16;

  if (result.killed) {
    bot.state = 'Dead';
    bot.velocity.x = 0;
    bot.velocity.y = 0;
    bot.velocity.z = 0;
    bot.speed = 0;
    bot.isCrouching = false;
    bot.targetId = null;
    bot.vision.hasTarget = false;
    bot.vision.visibleTargetId = null;
    bot.plantTimerSec = 0;
    bot.defuseTimerSec = 0;
    bot.path.length = 0;
    return result;
  }

  // Alert injured bot toward attacker direction so it fights back rather than ignoring flanking fire
  bot.heardNoise.active = true;
  bot.heardNoise.position.x = attackerOrigin.x;
  bot.heardNoise.position.y = attackerOrigin.y;
  bot.heardNoise.position.z = attackerOrigin.z;
  bot.heardNoise.kind = 'gunshot';
  bot.heardNoise.sourceId = 'attacker';
  bot.heardNoise.team = attackerTeam;
  bot.heardNoise.ageSec = 0;
  bot.heardNoise.priority = 4.0;

  if (bot.state !== 'Engage') {
    const dx = attackerOrigin.x - bot.position.x;
    const dz = attackerOrigin.z - bot.position.z;
    if (dx * dx + dz * dz > 1e-4) {
      bot.targetYaw = yawFromDirectionXZ(dx, dz);
    }
  }

  return result;
}

function rotateTowardYaw(currentYaw: number, desiredYaw: number, maxStepRad: number): number {
  const diff = normalizeAngleRad(desiredYaw - currentYaw);
  if (Math.abs(diff) <= maxStepRad) {
    return normalizeAngleRad(desiredYaw);
  }
  return normalizeAngleRad(currentYaw + Math.sign(diff) * maxStepRad);
}

function ensurePathToWaypoint(bot: BotAgent, goalId: string, graph: NavGraph): void {
  if (bot.pathGoalId === goalId && bot.path.length > 0 && bot.pathIndex < bot.path.length) {
    return;
  }
  const nearest = findNearestWaypoint(bot.position, graph);
  const newPath = findPath(nearest.id, goalId, graph);
  bot.path = newPath;
  bot.pathIndex = 0;
  bot.pathGoalId = goalId;

  // Skip the first waypoint if already standing right on it and there's a next one
  if (bot.path.length > 1) {
    const first = getWaypoint(bot.path[0], graph);
    if (first && distance3D(bot.position, first.position) < BOT_WAYPOINT_ARRIVAL_M) {
      bot.pathIndex = 1;
    }
  }
}

function moveBotAlongPoint(
  bot: BotAgent,
  dest: Vec3,
  maxSpeed: number,
  dt: number,
  faceMovement: boolean
): boolean {
  const dx = dest.x - bot.position.x;
  const dy = dest.y - bot.position.y;
  const dz = dest.z - bot.position.z;
  const dist3D = Math.hypot(dx, dy, dz);

  if (dist3D <= BOT_WAYPOINT_ARRIVAL_M * 0.5) {
    bot.velocity.x = 0;
    bot.velocity.y = 0;
    bot.velocity.z = 0;
    bot.speed = 0;
    return true;
  }

  const stepDist = Math.min(dist3D, maxSpeed * dt);
  const invDist = 1 / dist3D;
  const mx = dx * invDist * stepDist;
  const my = dy * invDist * stepDist;
  const mz = dz * invDist * stepDist;

  bot.position.x += mx;
  bot.position.y += my;
  bot.position.z += mz;

  bot.velocity.x = mx / dt;
  bot.velocity.y = my / dt;
  bot.velocity.z = mz / dt;
  bot.speed = Math.hypot(bot.velocity.x, bot.velocity.z);
  bot.footstepDistAccum += Math.hypot(mx, mz);

  if (faceMovement && dx * dx + dz * dz > 1e-4) {
    bot.targetYaw = yawFromDirectionXZ(dx, dz);
  }

  return dist3D - stepDist <= BOT_WAYPOINT_ARRIVAL_M;
}

function stepPathFollowing(bot: BotAgent, graph: NavGraph, speed: number, dt: number): boolean {
  if (bot.path.length === 0 || bot.pathIndex >= bot.path.length) {
    bot.velocity.x = 0;
    bot.velocity.y = 0;
    bot.velocity.z = 0;
    bot.speed = 0;
    return true;
  }

  const wp = getWaypoint(bot.path[bot.pathIndex], graph);
  if (!wp) {
    bot.pathIndex = bot.path.length;
    return true;
  }

  const arrived = moveBotAlongPoint(bot, wp.position, speed, dt, true);
  if (arrived) {
    bot.pathIndex += 1;
    if (bot.pathIndex >= bot.path.length) {
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;
      return true;
    }
  }
  return false;
}

function computeBotAimDirectionWithSpread(
  origin: Vec3,
  targetHead: Vec3,
  spreadRad: number,
  rng: () => number,
  outDir: Vec3
): void {
  // Aim toward upper chest / head (slightly below top of head for realistic body/head mix)
  const aimX = targetHead.x - origin.x;
  const aimY = targetHead.y - 0.14 - origin.y;
  const aimZ = targetHead.z - origin.z;
  const len = Math.hypot(aimX, aimY, aimZ);

  if (len < 1e-5) {
    outDir.x = 0;
    outDir.y = 0;
    outDir.z = -1;
    return;
  }

  const fx = aimX / len;
  const fy = aimY / len;
  const fz = aimZ / len;

  // Orthonormal right & up basis perpendicular to forward
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rLen = Math.hypot(rx, rz);
  if (rLen < 1e-5) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rLen;
    rz /= rLen;
  }
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;

  const angle = rng() * Math.PI * 2;
  const radius = Math.sqrt(rng()) * spreadRad;
  const offsetRight = Math.cos(angle) * radius;
  const offsetUp = Math.sin(angle) * radius;

  const dx = fx + rx * offsetRight + ux * offsetUp;
  const dy = fy + ry * offsetRight + uy * offsetUp;
  const dz = fz + rz * offsetRight + uz * offsetUp;
  const dLen = Math.hypot(dx, dy, dz) || 1;

  outDir.x = dx / dLen;
  outDir.y = dy / dLen;
  outDir.z = dz / dLen;
}

function getTargetPlantWaypointId(bot: BotAgent): string {
  return bot.targetSite === 'B' ? BOMBSITE_B_PLANT_WAYPOINT_ID : BOMBSITE_A_PLANT_WAYPOINT_ID;
}

function resolveArmedPostPlantWaypointId(
  bot: BotAgent,
  bombPosition: Vec3,
  graph: NavGraph
): string {
  const siteAWp = getWaypoint(BOMBSITE_A_PLANT_WAYPOINT_ID, graph);
  const siteBWp = getWaypoint(BOMBSITE_B_PLANT_WAYPOINT_ID, graph);
  if (siteAWp && siteBWp) {
    const distA = distance3D(bombPosition, siteAWp.position);
    const distB = distance3D(bombPosition, siteBWp.position);
    if (distB < distA) {
      return T_POSTPLANT_B_HOLD_WAYPOINT_IDS[
        bot.teamSlotIndex % T_POSTPLANT_B_HOLD_WAYPOINT_IDS.length
      ];
    }
    return T_POSTPLANT_HOLD_WAYPOINT_IDS[
      bot.teamSlotIndex % T_POSTPLANT_HOLD_WAYPOINT_IDS.length
    ];
  }
  return bot.postPlantWaypointId;
}

function selectTAdvanceGoalId(bot: BotAgent): string {
  if (bot.stagingWaypointId && !bot.reachedStaging) {
    return bot.stagingWaypointId;
  }
  if (bot.isBombCarrier) {
    return getTargetPlantWaypointId(bot);
  }
  if (bot.targetSite === 'B') {
    const escortBWaypoints = [
      'site_b_plat',
      'site_b_doors_inside',
      'site_b_back_east',
      'site_b_car',
    ];
    return escortBWaypoints[bot.teamSlotIndex % escortBWaypoints.length];
  }
  // Escorts fan out around Bombsite A (front, east, short entry, ramp)
  const escortAWaypoints = ['site_a_front', 'site_a_east', 'site_a_short_entry', 'a_ramp_top'];
  return escortAWaypoints[bot.teamSlotIndex % escortAWaypoints.length];
}

/**
 * Pure per-frame FSM tick for a single bot (zero Three.js / React dependencies).
 * Mutates `bot` and `out` in place.
 */
export function stepBotFSM(
  bot: BotAgent,
  ctx: BotStepContext,
  dt: number,
  out: BotStepOutput
): BotStepOutput {
  out.firedShot = false;
  out.shotTargetId = null;
  out.emittedFootstep = false;
  out.plantedBomb = false;
  out.defusedBomb = false;

  const graph = ctx.graph ?? DUST2_NAV_GRAPH;
  const rng = ctx.rng ?? Math.random;

  // Decay visual timers
  if (bot.muzzleFlashTimerSec > 0) {
    bot.muzzleFlashTimerSec = Math.max(0, bot.muzzleFlashTimerSec - dt);
  }
  if (bot.hitFlashTimerSec > 0) {
    bot.hitFlashTimerSec = Math.max(0, bot.hitFlashTimerSec - dt);
  }

  // 1. Dead state: advance collapse animation and stop all logic
  if (bot.state === 'Dead' || !bot.vitals.alive) {
    bot.state = 'Dead';
    bot.velocity.x = 0;
    bot.velocity.y = 0;
    bot.velocity.z = 0;
    bot.speed = 0;
    bot.isCrouching = false;
    bot.deathAnimProgress = Math.min(1, bot.deathAnimProgress + dt * 3.2);
    return out;
  }

  bot.animTimeSec += dt;

  // Decay heard noise memory
  if (bot.heardNoise.active) {
    bot.heardNoise.ageSec += dt;
    if (bot.heardNoise.ageSec > NOISE_MEMORY_SEC) {
      bot.heardNoise.active = false;
    }
  }

  // Decay reload / firing timers
  if (bot.reloadTimerSec > 0) {
    bot.reloadTimerSec -= dt;
    if (bot.reloadTimerSec <= 0) {
      bot.reloadTimerSec = 0;
      bot.ammoInMag = BOT_MAG_SIZE;
    }
  }
  if (bot.shotCooldownSec > 0) {
    bot.shotCooldownSec = Math.max(0, bot.shotCooldownSec - dt);
  }
  if (bot.burstPauseTimerSec > 0) {
    bot.burstPauseTimerSec = Math.max(0, bot.burstPauseTimerSec - dt);
  }

  // 2. FreezeTime / RoundEnd -> stay Idle
  if (ctx.matchPhase === 'FreezeTime' || ctx.matchPhase === 'RoundEnd' || ctx.matchPhase === 'Warmup') {
    bot.state = 'Idle';
    bot.velocity.x = 0;
    bot.velocity.y = 0;
    bot.velocity.z = 0;
    bot.speed = 0;
    bot.isCrouching = false;
    bot.plantTimerSec = 0;
    bot.defuseTimerSec = 0;
    return out;
  }

  // 3. Staggered Vision Perception (5–8 Hz per bot, never all on same frame)
  if (ctx.shouldRunVisionCheck) {
    evaluateVision(
      bot.position,
      bot.yaw,
      bot.team,
      bot.id,
      ctx.candidates,
      ctx.hasLineOfSight,
      bot.vision,
      ctx.visionConfig ?? DEFAULT_VISION_CONFIG
    );
  } else if (bot.vision.hasTarget && bot.vision.visibleTargetId) {
    // Keep tracked target position fresh between vision ticks if still alive
    let foundAlive = false;
    for (let i = 0; i < ctx.candidates.length; i++) {
      const c = ctx.candidates[i];
      if (c.id === bot.vision.visibleTargetId && c.alive) {
        bot.vision.visibleTargetPos.x = c.position.x;
        bot.vision.visibleTargetPos.y = c.position.y;
        bot.vision.visibleTargetPos.z = c.position.z;
        bot.vision.visibleTargetHeadPos.x = c.headPosition.x;
        bot.vision.visibleTargetHeadPos.y = c.headPosition.y;
        bot.vision.visibleTargetHeadPos.z = c.headPosition.z;
        bot.vision.distance = distance3D(bot.position, c.position);
        foundAlive = true;
        break;
      }
    }
    if (!foundAlive) {
      bot.vision.hasTarget = false;
      bot.vision.visibleTargetId = null;
      bot.vision.distance = Infinity;
    }
  }

  // 4. Target acquisition & reaction-time tracking
  if (bot.vision.hasTarget && bot.vision.visibleTargetId) {
    const isNewTarget = bot.targetId !== bot.vision.visibleTargetId || bot.state !== 'Engage';
    bot.targetId = bot.vision.visibleTargetId;
    bot.lastKnownTargetPos.x = bot.vision.visibleTargetPos.x;
    bot.lastKnownTargetPos.y = bot.vision.visibleTargetPos.y;
    bot.lastKnownTargetPos.z = bot.vision.visibleTargetPos.z;
    bot.lastKnownTargetHeadPos.x = bot.vision.visibleTargetHeadPos.x;
    bot.lastKnownTargetHeadPos.y = bot.vision.visibleTargetHeadPos.y;
    bot.lastKnownTargetHeadPos.z = bot.vision.visibleTargetHeadPos.z;
    bot.targetLostTimerSec = 0;

    if (isNewTarget) {
      // Enforce human-like reaction delay before first shot (0.35 - 0.55 s)
      bot.reactionTimerSec = bot.combatProfile.reactionTimeSec;
      bot.burstShotsRemaining = bot.combatProfile.burstShotsMax;
    }

    // Interrupt planting/defusing if an enemy enters clear line of sight
    bot.plantTimerSec = 0;
    bot.defuseTimerSec = 0;
    bot.state = 'Engage';
  } else if (bot.state === 'Engage') {
    bot.targetLostTimerSec += dt;
    if (bot.targetLostTimerSec > 1.35) {
      // Lost sight of target -> return to tactical state (or investigate last known pos)
      bot.targetId = null;
      bot.heardNoise.active = true;
      bot.heardNoise.position.x = bot.lastKnownTargetPos.x;
      bot.heardNoise.position.y = bot.lastKnownTargetPos.y;
      bot.heardNoise.position.z = bot.lastKnownTargetPos.z;
      bot.heardNoise.kind = 'footstep';
      bot.heardNoise.ageSec = 1.5;
      bot.heardNoise.priority = 1.4;
      bot.state = 'Idle';
    }
  }

  // 5. High-level tactical state transitions when not actively in Engage
  if (bot.state !== 'Engage') {
    if (bot.team === 'T') {
      if (ctx.bombState === 'Armed') {
        // Post-plant defense: dynamically defend whichever bombsite (A or B) has the armed C4
        const armedHoldId = resolveArmedPostPlantWaypointId(bot, ctx.bombPosition, graph);
        bot.postPlantWaypointId = armedHoldId;
        if (bot.state !== 'HoldAngle' && bot.state !== 'InvestigateNoise') {
          const holdWp = getWaypoint(armedHoldId, graph);
          if (holdWp && distance3D(bot.position, holdWp.position) <= BOT_WAYPOINT_ARRIVAL_M * 1.4) {
            bot.state = 'HoldAngle';
          } else {
            bot.state = 'Advance';
            ensurePathToWaypoint(bot, armedHoldId, graph);
          }
        } else if (bot.state === 'HoldAngle' && bot.heardNoise.active && bot.heardNoise.ageSec < 2.2) {
          bot.state = 'InvestigateNoise';
        }
      } else {
        // Pre-plant: advance to target site (A or B); bomb carrier plants at target site
        const plantWp = getWaypoint(getTargetPlantWaypointId(bot), graph);
        if (
          bot.isBombCarrier &&
          plantWp &&
          distance3D(bot.position, plantWp.position) <= BOT_PLANT_RANGE_M
        ) {
          bot.state = 'PlantBomb';
        } else if (bot.state === 'PlantBomb') {
          // Stay planting
        } else if (bot.state === 'Idle') {
          const goalId = selectTAdvanceGoalId(bot);
          const goalWp = getWaypoint(goalId, graph);
          if (goalWp && distance3D(bot.position, goalWp.position) <= BOT_WAYPOINT_ARRIVAL_M * 1.4) {
            if (bot.stagingWaypointId && !bot.reachedStaging && goalId === bot.stagingWaypointId) {
              bot.reachedStaging = true;
              bot.pathGoalId = null;
              const finalGoalId = selectTAdvanceGoalId(bot);
              bot.state = 'Advance';
              ensurePathToWaypoint(bot, finalGoalId, graph);
            } else {
              bot.state = bot.isBombCarrier ? 'PlantBomb' : 'HoldAngle';
            }
          } else {
            bot.state = 'Advance';
            ensurePathToWaypoint(bot, goalId, graph);
          }
        } else if (bot.state === 'HoldAngle' && bot.heardNoise.active && bot.heardNoise.ageSec < 2.0) {
          bot.state = 'InvestigateNoise';
        }
      }
    } else {
      // Counter-Terrorist (CT) tactical logic
      if (ctx.bombState === 'Armed') {
        const distToBomb = distance3D(bot.position, ctx.bombPosition);
        if (bot.state === 'DefuseBomb') {
          // Keep defusing if still in range
          if (distToBomb > BOT_DEFUSE_RANGE_M + 0.5) {
            bot.defuseTimerSec = 0;
            bot.state = 'RotateToBomb';
          }
        } else if (distToBomb <= BOT_DEFUSE_RANGE_M && !ctx.anotherCtDefusing) {
          bot.state = 'DefuseBomb';
          bot.defuseTimerSec = 0;
        } else if (bot.state !== 'RotateToBomb') {
          bot.state = 'RotateToBomb';
          const bombWp = findNearestWaypoint(ctx.bombPosition, graph);
          ensurePathToWaypoint(bot, bombWp.id, graph);
        }
      } else {
        // Bomb not planted yet: take assigned hold angle, react to noises
        if (bot.state === 'RotateToBomb' || bot.state === 'DefuseBomb') {
          bot.defuseTimerSec = 0;
          bot.state = 'Idle';
        }
        if (bot.state === 'Idle') {
          const holdWp = getWaypoint(bot.assignedHoldWaypointId, graph);
          if (holdWp && distance3D(bot.position, holdWp.position) <= BOT_WAYPOINT_ARRIVAL_M * 1.4) {
            bot.state = 'HoldAngle';
          } else {
            bot.state = 'Advance';
            ensurePathToWaypoint(bot, bot.assignedHoldWaypointId, graph);
          }
        } else if (
          (bot.state === 'HoldAngle' || bot.state === 'Advance') &&
          bot.heardNoise.active &&
          bot.heardNoise.ageSec < 2.5
        ) {
          bot.state = 'InvestigateNoise';
          const noiseWp = findNearestWaypoint(bot.heardNoise.position, graph);
          ensurePathToWaypoint(bot, noiseWp.id, graph);
        }
      }
    }
  }

  // 6. Execute current FSM state behavior
  bot.isCrouching = false;

  switch (bot.state as BotState) {
    case 'Idle': {
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;
      break;
    }

    case 'Advance': {
      const goalId =
        bot.team === 'T'
          ? ctx.bombState === 'Armed'
            ? bot.postPlantWaypointId
            : selectTAdvanceGoalId(bot)
          : bot.assignedHoldWaypointId;
      ensurePathToWaypoint(bot, goalId, graph);
      const reached = stepPathFollowing(bot, graph, BOT_MOVE_SPEED_MPS, dt);
      if (reached) {
        if (
          bot.team === 'T' &&
          ctx.bombState !== 'Armed' &&
          bot.stagingWaypointId &&
          !bot.reachedStaging &&
          goalId === bot.stagingWaypointId
        ) {
          bot.reachedStaging = true;
          bot.pathGoalId = null;
          const nextGoalId = selectTAdvanceGoalId(bot);
          ensurePathToWaypoint(bot, nextGoalId, graph);
        } else if (bot.team === 'T' && bot.isBombCarrier && ctx.bombState !== 'Armed') {
          bot.state = 'PlantBomb';
          bot.plantTimerSec = 0;
        } else {
          bot.state = 'HoldAngle';
        }
      }
      break;
    }

    case 'HoldAngle': {
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;

      const holdId = bot.team === 'T' ? bot.postPlantWaypointId : bot.assignedHoldWaypointId;
      const holdWp = getWaypoint(holdId, graph);
      const baseYaw = holdWp?.defaultLookYaw ?? bot.yaw;

      // Subtle tactical sector scan (+/- 0.35 rad)
      bot.holdLookTimerSec -= dt;
      if (bot.holdLookTimerSec <= 0) {
        bot.holdLookTimerSec = 2.0 + rng() * 1.6;
        bot.holdLookOffsetRad = (rng() - 0.5) * 0.7;
      }
      bot.targetYaw = normalizeAngleRad(baseYaw + bot.holdLookOffsetRad);
      break;
    }

    case 'InvestigateNoise': {
      if (!bot.heardNoise.active) {
        bot.state = 'Idle';
        break;
      }
      const dx = bot.heardNoise.position.x - bot.position.x;
      const dz = bot.heardNoise.position.z - bot.position.z;
      const horizDist = Math.hypot(dx, dz);

      // If noise is close, turn toward source and scan; otherwise route via navGraph
      if (horizDist <= 5.5) {
        bot.velocity.x = 0;
        bot.velocity.y = 0;
        bot.velocity.z = 0;
        bot.speed = 0;
        if (horizDist > 0.1) {
          bot.targetYaw = yawFromDirectionXZ(dx, dz);
        }
        if (bot.heardNoise.ageSec > 2.8) {
          bot.heardNoise.active = false;
          bot.state = 'Idle';
        }
      } else {
        const noiseWp = findNearestWaypoint(bot.heardNoise.position, graph);
        ensurePathToWaypoint(bot, noiseWp.id, graph);
        const arrived = stepPathFollowing(bot, graph, BOT_MOVE_SPEED_MPS * 0.88, dt);
        if (arrived || bot.heardNoise.ageSec > NOISE_MEMORY_SEC - 0.2) {
          bot.heardNoise.active = false;
          bot.state = 'Idle';
        }
      }
      break;
    }

    case 'Engage': {
      const dx = bot.lastKnownTargetPos.x - bot.position.x;
      const dz = bot.lastKnownTargetPos.z - bot.position.z;
      if (dx * dx + dz * dz > 1e-4) {
        bot.targetYaw = yawFromDirectionXZ(dx, dz);
      }

      // Controlled combat posture: pause to fire accurately, slight crouch when stationary
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;

      // Reaction delay before first shot (0.35 - 0.55 s)
      if (bot.reactionTimerSec > 0) {
        bot.reactionTimerSec = Math.max(0, bot.reactionTimerSec - dt);
        break;
      }

      // Fire controlled bursts only when target is currently visible and roughly facing it
      const yawErr = Math.abs(normalizeAngleRad(bot.targetYaw - bot.yaw));
      if (
        bot.vision.hasTarget &&
        bot.reloadTimerSec <= 0 &&
        bot.burstPauseTimerSec <= 0 &&
        bot.shotCooldownSec <= 0 &&
        yawErr < 0.45
      ) {
        if (bot.ammoInMag <= 0) {
          bot.reloadTimerSec = BOT_RELOAD_DURATION_SEC;
          break;
        }

        const originX = bot.position.x - Math.sin(bot.yaw) * 0.35;
        const originY = bot.position.y + 1.42;
        const originZ = bot.position.z - Math.cos(bot.yaw) * 0.35;

        out.shotOrigin.x = originX;
        out.shotOrigin.y = originY;
        out.shotOrigin.z = originZ;

        const spread =
          bot.combatProfile.baseSpreadRad +
          (bot.speed > 0.2 ? bot.combatProfile.moveSpreadBonusRad : 0);

        computeBotAimDirectionWithSpread(
          out.shotOrigin,
          bot.lastKnownTargetHeadPos,
          spread,
          rng,
          out.shotDir
        );

        out.firedShot = true;
        out.shotTargetId = bot.targetId;
        bot.ammoInMag -= 1;
        bot.muzzleFlashTimerSec = 0.048;
        bot.shotCooldownSec = bot.combatProfile.shotIntervalSec;
        bot.burstShotsRemaining -= 1;

        if (bot.burstShotsRemaining <= 0) {
          bot.burstShotsRemaining = bot.combatProfile.burstShotsMax;
          bot.burstPauseTimerSec = bot.combatProfile.burstPauseSec;
        }
        if (bot.ammoInMag <= 0) {
          bot.reloadTimerSec = BOT_RELOAD_DURATION_SEC;
        }
      }
      break;
    }

    case 'PlantBomb': {
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;
      bot.isCrouching = true;

      if (ctx.bombState === 'Armed') {
        bot.plantTimerSec = 0;
        bot.state = 'Advance';
        ensurePathToWaypoint(bot, bot.postPlantWaypointId, graph);
        break;
      }

      bot.plantTimerSec += dt;
      if (bot.plantTimerSec >= BOT_PLANT_DURATION_SEC) {
        bot.plantTimerSec = 0;
        out.plantedBomb = true;
        out.plantPosition.x = bot.position.x;
        out.plantPosition.y = bot.position.y;
        out.plantPosition.z = bot.position.z;
        bot.state = 'Advance';
        ensurePathToWaypoint(bot, bot.postPlantWaypointId, graph);
      }
      break;
    }

    case 'RotateToBomb': {
      if (ctx.bombState !== 'Armed') {
        bot.state = 'Idle';
        break;
      }

      const distToBomb = distance3D(bot.position, ctx.bombPosition);
      if (distToBomb <= BOT_DEFUSE_RANGE_M) {
        bot.velocity.x = 0;
        bot.velocity.y = 0;
        bot.velocity.z = 0;
        bot.speed = 0;
        if (!ctx.anotherCtDefusing) {
          bot.state = 'DefuseBomb';
          bot.defuseTimerSec = 0;
        } else {
          bot.state = 'HoldAngle';
        }
        break;
      }

      const bombWp = findNearestWaypoint(ctx.bombPosition, graph);
      ensurePathToWaypoint(bot, bombWp.id, graph);
      const reachedWp = stepPathFollowing(bot, graph, BOT_MOVE_SPEED_MPS * 1.05, dt);
      if (reachedWp) {
        // Walk final short distance directly to exact C4 position
        moveBotAlongPoint(bot, ctx.bombPosition, BOT_MOVE_SPEED_MPS, dt, true);
      }
      break;
    }

    case 'DefuseBomb': {
      bot.velocity.x = 0;
      bot.velocity.y = 0;
      bot.velocity.z = 0;
      bot.speed = 0;
      bot.isCrouching = true;

      if (ctx.bombState !== 'Armed') {
        bot.defuseTimerSec = 0;
        bot.state = 'Idle';
        break;
      }

      // Face the bomb while crouching & defusing
      const dx = ctx.bombPosition.x - bot.position.x;
      const dz = ctx.bombPosition.z - bot.position.z;
      if (dx * dx + dz * dz > 1e-4) {
        bot.targetYaw = yawFromDirectionXZ(dx, dz);
      }

      bot.defuseTimerSec += dt;
      if (bot.defuseTimerSec >= BOT_DEFUSE_DURATION_SEC) {
        bot.defuseTimerSec = 0;
        out.defusedBomb = true;
        bot.state = 'Idle';
      }
      break;
    }
  }

  // Smooth human yaw turn rate
  bot.yaw = rotateTowardYaw(bot.yaw, bot.targetYaw, BOT_TURN_SPEED_RAD_PS * dt);

  // Footstep event emission when running
  if (bot.footstepDistAccum >= BOT_FOOTSTEP_STRIDE_M) {
    bot.footstepDistAccum -= BOT_FOOTSTEP_STRIDE_M;
    out.emittedFootstep = true;
  }

  return out;
}
