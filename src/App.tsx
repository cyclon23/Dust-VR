import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Physics } from '@react-three/rapier';
import { XR, createXRStore } from '@react-three/xr';
import { DesktopAdapter } from '@input/DesktopAdapter';
import { WebXRAdapter } from '@input/WebXRAdapter';
import type { HapticPulse } from '@input/InputAdapter';
import { liveFrameState, useUiStore } from '@core/runtimeStore';
import { DiegeticWristHud } from '@ui/DiegeticWristHud';
import { DesktopOverlay } from '@ui/DesktopOverlay';
import { Dust2Map } from '@world/map/Dust2Map';
import { DesertAtmosphere } from '@world/map/DesertAtmosphere';
import { DesertEnvironment } from '@world/materials/DesertEnvironment';
import { PlayerRig } from '@entities/player/PlayerRig';
import { WeaponSystem } from '@entities/weapons/WeaponSystem';
import { HandSocketInspector } from '@entities/weapons/HandSocketInspector';
import type { WeaponId } from '@core/types';
import { ReactiveTargets } from '@entities/weapons/ReactiveTargets';
import { MatchController } from '@entities/match/MatchController';
import { BombEntity } from '@entities/bomb/BombEntity';
import { BotManager } from '@entities/bots/BotManager';
import { matchRuntime } from '@entities/match/matchRuntime';
import { AudioBridge } from '@audio/AudioBridge';

const xrStore = createXRStore({
  emulate: false,
  controller: false,
  hand: false,
});

interface RuntimeLoopProps {
  desktopAdapter: DesktopAdapter;
  webXRAdapter: WebXRAdapter;
  onCalibrateHeight: () => void;
}

function RuntimeLoop({ desktopAdapter, webXRAdapter, onCalibrateHeight }: RuntimeLoopProps) {
  const { gl, camera } = useThree();
  const fpsAccum = useRef(0);
  const frameCount = useRef(0);

  useFrame((_, delta) => {
    const clampedDt = Math.min(0.1, Math.max(0.001, delta));
    const isPresenting = gl.xr.isPresenting;

    if (isPresenting) {
      liveFrameState.adsBlend = 0;
      webXRAdapter.setFrameContext(
        gl.xr.getSession(),
        gl.xr.getReferenceSpace(),
        gl.xr.getFrame(),
        camera
      );
      webXRAdapter.poll(clampedDt, liveFrameState.input);
    } else {
      const settings = useUiStore.getState().settings;
      desktopAdapter.setStandingHeight(settings.standingHeight);
      desktopAdapter.setAutoAdsOnFire(settings.autoAdsOnFire);
      const activeWid = liveFrameState.activeWeaponId;
      desktopAdapter.setCanAds(activeWid !== 'knife' && activeWid !== 'c4');
      desktopAdapter.poll(clampedDt, liveFrameState.input);

      const adsBlend = desktopAdapter.getAdsBlend();
      liveFrameState.adsBlend = adsBlend;

      // Smooth Desktop-only FOV zoom during ADS (72° -> 58°); NEVER applied in VR
      if ('isPerspectiveCamera' in camera && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const perspCam = camera as THREE.PerspectiveCamera;
        const targetFov = 72 - adsBlend * 14;
        if (Math.abs(perspCam.fov - targetFov) > 0.02) {
          perspCam.fov = targetFov;
          perspCam.updateProjectionMatrix();
        }
      }
    }

    if (liveFrameState.input.calibrateHeightBtn) {
      onCalibrateHeight();
    }

    if (liveFrameState.lastBannerTimer > 0) {
      liveFrameState.lastBannerTimer = Math.max(0, liveFrameState.lastBannerTimer - clampedDt);
    }

    // Performance metrics (smoothed over 0.25s)
    fpsAccum.current += clampedDt;
    frameCount.current += 1;
    if (fpsAccum.current >= 0.25) {
      const avgDt = fpsAccum.current / frameCount.current;
      liveFrameState.metrics.fps = 1 / avgDt;
      liveFrameState.metrics.frameTimeMs = avgDt * 1000;
      liveFrameState.metrics.drawCalls = gl.info.render.calls;
      liveFrameState.metrics.triangles = gl.info.render.triangles;
      liveFrameState.metrics.geometries = gl.info.memory.geometries;
      fpsAccum.current = 0;
      frameCount.current = 0;
    }
  });

  return null;
}

