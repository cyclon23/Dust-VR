import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BOMB_INTERACT_RADIUS_M } from '@core/bomb/bombStateMachine';
import { gameEvents, liveFrameState, useUiStore } from '@core/runtimeStore';
import { isPointInZone } from '@world/zones/zones';
import { matchRuntime } from './matchRuntime';

interface MatchControllerProps {
  onRoundReset: () => void;
  onTriggerHaptics?: (pulse: {
    hand: 'left' | 'right' | 'both';
    intensity: number;
    durationMs: number;
  }) => void;
}

const _plantPos = { x: 0, y: 0, z: 0 };

/**
 * Steps MatchStateMachine and BombStateMachine in `useFrame` with zero allocations.
 * Bridges player C4 planting (T) / defusing (CT), VR keypad proximity taps,
 * damage flash decay, and round transitions.
 */
export function MatchController({ onRoundReset, onTriggerHaptics }: MatchControllerProps) {
  const prevSkipRef = useRef(false);
  const keypadCooldownRef = useRef(0);

  // Sync player team changes
  useEffect(() => {
    const unsub = useUiStore.subscribe((state, prev) => {
      if (state.playerTeam !== prev.playerTeam) {
        matchRuntime.resetForNewRound(state.playerTeam);
      }
    });
    matchRuntime.resetForNewRound(useUiStore.getState().playerTeam);
    return unsub;
  }, []);

  useFrame((_, delta) => {
    const ui = useUiStore.getState();
    if (ui.paused) return;

    const dt = Math.min(0.1, Math.max(0.001, delta));
    const input = liveFrameState.input;
    const playerTeam = ui.playerTeam;

    // Decay damage flash smoothly
    if (liveFrameState.playerDamageFlash > 0) {
      liveFrameState.playerDamageFlash = Math.max(
        0,
        liveFrameState.playerDamageFlash - dt * 1.8
      );
    }

    // Automatic respawn / next-round countdown (3.5s) when player dies so VR users never get stuck
    if (!liveFrameState.playerAlive) {
      if (liveFrameState.playerRespawnTimer <= 0) {
        liveFrameState.playerRespawnTimer = 3.5;
      } else {
        liveFrameState.playerRespawnTimer = Math.max(0, liveFrameState.playerRespawnTimer - dt);
        if (liveFrameState.playerRespawnTimer <= 0) {
          const nextRound = matchRuntime.match.skipToNextRound();
          matchRuntime.resetForNewRound(playerTeam);
          liveFrameState.matchPhase = nextRound.snapshot.phase;
          liveFrameState.phaseTimeRemaining = nextRound.snapshot.phaseTimeRemaining;
          liveFrameState.roundNumber = nextRound.snapshot.roundNumber;
          liveFrameState.lastBannerText = `Ronda ${nextRound.snapshot.roundNumber} — ¡De vuelta en acción!`;
          liveFrameState.lastBannerTimer = 2.0;
          onRoundReset();
          return;
        }
      }
    } else {
      liveFrameState.playerRespawnTimer = 0;
    }

    // Handle skip-round button (N on Desktop / Left stick click in VR)
    if (input.skipRoundBtn && !prevSkipRef.current) {
      const skipped = matchRuntime.match.skipToNextRound();
      matchRuntime.resetForNewRound(playerTeam);
      liveFrameState.matchPhase = skipped.snapshot.phase;
      liveFrameState.phaseTimeRemaining = skipped.snapshot.phaseTimeRemaining;
      liveFrameState.roundNumber = skipped.snapshot.roundNumber;
      liveFrameState.lastBannerText = `Ronda ${skipped.snapshot.roundNumber} — Freeze Time`;
      liveFrameState.lastBannerTimer = 2.0;
      onRoundReset();
    }
    prevSkipRef.current = input.skipRoundBtn;

    const phase = matchRuntime.match.getSnapshot().phase;
    const canAct =
      liveFrameState.playerAlive && (phase === 'Live' || phase === 'BombPlanted');

    // Determine player plant / defuse eligibility
    const holdingC4 = liveFrameState.activeWeaponId === 'c4';
    const isPlantingInput =
      canAct &&
      playerTeam === 'T' &&
      holdingC4 &&
      (input.interactBtn || input.rightHand.trigger > 0.5 || input.leftHand.trigger > 0.5);

    // VR 3D Keypad tap: when holding C4 in BombsiteA and bringing off-hand close to C4 hand
    if (keypadCooldownRef.current > 0) {
      keypadCooldownRef.current = Math.max(0, keypadCooldownRef.current - dt);
    }
    if (
      canAct &&
      playerTeam === 'T' &&
      holdingC4 &&
      liveFrameState.inBombsite &&
      input.mode === 'vr' &&
      keypadCooldownRef.current <= 0
    ) {
      const lh = liveFrameState.leftHandWorldPos;
      const rh = liveFrameState.rightHandWorldPos;
      const dist = Math.hypot(lh.x - rh.x, lh.y - rh.y, lh.z - rh.z);
      if (dist < 0.14) {
        _plantPos.x = liveFrameState.playerWorldPos.x;
        _plantPos.y = liveFrameState.playerWorldPos.y;
        _plantPos.z = liveFrameState.playerWorldPos.z;
        const armedNow = matchRuntime.bomb.pressKeypadDigit(_plantPos);
        keypadCooldownRef.current = 0.28;
        onTriggerHaptics?.({ hand: 'both', intensity: armedNow ? 0.85 : 0.35, durationMs: 45 });
        if (armedNow) {
          gameEvents.emit('bombBeep', { position: { ..._plantPos }, urgency: 0.3 });
        }
      }
    }

    // Distance to planted bomb for CT defuse
    const bp = matchRuntime.bomb.getPosition();
    const distToBomb = Math.hypot(
      liveFrameState.playerWorldPos.x - bp.x,
      liveFrameState.playerWorldPos.y - bp.y,
      liveFrameState.playerWorldPos.z - bp.z
    );
    const inDefuseRange = distToBomb <= BOMB_INTERACT_RADIUS_M;
    const isDefusingInput =
      canAct &&
      playerTeam === 'CT' &&
      matchRuntime.bomb.getState() === 'Armed' &&
      (input.interactBtn || input.rightHand.grip > 0.5 || input.leftHand.grip > 0.5);

    _plantPos.x = liveFrameState.playerWorldPos.x;
    _plantPos.y = liveFrameState.playerWorldPos.y;
    _plantPos.z = liveFrameState.playerWorldPos.z;

    const bombRes = matchRuntime.bomb.step(dt, {
      isPlantingInput,
      inBombsite: liveFrameState.inBombsite,
      plantPosition: _plantPos,
      isDefusingInput,
      inDefuseRange,
    });

    // Sync liveFrameState bomb fields
    liveFrameState.bombState = bombRes.state;
    liveFrameState.bombTimeRemaining = bombRes.timeRemaining;
    liveFrameState.bombPlantProgress = bombRes.plantProgress;
    liveFrameState.bombDefuseProgress = bombRes.defuseProgress;
    liveFrameState.bombPosition.x = bp.x;
    liveFrameState.bombPosition.y = bp.y;
    liveFrameState.bombPosition.z = bp.z;

    if (bombRes.shouldBeep) {
      gameEvents.emit('bombBeep', {
        position: { x: bp.x, y: bp.y, z: bp.z },
        urgency: bombRes.beepUrgency,
      });
      gameEvents.emit('noise', {
        position: { x: bp.x, y: bp.y, z: bp.z },
        radius: 22,
        sourceId: 'c4',
        team: 'T',
        kind: 'bomb_beep',
        timestamp: performance.now() / 1000,
      });
    }

    if (bombRes.stateChanged) {
      gameEvents.emit('bombStateChanged', {
        state: bombRes.state,
        position: { x: bp.x, y: bp.y, z: bp.z },
        timeRemaining: bombRes.timeRemaining,
      });
      if (bombRes.state === 'Armed') {
        const siteLabel = isPointInZone(bp, 'BombsiteB') ? 'SITE B' : 'SITE A';
        liveFrameState.lastBannerText = `BOMB PLANTED AT ${siteLabel}!`;
        liveFrameState.lastBannerTimer = 3.0;
        onTriggerHaptics?.({ hand: 'both', intensity: 0.9, durationMs: 120 });
        gameEvents.emit('radioCallout', {
          key: 'bomb_planted',
          text: 'Bomb has been planted!',
        });
      } else if (bombRes.state === 'Defused') {
        liveFrameState.lastBannerText = 'BOMB HAS BEEN DEFUSED!';
        liveFrameState.lastBannerTimer = 3.0;
        gameEvents.emit('radioCallout', {
          key: 'bomb_defused',
          text: 'Bomb has been defused!',
        });
      } else if (bombRes.state === 'Exploded') {
        liveFrameState.lastBannerText = 'TARGET DESTROYED — TERRORISTS WIN';
        liveFrameState.lastBannerTimer = 3.5;
        onTriggerHaptics?.({ hand: 'both', intensity: 1.0, durationMs: 300 });
      }
    }

    // Step MatchStateMachine
    const counts = matchRuntime.getAliveCounts();
    const matchOut = matchRuntime.match.step(dt, {
      bombState: bombRes.state,
      bombTimeRemaining: bombRes.timeRemaining,
      aliveT: counts.aliveT,
      aliveCT: counts.aliveCT,
    });

    const snap = matchOut.snapshot;
    liveFrameState.matchPhase = snap.phase;
    liveFrameState.phaseTimeRemaining = snap.phaseTimeRemaining;
    liveFrameState.roundNumber = snap.roundNumber;
    liveFrameState.scoreT = snap.scoreT;
    liveFrameState.scoreCT = snap.scoreCT;

    if (matchOut.phaseChanged) {
      gameEvents.emit('roundPhaseChanged', {
        phase: snap.phase,
        roundNumber: snap.roundNumber,
        winner: snap.lastWinner ?? undefined,
        reason: snap.lastReason || undefined,
      });

      if (snap.phase === 'Live') {
        liveFrameState.lastBannerText = `RONDA ${snap.roundNumber} — ¡GO!`;
        liveFrameState.lastBannerTimer = 2.0;
        gameEvents.emit('radioCallout', { key: 'round_start', text: "Let's move out!" });
      } else if (snap.phase === 'RoundEnd' && snap.lastWinner) {
        const winLabel = snap.lastWinner === 'T' ? 'TERRORISTS WIN' : 'COUNTER-TERRORISTS WIN';
        liveFrameState.lastBannerText = `${winLabel} (${snap.lastReason})`;
        liveFrameState.lastBannerTimer = 3.5;
        gameEvents.emit('radioCallout', {
          key: snap.lastWinner === 'T' ? 't_win' : 'ct_win',
          text: winLabel,
        });
      }
    }

    if (matchOut.roundResetTriggered) {
      matchRuntime.resetForNewRound(playerTeam);
      onRoundReset();
    }
  });

  return null;
}
