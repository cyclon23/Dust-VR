import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { liveFrameState } from '@core/runtimeStore';

const _sunExteriorColor = new THREE.Color('#fff1d2');
const _hemiSkyExterior = new THREE.Color('#dbeafe');
const _hemiSkyInterior = new THREE.Color('#5a6b82');
const _hemiGroundExterior = new THREE.Color('#a88454');
const _hemiGroundInterior = new THREE.Color('#2c2824');
const _fogExteriorColor = new THREE.Color('#e2cca6');
const _fogInteriorColor = new THREE.Color('#35312c');
const _tmpColor = new THREE.Color();

interface TunnelLantern {
  id: string;
  position: [number, number, number];
  intensity: number;
  distance: number;
}

const INTERIOR_LANTERNS: readonly TunnelLantern[] = [
  { id: 'upper-tunnels-south', position: [-30.0, 3.65, 3.0], intensity: 13.5, distance: 17 },
  { id: 'upper-tunnels-north', position: [-30.0, 3.65, -10.5], intensity: 14.5, distance: 17 },
  { id: 'lower-tunnels-mid', position: [-20.5, 3.55, -7.0], intensity: 13.0, distance: 15 },
  { id: 'long-doors-room', position: [16.5, 3.65, 10.5], intensity: 14.0, distance: 16 },
];

/**
 * Computes whether the player's head is currently inside an enclosed / covered Dust 2 area
 * (Upper Tunnels, Lower Tunnels, or Long Doors stone room).
 */
function computeIndoorTarget(x: number, z: number): number {
  const zone = liveFrameState.currentZone;
  if (zone === 'UpperTunnels' || zone === 'LowerTunnels') {
    return 1.0;
  }
  // Long Doors covered stone bedroom (T Spawn -> Long A connector)
  if (x >= 11.2 && x <= 21.8 && z >= 6.2 && z <= 14.8) {
    return 0.85;
  }
  // Mid Doors archway shaded corridor
  if (x >= -13.5 && x <= -7.5 && z >= -16.2 && z <= -11.8) {
    return 0.55;
  }
  return 0.0;
}

/**
 * Dynamic exterior <-> interior lighting controller for Dust 2:
 * - Zero allocations / zero React re-renders inside useFrame.
 * - Smoothly transitions desert sunlight, hemisphere fill, IBL reflections, and fog
 *   when moving between sunlit outdoor courtyards and enclosed stone tunnels/rooms.
 * - Provides warm amber cage lanterns inside tunnels & Long Doors so weapons and bots
 *   react visibly to interior lighting.
 */
export function DynamicLighting() {
  const { scene } = useThree();
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const indoorBlendRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(0.1, Math.max(0.001, delta));
    const head = liveFrameState.playerHeadWorldPos;
    const target = computeIndoorTarget(head.x, head.z);

    // Smooth eye-adaptation transition (~0.35s)
    const alpha = 1 - Math.exp(-4.5 * dt);
    const blend = indoorBlendRef.current + (target - indoorBlendRef.current) * alpha;
    indoorBlendRef.current = blend;

    // Keep outdoor desert sun at FULL bright intensity ALWAYS so looking outside from
    // under a roof shows blazing bright exterior sunlight (interior darkness comes from
    // localized world-space roof occlusion + real shadows + warm tunnel lanterns).
    const sun = sunRef.current;
    if (sun) {
      sun.intensity = 2.1;
      sun.color.copy(_sunExteriorColor);
    }

    const hemi = hemiRef.current;
    if (hemi) {
      hemi.intensity = THREE.MathUtils.lerp(0.84, 0.56, blend);
      hemi.color.copy(_hemiSkyExterior).lerp(_hemiSkyInterior, blend * 0.55);
      hemi.groundColor.copy(_hemiGroundExterior).lerp(_hemiGroundInterior, blend * 0.55);
    }

    // Subtle eye-adaptation on IBL reflections so your weapon darkens under a roof while outside stays sunlit
    scene.environmentIntensity = THREE.MathUtils.lerp(0.82, 0.34, blend);

    // Keep distant desert horizon bright; only gently warm/soften fog
    if (scene.fog && scene.fog instanceof THREE.Fog) {
      _tmpColor.copy(_fogExteriorColor).lerp(_fogInteriorColor, blend * 0.25);
      scene.fog.color.copy(_tmpColor);
      scene.fog.near = THREE.MathUtils.lerp(56, 36, blend);
      scene.fog.far = THREE.MathUtils.lerp(195, 140, blend);
    }
  });

  return (
    <group name="dust2-dynamic-lighting">
      <hemisphereLight ref={hemiRef} args={['#dbeafe', '#a88454', 0.84]} />
      <directionalLight
        ref={sunRef}
        position={[38, 52, 26]}
        intensity={1.95}
        color="#fff1d2"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
        shadow-camera-left={-50}
        shadow-camera-right={50}
        shadow-camera-top={50}
        shadow-camera-bottom={-50}
        shadow-camera-near={5}
        shadow-camera-far={150}
      />

      {/* Warm amber interior cage lanterns (tunnels & Long Doors) */}
      {INTERIOR_LANTERNS.map((lamp) => (
        <group key={lamp.id} position={lamp.position}>
          {/* Ceiling mount & glowing bulb */}
          <mesh position={[0, 0.14, 0]}>
            <cylinderGeometry args={[0.04, 0.08, 0.16, 8]} />
            <meshStandardMaterial color="#2b2b2b" roughness={0.6} metalness={0.7} />
          </mesh>
          <mesh position={[0, 0.0, 0]}>
            <sphereGeometry args={[0.09, 10, 8]} />
            <meshBasicMaterial color="#ffd58a" toneMapped={false} />
          </mesh>
          <pointLight
            color="#ffad4d"
            intensity={lamp.intensity}
            distance={lamp.distance}
            decay={1.85}
          />
        </group>
      ))}
    </group>
  );
}
