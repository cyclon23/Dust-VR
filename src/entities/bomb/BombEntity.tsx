import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { C4_ARM_CODE } from '@core/bomb/bombStateMachine';
import { gameEvents, liveFrameState } from '@core/runtimeStore';

/**
 * Interactive 3D Planted C4 Entity:
 * - Visible in world space at `liveFrameState.bombPosition` once Armed / Defused / Exploded.
 * - Diegetic 3D LCD display showing countdown timer, armed code, and CT defuse progress bar.
 * - Blinking LED synced with `bombBeep` events.
 * - Brief explosion shockwave flash on detonation.
 */
export function BombEntity() {
  const groupRef = useRef<THREE.Group>(null);
  const ledMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const ledFlashTimer = useRef(0);
  const explosionTimer = useRef(0);
  const canvasAccum = useRef(0);

  const { canvas, ctx, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 96;
    const context = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    return { canvas: c, ctx: context, texture: tex };
  }, []);

  useEffect(() => {
    const unsubBeep = gameEvents.on('bombBeep', () => {
      ledFlashTimer.current = 0.14;
    });
    const unsubState = gameEvents.on('bombStateChanged', ({ state }) => {
      if (state === 'Exploded') {
        explosionTimer.current = 1.1;
      }
    });
    return () => {
      unsubBeep();
      unsubState();
      texture.dispose();
    };
  }, [texture]);

  useFrame((_, delta) => {
    const dt = Math.min(0.1, Math.max(0.001, delta));
    const group = groupRef.current;
    if (!group) return;

    const state = liveFrameState.bombState;
    const visible = state === 'Armed' || state === 'Defused' || state === 'Exploded';
    group.visible = visible;
    if (!visible) return;

    const bp = liveFrameState.bombPosition;
    group.position.set(bp.x, bp.y + 0.04, bp.z);

    // Blinking LED
    if (ledFlashTimer.current > 0) {
      ledFlashTimer.current = Math.max(0, ledFlashTimer.current - dt);
    }
    if (ledMatRef.current) {
      if (state === 'Defused') {
        ledMatRef.current.color.setHex(0x22c55e);
      } else if (ledFlashTimer.current > 0) {
        ledMatRef.current.color.setHex(0xff2222);
      } else {
        ledMatRef.current.color.setHex(0x3a0c0c);
      }
    }

    // Explosion shockwave mesh
    if (flashRef.current) {
      if (explosionTimer.current > 0) {
        explosionTimer.current = Math.max(0, explosionTimer.current - dt);
        const t = 1 - explosionTimer.current / 1.1;
        const scale = 1 + t * 14;
        flashRef.current.visible = true;
        flashRef.current.scale.set(scale, scale, scale);
        const mat = flashRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, (1 - t) * 0.75);
      } else {
        flashRef.current.visible = false;
      }
    }

    // Update LCD at 10 Hz
    canvasAccum.current += dt;
    if (canvasAccum.current < 0.1) return;
    canvasAccum.current = 0;

    ctx.fillStyle = '#0f1b12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (state === 'Defused') {
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('DEFUSED', 34, 56);
    } else if (state === 'Exploded') {
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('DETONATED', 20, 56);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(C4_ARM_CODE, 46, 26);

      ctx.fillStyle = liveFrameState.bombTimeRemaining < 10 ? '#ef4444' : '#4ade80';
      ctx.font = 'bold 30px monospace';
      ctx.fillText(`${liveFrameState.bombTimeRemaining.toFixed(1)}s`, 42, 62);

      // Diegetic CT defuse progress bar right on the C4 screen
      if (liveFrameState.bombDefuseProgress > 0) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(10, 74, canvas.width - 20, 14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(
          10,
          74,
          Math.round((canvas.width - 20) * liveFrameState.bombDefuseProgress),
          14
        );
      }
    }

    texture.needsUpdate = true;
  });

  return (
    <group ref={groupRef} visible={false} name="planted-c4-entity">
      {/* Explosive pack */}
      <mesh>
        <boxGeometry args={[0.24, 0.08, 0.16]} />
        <meshStandardMaterial color="#5c5346" roughness={0.85} />
      </mesh>
      {/* Diegetic LCD screen */}
      <mesh position={[0, 0.042, -0.028]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.14, 0.07]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      {/* 3D Keypad block */}
      <mesh position={[0, 0.043, 0.042]}>
        <boxGeometry args={[0.11, 0.008, 0.055]} />
        <meshStandardMaterial color="#25292e" roughness={0.5} metalness={0.3} />
      </mesh>
      {/* Blinking status LED */}
      <mesh position={[0.09, 0.048, -0.05]}>
        <sphereGeometry args={[0.012, 8, 8]} />
        <meshBasicMaterial ref={ledMatRef} color="#ff2222" toneMapped={false} />
      </mesh>
      {/* Explosion shockwave sphere */}
      <mesh ref={flashRef} visible={false}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshBasicMaterial color="#ff9933" transparent opacity={0.7} depthWrite={false} />
      </mesh>
    </group>
  );
}
