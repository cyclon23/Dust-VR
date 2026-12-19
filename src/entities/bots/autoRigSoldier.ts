import * as THREE from 'three';

export interface SoldierRigHandle {
  root: THREE.Group;
  bones: {
    hips: THREE.Bone;
    spine: THREE.Bone;
    head: THREE.Bone;
    thighL: THREE.Bone;
    kneeL: THREE.Bone;
    thighR: THREE.Bone;
    kneeR: THREE.Bone;
    armL: THREE.Bone;
    armR: THREE.Bone;
  };
  restHipsY: number;
  dispose: () => void;
}

function distToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = THREE.MathUtils.clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Converts a realistic A-pose human tactical soldier `.glb` (height normalized to 1.78m)
 * into a 9-bone THREE.SkinnedMesh with real knee articulation (`thigh -> knee`),
 * smooth shoulder/hip blending, and calibrated matte-satin tactical PBR (no daylight rim wash).
 *
 * Facing convention:
 * In `BotVisual.tsx`, bots face `-Z`. TRELLIS front-view models face `+Z` by default,
 * so `flipFacingY180 = true` rotates the baked geometry 180° around Y to face `-Z`.
 */
export function buildAutoRiggedSoldier(
  sourceScene: THREE.Object3D,
  targetHeight = 1.78,
  flipFacingY180 = true
): SoldierRigHandle {
  sourceScene.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(sourceScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  fullBox.getSize(size);
  fullBox.getCenter(center);

  const rawHeight = Math.max(size.y, 0.001);
  const scale = targetHeight / rawHeight;
  const minY = fullBox.min.y;
  const H = targetHeight;

  // Bone hierarchy (9 bones):
  // 0: hips, 1: spine, 2: head, 3: thighL, 4: kneeL, 5: thighR, 6: kneeR, 7: armL, 8: armR
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.51 * H, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.14 * H, 0); // world y ~ 0.65H
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.21 * H, 0); // world y ~ 0.86H (neck/head pivot)
  spine.add(head);

  const thighL = new THREE.Bone();
  thighL.name = 'ThighL';
  thighL.position.set(-0.075 * H, -0.02 * H, 0); // -X is character left when facing -Z
  hips.add(thighL);

  const kneeL = new THREE.Bone();
  kneeL.name = 'KneeL';
  kneeL.position.set(0, -0.22 * H, 0); // world y ~ 0.27H
  thighL.add(kneeL);

  const thighR = new THREE.Bone();
  thighR.name = 'ThighR';
  thighR.position.set(0.075 * H, -0.02 * H, 0); // +X is character right when facing -Z
  hips.add(thighR);

  const kneeR = new THREE.Bone();
  kneeR.name = 'KneeR';
  kneeR.position.set(0, -0.22 * H, 0); // world y ~ 0.27H
  thighR.add(kneeR);

  const armL = new THREE.Bone();
  armL.name = 'ArmL';
  armL.position.set(-0.135 * H, 0.14 * H, 0); // shoulder world y ~ 0.79H
  spine.add(armL);

  const armR = new THREE.Bone();
  armR.name = 'ArmR';
  armR.position.set(0.135 * H, 0.14 * H, 0); // shoulder world y ~ 0.79H
  spine.add(armR);

  const bones = [hips, spine, head, thighL, kneeL, thighR, kneeR, armL, armR];
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const rotMat = flipFacingY180
    ? new THREE.Matrix4().makeRotationY(Math.PI)
    : new THREE.Matrix4();

  const normMatrix = new THREE.Matrix4()
    .multiply(rotMat)
    .multiply(
      new THREE.Matrix4()
        .makeTranslation(-center.x * scale, -minY * scale, -center.z * scale)
        .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    );

  let skeletonAttached = false;

  sourceScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const srcMesh = child as THREE.Mesh;

    const geom = srcMesh.geometry.clone();
    const bakeMat = normMatrix.clone().multiply(srcMesh.matrixWorld);
    geom.applyMatrix4(bakeMat);
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }

    const posAttr = geom.attributes.position;
    const vCount = posAttr.count;
    const skinIndices = new Uint16Array(vCount * 4);
    const skinWeights = new Float32Array(vCount * 4);

    const inv2SigmaSq = 1 / (2 * 0.036 * 0.036);
    const inv2KneeSigmaSq = 1 / (2 * 0.026 * 0.026);

    for (let i = 0; i < vCount; i += 1) {
      const nx = posAttr.getX(i) / H;
      const ny = posAttr.getY(i) / H;

      // Normalized human A-pose segments (facing -Z: left is -X, right is +X)
      const dHips = Math.max(0, distToSegment2D(nx, ny, 0, 0.46, 0, 0.56) - 0.11);
      const dSpine = Math.max(0, distToSegment2D(nx, ny, 0, 0.58, 0, 0.80) - 0.12);
      const dHead = Math.max(0, distToSegment2D(nx, ny, 0, 0.85, 0, 0.98) - 0.08);

      const dThighL = Math.max(0, distToSegment2D(nx, ny, -0.075, 0.28, -0.075, 0.48) - 0.055);
      const dKneeL = Math.max(0, distToSegment2D(nx, ny, -0.08, 0.02, -0.075, 0.25) - 0.055);

      const dThighR = Math.max(0, distToSegment2D(nx, ny, 0.075, 0.28, 0.075, 0.48) - 0.055);
      const dKneeR = Math.max(0, distToSegment2D(nx, ny, 0.08, 0.02, 0.075, 0.25) - 0.055);

      // A-pose arms slope outward from shoulder (~0.13, 0.79) down to hands (~0.30, 0.48)
      const dArmL = Math.max(0, distToSegment2D(nx, ny, -0.14, 0.78, -0.31, 0.48) - 0.048);
      const dArmR = Math.max(0, distToSegment2D(nx, ny, 0.14, 0.78, 0.31, 0.48) - 0.048);

      const wHips =
        smoothstep(0.40, 0.49, ny) *
        (1 - smoothstep(0.57, 0.65, ny)) *
        Math.exp(-dHips * dHips * inv2SigmaSq);
      const wSpine =
        smoothstep(0.52, 0.62, ny) *
        (1 - smoothstep(0.81, 0.87, ny)) *
        Math.exp(-dSpine * dSpine * inv2SigmaSq);
      const wHead = smoothstep(0.82, 0.87, ny) * Math.exp(-dHead * dHead * inv2SigmaSq);

      const leftLegMask = smoothstep(-0.005, 0.03, -nx) * (1 - smoothstep(0.46, 0.52, ny));
      const rightLegMask = smoothstep(-0.005, 0.03, nx) * (1 - smoothstep(0.46, 0.52, ny));

      const wThighL =
        leftLegMask * smoothstep(0.255, 0.295, ny) * Math.exp(-dThighL * dThighL * inv2KneeSigmaSq);
      const wKneeL =
        leftLegMask * (1 - smoothstep(0.255, 0.295, ny)) * Math.exp(-dKneeL * dKneeL * inv2KneeSigmaSq);

      const wThighR =
        rightLegMask * smoothstep(0.255, 0.295, ny) * Math.exp(-dThighR * dThighR * inv2KneeSigmaSq);
      const wKneeR =
        rightLegMask * (1 - smoothstep(0.255, 0.295, ny)) * Math.exp(-dKneeR * dKneeR * inv2KneeSigmaSq);

      const wArmL =
        smoothstep(0.11, 0.16, -nx) *
        smoothstep(0.42, 0.50, ny) *
        Math.exp(-dArmL * dArmL * inv2SigmaSq);
      const wArmR =
        smoothstep(0.11, 0.16, nx) *
        smoothstep(0.42, 0.50, ny) *
        Math.exp(-dArmR * dArmR * inv2SigmaSq);

      const candidates: Array<[number, number]> = [
        [0, wHips],
        [1, wSpine],
        [2, wHead],
        [3, wThighL],
        [4, wKneeL],
        [5, wThighR],
        [6, wKneeR],
        [7, wArmL],
        [8, wArmR],
      ];

      candidates.sort((a, b) => b[1] - a[1]);
      let total =
        candidates[0][1] + candidates[1][1] + candidates[2][1] + candidates[3][1];
      if (total <= 1e-6) {
        candidates[0] = [ny > 0.55 ? 1 : 0, 1];
        total = 1;
      }

      for (let k = 0; k < 4; k += 1) {
        skinIndices[i * 4 + k] = candidates[k][0];
        skinWeights[i * 4 + k] = candidates[k][1] / total;
      }
    }

    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const tuneMaterial = (material: THREE.Material) => {
      const cloned = material.clone();
      if (cloned instanceof THREE.MeshStandardMaterial) {
        cloned.roughness = 0.78;
        cloned.metalness = 0.04;
        cloned.envMapIntensity = 0.6;
      }
      return cloned;
    };

    const mat = Array.isArray(srcMesh.material)
      ? srcMesh.material.map(tuneMaterial)
      : tuneMaterial(srcMesh.material);

    const skinnedMesh = new THREE.SkinnedMesh(geom, mat);
    skinnedMesh.castShadow = true;
    skinnedMesh.receiveShadow = true;
    skinnedMesh.frustumCulled = false;

    if (!skeletonAttached) {
      skinnedMesh.add(hips);
      skeletonAttached = true;
    }

    root.add(skinnedMesh);
    root.updateMatrixWorld(true);

    const skeleton = new THREE.Skeleton(bones);
    skinnedMesh.bind(skeleton);

    disposables.push(geom);
    if (Array.isArray(mat)) {
      mat.forEach((m) => disposables.push(m));
    } else {
      disposables.push(mat);
    }
  });

  return {
    root,
    bones: { hips, spine, head, thighL, kneeL, thighR, kneeR, armL, armR },
    restHipsY: hips.position.y,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
