import { useEffect, useRef, useState } from 'react';
import { liveFrameState, useUiStore } from '@core/runtimeStore';

interface DesktopOverlayProps {
  onEnterVR: () => void;
  onRequestPointerLock: () => void;
  onCalibrateHeight: () => void;
  onRestartMatch: () => void;
}

/**
 * Desktop-only 2D UI overlay (hidden during immersive WebXR).
 * Supports both physical Bodycam 3D iron sights (Auto-ADS / right-click)
 * and an optional minimal dynamic CS2-style tactical crosshair in Desktop mode.
 */
export function DesktopOverlay({
  onEnterVR,
  onRequestPointerLock,
  onCalibrateHeight,
  onRestartMatch,
}: DesktopOverlayProps) {
  const {
    settings,
    paused,
    showDebugHud,
    showSettings,
    sessionMode,
    pointerLocked,
    playerTeam,
    updateSettings,
    setPaused,
    toggleDebugHud,
    toggleSettings,
    setPlayerTeam,
  } = useUiStore();

  const [, setTick] = useState(0);
  const [dismissedPrompt, setDismissedPrompt] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('clean') === '1'
  );
  const crosshairWrapRef = useRef<HTMLDivElement>(null);
  const crossTopRef = useRef<HTMLDivElement>(null);
  const crossBottomRef = useRef<HTMLDivElement>(null);
  const crossLeftRef = useRef<HTMLDivElement>(null);
  const crossRightRef = useRef<HTMLDivElement>(null);

  // Low-frequency UI refresh (6 Hz) for desktop telemetry & HUD
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => (t + 1) & 0xffff), 160);
    return () => window.clearInterval(id);
  }, []);

  const showCrosshair =
    sessionMode !== 'vr' &&
    settings.desktopCrosshair &&
    pointerLocked &&
    !paused &&
    !showSettings &&
    liveFrameState.playerAlive;

  // Smooth 60 FPS dynamic crosshair bloom/opacity via direct DOM refs (zero React re-renders)
  useEffect(() => {
    if (!showCrosshair) return;
    let rafId = 0;
    const lineLen = 8;

    const updateCrosshair = () => {
      const wrap = crosshairWrapRef.current;
      const top = crossTopRef.current;
      const bottom = crossBottomRef.current;
      const left = crossLeftRef.current;
      const right = crossRightRef.current;

      if (wrap && top && bottom && left && right) {
        const vx = liveFrameState.playerVelocity.x;
        const vz = liveFrameState.playerVelocity.z;
        const speed = Math.hypot(vx, vz);
        const crouch = liveFrameState.playerCrouchRatio;
        const ads = liveFrameState.adsBlend;

        const baseGap = 5.5 - crouch * 2.2 + Math.min(12, speed * 2.4);
        const gap = Math.max(3, Math.min(18, baseGap * (1 - ads * 0.45)));
        // Dim softly during ADS so 3D glowing tritium iron sights stay crisp and unobstructed
        const opacity = Math.max(0.18, 0.86 - ads * 0.66);

        wrap.style.opacity = opacity.toFixed(3);
        top.style.transform = `translate(-50%, ${-(gap + lineLen).toFixed(1)}px)`;
        bottom.style.transform = `translate(-50%, ${gap.toFixed(1)}px)`;
        left.style.transform = `translate(${-(gap + lineLen).toFixed(1)}px, -50%)`;
        right.style.transform = `translate(${gap.toFixed(1)}px, -50%)`;
      }

      rafId = window.requestAnimationFrame(updateCrosshair);
    };

    rafId = window.requestAnimationFrame(updateCrosshair);
    return () => window.cancelAnimationFrame(rafId);
  }, [showCrosshair]);

  if (sessionMode === 'vr') return null;

  const s = liveFrameState;
  const m = s.metrics;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 14,
      }}
    >
      {/* Directional damage vignette (red) & comfort / wall-clipping fade */}
      {s.playerDamageFlash > 0.02 && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            boxShadow: `inset 0 0 ${Math.round(90 * s.playerDamageFlash)}px rgba(220, 38, 38, ${Math.min(0.75, s.playerDamageFlash)})`,
          }}
        />
      )}
      {s.playerWallFade > 0.02 && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            background: `rgba(0,0,0,${Math.min(0.92, s.playerWallFade)})`,
          }}
        />
      )}

      {/* Optional minimal dynamic tactical crosshair (Desktop-only, hidden in VR & toggleable) */}
      {showCrosshair && (
        <div
          ref={crosshairWrapRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '50%',
            top: '50%',
            width: 0,
            height: 0,
            pointerEvents: 'none',
            zIndex: 25,
            opacity: 0.86,
          }}
        >
          <div ref={crossTopRef} style={crosshairVertLineStyle} />
          <div ref={crossBottomRef} style={crosshairVertLineStyle} />
          <div ref={crossLeftRef} style={crosshairHorizLineStyle} />
          <div ref={crossRightRef} style={crosshairHorizLineStyle} />
        </div>
      )}

      {/* Top Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        {/* Match & Metrics */}
        <div
          style={{
            background: 'rgba(15, 18, 22, 0.78)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 700, color: '#fbbf24' }}>
            DUST VR — R{s.roundNumber} | {s.matchPhase.toUpperCase()} ({(s.bombState === 'Armed' ? s.bombTimeRemaining : s.phaseTimeRemaining).toFixed(0)}s)
          </div>
          <div>
            Score: <b style={{ color: '#f59e0b' }}>T {s.scoreT}</b> — <b style={{ color: '#38bdf8' }}>CT {s.scoreCT}</b> | Tu equipo: <b>{playerTeam}</b>
          </div>
          {showDebugHud && (
            <div style={{ color: '#94a3b8', marginTop: 4 }}>
              {m.fps.toFixed(0)} FPS ({m.frameTimeMs.toFixed(1)} ms) | DrawCalls: {m.drawCalls} | Tris: {m.triangles}
            </div>
          )}
        </div>

        {/* Center Banner (Round win / Bomb planted / Calibrated) */}
        {s.lastBannerTimer > 0 && s.lastBannerText && (
          <div
            style={{
              background: 'rgba(15, 18, 22, 0.88)',
              border: '1px solid #f59e0b',
              color: '#fef3c7',
              borderRadius: 8,
              padding: '8px 16px',
              fontSize: 14,
              fontWeight: 700,
              letterSpacing: 0.5,
            }}
          >
            {s.lastBannerText}
          </div>
        )}

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 8, pointerEvents: 'auto' }}>
          <button onClick={onEnterVR} style={btnStyle('#0ea5e9')}>
            Enter Quest 3 VR
          </button>
          <button onClick={toggleDebugHud} style={btnStyle('#334155')}>
            {showDebugHud ? 'Hide Metrics' : 'Show Metrics'}
          </button>
          <button onClick={toggleSettings} style={btnStyle('#334155')}>
            Ajustes VR
          </button>
        </div>
      </div>

      {/* Center prompt when not pointer-locked or dead or paused */}
      {((!pointerLocked && !dismissedPrompt) || paused || !s.playerAlive) && !showSettings && (
        <div
          style={{
            alignSelf: 'center',
            background: 'rgba(15, 18, 22, 0.88)',
            border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: 10,
            padding: '16px 22px',
            textAlign: 'center',
            pointerEvents: 'auto',
            maxWidth: 480,
          }}
        >
          {!s.playerAlive ? (
            <>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#f87171', marginBottom: 6 }}>
                ELIMINADO — Vista Espectador
              </div>
              <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 12 }}>
                Pulsa <b>N</b> (o el botón) para saltar a la siguiente ronda.
              </div>
              <button onClick={onRestartMatch} style={btnStyle('#f59e0b')}>
                Siguiente Ronda
              </button>
            </>
          ) : paused ? (
            <>
              <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>PAUSA</div>
              <button onClick={() => setPaused(false)} style={btnStyle('#22c55e')}>
                Reanudar
              </button>
            </>
          ) : (
            <>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
                Modo Desktop (Apuntado Físico Bodycam)
              </div>
              <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.6, marginBottom: 12 }}>
                <b>Click Izq:</b> Disparar | <b>Click Der:</b> Alinear Miras 3D (ADS) | <b>WASD:</b> Mover | <b>Shift:</b> Sigilo<br />
                <b>Ctrl/C:</b> Agacharse | <b>Space:</b> Saltar | <b>R:</b> Recargar | <b>L:</b> Láser | <b>E:</b> Plantar/Desactivar C4<br />
                <b>1-4:</b> Holster (Rifle / Pistola / Cuchillo / C4) | <b>H:</b> Calibrar altura
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button onClick={onRequestPointerLock} style={btnStyle('#22c55e')}>
                  Click para Jugar (Pointer Lock)
                </button>
                <button onClick={() => setDismissedPrompt(true)} style={btnStyle('#475569')}>
                  Ocultar
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Comfort Settings Drawer */}
      {showSettings && (
        <div
          style={{
            alignSelf: 'center',
            background: 'rgba(15, 18, 22, 0.95)',
            border: '1px solid rgba(255,255,255,0.2)',
            borderRadius: 10,
            padding: 18,
            pointerEvents: 'auto',
            width: 360,
            fontSize: 13,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b>Ajustes de Confort VR</b>
            <button onClick={toggleSettings} style={btnStyle('#475569')}>✕</button>
          </div>

          <label style={rowStyle}>
            <span>Equipo:</span>
            <select
              value={playerTeam}
              onChange={(e) => setPlayerTeam(e.target.value as 'T' | 'CT')}
              style={selectStyle}
            >
              <option value="T">Terroristas (T — AK-47 + C4)</option>
              <option value="CT">Anti-Terroristas (CT — M4A4)</option>
            </select>
          </label>

          <label style={rowStyle}>
            <span>Mano dominante:</span>
            <select
              value={settings.dominantHand}
              onChange={(e) => updateSettings({ dominantHand: e.target.value as 'right' | 'left' })}
              style={selectStyle}
            >
              <option value="right">Diestro</option>
              <option value="left">Zurdo</option>
            </select>
          </label>

          <label style={rowStyle}>
            <span>Giro (joystick der.):</span>
            <select
              value={settings.turnMode}
              onChange={(e) => updateSettings({ turnMode: e.target.value as 'snap' | 'smooth' })}
              style={selectStyle}
            >
              <option value="snap">Snap Turn ({settings.snapAngleDeg}°)</option>
              <option value="smooth">Giro Suave</option>
            </select>
          </label>

          <label style={rowStyle}>
            <span>Dirección movimiento:</span>
            <select
              value={settings.locomotionBasis}
              onChange={(e) => updateSettings({ locomotionBasis: e.target.value as 'head' | 'hand' })}
              style={selectStyle}
            >
              <option value="head">Orientado a Cabeza (Recomendado)</option>
              <option value="hand">Orientado a Mano Izq.</option>
            </select>
          </label>

          <label style={rowStyle}>
            <span>Viñeta confort:</span>
            <input
              type="checkbox"
              checked={settings.vignetteEnabled}
              onChange={(e) => updateSettings({ vignetteEnabled: e.target.checked })}
            />
          </label>

          <label style={rowStyle}>
            <span>Crosshair Desktop:</span>
            <input
              type="checkbox"
              checked={settings.desktopCrosshair}
              onChange={(e) => updateSettings({ desktopCrosshair: e.target.checked })}
            />
          </label>

          <label style={rowStyle}>
            <span>Auto-ADS al disparar:</span>
            <input
              type="checkbox"
              checked={settings.autoAdsOnFire}
              onChange={(e) => updateSettings({ autoAdsOnFire: e.target.checked })}
            />
          </label>

          <div style={rowStyle}>
            <span>Altura calibrada: {settings.standingHeight.toFixed(2)} m</span>
            <button onClick={onCalibrateHeight} style={btnStyle('#0ea5e9')}>
              Calibrar
            </button>
          </div>
        </div>
      )}

      {/* Bottom Status Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div
          style={{
            background: 'rgba(15, 18, 22, 0.78)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 13,
          }}
        >
          <span style={{ color: s.playerHp > 35 ? '#4ade80' : '#f87171', fontWeight: 700 }}>
            HP {Math.ceil(s.playerHp)}
          </span>
          {'  |  '}
          <span style={{ color: '#93c5fd' }}>ARM {Math.ceil(s.playerArmor)}</span>
          {'  |  '}
          <span style={{ color: '#cbd5e1' }}>
            {s.playerCrouchRatio > 0.4 ? 'AGACHADO' : s.playerIsStealth ? 'SIGILO' : 'DE PIE'}
          </span>
          {s.currentZone && (
            <>
              {'  |  '}
              <span style={{ color: s.inBombsite ? '#f59e0b' : '#e2e8f0', fontWeight: 700 }}>
                {s.currentZone === 'BombsiteA'
                  ? 'SITE A'
                  : s.currentZone === 'BombsiteB'
                    ? 'SITE B'
                    : s.currentZone.toUpperCase()}
              </span>
            </>
          )}
        </div>

        {/* Bomb Plant/Defuse Progress */}
        {(s.bombPlantProgress > 0 || s.bombDefuseProgress > 0 || s.bombState === 'Armed') && (
          <div
            style={{
              background: 'rgba(15, 18, 22, 0.88)',
              border: '1px solid #f59e0b',
              borderRadius: 8,
              padding: '8px 14px',
              fontSize: 13,
              color: '#fbbf24',
              fontWeight: 700,
            }}
          >
            {s.bombPlantProgress > 0
              ? `PLANTANDO C4... ${Math.round(s.bombPlantProgress * 100)}%`
              : s.bombDefuseProgress > 0
                ? `DESACTIVANDO C4... ${Math.round(s.bombDefuseProgress * 100)}%`
                : `C4 ARMADO — ${s.bombTimeRemaining.toFixed(1)}s`}
          </div>
        )}

        <div
          style={{
            background: 'rgba(15, 18, 22, 0.78)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 13,
            textAlign: 'right',
          }}
        >
          <b>{s.activeWeaponId.toUpperCase()}</b>{' '}
          <span style={{ color: s.ammoInMag <= 5 ? '#fb923c' : '#f8fafc', fontWeight: 700 }}>
            {s.isReloading ? 'RECARGANDO...' : `${s.ammoInMag} / ${s.ammoReserve}`}
          </span>
          {s.laserEnabled && <span style={{ color: '#ef4444', marginLeft: 8 }}>[LASER]</span>}
        </div>
      </div>
    </div>
  );
}

function btnStyle(bg: string): React.CSSProperties {
  return {
    background: bg,
    color: '#fff',
    border: 'none',
    borderRadius: 6,
    padding: '7px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  };
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
};

const selectStyle: React.CSSProperties = {
  background: '#1e293b',
  color: '#f8fafc',
  border: '1px solid rgba(255,255,255,0.2)',
  borderRadius: 4,
  padding: '4px 6px',
  fontSize: 12,
};

const crosshairBaseLineStyle: React.CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  background: '#4ade80',
  boxShadow: '0 0 2px rgba(0, 0, 0, 0.9)',
  borderRadius: 1,
};

const crosshairVertLineStyle: React.CSSProperties = {
  ...crosshairBaseLineStyle,
  width: 2,
  height: 8,
};

const crosshairHorizLineStyle: React.CSSProperties = {
  ...crosshairBaseLineStyle,
  width: 8,
  height: 2,
};
