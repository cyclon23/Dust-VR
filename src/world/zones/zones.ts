import type { SurfaceType, Team, Vec3, ZoneId } from '@core/types';
import { colliderBoxes, type ColliderBox } from '@world/map/dust2Layout';

export interface ZoneBox {
  id: ZoneId;
  name: string;
  min: Vec3;
  max: Vec3;
  priority: number;
}

export interface SpawnSlot {
  id: string;
  team: Team;
  position: Vec3;
  yaw: number; // Radians; 0 faces -Z, -PI/2 faces +X
}

/**
 * Logical Dust 2 callout and gameplay trigger zones (1 unit = 1 meter).
 * Higher `priority` wins if two zone AABBs share a border.
 */
export const DUST2_ZONES: readonly ZoneBox[] = [
  {
    id: 'BombsiteA',
    name: 'Bombsite A',
    min: { x: 13.0, y: -0.5, z: -34.0 },
    max: { x: 27.0, y: 5.0, z: -20.0 },
    priority: 10,
  },
  {
    id: 'BombsiteB',
    name: 'Bombsite B',
    min: { x: -36.0, y: -0.5, z: -34.5 },
    max: { x: -17.4, y: 5.0, z: -17.2 },
    priority: 10,
  },
  {
    id: 'Pit',
    name: 'Pit',
    min: { x: 22.0, y: -2.0, z: -4.0 },
    max: { x: 32.0, y: 4.5, z: 8.2 },
    priority: 9,
  },
  {
    id: 'UpperTunnels',
    name: 'Upper Tunnels',
    min: { x: -36.0, y: -0.5, z: -17.2 },
    max: { x: -24.0, y: 4.6, z: 12.0 },
    priority: 9,
  },
  {
    id: 'LowerTunnels',
    name: 'Lower Tunnels',
    min: { x: -24.0, y: -0.5, z: -9.5 },
    max: { x: -17.0, y: 4.6, z: -4.4 },
    priority: 9,
  },
  {
    id: 'CTSpawn',
    name: 'CT Spawn',
    min: { x: -8.0, y: -0.5, z: -34.5 },
    max: { x: 13.0, y: 5.0, z: -23.0 },
    priority: 8,
  },
  {
    id: 'ShortA',
    name: 'Short A',
    min: { x: -6.0, y: -0.5, z: -23.2 },
    max: { x: 13.0, y: 5.0, z: -17.5 },
    priority: 8,
  },
  {
    id: 'Mid',
    name: 'Mid',
    min: { x: -17.0, y: -0.5, z: -13.0 },
    max: { x: 2.0, y: 5.0, z: 17.5 },
    priority: 8,
  },
  {
    id: 'CTMid',
    name: 'CT Mid',
    min: { x: -17.4, y: -0.5, z: -34.5 },
    max: { x: -5.5, y: 5.0, z: -13.0 },
    priority: 7,
  },
  {
    id: 'TSpawn',
    name: 'T Spawn',
    min: { x: -36.0, y: -0.5, z: 12.0 },
    max: { x: 14.0, y: 5.0, z: 27.0 },
    priority: 7,
  },
  {
    id: 'LongA',
    name: 'Long A',
    min: { x: 11.5, y: -1.0, z: -20.0 },
    max: { x: 27.0, y: 5.0, z: 14.9 },
    priority: 5,
  },
];

/**
 * 5 Terrorist spawn slots in T Spawn facing North-East toward Long Doors & Mid.
 */
export const T_SPAWN_SLOTS: readonly SpawnSlot[] = [
  { id: 't-spawn-0', team: 'T', position: { x: 0.0, y: 0, z: 21.0 }, yaw: -0.45 },
  { id: 't-spawn-1', team: 'T', position: { x: -2.5, y: 0, z: 22.0 }, yaw: -0.35 },
  { id: 't-spawn-2', team: 'T', position: { x: 2.5, y: 0, z: 22.0 }, yaw: -0.45 },
  { id: 't-spawn-3', team: 'T', position: { x: -4.5, y: 0, z: 23.5 }, yaw: -0.25 },
  { id: 't-spawn-4', team: 'T', position: { x: 4.5, y: 0, z: 23.5 }, yaw: -0.5 },
];

/**
 * 5 Counter-Terrorist spawn slots in CT Spawn facing East toward CT Ramp & Bombsite A.
 */
