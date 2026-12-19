import { useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { gameEvents, liveFrameState, useUiStore } from '@core/runtimeStore';
import { getSurfaceAt } from '@world/zones/zones';
import { spatialAudio } from './spatialAudio';

const _headQuat = new THREE.Quaternion();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * Connects `gameEvents` and head 6DoF pose to `SpatialAudioEngine`
 * with zero allocations in `useFrame`.
 */
export function AudioBridge() {
  useEffect(() => {
    const unlock = () => spatialAudio.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    const unsubPause = useUiStore.subscribe((state, prev) => {
      if (state.paused !== prev.paused) {
        spatialAudio.setPaused(state.paused);
      }
      if (state.sessionMode === 'vr' && prev.sessionMode !== 'vr') {
        spatialAudio.unlock();
      }
    });

    const unsubFired = gameEvents.on('weaponFired', (ev) => {
      spatialAudio.playGunshot(
        ev.weaponId,
        ev.origin,
        ev.ammoRemaining,
        ev.magSize,
        ev.isPlayer
      );
    });

    const unsubDry = gameEvents.on('dryFire', (ev) => {
      spatialAudio.playDryFire(ev.position);
    });

    const unsubReloadStart = gameEvents.on('reloadStarted', (ev) => {
      spatialAudio.playReload(ev.position, false);
    });

    const unsubReloadEnd = gameEvents.on('reloadFinished', (ev) => {
      spatialAudio.playReload(ev.position, true);
    });

    const unsubBeep = gameEvents.on('bombBeep', (ev) => {
      spatialAudio.playBombBeep(ev.position, ev.urgency);
    });

    const unsubBombState = gameEvents.on('bombStateChanged', (ev) => {
      if (ev.state === 'Exploded') {
        spatialAudio.playExplosion(ev.position);
      }
    });

    const unsubNoise = gameEvents.on('noise', (ev) => {
      if (ev.kind === 'footstep') {
        const surface = getSurfaceAt(ev.position);
        spatialAudio.playFootstep(ev.position, surface);
      }
    });

    const unsubTarget = gameEvents.on('targetHit', (ev) => {
      spatialAudio.playTargetHit(ev.position, ev.isHeadshot);
    });

    const unsubRadio = gameEvents.on('radioCallout', (ev) => {
      spatialAudio.playRadioCallout(ev.text);
    });

    const unsubDamaged = gameEvents.on('playerDamaged', () => {
      spatialAudio.playPlayerDamaged();
    });

    const unsubDied = gameEvents.on('playerDied', () => {
      spatialAudio.playPlayerDied();
    });

    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      unsubPause();
      unsubFired();
      unsubDry();
      unsubReloadStart();
      unsubReloadEnd();
      unsubBeep();
      unsubBombState();
      unsubNoise();
      unsubTarget();
      unsubRadio();
      unsubDamaged();
      unsubDied();
    };
  }, []);

  useFrame(() => {
    const q = liveFrameState.playerHeadWorldQuat;
    _headQuat.set(q.x, q.y, q.z, q.w);
    _forward.set(0, 0, -1).applyQuaternion(_headQuat);
    _up.set(0, 1, 0).applyQuaternion(_headQuat);
    spatialAudio.updateListener(liveFrameState.playerHeadWorldPos, _forward, _up);
  });

  return null;
}