export default function App() {
  const inspectParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('inspect') !== 'hands') return null;
    const weapon = (sp.get('weapon') as WeaponId) || 'ak47';
    const rawView = sp.get('view');
    const view =
      rawView === 'right' || rawView === 'top' || rawView === 'fpv' ? rawView : 'left';
    return { weapon, view } as const;
  }, []);

  if (inspectParams) {
    return <HandSocketInspector weaponId={inspectParams.weapon} view={inspectParams.view} />;
  }

  return <DustVrGameApp />;
}

function DustVrGameApp() {
  const desktopAdapter = useMemo(() => new DesktopAdapter(), []);
  const webXRAdapter = useMemo(() => new WebXRAdapter(), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const [respawnSignal, setRespawnSignal] = useState(0);

  useEffect(() => {
    desktopAdapter.attach(containerRef.current);
    webXRAdapter.attach();

    const onVisibility = () => {
      if (document.hidden) {
        useUiStore.getState().setPaused(true);
      }
    };
    const onPointerLock = () => {
      useUiStore.getState().setPointerLocked(document.pointerLockElement !== null);
    };
    const unsubXR = xrStore.subscribe((state) => {
      const mode = state.session ? 'vr' : 'desktop';
      useUiStore.getState().setSessionMode(mode);
      if (!state.session) {
        useUiStore.getState().setPaused(false);
      }
    });

    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerlockchange', onPointerLock);

    return () => {
      desktopAdapter.detach();
      webXRAdapter.detach();
      unsubXR();
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerlockchange', onPointerLock);
    };
  }, [desktopAdapter, webXRAdapter]);

  const handleEnterVR = useCallback(() => {
    void xrStore.enterVR();
  }, []);

  const handleRequestPointerLock = useCallback(() => {
    desktopAdapter.requestPointerLock();
  }, [desktopAdapter]);

  const handleCalibrateHeight = useCallback(() => {
    const h = liveFrameState.input.head.position.y;
    if (h >= 1.2 && h <= 2.2) {
      useUiStore.getState().updateSettings({ standingHeight: h });
      liveFrameState.lastBannerText = `Altura calibrada: ${h.toFixed(2)} m`;
      liveFrameState.lastBannerTimer = 2.5;
    }
  }, []);

  const handleSpawnLookYaw = useCallback(
    (yaw: number) => {
      desktopAdapter.setLookAngles(yaw, 0);
    },
    [desktopAdapter]
  );

  const handleRoundReset = useCallback(() => {
    setRespawnSignal((n) => n + 1);
  }, []);

  const handleRestartMatch = useCallback(() => {
    matchRuntime.match.skipToNextRound();
    matchRuntime.resetForNewRound(useUiStore.getState().playerTeam);
    setRespawnSignal((n) => n + 1);
  }, []);

  const handleTriggerHaptics = useCallback(
    (pulse: HapticPulse) => {
      webXRAdapter.triggerHaptics(pulse);
    },
    [webXRAdapter]
  );

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        camera={{ near: 0.025, far: 220, fov: 72, position: [0, 1.72, 21] }}
      >
        <XR store={xrStore}>
          <color attach="background" args={['#e3cba4']} />
          <fog attach="fog" args={['#e3cba4', 56, 195]} />
          <DesertAtmosphere />
          <DesertEnvironment intensity={0.68} />
          <hemisphereLight args={['#dbeafe', '#a68454', 0.78]} />
          <directionalLight
            position={[38, 52, 26]}
            intensity={1.55}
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

          {/* Input polling & metrics run first in mount order before PlayerRig */}
          <RuntimeLoop
            desktopAdapter={desktopAdapter}
            webXRAdapter={webXRAdapter}
            onCalibrateHeight={handleCalibrateHeight}
          />

          <Physics interpolate={true} gravity={[0, -9.81, 0]}>
            <Dust2Map />
            <PlayerRig
              onSpawnLookYaw={handleSpawnLookYaw}
              respawnSignal={respawnSignal}
            />
          </Physics>

          <WeaponSystem
            onTriggerHaptics={handleTriggerHaptics}
            resetSignal={respawnSignal}
          />
          <ReactiveTargets />
          <BotManager resetSignal={respawnSignal} />
          <MatchController
            onRoundReset={handleRoundReset}
            onTriggerHaptics={handleTriggerHaptics}
          />
          <BombEntity />
          <AudioBridge />

          <DiegeticWristHud />
        </XR>
      </Canvas>

      <DesktopOverlay
        onEnterVR={handleEnterVR}
        onRequestPointerLock={handleRequestPointerLock}
        onCalibrateHeight={handleCalibrateHeight}
        onRestartMatch={handleRestartMatch}
      />
    </div>
  );
}
