import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Dust2MaterialKey } from './dust2Layout';
import { createGraffitiTexture } from '@world/materials/pbrTextures';

interface TransformSpec {
  pos: readonly [number, number, number];
  scale: readonly [number, number, number];
  rot?: readonly [number, number, number];
  color?: string;
}

interface CarPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  rollTilt: number;
}

interface GraffitiPlacement {
  id: string;
  key: 'arrowA' | 'arrowB' | 'siteA' | 'siteB';
  pos: readonly [number, number, number];
  rotY: number;
  size: readonly [number, number];
}

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _parentMat = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();
const _color = new THREE.Color();

function applyTransforms(mesh: THREE.InstancedMesh | null, items: readonly TransformSpec[]): void {
  if (!mesh) return;
  let hasColors = false;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    _pos.set(it.pos[0], it.pos[1], it.pos[2]);
    if (it.rot) {
      _euler.set(it.rot[0], it.rot[1], it.rot[2], 'XYZ');
      _quat.setFromEuler(_euler);
    } else {
      _quat.identity();
    }
    _scale.set(it.scale[0], it.scale[1], it.scale[2]);
    _mat.compose(_pos, _quat, _scale);
    mesh.setMatrixAt(i, _mat);
    if (it.color) {
      _color.set(it.color);
      mesh.setColorAt(i, _color);
      hasColors = true;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (hasColors && mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.computeBoundingSphere();
}

function composeLocalTransform(
  parentPos: readonly [number, number, number],
  parentEuler: readonly [number, number, number],
  localPos: readonly [number, number, number],
  localScale: readonly [number, number, number],
  localEuler: readonly [number, number, number] = [0, 0, 0],
  color?: string
): TransformSpec {
  _pos.set(parentPos[0], parentPos[1], parentPos[2]);
  _euler.set(parentEuler[0], parentEuler[1], parentEuler[2], 'YXZ');
  _quat.setFromEuler(_euler);
  _scale.set(1, 1, 1);
  _parentMat.compose(_pos, _quat, _scale);

  _pos.set(localPos[0], localPos[1], localPos[2]);
  _euler.set(localEuler[0], localEuler[1], localEuler[2], 'XYZ');
  _quat.setFromEuler(_euler);
  _scale.set(localScale[0], localScale[1], localScale[2]);
  _localMat.compose(_pos, _quat, _scale);

  _mat.multiplyMatrices(_parentMat, _localMat);
  const outPos = new THREE.Vector3();
  const outQuat = new THREE.Quaternion();
  const outScale = new THREE.Vector3();
  _mat.decompose(outPos, outQuat, outScale);
  const outEuler = new THREE.Euler().setFromQuaternion(outQuat, 'XYZ');

  return {
    pos: [outPos.x, outPos.y, outPos.z],
    scale: [outScale.x, outScale.y, outScale.z],
    rot: [outEuler.x, outEuler.y, outEuler.z],
    color,
  };
}

function buildCableTransform(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  radius = 0.022
): TransformSpec {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const mx = (a[0] + b[0]) * 0.5;
  const my = (a[1] + b[1]) * 0.5;
  const mz = (a[2] + b[2]) * 0.5;

  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');

  return {
    pos: [mx, my, mz],
    scale: [radius, len, radius],
    rot: [e.x, e.y, e.z],
  };
}

/**
 * Generates arched Moroccan parapet cornices, pilasters, door arches, high mashrabiya windows,
 * overhead utility poles & cables, 2 detailed burnt-out Dust 2 cars (Long A & Bombsite B),
 * non-blocking InstancedMesh props (barrels, sandbags, tires, rubble, market awnings,
 * exterior date palms, wall AC/electrical boxes & lanterns, wooden pallets, terracotta jars,
 * soft ground contact AO strips), spray-paint wall graffiti, warm interior tunnel lamps,
 * and a 360° distant desert city/dune skyline.
 *
 * Budget: 34 draw calls total (27 InstancedMeshes + 7 graffiti decals; heavy instancing + shared PBR).
 */
export interface Dust2ArchitectureProps {
  materials: Record<Dust2MaterialKey, THREE.MeshStandardMaterial>;
}

// ============================================================================
// 1. ARCHITECTURAL CORNICES, PILASTERS & ARCHES (sandstoneTrim PBR)
// ============================================================================
const CORNICE_AND_PILASTER_TRANSFORMS: readonly TransformSpec[] = [
  // Wall top cornices (parapet caps)
  { pos: [-7.0, 5.62, 27.5], scale: [60.6, 0.28, 1.35] }, // South perimeter cap
  { pos: [-4.5, 5.62, -35.0], scale: [65.6, 0.28, 1.35] }, // North perimeter cap
  { pos: [-36.5, 5.62, -3.75], scale: [1.35, 0.28, 64.0] }, // West perimeter cap
  { pos: [27.5, 5.62, -19.5], scale: [1.35, 0.28, 31.4] }, // East north perimeter cap
  { pos: [22.5, 5.62, 18.0], scale: [1.35, 0.28, 20.4] }, // East south perimeter cap
  { pos: [16.75, 4.92, 5.85], scale: [10.9, 0.26, 7.9] }, // Long Doors house cornice
  { pos: [-5.5, 4.92, 14.5], scale: [6.4, 0.26, 6.4] }, // Suicide East cornice
  { pos: [-15.0, 4.92, 14.5], scale: [5.4, 0.26, 6.4] }, // Suicide West cornice
  { pos: [-9.5, 4.92, -13.0], scale: [15.4, 0.26, 1.15] }, // Mid Doors wall cornice
  { pos: [-20.7, 4.92, 1.8], scale: [7.8, 0.26, 13.2] }, // Tunnels-Mid South building cap
  { pos: [-20.7, 4.92, -13.1], scale: [7.8, 0.26, 8.6] }, // Tunnels-Mid North building cap
  { pos: [-29.9, 4.72, -2.6], scale: [12.5, 0.26, 28.8] }, // Upper Tunnels roof cornice
  { pos: [-17.2, 5.62, -25.8], scale: [1.15, 0.28, 17.8] }, // B East wall cornice

  // Stepped Moroccan crenellations along Central Building & B walls
  { pos: [6.75, 5.72, 10.7], scale: [9.2, 0.45, 0.45] },
  { pos: [6.75, 5.72, -13.7], scale: [9.2, 0.45, 0.45] },
  { pos: [-27.0, 5.95, -34.8], scale: [12.0, 0.45, 0.45] },
  { pos: [20.0, 5.95, -34.8], scale: [11.0, 0.45, 0.45] },
  { pos: [-10.5, 5.05, 17.0], scale: [4.2, 0.45, 0.5] },

  // Architectural corner buttresses & archway jamb pilasters (flush to walls, never blocking paths)
  { pos: [14.4, 2.25, 9.2], scale: [0.42, 4.5, 1.05] }, // Long Doors South left pilaster
  { pos: [18.6, 2.25, 9.2], scale: [0.42, 4.5, 1.05] }, // Long Doors South right pilaster
  { pos: [14.1, 2.25, 2.5], scale: [0.42, 4.5, 1.05] }, // Long Doors North left pilaster
  { pos: [19.1, 2.25, 2.5], scale: [0.42, 4.5, 1.05] }, // Long Doors North right pilaster
  { pos: [-12.6, 2.4, 17.0], scale: [0.5, 4.8, 1.1] }, // Suicide South left jamb
  { pos: [-8.4, 2.4, 17.0], scale: [0.5, 4.8, 1.1] }, // Suicide South right jamb
  { pos: [-12.6, 2.4, 12.0], scale: [0.5, 4.8, 1.1] }, // Suicide North left jamb
  { pos: [-8.4, 2.4, 12.0], scale: [0.5, 4.8, 1.1] }, // Suicide North right jamb
  { pos: [-13.1, 2.4, -13.0], scale: [0.5, 4.8, 1.1] }, // Mid Doors West jamb
  { pos: [-7.3, 2.4, -13.0], scale: [0.5, 4.8, 1.1] }, // Mid Doors East jamb
  { pos: [-5.5, 2.75, -34.3], scale: [1.3, 5.5, 0.9] }, // CT Spawn Arch North pier
  { pos: [-5.5, 2.75, -23.3], scale: [1.3, 5.5, 0.9] }, // CT Spawn Arch South pier
  { pos: [-31.6, 2.3, 11.4], scale: [0.48, 4.6, 1.05] }, // Upper Tunnels South West jamb
  { pos: [-27.4, 2.3, 11.4], scale: [0.48, 4.6, 1.05] }, // Upper Tunnels South East jamb
  { pos: [-31.6, 2.5, -17.0], scale: [0.48, 5.0, 1.05] }, // B Tunnels Exit West jamb
  { pos: [-27.1, 2.5, -17.0], scale: [0.48, 5.0, 1.05] }, // B Tunnels Exit East jamb
  { pos: [-17.2, 2.4, -4.6], scale: [1.05, 4.8, 0.45] }, // Lower Tunnels Exit South jamb
  { pos: [-17.2, 2.4, -9.0], scale: [1.05, 4.8, 0.45] }, // Lower Tunnels Exit North jamb
  { pos: [-17.2, 2.75, -20.1], scale: [1.05, 5.5, 0.45] }, // B Doors South jamb
  { pos: [-17.2, 2.75, -24.3], scale: [1.05, 5.5, 0.45] }, // B Doors North jamb
  { pos: [-17.2, 1.75, -27.0], scale: [1.0, 2.0, 0.25] }, // B Window South trim
  { pos: [-17.2, 1.75, -29.8], scale: [1.0, 2.0, 0.25] }, // B Window North trim
  { pos: [-17.2, 0.88, -28.4], scale: [1.05, 0.12, 3.0] }, // B Window sill lip
  { pos: [-14.0, 1.5, 18.6], scale: [0.55, 2.2, 0.55] }, // T Spawn Overlook West pillar
  { pos: [-7.0, 1.5, 18.6], scale: [0.55, 2.2, 0.55] }, // T Spawn Overlook East pillar
  // Upper Tunnels interior wall ribs (vault bays)
  { pos: [-35.8, 2.6, 5.0], scale: [0.6, 3.5, 0.7] },
  { pos: [-35.8, 2.6, -2.0], scale: [0.6, 3.5, 0.7] },
  { pos: [-35.8, 2.6, -10.0], scale: [0.6, 3.5, 0.7] },
  { pos: [-24.6, 2.6, 5.0], scale: [0.6, 3.5, 0.7] },
  { pos: [-24.6, 2.6, -2.0], scale: [0.6, 3.5, 0.7] },
];

// True semicircular Moroccan arches (unit TorusGeometry radius=1, tube=0.14, arc=Math.PI)
const ARCH_TRANSFORMS: readonly TransformSpec[] = [
  { pos: [16.5, 2.7, 9.2], scale: [1.95, 1.05, 2.2] }, // Long Doors South arch
  { pos: [16.6, 2.7, 2.5], scale: [2.35, 1.05, 2.2] }, // Long Doors North arch
  { pos: [-10.5, 3.1, 17.0], scale: [1.95, 1.0, 2.2] }, // Suicide South arch
  { pos: [-10.5, 3.1, 12.0], scale: [1.95, 1.0, 2.2] }, // Suicide North arch
  { pos: [-10.2, 2.75, -13.0], scale: [2.75, 1.05, 2.2] }, // Mid Doors arch
  { pos: [-5.5, 2.7, -28.8], scale: [5.1, 1.55, 2.8], rot: [0, Math.PI / 2, 0] }, // CT Spawn grand archway
  { pos: [-29.5, 2.75, 11.4], scale: [1.95, 1.0, 2.2] }, // Upper Tunnels South entry arch
  { pos: [-29.9, 3.25, 5.0], scale: [5.4, 1.05, 2.2] }, // Upper Tunnels interior vault rib 1
  { pos: [-29.9, 3.25, -2.0], scale: [5.4, 1.05, 2.2] }, // Upper Tunnels interior vault rib 2
  { pos: [-29.35, 2.75, -17.0], scale: [2.1, 1.05, 2.2] }, // B Tunnels exit arch
  { pos: [-17.2, 2.75, -6.8], scale: [2.15, 1.0, 2.2], rot: [0, Math.PI / 2, 0] }, // Lower Tunnels Mid arch
  { pos: [-17.2, 2.8, -22.2], scale: [1.95, 1.05, 2.2], rot: [0, Math.PI / 2, 0] }, // B Doors arch
];

// ============================================================================
// 2. HIGH MASHRABIYA WINDOWS & CARVED WOODEN LATTICES / BALCONIES
// ============================================================================
const WINDOW_RECESS_TRANSFORMS: readonly TransformSpec[] = [
  // Central Building East face (overlooking Long A)
  { pos: [11.52, 3.65, -8.5], scale: [0.12, 1.25, 0.95] },
  { pos: [11.52, 3.65, -2.0], scale: [0.12, 1.25, 0.95] },
  { pos: [11.52, 3.65, 4.5], scale: [0.12, 1.25, 0.95] },
  // Central Building West face (overlooking Catwalk & Mid)
  { pos: [1.98, 3.65, -9.0], scale: [0.12, 1.25, 0.95] },
  { pos: [1.98, 3.65, -2.5], scale: [0.12, 1.25, 0.95] },
  { pos: [1.98, 3.65, 5.0], scale: [0.12, 1.25, 0.95] },
  // Long A East perimeter facade
  { pos: [26.98, 3.7, -14.0], scale: [0.12, 1.25, 0.95] },
  { pos: [26.98, 3.7, -23.0], scale: [0.12, 1.25, 0.95] },
  { pos: [26.98, 3.7, -30.0], scale: [0.12, 1.25, 0.95] },
  // North perimeter above Site A, CT Spawn & Site B
  { pos: [17.5, 3.8, -34.48], scale: [1.0, 1.25, 0.12] },
  { pos: [23.0, 3.8, -34.48], scale: [1.0, 1.25, 0.12] },
  { pos: [-1.5, 3.8, -34.48], scale: [1.0, 1.25, 0.12] },
  { pos: [-22.5, 3.8, -34.48], scale: [1.0, 1.25, 0.12] },
  { pos: [-31.5, 3.8, -34.48], scale: [1.0, 1.25, 0.12] },
  // Bombsite B West & East facades
  { pos: [-35.98, 3.7, -21.0], scale: [0.12, 1.25, 0.95] },
  { pos: [-35.98, 3.7, -28.0], scale: [0.12, 1.25, 0.95] },
  { pos: [-17.62, 3.7, -18.6], scale: [0.12, 1.15, 0.85] },
  // Suicide & Tunnels-Mid facades facing Mid
  { pos: [-16.98, 3.55, 2.0], scale: [0.12, 1.2, 0.9] },
  { pos: [-16.98, 3.55, -2.5], scale: [0.12, 1.2, 0.9] },
  { pos: [-5.5, 3.5, 17.52], scale: [0.95, 1.2, 0.12] },
  { pos: [-15.0, 3.5, 17.52], scale: [0.95, 1.2, 0.12] },
  // T Spawn South wall high windows
  { pos: [-2.0, 3.8, 26.98], scale: [1.0, 1.2, 0.12] },
  { pos: [6.0, 3.8, 26.98], scale: [1.0, 1.2, 0.12] },
  { pos: [-24.0, 3.8, 26.98], scale: [1.0, 1.2, 0.12] },
];

function buildLatticeAndBalconyTransforms(): TransformSpec[] {
  const result: TransformSpec[] = [];
  for (let i = 0; i < WINDOW_RECESS_TRANSFORMS.length; i++) {
    const w = WINDOW_RECESS_TRANSFORMS[i];
    const alongZ = w.scale[0] < w.scale[2];
    if (alongZ) {
      // Wooden sill/balcony ledge + top lintel + vertical mullion
      result.push({
        pos: [w.pos[0], w.pos[1] - 0.66, w.pos[2]],
        scale: [0.34, 0.12, w.scale[2] + 0.24],
      });
      result.push({
        pos: [w.pos[0], w.pos[1] + 0.64, w.pos[2]],
        scale: [0.22, 0.1, w.scale[2] + 0.18],
      });
      result.push({
        pos: [w.pos[0], w.pos[1], w.pos[2]],
        scale: [0.18, w.scale[1], 0.08],
      });
    } else {
      result.push({
        pos: [w.pos[0], w.pos[1] - 0.66, w.pos[2]],
        scale: [w.scale[0] + 0.24, 0.12, 0.34],
      });
      result.push({
        pos: [w.pos[0], w.pos[1] + 0.64, w.pos[2]],
        scale: [w.scale[0] + 0.18, 0.1, 0.22],
      });
      result.push({
        pos: [w.pos[0], w.pos[1], w.pos[2]],
        scale: [0.08, w.scale[1], 0.18],
      });
    }
  }
  return result;
}

// ============================================================================
// 3. OVERHEAD UTILITY POLES & AERIAL CABLES (Long A, Mid, Bombsite B)
// ============================================================================
const POLE_TOPS: readonly (readonly [number, number, number])[] = [
  // Long A poles
  [11.3, 6.8, -11.5],
  [27.2, 6.8, -12.5],
  [11.3, 6.8, 0.5],
  [27.2, 6.8, -4.2],
  // Mid poles
  [-17.1, 6.6, 5.5],
  [2.2, 6.6, 4.5],
  [-17.1, 6.6, -12.8],
  [2.2, 6.6, -13.2],
  // Bombsite B poles
  [-36.2, 6.8, -18.5],
  [-17.2, 6.8, -19.2],
  [-36.2, 6.8, -33.5],
  [-17.2, 6.8, -32.8],
];

const CABLE_PAIRS: readonly (readonly [number, number])[] = [
  // Long A aerial lines
  [0, 1],
  [2, 3],
  [0, 3],
  [0, 2],
  // Mid aerial lines
  [4, 5],
  [6, 7],
  [4, 7],
  [5, 6],
  // Bombsite B aerial lines
  [8, 9],
  [10, 11],
  [8, 11],
  [9, 10],
];

// ============================================================================
// 4. DETAILED BURNT-OUT CARS (Long A Car & Bombsite B Car)
// ============================================================================
const CAR_PLACEMENTS: readonly CarPlacement[] = [
  // Long A Car (matches cover-long-car-hood (23.8,-8.8) & cover-long-car-cabin (24.4,-10.8))
  { x: 24.1, y: 0.0, z: -9.8, yaw: -0.26, rollTilt: 0.035 },
  // Bombsite B Car (matches cover-b-car-hood (-33.4,-21.2) & cover-b-car-cabin (-33.6,-23.2))
  { x: -33.5, y: 0.0, z: -22.2, yaw: 0.1, rollTilt: -0.03 },
];

function buildCarParts(): {
  body: TransformSpec[];
  glass: TransformSpec[];
  tires: TransformSpec[];
  rims: TransformSpec[];
  bumpers: TransformSpec[];
} {
  const body: TransformSpec[] = [];
  const glass: TransformSpec[] = [];
  const tires: TransformSpec[] = [];
  const rims: TransformSpec[] = [];
  const bumpers: TransformSpec[] = [];

  const pushLocal = (
    target: TransformSpec[],
    car: CarPlacement,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    _pos.set(car.x, car.y, car.z);
    _euler.set(0, car.yaw, car.rollTilt, 'YXZ');
    _quat.setFromEuler(_euler);
    _scale.set(1, 1, 1);
    _parentMat.compose(_pos, _quat, _scale);

    _pos.set(lx, ly, lz);
    _euler.set(rx, ry, rz, 'XYZ');
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _localMat.compose(_pos, _quat, _scale);

    _mat.multiplyMatrices(_parentMat, _localMat);
    const outPos = new THREE.Vector3();
    const outQuat = new THREE.Quaternion();
    const outScale = new THREE.Vector3();
    _mat.decompose(outPos, outQuat, outScale);
    const outEuler = new THREE.Euler().setFromQuaternion(outQuat, 'XYZ');

    target.push({
      pos: [outPos.x, outPos.y, outPos.z],
      scale: [outScale.x, outScale.y, outScale.z],
      rot: [outEuler.x, outEuler.y, outEuler.z],
    });
  };

  for (const car of CAR_PLACEMENTS) {
    // Lower chassis & fenders (hood faces +Z in local space, cabin slightly toward -Z)
    pushLocal(body, car, 0, 0.56, 0.0, 1.84, 0.54, 4.18);
    // Slightly sloped front hood
    pushLocal(body, car, 0, 0.86, 1.26, 1.72, 0.22, 1.48, 0.08, 0, 0);
    // Rear trunk deck
    pushLocal(body, car, 0, 0.88, -1.55, 1.72, 0.24, 0.92, -0.04, 0, 0);
    // Cabin roof panel
    pushLocal(body, car, 0, 1.44, -0.44, 1.54, 0.12, 1.74);
    // Corner cabin pillars (A/B/C roof supports)
    pushLocal(body, car, -0.74, 1.15, 0.34, 0.1, 0.56, 0.12, -0.35, 0, 0);
    pushLocal(body, car, 0.74, 1.15, 0.34, 0.1, 0.56, 0.12, -0.35, 0, 0);
    pushLocal(body, car, -0.74, 1.15, -0.45, 0.1, 0.54, 0.14);
    pushLocal(body, car, 0.74, 1.15, -0.45, 0.1, 0.54, 0.14);
    pushLocal(body, car, -0.74, 1.15, -1.2, 0.1, 0.56, 0.14, 0.32, 0, 0);
    pushLocal(body, car, 0.74, 1.15, -1.2, 0.1, 0.56, 0.14, 0.32, 0, 0);

    // Dark tinted/charred cabin glass core + sloped windshield & rear window
    pushLocal(glass, car, 0, 1.14, -0.44, 1.48, 0.48, 1.56);
    pushLocal(glass, car, 0, 1.13, 0.44, 1.44, 0.54, 0.08, -0.48, 0, 0);
    pushLocal(glass, car, 0, 1.13, -1.26, 1.44, 0.52, 0.08, 0.42, 0, 0);

    // 4 wheels (cylinder rotated along local X axis) + rims
    const wheelCoords: readonly (readonly [number, number])[] = [
      [-0.92, 1.24],
      [0.92, 1.24],
      [-0.92, -1.26],
      [0.92, -1.26],
    ];
    for (const [wx, wz] of wheelCoords) {
      pushLocal(tires, car, wx, 0.34, wz, 0.35, 0.24, 0.35, 0, 0, Math.PI / 2);
      pushLocal(rims, car, wx + Math.sign(wx) * 0.03, 0.34, wz, 0.2, 0.22, 0.2, 0, 0, Math.PI / 2);
    }

    // Front/rear steel bumpers, dark front radiator grille, exhaust
    pushLocal(bumpers, car, 0, 0.36, 2.12, 1.9, 0.2, 0.18);
    pushLocal(bumpers, car, 0, 0.38, -2.12, 1.9, 0.2, 0.18);
    pushLocal(bumpers, car, 0, 0.64, 2.08, 1.26, 0.26, 0.08);
    pushLocal(bumpers, car, -0.7, 0.64, 2.09, 0.24, 0.18, 0.08);
    pushLocal(bumpers, car, 0.7, 0.64, 2.09, 0.24, 0.18, 0.08);
  }

  return { body, glass, tires, rims, bumpers };
}

// ============================================================================
// 5. DECORATIVE PROPS IN INSTANCEDMESH (tucked in corners, zero waypoint overlap)
// ============================================================================
const BARREL_TRANSFORMS: readonly TransformSpec[] = [
  // T Spawn & Outside Long corners
  { pos: [8.2, 0.48, 25.8], scale: [0.34, 0.96, 0.34] },
  { pos: [9.0, 0.48, 26.2], scale: [0.34, 0.96, 0.34] },
  { pos: [21.3, 0.48, 13.8], scale: [0.34, 0.96, 0.34] },
  // Pit corner
  { pos: [30.8, -0.72, 7.1], scale: [0.34, 0.96, 0.34] },
  { pos: [31.3, -0.72, 6.2], scale: [0.34, 0.96, 0.34] },
  // Long A corner near Goose / Site A
  { pos: [26.2, 1.38, -28.6], scale: [0.34, 0.96, 0.34] },
  // Mid & Top Mid wall edges
  { pos: [-16.0, 0.48, 7.0], scale: [0.34, 0.96, 0.34] },
  { pos: [-16.0, 0.48, -11.4], scale: [0.34, 0.96, 0.34] },
  // Outside B & Upper Tunnels corners
  { pos: [-34.8, 0.48, 25.6], scale: [0.34, 0.96, 0.34] },
  { pos: [-34.0, 0.48, 26.1], scale: [0.34, 0.96, 0.34] },
  { pos: [-34.8, 1.38, 7.6], scale: [0.34, 0.96, 0.34] },
  // Bombsite B corners (behind Car & Back Plat)
  { pos: [-35.2, 0.48, -18.4], scale: [0.34, 0.96, 0.34] },
  { pos: [-35.2, 1.38, -33.8], scale: [0.34, 0.96, 0.34] },
  // CT Spawn wall corner
  { pos: [9.4, 0.48, -33.6], scale: [0.34, 0.96, 0.34] },
];

const SANDBAG_TRANSFORMS: readonly TransformSpec[] = [
  // T Spawn Overlook north edge low accent bags
  { pos: [-12.6, 1.04, 18.85], scale: [0.85, 0.28, 0.42], rot: [0, 0.08, 0] },
  { pos: [-11.8, 1.04, 18.85], scale: [0.85, 0.28, 0.42], rot: [0, -0.05, 0] },
  { pos: [-12.2, 1.28, 18.85], scale: [0.82, 0.26, 0.4], rot: [0, 0.03, 0] },
  { pos: [-8.4, 1.04, 18.85], scale: [0.85, 0.28, 0.42], rot: [0, -0.06, 0] },
  { pos: [-9.2, 1.04, 18.85], scale: [0.85, 0.28, 0.42], rot: [0, 0.05, 0] },
  { pos: [-8.8, 1.28, 18.85], scale: [0.82, 0.26, 0.4], rot: [0, -0.02, 0] },
  // Long A corner beside crate
  { pos: [12.3, 0.14, -3.5], scale: [0.85, 0.28, 0.42], rot: [0, 0.35, 0] },
  { pos: [12.4, 0.38, -3.55], scale: [0.8, 0.26, 0.38], rot: [0, 0.28, 0] },
  // Mid wall base beside Mid Doors West
  { pos: [-15.2, 0.14, -12.1], scale: [0.9, 0.28, 0.42], rot: [0, 0.05, 0] },
  { pos: [-14.3, 0.14, -12.1], scale: [0.9, 0.28, 0.42], rot: [0, -0.08, 0] },
  { pos: [-14.75, 0.38, -12.1], scale: [0.85, 0.26, 0.4], rot: [0, 0.02, 0] },
  // Bombsite B Back Plat lip bags
  { pos: [-34.2, 1.04, -29.8], scale: [0.85, 0.28, 0.42], rot: [0, 0.04, 0] },
  { pos: [-33.4, 1.04, -29.8], scale: [0.85, 0.28, 0.42], rot: [0, -0.05, 0] },
  { pos: [-33.8, 1.28, -29.8], scale: [0.8, 0.26, 0.38], rot: [0, 0.02, 0] },
  // Bombsite B North-East corner
  { pos: [-18.4, 0.14, -33.8], scale: [0.88, 0.28, 0.42], rot: [0, 0.4, 0] },
  { pos: [-19.2, 0.14, -34.1], scale: [0.88, 0.28, 0.42], rot: [0, 0.12, 0] },
  { pos: [-18.8, 0.38, -33.95], scale: [0.82, 0.26, 0.38], rot: [0, 0.25, 0] },
  // CT Spawn wall bags
  { pos: [6.4, 0.14, -34.0], scale: [0.88, 0.28, 0.42], rot: [0, 0.06, 0] },
  { pos: [7.3, 0.14, -34.0], scale: [0.88, 0.28, 0.42], rot: [0, -0.04, 0] },
  { pos: [6.85, 0.38, -34.0], scale: [0.82, 0.26, 0.38], rot: [0, 0.02, 0] },
];

const LOOSE_TIRE_TRANSFORMS: readonly TransformSpec[] = [
  { pos: [26.4, 0.34, -8.0], scale: [1, 1, 1], rot: [0.22, 1.4, 0] },
  { pos: [26.4, 0.14, -7.1], scale: [1, 1, 1], rot: [Math.PI / 2, 0, 0] },
  { pos: [-35.5, 0.34, -25.6], scale: [1, 1, 1], rot: [0.2, 1.5, 0] },
  { pos: [-35.3, 0.14, -26.5], scale: [1, 1, 1], rot: [Math.PI / 2, 0, 0] },
  { pos: [-26.2, 0.14, 26.2], scale: [1, 1, 1], rot: [Math.PI / 2, 0, 0] },
  { pos: [-26.2, 0.38, 26.2], scale: [1, 1, 1], rot: [Math.PI / 2, 0.2, 0] },
  { pos: [31.2, -1.06, 1.5], scale: [1, 1, 1], rot: [Math.PI / 2, 0, 0] },
  { pos: [-16.2, 0.34, 1.8], scale: [1, 1, 1], rot: [0.25, 1.55, 0] },
];

const RUBBLE_TRANSFORMS: readonly TransformSpec[] = [
  { pos: [12.1, 0.16, 1.2], scale: [0.35, 0.24, 0.3] },
  { pos: [26.4, 0.18, -16.5], scale: [0.42, 0.28, 0.36] },
  { pos: [26.2, 1.06, -24.5], scale: [0.32, 0.22, 0.28] },
  { pos: [-16.2, 0.16, -2.5], scale: [0.38, 0.24, 0.32] },
  { pos: [-3.2, 0.16, -12.1], scale: [0.35, 0.22, 0.3] },
  { pos: [-16.3, 0.16, -19.2], scale: [0.38, 0.26, 0.34] },
  { pos: [-35.4, 0.18, -28.0], scale: [0.4, 0.26, 0.32] },
  { pos: [-24.8, 0.16, -18.0], scale: [0.34, 0.22, 0.3] },
  { pos: [-35.2, 1.06, -4.5], scale: [0.36, 0.24, 0.3] },
  { pos: [-35.2, 0.18, 16.5], scale: [0.42, 0.26, 0.35] },
  { pos: [12.8, 0.16, 26.3], scale: [0.4, 0.25, 0.32] },
  { pos: [-8.5, 0.16, -34.0], scale: [0.38, 0.24, 0.32] },
];

// ============================================================================
// 6. WALL GRAFFITI CALLOUT SIGNS (using createGraffitiTexture from pbrTextures)
// ============================================================================
const GRAFFITI_PLACEMENTS: readonly GraffitiPlacement[] = [
  // "A →" guiding Ts toward Outside Long / Long A
  { id: 'graffiti-t-to-a', key: 'arrowA', pos: [8.8, 2.25, 11.06], rotY: 0, size: [2.6, 1.3] },
  // "A →" inside CT Spawn pointing East toward Site A Ramp
  { id: 'graffiti-ct-to-a', key: 'arrowA', pos: [2.5, 2.25, -34.44], rotY: 0, size: [2.6, 1.3] },
  // "← B" guiding Ts toward Outside B / Upper Tunnels
  { id: 'graffiti-t-to-b', key: 'arrowB', pos: [-15.0, 2.25, 17.56], rotY: 0, size: [2.6, 1.3] },
  // "← B" in CT Mid pointing West toward Bombsite B
  { id: 'graffiti-ct-to-b', key: 'arrowB', pos: [-11.5, 2.25, -34.44], rotY: 0, size: [2.6, 1.3] },
  // "SITE A" bold red stencil on Bombsite A back Goose wall
  { id: 'graffiti-site-a', key: 'siteA', pos: [19.8, 2.75, -34.44], rotY: 0, size: [3.6, 1.7] },
  // "SITE B" bold red stencil on Bombsite B north wall & tunnel entrance wall
  { id: 'graffiti-site-b-north', key: 'siteB', pos: [-27.6, 2.55, -34.44], rotY: 0, size: [3.6, 1.7] },
  { id: 'graffiti-site-b-west', key: 'siteB', pos: [-35.94, 2.35, -26.2], rotY: Math.PI / 2, size: [3.0, 1.45] },
];

// ============================================================================
// 7. TUNNEL CEILING LANTERNS & WARM INTERIOR LIGHTS
// ============================================================================
const TUNNEL_LAMP_POSITIONS: readonly (readonly [number, number, number])[] = [
  [-29.5, 4.18, 4.0],
  [-29.5, 4.18, -7.2],
  [-20.5, 4.18, -6.8],
];

// ============================================================================
// 8. DISTANT DESERT SKYLINE (> 48 m from map center: buildings, minarets, dunes)
// ============================================================================
function buildDistantSkyline(): {
  buildings: TransformSpec[];
  minarets: TransformSpec[];
  dunes: TransformSpec[];
} {
  const centerX = -4.0;
  const centerZ = -4.0;

  const buildings: TransformSpec[] = [];
  const buildingCount = 34;
  for (let i = 0; i < buildingCount; i++) {
    const angle = (i / buildingCount) * Math.PI * 2 + (i % 3) * 0.04;
    const dist = 58 + ((i * 19) % 44);
    const w = 8 + ((i * 7) % 14);
    const d = 7 + ((i * 5) % 10);
    const h = 7 + ((i * 11) % 15);
    const x = centerX + Math.cos(angle) * dist;
    const z = centerZ + Math.sin(angle) * dist;
    buildings.push({
      pos: [x, h * 0.5 - 1.5, z],
      scale: [w, h, d],
      rot: [0, -angle + (i % 2 === 0 ? 0.15 : -0.15), 0],
    });
  }

  const minarets: TransformSpec[] = [];
  const minaretAngles = [0.35, 1.15, 2.05, 2.95, 3.85, 4.65, 5.45, 6.0];
  for (let i = 0; i < minaretAngles.length; i++) {
    const angle = minaretAngles[i];
    const dist = 68 + (i % 3) * 16;
    const h = 18 + (i % 4) * 5;
    const r = 1.6 + (i % 2) * 0.5;
    minarets.push({
      pos: [centerX + Math.cos(angle) * dist, h * 0.5 - 1.5, centerZ + Math.sin(angle) * dist],
      scale: [r, h, r],
    });
  }

  const dunes: TransformSpec[] = [];
  const duneCount = 18;
  for (let i = 0; i < duneCount; i++) {
    const angle = (i / duneCount) * Math.PI * 2 + 0.12;
    const dist = 74 + (i % 3) * 18;
    const rx = 26 + (i % 4) * 9;
    const ry = 6 + (i % 3) * 3.5;
    const rz = 18 + (i % 3) * 7;
    dunes.push({
      pos: [centerX + Math.cos(angle) * dist, -1.8, centerZ + Math.sin(angle) * dist],
      scale: [rx, ry, rz],
      rot: [0, angle + 0.4, 0],
    });
  }

  return { buildings, minarets, dunes };
}

// ============================================================================
// 9. DESERT MARKET AWNINGS (terracotta, dusty blue & ochre canopies + struts)
// ============================================================================
interface AwningPlacement {
  wallPos: readonly [number, number, number];
  /** Outward wall normal yaw: 0 = +Z, PI = -Z, PI/2 = +X, -PI/2 = -X */
  yaw: number;
  width: number;
  depth: number;
  color: string;
  valanceColor: string;
}

const AWNING_PLACEMENTS: readonly AwningPlacement[] = [
  // T Spawn market awnings (south wall facing -Z & suicide facade facing +Z)
  { wallPos: [2.5, 3.65, 27.0], yaw: Math.PI, width: 4.6, depth: 1.85, color: '#b85c3e', valanceColor: '#98482e' },
  { wallPos: [-18.5, 3.65, 27.0], yaw: Math.PI, width: 4.2, depth: 1.75, color: '#537388', valanceColor: '#415d70' },
  { wallPos: [-5.5, 3.55, 17.5], yaw: 0, width: 4.2, depth: 1.65, color: '#c89a50', valanceColor: '#a67c3b' },
  // Outside Long facades (central building south face & east-south perimeter wall)
  { wallPos: [4.8, 3.65, 11.0], yaw: 0, width: 4.4, depth: 1.75, color: '#537388', valanceColor: '#415d70' },
  { wallPos: [22.0, 3.7, 17.6], yaw: -Math.PI / 2, width: 4.6, depth: 1.75, color: '#b85c3e', valanceColor: '#98482e' },
  // Mid market stalls (tunnels-mid east face & central building west face)
  { wallPos: [-17.0, 3.55, 4.6], yaw: Math.PI / 2, width: 4.0, depth: 1.65, color: '#c89a50', valanceColor: '#a67c3b' },
  { wallPos: [-17.0, 3.55, -1.2], yaw: Math.PI / 2, width: 3.6, depth: 1.55, color: '#b85c3e', valanceColor: '#98482e' },
  { wallPos: [2.0, 3.65, 6.4], yaw: -Math.PI / 2, width: 4.2, depth: 1.65, color: '#537388', valanceColor: '#415d70' },
  // Short A / Catwalk high canopy (ample headroom above y=0.90 catwalk)
  { wallPos: [2.0, 4.35, -7.2], yaw: -Math.PI / 2, width: 4.6, depth: 1.45, color: '#c89a50', valanceColor: '#a67c3b' },
  // Long A east wall & Outside B west wall accents
  { wallPos: [27.0, 3.8, -17.5], yaw: -Math.PI / 2, width: 4.4, depth: 1.65, color: '#b85c3e', valanceColor: '#98482e' },
  { wallPos: [-36.0, 3.7, 19.5], yaw: Math.PI / 2, width: 4.4, depth: 1.7, color: '#537388', valanceColor: '#415d70' },
];

function buildAwnings(): { canopies: TransformSpec[]; struts: TransformSpec[] } {
  const canopies: TransformSpec[] = [];
  const struts: TransformSpec[] = [];
  const pitch = 0.34; // Downward slope outward

  for (const aw of AWNING_PLACEMENTS) {
    const parentEuler: readonly [number, number, number] = [0, aw.yaw, 0];
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    // Slanted main fabric canopy
    canopies.push(
      composeLocalTransform(
        aw.wallPos,
        parentEuler,
        [0, -0.5 * aw.depth * sinP, 0.5 * aw.depth * cosP],
        [aw.width, 0.055, aw.depth],
        [pitch, 0, 0],
        aw.color
      )
    );
    // Front hanging scalloped valance skirt
    canopies.push(
      composeLocalTransform(
        aw.wallPos,
        parentEuler,
        [0, -aw.depth * sinP - 0.13, aw.depth * cosP],
        [aw.width, 0.24, 0.045],
        [0, 0, 0],
        aw.valanceColor
      )
    );

    // Side wooden wall-brace struts + horizontal front crossbar (merged into latticeRef = 0 extra draw calls)
    const halfW = aw.width * 0.44;
    for (const sx of [-halfW, halfW]) {
      struts.push(
        composeLocalTransform(
          aw.wallPos,
          parentEuler,
          [sx, -aw.depth * sinP - 0.28, aw.depth * cosP * 0.48],
          [0.07, 0.07, aw.depth * 0.96],
          [-0.24, 0, 0]
        )
      );
    }
    struts.push(
      composeLocalTransform(
        aw.wallPos,
        parentEuler,
        [0, -aw.depth * sinP - 0.03, aw.depth * cosP - 0.04],
        [aw.width + 0.08, 0.06, 0.06],
        [0, 0, 0]
      )
    );
  }

  return { canopies, struts };
}

// ============================================================================
// 10. DESERT DATE PALMS (peeking over perimeter walls in T Spawn, Long A, CT, Site B)
// ============================================================================
interface PalmPlacement {
  x: number;
  z: number;
  height: number;
  leanX: number;
  leanZ: number;
  frondScale: number;
  yawOffset: number;
}

const PALM_PLACEMENTS: readonly PalmPlacement[] = [
  // Behind T Spawn south wall (z > 28)
  { x: 6.5, z: 30.8, height: 10.6, leanX: -0.9, leanZ: -1.1, frondScale: 3.1, yawOffset: 0.2 },
  { x: -4.2, z: 31.6, height: 11.8, leanX: 0.6, leanZ: -1.3, frondScale: 3.3, yawOffset: 1.1 },
  { x: -22.5, z: 30.6, height: 10.0, leanX: 1.0, leanZ: -0.9, frondScale: 2.9, yawOffset: 2.3 },
  { x: 18.2, z: 29.9, height: 10.4, leanX: -0.7, leanZ: -1.0, frondScale: 3.0, yawOffset: 0.7 },
  // Behind Long A east wall & Pit (x > 28.5 / behind east-south x > 24.5)
  { x: 30.6, z: -10.5, height: 11.2, leanX: -1.2, leanZ: 0.4, frondScale: 3.2, yawOffset: 1.5 },
  { x: 31.4, z: -20.8, height: 10.2, leanX: -1.0, leanZ: -0.5, frondScale: 2.95, yawOffset: 2.8 },
  { x: 30.4, z: -31.8, height: 12.1, leanX: -1.3, leanZ: 0.7, frondScale: 3.4, yawOffset: 0.4 },
  { x: 25.6, z: 14.8, height: 10.5, leanX: -1.0, leanZ: 0.5, frondScale: 3.0, yawOffset: 1.9 },
  // Behind CT Spawn north wall (z < -36)
  { x: 7.4, z: -38.2, height: 11.5, leanX: -0.5, leanZ: 1.2, frondScale: 3.25, yawOffset: 0.9 },
  { x: -3.0, z: -38.9, height: 10.3, leanX: 0.8, leanZ: 1.0, frondScale: 2.95, yawOffset: 2.1 },
  { x: -13.5, z: -37.9, height: 9.8, leanX: 0.6, leanZ: 1.1, frondScale: 2.85, yawOffset: 3.0 },
  // Behind Bombsite B & Outside B west/north walls (x < -38 / z < -36)
  { x: -39.6, z: -21.5, height: 11.2, leanX: 1.3, leanZ: 0.3, frondScale: 3.2, yawOffset: 0.5 },
  { x: -39.9, z: -32.2, height: 12.2, leanX: 1.2, leanZ: 0.8, frondScale: 3.4, yawOffset: 1.7 },
  { x: -27.5, z: -38.3, height: 10.6, leanX: 0.4, leanZ: 1.2, frondScale: 3.05, yawOffset: 2.6 },
  { x: -39.2, z: 14.6, height: 10.8, leanX: 1.2, leanZ: -0.4, frondScale: 3.1, yawOffset: 1.3 },
];

const PALM_FROND_COLORS = ['#5c703b', '#6d8144', '#4f6234', '#7e7d45', '#64773e'] as const;

function createPalmFrondGeometry(): THREE.BufferGeometry {
  // Arched, tapered palm frond extending along +Z (0..1) with gentle parabolic droop
  const stations = [
    { z: 0.0, y: 0.0, w: 0.04, droop: 0.0 },
    { z: 0.22, y: 0.14, w: 0.17, droop: -0.02 },
    { z: 0.50, y: 0.17, w: 0.21, droop: -0.05 },
    { z: 0.78, y: 0.06, w: 0.14, droop: -0.08 },
    { z: 1.0, y: -0.14, w: 0.015, droop: -0.06 },
  ];

  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    // Left edge, center spine (slightly raised), right edge
    positions.push(-s.w, s.y + s.droop, s.z);
    positions.push(0.0, s.y + 0.025, s.z);
    positions.push(s.w, s.y + s.droop, s.z);
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const row = i * 3;
    const next = (i + 1) * 3;
    // Left ribbon quad
    indices.push(row, next, row + 1);
    indices.push(row + 1, next, next + 1);
    // Right ribbon quad
    indices.push(row + 1, next + 1, row + 2);
    indices.push(row + 2, next + 1, next + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPalmTrees(): { trunks: TransformSpec[]; fronds: TransformSpec[] } {
  const trunks: TransformSpec[] = [];
  const fronds: TransformSpec[] = [];
  const segments = 8;

  for (let pIdx = 0; pIdx < PALM_PLACEMENTS.length; pIdx++) {
    const p = PALM_PLACEMENTS[pIdx];
    let prevX = p.x;
    let prevY = -0.3;
    let prevZ = p.z;

    for (let s = 1; s <= segments; s++) {
      const t = s / segments;
      const curve = t * t;
      const nx = p.x + p.leanX * curve;
      const ny = -0.3 + p.height * t;
      const nz = p.z + p.leanZ * curve;

      const dx = nx - prevX;
      const dy = ny - prevY;
      const dz = nz - prevZ;
      const len = Math.hypot(dx, dy, dz);
      const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');

      const taper = 1.0 - t * 0.42;
      const ringFlare = s % 2 === 0 ? 1.05 : 0.94;
      const radius = 0.29 * taper * ringFlare;

      trunks.push({
        pos: [(prevX + nx) * 0.5, (prevY + ny) * 0.5, (prevZ + nz) * 0.5],
        scale: [radius, len * 1.06, radius],
        rot: [e.x, e.y, e.z],
        color: s === segments ? '#7a6347' : s % 2 === 0 ? '#8c7252' : '#7f6649',
      });

      prevX = nx;
      prevY = ny;
      prevZ = nz;
    }

    // Crown of 10 arching olive-green palm fronds (5 upper + 5 lower)
    const crownPos: readonly [number, number, number] = [prevX, prevY - 0.12, prevZ];
    for (let f = 0; f < 10; f++) {
      const isUpper = f < 5;
      const ringIdx = f % 5;
      const yaw = p.yawOffset + (ringIdx / 5) * Math.PI * 2 + (isUpper ? 0 : Math.PI / 5);
      const pitch = isUpper ? -0.46 - (ringIdx % 2) * 0.1 : 0.08 + (ringIdx % 2) * 0.1;
      const fLen = p.frondScale * (isUpper ? 0.88 : 1.06);
      const fWidth = p.frondScale * (isUpper ? 0.82 : 0.96);
      const color = PALM_FROND_COLORS[(pIdx + f) % PALM_FROND_COLORS.length];

      fronds.push(
        composeLocalTransform(
          crownPos,
          [0, yaw, 0],
          [0, isUpper ? 0.12 : -0.08, 0],
          [fWidth, fLen * 0.72, fLen],
          [pitch, 0, 0],
          color
        )
      );
    }
  }

  return { trunks, fronds };
}

// ============================================================================
// 11. WALL AC UNITS, ELECTRICAL BOXES & METALLIC WALL LANTERNS (high on walls)
// ============================================================================
interface WallUtilityPlacement {
  kind: 'ac' | 'elec';
  wallPos: readonly [number, number, number];
  yaw: number;
}

const WALL_UTILITY_PLACEMENTS: readonly WallUtilityPlacement[] = [
  // Central Building East face (Long A)
  { kind: 'ac', wallPos: [11.5, 3.35, -5.2], yaw: Math.PI / 2 },
  { kind: 'ac', wallPos: [11.5, 3.85, 1.5], yaw: Math.PI / 2 },
  { kind: 'elec', wallPos: [11.5, 2.65, -11.2], yaw: Math.PI / 2 },
  // Central Building West face (Mid / Catwalk — well above catwalk y=0.90)
  { kind: 'ac', wallPos: [2.0, 3.5, 2.2], yaw: -Math.PI / 2 },
  { kind: 'elec', wallPos: [2.0, 3.05, -4.8], yaw: -Math.PI / 2 },
  // Long A East perimeter wall
  { kind: 'ac', wallPos: [27.0, 3.5, -9.5], yaw: -Math.PI / 2 },
  { kind: 'elec', wallPos: [27.0, 2.75, -15.5], yaw: -Math.PI / 2 },
  // T Spawn & Suicide
  { kind: 'ac', wallPos: [-8.5, 3.65, 27.0], yaw: Math.PI },
  { kind: 'elec', wallPos: [12.5, 2.65, 27.0], yaw: Math.PI },
  { kind: 'ac', wallPos: [-2.5, 3.3, 14.5], yaw: Math.PI / 2 },
  // Mid Tunnels-South East wall
  { kind: 'ac', wallPos: [-17.0, 3.4, 6.2], yaw: Math.PI / 2 },
  { kind: 'elec', wallPos: [-17.0, 2.6, -3.6], yaw: Math.PI / 2 },
  // CT Spawn North wall
  { kind: 'ac', wallPos: [4.2, 3.65, -34.5], yaw: 0 },
  { kind: 'elec', wallPos: [-8.2, 2.65, -34.5], yaw: 0 },
  // Bombsite B West & East walls
  { kind: 'ac', wallPos: [-36.0, 3.55, -24.5], yaw: Math.PI / 2 },
  { kind: 'elec', wallPos: [-36.0, 2.7, -18.8], yaw: Math.PI / 2 },
  { kind: 'elec', wallPos: [-17.6, 2.8, -25.6], yaw: -Math.PI / 2 },
];

interface WallLanternPlacement {
  wallPos: readonly [number, number, number];
  yaw: number;
}

const WALL_LANTERN_PLACEMENTS: readonly WallLanternPlacement[] = [
  // T Spawn & Suicide arch approaches
  { wallPos: [-13.0, 3.15, 17.5], yaw: 0 },
  { wallPos: [-8.0, 3.15, 17.5], yaw: 0 },
  // Long Doors entry & exit flanks
  { wallPos: [13.5, 3.15, 9.6], yaw: 0 },
  { wallPos: [19.5, 3.15, 9.6], yaw: 0 },
  { wallPos: [13.5, 3.15, 2.1], yaw: Math.PI },
  // Mid Doors & Lower Tunnels
  { wallPos: [-13.6, 3.2, -12.6], yaw: 0 },
  { wallPos: [-6.8, 3.2, -12.6], yaw: 0 },
  // CT Spawn Archway & Site A Goose
  { wallPos: [-5.5, 3.35, -34.5], yaw: 0 },
  { wallPos: [22.8, 3.55, -34.5], yaw: 0 },
  // Bombsite B tunnel exit & B Doors
  { wallPos: [-26.2, 3.25, -17.4], yaw: Math.PI },
  { wallPos: [-17.6, 3.3, -19.2], yaw: -Math.PI / 2 },
];

function buildWallUtilitiesAndLanterns(): {
  boxes: TransformSpec[];
  details: TransformSpec[];
  lanternBulbs: TransformSpec[];
} {
  const boxes: TransformSpec[] = [];
  const details: TransformSpec[] = [];
  const lanternBulbs: TransformSpec[] = [];

  for (const u of WALL_UTILITY_PLACEMENTS) {
    const pe: readonly [number, number, number] = [0, u.yaw, 0];
    if (u.kind === 'ac') {
      // Dusty off-white AC condenser housing
      boxes.push(composeLocalTransform(u.wallPos, pe, [0, 0, 0.2], [0.88, 0.58, 0.36], [0, 0, 0], '#d4cbb8'));
      // Dark fan grille + 2 steel wall-mount L-brackets
      details.push(composeLocalTransform(u.wallPos, pe, [-0.14, 0, 0.39], [0.44, 0.44, 0.03]));
      details.push(composeLocalTransform(u.wallPos, pe, [-0.32, -0.32, 0.18], [0.06, 0.06, 0.36]));
      details.push(composeLocalTransform(u.wallPos, pe, [0.32, -0.32, 0.18], [0.06, 0.06, 0.36]));
    } else {
      // Weathered steel electrical junction box
      boxes.push(composeLocalTransform(u.wallPos, pe, [0, 0, 0.12], [0.46, 0.64, 0.22], [0, 0, 0], '#6c7570'));
      // Vertical steel conduit pipe ascending/descending flush on wall
      details.push(composeLocalTransform(u.wallPos, pe, [0.08, -0.85, 0.04], [0.05, 1.35, 0.05]));
      details.push(composeLocalTransform(u.wallPos, pe, [-0.08, 0.72, 0.04], [0.045, 0.9, 0.045]));
    }
  }

  for (const l of WALL_LANTERN_PLACEMENTS) {
    const pe: readonly [number, number, number] = [0, l.yaw, 0];
    // Wrought-iron wall plate, horizontal arm & peaked lantern cap
    details.push(composeLocalTransform(l.wallPos, pe, [0, 0.06, 0.03], [0.12, 0.28, 0.05]));
    details.push(composeLocalTransform(l.wallPos, pe, [0, 0.12, 0.17], [0.05, 0.05, 0.28]));
    details.push(composeLocalTransform(l.wallPos, pe, [0, 0.06, 0.30], [0.24, 0.06, 0.24]));
    details.push(composeLocalTransform(l.wallPos, pe, [0, -0.22, 0.30], [0.20, 0.05, 0.20]));
    // Warm glowing lantern glass core (merged into lampRef = 0 extra draw calls)
    lanternBulbs.push(composeLocalTransform(l.wallPos, pe, [0, -0.08, 0.30], [0.16, 0.24, 0.16]));
  }

  return { boxes, details, lanternBulbs };
}

// ============================================================================
// 12. WOODEN PALLETS & TERRACOTTA JARS (decorative corners outside bot routes)
// ============================================================================
interface PalletPlacement {
  pos: readonly [number, number, number];
  rot: readonly [number, number, number];
}

const PALLET_PLACEMENTS: readonly PalletPlacement[] = [
  // T Spawn south-east wall corner (flat + leaning)
  { pos: [14.5, 0.0, 26.15], rot: [0, 0.12, 0] },
  { pos: [14.55, 0.14, 26.12], rot: [0, -0.05, 0] },
  { pos: [16.1, 0.62, 26.74], rot: [-1.34, 0.05, 0] },
  // Outside Long near east wall (clear of walkway)
  { pos: [21.1, 0.0, 21.4], rot: [0, Math.PI / 2 + 0.08, 0] },
  // Mid west wall leaning pallet (far from Mid lane)
  { pos: [-16.74, 0.62, 4.4], rot: [0, Math.PI / 2, 1.34] },
  // CT Spawn north-east corner near barrels
  { pos: [10.9, 0.0, -33.7], rot: [0, -0.18, 0] },
  // Bombsite B south-east corner & Outside B west wall
  { pos: [-18.4, 0.0, -18.0], rot: [0, 0.28, 0] },
  { pos: [-35.74, 0.62, 22.2], rot: [0, Math.PI / 2, 1.34] },
];

function buildWoodenPallets(): TransformSpec[] {
  const slats: TransformSpec[] = [];
  for (const p of PALLET_PLACEMENTS) {
    // 3 bottom stringers
    for (const sx of [-0.46, 0, 0.46]) {
      slats.push(composeLocalTransform(p.pos, p.rot, [sx, 0.055, 0], [0.09, 0.11, 1.12]));
    }
    // 5 top deck boards
    for (let b = 0; b < 5; b++) {
      const sz = -0.46 + b * 0.23;
      slats.push(composeLocalTransform(p.pos, p.rot, [0, 0.125, sz], [1.08, 0.032, 0.15]));
    }
  }
  return slats;
}

interface PotPlacement {
  pos: readonly [number, number, number];
  scale: number;
  heightScale: number;
  color: string;
}

const TERRACOTTA_POT_PLACEMENTS: readonly PotPlacement[] = [
  // T Spawn south wall cluster
  { pos: [-1.8, 0.0, 26.3], scale: 0.44, heightScale: 0.88, color: '#b86342' },
  { pos: [-1.15, 0.0, 26.5], scale: 0.34, heightScale: 0.68, color: '#ca7a50' },
  { pos: [-1.52, 0.0, 25.88], scale: 0.28, heightScale: 0.56, color: '#a8593c' },
  // T Spawn near Suicide West corner
  { pos: [-17.8, 0.0, 17.0], scale: 0.42, heightScale: 0.85, color: '#c07148' },
  { pos: [-18.4, 0.0, 17.25], scale: 0.31, heightScale: 0.64, color: '#b46040' },
  // Outside Long against Central Building South wall
  { pos: [3.1, 0.0, 11.58], scale: 0.45, heightScale: 0.92, color: '#b86342' },
  { pos: [3.78, 0.0, 11.5], scale: 0.32, heightScale: 0.66, color: '#c87f54' },
  // Long A beside Central Building East wall
  { pos: [12.0, 0.0, -12.6], scale: 0.42, heightScale: 0.84, color: '#b05d3e' },
  { pos: [12.05, 0.0, -13.25], scale: 0.30, heightScale: 0.62, color: '#c6784e' },
  // Mid against Central Building West wall (south of Catwalk stairs)
  { pos: [1.5, 0.0, 3.2], scale: 0.43, heightScale: 0.86, color: '#bc6a45' },
  { pos: [1.46, 0.0, 3.85], scale: 0.31, heightScale: 0.65, color: '#a6573a' },
  // Bombsite A north-east Goose corner (on platform y = 0.90)
  { pos: [26.2, 0.9, -33.7], scale: 0.44, heightScale: 0.90, color: '#c4754b' },
  { pos: [25.55, 0.9, -33.9], scale: 0.32, heightScale: 0.66, color: '#b25e3f' },
  // CT Spawn north wall
  { pos: [-2.8, 0.0, -33.9], scale: 0.42, heightScale: 0.84, color: '#b86342' },
  { pos: [-2.2, 0.0, -34.0], scale: 0.30, heightScale: 0.60, color: '#ca7e54' },
  // Bombsite B Back Plat north-west corner (on platform y = 0.90)
  { pos: [-35.2, 0.9, -32.6], scale: 0.44, heightScale: 0.88, color: '#b66141' },
  { pos: [-34.6, 0.9, -33.9], scale: 0.34, heightScale: 0.70, color: '#c5774d' },
];

function createTerracottaPotGeometry(): THREE.LatheGeometry {
  // Classic curved Moroccan terracotta amphora / water jar profile (height 0..1)
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.46, 0.18),
    new THREE.Vector2(0.56, 0.46),
    new THREE.Vector2(0.49, 0.72),
    new THREE.Vector2(0.30, 0.86),
    new THREE.Vector2(0.38, 0.95),
    new THREE.Vector2(0.33, 1.0),
    new THREE.Vector2(0.24, 0.93),
  ];
  return new THREE.LatheGeometry(pts, 10);
}

// ============================================================================
// 13. SUBTLE GROUND CONTACT AO STRIPS ALONG KEY LONG WALL BASES (y = 0.008 / 0.908)
// ============================================================================
interface ContactAoSpec {
  wallCenter: readonly [number, number, number];
  length: number;
  width: number;
  /** Outward wall normal yaw: 0 = +Z, PI = -Z, PI/2 = +X, -PI/2 = -X */
  yaw: number;
}

const CONTACT_AO_SPECS: readonly ContactAoSpec[] = [
  // South perimeter wall (T Spawn, Outside B, Outside Long)
  { wallCenter: [-7.0, 0.008, 27.0], length: 58.0, width: 1.05, yaw: Math.PI },
  // North perimeter wall segments (CT Spawn / CT Mid ground level; Site B & Site A elevated platforms)
  { wallCenter: [-2.0, 0.008, -34.5], length: 29.5, width: 1.05, yaw: 0 },
  { wallCenter: [20.0, 0.908, -34.5], length: 13.8, width: 1.0, yaw: 0 },
  { wallCenter: [-31.0, 0.908, -34.5], length: 9.8, width: 1.0, yaw: 0 },
  // West perimeter wall (Outside B & Bombsite B)
  { wallCenter: [-36.0, 0.008, 19.2], length: 15.2, width: 1.0, yaw: Math.PI / 2 },
  { wallCenter: [-36.0, 0.008, -23.0], length: 12.2, width: 1.0, yaw: Math.PI / 2 },
  { wallCenter: [-36.0, 0.908, -32.0], length: 4.8, width: 0.95, yaw: Math.PI / 2 },
  // East north perimeter wall (Long A ground + Site A elevated)
  { wallCenter: [27.0, 0.008, -9.0], length: 9.5, width: 1.0, yaw: -Math.PI / 2 },
  { wallCenter: [27.0, 0.908, -27.0], length: 13.8, width: 1.0, yaw: -Math.PI / 2 },
  // East south perimeter wall (Outside Long)
  { wallCenter: [22.0, 0.008, 18.2], length: 17.5, width: 1.0, yaw: -Math.PI / 2 },
  // Central Building East face (Long A) & South face (Outside Long)
  { wallCenter: [11.5, 0.008, -1.5], length: 24.6, width: 1.0, yaw: Math.PI / 2 },
  { wallCenter: [6.75, 0.008, 11.0], length: 9.4, width: 0.95, yaw: 0 },
  // Central Building West face (Top Mid ground + Catwalk elevated)
  { wallCenter: [2.0, 0.008, 6.2], length: 9.4, width: 0.95, yaw: -Math.PI / 2 },
  { wallCenter: [2.0, 0.908, -7.8], length: 12.0, width: 0.9, yaw: -Math.PI / 2 },
  // Tunnels-Mid buildings East faces (Mid)
  { wallCenter: [-17.0, 0.008, 1.8], length: 12.6, width: 0.95, yaw: Math.PI / 2 },
  { wallCenter: [-17.0, 0.008, -13.1], length: 8.0, width: 0.95, yaw: Math.PI / 2 },
  // Suicide East & West walls facing T Spawn & Mid
  { wallCenter: [-5.5, 0.008, 11.5], length: 5.8, width: 0.9, yaw: Math.PI },
  { wallCenter: [-15.0, 0.008, 11.5], length: 4.8, width: 0.9, yaw: Math.PI },
];

function buildContactAoStrips(): TransformSpec[] {
  return CONTACT_AO_SPECS.map((s) =>
    composeLocalTransform(
      s.wallCenter,
      [0, s.yaw, 0],
      [0, 0, s.width * 0.5],
      [s.length, s.width, 1],
      [-Math.PI / 2, 0, 0]
    )
  );
}

function createContactAoTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Top (v = 1, hugs wall base) -> dark warm umber; bottom (v = 0, outward) -> fully transparent
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, 'rgba(34, 23, 12, 0.34)');
    grad.addColorStop(0.32, 'rgba(38, 26, 14, 0.16)');
    grad.addColorStop(0.72, 'rgba(42, 30, 16, 0.04)');
    grad.addColorStop(1.0, 'rgba(42, 30, 16, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function Dust2Architecture({ materials }: Dust2ArchitectureProps) {
  const corniceRef = useRef<THREE.InstancedMesh>(null);
  const archRef = useRef<THREE.InstancedMesh>(null);
  const windowRef = useRef<THREE.InstancedMesh>(null);
  const latticeRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const cableRef = useRef<THREE.InstancedMesh>(null);
  const carBodyRef = useRef<THREE.InstancedMesh>(null);
  const carGlassRef = useRef<THREE.InstancedMesh>(null);
  const carTireRef = useRef<THREE.InstancedMesh>(null);
  const carRimRef = useRef<THREE.InstancedMesh>(null);
  const carBumperRef = useRef<THREE.InstancedMesh>(null);
  const barrelRef = useRef<THREE.InstancedMesh>(null);
  const sandbagRef = useRef<THREE.InstancedMesh>(null);
  const looseTireRef = useRef<THREE.InstancedMesh>(null);
  const rubbleRef = useRef<THREE.InstancedMesh>(null);
  const lampRef = useRef<THREE.InstancedMesh>(null);
  const skylineBldgRef = useRef<THREE.InstancedMesh>(null);
  const skylineTowerRef = useRef<THREE.InstancedMesh>(null);
  const skylineDuneRef = useRef<THREE.InstancedMesh>(null);
  const awningRef = useRef<THREE.InstancedMesh>(null);
  const palmTrunkRef = useRef<THREE.InstancedMesh>(null);
  const palmFrondRef = useRef<THREE.InstancedMesh>(null);
  const utilityBoxRef = useRef<THREE.InstancedMesh>(null);
  const utilityDetailRef = useRef<THREE.InstancedMesh>(null);
  const palletRef = useRef<THREE.InstancedMesh>(null);
  const potRef = useRef<THREE.InstancedMesh>(null);
  const contactAoRef = useRef<THREE.InstancedMesh>(null);

  const staticData = useMemo(() => {
    const awnings = buildAwnings();
    const lattices = [...buildLatticeAndBalconyTransforms(), ...awnings.struts];
    const poles: TransformSpec[] = POLE_TOPS.map(([x, topY, z]) => ({
      pos: [x, topY - 1.35, z],
      scale: [0.065, 2.7, 0.065],
    }));
    const cables: TransformSpec[] = CABLE_PAIRS.map(([aIdx, bIdx]) =>
      buildCableTransform(POLE_TOPS[aIdx], POLE_TOPS[bIdx])
    );
    const cars = buildCarParts();
    const utilities = buildWallUtilitiesAndLanterns();
    const lamps: TransformSpec[] = [
      ...TUNNEL_LAMP_POSITIONS.map(([x, y, z]) => ({
        pos: [x, y, z] as readonly [number, number, number],
        scale: [0.55, 0.14, 0.55] as readonly [number, number, number],
      })),
      ...utilities.lanternBulbs,
    ];
    const skyline = buildDistantSkyline();
    const palms = buildPalmTrees();
    const pallets = buildWoodenPallets();
    const pots: TransformSpec[] = TERRACOTTA_POT_PLACEMENTS.map((p) => ({
      pos: p.pos,
      scale: [p.scale, p.heightScale, p.scale],
      color: p.color,
    }));
    const contactAo = buildContactAoStrips();

    return {
      lattices,
      poles,
      cables,
      cars,
      lamps,
      skyline,
      awnings: awnings.canopies,
      palms,
      utilityBoxes: utilities.boxes,
      utilityDetails: utilities.details,
      pallets,
      pots,
      contactAo,
    };
  }, []);

  const assets = useMemo(() => {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    const archGeo = new THREE.TorusGeometry(1, 0.13, 6, 14, Math.PI);
    const tireGeo = new THREE.TorusGeometry(0.32, 0.11, 6, 12);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const minaretGeo = new THREE.CylinderGeometry(0.45, 0.9, 1, 8);
    const duneGeo = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const graffitiGeo = new THREE.PlaneGeometry(1, 1);
    const palmTrunkGeo = new THREE.CylinderGeometry(0.86, 1.0, 1, 7);
    const palmFrondGeo = createPalmFrondGeometry();
    const potGeo = createTerracottaPotGeometry();

    const windowMat = new THREE.MeshStandardMaterial({
      color: '#201812',
      roughness: 0.92,
      metalness: 0.05,
    });
    const latticeMat = new THREE.MeshStandardMaterial({
      color: '#6b4a2b',
      roughness: 0.85,
      metalness: 0.04,
    });
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#3c352d',
      roughness: 0.82,
      metalness: 0.35,
    });
    const cableMat = new THREE.MeshBasicMaterial({
      color: '#1f1d1b',
    });
    const carGlassMat = new THREE.MeshStandardMaterial({
      color: '#171d24',
      roughness: 0.25,
      metalness: 0.72,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: '#1d1f21',
      roughness: 0.92,
      metalness: 0.05,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#6d737a',
      roughness: 0.45,
      metalness: 0.75,
    });
    const bumperMat = new THREE.MeshStandardMaterial({
      color: '#2a2c30',
      roughness: 0.72,
      metalness: 0.55,
    });
    const barrelMat = new THREE.MeshStandardMaterial({
      color: '#5b6352',
      roughness: 0.68,
      metalness: 0.45,
    });
    const sandbagMat = new THREE.MeshStandardMaterial({
      color: '#b89f76',
      roughness: 0.95,
      metalness: 0.0,
    });
    const rubbleMat = new THREE.MeshStandardMaterial({
      color: '#b6976c',
      roughness: 0.92,
      metalness: 0.0,
    });
    const lampMat = new THREE.MeshBasicMaterial({
      color: '#ffe5b4',
      toneMapped: false,
    });
    const skylineBldgMat = new THREE.MeshStandardMaterial({
      color: '#c9ab80',
      roughness: 0.96,
      metalness: 0.0,
    });
    const skylineTowerMat = new THREE.MeshStandardMaterial({
      color: '#be9e72',
      roughness: 0.95,
      metalness: 0.0,
    });
    const skylineDuneMat = new THREE.MeshStandardMaterial({
      color: '#d4b689',
      roughness: 0.98,
      metalness: 0.0,
    });
    const awningMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.93,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const palmTrunkMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.0,
    });
    const palmFrondMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const utilityBoxMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.68,
      metalness: 0.34,
    });
    const potMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    const contactAoTex = createContactAoTexture();
    const contactAoMat = new THREE.MeshBasicMaterial({
      map: contactAoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const texArrowA = createGraffitiTexture('A →', { color: '#b5291c' });
    const texArrowB = createGraffitiTexture('← B', { color: '#b5291c' });
    const texSiteA = createGraffitiTexture('SITE A', { color: '#b8251a' });
    const texSiteB = createGraffitiTexture('SITE B', { color: '#b8251a' });

    const makeGraffitiMat = (tex: THREE.CanvasTexture) =>
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });

    const graffitiMats = {
      arrowA: makeGraffitiMat(texArrowA),
      arrowB: makeGraffitiMat(texArrowB),
      siteA: makeGraffitiMat(texSiteA),
      siteB: makeGraffitiMat(texSiteB),
    };

    const graffitiTextures = [texArrowA, texArrowB, texSiteA, texSiteB];

    return {
      unitBox,
      unitCyl,
      archGeo,
      tireGeo,
      rubbleGeo,
      minaretGeo,
      duneGeo,
      graffitiGeo,
      palmTrunkGeo,
      palmFrondGeo,
      potGeo,
      windowMat,
      latticeMat,
      poleMat,
      cableMat,
      carGlassMat,
      tireMat,
      rimMat,
      bumperMat,
      barrelMat,
      sandbagMat,
      rubbleMat,
      lampMat,
      skylineBldgMat,
      skylineTowerMat,
      skylineDuneMat,
      awningMat,
      palmTrunkMat,
      palmFrondMat,
      utilityBoxMat,
      potMat,
      contactAoMat,
      contactAoTex,
      graffitiMats,
      graffitiTextures,
    };
  }, []);

  useEffect(() => {
    return () => {
      assets.unitBox.dispose();
      assets.unitCyl.dispose();
      assets.archGeo.dispose();
      assets.tireGeo.dispose();
      assets.rubbleGeo.dispose();
      assets.minaretGeo.dispose();
      assets.duneGeo.dispose();
      assets.graffitiGeo.dispose();
      assets.palmTrunkGeo.dispose();
      assets.palmFrondGeo.dispose();
      assets.potGeo.dispose();
      assets.windowMat.dispose();
      assets.latticeMat.dispose();
      assets.poleMat.dispose();
      assets.cableMat.dispose();
      assets.carGlassMat.dispose();
      assets.tireMat.dispose();
      assets.rimMat.dispose();
      assets.bumperMat.dispose();
      assets.barrelMat.dispose();
      assets.sandbagMat.dispose();
      assets.rubbleMat.dispose();
      assets.lampMat.dispose();
      assets.skylineBldgMat.dispose();
      assets.skylineTowerMat.dispose();
      assets.skylineDuneMat.dispose();
      assets.awningMat.dispose();
      assets.palmTrunkMat.dispose();
      assets.palmFrondMat.dispose();
      assets.utilityBoxMat.dispose();
      assets.potMat.dispose();
      assets.contactAoMat.dispose();
      assets.contactAoTex.dispose();
      assets.graffitiMats.arrowA.dispose();
      assets.graffitiMats.arrowB.dispose();
      assets.graffitiMats.siteA.dispose();
      assets.graffitiMats.siteB.dispose();
      for (const tex of assets.graffitiTextures) {
        tex.dispose();
      }
    };
  }, [assets]);

  useLayoutEffect(() => {
    applyTransforms(corniceRef.current, CORNICE_AND_PILASTER_TRANSFORMS);
    applyTransforms(archRef.current, ARCH_TRANSFORMS);
    applyTransforms(windowRef.current, WINDOW_RECESS_TRANSFORMS);
    applyTransforms(latticeRef.current, staticData.lattices);
    applyTransforms(poleRef.current, staticData.poles);
    applyTransforms(cableRef.current, staticData.cables);
    applyTransforms(carBodyRef.current, staticData.cars.body);
    applyTransforms(carGlassRef.current, staticData.cars.glass);
    applyTransforms(carTireRef.current, staticData.cars.tires);
    applyTransforms(carRimRef.current, staticData.cars.rims);
    applyTransforms(carBumperRef.current, staticData.cars.bumpers);
    applyTransforms(barrelRef.current, BARREL_TRANSFORMS);
    applyTransforms(sandbagRef.current, SANDBAG_TRANSFORMS);
    applyTransforms(looseTireRef.current, LOOSE_TIRE_TRANSFORMS);
    applyTransforms(rubbleRef.current, RUBBLE_TRANSFORMS);
    applyTransforms(lampRef.current, staticData.lamps);
    applyTransforms(skylineBldgRef.current, staticData.skyline.buildings);
    applyTransforms(skylineTowerRef.current, staticData.skyline.minarets);
    applyTransforms(skylineDuneRef.current, staticData.skyline.dunes);
    applyTransforms(awningRef.current, staticData.awnings);
    applyTransforms(palmTrunkRef.current, staticData.palms.trunks);
    applyTransforms(palmFrondRef.current, staticData.palms.fronds);
    applyTransforms(utilityBoxRef.current, staticData.utilityBoxes);
    applyTransforms(utilityDetailRef.current, staticData.utilityDetails);
    applyTransforms(palletRef.current, staticData.pallets);
    applyTransforms(potRef.current, staticData.pots);
    applyTransforms(contactAoRef.current, staticData.contactAo);
  }, [staticData]);

  return (
    <group name="dust2-architecture-and-props">
      {/* 1. Moroccan stone cornices, pilasters & curved arches (reusing sandstoneTrim PBR) */}
      <instancedMesh
        ref={corniceRef}
        args={[assets.unitBox, materials.sandstoneTrim, CORNICE_AND_PILASTER_TRANSFORMS.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={archRef}
        args={[assets.archGeo, materials.sandstoneTrim, ARCH_TRANSFORMS.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />

      {/* 2. High recessed mashrabiya windows & wooden lattice grilles */}
      <instancedMesh
        ref={windowRef}
        args={[assets.unitBox, assets.windowMat, WINDOW_RECESS_TRANSFORMS.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={latticeRef}
        args={[assets.unitBox, assets.latticeMat, staticData.lattices.length]}
        frustumCulled={false}
      />

      {/* 3. Overhead utility poles & aerial wires crossing Long A, Mid & Site B */}
      <instancedMesh
        ref={poleRef}
        args={[assets.unitCyl, assets.poleMat, staticData.poles.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={cableRef}
        args={[assets.unitCyl, assets.cableMat, staticData.cables.length]}
        frustumCulled={false}
      />

      {/* 4. Detailed burnt-out cars (Long A Car & Bombsite B Car) */}
      <instancedMesh
        ref={carBodyRef}
        args={[assets.unitBox, materials.carMetal, staticData.cars.body.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={carGlassRef}
        args={[assets.unitBox, assets.carGlassMat, staticData.cars.glass.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={carTireRef}
        args={[assets.unitCyl, assets.tireMat, staticData.cars.tires.length]}
        frustumCulled={false}
        castShadow
      />
      <instancedMesh
        ref={carRimRef}
        args={[assets.unitCyl, assets.rimMat, staticData.cars.rims.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={carBumperRef}
        args={[assets.unitBox, assets.bumperMat, staticData.cars.bumpers.length]}
        frustumCulled={false}
        castShadow
      />

      {/* 5. Tactical & environmental props in InstancedMesh (non-blocking corners) */}
      <instancedMesh
        ref={barrelRef}
        args={[assets.unitCyl, assets.barrelMat, BARREL_TRANSFORMS.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={sandbagRef}
        args={[assets.unitBox, assets.sandbagMat, SANDBAG_TRANSFORMS.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={looseTireRef}
        args={[assets.tireGeo, assets.tireMat, LOOSE_TIRE_TRANSFORMS.length]}
        frustumCulled={false}
        receiveShadow
      />
      <instancedMesh
        ref={rubbleRef}
        args={[assets.rubbleGeo, assets.rubbleMat, RUBBLE_TRANSFORMS.length]}
        frustumCulled={false}
        receiveShadow
      />

      {/* 6. Spray-paint wall graffiti callouts ("A →", "← B", "SITE A", "SITE B") */}
      {GRAFFITI_PLACEMENTS.map((g) => (
        <mesh
          key={g.id}
          position={[g.pos[0], g.pos[1], g.pos[2]]}
          rotation={[0, g.rotY, 0]}
          scale={[g.size[0], g.size[1], 1]}
          geometry={assets.graffitiGeo}
          material={assets.graffitiMats[g.key]}
          name={g.id}
        />
      ))}

      {/* 7. Upper & Lower Tunnels warm interior ceiling lanterns & point lights */}
      <instancedMesh
        ref={lampRef}
        args={[assets.unitBox, assets.lampMat, staticData.lamps.length]}
        frustumCulled={false}
      />
      {TUNNEL_LAMP_POSITIONS.map((p, idx) => (
        <pointLight
          key={`tunnel-warm-light-${idx}`}
          position={[p[0], p[1] - 0.35, p[2]]}
          color="#ffbe76"
          intensity={3.2}
          distance={16}
          decay={2}
        />
      ))}

      {/* 8. Distant 360° Moroccan desert skyline (buildings, minarets, dunes > 48m) */}
      <instancedMesh
        ref={skylineBldgRef}
        args={[assets.unitBox, assets.skylineBldgMat, staticData.skyline.buildings.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={skylineTowerRef}
        args={[assets.minaretGeo, assets.skylineTowerMat, staticData.skyline.minarets.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={skylineDuneRef}
        args={[assets.duneGeo, assets.skylineDuneMat, staticData.skyline.dunes.length]}
        frustumCulled={false}
      />

      {/* 9. Weathered desert market awnings (terracotta, dusty blue & ochre) */}
      <instancedMesh
        ref={awningRef}
        args={[assets.unitBox, assets.awningMat, staticData.awnings.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />

      {/* 10. Exterior desert palm trees peeking over outer perimeter walls */}
      <instancedMesh
        ref={palmTrunkRef}
        args={[assets.palmTrunkGeo, assets.palmTrunkMat, staticData.palms.trunks.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={palmFrondRef}
        args={[assets.palmFrondGeo, assets.palmFrondMat, staticData.palms.fronds.length]}
        frustumCulled={false}
      />

      {/* 11. High wall-mounted AC units, electrical junction boxes & iron lantern brackets */}
      <instancedMesh
        ref={utilityBoxRef}
        args={[assets.unitBox, assets.utilityBoxMat, staticData.utilityBoxes.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={utilityDetailRef}
        args={[assets.unitBox, assets.bumperMat, staticData.utilityDetails.length]}
        frustumCulled={false}
      />

      {/* 12. Corner wooden pallets & Moroccan terracotta amphorae (outside bot routes) */}
      <instancedMesh
        ref={palletRef}
        args={[assets.unitBox, materials.woodCrate, staticData.pallets.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={potRef}
        args={[assets.potGeo, assets.potMat, staticData.pots.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />

      {/* 13. Soft ground Contact AO strips along key long wall bases (y = 0.008 / 0.908) */}
      <instancedMesh
        ref={contactAoRef}
        args={[assets.graffitiGeo, assets.contactAoMat, staticData.contactAo.length]}
        frustumCulled={false}
      />
    </group>
  );
}
