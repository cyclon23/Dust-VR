import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { WeaponId } from '@core/types';
import {
  createWeaponPbrBundle,
  WEAPON_PBR_DEFAULTS,
} from '@world/materials/pbrTextures';

useGLTF.preload('/models/ak47.glb');
useGLTF.preload('/models/m4a4.glb');
useGLTF.preload('/models/glock.glb');
useGLTF.preload('/models/usp.glb');
useGLTF.preload('/models/glove_right.glb');

interface GlbSightMaterials {
  rearTritium: THREE.MeshStandardMaterial;
  frontTritium: THREE.MeshStandardMaterial;
}

function UspGlbModel({ rearTritium, frontTritium }: GlbSightMaterials) {
  const gltf = useGLTF('/models/usp.glb');
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.15;
        }
      }
    });
    return copy;
  }, [gltf.scene]);

  return (
    <group name="model-usp">
      {/*
        USP-S | Kill Confirmed StatTrak GLB (raw X span = 1.984, suppressor at -X).
        Rotated Y = -PI/2 so suppressor points -Z, centered X (-0.003), leveled so
        suppressor-height rear sight (z = +0.030) and front sight (z = -0.137) sit strictly at y = 0.068.
      */}
      <primitive
        object={cloned}
        scale={0.186}
        position={[-0.003, -0.009, -0.13]}
        rotation={[0, -Math.PI / 2, 0]}
      />
      {/* 2-dot rear cyan tritium micro-dots flanking the rear notch at exact y = 0.068 */}
      <mesh position={[-0.0055, 0.068, 0.03]} material={rearTritium}>
        <boxGeometry args={[0.0018, 0.0022, 0.0018]} />
      </mesh>
      <mesh position={[0.0055, 0.068, 0.03]} material={rearTritium}>
        <boxGeometry args={[0.0018, 0.0022, 0.0018]} />
      </mesh>
      {/* Crisp suppressor-height green front tritium dot on the real front sight (z = -0.137, y = 0.068) */}
      <mesh position={[0, 0.068, -0.137]} material={frontTritium}>
        <boxGeometry args={[0.0024, 0.0032, 0.0024]} />
      </mesh>
    </group>
  );
}

function GlockGlbModel({ rearTritium, frontTritium }: GlbSightMaterials) {
  const gltf = useGLTF('/models/glock.glb');
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.35;
        }
      }
    });
    return copy;
  }, [gltf.scene]);

  return (
    <group name="model-glock">
      {/*
        Glock-18 | Fade (Full Fade FN) GLB (raw Z span = 0.999, rotated Y = PI so muzzle points -Z).
        Scaled to 0.215m real length, leveled so rear sight (z = +0.006) & front sight (z = -0.165)
        align strictly parallel to -Z at x = 0, y = 0.068.
      */}
      <primitive
        object={cloned}
        scale={0.215}
        position={[0, -0.0065, -0.068]}
        rotation={[0, Math.PI, 0]}
      />
      {/* 2-dot rear cyan tritium micro-dots flanking the rear notch at exact y = 0.068 */}
      <mesh position={[-0.0055, 0.068, 0.006]} material={rearTritium}>
        <boxGeometry args={[0.0018, 0.0022, 0.0018]} />
      </mesh>
      <mesh position={[0.0055, 0.068, 0.006]} material={rearTritium}>
        <boxGeometry args={[0.0018, 0.0022, 0.0018]} />
      </mesh>
      {/* Crisp tritium green front sight dot at exact x = 0, y = 0.068 */}
      <mesh position={[0, 0.068, -0.165]} material={frontTritium}>
        <boxGeometry args={[0.0024, 0.0032, 0.0024]} />
      </mesh>
    </group>
  );
}

function M4a4GlbModel({ rearTritium, frontTritium }: GlbSightMaterials) {
  const gltf = useGLTF('/models/m4a4.glb');
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.15;
        }
      }
    });
    return copy;
  }, [gltf.scene]);

  return (
    <group name="model-m4a4">
      {/*
        M4A4 | Howl StatTrak GLB (raw Z span = 1.001, rotated Y = PI so muzzle + A-frame sight point -Z).
        Pitched +0.035 rad (+2.0 deg) and centered X (+0.002) so carry-handle rear sight (z = -0.055)
        and A-frame front sight (z = -0.478) are strictly coplanar and parallel to -Z at y = 0.068.
      */}
      <primitive
        object={cloned}
        scale={0.84}
        position={[0.002, -0.08, -0.14]}
        rotation={[0.035, Math.PI, 0]}
      />
      {/* 2-dot rear cyan tritium micro-dots on rear sight shoulders at exact y = 0.068 */}
      <mesh position={[-0.007, 0.068, -0.055]} material={rearTritium}>
        <boxGeometry args={[0.002, 0.0024, 0.002]} />
      </mesh>
      <mesh position={[0.007, 0.068, -0.055]} material={rearTritium}>
        <boxGeometry args={[0.002, 0.0024, 0.002]} />
      </mesh>
      {/* Crisp tritium green front sight dot centered on the A-frame front post at y = 0.068 */}
      <mesh position={[0, 0.068, -0.478]} material={frontTritium}>
        <boxGeometry args={[0.0028, 0.0038, 0.0028]} />
      </mesh>
    </group>
  );
}

