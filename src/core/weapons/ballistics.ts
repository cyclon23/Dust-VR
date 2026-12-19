import type { HitboxZone, SurfaceType, Team, Vec3, WeaponId } from '@core/types';
import {
  raycastBlocks,
  raycastWorldBoxes,
  type ColliderBox,
  type WorldRaycastHit,
} from '@world/map/dust2Layout';
import { computeZoneDamage, getWeaponDefinition } from './weaponCatalog';

export type HitboxShape =
  | { kind: 'sphere'; center: Vec3; radius: number }
  | { kind: 'box'; center: Vec3; halfExtents: Vec3 };

export interface TargetHitbox {
  zone: HitboxZone;
  shape: HitboxShape;
}

export interface TargetHitInfo {
  targetId: string;
  zone: HitboxZone;
  distance: number;
  point: Vec3;
  normal: Vec3;
  damage: number;
  isHeadshot: boolean;
  weaponId: WeaponId;
  attackerId: string;
  attackerTeam: Team;
}

/**
 * Clean target contract shared by Stage 2 reactive calibration targets
 * and Stage 4 articulated bot hitboxes (head/torso/legs attached to bones).
 */
export interface ShootableTarget {
  id: string;
  team?: Team;
  active: boolean;
  hitboxes: readonly TargetHitbox[];
  onHit?: (hit: TargetHitInfo) => void;
}

export interface TargetRegistry {
  register(target: ShootableTarget): () => void;
  unregister(targetId: string): void;
  getTargets(): readonly ShootableTarget[];
  clear(): void;
}

export interface TargetRaycastHit {
  target: ShootableTarget;
  zone: HitboxZone;
  distance: number;
  point: Vec3;
  normal: Vec3;
}

export type ShotBallisticsResult =
  | {
      kind: 'target';
      barrelClipped: false;
      distance: number;
      point: Vec3;
      normal: Vec3;
      target: ShootableTarget;
      hitInfo: TargetHitInfo;
    }
  | {
      kind: 'world';
      barrelClipped: boolean;
      distance: number;
      point: Vec3;
      normal: Vec3;
      surface: SurfaceType;
      blockId: string;
    }
  | {
      kind: 'miss';
      barrelClipped: false;
      distance: number;
      point: Vec3;
    };

export interface ShotBallisticsParams {
  weaponId: WeaponId;
  breechPos: Vec3;
  muzzlePos: Vec3;
  aimDir: Vec3;
  attackerId: string;
  attackerTeam: Team;
  worldBoxes?: readonly ColliderBox[];
  targets?: readonly ShootableTarget[];
  friendlyFire?: boolean;
}

/**
 * Creates a lightweight in-memory TargetRegistry (no React state).
 */
export function createTargetRegistry(): TargetRegistry {
  const targets: ShootableTarget[] = [];
  const indexById = new Map<string, number>();

  const unregister = (targetId: string) => {
    const idx = indexById.get(targetId);
    if (idx === undefined) return;

    const lastIdx = targets.length - 1;
    if (idx !== lastIdx) {
      const moved = targets[lastIdx];
      targets[idx] = moved;
      indexById.set(moved.id, idx);
    }
    targets.pop();
    indexById.delete(targetId);
  };

  const register = (target: ShootableTarget) => {
    if (indexById.has(target.id)) {
      unregister(target.id);
    }
    indexById.set(target.id, targets.length);
    targets.push(target);
    return () => unregister(target.id);
  };

  return {
    register,
    unregister,
    getTargets: () => targets,
    clear: () => {
      targets.length = 0;
      indexById.clear();
    },
  };
}

/**
 * Ray-sphere intersection returning hit distance in [0, maxDistance] or null.
 */
export function raycastSphere(
  origin: Vec3,
  unitDir: Vec3,
  maxDistance: number,
  center: Vec3,
  radius: number
): number | null {
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;

  const b = ocX * unitDir.x + ocY * unitDir.y + ocZ * unitDir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;

  // Origin already inside sphere
  if (c <= 0) return 0;

  const disc = b * b - c;
  if (disc < 0) return null;

  const t = -b - Math.sqrt(disc);
  if (t >= 0 && t <= maxDistance) {
    return t;
  }
  return null;
}

/**
 * Ray-AABB intersection returning hit distance in [0, maxDistance] and writing hit normal.
 */
