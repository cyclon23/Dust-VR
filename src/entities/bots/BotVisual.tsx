import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { BotAgent } from '@core/ai/botFSM';
import type { Team } from '@core/types';
import type { ShootableTarget } from '@entities/weapons/targetRegistry';
import {
  buildAutoRiggedSoldier,
  type SoldierRigHandle,
} from './autoRigSoldier';

useGLTF.preload('/models/bot_t.glb');
useGLTF.preload('/models/bot_ct.glb');

export interface BotBoneRefs {
  root: THREE.Group | null;
  skinnedRig: SoldierRigHandle | null;
  rifle: THREE.Group | null;
  muzzleFlash: THREE.Mesh | null;
  headHitboxBone: THREE.Object3D | null;
  torsoHitboxBone: THREE.Object3D | null;
  legsHitboxBone: THREE.Object3D | null;
}

export function createEmptyBotBoneRefs(): BotBoneRefs {
  return {
    root: null,
    skinnedRig: null,
    rifle: null,
    muzzleFlash: null,
    headHitboxBone: null,
    torsoHitboxBone: null,
    legsHitboxBone: null,
  };
}

export interface BotSharedAssets {
  rifleBodyGeo: THREE.BoxGeometry;
  rifleBarrelGeo: THREE.BoxGeometry;
  rifleStockGeo: THREE.BoxGeometry;
  rifleMagGeo: THREE.BoxGeometry;
  muzzleFlashGeo: THREE.OctahedronGeometry;
  weaponMetalMat: THREE.MeshStandardMaterial;
  weaponWoodMat: THREE.MeshStandardMaterial;
  muzzleFlashMat: THREE.MeshBasicMaterial;
  fallbackBodyGeo: THREE.CapsuleGeometry;
  fallbackTMat: THREE.MeshStandardMaterial;
  fallbackCTMat: THREE.MeshStandardMaterial;
}

export function useBotSharedAssets(): BotSharedAssets {
  const assets = useMemo<BotSharedAssets>(() => {
    const rifleBodyGeo = new THREE.BoxGeometry(0.052, 0.082, 0.34);
    const rifleBarrelGeo = new THREE.BoxGeometry(0.026, 0.03, 0.28);
    const rifleStockGeo = new THREE.BoxGeometry(0.046, 0.09, 0.2);
    const rifleMagGeo = new THREE.BoxGeometry(0.034, 0.145, 0.052);
    const muzzleFlashGeo = new THREE.OctahedronGeometry(0.07, 0);

    const weaponMetalMat = new THREE.MeshStandardMaterial({
      color: '#252a31',
      roughness: 0.48,
      metalness: 0.78,
    });
    const weaponWoodMat = new THREE.MeshStandardMaterial({
      color: '#6b4226',
      roughness: 0.72,
    });
    const muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: '#ffdd66',
      toneMapped: false,
    });

    const fallbackBodyGeo = new THREE.CapsuleGeometry(0.22, 1.15, 6, 10);
    const fallbackTMat = new THREE.MeshStandardMaterial({ color: '#7a6c4f', roughness: 0.85 });
    const fallbackCTMat = new THREE.MeshStandardMaterial({ color: '#243448', roughness: 0.85 });

    return {
      rifleBodyGeo,
      rifleBarrelGeo,
      rifleStockGeo,
      rifleMagGeo,
      muzzleFlashGeo,
      weaponMetalMat,
      weaponWoodMat,
      muzzleFlashMat,
      fallbackBodyGeo,
      fallbackTMat,
      fallbackCTMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(assets).forEach((item) => item.dispose());
    };
  }, [assets]);

  return assets;
}

// Pre-allocated scratch vector (STRICTLY ZERO heap allocations in useFrame)
const _boneWorldPos = new THREE.Vector3();

/**
 * Updates 9-bone auto-rigged `.glb` soldier animations:
 * - Real knee flexion during walk/run (`thigh -> knee`)
 * - Grounded tactical crouch when planting/defusing C4
 * - Arms folded cleanly from A-pose to hold tactical rifle forward
 * - Limp death topple on `Dead`
 * - Bone-coupled hitboxes (`head`, `torso`, `legs`) mutated in-place (0 allocations)
 */