function Ak47GlbModel({ rearTritium, frontTritium }: GlbSightMaterials) {
  const gltf = useGLTF('/models/ak47.glb');
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.25;
        }
      }
    });
    return copy;
  }, [gltf.scene]);

  return (
    <group name="model-ak47">
      {/*
        AK-47 #661 Blue Gem StatTrak GLB (raw Z span = 1.001, rotated Y = PI so muzzle points -Z).
        Raw mesh is already horizontally level (rear sight & front sight within 0.6mm at rotX = 0);
        centered X (+0.012) and leveled at y = -0.060 so rear tangent sight (z = -0.195) and
        front hooded post (z = -0.540) align 100% parallel to -Z at x = 0, y = 0.068.
      */}
      <primitive
        object={cloned}
        scale={0.88}
        position={[0.012, -0.06, -0.13]}
        rotation={[0, Math.PI, 0]}
      />
      {/* 2-dot rear cyan tritium micro-dots flanking the AK tangent notch at exact y = 0.068 */}
      <mesh position={[-0.007, 0.068, -0.195]} material={rearTritium}>
        <boxGeometry args={[0.002, 0.0024, 0.002]} />
      </mesh>
      <mesh position={[0.007, 0.068, -0.195]} material={rearTritium}>
        <boxGeometry args={[0.002, 0.0024, 0.002]} />
      </mesh>
      {/* Crisp tritium green front sight dot centered inside the hooded front sight at x = 0, y = 0.068 */}
      <mesh position={[0, 0.068, -0.54]} material={frontTritium}>
        <boxGeometry args={[0.0028, 0.0038, 0.0028]} />
      </mesh>
    </group>
  );
}

export interface WeaponMaterials {
  darkMetal: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  bladeSteel: THREE.MeshStandardMaterial;
  c4Tan: THREE.MeshStandardMaterial;
  c4Led: THREE.MeshStandardMaterial;
  rearTritium: THREE.MeshStandardMaterial;
  frontTritium: THREE.MeshStandardMaterial;
  gloveBase: THREE.MeshStandardMaterial;
  gloveArmor: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
}

export function useWeaponMaterials(): WeaponMaterials {
  const { materials, pbrBundle } = useMemo(() => {
    const bundle = createWeaponPbrBundle();
    const woodTex = bundle.sets.weaponWood;
    const metalTex = bundle.sets.weaponMetal;
    const woodSpec = WEAPON_PBR_DEFAULTS.weaponWood;
    const metalSpec = WEAPON_PBR_DEFAULTS.weaponMetal;

    const mats: WeaponMaterials = {
      darkMetal: new THREE.MeshStandardMaterial({
        color: '#d4dce6',
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: metalSpec.bumpScale,
        roughnessMap: metalTex.roughnessMap,
        roughness: metalSpec.roughness,
        metalness: metalSpec.metalness,
        envMapIntensity: 1.35,
      }),
      gunmetal: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: metalSpec.bumpScale * 0.85,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.84,
        metalness: 0.88,
        envMapIntensity: 1.55,
      }),
      polymer: new THREE.MeshStandardMaterial({
        color: '#1b1f24',
        roughness: 0.74,
        metalness: 0.14,
        envMapIntensity: 0.65,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: woodTex.map,
        bumpMap: woodTex.bumpMap,
        bumpScale: woodSpec.bumpScale,
        roughnessMap: woodTex.roughnessMap,
        roughness: woodSpec.roughness,
        metalness: woodSpec.metalness,
        envMapIntensity: 0.9,
      }),
      bladeSteel: new THREE.MeshStandardMaterial({
        color: '#c8d4df',
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.008,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.45,
        metalness: 0.92,
        envMapIntensity: 1.5,
      }),
      c4Tan: new THREE.MeshStandardMaterial({
        color: '#b99b6b',
        roughness: 0.85,
        metalness: 0.05,
      }),
      c4Led: new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 1.6,
        roughness: 0.3,
      }),
      rearTritium: new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#7dd3fc',
        emissiveIntensity: 1.6,
        roughness: 0.2,
        toneMapped: false,
      }),
      frontTritium: new THREE.MeshStandardMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 2.8,
        roughness: 0.15,
        toneMapped: false,
      }),
      gloveBase: new THREE.MeshStandardMaterial({
        color: '#2c2926',
        roughness: 0.78,
        metalness: 0.08,
        envMapIntensity: 0.55,
      }),
      gloveArmor: new THREE.MeshStandardMaterial({
        color: '#171b21',
        roughness: 0.45,
        metalness: 0.42,
        envMapIntensity: 0.9,
      }),
      skin: new THREE.MeshStandardMaterial({
        color: '#c99774',
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.45,
      }),
    };

    return { materials: mats, pbrBundle: bundle };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
      pbrBundle.dispose();
    };
  }, [materials, pbrBundle]);

  return materials;
}

