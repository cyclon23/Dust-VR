import type { Vec3, ZoneId } from '@core/types';

export type WaypointTag =
  | 'spawn_t'
  | 'spawn_ct'
  | 'outside_long'
  | 'outside_b'
  | 'long_doors'
  | 'long_a'
  | 'pit'
  | 'car'
  | 'a_ramp'
  | 'bombsite_a'
  | 'bombsite_b'
  | 'plant_spot'
  | 'short_a'
  | 'catwalk'
  | 'mid'
  | 'suicide'
  | 'ct_mid'
  | 'upper_tunnels'
  | 'lower_tunnels'
  | 'b_doors'
  | 'ct_ramp'
  | 'hold_ct'
  | 'hold_t_postplant';

export interface NavWaypoint {
  readonly id: string;
  readonly position: Readonly<Vec3>;
  readonly zone: ZoneId | null;
  readonly neighbors: readonly string[];
  readonly tags: readonly WaypointTag[];
  /** Preferred look yaw (radians; 0 faces -Z, -PI/2 faces +X) when holding this angle */
  readonly defaultLookYaw?: number;
}

export interface NavGraph {
  readonly waypoints: readonly NavWaypoint[];
  readonly byId: ReadonlyMap<string, NavWaypoint>;
}

export const BOMBSITE_A_PLANT_WAYPOINT_ID = 'site_a_plant';
export const BOMBSITE_B_PLANT_WAYPOINT_ID = 'site_b_plant';

/**
 * CT defensive holds distributed across Bombsite A, Bombsite B, and Mid so every round
 * covers all three classic Dust 2 sectors before dynamically rotating on bomb plant.
 */
export const CT_HOLD_WAYPOINT_IDS: readonly string[] = [
  'long_a_car',
  'site_b_plat',
  'mid_doors_ct',
  'site_a_goose',
  'site_b_doors_inside',
  'short_a_catwalk',
];

export const T_POSTPLANT_HOLD_WAYPOINT_IDS: readonly string[] = [
  'site_a_goose',
  'site_a_short_entry',
  'a_ramp_top',
  'site_a_east',
  'long_a_car',
];

export const T_POSTPLANT_B_HOLD_WAYPOINT_IDS: readonly string[] = [
  'site_b_plat',
  'site_b_car',
  'site_b_doors_inside',
  'site_b_tunnel_exit',
  'site_b_back_east',
];

interface RawWaypointDef {
  id: string;
  position: Vec3;
  zone: ZoneId | null;
  tags: WaypointTag[];
  defaultLookYaw?: number;
}

/**
 * Waypoints verified against the exact solid geometry of `dust2Layout.ts`:
 * T Spawn -> Outside Long -> Long Doors -> Long A / Pit / Car -> A-Ramp
 * -> Bombsite A (plant spot 18, 0.9, -26) <-> Short A / Catwalk <-> CT-to-Site Ramp <-> CT Spawn.
 */
