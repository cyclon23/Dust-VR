import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { liveFrameState, useUiStore } from '@core/runtimeStore';

const _wristOffset = new THREE.Vector3();
const _handQuat = new THREE.Quaternion();
const _watchTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0));

/**
 * 3D Diegetic Tactical Wrist Watch HUD:
 * Visible directly inside Meta Quest 3 WebXR (where 2D DOM overlays are invisible).
 * Renders FPS, frame time, draw calls, HP/Armor, ammo, round timer, and C4 status
 * onto a reused CanvasTexture throttled at ~8 Hz for near-zero CPU cost.
 */
export function DiegeticWristHud() {
  const groupRef = useRef<THREE.Group>(null);
  const accumRef = useRef(0);

  const { canvas, ctx, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const context = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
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
    group.visible = isVr;
    if (!isVr) return;

    const settings = useUiStore.getState().settings;
    // Place watch on non-dominant wrist using world-space 6DoF hand pose
    const useLeft = settings.dominantHand === 'right';
    const p = useLeft ? liveFrameState.leftHandWorldPos : liveFrameState.rightHandWorldPos;
    const q = useLeft ? liveFrameState.leftHandWorldQuat : liveFrameState.rightHandWorldQuat;
    _handQuat.set(q.x, q.y, q.z, q.w);

    // Slight offset back along forearm & above wrist
    _wristOffset.set(0, 0.032, 0.065).applyQuaternion(_handQuat);
    group.position.set(p.x + _wristOffset.x, p.y + _wristOffset.y, p.z + _wristOffset.z);
    group.quaternion.copy(_handQuat).multiply(_watchTilt);

    // Redraw canvas at ~8 Hz to keep Quest 3 CPU budget tiny
    accumRef.current += delta;
    if (accumRef.current < 0.125) return;
    accumRef.current = 0;

    const m = liveFrameState.metrics;
    const s = liveFrameState;

    ctx.fillStyle = '#0c1116';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Border (amber if bomb armed, red if low HP, cyan normal)
    ctx.strokeStyle =
      s.bombState === 'Armed'
        ? '#f59e0b'
        : s.playerHp <= 30
          ? '#ef4444'
          : '#38bdf8';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

    // Top row: Phase + Timer + Score
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 18px monospace';
    const timerSec =
      s.bombState === 'Armed' ? s.bombTimeRemaining : s.phaseTimeRemaining;
    ctx.fillText(
      `R${s.roundNumber} ${s.matchPhase.slice(0, 6).toUpperCase()} ${timerSec.toFixed(0)}s`,
      10,
      26
    );

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`T:${s.scoreT} CT:${s.scoreCT}`, 168, 26);

    // Middle row: HP & Ammo
    ctx.fillStyle = s.playerHp > 35 ? '#4ade80' : '#f87171';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`HP ${Math.ceil(s.playerHp)}`, 10, 64);

    ctx.fillStyle = s.ammoInMag <= 5 ? '#fb923c' : '#f8fafc';
    ctx.fillText(
      s.isReloading ? 'RLD...' : `${s.ammoInMag}/${s.ammoReserve}`,
      128,
      64
    );

    // Weapon + stance line
    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px monospace';
    const stance = s.playerCrouchRatio > 0.4 ? 'CROUCH' : s.playerIsStealth ? 'STEALTH' : 'STAND';
    ctx.fillText(
      `${s.activeWeaponId.toUpperCase()} | ${stance} | ${s.laserEnabled ? 'LSR' : 'IRON'}`,
      10,
      90
    );

    // Bomb alert / Callout line
    if (s.bombState === 'Armed') {
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(`C4 ARMED: ${s.bombTimeRemaining.toFixed(1)}s`, 10, 114);
    } else if (s.inBombsite) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 15px monospace';
      const siteLabel = s.activeBombsite === 'BombsiteB' ? 'IN BOMBSITE B' : 'IN BOMBSITE A';
      ctx.fillText(siteLabel, 10, 114);
    } else if (s.currentZone) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`ZONE: ${s.currentZone.toUpperCase()}`, 10, 114);
    }

    // Bottom row: Quest 3 Performance Telemetry
    const fpsColor = m.fps >= 70 ? '#4ade80' : m.fps >= 55 ? '#facc15' : '#ef4444';
    ctx.fillStyle = fpsColor;
    ctx.font = 'bold 15px monospace';
    ctx.fillText(
      `${m.fps.toFixed(0)} FPS | ${m.frameTimeMs.toFixed(1)}ms | DC:${m.drawCalls}`,
      10,
      144
    );

    texture.needsUpdate = true;
  });

  return (
    <group ref={groupRef} name="diegetic-wrist-hud">
      {/* Wrist casing */}
      <mesh position={[0, 0, -0.004]}>
        <boxGeometry args={[0.092, 0.06, 0.008]} />
        <meshStandardMaterial color="#1e242b" roughness={0.6} metalness={0.4} />
      </mesh>
      {/* Screen */}
      <mesh>
        <planeGeometry args={[0.086, 0.054]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