interface WeaponModelProps {
  weaponId: WeaponId;
  materials: WeaponMaterials;
}

/**
 * Modular low-poly 3D weapon geometry in grip-local coordinates:
 * - Origin (0,0,0) = dominant hand grip center
 * - -Z = barrel / aim axis
 * - +Y = up
 * - Iron sights (rear notch + front post) aligned strictly at x = 0, y = 0.068
 *   with a clear open rear notch and crisp emissive front post for VR & Desktop ADS.
 */
export function WeaponModel({ weaponId, materials: m }: WeaponModelProps) {
  switch (weaponId) {
    case 'ak47':
      return (
        <Suspense
          fallback={
            <group name="model-ak47-fallback">
              <mesh position={[0, 0.032, -0.06]} material={m.darkMetal}>
                <boxGeometry args={[0.038, 0.052, 0.24]} />
              </mesh>
            </group>
          }
        >
          <Ak47GlbModel rearTritium={m.rearTritium} frontTritium={m.frontTritium} />
        </Suspense>
      );

    case 'm4a4':
      return (
        <Suspense
          fallback={
            <group name="model-m4a4-fallback">
              <mesh position={[0, 0.032, -0.06]} material={m.darkMetal}>
                <boxGeometry args={[0.038, 0.05, 0.22]} />
              </mesh>
            </group>
          }
        >
          <M4a4GlbModel rearTritium={m.rearTritium} frontTritium={m.frontTritium} />
        </Suspense>
      );

    case 'glock':
      return (
        <Suspense
          fallback={
            <group name="model-glock-fallback">
              <mesh position={[0, 0.044, -0.095]} material={m.darkMetal}>
                <boxGeometry args={[0.03, 0.028, 0.22]} />
              </mesh>
            </group>
          }
        >
          <GlockGlbModel rearTritium={m.rearTritium} frontTritium={m.frontTritium} />
        </Suspense>
      );

    case 'usp':
      return (
        <Suspense
          fallback={
            <group name="model-usp-fallback">
              <mesh position={[0, 0.044, -0.09]} material={m.gunmetal}>
                <boxGeometry args={[0.03, 0.028, 0.21]} />
              </mesh>
            </group>
          }
        >
          <UspGlbModel rearTritium={m.rearTritium} frontTritium={m.frontTritium} />
        </Suspense>
      );

    case 'knife':
      return (
        <group name="model-knife">
          {/* Ergonomic handle */}
          <mesh position={[0, 0, 0.015]} material={m.polymer}>
            <boxGeometry args={[0.024, 0.032, 0.105]} />
          </mesh>
          {/* Crossguard */}
          <mesh position={[0, 0.002, -0.04]} material={m.darkMetal}>
            <boxGeometry args={[0.034, 0.056, 0.012]} />
          </mesh>
          {/* Combat blade */}
          <mesh position={[0, 0.008, -0.145]} material={m.bladeSteel}>
            <boxGeometry args={[0.006, 0.028, 0.2]} />
          </mesh>
          {/* Tapered tip */}
          <mesh position={[0, 0.011, -0.25]} rotation={[0.35, 0, 0]} material={m.bladeSteel}>
            <boxGeometry args={[0.005, 0.018, 0.032]} />
          </mesh>
        </group>
      );

    case 'c4':
      return (
        <group name="model-c4">
          {/* Explosive brick pack */}
          <mesh position={[0, 0.02, -0.06]} material={m.c4Tan}>
            <boxGeometry args={[0.16, 0.055, 0.12]} />
          </mesh>
          {/* Binding straps */}
          <mesh position={[-0.045, 0.02, -0.06]} material={m.polymer}>
            <boxGeometry args={[0.018, 0.06, 0.124]} />
          </mesh>
          <mesh position={[0.045, 0.02, -0.06]} material={m.polymer}>
            <boxGeometry args={[0.018, 0.06, 0.124]} />
          </mesh>
          {/* Digital keypad & timer plate */}
          <mesh position={[0, 0.051, -0.06]} material={m.darkMetal}>
            <boxGeometry args={[0.088, 0.01, 0.075]} />
          </mesh>
          {/* Status LED */}
          <mesh position={[0.028, 0.058, -0.082]} material={m.c4Led}>
            <boxGeometry args={[0.014, 0.006, 0.014]} />
          </mesh>
        </group>
      );
  }
}

