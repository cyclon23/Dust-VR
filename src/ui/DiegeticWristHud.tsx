import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { liveFrameState, useUiStore } from '@core/runtimeStore';

const _wristOffset = new THREE.Vector3();
const _handQuat = new THREE.Quaternion();
const _watchTiltLeft = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, 0.45, 0));
const _watchTiltRight = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, -0.45, 0));
const _watchForward = new THREE.Vector3();
const _toHead = new THREE.Vector3();

/**
 * 3D Diegetic Tactical Wrist Watch HUD:
 * Visible directly inside Meta Quest 3 WebXR (where 2D DOM overlays are invisible).
 * Mounted cleanly behind the glove cuff on the inner wrist edge (zero glove overlap)
 * and rendered onto a crisp 512x320 CanvasTexture throttled at ~8 Hz for near-zero CPU cost.
 */
export function DiegeticWristHud() {
  const groupRef = useRef<THREE.Group>(null);
  const accumRef = useRef(0);

  const { canvas, ctx, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 320;
    const context = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    return { canvas: c, ctx: context, texture: tex };
  }, []);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;

    // Only show 3D wrist watch inside immersive VR (Desktop already has 2D HUD)
    const isVr = liveFrameState.metrics.sessionMode === 'vr';
    if (!isVr) {
      group.visible = false;
      return;
    }

    // Never block iron sights while holding a rifle with two hands!
    if (liveFrameState.twoHandedActive) {
      group.visible = false;
      return;
    }

    const settings = useUiStore.getState().settings;
    // Place watch on non-dominant wrist using world-space 6DoF hand pose
    const useLeft = settings.dominantHand === 'right';
    const p = useLeft ? liveFrameState.leftHandWorldPos : liveFrameState.rightHandWorldPos;
    const q = useLeft ? liveFrameState.leftHandWorldQuat : liveFrameState.rightHandWorldQuat;
    _handQuat.set(q.x, q.y, q.z, q.w);

    // Place cleanly behind the glove cuff on the inner wrist edge (facing the player's eyes)
    const innerX = useLeft ? 0.044 : -0.044;
    _wristOffset.set(innerX, 0.048, 0.132).applyQuaternion(_handQuat);
    const wx = p.x + _wristOffset.x;
    const wy = p.y + _wristOffset.y;
    const wz = p.z + _wristOffset.z;
    group.position.set(wx, wy, wz);
    group.quaternion.copy(_handQuat).multiply(useLeft ? _watchTiltLeft : _watchTiltRight);

    // Tilt-to-view: only show when the watch screen is deliberately angled toward the player's eyes
    _watchForward.set(0, 0, 1).applyQuaternion(group.quaternion);
    const head = liveFrameState.playerHeadWorldPos;
    _toHead.set(head.x - wx, head.y - wy, head.z - wz).normalize();
    const facingEyes = _watchForward.dot(_toHead) > 0.45;
    group.visible = facingEyes;
    if (!facingEyes) return;

    // Redraw canvas at ~8 Hz to keep Quest 3 CPU budget tiny
    accumRef.current += delta;
    if (accumRef.current < 0.125) return;
    accumRef.current = 0;

    const m = liveFrameState.metrics;
    const s = liveFrameState;

    ctx.fillStyle = '#090e14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle header bar background
    ctx.fillStyle = '#131d28';
    ctx.fillRect(6, 6, canvas.width - 12, 60);

    // Crisp outer border (amber if bomb armed, red if low HP, cyan normal)
    ctx.strokeStyle =
      s.bombState === 'Armed'
        ? '#f59e0b'
        : s.playerHp <= 30
          ? '#ef4444'
          : '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    // Top row: Phase + Timer + Score
    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 34px monospace';
    const timerSec =
      s.bombState === 'Armed' ? s.bombTimeRemaining : s.phaseTimeRemaining;
    ctx.fillText(
      `R${s.roundNumber} ${s.matchPhase.slice(0, 5).toUpperCase()} ${timerSec.toFixed(0)}s`,
      20,
      48
    );

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 32px monospace';
    ctx.fillText(`T:${s.scoreT} CT:${s.scoreCT}`, 326, 48);

    // Middle row: Big high-contrast HP & Ammo
    ctx.fillStyle = s.playerHp > 35 ? '#4ade80' : '#f87171';
    ctx.font = 'bold 64px monospace';
    ctx.fillText(`HP ${Math.ceil(s.playerHp)}`, 20, 148);

    ctx.fillStyle = s.ammoInMag <= 5 ? '#fb923c' : '#ffffff';
    ctx.font = 'bold 60px monospace';
    ctx.fillText(
      s.isReloading ? 'RLD' : `${s.ammoInMag}/${s.ammoReserve}`,
      268,
      148
    );

    // Weapon + stance line
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 28px monospace';
    const stance = s.playerCrouchRatio > 0.4 ? 'AGACHADO' : s.playerIsStealth ? 'SIGILO' : 'DE PIE';
    ctx.fillText(
      `${s.activeWeaponId.toUpperCase()} · ${stance} · ${s.laserEnabled ? 'LASER' : 'MIRAS'}`,
      20,
      204
    );

    // Bomb alert / Callout line
    if (s.bombState === 'Armed') {
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 32px monospace';
      ctx.fillText(`C4 ARMADA: ${s.bombTimeRemaining.toFixed(1)}s`, 20, 250);
    } else if (s.inBombsite) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 30px monospace';
      const siteLabel = s.activeBombsite === 'BombsiteB' ? 'ZONA BOMBA B' : 'ZONA BOMBA A';
      ctx.fillText(siteLabel, 20, 250);
    } else if (s.currentZone) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(`ZONA: ${s.currentZone.toUpperCase()}`, 20, 250);
    }

    // Bottom row: Quest 3 Performance Telemetry
    const fpsColor = m.fps >= 70 ? '#4ade80' : m.fps >= 55 ? '#facc15' : '#ef4444';
    ctx.fillStyle = fpsColor;
    ctx.font = 'bold 24px monospace';
    ctx.fillText(
      `${m.fps.toFixed(0)} FPS | ${m.frameTimeMs.toFixed(1)}ms | DC:${m.drawCalls}`,
      20,
      296
    );

    texture.needsUpdate = true;
  });

  return (
    <group ref={groupRef} name="diegetic-wrist-hud">
      {/* Wrist casing */}
      <mesh position={[0, 0, -0.005]}>
        <boxGeometry args={[0.122, 0.078, 0.008]} />
        <meshStandardMaterial color="#181f26" roughness={0.55} metalness={0.45} />
      </mesh>
      {/* High-contrast tactical screen */}
      <mesh>
        <planeGeometry args={[0.114, 0.071]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