export const CT_SPAWN_SLOTS: readonly SpawnSlot[] = [
  { id: 'ct-spawn-0', team: 'CT', position: { x: -2.0, y: 0, z: -31.5 }, yaw: -1.45 },
  { id: 'ct-spawn-1', team: 'CT', position: { x: -4.5, y: 0, z: -32.0 }, yaw: -1.4 },
  { id: 'ct-spawn-2', team: 'CT', position: { x: 0.5, y: 0, z: -32.5 }, yaw: -1.5 },
  { id: 'ct-spawn-3', team: 'CT', position: { x: -6.5, y: 0, z: -30.0 }, yaw: -1.25 },
  { id: 'ct-spawn-4', team: 'CT', position: { x: -3.5, y: 0, z: -28.0 }, yaw: -1.35 },
];

function pointInBox(pos: Vec3, min: Vec3, max: Vec3): boolean {
  return (
    pos.x >= min.x &&
    pos.x <= max.x &&
    pos.y >= min.y &&
    pos.y <= max.y &&
    pos.z >= min.z &&
    pos.z <= max.z
  );
}

export function isPointInZone(pos: Vec3, zoneId: ZoneId): boolean {
  for (let i = 0; i < DUST2_ZONES.length; i++) {
    const z = DUST2_ZONES[i];
    if (z.id === zoneId) {
      return pointInBox(pos, z.min, z.max);
    }
  }
  return false;
}

export function getBombsiteAt(pos: Vec3): 'BombsiteA' | 'BombsiteB' | null {
  if (isPointInZone(pos, 'BombsiteA')) return 'BombsiteA';
  if (isPointInZone(pos, 'BombsiteB')) return 'BombsiteB';
  return null;
}

export function isPointInAnyBombsite(pos: Vec3): boolean {
  return isPointInZone(pos, 'BombsiteA') || isPointInZone(pos, 'BombsiteB');
}

export function getZoneAt(pos: Vec3): ZoneId | null {
  let bestId: ZoneId | null = null;
  let bestPriority = -Infinity;

  for (let i = 0; i < DUST2_ZONES.length; i++) {
    const z = DUST2_ZONES[i];
    if (z.priority > bestPriority && pointInBox(pos, z.min, z.max)) {
      bestPriority = z.priority;
      bestId = z.id;
    }
  }

  return bestId;
}

export function getZoneInfo(zoneId: ZoneId): ZoneBox | undefined {
  for (let i = 0; i < DUST2_ZONES.length; i++) {
    if (DUST2_ZONES[i].id === zoneId) return DUST2_ZONES[i];
  }
  return undefined;
}

export function getSpawnSlots(team: Team): readonly SpawnSlot[] {
  return team === 'T' ? T_SPAWN_SLOTS : CT_SPAWN_SLOTS;
}

export function getSpawnSlot(team: Team, index = 0): SpawnSlot {
  const slots = getSpawnSlots(team);
  const safeIndex = ((index % slots.length) + slots.length) % slots.length;
  return slots[safeIndex];
}

/**
 * Determines the walkable ground surface type ('sand' | 'concrete' | 'metal' | 'wood')
 * directly beneath a world-space foot position for surface-aware footstep audio.
 */
export function getSurfaceAt(
  pos: Vec3,
  boxes: readonly ColliderBox[] = colliderBoxes
): SurfaceType {
  let bestSurface: SurfaceType = 'sand';
  let bestTopY = -Infinity;

  // Allow slight tolerance above feet for ramps, thresholds, and steps
  const maxFootReachY = pos.y + 0.45;
  const minFootReachY = pos.y - 1.5;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.category === 'wall' || b.category === 'door' || b.category === 'trim') {
      continue;
    }

    if (pos.x < b.min.x || pos.x > b.max.x || pos.z < b.min.z || pos.z > b.max.z) {
      continue;
    }

    // For sloped ramps, estimate surface height close to feet; for flat boxes use exact top max.y
    const topY = b.isAxisAligned ? b.max.y : Math.min(b.max.y, Math.max(b.min.y, pos.y));
    if (topY <= maxFootReachY && topY >= minFootReachY && topY > bestTopY) {
      bestTopY = topY;
      bestSurface = b.surface;
    }
  }

  return bestSurface;
}