export function syncBotVisualAndHitboxes(
  bot: BotAgent,
  refs: BotBoneRefs,
  shootable: ShootableTarget
): void {
  const root = refs.root;
  if (!root) return;

  root.position.set(bot.position.x, bot.position.y, bot.position.z);
  root.rotation.set(0, bot.yaw, 0);

  const rig = refs.skinnedRig;
  const rifle = refs.rifle;
  const muzzleFlash = refs.muzzleFlash;
  const isDead = bot.state === 'Dead' || !bot.vitals.alive;

  if (isDead) {
    const p = bot.deathAnimProgress;
    const eased = 1 - (1 - p) * (1 - p);
    if (rig) {
      const { hips, spine, head, thighL, kneeL, thighR, kneeR, armL, armR } = rig.bones;
      hips.position.set(0, rig.restHipsY - eased * 0.74, eased * 0.14);
      hips.rotation.set(eased * (Math.PI * 0.48), 0, eased * 0.12);
      spine.rotation.set(0, 0, 0);
      head.rotation.set(-eased * 0.2, eased * 0.22, 0);
      thighL.rotation.set(eased * 0.22, 0, -eased * 0.12);
      kneeL.rotation.set(-eased * 0.42, 0, 0);
      thighR.rotation.set(eased * 0.34, 0, eased * 0.14);
      kneeR.rotation.set(-eased * 0.6, 0, 0);
      armL.rotation.set(-eased * 0.2, 0, -eased * 0.25);
      armR.rotation.set(-eased * 0.2, 0, eased * 0.25);
    }
    if (rifle) {
      rifle.position.set(0.18, 0.22, -0.25);
      rifle.rotation.set(-0.6, 0.4, 0.5);
    }
    if (muzzleFlash) muzzleFlash.visible = false;
    shootable.active = false;
    return;
  }

  const speedRatio = Math.min(1, bot.speed / 3.4);
  const t = bot.animTimeSec;
  // Natural tactical stride frequency scaled to speed (smooth idle breathing when stopped)
  const phaseL = t * (6.8 + speedRatio * 3.2);
  const phaseR = phaseL + Math.PI;
  const swingL = Math.sin(phaseL);
  const swingR = Math.sin(phaseR);
  const walkBob = (-Math.abs(swingL) * 0.048 + 0.014) * speedRatio;
  const idleBreath = Math.sin(t * 2.2) * 0.009;
  const hipTwist = swingL * 0.085 * speedRatio;

  const isEngaging = bot.state === 'Engage';
  const recoilKick = bot.muzzleFlashTimerSec > 0 ? 1 : 0;
  const hitFlinch = bot.hitFlashTimerSec > 0 ? 0.14 : 0;

  if (rig) {
    const { hips, spine, head, thighL, kneeL, thighR, kneeR, armL, armR } = rig.bones;

    // 1. Hips & Legs with crisp human knee flexion (backward hinge: negative X)
    if (bot.isCrouching) {
      hips.position.set(0, rig.restHipsY - 0.34, 0);
      hips.rotation.set(0, 0, 0);
      thighL.rotation.set(1.18, 0, -0.05);
      kneeL.rotation.set(-1.62, 0, 0);
      thighR.rotation.set(0.62, 0, 0.07);
      kneeR.rotation.set(-1.74, 0, 0);
    } else {
      // Tactical combat stance: subtle knee bend even when standing/aiming (not locked straight!)
      const stanceBend = isEngaging ? 0.22 : 0.1;
      hips.position.set(0, rig.restHipsY - stanceBend * 0.18 + walkBob, 0);
      hips.rotation.set(0, hipTwist + (isEngaging ? 0.14 : 0), 0);

      const leftThighRx = (swingL * 0.68 + 0.12) * speedRatio + (1 - speedRatio) * (stanceBend + 0.06);
      const swingFlexL = Math.max(0, Math.sin(phaseL + 1.55));
      const leftKneeRx = -(0.12 + swingFlexL * 1.15) * speedRatio - (1 - speedRatio) * (stanceBend * 1.6);

      const rightThighRx = (swingR * 0.68 + 0.12) * speedRatio + (1 - speedRatio) * (stanceBend - 0.04);
      const swingFlexR = Math.max(0, Math.sin(phaseR + 1.55));
      const rightKneeRx = -(0.12 + swingFlexR * 1.15) * speedRatio - (1 - speedRatio) * (stanceBend * 1.5);

      thighL.rotation.set(leftThighRx, 0, 0);
      kneeL.rotation.set(leftKneeRx, 0, 0);
      thighR.rotation.set(rightThighRx, 0, 0);
      kneeR.rotation.set(rightKneeRx, 0, 0);
    }

    // 2. Spine & Head (slight forward combat lean + counter-twist so rifle stays locked on target)
    const leanForward = bot.isCrouching ? -0.24 : isEngaging ? -0.1 : -speedRatio * 0.11;
    spine.rotation.set(
      leanForward + hitFlinch * 0.5,
      bot.isCrouching ? 0 : -hipTwist - (isEngaging ? 0.14 : 0),
      0
    );
    head.rotation.set(
      (bot.isCrouching ? -0.14 : isEngaging ? 0.05 : speedRatio * 0.05) + hitFlinch * 0.5,
      0,
      0
    );

    // 3. Arms folded cleanly inward/forward from A-pose to hold rifle in front of chest (-Z)
    // In XYZ Euler: Z runs first (+Z drops left A-pose arm inward toward torso, -Z drops right arm),
    // then X (+X swings downward arm forward toward -Z).
    if (bot.isCrouching) {
      const workBob = Math.sin(t * 14.0) * 0.06;
      armL.rotation.set(0.95 + workBob, -0.22, 0.56);
      armR.rotation.set(0.95 - workBob, 0.22, -0.56);
    } else if (isEngaging) {
      armL.rotation.set(1.22 - recoilKick * 0.06, -0.26, 0.58);
      armR.rotation.set(1.16 - recoilKick * 0.08, 0.24, -0.56);
    } else {
      const armSway = swingL * 0.08 * speedRatio;
      armL.rotation.set(0.96 - armSway, -0.22, 0.54);
      armR.rotation.set(0.92 + armSway, 0.2, -0.52);
    }
  }

  // 4. Rifle positioning in front of chest/hands
  if (rifle) {
    if (bot.isCrouching) {
      rifle.position.set(0.12, 0.88, -0.28);
      rifle.rotation.set(-0.55, 0.38, 0.14);
    } else if (isEngaging) {
      rifle.position.set(0.08, 1.33 + idleBreath, -0.36 + recoilKick * 0.04);
      rifle.rotation.set(recoilKick * 0.08, 0.04, 0);
    } else {
      const armSway = swingL * 0.08 * speedRatio;
      rifle.position.set(0.07, 1.24 + walkBob * 0.5 + idleBreath, -0.33);
      rifle.rotation.set(-0.2 + armSway, 0.24, 0);
    }
  }

  if (muzzleFlash) {
    const showFlash = bot.muzzleFlashTimerSec > 0;
    muzzleFlash.visible = showFlash;
    if (showFlash) {
      muzzleFlash.rotation.z = t * 47.0;
    }
  }

  // 5. Real-time bone-coupled hitbox sync (mutates centers in-place, zero allocations)
  root.updateMatrixWorld(true);
  const hitboxes = shootable.hitboxes;

  const headAnchor = rig ? rig.bones.head : refs.headHitboxBone;
  const torsoAnchor = rig ? rig.bones.spine : refs.torsoHitboxBone;
  const legsAnchor = rig ? rig.bones.hips : refs.legsHitboxBone;

  for (let i = 0; i < hitboxes.length; i++) {
    const hb = hitboxes[i];
    if (hb.zone === 'head' && headAnchor) {
      headAnchor.getWorldPosition(_boneWorldPos);
      hb.shape.center.x = _boneWorldPos.x;
      hb.shape.center.y = _boneWorldPos.y + (rig ? 0.12 : 0);
      hb.shape.center.z = _boneWorldPos.z;
    } else if (hb.zone === 'torso' && torsoAnchor) {
      torsoAnchor.getWorldPosition(_boneWorldPos);
      hb.shape.center.x = _boneWorldPos.x;
      hb.shape.center.y = _boneWorldPos.y + (rig ? 0.05 : 0);
      hb.shape.center.z = _boneWorldPos.z;
    } else if (hb.zone === 'legs' && legsAnchor) {
      legsAnchor.getWorldPosition(_boneWorldPos);
      hb.shape.center.x = _boneWorldPos.x;
      hb.shape.center.y = _boneWorldPos.y - (rig ? 0.36 : 0);
      hb.shape.center.z = _boneWorldPos.z;
    }
  }
}

