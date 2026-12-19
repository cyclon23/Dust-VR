import type { NoiseEvent, Team, Vec3 } from '@core/types';

export const DEFAULT_VISION_FOV_DEG = 100;
export const DEFAULT_VISION_RANGE_M = 38;
export const DEFAULT_VISION_EYE_HEIGHT_M = 1.56;
export const DEFAULT_VISION_HZ = 6; // 5–8 Hz staggered per bot
export const NOISE_MEMORY_SEC = 4.5;

export type LineOfSightFn = (from: Vec3, to: Vec3) => boolean;

export interface PerceivedEntity {
  id: string;
  team: Team;
  position: Vec3;
  headPosition: Vec3;
  alive: boolean;
}

export interface VisionConfig {
  fovDeg: number;
  maxRangeM: number;
  eyeHeightM: number;
}

export interface VisionResult {
  visibleTargetId: string | null;
  visibleTargetPos: Vec3;
  visibleTargetHeadPos: Vec3;
  distance: number;
  hasTarget: boolean;
}

export interface HeardNoise {
  active: boolean;
  position: Vec3;
  kind: NoiseEvent['kind'];
  sourceId: string;
  team: Team;
  ageSec: number;
  priority: number;
}

export const DEFAULT_VISION_CONFIG: Readonly<VisionConfig> = {
  fovDeg: DEFAULT_VISION_FOV_DEG,
  maxRangeM: DEFAULT_VISION_RANGE_M,
  eyeHeightM: DEFAULT_VISION_EYE_HEIGHT_M,
};

export function createVisionResult(): VisionResult {
  return {
    visibleTargetId: null,
    visibleTargetPos: { x: 0, y: 0, z: 0 },
    visibleTargetHeadPos: { x: 0, y: 0, z: 0 },
    distance: Infinity,
    hasTarget: false,
  };
}

export function createEmptyHeardNoise(): HeardNoise {
  return {
    active: false,
    position: { x: 0, y: 0, z: 0 },
    kind: 'footstep',
    sourceId: '',
    team: 'T',
    ageSec: Infinity,
    priority: 0,
  };
}

/**
 * Computes unit horizontal forward vector from Three.js Y-rotation yaw.
 * Convention: yaw = 0 faces -Z, yaw = -PI/2 faces +X.
 */
export function forwardXZFromYaw(yawRad: number): { x: number; z: number } {
  return {
    x: -Math.sin(yawRad),
    z: -Math.cos(yawRad),
  };
}

/**
 * Computes Three.js Y-rotation yaw facing horizontal direction (dx, dz).
 */
export function yawFromDirectionXZ(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/**
 * Normalizes an angle in radians to [-PI, PI].
 */
export function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Checks whether `targetPos` lies within the observer's horizontal vision cone and max range.
 */
export function isPointInVisionCone(
  observerPos: Vec3,
  observerYaw: number,
  targetPos: Vec3,
  fovDeg: number = DEFAULT_VISION_FOV_DEG,
  maxRangeM: number = DEFAULT_VISION_RANGE_M
): boolean {
  const dx = targetPos.x - observerPos.x;
  const dy = targetPos.y - observerPos.y;
  const dz = targetPos.z - observerPos.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq > maxRangeM * maxRangeM) return false;

  const horizDistSq = dx * dx + dz * dz;
  if (horizDistSq < 1e-6) return true; // Directly on top/close enough to spot

  const horizDist = Math.sqrt(horizDistSq);
  const fwdX = -Math.sin(observerYaw);
  const fwdZ = -Math.cos(observerYaw);
  const dot = (dx * fwdX + dz * fwdZ) / horizDist;

  const halfFovCos = Math.cos((fovDeg * 0.5 * Math.PI) / 180);
  return dot >= halfFovCos;
}

const _eyePosScratch: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Evaluates visual perception for a bot against all candidate combatants.
 * - Filters to alive enemies within FOV cone & max range.
 * - Prioritizes the closest enemy that passes `hasLineOfSight(eyePos, targetHeadPos)`.
 * - Mutates `out` in-place (zero heap allocations in runtime loop).
 */
export function evaluateVision(
  observerPos: Vec3,
  observerYaw: number,
  observerTeam: Team,
  observerId: string,
  candidates: readonly PerceivedEntity[],
  hasLineOfSight: LineOfSightFn,
  out: VisionResult,
  config: VisionConfig = DEFAULT_VISION_CONFIG
): VisionResult {
  out.visibleTargetId = null;
  out.distance = Infinity;
  out.hasTarget = false;

  _eyePosScratch.x = observerPos.x;
  _eyePosScratch.y = observerPos.y + config.eyeHeightM;
  _eyePosScratch.z = observerPos.z;

  const maxRangeSq = config.maxRangeM * config.maxRangeM;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    if (!cand.alive) continue;
    if (cand.id === observerId) continue;
    if (cand.team === observerTeam) continue;

    const dx = cand.headPosition.x - _eyePosScratch.x;
    const dy = cand.headPosition.y - _eyePosScratch.y;
    const dz = cand.headPosition.z - _eyePosScratch.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxRangeSq) continue;

    const dist = Math.sqrt(distSq);
    // Skip farther enemies if we already confirmed a nearer visible enemy
    if (dist >= out.distance) continue;

    if (!isPointInVisionCone(_eyePosScratch, observerYaw, cand.headPosition, config.fovDeg, config.maxRangeM)) {
      continue;
    }

    if (hasLineOfSight(_eyePosScratch, cand.headPosition)) {
      out.visibleTargetId = cand.id;
      out.visibleTargetPos.x = cand.position.x;
      out.visibleTargetPos.y = cand.position.y;
      out.visibleTargetPos.z = cand.position.z;
      out.visibleTargetHeadPos.x = cand.headPosition.x;
      out.visibleTargetHeadPos.y = cand.headPosition.y;
      out.visibleTargetHeadPos.z = cand.headPosition.z;
      out.distance = dist;
      out.hasTarget = true;
    }
  }

  return out;
}