export interface HandSocketTransform {
  position: [number, number, number];
  rotation: [number, number, number];
}

export interface WeaponHandSockets {
  dominant: HandSocketTransform;
  support: HandSocketTransform | null;
}

/**
 * Calibrated local hand sockets in `activeWeaponRoot` space (grip origin = 0,0,0; barrel = -Z).
 * Inner PandoraGloveGlb is normalized so:
 *   - fingers point -Z, wrist cuff at +Z, thumb points +Y
 *   - right glove palm faces -X (onto pistol grip)
 *   - left glove palm faces +X (so outer +Z roll rotates palm straight UP under the handguard)
 */
export const WEAPON_HAND_SOCKETS: Record<WeaponId, WeaponHandSockets> = {
  ak47: {
    dominant: {
      position: [0.006, -0.072, 0.032],
      rotation: [0.26, 0.02, 0.04],
    },
    support: {
      position: [0.006, -0.018, -0.255],
      rotation: [0.12, -0.16, 1.42],
    },
  },
  m4a4: {
    dominant: {
      position: [0.008, -0.084, 0.024],
      rotation: [0.26, 0.02, 0.04],
    },
    support: {
      position: [0.006, -0.042, -0.265],
      rotation: [0.12, -0.16, 1.42],
    },
  },
  glock: {
    dominant: {
      position: [0.005, -0.028, 0.032],
      rotation: [0.24, 0.02, 0.04],
    },
    support: null,
  },
  usp: {
    dominant: {
      position: [0.005, -0.028, 0.032],
      rotation: [0.24, 0.02, 0.04],
    },
    support: null,
  },
  knife: {
    dominant: {
      position: [0.022, -0.035, 0.025],
      rotation: [0, 0, 0.05],
    },
    support: null,
  },
  c4: {
    dominant: {
      position: [0.055, -0.03, 0.01],
      rotation: [0, -0.25, 0.25],
    },
    support: null,
  },
};

function PandoraGloveGlb({ side }: { side: 'left' | 'right' }) {
  const gltf = useGLTF('/models/glove_right.glb');
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          const std = mat as THREE.MeshStandardMaterial;
          std.envMapIntensity = 0.85;
          if (side === 'left') {
            std.side = THREE.DoubleSide;
          }
        }
      }
    });
    return copy;
  }, [gltf.scene, side]);

  const isRight = side === 'right';
  const sx = isRight ? 0.19 : -0.19;

  // Inner normalization ONLY: fingers point -Z, wrist at +Z, thumb +Y, palm inward (-X for right, +X for left).
  // All socket positioning/rolling happens on the parent group so Euler order is completely intuitive.
  return (
    <group name={`glove-${side}`}>
      <primitive
        object={cloned}
        scale={[sx, 0.19, 0.19]}
        rotation={[0, Math.PI, 0]}
      />
    </group>
  );
}

/**
 * Clean VR-first Sport Gloves | Pandora's Box (.glb) with short Velcro wrist cuff (NO forearm/sleeve).
 * Follows the Half-Life: Alyx / Pavlov VR standard for zero elbow-IK dissociation
 * and an unobstructed view of weapons and iron sights.
 */
export function TacticalGloveModel({
  side,
  materials: m,
}: {
  side: 'left' | 'right';
  team?: 'T' | 'CT';
  materials: WeaponMaterials;
}) {
  return (
    <Suspense
      fallback={
        <mesh position={[0, -0.04, 0.01]} material={m.gloveBase}>
          <boxGeometry args={[0.065, 0.045, 0.09]} />
        </mesh>
      }
    >
      <PandoraGloveGlb side={side} />
    </Suspense>
  );
}