export function raycastBox(
  origin: Vec3,
  unitDir: Vec3,
  maxDistance: number,
  center: Vec3,
  halfExtents: Vec3,
  outNormal: Vec3
): number | null {
  const minX = center.x - halfExtents.x;
  const maxX = center.x + halfExtents.x;
  const minY = center.y - halfExtents.y;
  const maxY = center.y + halfExtents.y;
  const minZ = center.z - halfExtents.z;
  const maxZ = center.z + halfExtents.z;

  let tmin = -Infinity;
  let tmax = Infinity;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  // X slab
  if (Math.abs(unitDir.x) <= 1e-8) {
    if (origin.x < minX || origin.x > maxX) return null;
  } else {
    const inv = 1 / unitDir.x;
    const t1 = (minX - origin.x) * inv;
    const t2 = (maxX - origin.x) * inv;
    const tNear = t1 < t2 ? t1 : t2;
    const tFar = t1 < t2 ? t2 : t1;
    if (tNear > tmin) {
      tmin = tNear;
      nx = unitDir.x > 0 ? -1 : 1;
      ny = 0;
      nz = 0;
    }
    if (tFar < tmax) tmax = tFar;
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(unitDir.y) <= 1e-8) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    const inv = 1 / unitDir.y;
    const t1 = (minY - origin.y) * inv;
    const t2 = (maxY - origin.y) * inv;
    const tNear = t1 < t2 ? t1 : t2;
    const tFar = t1 < t2 ? t2 : t1;
    if (tNear > tmin) {
      tmin = tNear;
      nx = 0;
      ny = unitDir.y > 0 ? -1 : 1;
      nz = 0;
    }
    if (tFar < tmax) tmax = tFar;
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(unitDir.z) <= 1e-8) {
    if (origin.z < minZ || origin.z > maxZ) return null;
  } else {
    const inv = 1 / unitDir.z;
    const t1 = (minZ - origin.z) * inv;
    const t2 = (maxZ - origin.z) * inv;
    const tNear = t1 < t2 ? t1 : t2;
    const tFar = t1 < t2 ? t2 : t1;
    if (tNear > tmin) {
      tmin = tNear;
      nx = 0;
      ny = 0;
      nz = unitDir.z > 0 ? -1 : 1;
    }
    if (tFar < tmax) tmax = tFar;
    if (tmin > tmax) return null;
  }

  if (tmax < 0) return null;
  const hitT = tmin >= 0 ? tmin : 0;
  if (hitT > maxDistance) return null;

  outNormal.x = nx;
  outNormal.y = ny;
  outNormal.z = nz;
  return hitT;
}

const _boxNormal: Vec3 = { x: 0, y: 0, z: 0 };
const _unitDir: Vec3 = { x: 0, y: 0, z: -1 };

/**
 * Raycasts against all active dynamic ShootableTargets (reactive targets & Stage 4 bots).
 */
export function raycastTargets(
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
  targets: readonly ShootableTarget[],
  ignoreTeam?: Team
): TargetRaycastHit | null {
  const dirLen = Math.hypot(direction.x, direction.y, direction.z);
  if (dirLen < 1e-8 || maxDistance <= 0) return null;

  _unitDir.x = direction.x / dirLen;
  _unitDir.y = direction.y / dirLen;
  _unitDir.z = direction.z / dirLen;

  let bestDist = maxDistance;
  let bestTarget: ShootableTarget | null = null;
  let bestZone: HitboxZone = 'torso';
  let bestNx = 0;
  let bestNy = 0;
  let bestNz = 1;

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target.active) continue;
    if (ignoreTeam !== undefined && target.team !== undefined && target.team === ignoreTeam) {
      continue;
    }

    const hitboxes = target.hitboxes;
    for (let j = 0; j < hitboxes.length; j++) {
      const hb = hitboxes[j];
      const shape = hb.shape;

      if (shape.kind === 'sphere') {
        const t = raycastSphere(origin, _unitDir, bestDist, shape.center, shape.radius);
        if (t !== null && t < bestDist) {
          bestDist = t;
          bestTarget = target;
          bestZone = hb.zone;
          const hx = origin.x + _unitDir.x * t - shape.center.x;
          const hy = origin.y + _unitDir.y * t - shape.center.y;
          const hz = origin.z + _unitDir.z * t - shape.center.z;
          const nLen = Math.hypot(hx, hy, hz);
          if (nLen > 1e-6) {
            bestNx = hx / nLen;
            bestNy = hy / nLen;
            bestNz = hz / nLen;
          } else {
            bestNx = -_unitDir.x;
            bestNy = -_unitDir.y;
            bestNz = -_unitDir.z;
          }
        }
      } else {
        const t = raycastBox(origin, _unitDir, bestDist, shape.center, shape.halfExtents, _boxNormal);
        if (t !== null && t < bestDist) {
          bestDist = t;
          bestTarget = target;
          bestZone = hb.zone;
          bestNx = _boxNormal.x;
          bestNy = _boxNormal.y;
          bestNz = _boxNormal.z;
        }
      }
    }
  }

  if (!bestTarget) return null;

  return {
    target: bestTarget,
    zone: bestZone,
    distance: bestDist,
    point: {
      x: origin.x + _unitDir.x * bestDist,
      y: origin.y + _unitDir.y * bestDist,
      z: origin.z + _unitDir.z * bestDist,
    },
    normal: { x: bestNx, y: bestNy, z: bestNz },
  };
}

