import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { DUST2_BLOCKS, type Dust2MaterialKey, type MapBlock } from './dust2Layout';
import { Dust2Architecture } from './Dust2Architecture';
import {
  DUST2_MATERIAL_KEYS,
  DUST2_PBR_DEFAULTS,
  createDust2PbrBundle,
} from '@world/materials/pbrTextures';

const _tmpMatrix = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();

interface InstancedBatch {
  id: string;
  materialKey: Dust2MaterialKey;
  blocks: MapBlock[];
  castShadow: boolean;
  receiveShadow: boolean;
}

function shouldBlockCastShadow(block: MapBlock): boolean {
  if (block.materialKey === 'siteAccent') return false;
  return block.category !== 'floor' && block.category !== 'ramp';
}

interface InstancedBlockGroupProps {
  blocks: readonly MapBlock[];
  geometry: THREE.BoxGeometry;
  material: THREE.MeshStandardMaterial;
  castShadow: boolean;
  receiveShadow: boolean;
}

function InstancedBlockGroup({
  blocks,
  geometry,
  material,
  castShadow,
  receiveShadow,
}: InstancedBlockGroupProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      _tmpPos.set(b.position.x, b.position.y, b.position.z);
      if (b.rotation) {
        _tmpEuler.set(b.rotation.x, b.rotation.y, b.rotation.z, 'XYZ');
        _tmpQuat.setFromEuler(_tmpEuler);
      } else {
        _tmpQuat.identity();
      }
      _tmpScale.set(b.size.x, b.size.y, b.size.z);
      _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
      mesh.setMatrixAt(i, _tmpMatrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [blocks]);

  if (blocks.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, blocks.length]}
      frustumCulled={false}
      receiveShadow={receiveShadow}
      castShadow={castShadow}
    />
  );
}

