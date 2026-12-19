import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { liveFrameState } from '@core/runtimeStore';
import { targetRegistry, type ShootableTarget, type TargetHitInfo } from './targetRegistry';

interface TargetPlacement {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * 5 tactical calibration silhouette targets placed across Long A (x: 12..25, z: -14..2)
 * and the entrance to Bombsite A (elevated y = 0.90m) with clear sightlines and zero wall overlap.
 */
export const REACTIVE_TARGET_PLACEMENTS: readonly TargetPlacement[] = [
  { id: 'target-long-close', label: 'LONG DOORS', x: 15.8, y: 0, z: -2.5, yaw: 0 },
  { id: 'target-long-corner', label: 'CORNER CRATE', x: 12.8, y: 0, z: -6.8, yaw: 0.25 },
  { id: 'target-long-mid', label: 'LONG MID', x: 18.8, y: 0, z: -9.5, yaw: 0 },
  { id: 'target-long-car', label: 'CAR COVER', x: 24.2, y: 0, z: -13.2, yaw: -0.35 },
  { id: 'target-site-a-entry', label: 'SITE A ENTRY', x: 19.6, y: 0.9, z: -21.2, yaw: 0 },
];

const RESET_DURATION_SEC = 2.5;
const KNOCKDOWN_ANGLE_RAD = -1.42; // Tilts cleanly backward on hit

const COLOR_TORSO_IDLE = new THREE.Color('#2d3748');
const COLOR_HEAD_IDLE = new THREE.Color('#cbd5e1');
const COLOR_FLASH_HEADSHOT = new THREE.Color('#facc15'); // Gold on headshot
const COLOR_FLASH_TORSO = new THREE.Color('#fb923c'); // Orange on torso hit
const COLOR_EMISSIVE_OFF = new THREE.Color('#000000');

interface TargetRuntimeState {
  placement: TargetPlacement;
  shootable: ShootableTarget;
  downTimer: number;
  flashTimer: number;
  isHeadshotFlash: boolean;
  currentTilt: number;
  pivotRef: THREE.Group | null;
  torsoMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
}

/**
 * 5 Reactive tactical silhouette targets (head + torso hitboxes) registered in `targetRegistry`.
 * On hit: flashes gold (headshot) or orange (torso), knocks down smoothly, and stands back up after 2.5s.
 * Zero React setState and zero heap allocations in `useFrame`.
 */
export function ReactiveTargets() {
  const sharedGeos = useMemo(() => {
    const baseGeo = new THREE.BoxGeometry(0.56, 0.1, 0.36);
    const poleGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.72, 8);
    const torsoGeo = new THREE.BoxGeometry(0.46, 0.68, 0.06);
    const bullseyeGeo = new THREE.CircleGeometry(0.11, 14);
    const neckGeo = new THREE.BoxGeometry(0.12, 0.08, 0.05);
    const headGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.06, 16);
    headGeo.rotateX(Math.PI / 2);

    const baseMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.7,
      metalness: 0.4,
    });
    const bullseyeMat = new THREE.MeshBasicMaterial({
      color: '#e2e8f0',
    });

    return {
      baseGeo,
      poleGeo,
      torsoGeo,
      bullseyeGeo,
      neckGeo,
      headGeo,
      baseMat,
      bullseyeMat,
    };
  }, []);

  const targetsRef = useRef<TargetRuntimeState[]>([]);

  const targetStates = useMemo<TargetRuntimeState[]>(() => {
    return REACTIVE_TARGET_PLACEMENTS.map((p) => {
      const torsoMat = new THREE.MeshStandardMaterial({
        color: '#2d3748',
        roughness: 0.55,
        metalness: 0.35,
      });
      const headMat = new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        roughness: 0.45,
        metalness: 0.3,
      });

      const runtime: TargetRuntimeState = {
        placement: p,
        downTimer: 0,
        flashTimer: 0,
        isHeadshotFlash: false,
        currentTilt: 0,
        pivotRef: null,
        torsoMat,
        headMat,
        shootable: {
          id: p.id,
          active: true,
          hitboxes: [
            {
              zone: 'head',
              shape: {
                kind: 'sphere',
                center: { x: p.x, y: p.y + 1.56, z: p.z },
                radius: 0.15,
              },
            },
            {
              zone: 'torso',
              shape: {
                kind: 'box',
                center: { x: p.x, y: p.y + 1.04, z: p.z },
                halfExtents: { x: 0.24, y: 0.36, z: 0.1 },
              },
            },
          ],
          onHit: (hit: TargetHitInfo) => {
            runtime.shootable.active = false;
            runtime.downTimer = RESET_DURATION_SEC;
            runtime.flashTimer = 0.65;
            runtime.isHeadshotFlash = hit.isHeadshot;

            liveFrameState.lastBannerText = hit.isHeadshot
              ? `HEADSHOT! (${hit.damage} DMG) — ${p.label}`
              : `HIT TORSO (${hit.damage} DMG) — ${p.label}`;
            liveFrameState.lastBannerTimer = 1.4;
          },
        },
      };

      return runtime;
    });
  }, []);

  targetsRef.current = targetStates;

  // Register all 5 targets in `targetRegistry` and clean up on unmount
  useEffect(() => {
    const unsubs = targetStates.map((t) => targetRegistry.register(t.shootable));
    return () => {
      unsubs.forEach((unsub) => unsub());
      targetStates.forEach((t) => {
        t.torsoMat.dispose();
        t.headMat.dispose();
      });
      sharedGeos.baseGeo.dispose();
      sharedGeos.poleGeo.dispose();
      sharedGeos.torsoGeo.dispose();
      sharedGeos.bullseyeGeo.dispose();
      sharedGeos.neckGeo.dispose();
      sharedGeos.headGeo.dispose();
      sharedGeos.baseMat.dispose();
      sharedGeos.bullseyeMat.dispose();
    };
  }, [targetStates, sharedGeos]);

  useFrame((_, delta) => {
    const dt = Math.min(0.1, Math.max(0.001, delta));
    const list = targetsRef.current;

    for (let i = 0; i < list.length; i++) {
      const t = list[i];

      // Knockdown countdown & automatic stand-up after 2.5s
      if (t.downTimer > 0) {
        t.downTimer -= dt;
        if (t.downTimer <= 0) {
          t.downTimer = 0;
          t.shootable.active = true;
        }
      }

      const targetTilt = t.downTimer > 0 ? KNOCKDOWN_ANGLE_RAD : 0;
      const speed = t.downTimer > 0 ? 16 : 9;
      t.currentTilt += (targetTilt - t.currentTilt) * Math.min(1, dt * speed);

      if (t.pivotRef) {
        t.pivotRef.rotation.x = t.currentTilt;
      }

      // Flash feedback (gold on headshot, orange on torso)
      if (t.flashTimer > 0) {
        t.flashTimer = Math.max(0, t.flashTimer - dt);
        const flashColor = t.isHeadshotFlash ? COLOR_FLASH_HEADSHOT : COLOR_FLASH_TORSO;
        if (t.isHeadshotFlash) {
          t.headMat.color.copy(flashColor);
          t.headMat.emissive.copy(flashColor);
          t.headMat.emissiveIntensity = 1.4;
          t.torsoMat.color.copy(flashColor);
          t.torsoMat.emissive.copy(flashColor);
          t.torsoMat.emissiveIntensity = 0.45;
        } else {
          t.torsoMat.color.copy(flashColor);
          t.torsoMat.emissive.copy(flashColor);
          t.torsoMat.emissiveIntensity = 1.1;
        }
      } else {
        t.torsoMat.color.copy(COLOR_TORSO_IDLE);
        t.torsoMat.emissive.copy(COLOR_EMISSIVE_OFF);
        t.torsoMat.emissiveIntensity = 0;
        t.headMat.color.copy(COLOR_HEAD_IDLE);
        t.headMat.emissive.copy(COLOR_EMISSIVE_OFF);
        t.headMat.emissiveIntensity = 0;
      }
    }
  });

  return (
    <group name="reactive-calibration-targets">
      {targetStates.map((t) => (
        <group
          key={t.placement.id}
          position={[t.placement.x, t.placement.y, t.placement.z]}
          rotation={[0, t.placement.yaw, 0]}
          name={t.placement.id}
        >
          {/* Heavy steel floor stand */}
          <mesh
            position={[0, 0.05, 0]}
            geometry={sharedGeos.baseGeo}
            material={sharedGeos.baseMat}
          />

          {/* Spring-loaded pivoting silhouette */}
          <group
            ref={(el) => {
              t.pivotRef = el;
            }}
            position={[0, 0.1, 0]}
          >
            {/* Support post */}
            <mesh
              position={[0, 0.36, 0]}
              geometry={sharedGeos.poleGeo}
              material={sharedGeos.baseMat}
            />
            {/* Torso silhouette plate (world center y = baseY + 1.04) */}
            <mesh
              position={[0, 0.94, 0]}
              geometry={sharedGeos.torsoGeo}
              material={t.torsoMat}
            />
            {/* High-contrast chest center bullseye */}
            <mesh
              position={[0, 0.96, 0.032]}
              geometry={sharedGeos.bullseyeGeo}
              material={sharedGeos.bullseyeMat}
            />
            {/* Neck connector */}
            <mesh
              position={[0, 1.32, 0]}
              geometry={sharedGeos.neckGeo}
              material={sharedGeos.baseMat}
            />
            {/* Head target plate (world center y = baseY + 1.56) */}
            <mesh
              position={[0, 1.46, 0]}
              geometry={sharedGeos.headGeo}
              material={t.headMat}
            />
          </group>
        </group>
      ))}
    </group>
  );
}