function SkinnedSoldierModel({
  team,
  boneRefs,
}: {
  team: Team;
  boneRefs: BotBoneRefs;
}) {
  const url = team === 'T' ? '/models/bot_t.glb' : '/models/bot_ct.glb';
  const gltf = useGLTF(url);

  const rig = useMemo(() => {
    return buildAutoRiggedSoldier(gltf.scene, 1.78, true);
  }, [gltf.scene]);

  useEffect(() => {
    boneRefs.skinnedRig = rig;
    return () => {
      if (boneRefs.skinnedRig === rig) {
        boneRefs.skinnedRig = null;
      }
      rig.dispose();
    };
  }, [rig, boneRefs]);

  return <primitive object={rig.root} />;
}

export interface BotVisualProps {
  id: string;
  team: Team;
  assets: BotSharedAssets;
  boneRefs: BotBoneRefs;
}

/**
 * Photorealistic auto-rigged 3D soldier visual (`.glb` with 9-bone knee-articulated rig)
 * + tactical rifle + muzzle flash + bone-coupled hitbox anchors.
 */
export function BotVisual({ id, team, assets, boneRefs }: BotVisualProps) {
  const isT = team === 'T';
  const rifleStockMat = isT ? assets.weaponWoodMat : assets.weaponMetalMat;

  return (
    <group
      name={`bot-${id}`}
      ref={(el) => {
        boneRefs.root = el;
      }}
    >
      {/* Fallback hitbox anchors while GLB loads */}
      <group
        position={[0, 1.62, 0]}
        ref={(el) => {
          boneRefs.headHitboxBone = el;
        }}
      />
      <group
        position={[0, 1.18, 0]}
        ref={(el) => {
          boneRefs.torsoHitboxBone = el;
        }}
      />
      <group
        position={[0, 0.45, 0]}
        ref={(el) => {
          boneRefs.legsHitboxBone = el;
        }}
      />

      {/* Auto-rigged photorealistic GLB soldier */}
      <Suspense
        fallback={
          <mesh
            position={[0, 0.88, 0]}
            geometry={assets.fallbackBodyGeo}
            material={isT ? assets.fallbackTMat : assets.fallbackCTMat}
            castShadow
          />
        }
      >
        <SkinnedSoldierModel team={team} boneRefs={boneRefs} />
      </Suspense>

      {/* Bot tactical rifle + muzzle flash */}
      <group
        position={[0.07, 1.24, -0.33]}
        rotation={[-0.2, 0.24, 0]}
        ref={(el) => {
          boneRefs.rifle = el;
        }}
      >
        <mesh
          position={[0, 0, -0.04]}
          geometry={assets.rifleBodyGeo}
          material={assets.weaponMetalMat}
          castShadow
        />
        <mesh
          position={[0, 0.01, -0.34]}
          geometry={assets.rifleBarrelGeo}
          material={assets.weaponMetalMat}
        />
        <mesh
          position={[0, -0.01, 0.2]}
          geometry={assets.rifleStockGeo}
          material={rifleStockMat}
        />
        <mesh
          position={[0, -0.095, -0.08]}
          rotation={[isT ? 0.24 : 0.06, 0, 0]}
          geometry={assets.rifleMagGeo}
          material={assets.weaponMetalMat}
        />
        <mesh
          position={[0, 0.01, -0.52]}
          geometry={assets.muzzleFlashGeo}
          material={assets.muzzleFlashMat}
          visible={false}
          ref={(el) => {
            boneRefs.muzzleFlash = el;
          }}
        />
      </group>
    </group>
  );
}