function ModularDust2Map() {
  const { unitBox, pbrBundle, materials, batches, collidableBlocks } = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const bundle = createDust2PbrBundle();

    const mats = {} as Record<Dust2MaterialKey, THREE.MeshStandardMaterial>;
    const castGroups = {} as Record<Dust2MaterialKey, MapBlock[]>;
    const receiveOnlyGroups = {} as Record<Dust2MaterialKey, MapBlock[]>;

    for (const key of DUST2_MATERIAL_KEYS) {
      const spec = DUST2_PBR_DEFAULTS[key];
      const texSet = bundle.sets[key];
      mats[key] = new THREE.MeshStandardMaterial({
        map: texSet.map,
        bumpMap: texSet.bumpMap,
        bumpScale: spec.bumpScale,
        roughnessMap: texSet.roughnessMap,
        roughness: spec.roughness,
        metalness: spec.metalness,
      });
      castGroups[key] = [];
      receiveOnlyGroups[key] = [];
    }

    const collidables: MapBlock[] = [];
    for (let i = 0; i < DUST2_BLOCKS.length; i++) {
      const block = DUST2_BLOCKS[i];
      if (block.renderVisual !== false) {
        if (shouldBlockCastShadow(block)) {
          castGroups[block.materialKey].push(block);
        } else {
          receiveOnlyGroups[block.materialKey].push(block);
        }
      }
      if (block.collidable) {
        collidables.push(block);
      }
    }

    // Build compact InstancedMesh batches (<= 12 draw calls total for Quest 3)
    const instancedBatches: InstancedBatch[] = [];
    for (const key of DUST2_MATERIAL_KEYS) {
      if (receiveOnlyGroups[key].length > 0) {
        instancedBatches.push({
          id: `${key}-receive`,
          materialKey: key,
          blocks: receiveOnlyGroups[key],
          castShadow: false,
          receiveShadow: true,
        });
      }
      if (castGroups[key].length > 0) {
        instancedBatches.push({
          id: `${key}-cast`,
          materialKey: key,
          blocks: castGroups[key],
          castShadow: true,
          receiveShadow: true,
        });
      }
    }

    return {
      unitBox: box,
      pbrBundle: bundle,
      materials: mats,
      batches: instancedBatches,
      collidableBlocks: collidables,
    };
  }, []);

  // Upgrade Dust 2 surfaces to real photogrammetry 1K CC0 PBR textures (Poly Haven)
  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    const loadedTextures: THREE.Texture[] = [];

    const loadTex = (url: string, repeatX: number, repeatY: number, isColor: boolean) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(
          url,
          (tex) => {
            if (cancelled) {
              tex.dispose();
              return;
            }
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(repeatX, repeatY);
            tex.anisotropy = 4;
            tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.needsUpdate = true;
            loadedTextures.push(tex);
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    const applySet = async (
      key: Dust2MaterialKey,
      prefix: string,
      rx: number,
      ry: number,
      tintHex: string,
      normalScale: number,
      roughness: number
    ) => {
      try {
        const [diff, nor, rough] = await Promise.all([
          loadTex(`/textures/${prefix}_diff.jpg`, rx, ry, true),
          loadTex(`/textures/${prefix}_nor.jpg`, rx, ry, false),
          loadTex(`/textures/${prefix}_rough.jpg`, rx, ry, false),
        ]);
        if (cancelled) return;
        const mat = materials[key];
        mat.map = diff;
        mat.normalMap = nor;
        mat.normalScale.set(normalScale, normalScale);
        mat.bumpMap = null;
        mat.roughnessMap = rough;
        mat.roughness = roughness;
        mat.color.set(tintHex);
        mat.needsUpdate = true;
      } catch {
        // Keep procedural PBR fallback if texture unavailable
      }
    };

    void Promise.all([
      applySet('sandstoneWall', 'wall', 2.4, 1.2, '#e6cfab', 1.2, 0.94),
      applySet('sandstoneTrim', 'wall', 2.0, 0.6, '#cfb082', 1.25, 0.92),
      applySet('sandFloor', 'sand', 6.0, 6.0, '#ebd8b4', 1.15, 0.96),
      applySet('concrete', 'concrete', 3.5, 3.5, '#dcd6c8', 1.0, 0.9),
      applySet('woodCrate', 'wood', 1.5, 1.5, '#d6b48a', 1.2, 0.88),
      applySet('metalDoor', 'metal', 1.5, 1.5, '#8fa3b0', 1.25, 0.65),
    ]);

    return () => {
      cancelled = true;
      for (const tex of loadedTextures) {
        tex.dispose();
      }
    };
  }, [materials]);

  useEffect(() => {
    return () => {
      unitBox.dispose();
      for (const key of DUST2_MATERIAL_KEYS) {
        materials[key].dispose();
      }
      pbrBundle.dispose();
    };
  }, [unitBox, materials, pbrBundle]);

  return (
    <group name="dust2-modular-map">
      {/* Visual PBR geometry batched into <= 12 InstancedMesh draw calls for Quest 3 */}
      {batches.map((batch) => (
        <InstancedBlockGroup
          key={batch.id}
          blocks={batch.blocks}
          geometry={unitBox}
          material={materials[batch.materialKey]}
          castShadow={batch.castShadow}
          receiveShadow={batch.receiveShadow}
        />
      ))}

      {/* Moroccan architecture, arches, detailed cars, InstancedMesh props, graffiti & distant skyline */}
      <Dust2Architecture materials={materials} />

      {/* Single fixed RigidBody with primitive CuboidColliders matching dust2Layout */}
      <RigidBody type="fixed" colliders={false} name="dust2-static-colliders">
        {collidableBlocks.map((b) => (
          <CuboidCollider
            key={b.id}
            args={[b.size.x * 0.5, b.size.y * 0.5, b.size.z * 0.5]}
            position={[b.position.x, b.position.y, b.position.z]}
            rotation={b.rotation ? [b.rotation.x, b.rotation.y, b.rotation.z] : undefined}
            friction={0.8}
          />
        ))}
      </RigidBody>
    </group>
  );
}

interface GlbDust2SceneProps {
  url: string;
}

function GlbDust2Scene({ url }: GlbDust2SceneProps) {
  const gltf = useGLTF(url);

  useEffect(() => {
    gltf.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }, [gltf.scene]);

  return (
    <RigidBody type="fixed" colliders="trimesh" name="dust2-glb-map">
      <primitive object={gltf.scene} />
    </RigidBody>
  );
}

interface MapErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface MapErrorBoundaryState {
  hasError: boolean;
}

class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  state: MapErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface Dust2MapProps {
  /**
   * Optional path/URL to an optimized Blender `.glb` (Draco/Meshopt) map.
   * Automatically falls back to the modular Dust 2 blockout while loading or if unavailable.
   */
  glbUrl?: string;
}

export function Dust2Map({ glbUrl }: Dust2MapProps) {
  if (!glbUrl) {
    return <ModularDust2Map />;
  }

  return (
    <MapErrorBoundary fallback={<ModularDust2Map />}>
      <Suspense fallback={<ModularDust2Map />}>
        <GlbDust2Scene url={glbUrl} />
      </Suspense>
    </MapErrorBoundary>
  );
}