/**
 * Evaluates whether a bot hears a `NoiseEvent`.
 * Stealth-friendly: silent footsteps (radius <= 0 or omitted) never trigger alerts.
 */
export function canHearNoise(
  listenerPos: Vec3,
  listenerTeam: Team,
  listenerId: string,
  noise: NoiseEvent
): boolean {
  if (noise.radius <= 0) return false;
  if (noise.sourceId === listenerId) return false;

  // Ignore friendly noises (allies' footsteps/shots) except bomb beeps for CTs
  if (noise.team === listenerTeam) {
    return false;
  }

  const dx = noise.position.x - listenerPos.x;
  const dy = noise.position.y - listenerPos.y;
  const dz = noise.position.z - listenerPos.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  return distSq <= noise.radius * noise.radius;
}

/**
 * Computes tactical urgency score for an audible noise event (gunshots > bomb_beep > reload > footstep).
 */
export function computeNoisePriority(noise: NoiseEvent, listenerPos: Vec3): number {
  const dist = Math.hypot(
    noise.position.x - listenerPos.x,
    noise.position.y - listenerPos.y,
    noise.position.z - listenerPos.z
  );
  const proximityFactor = Math.max(0.1, 1 - dist / Math.max(1, noise.radius));

  let baseWeight = 1.0;
  switch (noise.kind) {
    case 'gunshot':
      baseWeight = 3.0;
      break;
    case 'bomb_beep':
      baseWeight = 2.4;
      break;
    case 'reload':
      baseWeight = 1.6;
      break;
    case 'footstep':
    default:
      baseWeight = 1.2;
      break;
  }

  return baseWeight * proximityFactor;
}

/**
 * Records an incoming `NoiseEvent` into a bot's `HeardNoise` memory if audible and higher priority
 * (or if previous memory expired/is older).
 */
export function processNoiseForListener(
  listenerPos: Vec3,
  listenerTeam: Team,
  listenerId: string,
  noise: NoiseEvent,
  memory: HeardNoise
): boolean {
  if (!canHearNoise(listenerPos, listenerTeam, listenerId, noise)) {
    return false;
  }

  const priority = computeNoisePriority(noise, listenerPos);
  const decayedPrevPriority = memory.active
    ? memory.priority * Math.max(0, 1 - memory.ageSec / NOISE_MEMORY_SEC)
    : 0;

  if (!memory.active || priority >= decayedPrevPriority * 0.85) {
    memory.active = true;
    memory.position.x = noise.position.x;
    memory.position.y = noise.position.y;
    memory.position.z = noise.position.z;
    memory.kind = noise.kind;
    memory.sourceId = noise.sourceId;
    memory.team = noise.team;
    memory.ageSec = 0;
    memory.priority = priority;
    return true;
  }

  return false;
}

/**
 * Staggered time-slicing scheduler for bot vision raycasts (5–8 Hz per bot).
 * Guarantees:
 * 1. Each bot updates vision at `updateHz` (default 6 Hz -> ~0.167s per bot).
 * 2. Bots are phase-offset across the interval (`i / botCount`).
 * 3. Hard per-frame budget (`maxChecksPerFrame = 1`) ensures NEVER all bots run
 *    raycasts on the same frame even after a lag spike.
 */
export class StaggeredVisionScheduler {
  private readonly intervalSec: number;
  private readonly maxChecksPerFrame: number;
  private timers: number[] = [];
  private checksThisFrame = 0;
  private roundRobinStart = 0;

  constructor(botCount: number, updateHz: number = DEFAULT_VISION_HZ, maxChecksPerFrame = 1) {
    const clampedHz = Math.min(8, Math.max(5, updateHz));
    this.intervalSec = 1 / clampedHz;
    this.maxChecksPerFrame = Math.max(1, maxChecksPerFrame);
    this.reset(botCount);
  }

  getIntervalSec(): number {
    return this.intervalSec;
  }

  reset(botCount: number): void {
    const count = Math.max(0, botCount);
    this.timers = new Array<number>(count);
    for (let i = 0; i < count; i++) {
      // Stagger initial timers uniformly across the interval so bots fire on different frames
      this.timers[i] = (i / Math.max(1, count)) * this.intervalSec;
    }
    this.checksThisFrame = 0;
    this.roundRobinStart = 0;
  }

  /**
   * Call once at the start of each frame before querying `shouldCheckVision`.
   */
  beginFrame(dt: number): void {
    this.checksThisFrame = 0;
    const count = this.timers.length;
    if (count > 0) {
      this.roundRobinStart = (this.roundRobinStart + 1) % count;
    }
    for (let i = 0; i < count; i++) {
      this.timers[i] += dt;
    }
  }

  /**
   * Returns true if `botIndex` is due for a vision raycast on the current frame.
   * Respects `maxChecksPerFrame` so multiple bots never spike a single frame.
   */
  shouldCheckVision(botIndex: number): boolean {
    if (botIndex < 0 || botIndex >= this.timers.length) return false;
    if (this.checksThisFrame >= this.maxChecksPerFrame) return false;

    if (this.timers[botIndex] >= this.intervalSec) {
      // Reset remainder smoothly without accumulating burst debt
      this.timers[botIndex] = Math.min(this.intervalSec * 0.25, this.timers[botIndex] - this.intervalSec);
      this.checksThisFrame += 1;
      return true;
    }

    return false;
  }
}
