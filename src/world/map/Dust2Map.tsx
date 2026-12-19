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

/**
 * Injects world-space 1:1 meter UV projection (zero stretching on arbitrary InstancedMesh box sizes)
 * + subtle Dust 2 ground-contact sand weathering & sun-baked tonal variation at zero extra draw calls.
 */
function applyWorldSpaceBoxMaterial(
  mat: THREE.MeshStandardMaterial,
  tilePerMeter: number,
  addWallWeathering: boolean
): void {
  mat.customProgramCacheKey = () =>
    `dust2-wsuv-${tilePerMeter.toFixed(3)}-${addWallWeathering ? 'wall' : 'flat'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDustTileScale = { value: tilePerMeter };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uDustTileScale;
        varying vec3 vDustWorldPos;
        varying vec3 vDustWorldNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 dustWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          dustWp = instanceMatrix * dustWp;
        #endif
        dustWp = modelMatrix * dustWp;
        vDustWorldPos = dustWp.xyz;
        vec3 dustWn = objectNormal;
        #ifdef USE_INSTANCING
          dustWn = mat3( instanceMatrix ) * dustWn;
        #endif
        vDustWorldNorm = normalize( mat3( modelMatrix ) * dustWn );
        vec3 dustAbsN = abs( vDustWorldNorm );
        vec2 dustUv = dustAbsN.y > 0.55
          ? vDustWorldPos.xz
          : ( dustAbsN.x > 0.55 ? vec2( vDustWorldPos.z, vDustWorldPos.y ) : vec2( vDustWorldPos.x, vDustWorldPos.y ) );
        dustUv *= uDustTileScale;
        #ifdef USE_MAP
          vMapUv = dustUv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = dustUv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = dustUv;
        #endif
        #ifdef USE_BUMPMAP
          vBumpMapUv = dustUv;
        #endif`
      );

    if (addWallWeathering) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vDustWorldPos;
          varying vec3 vDustWorldNorm;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // Subtle ground-contact sand buildup + ambient occlusion near floor (0..0.95m)
          float dustGround = 1.0 - smoothstep( 0.0, 0.95, max( 0.0, vDustWorldPos.y ) );
          float dustBaseAo = mix( 1.0, 0.78, dustGround * ( 1.0 - abs( vDustWorldNorm.y ) ) );
          // Gentle large-scale sun-baked plaster tonal variation so long walls never look flat
          float dustMacro = sin( vDustWorldPos.x * 0.24 + vDustWorldPos.z * 0.17 )
                          * cos( vDustWorldPos.z * 0.21 - vDustWorldPos.y * 0.35 ) * 0.065;
          // Warm upper parapet sun-bleach
          float dustSunTop = smoothstep( 2.4, 4.4, vDustWorldPos.y ) * 0.06;
          // True localized interior shadow for roofed tunnels & Long Doors (keeps exterior blazing bright!)
          float inUpper = step( -36.5, vDustWorldPos.x ) * step( vDustWorldPos.x, -23.5 )
                        * step( -17.5, vDustWorldPos.z ) * step( vDustWorldPos.z, 12.2 )
                        * step( vDustWorldPos.y, 4.2 );
          float inLower = step( -24.2, vDustWorldPos.x ) * step( vDustWorldPos.x, -16.8 )
                        * step( -9.8, vDustWorldPos.z ) * step( vDustWorldPos.z, -4.1 )
                        * step( vDustWorldPos.y, 4.2 );
          float inLongDoors = step( 11.2, vDustWorldPos.x ) * step( vDustWorldPos.x, 21.8 )
                            * step( 6.2, vDustWorldPos.z ) * step( vDustWorldPos.z, 14.8 )
                            * step( vDustWorldPos.y, 4.2 );
          float dustIndoorShade = mix( 1.0, 0.44, clamp( inUpper + inLower + inLongDoors, 0.0, 1.0 ) );
          diffuseColor.rgb *= dustBaseAo * dustIndoorShade * ( 1.0 + dustMacro + dustSunTop );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.68, 0.58, 0.43 ), dustGround * 0.22 * ( 1.0 - abs( vDustWorldNorm.y ) ) );`
        );
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vDustWorldPos;
          varying vec3 vDustWorldNorm;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // True localized interior floor/crate shading inside roofed tunnels & Long Doors
          float inUpper = step( -36.5, vDustWorldPos.x ) * step( vDustWorldPos.x, -23.5 )
                        * step( -17.5, vDustWorldPos.z ) * step( vDustWorldPos.z, 12.2 )
                        * step( vDustWorldPos.y, 4.2 );
          float inLower = step( -24.2, vDustWorldPos.x ) * step( vDustWorldPos.x, -16.8 )
                        * step( -9.8, vDustWorldPos.z ) * step( vDustWorldPos.z, -4.1 )
                        * step( vDustWorldPos.y, 4.2 );
          float inLongDoors = step( 11.2, vDustWorldPos.x ) * step( vDustWorldPos.x, 21.8 )
                            * step( 6.2, vDustWorldPos.z ) * step( vDustWorldPos.z, 14.8 )
                            * step( vDustWorldPos.y, 4.2 );
          float dustIndoorShade = mix( 1.0, 0.46, clamp( inUpper + inLower + inLongDoors, 0.0, 1.0 ) );
          diffuseColor.rgb *= dustIndoorShade;`
        );
    }
  };
}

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
      const mat = new THREE.MeshStandardMaterial({
        map: texSet.map,
        bumpMap: texSet.bumpMap,
        bumpScale: spec.bumpScale,
        roughnessMap: texSet.roughnessMap,
        roughness: spec.roughness,
        metalness: spec.metalness,
      });
      if (key === 'sandstoneWall') {
        applyWorldSpaceBoxMaterial(mat, 0.62, true);
      } else if (key === 'sandstoneTrim') {
        applyWorldSpaceBoxMaterial(mat, 0.72, true);
      } else if (key === 'sandFloor') {
        applyWorldSpaceBoxMaterial(mat, 1.05, false);
      } else if (key === 'concrete') {
        applyWorldSpaceBoxMaterial(mat, 0.72, false);
      } else if (key === 'woodCrate') {
        applyWorldSpaceBoxMaterial(mat, 1.05, false);
      } else if (key === 'metalDoor') {
        applyWorldSpaceBoxMaterial(mat, 0.78, false);
      }
      mats[key] = mat;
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
      applySet('sandstoneWall', 'wall', 1, 1, '#e6cfab', 1.65, 0.92),
      applySet('sandstoneTrim', 'wall', 1, 1, '#c9a675', 1.75, 0.9),
      applySet('sandFloor', 'sand', 1, 1, '#ebd8b4', 1.45, 0.95),
      applySet('concrete', 'concrete', 1, 1, '#dcd6c8', 1.35, 0.88),
      applySet('woodCrate', 'wood', 1, 1, '#d6b48a', 1.55, 0.86),
      applySet('metalDoor', 'metal', 1, 1, '#8fa3b0', 1.6, 0.58),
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
