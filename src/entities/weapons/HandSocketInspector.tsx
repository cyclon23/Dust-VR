import { useEffect } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WeaponId } from '@core/types';
import { DesertEnvironment } from '@world/materials/DesertEnvironment';
import {
  TacticalGloveModel,
  WEAPON_HAND_SOCKETS,
  WeaponModel,
  useWeaponMaterials,
} from './WeaponModels';

type InspectView = 'left' | 'right' | 'top' | 'fpv';

const CAMERA_PRESETS: Record<
  InspectView,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  left: { pos: [-0.72, 0.04, -0.14], target: [0, -0.02, -0.14] },
  right: { pos: [0.72, 0.04, -0.14], target: [0, -0.02, -0.14] },
  top: { pos: [0, 0.78, -0.14], target: [0, -0.02, -0.14] },
  fpv: { pos: [-0.14, 0.14, 0.36], target: [0, 0.0, -0.25] },
};

function CameraSetup({ view }: { view: InspectView }) {
  const { camera } = useThree();
  useEffect(() => {
    const preset = CAMERA_PRESETS[view];
    camera.position.set(...preset.pos);
    camera.lookAt(...preset.target);
    camera.updateProjectionMatrix();
  }, [camera, view]);
  return null;
}

function InspectedWeaponRig({ weaponId }: { weaponId: WeaponId }) {
  const materials = useWeaponMaterials();
  const sockets = WEAPON_HAND_SOCKETS[weaponId];

  return (
    <group>
      <WeaponModel weaponId={weaponId} materials={materials} />
      <group
        position={sockets.dominant.position}
        rotation={sockets.dominant.rotation}
      >
        <TacticalGloveModel side="right" materials={materials} />
      </group>
      {sockets.support && (
        <group
          position={sockets.support.position}
          rotation={sockets.support.rotation}
        >
          <TacticalGloveModel side="left" materials={materials} />
        </group>
      )}
    </group>
  );
}

/**
 * Multi-angle 3D studio inspector (`?inspect=hands&weapon=ak47&view=left|right|top|fpv`)
 * to verify millimeter-exact placement of both gloves on any weapon.
 */
export function HandSocketInspector({
  weaponId,
  view,
}: {
  weaponId: WeaponId;
  view: InspectView;
}) {
  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', background: '#262b33' }}>
      <Canvas
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.1,
        }}
        camera={{ near: 0.01, far: 20, fov: 46 }}
      >
        <color attach="background" args={['#2b313a']} />
        <DesertEnvironment intensity={0.85} />
        <hemisphereLight args={['#ffffff', '#6b7280', 1.1]} />
        <directionalLight position={[2, 3, 2]} intensity={1.5} />
        <directionalLight position={[-2, -1, -2]} intensity={0.7} />
        <CameraSetup view={view} />
        <InspectedWeaponRig weaponId={weaponId} />
      </Canvas>
      <div
        style={{
          position: 'fixed',
          top: 12,
          left: 12,
          background: 'rgba(15,18,22,0.85)',
          color: '#f8fafc',
          padding: '6px 12px',
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 700,
        }}
      >
        INSPECT: {weaponId.toUpperCase()} — VIEW: {view.toUpperCase()}
      </div>
    </div>
  );
}
