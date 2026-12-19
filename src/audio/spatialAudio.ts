import type { SurfaceType, Vec3, WeaponId } from '@core/types';
import {
  VoicePoolTracker,
  selectPanningModel,
  shouldPlayLowAmmoCue,
} from './audioPoolLogic';

/**
 * Procedural 3D Spatial Audio Engine built on Web Audio API.
 * - Zero external audio asset dependencies (works offline on Quest 3 immediately).
 * - Voice pool capped at 14 simultaneous voices for Quest 3 mobile CPU budget.
 * - Selective HRTF for nearby/critical tactical sounds, equalpower for distant sounds.
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private voicePool = new VoicePoolTracker();
  private listenerPos: Vec3 = { x: 0, y: 1.7, z: 0 };
  private muted = false;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 1.0);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setPaused(paused: boolean): void {
    this.muted = paused;
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      void this.ctx.suspend();
    } else if (!paused && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
  }

  updateListener(pos: Vec3, forward: Vec3, up: Vec3): void {
    this.listenerPos.x = pos.x;
    this.listenerPos.y = pos.y;
    this.listenerPos.z = pos.z;

    if (!this.ctx || this.ctx.state !== 'running') return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(pos.x, t);
      l.positionY.setValueAtTime(pos.y, t);
      l.positionZ.setValueAtTime(pos.z, t);
      l.forwardX.setValueAtTime(forward.x, t);
      l.forwardY.setValueAtTime(forward.y, t);
      l.forwardZ.setValueAtTime(forward.z, t);
      l.upX.setValueAtTime(up.x, t);
      l.upY.setValueAtTime(up.y, t);
      l.upZ.setValueAtTime(up.z, t);
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createPanner(pos: Vec3, forceHrtf = false, refDist = 2.0): PannerNode | null {
    if (!this.ctx || !this.masterGain) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = selectPanningModel(this.listenerPos, pos, forceHrtf);
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = 65;
    panner.rolloffFactor = 1.15;
    panner.positionX.setValueAtTime(pos.x, this.ctx.currentTime);
    panner.positionY.setValueAtTime(pos.y, this.ctx.currentTime);
    panner.positionZ.setValueAtTime(pos.z, this.ctx.currentTime);
    panner.connect(this.masterGain);
    return panner;
  }

  playGunshot(
    weaponId: WeaponId,
    pos: Vec3,
    ammoRemaining: number,
    magSize: number,
    isPlayer: boolean
  ): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const duration = weaponId === 'usp' ? 0.14 : weaponId === 'knife' ? 0.12 : 0.28;
    if (!this.voicePool.tryAcquire(now, duration)) return;

    const panner = this.createPanner(pos, isPlayer || weaponId === 'ak47' || weaponId === 'm4a4', 2.5);
    if (!panner) return;

    // Noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = weaponId === 'usp' ? 'bandpass' : 'lowpass';
    const baseFreq =
      weaponId === 'ak47'
        ? 1100
        : weaponId === 'm4a4'
          ? 1600
          : weaponId === 'usp'
            ? 2200
            : weaponId === 'knife'
              ? 2800
              : 1400;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + duration);

    const gain = this.ctx.createGain();
    const peak =
      weaponId === 'usp'
        ? 0.25
        : weaponId === 'knife'
          ? 0.18
          : weaponId === 'ak47'
            ? 0.72
            : 0.58;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    src.start(now);
    src.stop(now + duration);

    // Low-end punch for rifles
    if (weaponId === 'ak47' || weaponId === 'm4a4') {
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(weaponId === 'ak47' ? 135 : 175, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
      oscGain.gain.setValueAtTime(0.45, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(oscGain);
      oscGain.connect(panner);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Tactical metallic cue on last 5 rounds for the player
    if (isPlayer && shouldPlayLowAmmoCue(ammoRemaining, magSize)) {
      const ping = this.ctx.createOscillator();
      const pingGain = this.ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(2950 + (5 - ammoRemaining) * 140, now + 0.015);
      pingGain.gain.setValueAtTime(0.12, now + 0.015);
      pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      ping.connect(pingGain);
      pingGain.connect(panner);
      ping.start(now + 0.015);
      ping.stop(now + 0.095);
    }
  }

  playDryFire(pos: Vec3): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.voicePool.tryAcquire(now, 0.06)) return;
    const panner = this.createPanner(pos, true, 1.0);
    if (!panner) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playReload(pos: Vec3, finished: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.voicePool.tryAcquire(now, 0.12)) return;
    const panner = this.createPanner(pos, true, 1.5);
    if (!panner) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(finished ? 780 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(finished ? 1320 : 210, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playFootstep(pos: Vec3, surface: SurfaceType): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.voicePool.tryAcquire(now, 0.09)) return;

    const panner = this.createPanner(pos, false, 1.8);
    if (!panner) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const freq =
      surface === 'metal'
        ? 1850
        : surface === 'concrete'
          ? 950
          : surface === 'wood'
            ? 520
            : 640; // sand
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(surface === 'metal' ? 4.5 : 1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(surface === 'sand' ? 0.16 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    src.start(now);
    src.stop(now + 0.085);
  }

  playBombBeep(pos: Vec3, urgency: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.voicePool.tryAcquire(now, 0.1)) return;

    const panner = this.createPanner(pos, true, 3.5);
    if (!panner) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2450 + urgency * 350, now);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playExplosion(pos: Vec3): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panner = this.createPanner(pos, true, 8.0);
    if (!panner) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + 0.95);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.95, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    src.start(now);
    src.stop(now + 1.0);
  }

  playTargetHit(pos: Vec3, isHeadshot: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.voicePool.tryAcquire(now, 0.2)) return;

    const panner = this.createPanner(pos, true, 4.0);
    if (!panner) return;

    if (isHeadshot) {
      // Authentic CS2 metallic helmet "DINK + CRUNCH" dual-tone overtone + impact snap
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g1 = this.ctx.createGain();
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(2680, now);
      osc1.frequency.exponentialRampToValueAtTime(1920, now + 0.16);
      osc2.frequency.setValueAtTime(3940, now);
      osc2.frequency.exponentialRampToValueAtTime(2980, now + 0.12);
      g1.gain.setValueAtTime(0.46, now);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc1.connect(g1);
      osc2.connect(g1);
      g1.connect(panner);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.2);
      osc2.stop(now + 0.14);

      if (this.noiseBuffer) {
        const snap = this.ctx.createBufferSource();
        snap.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(2400, now);
        hp.Q.setValueAtTime(2.0, now);
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.38, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        snap.connect(hp);
        hp.connect(sg);
        sg.connect(panner);
        snap.start(now);
        snap.stop(now + 0.07);
      }
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.11);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.125);
  }

  playPlayerDamaged(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playPlayerDied(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.75);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + 0.75);
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.86);
  }

  playRadioCallout(text: string): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Short tactical radio squelch chime (two-tone)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.setValueAtTime(1480, now + 0.055);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);

    // Optional lightweight speech synthesis radio voice when available
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.15;
        utter.pitch = 0.85;
        utter.volume = 0.45;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS restrictions on browsers without voices
      }
    }
  }
}

export const spatialAudio = new SpatialAudioEngine();