/**
 * Anti-barrel-clipping check:
 * Raycasts from the weapon breech/receiver along `aimDir` up to `barrelLengthM`.
 * If the barrel intersects a world wall/cover box, returns that wall hit so shots
 * cannot pass through walls when poking a weapon barrel into geometry.
 */
export function checkBarrelClipping(
  breechPos: Vec3,
  aimDir: Vec3,
  barrelLengthM: number,
  worldBoxes: readonly ColliderBox[] = raycastBlocks
): WorldRaycastHit | null {
  if (barrelLengthM <= 0) return null;
  return raycastWorldBoxes(breechPos, aimDir, barrelLengthM, worldBoxes);
}

/**
 * Full ballistic shot resolution:
 * 1. Anti-barrel-clipping check from breech along barrelLengthM.
 * 2. Combined raycast from muzzle against world ColliderBoxes and dynamic ShootableTargets.
 * 3. Nearest impact wins (respecting friendlyFire = false by default).
 */
export function resolveShotBallistics(params: ShotBallisticsParams): ShotBallisticsResult {
  const def = getWeaponDefinition(params.weaponId);
  const boxes = params.worldBoxes ?? raycastBlocks;
  const targets = params.targets ?? [];
  const friendlyFire = params.friendlyFire ?? false;

  const dirLen = Math.hypot(params.aimDir.x, params.aimDir.y, params.aimDir.z);
  const dx = dirLen > 1e-8 ? params.aimDir.x / dirLen : 0;
  const dy = dirLen > 1e-8 ? params.aimDir.y / dirLen : 0;
  const dz = dirLen > 1e-8 ? params.aimDir.z / dirLen : -1;
  const normDir: Vec3 = { x: dx, y: dy, z: dz };

  // 1. Anti-barrel clipping check (never shoot through walls!)
  const clipHit = checkBarrelClipping(params.breechPos, normDir, def.barrelLengthM, boxes);
  if (clipHit) {
    return {
      kind: 'world',
      barrelClipped: true,
      distance: clipHit.distance,
      point: clipHit.point,
      normal: clipHit.normal,
      surface: clipHit.surface,
      blockId: clipHit.blockId,
    };
  }

  // 2. Trace against world geometry from muzzle
  const maxRange = def.rangeM;
  const worldHit = raycastWorldBoxes(params.muzzlePos, normDir, maxRange, boxes);
  const targetMaxDist = worldHit ? worldHit.distance : maxRange;

  // 3. Trace against registered dynamic targets (dianas / Stage 4 bots) up to world wall distance
  const ignoreTeam = friendlyFire ? undefined : params.attackerTeam;
  const targetHit = raycastTargets(params.muzzlePos, normDir, targetMaxDist, targets, ignoreTeam);

  if (targetHit) {
    const damage = computeZoneDamage(params.weaponId, targetHit.zone);
    const isHeadshot = targetHit.zone === 'head';
    const hitInfo: TargetHitInfo = {
      targetId: targetHit.target.id,
      zone: targetHit.zone,
      distance: targetHit.distance,
      point: targetHit.point,
      normal: targetHit.normal,
      damage,
      isHeadshot,
      weaponId: params.weaponId,
      attackerId: params.attackerId,
      attackerTeam: params.attackerTeam,
    };

    return {
      kind: 'target',
      barrelClipped: false,
      distance: targetHit.distance,
      point: targetHit.point,
      normal: targetHit.normal,
      target: targetHit.target,
      hitInfo,
    };
  }

  if (worldHit) {
    return {
      kind: 'world',
      barrelClipped: false,
      distance: worldHit.distance,
      point: worldHit.point,
      normal: worldHit.normal,
      surface: worldHit.surface,
      blockId: worldHit.blockId,
    };
  }

  return {
    kind: 'miss',
    barrelClipped: false,
    distance: maxRange,
    point: {
      x: params.muzzlePos.x + dx * maxRange,
      y: params.muzzlePos.y + dy * maxRange,
      z: params.muzzlePos.z + dz * maxRange,
    },
  };
}