const DUST2_RAW_WAYPOINTS: readonly RawWaypointDef[] = [
  // ---- T Spawn & Outside Long (y = 0.0) ----
  {
    id: 't_spawn_center',
    position: { x: 0.0, y: 0.0, z: 21.5 },
    zone: 'TSpawn',
    tags: ['spawn_t'],
    defaultLookYaw: -0.5,
  },
  {
    id: 'outside_long_south',
    position: { x: 10.5, y: 0.0, z: 18.5 },
    zone: 'TSpawn',
    tags: ['outside_long'],
    defaultLookYaw: -0.7,
  },
  {
    id: 'outside_long_east',
    position: { x: 16.5, y: 0.0, z: 13.5 },
    zone: 'LongA',
    tags: ['outside_long'],
    defaultLookYaw: 0.0,
  },

  // ---- Long Doors (y = 0.0) ----
  {
    id: 'long_doors_south',
    position: { x: 16.5, y: 0.0, z: 9.2 },
    zone: 'LongA',
    tags: ['long_doors'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'long_doors_mid',
    position: { x: 16.6, y: 0.0, z: 5.8 },
    zone: 'LongA',
    tags: ['long_doors'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'long_doors_north',
    position: { x: 16.7, y: 0.0, z: 2.5 },
    zone: 'LongA',
    tags: ['long_doors'],
    defaultLookYaw: 0.0,
  },

  // ---- Long A, Pit & Car (y = 0.0 / Pit y = -1.2) ----
  {
    id: 'long_a_entry',
    position: { x: 16.7, y: 0.0, z: -1.5 },
    zone: 'LongA',
    tags: ['long_a'],
    defaultLookYaw: -0.15,
  },
  {
    id: 'long_a_corner',
    position: { x: 16.5, y: 0.0, z: -5.5 },
    zone: 'LongA',
    tags: ['long_a'],
    defaultLookYaw: -0.1,
  },
  {
    id: 'pit_top',
    position: { x: 24.5, y: 0.0, z: -4.8 },
    zone: 'LongA',
    tags: ['long_a', 'pit'],
    defaultLookYaw: 0.15,
  },
  {
    id: 'pit_ramp',
    position: { x: 24.5, y: -0.6, z: -2.0 },
    zone: 'Pit',
    tags: ['pit'],
    defaultLookYaw: 0.25,
  },
  {
    id: 'pit_floor',
    position: { x: 24.0, y: -1.2, z: 1.0 },
    zone: 'Pit',
    tags: ['pit'],
    defaultLookYaw: 0.25,
  },
  {
    id: 'pit_deep',
    position: { x: 23.8, y: -1.2, z: 4.5 },
    zone: 'Pit',
    tags: ['pit'],
    defaultLookYaw: 0.2,
  },
  {
    id: 'long_a_mid',
    position: { x: 18.0, y: 0.0, z: -10.5 },
    zone: 'LongA',
    tags: ['long_a'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'long_a_car',
    position: { x: 23.2, y: 0.0, z: -13.2 },
    zone: 'LongA',
    tags: ['long_a', 'car', 'hold_ct', 'hold_t_postplant'],
    defaultLookYaw: 2.75, // Faces South-West down Long A toward Long Doors
  },
  {
    id: 'long_a_ramp_base',
    position: { x: 19.5, y: 0.0, z: -14.0 },
    zone: 'LongA',
    tags: ['long_a', 'a_ramp'],
    defaultLookYaw: 0.0,
  },

  // ---- A-Ramp (y = 0.0 -> 0.90) ----
  {
    id: 'a_ramp_mid',
    position: { x: 19.5, y: 0.45, z: -17.0 },
    zone: 'LongA',
    tags: ['a_ramp'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'a_ramp_top',
    position: { x: 19.5, y: 0.9, z: -20.8 },
    zone: 'BombsiteA',
    tags: ['a_ramp', 'bombsite_a', 'hold_ct', 'hold_t_postplant'],
    defaultLookYaw: Math.PI, // Faces South down A-Ramp
  },

  // ---- Bombsite A (elevated y = 0.90) ----
  {
    id: 'site_a_front',
    position: { x: 19.5, y: 0.9, z: -24.2 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'hold_ct'],
    defaultLookYaw: Math.PI, // Watches Long A Ramp
  },
  {
    id: BOMBSITE_A_PLANT_WAYPOINT_ID,
    position: { x: 18.0, y: 0.9, z: -26.0 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'plant_spot'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'site_a_east',
    position: { x: 21.5, y: 0.9, z: -26.0 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'hold_t_postplant'],
    defaultLookYaw: 1.5, // Watches West / Short & CT
  },
  {
    id: 'site_a_goose',
    position: { x: 22.0, y: 0.9, z: -31.2 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'hold_ct', 'hold_t_postplant'],
    defaultLookYaw: 2.8, // Watches Site A / Ramp & Short
  },
  {
    id: 'site_a_back_west',
    position: { x: 15.8, y: 0.9, z: -30.5 },
    zone: 'BombsiteA',
    tags: ['bombsite_a'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'site_a_ct_ramp_top',
    position: { x: 14.0, y: 0.9, z: -29.0 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'ct_ramp'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'site_a_west_lane',
    position: { x: 15.7, y: 0.9, z: -26.5 },
    zone: 'BombsiteA',
    tags: ['bombsite_a'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'site_a_west_front',
    position: { x: 15.7, y: 0.9, z: -23.2 },
    zone: 'BombsiteA',
    tags: ['bombsite_a'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'site_a_short_entry',
    position: { x: 14.8, y: 0.9, z: -21.2 },
    zone: 'BombsiteA',
    tags: ['bombsite_a', 'short_a', 'hold_t_postplant'],
    defaultLookYaw: 1.57, // Faces West down Short A Catwalk
  },

  // ---- Short A / Catwalk & Autostep Stairs (y = 0.90 -> 0.0) ----
  {
    id: 'short_a_catwalk',
    position: { x: 6.5, y: 0.9, z: -20.8 },
    zone: 'ShortA',
    tags: ['short_a', 'hold_ct'],
    defaultLookYaw: -1.57, // Faces East toward Bombsite A
  },
  {
    id: 'short_a_stairs_top',
    position: { x: -1.5, y: 0.9, z: -20.8 },
    zone: 'ShortA',
    tags: ['short_a'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'short_a_stairs_base',
    position: { x: -5.8, y: 0.0, z: -21.0 },
    zone: 'ShortA',
    tags: ['short_a'],
    defaultLookYaw: -1.57,
  },

  // ---- CT-to-Site Ramp & CT Spawn (y = 0.0 -> 0.90) ----
  {
    id: 'ct_ramp_mid',
    position: { x: 10.0, y: 0.45, z: -29.0 },
    zone: 'CTSpawn',
    tags: ['ct_ramp'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'ct_ramp_base',
    position: { x: 6.2, y: 0.0, z: -29.0 },
    zone: 'CTSpawn',
    tags: ['ct_ramp'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'ct_spawn_north',
    position: { x: 2.0, y: 0.0, z: -31.5 },
    zone: 'CTSpawn',
    tags: ['spawn_ct'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'ct_spawn_center',
    position: { x: -2.0, y: 0.0, z: -31.5 },
    zone: 'CTSpawn',
    tags: ['spawn_ct'],
    defaultLookYaw: -1.45,
  },
  {
    id: 'ct_spawn_mid_lane',
    position: { x: 5.5, y: 0.0, z: -25.0 },
    zone: 'CTSpawn',
    tags: ['spawn_ct'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'ct_spawn_west',
    position: { x: -5.8, y: 0.0, z: -25.5 },
    zone: 'CTSpawn',
    tags: ['spawn_ct'],
    defaultLookYaw: 0.0,
  },

  // ---- T Spawn Overlook & Outside B (y = 0.0 / Overlook y = 0.90) ----
  {
    id: 't_spawn_south_west',
    position: { x: -5.0, y: 0.0, z: 25.5 },
    zone: 'TSpawn',
    tags: ['spawn_t'],
    defaultLookYaw: 1.57,
  },
  {
    id: 't_spawn_overlook_stairs_east',
    position: { x: -4.8, y: 0.0, z: 20.1 },
    zone: 'TSpawn',
    tags: ['spawn_t'],
    defaultLookYaw: 1.57,
  },
  {
    id: 't_spawn_overlook',
    position: { x: -10.5, y: 0.9, z: 20.1 },
    zone: 'TSpawn',
    tags: ['spawn_t', 'suicide'],
    defaultLookYaw: 0.0, // Looks straight North down Suicide -> Mid Doors slit
  },
  {
    id: 't_spawn_overlook_stairs_west',
    position: { x: -17.2, y: 0.0, z: 21.5 },
    zone: 'TSpawn',
    tags: ['outside_b'],
    defaultLookYaw: 1.57,
  },
  {
    id: 'outside_b_south',
    position: { x: -18.0, y: 0.0, z: 25.5 },
    zone: 'TSpawn',
    tags: ['outside_b'],
    defaultLookYaw: 1.57,
  },
  {
    id: 'outside_b_west',
    position: { x: -26.0, y: 0.0, z: 22.0 },
    zone: 'TSpawn',
    tags: ['outside_b'],
    defaultLookYaw: 0.2,
  },
  {
    id: 'outside_b_mid_lane',
    position: { x: -25.5, y: 0.0, z: 14.5 },
    zone: 'TSpawn',
    tags: ['outside_b'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'outside_b_connector',
    position: { x: -20.5, y: 0.0, z: 13.5 },
    zone: 'TSpawn',
    tags: ['outside_b'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'outside_b_to_mid',
    position: { x: -20.5, y: 0.0, z: 9.8 },
    zone: 'TSpawn',
    tags: ['outside_b', 'mid'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'outside_b_tunnels_entry',
    position: { x: -29.5, y: 0.0, z: 13.0 },
    zone: 'TSpawn',
    tags: ['outside_b', 'upper_tunnels'],
    defaultLookYaw: 0.0,
  },

  // ---- Mid, Suicide, Top Mid, Mid Doors & Catwalk ----
  {
    id: 'top_mid_east_lane',
    position: { x: -0.3, y: 0.0, z: 14.5 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'top_mid_east',
    position: { x: -0.3, y: 0.0, z: 8.5 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'suicide_south',
    position: { x: -10.5, y: 0.0, z: 16.5 },
    zone: 'Mid',
    tags: ['mid', 'suicide'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'suicide_north',
    position: { x: -10.5, y: 0.0, z: 10.5 },
    zone: 'Mid',
    tags: ['mid', 'suicide'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'top_mid_west',
    position: { x: -14.5, y: 0.0, z: 9.8 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'top_mid_center',
    position: { x: -10.5, y: 0.0, z: 6.0 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'mid_center',
    position: { x: -10.5, y: 0.0, z: -3.5 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'mid_lower_junction',
    position: { x: -13.5, y: 0.0, z: -6.8 },
    zone: 'Mid',
    tags: ['mid', 'lower_tunnels'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'mid_doors_south',
    position: { x: -8.2, y: 0.0, z: -10.2 },
    zone: 'Mid',
    tags: ['mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'mid_doors_gap',
    position: { x: -8.2, y: 0.0, z: -13.0 },
    zone: 'Mid',
    tags: ['mid', 'ct_mid'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'mid_doors_ct',
    position: { x: -8.2, y: 0.0, z: -16.8 },
    zone: 'CTMid',
    tags: ['ct_mid', 'hold_ct'],
    defaultLookYaw: Math.PI, // Watches South through Mid Doors
  },
  {
    id: 'catwalk_stairs_base',
    position: { x: -0.2, y: 0.0, z: 2.2 },
    zone: 'Mid',
    tags: ['mid', 'catwalk'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'catwalk_stairs_top',
    position: { x: 0.0, y: 0.9, z: -2.5 },
    zone: 'Mid',
    tags: ['catwalk', 'short_a'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'catwalk_mid',
    position: { x: 0.0, y: 0.9, z: -11.5 },
    zone: 'Mid',
    tags: ['catwalk', 'short_a'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'catwalk_north',
    position: { x: 0.0, y: 0.9, z: -20.8 },
    zone: 'ShortA',
    tags: ['catwalk', 'short_a'],
    defaultLookYaw: -1.57,
  },

  // ---- Upper & Lower Tunnels (Upper y = 0.90 / Lower y = 0.0) ----
  {
    id: 'upper_tunnels_south',
    position: { x: -29.5, y: 0.9, z: 7.5 },
    zone: 'UpperTunnels',
    tags: ['upper_tunnels'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'upper_tunnels_mid',
    position: { x: -29.0, y: 0.9, z: 0.0 },
    zone: 'UpperTunnels',
    tags: ['upper_tunnels'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'upper_tunnels_junction',
    position: { x: -27.8, y: 0.9, z: -6.8 },
    zone: 'UpperTunnels',
    tags: ['upper_tunnels', 'lower_tunnels'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'upper_tunnels_north',
    position: { x: -29.3, y: 0.9, z: -12.4 },
    zone: 'UpperTunnels',
    tags: ['upper_tunnels'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'lower_tunnels_mid',
    position: { x: -20.0, y: 0.0, z: -6.8 },
    zone: 'LowerTunnels',
    tags: ['lower_tunnels'],
    defaultLookYaw: -1.57,
  },

  // ---- CT Mid & B Doors ----
  {
    id: 'ct_mid_south',
    position: { x: -10.8, y: 0.0, z: -21.5 },
    zone: 'CTMid',
    tags: ['ct_mid'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'ct_mid_north',
    position: { x: -10.5, y: 0.0, z: -29.0 },
    zone: 'CTMid',
    tags: ['ct_mid'],
    defaultLookYaw: 1.57,
  },
  {
    id: 'b_doors_ct',
    position: { x: -15.0, y: 0.0, z: -22.2 },
    zone: 'CTMid',
    tags: ['ct_mid', 'b_doors'],
    defaultLookYaw: 1.57,
  },
  {
    id: 'b_doors_gap',
    position: { x: -17.2, y: 0.0, z: -22.2 },
    zone: 'CTMid',
    tags: ['b_doors'],
    defaultLookYaw: 1.57,
  },

  // ---- Bombsite B Complete (y = 0.0 / Back Plat y = 0.90) ----
  {
    id: 'site_b_tunnel_exit',
    position: { x: -29.3, y: 0.0, z: -18.5 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'hold_t_postplant'],
    defaultLookYaw: 0.0,
  },
  {
    id: 'site_b_car',
    position: { x: -30.5, y: 0.0, z: -22.8 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'car', 'hold_t_postplant'],
    defaultLookYaw: -1.3, // Watches B Doors / Window
  },
  {
    id: 'site_b_west_lane',
    position: { x: -30.5, y: 0.0, z: -27.2 },
    zone: 'BombsiteB',
    tags: ['bombsite_b'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'site_b_south_mid',
    position: { x: -25.8, y: 0.0, z: -21.2 },
    zone: 'BombsiteB',
    tags: ['bombsite_b'],
    defaultLookYaw: -1.2,
  },
  {
    id: 'site_b_doors_inside',
    position: { x: -19.6, y: 0.0, z: -22.2 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'b_doors', 'hold_ct', 'hold_t_postplant'],
    defaultLookYaw: 1.57, // Watches B Tunnels / Site B
  },
  {
    id: 'site_b_back_east',
    position: { x: -20.8, y: 0.0, z: -27.2 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'hold_t_postplant'],
    defaultLookYaw: 1.8,
  },
  {
    id: BOMBSITE_B_PLANT_WAYPOINT_ID,
    position: { x: -27.0, y: 0.0, z: -27.2 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'plant_spot'],
    defaultLookYaw: -1.57,
  },
  {
    id: 'site_b_plat_stairs_base',
    position: { x: -22.5, y: 0.0, z: -31.9 },
    zone: 'BombsiteB',
    tags: ['bombsite_b'],
    defaultLookYaw: Math.PI,
  },
  {
    id: 'site_b_plat',
    position: { x: -28.5, y: 0.9, z: -31.9 },
    zone: 'BombsiteB',
    tags: ['bombsite_b', 'hold_ct', 'hold_t_postplant'],
    defaultLookYaw: Math.PI, // Watches South toward B Tunnels & Big Box
  },
];

/**
 * Undirected walkable edges connecting the waypoints above.
 * Every segment stays on walkable floors/ramps/stairs and avoids all walls/crates.
 */
const DUST2_EDGES: readonly (readonly [string, string])[] = [
  // T Spawn -> Outside Long -> Long Doors
  ['t_spawn_center', 'outside_long_south'],
  ['outside_long_south', 'outside_long_east'],
  ['outside_long_east', 'long_doors_south'],
  ['long_doors_south', 'long_doors_mid'],
  ['long_doors_mid', 'long_doors_north'],

  // Long Doors -> Long A
  ['long_doors_north', 'long_a_entry'],
  ['long_a_entry', 'long_a_corner'],
  ['long_a_corner', 'long_a_mid'],
  ['long_a_mid', 'long_a_ramp_base'],

  // Long A <-> Pit
  ['long_a_corner', 'pit_top'],
  ['pit_top', 'pit_ramp'],
  ['pit_ramp', 'pit_floor'],
  ['pit_floor', 'pit_deep'],

  // Long A <-> Car
  ['long_a_mid', 'long_a_car'],
  ['long_a_car', 'long_a_ramp_base'],

  // Long A -> A-Ramp -> Bombsite A
  ['long_a_ramp_base', 'a_ramp_mid'],
  ['a_ramp_mid', 'a_ramp_top'],

  // Bombsite A internal mesh (routes around default crates, ramp cover & short cover)
  ['a_ramp_top', 'site_a_front'],
  ['a_ramp_top', 'site_a_east'],
  ['a_ramp_top', 'site_a_short_entry'],
  ['site_a_front', 'site_a_plant'],
  ['site_a_front', 'site_a_east'],
  ['site_a_front', 'site_a_short_entry'],
  ['site_a_plant', 'site_a_east'],
  ['site_a_east', 'site_a_goose'],
  ['site_a_goose', 'site_a_back_west'],
  ['site_a_back_west', 'site_a_ct_ramp_top'],
  ['site_a_ct_ramp_top', 'site_a_west_lane'],
  ['site_a_west_lane', 'site_a_west_front'],
  ['site_a_west_front', 'site_a_front'],
  ['site_a_west_front', 'site_a_short_entry'],

  // Bombsite A <-> Short A / Catwalk <-> CT Spawn
  ['site_a_short_entry', 'short_a_catwalk'],
  ['short_a_catwalk', 'short_a_stairs_top'],
  ['short_a_stairs_top', 'short_a_stairs_base'],
  ['short_a_stairs_base', 'ct_spawn_west'],
  ['ct_spawn_west', 'ct_spawn_center'],
  ['ct_spawn_west', 'ct_spawn_mid_lane'],

  // Bombsite A <-> CT-to-Site Ramp <-> CT Spawn
  ['site_a_ct_ramp_top', 'ct_ramp_mid'],
  ['ct_ramp_mid', 'ct_ramp_base'],
  ['ct_ramp_base', 'ct_spawn_north'],
  ['ct_ramp_base', 'ct_spawn_mid_lane'],
  ['ct_spawn_north', 'ct_spawn_center'],

  // T Spawn <-> Overlook <-> Outside B <-> Upper Tunnels
  ['t_spawn_center', 't_spawn_south_west'],
  ['t_spawn_center', 't_spawn_overlook_stairs_east'],
  ['t_spawn_overlook_stairs_east', 't_spawn_overlook'],
  ['t_spawn_overlook', 't_spawn_overlook_stairs_west'],
  ['t_spawn_overlook', 'suicide_south'],
  ['t_spawn_overlook_stairs_west', 'outside_b_south'],
  ['t_spawn_south_west', 'outside_b_south'],
  ['outside_b_south', 'outside_b_west'],
  ['outside_b_west', 'outside_b_mid_lane'],
  ['outside_b_mid_lane', 'outside_b_tunnels_entry'],
  ['outside_b_mid_lane', 'outside_b_connector'],
  ['outside_b_connector', 'outside_b_to_mid'],
  ['outside_b_to_mid', 'top_mid_west'],

  // T Spawn <-> Top Mid / Suicide / Mid / Mid Doors / CT Mid
  ['t_spawn_center', 'top_mid_east_lane'],
  ['top_mid_east_lane', 'top_mid_east'],
  ['top_mid_east', 'suicide_north'],
  ['top_mid_east', 'catwalk_stairs_base'],
  ['suicide_south', 'suicide_north'],
  ['top_mid_west', 'suicide_north'],
  ['top_mid_west', 'top_mid_center'],
  ['suicide_north', 'top_mid_center'],
  ['top_mid_center', 'mid_center'],
  ['mid_center', 'catwalk_stairs_base'],
  ['mid_center', 'mid_lower_junction'],
  ['mid_center', 'mid_doors_south'],
  ['mid_lower_junction', 'mid_doors_south'],
  ['mid_doors_south', 'mid_doors_gap'],
  ['mid_doors_gap', 'mid_doors_ct'],

  // Top Mid <-> Catwalk <-> Short A / Bombsite A
  ['catwalk_stairs_base', 'catwalk_stairs_top'],
  ['catwalk_stairs_top', 'catwalk_mid'],
  ['catwalk_mid', 'catwalk_north'],
  ['catwalk_north', 'short_a_stairs_top'],
  ['catwalk_north', 'short_a_catwalk'],

  // Outside B <-> Upper Tunnels <-> Lower Tunnels <-> Mid
  ['outside_b_tunnels_entry', 'upper_tunnels_south'],
  ['upper_tunnels_south', 'upper_tunnels_mid'],
  ['upper_tunnels_mid', 'upper_tunnels_junction'],
  ['upper_tunnels_junction', 'lower_tunnels_mid'],
  ['lower_tunnels_mid', 'mid_lower_junction'],
  ['upper_tunnels_junction', 'upper_tunnels_north'],
  ['upper_tunnels_north', 'site_b_tunnel_exit'],

  // CT Mid <-> CT Spawn / Short A / Mid Doors / B Doors
  ['mid_doors_ct', 'ct_mid_south'],
  ['ct_mid_south', 'short_a_stairs_base'],
  ['ct_mid_south', 'ct_spawn_west'],
  ['ct_mid_south', 'ct_mid_north'],
  ['ct_mid_north', 'ct_spawn_west'],
  ['ct_mid_north', 'ct_spawn_center'],
  ['ct_mid_south', 'b_doors_ct'],
  ['b_doors_ct', 'b_doors_gap'],
  ['b_doors_gap', 'site_b_doors_inside'],

  // Bombsite B internal mesh (routes cleanly around B Car, Double Stack, Closet crate & Back Plat)
  ['site_b_tunnel_exit', 'site_b_car'],
  ['site_b_tunnel_exit', 'site_b_south_mid'],
  ['site_b_car', 'site_b_west_lane'],
  ['site_b_west_lane', 'site_b_plant'],
  ['site_b_south_mid', 'site_b_doors_inside'],
  ['site_b_doors_inside', 'site_b_back_east'],
  ['site_b_back_east', 'site_b_plant'],
  ['site_b_back_east', 'site_b_plat_stairs_base'],
  ['site_b_plat_stairs_base', 'site_b_plat'],
];

export function distance3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function buildNavGraph(
  rawWaypoints: readonly RawWaypointDef[],
  edges: readonly (readonly [string, string])[]
): NavGraph {
  const neighborSets = new Map<string, Set<string>>();
  for (let i = 0; i < rawWaypoints.length; i++) {
    neighborSets.set(rawWaypoints[i].id, new Set<string>());
  }

  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    const setA = neighborSets.get(a);
    const setB = neighborSets.get(b);
    if (setA && setB) {
      setA.add(b);
      setB.add(a);
    }
  }

  const waypoints: NavWaypoint[] = rawWaypoints.map((w) => ({
    id: w.id,
    position: { x: w.position.x, y: w.position.y, z: w.position.z },
    zone: w.zone,
    neighbors: Array.from(neighborSets.get(w.id) ?? []),
    tags: [...w.tags],
    defaultLookYaw: w.defaultLookYaw,
  }));

  const byId = new Map<string, NavWaypoint>();
  for (let i = 0; i < waypoints.length; i++) {
    byId.set(waypoints[i].id, waypoints[i]);
  }

  return { waypoints, byId };
}

export const DUST2_NAV_GRAPH: NavGraph = buildNavGraph(DUST2_RAW_WAYPOINTS, DUST2_EDGES);

export function getWaypoint(id: string, graph: NavGraph = DUST2_NAV_GRAPH): NavWaypoint | undefined {
  return graph.byId.get(id);
}

export function getWaypointsByTag(
  tag: WaypointTag,
  graph: NavGraph = DUST2_NAV_GRAPH
): NavWaypoint[] {
  const result: NavWaypoint[] = [];
  for (let i = 0; i < graph.waypoints.length; i++) {
    const wp = graph.waypoints[i];
    if (wp.tags.includes(tag)) {
      result.push(wp);
    }
  }
  return result;
}

/**
 * Finds the closest waypoint to a world position.
 * Weights vertical separation slightly higher so elevated decks (Catwalk / Bombsite A)
 * prefer waypoints on the same elevation rather than directly underneath.
 */
export function findNearestWaypoint(
  pos: Vec3,
  graph: NavGraph = DUST2_NAV_GRAPH
): NavWaypoint {
  let best = graph.waypoints[0];
  let bestScore = Infinity;

  for (let i = 0; i < graph.waypoints.length; i++) {
    const wp = graph.waypoints[i];
    const dx = wp.position.x - pos.x;
    const dy = (wp.position.y - pos.y) * 2.5;
    const dz = wp.position.z - pos.z;
    const score = dx * dx + dy * dy + dz * dz;
    if (score < bestScore) {
      bestScore = score;
      best = wp;
    }
  }

  return best;
}

/**
 * A* shortest-path search over the navigation graph using 3D Euclidean distance.
 * Returns an ordered array of waypoint IDs `[fromId, ..., toId]`, or `[]` if unreachable.
 */
export function findPath(
  fromId: string,
  toId: string,
  graph: NavGraph = DUST2_NAV_GRAPH
): string[] {
  const start = graph.byId.get(fromId);
  const goal = graph.byId.get(toId);
  if (!start || !goal) return [];
  if (fromId === toId) return [fromId];

  const openSet = new Set<string>([fromId]);
  const closedSet = new Set<string>();
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[fromId, 0]]);
  const fScore = new Map<string, number>([[fromId, distance3D(start.position, goal.position)]]);

  while (openSet.size > 0) {
    let currentId: string | null = null;
    let lowestF = Infinity;

    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        currentId = id;
      }
    }

    if (currentId === null) break;

    if (currentId === toId) {
      const path: string[] = [currentId];
      let cursor = currentId;
      while (cameFrom.has(cursor)) {
        cursor = cameFrom.get(cursor)!;
        path.push(cursor);
      }
      path.reverse();
      return path;
    }

    openSet.delete(currentId);
    closedSet.add(currentId);

    const currentWp = graph.byId.get(currentId);
    if (!currentWp) continue;
    const currentG = gScore.get(currentId) ?? Infinity;

    for (let i = 0; i < currentWp.neighbors.length; i++) {
      const neighborId = currentWp.neighbors[i];
      if (closedSet.has(neighborId)) continue;

      const neighborWp = graph.byId.get(neighborId);
      if (!neighborWp) continue;

      const tentativeG = currentG + distance3D(currentWp.position, neighborWp.position);
      const existingG = gScore.get(neighborId) ?? Infinity;

      if (tentativeG < existingG) {
        cameFrom.set(neighborId, currentId);
        gScore.set(neighborId, tentativeG);
        fScore.set(neighborId, tentativeG + distance3D(neighborWp.position, goal.position));
        openSet.add(neighborId);
      }
    }
  }

  return [];
}

/**
 * Utility returning all unique undirected edges of a graph (for verification & debug visualization).
 */
export function getUniqueNavEdges(
  graph: NavGraph = DUST2_NAV_GRAPH
): Array<{ from: NavWaypoint; to: NavWaypoint }> {
  const seen = new Set<string>();
  const result: Array<{ from: NavWaypoint; to: NavWaypoint }> = [];

  for (let i = 0; i < graph.waypoints.length; i++) {
    const a = graph.waypoints[i];
    for (let j = 0; j < a.neighbors.length; j++) {
      const bId = a.neighbors[j];
      const key = a.id < bId ? `${a.id}|${bId}` : `${bId}|${a.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const b = graph.byId.get(bId);
      if (b) {
        result.push({ from: a, to: b });
      }
    }
  }

  return result;
}
