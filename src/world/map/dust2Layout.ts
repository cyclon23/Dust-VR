import type { SurfaceType, Vec3 } from '@core/types';

export type Dust2MaterialKey =
  | 'sandFloor'
  | 'sandstoneWall'
  | 'sandstoneTrim'
  | 'concrete'
  | 'woodCrate'
  | 'metalDoor'
  | 'carMetal'
  | 'siteAccent';

export type MapBlockCategory =
  | 'floor'
  | 'wall'
  | 'ramp'
  | 'cover'
  | 'crate'
  | 'door'
  | 'trim'
  | 'stairs';

export interface MapBlock {
  id: string;
  position: Vec3;
  size: Vec3;
  rotation?: Vec3; // Euler XYZ in radians
  surface: SurfaceType;
  materialKey: Dust2MaterialKey;
  category: MapBlockCategory;
  collidable: boolean;
  blocksRaycast: boolean;
  /** When false, block provides collision/raycast/surface only while custom geometry renders visuals (e.g. detailed cars). */
  renderVisual?: boolean;
}

export interface ColliderBox {
  id: string;
  min: Vec3;
  max: Vec3;
  center: Vec3;
  halfExtents: Vec3;
  rotation?: Vec3;
  isAxisAligned: boolean;
  surface: SurfaceType;
  category: MapBlockCategory;
  blocksWallhack: boolean;
}

export interface WorldRaycastHit {
  blockId: string;
  distance: number;
  point: Vec3;
  normal: Vec3;
  surface: SurfaceType;
  category: MapBlockCategory;
}

const A_RAMP_ANGLE = Math.atan2(0.9, 6.0);
const A_RAMP_LEN = Math.hypot(6.0, 0.9);
const A_RAMP_THICKNESS = 0.4;
const A_RAMP_CENTER_Y = 0.45 - (A_RAMP_THICKNESS / 2) * Math.cos(A_RAMP_ANGLE);
const A_RAMP_CENTER_Z = -17.0 - (A_RAMP_THICKNESS / 2) * Math.sin(A_RAMP_ANGLE);

const PIT_RAMP_ANGLE = Math.atan2(1.2, 4.0);
const PIT_RAMP_LEN = Math.hypot(4.0, 1.2);
const PIT_RAMP_THICKNESS = 0.4;
const PIT_RAMP_CENTER_Y = -0.6 - (PIT_RAMP_THICKNESS / 2) * Math.cos(PIT_RAMP_ANGLE);
const PIT_RAMP_CENTER_Z = -2.0 - (PIT_RAMP_THICKNESS / 2) * Math.sin(PIT_RAMP_ANGLE);

/**
 * Pure data definition of the complete Dust 2 layout (1 unit = 1 meter):
 * - T Spawn (with elevated Mid Overlook terrace) -> Outside Long / Suicide / Outside B
 * - Long A complete: Outside Long -> Long Doors (Blue + metal doors) -> Pit -> Long A + Car -> A-Ramp -> Bombsite A
 * - Mid complete: Suicide -> Top Mid -> Xbox -> Mid Doors (double metal doors + narrow vertical sniper slit) -> CT Mid
 * - Short A / Catwalk: Top Mid autostep stairs -> Catwalk -> Short A -> Bombsite A (with CT Spawn archway)
 * - Upper & Lower Tunnels: Outside B -> roofed Upper Tunnels (y=0.90) -> Bombsite B & Lower Tunnels stairs -> Mid
 * - Bombsite B complete: B Tunnels exit, B Car, elevated Back Plat, Big Box / Double Stack, B Doors & B Window
 *
 * Continuous sealed base floor across x: -38..34, z: -38..30 (except recessed Pit y = -1.20) guarantees 0 holes.
 * Cover crates are calibrated to 1.05 m (physical crouch cover) and 1.85 m (full cover).
 */
export const DUST2_BLOCKS: readonly MapBlock[] = [
  // =========================================================================
  // 1. FLOORS & ELEVATED PLATFORMS (sealed continuous base x:-38..34, z:-38..30)
  // =========================================================================
  // South continuous floor: Outside B, T Spawn, Outside Long (x: -38..34, z: 9..30)
  {
    id: 'floor-tspawn-outside',
    position: { x: -2.0, y: -0.5, z: 19.5 },
    size: { x: 72.0, y: 1.0, z: 21.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // West Tunnels interior concrete base floor (x: -38..-16, z: -17..9)
  {
    id: 'floor-west-tunnels',
    position: { x: -27.0, y: -0.5, z: -4.0 },
    size: { x: 22.0, y: 1.0, z: 26.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Continuous Mid / Top Mid / Suicide / Lower Short sand floor (x: -16..11.25, z: -17..9)
  {
    id: 'floor-mid-lower-short',
    position: { x: -2.375, y: -0.5, z: -4.0 },
    size: { x: 27.25, y: 1.0, z: 26.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Bombsite B courtyard sand floor (x: -38..-17, z: -38..-17)
  {
    id: 'floor-bombsite-b',
    position: { x: -27.5, y: -0.5, z: -27.5 },
    size: { x: 21.0, y: 1.0, z: 21.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-long-doors',
    position: { x: 16.75, y: -0.5, z: 5.5 },
    size: { x: 11.0, y: 1.0, z: 7.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-long-doors-threshold',
    position: { x: 16.6, y: 0.01, z: 2.5 },
    size: { x: 4.8, y: 0.02, z: 0.8 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-long-a-west',
    position: { x: 16.75, y: -0.5, z: -7.5 },
    size: { x: 11.0, y: 1.0, z: 19.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Sealed strip beneath A-Ramp base (x: 13..22.25, z: -20..-17)
  {
    id: 'floor-long-a-north',
    position: { x: 17.625, y: -0.5, z: -18.5 },
    size: { x: 9.25, y: 1.0, z: 3.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-long-a-east',
    position: { x: 28.125, y: -0.5, z: -12.0 },
    size: { x: 11.75, y: 1.0, z: 16.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Pit recessed floor (y = -1.20m, x: 22.25..34, z: 0..9)
  {
    id: 'floor-pit-base',
    position: { x: 28.125, y: -1.7, z: 4.5 },
    size: { x: 11.75, y: 1.0, z: 9.0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Pit sloped entry ramp (top flush from z = -4, y = 0 down to z = 0, y = -1.20)
  {
    id: 'ramp-pit-entry',
    position: { x: 28.125, y: PIT_RAMP_CENTER_Y, z: PIT_RAMP_CENTER_Z },
    size: { x: 11.75, y: PIT_RAMP_THICKNESS, z: PIT_RAMP_LEN },
    rotation: { x: PIT_RAMP_ANGLE, y: 0, z: 0 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'ramp',
    collidable: true,
    blocksRaycast: true,
  },
  // CT Spawn + CT Mid concrete floor (x: -17..13, z: -38..-17)
  {
    id: 'floor-ct-spawn',
    position: { x: -2.0, y: -0.5, z: -27.5 },
    size: { x: 30.0, y: 1.0, z: 21.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-under-site-a',
    position: { x: 23.5, y: -0.5, z: -29.0 },
    size: { x: 21.0, y: 1.0, z: 18.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Elevated Bombsite A platform (top y = 0.90m)
  {
    id: 'platform-bombsite-a',
    position: { x: 20.0, y: 0.45, z: -27.0 },
    size: { x: 14.0, y: 0.9, z: 14.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // A-Ramp from Long A (z = -14, y = 0) up to Bombsite A (z = -20, y = 0.90)
  {
    id: 'ramp-long-to-site-a',
    position: { x: 20.0, y: A_RAMP_CENTER_Y, z: A_RAMP_CENTER_Z },
    size: { x: 12.0, y: A_RAMP_THICKNESS, z: A_RAMP_LEN },
    rotation: { x: A_RAMP_ANGLE, y: 0, z: 0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'ramp',
    collidable: true,
    blocksRaycast: true,
  },
  // CT-to-Site A Ramp (from x = 7, y = 0 up to x = 13, y = 0.90)
  {
    id: 'ramp-ct-to-site-a',
    position: { x: 10.0, y: A_RAMP_CENTER_Y, z: -29.0 },
    size: { x: A_RAMP_LEN, y: A_RAMP_THICKNESS, z: 5.0 },
    rotation: { x: 0, y: 0, z: A_RAMP_ANGLE },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'ramp',
    collidable: true,
    blocksRaycast: true,
  },
  // Short A / Catwalk platform (top y = 0.90m, connects directly into Bombsite A West edge)
  {
    id: 'platform-short-a-catwalk',
    position: { x: 5.5, y: 0.45, z: -21.0 },
    size: { x: 15.0, y: 0.9, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Short A Autostep Stairs (4 steps x 0.225 m rise <= 0.35 m autostep)
  {
    id: 'stairs-short-a-1',
    position: { x: -4.8, y: 0.1125, z: -21.0 },
    size: { x: 0.8, y: 0.225, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-short-a-2',
    position: { x: -4.0, y: 0.225, z: -21.0 },
    size: { x: 0.8, y: 0.45, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-short-a-3',
    position: { x: -3.2, y: 0.3375, z: -21.0 },
    size: { x: 0.8, y: 0.675, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-short-a-4',
    position: { x: -2.4, y: 0.45, z: -21.0 },
    size: { x: 0.8, y: 0.9, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },

  // Catwalk Mid extension running North along Central Building West wall (top y = 0.90m)
  {
    id: 'platform-catwalk-mid',
    position: { x: 0.0, y: 0.45, z: -10.5 },
    size: { x: 4.0, y: 0.9, z: 17.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Catwalk Mid Autostep Stairs from Top Mid (4 steps x 0.225 m rise <= 0.35 m autostep)
  {
    id: 'stairs-catwalk-mid-1',
    position: { x: 0.0, y: 0.1125, z: 0.8 },
    size: { x: 4.0, y: 0.225, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-catwalk-mid-2',
    position: { x: 0.0, y: 0.225, z: 0.0 },
    size: { x: 4.0, y: 0.45, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-catwalk-mid-3',
    position: { x: 0.0, y: 0.3375, z: -0.8 },
    size: { x: 4.0, y: 0.675, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-catwalk-mid-4',
    position: { x: 0.0, y: 0.45, z: -1.6 },
    size: { x: 4.0, y: 0.9, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },

  // Elevated T Spawn Mid-Overlook Terrace (top y = 0.90m, sightline down Suicide -> Mid Doors)
  {
    id: 'platform-t-spawn-overlook',
    position: { x: -10.5, y: 0.45, z: 21.25 },
    size: { x: 7.0, y: 0.9, z: 5.5 },
    surface: 'sand',
    materialKey: 'sandFloor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // T Spawn Overlook East Autostep Stairs (4 steps x 0.225 m rise)
  {
    id: 'stairs-t-overlook-east-1',
    position: { x: -5.25, y: 0.1125, z: 20.1 },
    size: { x: 0.5, y: 0.225, z: 2.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-east-2',
    position: { x: -5.75, y: 0.225, z: 20.1 },
    size: { x: 0.5, y: 0.45, z: 2.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-east-3',
    position: { x: -6.25, y: 0.3375, z: 20.1 },
    size: { x: 0.5, y: 0.675, z: 2.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-east-4',
    position: { x: -6.75, y: 0.45, z: 20.1 },
    size: { x: 0.5, y: 0.9, z: 2.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  // T Spawn Overlook West Autostep Stairs toward Outside B (4 steps x 0.225 m rise)
  {
    id: 'stairs-t-overlook-west-1',
    position: { x: -16.1, y: 0.1125, z: 21.5 },
    size: { x: 0.6, y: 0.225, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-west-2',
    position: { x: -15.5, y: 0.225, z: 21.5 },
    size: { x: 0.6, y: 0.45, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-west-3',
    position: { x: -14.9, y: 0.3375, z: 21.5 },
    size: { x: 0.6, y: 0.675, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-t-overlook-west-4',
    position: { x: -14.3, y: 0.45, z: 21.5 },
    size: { x: 0.6, y: 0.9, z: 4.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },

  // Upper Tunnels elevated interior deck (top y = 0.90m)
  {
    id: 'platform-upper-tunnels',
    position: { x: -30.2, y: 0.45, z: -2.2 },
    size: { x: 11.6, y: 0.9, z: 21.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels South Entry Autostep Stairs from Outside B (y = 0 -> 0.90m)
  {
    id: 'stairs-upper-tunnels-south-1',
    position: { x: -29.5, y: 0.1125, z: 10.7 },
    size: { x: 4.0, y: 0.225, z: 0.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-south-2',
    position: { x: -29.5, y: 0.225, z: 10.1 },
    size: { x: 4.0, y: 0.45, z: 0.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-south-3',
    position: { x: -29.5, y: 0.3375, z: 9.5 },
    size: { x: 4.0, y: 0.675, z: 0.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-south-4',
    position: { x: -29.5, y: 0.45, z: 8.9 },
    size: { x: 4.0, y: 0.9, z: 0.6 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels North Exit Autostep Stairs into Bombsite B (y = 0.90 -> 0m)
  {
    id: 'stairs-upper-tunnels-north-4',
    position: { x: -29.35, y: 0.45, z: -13.4 },
    size: { x: 4.3, y: 0.9, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-north-3',
    position: { x: -29.35, y: 0.3375, z: -14.2 },
    size: { x: 4.3, y: 0.675, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-north-2',
    position: { x: -29.35, y: 0.225, z: -15.0 },
    size: { x: 4.3, y: 0.45, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-upper-tunnels-north-1',
    position: { x: -29.35, y: 0.1125, z: -15.8 },
    size: { x: 4.3, y: 0.225, z: 0.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels <-> Lower Tunnels Autostep Stairs (y = 0.90 -> 0m going East to Mid)
  {
    id: 'stairs-lower-tunnels-4',
    position: { x: -24.0, y: 0.45, z: -6.8 },
    size: { x: 0.8, y: 0.9, z: 4.2 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-lower-tunnels-3',
    position: { x: -23.2, y: 0.3375, z: -6.8 },
    size: { x: 0.8, y: 0.675, z: 4.2 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-lower-tunnels-2',
    position: { x: -22.4, y: 0.225, z: -6.8 },
    size: { x: 0.8, y: 0.45, z: 4.2 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-lower-tunnels-1',
    position: { x: -21.6, y: 0.1125, z: -6.8 },
    size: { x: 0.8, y: 0.225, z: 4.2 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },

  // Bombsite B — Elevated Back Plat / Platform (top y = 0.90m) & Autostep Stairs
  {
    id: 'platform-bombsite-b-plat',
    position: { x: -31.0, y: 0.45, z: -32.0 },
    size: { x: 10.0, y: 0.9, z: 5.0 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-b-plat-4',
    position: { x: -25.7, y: 0.45, z: -31.9 },
    size: { x: 0.6, y: 0.9, z: 3.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-b-plat-3',
    position: { x: -25.1, y: 0.3375, z: -31.9 },
    size: { x: 0.6, y: 0.675, z: 3.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-b-plat-2',
    position: { x: -24.5, y: 0.225, z: -31.9 },
    size: { x: 0.6, y: 0.45, z: 3.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'stairs-b-plat-1',
    position: { x: -23.9, y: 0.1125, z: -31.9 },
    size: { x: 0.6, y: 0.225, z: 3.8 },
    surface: 'concrete',
    materialKey: 'concrete',
    category: 'stairs',
    collidable: true,
    blocksRaycast: true,
  },

  // Mid Doors & B Doors metal floor thresholds
  {
    id: 'floor-mid-doors-threshold',
    position: { x: -10.2, y: 0.01, z: -13.0 },
    size: { x: 5.6, y: 0.02, z: 0.8 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'floor-b-doors-threshold',
    position: { x: -17.2, y: 0.01, z: -22.2 },
    size: { x: 0.8, y: 0.02, z: 4.0 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'floor',
    collidable: true,
    blocksRaycast: true,
  },

  // =========================================================================
  // 2. PERIMETER ENCLOSURE WALLS (height 5.5m, full Dust 2 x:-36.5..27.5)
  // =========================================================================
  {
    id: 'wall-perimeter-south',
    position: { x: -7.0, y: 2.75, z: 27.5 },
    size: { x: 60.0, y: 5.5, z: 1.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-perimeter-north',
    position: { x: -4.5, y: 2.75, z: -35.0 },
    size: { x: 65.0, y: 5.5, z: 1.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-perimeter-west',
    position: { x: -36.5, y: 2.75, z: -3.75 },
    size: { x: 1.0, y: 5.5, z: 63.5 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-perimeter-east-north',
    position: { x: 27.5, y: 2.75, z: -19.5 },
    size: { x: 1.0, y: 5.5, z: 31.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-perimeter-east-south',
    position: { x: 22.5, y: 2.75, z: 18.0 },
    size: { x: 1.0, y: 5.5, z: 20.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Pit outer enclosure walls (extending down to y = -1.5m)
  {
    id: 'wall-pit-east',
    position: { x: 32.5, y: 1.75, z: 2.0 },
    size: { x: 1.0, y: 6.5, z: 13.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-pit-south',
    position: { x: 27.25, y: 1.75, z: 8.5 },
    size: { x: 10.5, y: 6.5, z: 1.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-pit-north-cap',
    position: { x: 30.0, y: 2.75, z: -4.25 },
    size: { x: 5.5, y: 5.5, z: 0.9 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-pit-west-divider',
    position: { x: 22.0, y: 1.5, z: 4.5 },
    size: { x: 0.8, y: 6.0, z: 8.2 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Pit recessed west retaining wall under Long A floor edge (seals y = -1.70..-0.01)
  {
    id: 'wall-pit-west-retaining',
    position: { x: 22.0, y: -0.855, z: -1.8 },
    size: { x: 0.5, y: 1.69, z: 4.4 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // =========================================================================
  // 3. CENTRAL BUILDING & LONG DOORS HOUSE
  // =========================================================================
  // Main Dust 2 sandstone building separating Mid/Short (West) from Long A (East)
  {
    id: 'building-central-long-mid',
    position: { x: 6.75, y: 2.6, z: -1.5 },
    size: { x: 9.5, y: 5.2, z: 25.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Decorative warm ochre parapet trim atop central building
  {
    id: 'trim-central-building',
    position: { x: 6.75, y: 5.35, z: -1.5 },
    size: { x: 9.8, y: 0.3, z: 25.3 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  // Long Doors South Entry (4.0 m wide x 3.1 m tall open arch)
  {
    id: 'wall-long-doors-south-left',
    position: { x: 13.0, y: 2.25, z: 9.2 },
    size: { x: 3.0, y: 4.5, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-long-doors-south-right',
    position: { x: 20.25, y: 2.25, z: 9.2 },
    size: { x: 3.5, y: 4.5, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-long-doors-south-lintel',
    position: { x: 16.5, y: 3.8, z: 9.2 },
    size: { x: 4.0, y: 1.4, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Long Doors North Exit (Double Metal Doors — 2.6 m wide central gap)
  {
    id: 'wall-long-doors-north-left',
    position: { x: 12.85, y: 2.25, z: 2.5 },
    size: { x: 2.7, y: 4.5, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-long-doors-north-right',
    position: { x: 20.5, y: 2.25, z: 2.5 },
    size: { x: 3.0, y: 4.5, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-long-doors-north-lintel',
    position: { x: 16.6, y: 3.8, z: 2.5 },
    size: { x: 4.8, y: 1.4, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-long-metal-left',
    position: { x: 14.8, y: 1.5, z: 2.45 },
    size: { x: 1.2, y: 3.0, z: 0.16 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-long-metal-right',
    position: { x: 18.5, y: 1.5, z: 2.45 },
    size: { x: 1.0, y: 3.0, z: 0.16 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },
  // Long Doors Roof slab (shade overhead)
  {
    id: 'roof-long-doors',
    position: { x: 16.75, y: 4.65, z: 5.85 },
    size: { x: 10.5, y: 0.3, z: 7.5 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // =========================================================================
  // 3B. SUICIDE, MID DOORS, UPPER/LOWER TUNNELS & BOMBSITE B STRUCTURES
  // =========================================================================
  // Suicide East & West framing buildings (leaves 4.0m Suicide sniper alley centered at x = -10.5)
  {
    id: 'wall-suicide-east',
    position: { x: -5.5, y: 2.4, z: 14.5 },
    size: { x: 6.0, y: 4.8, z: 6.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-suicide-west',
    position: { x: -15.0, y: 2.4, z: 14.5 },
    size: { x: 5.0, y: 4.8, z: 6.0 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-suicide-arch-south',
    position: { x: -10.5, y: 4.2, z: 17.0 },
    size: { x: 4.0, y: 1.2, z: 0.9 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-suicide-arch-north',
    position: { x: -10.5, y: 4.2, z: 12.0 },
    size: { x: 4.0, y: 1.2, z: 0.9 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // Mid Doors Transverse Wall (z = -13.0) with iconic narrow vertical sniper slit (x: -10.75..-10.25)
  // AND walkable East passage (x: -9.05..-7.4) into CT Mid
  {
    id: 'wall-mid-doors-west',
    position: { x: -15.0, y: 2.4, z: -13.0 },
    size: { x: 4.0, y: 4.8, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-mid-doors-east',
    position: { x: -4.7, y: 2.4, z: -13.0 },
    size: { x: 5.4, y: 4.8, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-mid-doors-lintel',
    position: { x: -10.2, y: 4.0, z: -13.0 },
    size: { x: 5.6, y: 1.6, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-mid-metal-left',
    position: { x: -11.875, y: 1.6, z: -12.95 },
    size: { x: 2.25, y: 3.2, z: 0.18 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-mid-metal-right',
    position: { x: -9.65, y: 1.6, z: -13.45 },
    size: { x: 1.2, y: 3.2, z: 0.18 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },

  // CT Spawn Archway Overhead Beam (separates CT Spawn from CT Mid cleanly at y = 3.5..5.4)
  {
    id: 'wall-ct-arch-lintel',
    position: { x: -5.5, y: 4.45, z: -28.75 },
    size: { x: 1.2, y: 1.9, z: 11.5 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // Upper Tunnels South Entry Wall (from Outside B, 4.0m wide arch centered at x = -29.5)
  {
    id: 'wall-upper-tunnels-south-west',
    position: { x: -33.75, y: 2.3, z: 11.4 },
    size: { x: 4.5, y: 4.6, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-upper-tunnels-south-east',
    position: { x: -25.75, y: 2.3, z: 11.4 },
    size: { x: 3.5, y: 4.6, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-upper-tunnels-south-lintel',
    position: { x: -29.5, y: 3.9, z: 11.4 },
    size: { x: 4.0, y: 1.4, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Closes Upper Tunnels East wall along the Outside-B-to-Top-Mid connector
  {
    id: 'wall-upper-tunnels-east-south-stub',
    position: { x: -24.2, y: 2.3, z: 9.8 },
    size: { x: 0.8, y: 4.6, z: 3.4 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Solid sandstone buildings framing Lower Tunnels between Upper Tunnels and Mid
  {
    id: 'building-tunnels-mid-south',
    position: { x: -20.7, y: 2.4, z: 1.8 },
    size: { x: 7.4, y: 4.8, z: 12.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'building-tunnels-mid-north',
    position: { x: -20.7, y: 2.4, z: -13.1 },
    size: { x: 7.4, y: 4.8, z: 8.2 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-lower-tunnels-mid-lintel',
    position: { x: -17.2, y: 3.9, z: -6.8 },
    size: { x: 0.8, y: 1.4, z: 4.4 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels North Exit into Bombsite B (4.3m wide arch centered at x = -29.35)
  {
    id: 'wall-b-tunnels-exit-west',
    position: { x: -33.75, y: 2.5, z: -17.0 },
    size: { x: 4.5, y: 5.0, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-tunnels-exit-east',
    position: { x: -25.6, y: 2.5, z: -17.0 },
    size: { x: 3.2, y: 5.0, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-tunnels-exit-lintel',
    position: { x: -29.35, y: 4.1, z: -17.0 },
    size: { x: 4.3, y: 1.8, z: 0.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper & Lower Tunnels Roofs (warm interior atmosphere overhead)
  {
    id: 'roof-upper-tunnels',
    position: { x: -29.9, y: 4.45, z: -2.6 },
    size: { x: 12.2, y: 0.3, z: 28.4 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'roof-lower-tunnels',
    position: { x: -20.65, y: 4.45, z: -6.8 },
    size: { x: 7.7, y: 0.3, z: 4.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels structural interior column
  {
    id: 'pillar-upper-tunnels-west',
    position: { x: -33.6, y: 2.6, z: 1.5 },
    size: { x: 1.4, y: 3.4, z: 1.4 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // Bombsite B East Wall (x = -17.2) with B Doors (z: -24.2..-20.2) & B Window (z: -29.8..-27.0)
  {
    id: 'wall-b-east-south',
    position: { x: -17.2, y: 2.75, z: -18.6 },
    size: { x: 0.8, y: 5.5, z: 3.2 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-doors-lintel',
    position: { x: -17.2, y: 4.35, z: -22.2 },
    size: { x: 0.8, y: 2.3, z: 4.0 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-b-metal-south',
    position: { x: -17.15, y: 1.6, z: -20.7 },
    size: { x: 0.18, y: 3.2, z: 1.0 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'door-b-metal-north',
    position: { x: -17.15, y: 1.6, z: -23.7 },
    size: { x: 0.18, y: 3.2, z: 1.0 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'door',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-east-mid',
    position: { x: -17.2, y: 2.75, z: -25.6 },
    size: { x: 0.8, y: 5.5, z: 2.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  // B Window: jumpable sill (0.85m high) & upper lintel (opening y = 0.85..2.70 = 1.85m clear)
  {
    id: 'wall-b-window-sill',
    position: { x: -17.2, y: 0.425, z: -28.4 },
    size: { x: 0.8, y: 0.85, z: 2.8 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-window-lintel',
    position: { x: -17.2, y: 4.1, z: -28.4 },
    size: { x: 0.8, y: 2.8, z: 2.8 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'wall-b-east-north',
    position: { x: -17.2, y: 2.75, z: -32.15 },
    size: { x: 0.8, y: 5.5, z: 4.7 },
    surface: 'concrete',
    materialKey: 'sandstoneWall',
    category: 'wall',
    collidable: true,
    blocksRaycast: true,
  },

  // =========================================================================
  // 4. TACTICAL COVER (CAR, BLUE, PIT, LONG CORNER, BOMBSITE A, SHORT, CT)
  // =========================================================================
  // Blue Dumpster inside Long Doors (1.05m crouch cover)
  {
    id: 'cover-long-blue-dumpster',
    position: { x: 20.4, y: 0.525, z: 6.2 },
    size: { x: 1.8, y: 1.05, z: 1.6 },
    surface: 'metal',
    materialKey: 'metalDoor',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
  },
  // Long Corner Crate (1.05m crouch cover to practice physical crouch peeking)
  {
    id: 'cover-long-corner-crate',
    position: { x: 12.6, y: 0.525, z: -4.8 },
    size: { x: 1.4, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Car at Long A East: collision/surface envelopes (detailed burnt-out car rendered in Dust2Architecture)
  {
    id: 'cover-long-car-hood',
    position: { x: 23.8, y: 0.525, z: -8.8 },
    size: { x: 2.4, y: 1.05, z: 2.0 },
    surface: 'metal',
    materialKey: 'carMetal',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
    renderVisual: false,
  },
  {
    id: 'cover-long-car-cabin',
    position: { x: 24.4, y: 0.75, z: -10.8 },
    size: { x: 2.0, y: 1.5, z: 2.0 },
    surface: 'metal',
    materialKey: 'carMetal',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
    renderVisual: false,
  },
  // Pit Crouch Cover Crate (1.05m above Pit floor y = -1.20)
  {
    id: 'cover-pit-crate',
    position: { x: 26.2, y: -0.675, z: 2.4 },
    size: { x: 2.2, y: 1.05, z: 1.2 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Bombsite A — Default Plant Crates (sitting on platform y = 0.90)
  {
    id: 'crate-site-a-default-low',
    position: { x: 17.1, y: 1.425, z: -26.5 },
    size: { x: 1.4, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'crate-site-a-default-tall',
    position: { x: 18.6, y: 1.825, z: -27.2 },
    size: { x: 1.5, y: 1.85, z: 1.5 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Bombsite A — Ramp & Short Cover Crates (1.05m crouch cover)
  {
    id: 'crate-site-a-ramp-cover',
    position: { x: 22.8, y: 1.425, z: -22.2 },
    size: { x: 1.5, y: 1.05, z: 1.3 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'crate-site-a-short-cover',
    position: { x: 14.3, y: 1.425, z: -24.8 },
    size: { x: 1.3, y: 1.05, z: 1.3 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Goose corner cover at back of Bombsite A
  {
    id: 'cover-site-a-goose',
    position: { x: 25.0, y: 1.9, z: -32.2 },
    size: { x: 1.6, y: 2.0, z: 1.4 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
  },
  // Short A Catwalk waist-high parapet overlooking CT Spawn (1.05m above catwalk y = 0.90)
  {
    id: 'cover-short-a-parapet',
    position: { x: 5.0, y: 1.425, z: -22.85 },
    size: { x: 10.0, y: 1.05, z: 0.3 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
  },
  // Catwalk Mid waist-high parapet overlooking Mid Doors (leaves Xbox jump zone open at z: -12..-2)
  {
    id: 'cover-catwalk-mid-parapet',
    position: { x: -1.85, y: 1.425, z: -15.5 },
    size: { x: 0.3, y: 1.05, z: 5.0 },
    surface: 'concrete',
    materialKey: 'sandstoneTrim',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
  },
  // Mid — Iconic Xbox beside Catwalk (1.05m crouch cover + jumpable onto Catwalk y = 0.90)
  {
    id: 'crate-mid-xbox',
    position: { x: -3.0, y: 0.525, z: -8.5 },
    size: { x: 1.8, y: 1.05, z: 1.8 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Autostep wooden pallet next to Xbox for effortless hop onto Xbox -> Catwalk
  {
    id: 'crate-mid-xbox-step',
    position: { x: -3.0, y: 0.175, z: -7.2 },
    size: { x: 1.2, y: 0.35, z: 0.8 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Top Mid cover crate (clear of Suicide x = -10.5 sniper lane)
  {
    id: 'cover-top-mid-crate',
    position: { x: -6.2, y: 0.525, z: 4.5 },
    size: { x: 1.5, y: 1.05, z: 1.5 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // CT Mid cover crate (clear of Mid Doors slit x = -10.5)
  {
    id: 'cover-ct-mid-crate',
    position: { x: -13.0, y: 0.525, z: -25.8 },
    size: { x: 1.5, y: 1.05, z: 1.5 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Outside B T-side cover crate (1.05m)
  {
    id: 'cover-outside-b-crate',
    position: { x: -21.2, y: 0.525, z: 19.2 },
    size: { x: 1.6, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Upper Tunnels interior crouch cover crate (sitting on Upper Tunnels deck y = 0.90)
  {
    id: 'crate-upper-tunnels-cover',
    position: { x: -33.6, y: 1.425, z: -6.8 },
    size: { x: 1.4, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },

  // Bombsite B — Car (collision/surface envelopes; detailed burnt-out car rendered in Dust2Architecture)
  {
    id: 'cover-b-car-hood',
    position: { x: -33.4, y: 0.525, z: -21.2 },
    size: { x: 2.2, y: 1.05, z: 2.0 },
    surface: 'metal',
    materialKey: 'carMetal',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
    renderVisual: false,
  },
  {
    id: 'cover-b-car-cabin',
    position: { x: -33.6, y: 0.75, z: -23.2 },
    size: { x: 2.0, y: 1.5, z: 2.0 },
    surface: 'metal',
    materialKey: 'carMetal',
    category: 'cover',
    collidable: true,
    blocksRaycast: true,
    renderVisual: false,
  },
  // Bombsite B — Big Box / Double Stack in center of site
  {
    id: 'crate-site-b-double-tall',
    position: { x: -26.8, y: 0.925, z: -24.8 },
    size: { x: 1.7, y: 1.85, z: 1.7 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'crate-site-b-double-low',
    position: { x: -25.1, y: 0.525, z: -24.4 },
    size: { x: 1.5, y: 1.05, z: 1.5 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Bombsite B — Closet / Doors crouch cover crate (1.05m)
  {
    id: 'crate-site-b-tunnel-cover',
    position: { x: -22.2, y: 0.525, z: -19.6 },
    size: { x: 1.4, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Bombsite B — Back Plat crouch cover crate (sitting on Back Plat y = 0.90)
  {
    id: 'crate-b-plat-cover',
    position: { x: -32.6, y: 1.425, z: -30.5 },
    size: { x: 1.5, y: 1.05, z: 1.2 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // B Window autostep helper pallets on both sides for comfortable VR/Desktop vaulting
  {
    id: 'crate-b-window-step',
    position: { x: -18.1, y: 0.175, z: -28.4 },
    size: { x: 0.9, y: 0.35, z: 1.6 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  {
    id: 'crate-ct-window-step',
    position: { x: -16.3, y: 0.175, z: -28.4 },
    size: { x: 0.9, y: 0.35, z: 1.6 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // CT Spawn tactical cover crate (1.05m)
  {
    id: 'cover-ct-crate',
    position: { x: 2.3, y: 0.525, z: -27.8 },
    size: { x: 1.6, y: 1.05, z: 1.5 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },
  // Outside Long T-side cover crate (1.05m)
  {
    id: 'cover-t-outside-long',
    position: { x: 11.2, y: 0.525, z: 15.2 },
    size: { x: 1.6, y: 1.05, z: 1.4 },
    surface: 'wood',
    materialKey: 'woodCrate',
    category: 'crate',
    collidable: true,
    blocksRaycast: true,
  },

  // =========================================================================
  // 5. BOMBSITE A VISUAL FLOOR BORDER MARKERS (non-collidable decals)
  // =========================================================================
  {
    id: 'marker-site-a-north',
    position: { x: 18.0, y: 0.906, z: -29.2 },
    size: { x: 6.4, y: 0.012, z: 0.16 },
    surface: 'concrete',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-a-south',
    position: { x: 18.0, y: 0.906, z: -22.8 },
    size: { x: 6.4, y: 0.012, z: 0.16 },
    surface: 'concrete',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-a-west',
    position: { x: 14.8, y: 0.906, z: -26.0 },
    size: { x: 0.16, y: 0.012, z: 6.4 },
    surface: 'concrete',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-a-east',
    position: { x: 21.2, y: 0.906, z: -26.0 },
    size: { x: 0.16, y: 0.012, z: 6.4 },
    surface: 'concrete',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },

  // =========================================================================
  // 5B. BOMBSITE B VISUAL FLOOR BORDER MARKERS (non-collidable red decals)
  // =========================================================================
  {
    id: 'marker-site-b-north',
    position: { x: -27.0, y: 0.006, z: -29.0 },
    size: { x: 7.0, y: 0.012, z: 0.16 },
    surface: 'sand',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-b-south',
    position: { x: -27.0, y: 0.006, z: -22.2 },
    size: { x: 7.0, y: 0.012, z: 0.16 },
    surface: 'sand',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-b-west',
    position: { x: -30.5, y: 0.006, z: -25.6 },
    size: { x: 0.16, y: 0.012, z: 6.8 },
    surface: 'sand',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
  {
    id: 'marker-site-b-east',
    position: { x: -23.5, y: 0.006, z: -25.6 },
    size: { x: 0.16, y: 0.012, z: 6.8 },
    surface: 'sand',
    materialKey: 'siteAccent',
    category: 'trim',
    collidable: false,
    blocksRaycast: false,
  },
];

function computeBlockColliderBox(block: MapBlock): ColliderBox {
  const hx = block.size.x * 0.5;
  const hy = block.size.y * 0.5;
  const hz = block.size.z * 0.5;

  const rot = block.rotation;
  const isAxisAligned =
    !rot || (Math.abs(rot.x) < 1e-6 && Math.abs(rot.y) < 1e-6 && Math.abs(rot.z) < 1e-6);

  // Conservative AABB for rotated ramps/boxes (exact for axis-aligned blocks)
  let aabbHx = hx;
  let aabbHy = hy;
  let aabbHz = hz;

  if (!isAxisAligned && rot) {
    const cx = Math.cos(rot.x);
    const sx = Math.abs(Math.sin(rot.x));
    const cy = Math.cos(rot.y);
    const sy = Math.abs(Math.sin(rot.y));
    const cz = Math.cos(rot.z);
    const sz = Math.abs(Math.sin(rot.z));

    // Exact rotated bounding half-extents for single-axis rotations (and tight upper bound otherwise)
    const r00 = Math.abs(cy * cz);
    const r01 = Math.abs(cy * sz);
    const r02 = sy;
    const r10 = Math.abs(sx * sy * cz + cx * sz);
    const r11 = Math.abs(-sx * sy * sz + cx * cz);
    const r12 = Math.abs(sx * cy);
    const r20 = Math.abs(-cx * sy * cz + sx * sz);
    const r21 = Math.abs(cx * sy * sz + sx * cz);
    const r22 = Math.abs(cx * cy);

    aabbHx = r00 * hx + r01 * hy + r02 * hz;
    aabbHy = r10 * hx + r11 * hy + r12 * hz;
    aabbHz = r20 * hx + r21 * hy + r22 * hz;
  }

  const blocksWallhack =
    block.collidable &&
    isAxisAligned &&
    (block.category === 'wall' ||
      block.category === 'door' ||
      block.category === 'cover' ||
      block.category === 'crate');

  return {
    id: block.id,
    min: {
      x: block.position.x - aabbHx,
      y: block.position.y - aabbHy,
      z: block.position.z - aabbHz,
    },
    max: {
      x: block.position.x + aabbHx,
      y: block.position.y + aabbHy,
      z: block.position.z + aabbHz,
    },
    center: { ...block.position },
    halfExtents: { x: hx, y: hy, z: hz },
    rotation: rot ? { ...rot } : undefined,
    isAxisAligned,
    surface: block.surface,
    category: block.category,
    blocksWallhack,
  };
}

/**
 * All physical collision boxes derived from DUST2_BLOCKS (consumed by Rapier & ground queries).
 */
export const colliderBoxes: readonly ColliderBox[] = DUST2_BLOCKS.filter(
  (b) => b.collidable
).map(computeBlockColliderBox);

/**
 * Simplified solid geometry boxes for fast CPU raycasts (Stage 2 weapons & Stage 4 bot LOS).
 */
export const raycastBlocks: readonly ColliderBox[] = DUST2_BLOCKS.filter(
  (b) => b.blocksRaycast
).map(computeBlockColliderBox);

/**
 * Axis-aligned vertical obstacles used for anti-wallhack head penetration & pushback checks.
 */
export const wallColliderBoxes: readonly ColliderBox[] = colliderBoxes.filter(
  (b) => b.blocksWallhack
);

/**
 * Lightweight pure-TS slab raycast against world ColliderBoxes.
 * Designed for Stage 2 weapon ballistics / barrel-clipping checks and Stage 4 bot LOS
 * without requiring Three.js meshes or BVH allocations.
 */
export function raycastWorldBoxes(
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
  boxes: readonly ColliderBox[] = raycastBlocks
): WorldRaycastHit | null {
  const dirLen = Math.hypot(direction.x, direction.y, direction.z);
  if (dirLen < 1e-8 || maxDistance <= 0) return null;

  const dx = direction.x / dirLen;
  const dy = direction.y / dirLen;
  const dz = direction.z / dirLen;

  const invDx = Math.abs(dx) > 1e-8 ? 1 / dx : Infinity;
  const invDy = Math.abs(dy) > 1e-8 ? 1 / dy : Infinity;
  const invDz = Math.abs(dz) > 1e-8 ? 1 / dz : Infinity;

  let bestDist = maxDistance;
  let hitBox: ColliderBox | null = null;
  let hitNx = 0;
  let hitNy = 0;
  let hitNz = 0;

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];

    let tmin = -Infinity;
    let tmax = Infinity;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    // X slab
    if (invDx === Infinity) {
      if (origin.x < box.min.x || origin.x > box.max.x) continue;
    } else {
      const tx1 = (box.min.x - origin.x) * invDx;
      const tx2 = (box.max.x - origin.x) * invDx;
      const tNearX = tx1 < tx2 ? tx1 : tx2;
      const tFarX = tx1 < tx2 ? tx2 : tx1;
      if (tNearX > tmin) {
        tmin = tNearX;
        nx = dx > 0 ? -1 : 1;
        ny = 0;
        nz = 0;
      }
      if (tFarX < tmax) tmax = tFarX;
      if (tmin > tmax) continue;
    }

    // Y slab
    if (invDy === Infinity) {
      if (origin.y < box.min.y || origin.y > box.max.y) continue;
    } else {
      const ty1 = (box.min.y - origin.y) * invDy;
      const ty2 = (box.max.y - origin.y) * invDy;
      const tNearY = ty1 < ty2 ? ty1 : ty2;
      const tFarY = ty1 < ty2 ? ty2 : ty1;
      if (tNearY > tmin) {
        tmin = tNearY;
        nx = 0;
        ny = dy > 0 ? -1 : 1;
        nz = 0;
      }
      if (tFarY < tmax) tmax = tFarY;
      if (tmin > tmax) continue;
    }

    // Z slab
    if (invDz === Infinity) {
      if (origin.z < box.min.z || origin.z > box.max.z) continue;
    } else {
      const tz1 = (box.min.z - origin.z) * invDz;
      const tz2 = (box.max.z - origin.z) * invDz;
      const tNearZ = tz1 < tz2 ? tz1 : tz2;
      const tFarZ = tz1 < tz2 ? tz2 : tz1;
      if (tNearZ > tmin) {
        tmin = tNearZ;
        nx = 0;
        ny = 0;
        nz = dz > 0 ? -1 : 1;
      }
      if (tFarZ < tmax) tmax = tFarZ;
      if (tmin > tmax) continue;
    }

    if (tmax < 0) continue;
    const hitT = tmin >= 0 ? tmin : 0;
    if (hitT < bestDist) {
      bestDist = hitT;
      hitBox = box;
      hitNx = nx;
      hitNy = ny;
      hitNz = nz;
    }
  }

  if (!hitBox) return null;

  return {
    blockId: hitBox.id,
    distance: bestDist,
    point: {
      x: origin.x + dx * bestDist,
      y: origin.y + dy * bestDist,
      z: origin.z + dz * bestDist,
    },
    normal: { x: hitNx, y: hitNy, z: hitNz },
    surface: hitBox.surface,
    category: hitBox.category,
  };
}
