import * as THREE from 'three';
import type { Dust2MaterialKey } from '@world/map/dust2Layout';

export const PBR_TEXTURE_SIZE = 512;
export const PBR_ANISOTROPY = 4;

export type WeaponMaterialKey = 'weaponWood' | 'weaponMetal';
export type PbrMaterialKey = Dust2MaterialKey | WeaponMaterialKey;

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface PbrMaterialDefaults {
  bumpScale: number;
  metalness: number;
  roughness: number;
  repeat: readonly [number, number];
}

export interface Dust2PbrBundle {
  sets: Record<Dust2MaterialKey, PbrTextureSet>;
  dispose: () => void;
}

export interface WeaponPbrBundle {
  sets: Record<WeaponMaterialKey, PbrTextureSet>;
  dispose: () => void;
}

export interface PbrTextureOptions {
  size?: number;
  repeat?: readonly [number, number];
  seed?: number;
}

export interface GraffitiOptions {
  width?: number;
  height?: number;
  color?: string;
  seed?: number;
}

export const DUST2_MATERIAL_KEYS: readonly Dust2MaterialKey[] = [
  'sandFloor',
  'sandstoneWall',
  'sandstoneTrim',
  'concrete',
  'woodCrate',
  'metalDoor',
  'carMetal',
  'siteAccent',
];

export const WEAPON_MATERIAL_KEYS: readonly WeaponMaterialKey[] = ['weaponWood', 'weaponMetal'];

export const DUST2_PBR_DEFAULTS: Record<Dust2MaterialKey, PbrMaterialDefaults> = {
  sandFloor: { bumpScale: 0.04, metalness: 0.0, roughness: 1.0, repeat: [6, 6] },
  sandstoneWall: { bumpScale: 0.055, metalness: 0.0, roughness: 1.0, repeat: [3, 1] },
  sandstoneTrim: { bumpScale: 0.06, metalness: 0.0, roughness: 1.0, repeat: [3, 1] },
  concrete: { bumpScale: 0.035, metalness: 0.02, roughness: 1.0, repeat: [4, 4] },
  woodCrate: { bumpScale: 0.06, metalness: 0.06, roughness: 1.0, repeat: [1, 1] },
  metalDoor: { bumpScale: 0.075, metalness: 0.62, roughness: 1.0, repeat: [1, 1] },
  carMetal: { bumpScale: 0.045, metalness: 0.66, roughness: 1.0, repeat: [1, 1] },
  siteAccent: { bumpScale: 0.03, metalness: 0.02, roughness: 1.0, repeat: [4, 1] },
};

export const WEAPON_PBR_DEFAULTS: Record<WeaponMaterialKey, PbrMaterialDefaults> = {
  weaponWood: { bumpScale: 0.02, metalness: 0.04, roughness: 1.0, repeat: [1, 1] },
  weaponMetal: { bumpScale: 0.015, metalness: 0.84, roughness: 1.0, repeat: [1, 1] },
};

const MATERIAL_SEEDS: Record<PbrMaterialKey, number> = {
  sandFloor: 10111,
  sandstoneWall: 20233,
  sandstoneTrim: 30347,
  concrete: 40459,
  woodCrate: 50581,
  metalDoor: 60689,
  carMetal: 70793,
  siteAccent: 80897,
  weaponWood: 90917,
  weaponMetal: 99133,
};

/**
 * Deterministic Mulberry32 PRNG producing floats in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PeriodicNoiseGrid {
  readonly gridSize: number;
  readonly mask: number;
  readonly values: Float32Array;
}

function createPeriodicNoiseGrid(seed: number, gridSize: number): PeriodicNoiseGrid {
  const rng = createSeededRng(seed);
  const values = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < values.length; i++) {
    values[i] = rng();
  }
  return {
    gridSize,
    mask: gridSize - 1,
    values,
  };
}

function samplePeriodicNoise(grid: PeriodicNoiseGrid, u: number, v: number): number {
  const gx = u * grid.gridSize;
  const gy = v * grid.gridSize;
  const ix0 = Math.floor(gx);
  const iy0 = Math.floor(gy);
  const fx = gx - ix0;
  const fy = gy - iy0;

  // Smoothstep interpolation
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const mask = grid.mask;
  const gs = grid.gridSize;
  const x0 = ix0 & mask;
  const y0 = iy0 & mask;
  const x1 = (ix0 + 1) & mask;
  const y1 = (iy0 + 1) & mask;

  const vals = grid.values;
  const n00 = vals[y0 * gs + x0];
  const n10 = vals[y0 * gs + x1];
  const n01 = vals[y1 * gs + x0];
  const n11 = vals[y1 * gs + x1];

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

interface FbmSampler {
  readonly grids: readonly PeriodicNoiseGrid[];
  readonly weights: readonly number[];
  readonly norm: number;
}

function createFbmSampler(seed: number, gridSizes: readonly number[]): FbmSampler {
  const grids: PeriodicNoiseGrid[] = [];
  const weights: number[] = [];
  let amp = 1.0;
  let total = 0;
  for (let i = 0; i < gridSizes.length; i++) {
    grids.push(createPeriodicNoiseGrid(seed + i * 7919, gridSizes[i]));
    weights.push(amp);
    total += amp;
    amp *= 0.5;
  }
  return { grids, weights, norm: 1 / total };
}

function sampleFbm(sampler: FbmSampler, u: number, v: number): number {
  let sum = 0;
  for (let i = 0; i < sampler.grids.length; i++) {
    sum += samplePeriodicNoise(sampler.grids[i], u, v) * sampler.weights[i];
  }
  return sum * sampler.norm;
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hashStringToSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

interface CanvasTriple {
  albedoCanvas: HTMLCanvasElement;
  albedoCtx: CanvasRenderingContext2D;
  bumpCanvas: HTMLCanvasElement;
  bumpCtx: CanvasRenderingContext2D;
  roughCanvas: HTMLCanvasElement;
  roughCtx: CanvasRenderingContext2D;
}

function createCanvas2d(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for procedural PBR texture');
  }
  return { canvas, ctx };
}

function createCanvasTriple(size: number): CanvasTriple {
  const albedo = createCanvas2d(size, size);
  const bump = createCanvas2d(size, size);
  const rough = createCanvas2d(size, size);
  return {
    albedoCanvas: albedo.canvas,
    albedoCtx: albedo.ctx,
    bumpCanvas: bump.canvas,
    bumpCtx: bump.ctx,
    roughCanvas: rough.canvas,
    roughCtx: rough.ctx,
  };
}

function setGrayPixel(data: Uint8ClampedArray, idx: number, value: number): void {
  const b = clampByte(value);
  data[idx] = b;
  data[idx + 1] = b;
  data[idx + 2] = b;
  data[idx + 3] = 255;
}

function setRgbPixel(
  data: Uint8ClampedArray,
  idx: number,
  r: number,
  g: number,
  b: number
): void {
  data[idx] = clampByte(r);
  data[idx + 1] = clampByte(g);
  data[idx + 2] = clampByte(b);
  data[idx + 3] = 255;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  repeat: readonly [number, number]
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = PBR_ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 1. SAND FLOOR (Golden Dust 2 desert sand, soft wind ripples, micro-grain & pebbles)
// ============================================================================
function paintSandFloor(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const macro = createFbmSampler(seed + 11, [2, 4, 8]);
  const midDrift = createFbmSampler(seed + 19, [8, 16]);
  const grain = createFbmSampler(seed + 29, [32, 64, 128]);
  const warpU = createPeriodicNoiseGrid(seed + 47, 4);
  const warpV = createPeriodicNoiseGrid(seed + 61, 4);

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const wu = (samplePeriodicNoise(warpU, u, v) - 0.5) * 0.14;
      const wv = (samplePeriodicNoise(warpV, u, v) - 0.5) * 0.14;
      const m = sampleFbm(macro, (u + wu + 1) % 1, (v + wv + 1) % 1);
      const drift = sampleFbm(midDrift, u, v);
      const g = sampleFbm(grain, u, v);

      // Gentle dual-harmonic wind-blown sand ripples (periodic across 0..1)
      const rippleWarp = (wu + wv) * 14.0;
      const primaryPhase = twoPi * (u * 3 + v * 1) + rippleWarp;
      const secondaryPhase = twoPi * (u * 6 + v * 2) + rippleWarp * 1.4 + 0.8;
      const ripple =
        (Math.sin(primaryPhase) * 0.68 + Math.sin(secondaryPhase) * 0.32) * 0.5 + 0.5;
      // Soften ripples in compacted patches so sand feels organic
      const rippleStrength = lerp(0.42, 1.0, drift);
      const effectiveRipple = lerp(0.5, ripple, rippleStrength);

      const fineNoise = (rng() - 0.5) * 7.5;

      // Golden CS2 Dust 2 desert sand palette (#d7bc8e .. #c4a472)
      const r =
        211 +
        (m - 0.5) * 20 +
        (drift - 0.5) * 10 +
        (effectiveRipple - 0.5) * 11 +
        (g - 0.5) * 13 +
        fineNoise;
      const gr =
        184 +
        (m - 0.5) * 18 +
        (drift - 0.5) * 9 +
        (effectiveRipple - 0.5) * 9.5 +
        (g - 0.5) * 11 +
        fineNoise * 0.9;
      const bl =
        138 +
        (m - 0.5) * 14 +
        (drift - 0.5) * 7 +
        (effectiveRipple - 0.5) * 6.5 +
        (g - 0.5) * 9 +
        fineNoise * 0.72;

      const bump =
        122 +
        (effectiveRipple - 0.5) * 44 +
        (g - 0.5) * 38 +
        (m - 0.5) * 16 +
        fineNoise * 1.0;
      const rough = 228 + (1 - effectiveRipple) * 14 + (g - 0.5) * 16 - (drift - 0.5) * 8;

      setRgbPixel(aData, idx, r, gr, bl);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Subtle windswept shallow footprint / boot-scuff impressions (wrapped across tile borders)
  const scuffCount = Math.round(14 * (size / 512));
  for (let i = 0; i < scuffCount; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const rx = (5.5 + rng() * 6.5) * (size / 512);
    const ry = rx * (0.42 + rng() * 0.22);
    const angle = rng() * Math.PI;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = sx + ox * size;
        const cy = sy + oy * size;
        if (cx < -16 || cx > size + 16 || cy < -16 || cy > size + 16) continue;

        triple.albedoCtx.save();
        triple.albedoCtx.translate(cx, cy);
        triple.albedoCtx.rotate(angle);
        triple.albedoCtx.fillStyle = 'rgba(164, 136, 97, 0.14)';
        triple.albedoCtx.beginPath();
        triple.albedoCtx.ellipse(0, 0, rx, ry, 0, 0, twoPi);
        triple.albedoCtx.fill();
        triple.albedoCtx.restore();

        triple.bumpCtx.save();
        triple.bumpCtx.translate(cx, cy);
        triple.bumpCtx.rotate(angle);
        triple.bumpCtx.fillStyle = 'rgba(92, 92, 92, 0.22)';
        triple.bumpCtx.beginPath();
        triple.bumpCtx.ellipse(0, 0, rx, ry, 0, 0, twoPi);
        triple.bumpCtx.fill();
        triple.bumpCtx.restore();
      }
    }
  }

  // Scatter natural warm limestone & sandstone desert pebbles (no harsh dark spots)
  const pebbleCount = Math.round(190 * (size / 512));
  for (let i = 0; i < pebbleCount; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const rx = (0.9 + rng() * 2.1) * (size / 512);
    const ry = rx * (0.65 + rng() * 0.4);
    const angle = rng() * Math.PI;
    const shade = rng();
    // Warm sunlit ochre/sandstone pebbles (stays harmoniously close to sand tone)
    const pr = clampByte(162 + shade * 46);
    const pg = clampByte(140 + shade * 42);
    const pb = clampByte(106 + shade * 36);
    const bumpVal = clampByte(168 + rng() * 52);
    const roughVal = clampByte(192 + rng() * 38);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = px + ox * size;
        const cy = py + oy * size;
        if (cx < -6 || cx > size + 6 || cy < -6 || cy > size + 6) continue;

        triple.albedoCtx.save();
        triple.albedoCtx.translate(cx, cy);
        triple.albedoCtx.rotate(angle);
        triple.albedoCtx.fillStyle = `rgba(${pr},${pg},${pb},0.78)`;
        triple.albedoCtx.beginPath();
        triple.albedoCtx.ellipse(0, 0, rx, ry, 0, 0, twoPi);
        triple.albedoCtx.fill();
        triple.albedoCtx.restore();

        triple.bumpCtx.save();
        triple.bumpCtx.translate(cx, cy);
        triple.bumpCtx.rotate(angle);
        triple.bumpCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
        triple.bumpCtx.beginPath();
        triple.bumpCtx.ellipse(0, 0, rx, ry, 0, 0, twoPi);
        triple.bumpCtx.fill();
        triple.bumpCtx.restore();

        triple.roughCtx.save();
        triple.roughCtx.translate(cx, cy);
        triple.roughCtx.rotate(angle);
        triple.roughCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
        triple.roughCtx.beginPath();
        triple.roughCtx.ellipse(0, 0, rx, ry, 0, 0, twoPi);
        triple.roughCtx.fill();
        triple.roughCtx.restore();
      }
    }
  }
}

// ============================================================================
// 2. SANDSTONE WALL (Organic Moroccan warm stucco, subtle ashlar blocks & base AO)
// ============================================================================
function paintSandstoneWall(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const broadWash = createFbmSampler(seed + 13, [2, 4, 8]);
  const midPlaster = createFbmSampler(seed + 23, [8, 16, 32]);
  const fineGrain = createFbmSampler(seed + 37, [32, 64, 128]);
  const warpU = createPeriodicNoiseGrid(seed + 53, 4);
  const warpV = createPeriodicNoiseGrid(seed + 71, 4);
  const grimeNoise = createFbmSampler(seed + 89, [4, 8]);

  const rows = 10;
  const cols = 5;
  const blockTone = new Float32Array(rows * cols);
  for (let i = 0; i < blockTone.length; i++) {
    blockTone[i] = (rng() - 0.5) * 11;
  }

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y * invSize; // 0 = top of wall, 1 = bottom of wall (flipY=true)
    const rowF = v * rows;
    const rowIdx = Math.min(rows - 1, Math.floor(rowF));
    const rowLocal = rowF - rowIdx;

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      // Smooth domain warp eliminates vertical striping & obvious tiling on long walls
      const wu = (samplePeriodicNoise(warpU, u, v) - 0.5) * 0.16;
      const wv = (samplePeriodicNoise(warpV, u, v) - 0.5) * 0.16;
      const su = (u + wu + 1) % 1;
      const sv = (v + wv + 1) % 1;

      const bw = sampleFbm(broadWash, su, sv);
      const mp = sampleFbm(midPlaster, su, sv);
      const fg = sampleFbm(fineGrain, u, v);
      const gn = sampleFbm(grimeNoise, u, v);
      const micro = (rng() - 0.5) * 6.0;

      // Subtle running-bond limestone blocks telegraphing gently beneath weathered stucco
      const stagger = (rowIdx & 1) * 0.5;
      const colF = (u * cols + stagger) % cols;
      const colIdx = Math.floor(colF);
      const colLocal = colF - colIdx;

      const mortarV = smoothstep(0.0, 0.065, rowLocal) * smoothstep(0.0, 0.065, 1 - rowLocal);
      const mortarU = smoothstep(0.0, 0.04, colLocal) * smoothstep(0.0, 0.04, 1 - colLocal);
      const stoneFace = mortarU * mortarV; // 0 in subtle recessed mortar, 1 on block face

      // Gentle hand-troweled plaster sweep
      const trowel = Math.sin(twoPi * (u * 2 + v * 3) + (mp - 0.5) * 4.5) * 0.5 + 0.5;

      // Warm Moroccan sand-ochre stucco palette (#d8be92 = 216,190,146 to #c8a878 = 200,168,120)
      const warmth = bw * 0.62 + mp * 0.38;
      let stuccoR = lerp(200, 217, warmth) + (trowel - 0.5) * 5.5 + (fg - 0.5) * 11 + micro;
      let stuccoG = lerp(169, 190, warmth) + (trowel - 0.5) * 5.0 + (fg - 0.5) * 9.5 + micro * 0.9;
      let stuccoB = lerp(121, 146, warmth) + (trowel - 0.5) * 3.8 + (fg - 0.5) * 7.5 + micro * 0.75;

      // Subtle underlying dressed sandstone blocks (softly revealed where plaster thins, zero jarring blotches)
      const bTone = blockTone[rowIdx * cols + colIdx];
      const stoneR = lerp(172, 198 + bTone, stoneFace) + (fg - 0.5) * 14;
      const stoneG = lerp(146, 171 + bTone * 0.88, stoneFace) + (fg - 0.5) * 12;
      const stoneB = lerp(107, 128 + bTone * 0.72, stoneFace) + (fg - 0.5) * 10;

      // Soft, low-contrast plaster thinning (0.14..0.44 masonry visibility — never harsh patches)
      const masonryReveal = 0.14 + smoothstep(0.28, 0.76, 1 - bw + (mp - 0.5) * 0.25) * 0.30;
      let r = lerp(stuccoR, stoneR, masonryReveal);
      let g = lerp(stuccoG, stoneG, masonryReveal);
      let b = lerp(stuccoB, stoneB, masonryReveal);

      // Clean Contact AO & dusty moisture gradient near wall base (v -> 1)
      const baseStart = 0.75 + (gn - 0.5) * 0.08;
      const baseGrime = smoothstep(baseStart, 1.0, v);
      // Subtle sun-weathered parapet shading near top edge (v -> 0)
      const topWeather = smoothstep(0.07 + gn * 0.03, 0.0, v) * 0.08;

      const aoFactor = 1 - baseGrime * 0.24 - topWeather;
      r = lerp(r * aoFactor, 142, baseGrime * 0.22);
      g = lerp(g * aoFactor, 118, baseGrime * 0.22);
      b = lerp(b * aoFactor, 84, baseGrime * 0.20);

      const stoneBump = lerp(92, 140 + (fg - 0.5) * 28, stoneFace);
      const stuccoBump = 152 + (trowel - 0.5) * 14 + (fg - 0.5) * 26 + (mp - 0.5) * 16 + micro * 0.7;
      const bump = lerp(stuccoBump, stoneBump, masonryReveal * 0.85);

      const stoneRough = lerp(242, 224 + (fg - 0.5) * 18, stoneFace);
      const stuccoRough = 212 + (fg - 0.5) * 18 + (1 - trowel) * 8;
      const rough = lerp(stuccoRough, stoneRough, masonryReveal) + baseGrime * 18;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Delicate, tile-wrapped hairline stucco cracks
  const crackCount = 7;
  for (let i = 0; i < crackCount; i++) {
    const startX = rng() * size;
    const startY = (0.12 + rng() * 0.74) * size;
    const segments = 7 + Math.floor(rng() * 7);
    const pts: Array<[number, number]> = [[startX, startY]];
    let cx = startX;
    let cy = startY;
    for (let s = 0; s < segments; s++) {
      cx += (rng() - 0.48) * 16 * (size / 512);
      cy += (rng() - 0.35) * 14 * (size / 512);
      pts.push([cx, cy]);
    }

    triple.albedoCtx.strokeStyle = 'rgba(112, 89, 60, 0.22)';
    triple.albedoCtx.lineWidth = 0.9;
    triple.bumpCtx.strokeStyle = 'rgba(62, 62, 62, 0.55)';
    triple.bumpCtx.lineWidth = 1.2;

    for (let ox = -1; ox <= 1; ox++) {
      const shiftX = ox * size;
      triple.albedoCtx.beginPath();
      triple.bumpCtx.beginPath();
      triple.albedoCtx.moveTo(pts[0][0] + shiftX, pts[0][1]);
      triple.bumpCtx.moveTo(pts[0][0] + shiftX, pts[0][1]);
      for (let p = 1; p < pts.length; p++) {
        triple.albedoCtx.lineTo(pts[p][0] + shiftX, pts[p][1]);
        triple.bumpCtx.lineTo(pts[p][0] + shiftX, pts[p][1]);
      }
      triple.albedoCtx.stroke();
      triple.bumpCtx.stroke();
    }
  }
}

// ============================================================================
// 3. SANDSTONE TRIM (Carved darker ochre stone cornices, arches & moldings)
// ============================================================================
function paintSandstoneTrim(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const fbm = createFbmSampler(seed + 17, [8, 16, 32, 64]);

  const cols = 4;
  const colTone = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    colTone[i] = (rng() - 0.5) * 18;
  }

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    // Carved architectural cornice molding profile along V
    let moldingHeight = 0.65;
    let moldingShade = 0;
    if (v < 0.14) {
      // Upper beveled lip
      moldingHeight = 0.92;
      moldingShade = v < 0.05 ? 14 : 6;
    } else if (v < 0.21) {
      // Shadowed undercut groove
      moldingHeight = 0.22;
      moldingShade = -30;
    } else if (v > 0.80 && v < 0.87) {
      // Lower shadow groove
      moldingHeight = 0.24;
      moldingShade = -26;
    } else if (v >= 0.87) {
      // Bottom stepped trim
      moldingHeight = 0.86;
      moldingShade = -6;
    }

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const colF = u * cols;
      const colIdx = Math.min(cols - 1, Math.floor(colF));
      const colLocal = colF - colIdx;

      // Vertical ashlar stone joints across center frieze
      const joint =
        smoothstep(0.0, 0.032, colLocal) * smoothstep(0.0, 0.032, 1 - colLocal);

      const n = sampleFbm(fbm, u, v);
      const micro = (rng() - 0.5) * 8;
      const tone = colTone[colIdx];

      const jointDark = (1 - joint) * 34;
      const r = 186 + tone + moldingShade + (n - 0.5) * 26 - jointDark + micro;
      const g = 148 + tone * 0.85 + moldingShade * 0.9 + (n - 0.5) * 22 - jointDark * 0.9 + micro * 0.9;
      const b = 99 + tone * 0.65 + moldingShade * 0.7 + (n - 0.5) * 16 - jointDark * 0.75 + micro * 0.7;

      const bump = 40 + moldingHeight * 165 * (0.45 + 0.55 * joint) + (n - 0.5) * 32;
      const rough = 212 + (1 - joint) * 26 + (1 - moldingHeight) * 18 + (n - 0.5) * 20;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);
}

// ============================================================================
// 4. CONCRETE (Clean sun-baked desert concrete slabs, subtle joints & dusty wear)
// ============================================================================
function paintConcrete(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const macro = createFbmSampler(seed + 19, [2, 4, 8, 16]);
  const grit = createFbmSampler(seed + 37, [32, 64, 128]);
  const dust = createFbmSampler(seed + 71, [4, 8]);

  const slabTone = [
    (rng() - 0.5) * 10,
    (rng() - 0.5) * 10,
    (rng() - 0.5) * 10,
    (rng() - 0.5) * 10,
  ];

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const slabRow = v < 0.5 ? 0 : 1;
    const slabV = (v * 2) % 1;
    const seamV = smoothstep(0.0, 0.013, slabV) * smoothstep(0.0, 0.013, 1 - slabV);
    const bevelV = smoothstep(0.012, 0.032, slabV) * smoothstep(0.012, 0.032, 1 - slabV);

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const slabCol = u < 0.5 ? 0 : 1;
      const slabU = (u * 2) % 1;
      const seamU = smoothstep(0.0, 0.013, slabU) * smoothstep(0.0, 0.013, 1 - slabU);
      const bevelU = smoothstep(0.012, 0.032, slabU) * smoothstep(0.012, 0.032, 1 - slabU);
      const slabFace = seamU * seamV;
      const slabEdgeDust = 1 - bevelU * bevelV;

      const m = sampleFbm(macro, u, v);
      const g = sampleFbm(grit, u, v);
      const du = sampleFbm(dust, u, v);
      const speckle = (rng() - 0.5) * 8.5;
      const tone = slabTone[slabRow * 2 + slabCol];

      // Subtle windswept desert sand pooling in slab joints & worn pores
      const dustMix = smoothstep(0.46, 0.80, du) * 0.30 + slabEdgeDust * 0.22;

      const baseR = 176 + tone + (m - 0.5) * 18 + (g - 0.5) * 14 + speckle;
      const baseG = 169 + tone * 0.96 + (m - 0.5) * 17 + (g - 0.5) * 13 + speckle;
      const baseB = 154 + tone * 0.9 + (m - 0.5) * 14 + (g - 0.5) * 11 + speckle * 0.9;

      let r = lerp(baseR, 202, dustMix);
      let gr = lerp(baseG, 180, dustMix);
      let b = lerp(baseB, 142, dustMix);

      // Clean, refined expansion joint shadow (subtle rather than harsh black)
      const seamDark = lerp(0.72, 1.0, slabFace);
      r *= seamDark;
      gr *= seamDark;
      b *= seamDark;

      const bump = lerp(68, 148 + (g - 0.5) * 40 + (m - 0.5) * 16, slabFace);
      const rough = lerp(244, 212 + (m - 0.5) * 20 + dustMix * 24, slabFace);

      setRgbPixel(aData, idx, r, gr, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Subtle tile-wrapped concrete hairline cracks
  for (let i = 0; i < 4; i++) {
    let cx = rng() * size;
    let cy = rng() * size;
    const steps = 8 + Math.floor(rng() * 8);
    const pts: Array<[number, number]> = [[cx, cy]];
    let dir = rng() * Math.PI * 2;
    for (let s = 0; s < steps; s++) {
      dir += (rng() - 0.5) * 0.72;
      cx += Math.cos(dir) * 13 * (size / 512);
      cy += Math.sin(dir) * 13 * (size / 512);
      pts.push([cx, cy]);
    }

    triple.albedoCtx.strokeStyle = 'rgba(92, 85, 72, 0.24)';
    triple.albedoCtx.lineWidth = 0.95;
    triple.bumpCtx.strokeStyle = 'rgba(54, 54, 54, 0.58)';
    triple.bumpCtx.lineWidth = 1.3;
    triple.roughCtx.strokeStyle = 'rgba(244, 244, 244, 0.55)';
    triple.roughCtx.lineWidth = 1.6;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const sx = ox * size;
        const sy = oy * size;
        triple.albedoCtx.beginPath();
        triple.bumpCtx.beginPath();
        triple.roughCtx.beginPath();
        triple.albedoCtx.moveTo(pts[0][0] + sx, pts[0][1] + sy);
        triple.bumpCtx.moveTo(pts[0][0] + sx, pts[0][1] + sy);
        triple.roughCtx.moveTo(pts[0][0] + sx, pts[0][1] + sy);
        for (let p = 1; p < pts.length; p++) {
          triple.albedoCtx.lineTo(pts[p][0] + sx, pts[p][1] + sy);
          triple.bumpCtx.lineTo(pts[p][0] + sx, pts[p][1] + sy);
          triple.roughCtx.lineTo(pts[p][0] + sx, pts[p][1] + sy);
        }
        triple.albedoCtx.stroke();
        triple.bumpCtx.stroke();
        triple.roughCtx.stroke();
      }
    }
  }
}

// ============================================================================
// 5. WOOD CRATE (Horizontal planks, outer frame, diagonal brace, nails & stencil)
// ============================================================================
function paintWoodCrate(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const grain = createFbmSampler(seed + 23, [8, 32, 64]);
  const grime = createFbmSampler(seed + 41, [4, 8]);

  const plankCount = 7;
  const plankTone = new Float32Array(plankCount);
  for (let i = 0; i < plankCount; i++) {
    plankTone[i] = (rng() - 0.5) * 22;
  }

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;
  const border = 0.115; // Perimeter frame thickness in UV space
  const diagHalfWidth = 0.056; // Diagonal cross-brace half-width

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const inTop = v < border;
      const inBottom = v > 1 - border;
      const inLeft = u < border;
      const inRight = u > 1 - border;
      const isHorizontalFrame = inTop || inBottom;
      const isVerticalFrame = (inLeft || inRight) && !isHorizontalFrame;
      const isFrame = isHorizontalFrame || isVerticalFrame;

      // Distance from diagonal brace line (bottom-left to top-right: u + v = 1)
      const diagDist = Math.abs(u + v - 1) * 0.70710678;
      const isDiag = !isFrame && diagDist < diagHalfWidth;

      // Choose wood grain direction aligned with each timber piece
      let gu = u;
      let gv = v;
      if (isVerticalFrame) {
        gu = v * 0.35;
        gv = u * 4.5;
      } else if (isDiag) {
        const along = (u - v) * 0.5 + 0.5;
        const across = (u + v) * 0.5;
        gu = along * 0.45;
        gv = across * 4.8;
      } else {
        gu = u * 0.4;
        gv = v * 5.2;
      }

      const gn = sampleFbm(grain, gu % 1, gv % 1);
      const fiber = Math.sin((gv * 14 + gn * 2.2) * Math.PI * 2) * 0.5 + 0.5;
      const dirt = sampleFbm(grime, u, v);
      const micro = (rng() - 0.5) * 6;

      let r = 150;
      let g = 109;
      let b = 64;
      let bump = 128;
      let rough = 212;

      if (isFrame) {
        // Outer structural frame beams (slightly lighter/warmer and raised)
        const edgeDist = Math.min(u, 1 - u, v, 1 - v);
        const outerBevel = smoothstep(0.0, 0.012, edgeDist);
        const innerDist = Math.min(
          Math.abs(u - border),
          Math.abs(1 - border - u),
          Math.abs(v - border),
          Math.abs(1 - border - v)
        );
        const innerBevel = smoothstep(0.0, 0.012, innerDist);
        const jointSeam =
          isHorizontalFrame && (Math.abs(u - border) < 0.004 || Math.abs(1 - border - u) < 0.004)
            ? 0.72
            : 1.0;

        const shade = (fiber - 0.5) * 20 + (gn - 0.5) * 18;
        r = (162 + shade) * jointSeam;
        g = (119 + shade * 0.85) * jointSeam;
        b = (71 + shade * 0.65) * jointSeam;

        bump = (195 + (fiber - 0.5) * 26) * (0.7 + 0.3 * outerBevel * innerBevel) * jointSeam;
        rough = 198 + (1 - fiber) * 24;
      } else if (isDiag) {
        // Diagonal timber cross-brace
        const bevel = smoothstep(diagHalfWidth, diagHalfWidth - 0.01, diagDist);
        const shade = (fiber - 0.5) * 22 + (gn - 0.5) * 16;
        r = 154 + shade;
        g = 112 + shade * 0.85;
        b = 66 + shade * 0.65;
        bump = 176 + bevel * 30 + (fiber - 0.5) * 22;
        rough = 202 + (1 - fiber) * 22;
      } else {
        // Recessed horizontal infill planks
        const innerV = (v - border) / (1 - 2 * border);
        const pf = innerV * plankCount;
        const pIdx = Math.min(plankCount - 1, Math.floor(pf));
        const pLocal = pf - pIdx;
        const groove = smoothstep(0.0, 0.05, pLocal) * smoothstep(0.0, 0.05, 1 - pLocal);

        // Contact AO shadow cast by raised frame & diagonal brace onto recessed planks
        const frameDist = Math.min(u - border, 1 - border - u, v - border, 1 - border - v);
        const frameShadow = 0.66 + 0.34 * smoothstep(0.0, 0.035, frameDist);
        const diagShadow = 0.72 + 0.28 * smoothstep(diagHalfWidth, diagHalfWidth + 0.025, diagDist);
        const ao = frameShadow * diagShadow;

        const tone = plankTone[pIdx];
        const shade = (fiber - 0.5) * 22 + (gn - 0.5) * 16 + tone;
        r = (138 + shade) * groove * ao;
        g = (99 + shade * 0.85) * groove * ao;
        b = (58 + shade * 0.65) * groove * ao;

        bump = (72 + 64 * groove + (fiber - 0.5) * 22) * ao;
        rough = 216 + (1 - groove) * 28 + (1 - fiber) * 16;
      }

      // Subtle desert dust weathering across entire crate
      const dustAmt = smoothstep(0.45, 0.85, dirt) * 0.16;
      r = lerp(r, 186, dustAmt) + micro;
      g = lerp(g, 162, dustAmt) + micro * 0.9;
      b = lerp(b, 124, dustAmt) + micro * 0.7;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Metallic nail heads along perimeter frame & diagonal brace ends
  const nailPts: Array<[number, number]> = [
    [0.055, 0.055],
    [0.088, 0.055],
    [0.945, 0.055],
    [0.912, 0.055],
    [0.055, 0.945],
    [0.088, 0.945],
    [0.945, 0.945],
    [0.912, 0.945],
    [0.5, 0.058],
    [0.5, 0.942],
    [0.058, 0.5],
    [0.942, 0.5],
    [0.165, 0.835],
    [0.835, 0.165],
  ];

  const nailRadius = Math.max(2.5, size * 0.0085);
  for (const [nu, nv] of nailPts) {
    const nx = nu * size;
    const ny = nv * size;

    triple.albedoCtx.fillStyle = '#332d28';
    triple.albedoCtx.beginPath();
    triple.albedoCtx.arc(nx, ny, nailRadius, 0, Math.PI * 2);
    triple.albedoCtx.fill();

    triple.albedoCtx.fillStyle = '#625a52';
    triple.albedoCtx.beginPath();
    triple.albedoCtx.arc(nx - 0.8, ny - 0.8, nailRadius * 0.5, 0, Math.PI * 2);
    triple.albedoCtx.fill();

    triple.bumpCtx.fillStyle = '#f2f2f2';
    triple.bumpCtx.beginPath();
    triple.bumpCtx.arc(nx, ny, nailRadius * 1.1, 0, Math.PI * 2);
    triple.bumpCtx.fill();

    triple.roughCtx.fillStyle = 'rgb(96, 96, 96)';
    triple.roughCtx.beginPath();
    triple.roughCtx.arc(nx, ny, nailRadius * 1.1, 0, Math.PI * 2);
    triple.roughCtx.fill();
  }

  // Subtle faded military crate stencil in upper-left inner corner
  triple.albedoCtx.save();
  triple.albedoCtx.fillStyle = 'rgba(34, 26, 18, 0.42)';
  triple.albedoCtx.font = `bold ${Math.round(size * 0.062)}px monospace`;
  triple.albedoCtx.fillText('A-04', size * 0.16, size * 0.245);
  triple.albedoCtx.font = `bold ${Math.round(size * 0.044)}px monospace`;
  triple.albedoCtx.fillText('↑↑ ORD', size * 0.16, size * 0.305);
  triple.albedoCtx.restore();
}

// ============================================================================
// 6. METAL DOOR (Corrugated steel, rivets, rust streaks & scratches)
// ============================================================================
function paintMetalDoor(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const rustNoise = createFbmSampler(seed + 31, [4, 8, 16, 32]);
  const wearNoise = createFbmSampler(seed + 59, [8, 16, 32]);

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;
  const frameW = 0.068;
  const midBarHalf = 0.032;
  const ribCount = 16;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const isTopBottomFrame = v < frameW || v > 1 - frameW;
    const isMidBar = Math.abs(v - 0.5) < midBarHalf;

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const isSideFrame = u < frameW || u > 1 - frameW;
      const isFrame = isTopBottomFrame || isSideFrame || isMidBar;

      const rn = sampleFbm(rustNoise, u, v);
      const wn = sampleFbm(wearNoise, u, v);
      const micro = (rng() - 0.5) * 6;

      // Vertical trapezoidal-ish corrugation ribs
      const ribWave = Math.sin(u * ribCount * Math.PI * 2);
      const ribShape = clamp01(ribWave * 0.65 + 0.5);

      // Rust concentrates near bottom edge, frame joints, and weathered blotches
      const bottomRust = smoothstep(0.72, 0.98, v) * 0.48;
      const frameSeamDist = Math.min(
        Math.abs(u - frameW),
        Math.abs(1 - frameW - u),
        Math.abs(v - frameW),
        Math.abs(1 - frameW - v),
        Math.abs(v - 0.5)
      );
      const seamRust = smoothstep(0.035, 0.0, frameSeamDist) * 0.22;
      const rustMask = smoothstep(0.56, 0.72, rn + bottomRust + seamRust);

      // Base painted blue-slate steel
      let steelR = (isFrame ? 52 : 62 + (ribShape - 0.5) * 20) + (wn - 0.5) * 16 + micro;
      let steelG = (isFrame ? 74 : 88 + (ribShape - 0.5) * 24) + (wn - 0.5) * 18 + micro;
      let steelB = (isFrame ? 92 : 108 + (ribShape - 0.5) * 26) + (wn - 0.5) * 20 + micro;

      // Rust coloration
      const rustR = 128 + (wn - 0.5) * 32;
      const rustG = 66 + (wn - 0.5) * 20;
      const rustB = 36 + (wn - 0.5) * 14;

      const r = lerp(steelR, rustR, rustMask);
      const g = lerp(steelG, rustG, rustMask);
      const b = lerp(steelB, rustB, rustMask);

      const frameBump = isFrame ? 196 : 64 + ribShape * 124;
      const bump = frameBump + (wn - 0.5) * 18 - rustMask * 16;

      const baseRough = isFrame ? 124 : 118 + (1 - ribShape) * 28 + (wn - 0.5) * 24;
      const rough = lerp(baseRough, 226 + (wn - 0.5) * 22, rustMask);

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Metallic scratches exposing bare bright steel
  for (let i = 0; i < 24; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const len = 18 + rng() * 58;
    const ang = (rng() - 0.5) * 0.5 + (rng() > 0.5 ? Math.PI * 0.5 : 0);
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;

    triple.albedoCtx.strokeStyle = 'rgba(154, 162, 168, 0.42)';
    triple.albedoCtx.lineWidth = 1.0 + rng() * 0.8;
    triple.albedoCtx.beginPath();
    triple.albedoCtx.moveTo(sx, sy);
    triple.albedoCtx.lineTo(ex, ey);
    triple.albedoCtx.stroke();

    triple.roughCtx.strokeStyle = 'rgba(72, 72, 72, 0.78)';
    triple.roughCtx.lineWidth = 1.5;
    triple.roughCtx.beginPath();
    triple.roughCtx.moveTo(sx, sy);
    triple.roughCtx.lineTo(ex, ey);
    triple.roughCtx.stroke();
  }

  // Steel rivets along outer frame and middle reinforcement bar + subtle downward rust streaks
  const rivetRadius = Math.max(2.6, size * 0.008);
  const drawRivet = (ru: number, rv: number) => {
    const rx = ru * size;
    const ry = rv * size;

    // Subtle downward rust drip under some rivets
    if (rng() > 0.42) {
      const dripLen = (0.03 + rng() * 0.08) * size;
      const grad = triple.albedoCtx.createLinearGradient(rx, ry, rx, ry + dripLen);
      grad.addColorStop(0, 'rgba(116, 58, 30, 0.55)');
      grad.addColorStop(1, 'rgba(116, 58, 30, 0)');
      triple.albedoCtx.fillStyle = grad;
      triple.albedoCtx.fillRect(rx - rivetRadius * 0.7, ry, rivetRadius * 1.4, dripLen);
    }

    triple.albedoCtx.fillStyle = '#25323d';
    triple.albedoCtx.beginPath();
    triple.albedoCtx.arc(rx, ry, rivetRadius * 1.15, 0, Math.PI * 2);
    triple.albedoCtx.fill();

    triple.albedoCtx.fillStyle = '#798b99';
    triple.albedoCtx.beginPath();
    triple.albedoCtx.arc(rx - 0.8, ry - 0.8, rivetRadius * 0.65, 0, Math.PI * 2);
    triple.albedoCtx.fill();

    triple.bumpCtx.fillStyle = '#ffffff';
    triple.bumpCtx.beginPath();
    triple.bumpCtx.arc(rx, ry, rivetRadius * 1.15, 0, Math.PI * 2);
    triple.bumpCtx.fill();

    triple.roughCtx.fillStyle = 'rgb(80, 80, 80)';
    triple.roughCtx.beginPath();
    triple.roughCtx.arc(rx, ry, rivetRadius * 1.15, 0, Math.PI * 2);
    triple.roughCtx.fill();
  };

  for (let i = 0; i <= 8; i++) {
    const t = 0.035 + (i / 8) * 0.93;
    drawRivet(t, 0.034);
    drawRivet(t, 0.966);
    drawRivet(t, 0.5);
  }
  for (let i = 1; i < 8; i++) {
    const t = 0.035 + (i / 8) * 0.93;
    if (Math.abs(t - 0.5) < 0.05) continue;
    drawRivet(0.034, t);
    drawRivet(0.966, t);
  }
}

// ============================================================================
// 7. CAR METAL (Weathered/rusted painted sheet metal for vehicles & barrels)
// ============================================================================
function paintCarMetal(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const paintFade = createFbmSampler(seed + 17, [4, 8, 16]);
  const rustMap = createFbmSampler(seed + 43, [8, 16, 32, 64]);
  const dustMap = createFbmSampler(seed + 79, [4, 8, 16]);

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const panelSeamV = smoothstep(0.0, 0.008, Math.abs(v - 0.5));

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const fade = sampleFbm(paintFade, u, v);
      const rm = sampleFbm(rustMap, u, v);
      const dm = sampleFbm(dustMap, u, v);
      const micro = (rng() - 0.5) * 6;

      // Sun-baked oxidized teal/slate vehicle paint
      const paintR = 76 + (fade - 0.5) * 28 + micro;
      const paintG = 104 + (fade - 0.5) * 28 + micro;
      const paintB = 112 + (fade - 0.5) * 26 + micro;

      // Rust blisters & peeled paint edges
      const rustEdge = smoothstep(0.57, 0.62, rm) * (1 - smoothstep(0.62, 0.68, rm));
      const rustFactor = smoothstep(0.60, 0.72, rm + smoothstep(0.75, 1.0, v) * 0.14);

      const rustR = 132 + (fade - 0.5) * 30;
      const rustG = 66 + (fade - 0.5) * 18;
      const rustB = 34 + (fade - 0.5) * 12;

      let r = lerp(paintR, rustR, rustFactor) - rustEdge * 22;
      let g = lerp(paintG, rustG, rustFactor) - rustEdge * 20;
      let b = lerp(paintB, rustB, rustFactor) - rustEdge * 18;

      // Desert dust coating along lower panels
      const dustFactor = smoothstep(0.55, 0.96, v) * smoothstep(0.3, 0.75, dm) * 0.42;
      r = lerp(r, 184, dustFactor) * (0.55 + 0.45 * panelSeamV);
      g = lerp(g, 160, dustFactor) * (0.55 + 0.45 * panelSeamV);
      b = lerp(b, 124, dustFactor) * (0.55 + 0.45 * panelSeamV);

      const bump =
        (146 - rustFactor * 26 + rustEdge * 22 + (rm - 0.5) * 18) * (0.45 + 0.55 * panelSeamV);
      const rough = lerp(102 + fade * 38, 224 + (rm - 0.5) * 20, rustFactor) + dustFactor * 55;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);

  // Metallic battle/sand scratches
  for (let i = 0; i < 18; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const len = 14 + rng() * 44;
    const ang = (rng() - 0.5) * 0.4;
    triple.albedoCtx.strokeStyle = 'rgba(168, 174, 178, 0.45)';
    triple.albedoCtx.lineWidth = 1.1;
    triple.albedoCtx.beginPath();
    triple.albedoCtx.moveTo(sx, sy);
    triple.albedoCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    triple.albedoCtx.stroke();

    triple.roughCtx.strokeStyle = 'rgba(66, 66, 66, 0.8)';
    triple.roughCtx.lineWidth = 1.5;
    triple.roughCtx.beginPath();
    triple.roughCtx.moveTo(sx, sy);
    triple.roughCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    triple.roughCtx.stroke();
  }
}

// ============================================================================
// 8. SITE ACCENT (Dusty concrete marked with worn crimson bombsite paint)
// ============================================================================
function paintSiteAccent(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const concreteNoise = createFbmSampler(seed + 13, [8, 16, 32, 64]);
  const peelMask = createFbmSampler(seed + 41, [8, 16, 32]);

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const edgeWear = smoothstep(0.0, 0.14, v) * smoothstep(0.0, 0.14, 1 - v);

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const cn = sampleFbm(concreteNoise, u, v);
      const pm = sampleFbm(peelMask, u, v);
      const micro = (rng() - 0.5) * 9;

      // Underlying concrete
      const concR = 166 + (cn - 0.5) * 26 + micro;
      const concG = 158 + (cn - 0.5) * 24 + micro;
      const concB = 142 + (cn - 0.5) * 20 + micro;

      // Chipped red bombsite paint coverage
      const paintCover = smoothstep(0.30, 0.44, pm * 0.78 + edgeWear * 0.36);

      const paintR = 188 + (cn - 0.5) * 22 + micro * 0.8;
      const paintG = 56 + (cn - 0.5) * 14 + micro * 0.6;
      const paintB = 40 + (cn - 0.5) * 12 + micro * 0.5;

      const r = lerp(concR, paintR, paintCover);
      const g = lerp(concG, paintG, paintCover);
      const b = lerp(concB, paintB, paintCover);

      const bump = 122 + (cn - 0.5) * 40 + paintCover * 24;
      const rough = lerp(230, 192, paintCover) + (cn - 0.5) * 18;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);
}

// ============================================================================
// 9. WEAPON WOOD (Warm AK-47 laminated walnut grain with satin varnish)
// ============================================================================
function paintWeaponWood(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const warp = createFbmSampler(seed + 19, [4, 8, 16]);
  const pores = createFbmSampler(seed + 53, [16, 64]);

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const w = sampleFbm(warp, u, v);
      const p = sampleFbm(pores, (u * 0.5) % 1, (v * 4) % 1);
      const micro = (rng() - 0.5) * 4;

      // Flowing cathedral walnut/laminate rings
      const ringPhase = (v * 11 + w * 2.4) * Math.PI * 2;
      const ring = Math.pow(Math.sin(ringPhase) * 0.5 + 0.5, 0.75);

      const r = lerp(74, 146, ring) + (p - 0.5) * 16 + micro;
      const g = lerp(34, 78, ring) + (p - 0.5) * 11 + micro * 0.8;
      const b = lerp(14, 36, ring) + (p - 0.5) * 7 + micro * 0.6;

      const bump = 112 + ring * 26 + (p - 0.5) * 28;
      // Satin oil-rubbed lacquer: smoother on high rings, slightly rougher in dark pores
      const rough = lerp(158, 110, ring) + (1 - p) * 18;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);
}

// ============================================================================
// 10. WEAPON METAL (Brushed blued gunmetal steel)
// ============================================================================
function paintWeaponMetal(triple: CanvasTriple, size: number, seed: number): void {
  const rng = createSeededRng(seed);
  const oil = createFbmSampler(seed + 29, [4, 8, 16]);
  const brush = createPeriodicNoiseGrid(seed + 67, 64);

  // Precompute horizontal brushed streak intensity per row for crisp machined steel look
  const rowStreak = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    rowStreak[y] = (rng() - 0.5) * 12;
  }

  const albedoImg = triple.albedoCtx.createImageData(size, size);
  const bumpImg = triple.bumpCtx.createImageData(size, size);
  const roughImg = triple.roughCtx.createImageData(size, size);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const rs = rowStreak[y];
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = (y * size + x) * 4;

      const o = sampleFbm(oil, u, v);
      // Anisotropic horizontal brushed micro-grain
      const br = samplePeriodicNoise(brush, (u * 0.25) % 1, (v * 3.0) % 1);
      const micro = (rng() - 0.5) * 4;

      const val = 54 + (o - 0.5) * 16 + (br - 0.5) * 14 + rs * 0.45 + micro;
      // Slight cool blued-steel tint
      const r = val * 0.94;
      const g = val * 0.99;
      const b = val * 1.08;

      const bump = 128 + (br - 0.5) * 32 + rs * 0.9;
      const rough = 94 + (o - 0.5) * 34 + (1 - br) * 20;

      setRgbPixel(aData, idx, r, g, b);
      setGrayPixel(bData, idx, bump);
      setGrayPixel(rData, idx, rough);
    }
  }

  triple.albedoCtx.putImageData(albedoImg, 0, 0);
  triple.bumpCtx.putImageData(bumpImg, 0, 0);
  triple.roughCtx.putImageData(roughImg, 0, 0);
}

const PAINTERS: Record<
  PbrMaterialKey,
  (triple: CanvasTriple, size: number, seed: number) => void
> = {
  sandFloor: paintSandFloor,
  sandstoneWall: paintSandstoneWall,
  sandstoneTrim: paintSandstoneTrim,
  concrete: paintConcrete,
  woodCrate: paintWoodCrate,
  metalDoor: paintMetalDoor,
  carMetal: paintCarMetal,
  siteAccent: paintSiteAccent,
  weaponWood: paintWeaponWood,
  weaponMetal: paintWeaponMetal,
};

function getDefaultRepeat(key: PbrMaterialKey): readonly [number, number] {
  if (key === 'weaponWood' || key === 'weaponMetal') {
    return WEAPON_PBR_DEFAULTS[key].repeat;
  }
  return DUST2_PBR_DEFAULTS[key].repeat;
}

/**
 * Generates a deterministic 512x512 procedural PBR texture set (`map`, `bumpMap`, `roughnessMap`)
 * configured with SRGBColorSpace for albedo, NoColorSpace for data maps, RepeatWrapping,
 * anisotropy 4, and clean `dispose()`.
 */
export function createPbrTextureSet(
  key: PbrMaterialKey,
  options?: PbrTextureOptions
): PbrTextureSet {
  const size = options?.size ?? PBR_TEXTURE_SIZE;
  const repeat = options?.repeat ?? getDefaultRepeat(key);
  const seed = options?.seed ?? MATERIAL_SEEDS[key];

  const triple = createCanvasTriple(size);
  PAINTERS[key](triple, size, seed);

  const map = configureTexture(triple.albedoCanvas, THREE.SRGBColorSpace, repeat);
  const bumpMap = configureTexture(triple.bumpCanvas, THREE.NoColorSpace, repeat);
  const roughnessMap = configureTexture(triple.roughCanvas, THREE.NoColorSpace, repeat);

  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates all 8 Dust 2 map PBR texture sets with a single unified `dispose()`.
 */
export function createDust2PbrBundle(): Dust2PbrBundle {
  const sets = {} as Record<Dust2MaterialKey, PbrTextureSet>;
  for (const key of DUST2_MATERIAL_KEYS) {
    sets[key] = createPbrTextureSet(key);
  }
  return {
    sets,
    dispose: () => {
      for (const key of DUST2_MATERIAL_KEYS) {
        sets[key].dispose();
      }
    },
  };
}

/**
 * Generates reusable weapon PBR texture sets (`weaponWood`, `weaponMetal`) for Bloque 4.
 */
export function createWeaponPbrBundle(): WeaponPbrBundle {
  const sets = {} as Record<WeaponMaterialKey, PbrTextureSet>;
  for (const key of WEAPON_MATERIAL_KEYS) {
    sets[key] = createPbrTextureSet(key);
  }
  return {
    sets,
    dispose: () => {
      for (const key of WEAPON_MATERIAL_KEYS) {
        sets[key].dispose();
      }
    },
  };
}

/**
 * Generates a weathered spray-paint / stencil wall graffiti texture with transparent background
 * for Dust 2 callout signs (e.g. `"A →"`, `"← B"`, `"SITE A"`, `"SITE B"`).
 */
export function createGraffitiTexture(
  text: string,
  options?: GraffitiOptions
): THREE.CanvasTexture {
  const width = options?.width ?? 512;
  const height = options?.height ?? 256;
  const color = options?.color ?? '#b82d1f';
  const seed = options?.seed ?? hashStringToSeed(`graffiti:${text}`);
  const rng = createSeededRng(seed);

  const { canvas, ctx } = createCanvas2d(width, height);
  ctx.clearRect(0, 0, width, height);

  const fontSize = Math.round(height * (text.length <= 4 ? 0.56 : 0.42));
  const cx = width * 0.5;
  const cy = height * 0.52;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${fontSize}px Impact, "Arial Black", sans-serif`;

  // Subtle spray overspray halo
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = Math.round(height * 0.08);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.fillText(text, cx, cy);
  ctx.restore();

  // Main distressed stencil paint layer
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.88;
  ctx.fillText(text, cx, cy);
  ctx.restore();

  // Deterministic paint drips running down from glyph area
  const textWidth = Math.min(width * 0.82, ctx.measureText(text).width);
  const startX = cx - textWidth * 0.45;
  const dripCount = 5 + Math.floor(rng() * 4);
  ctx.fillStyle = color;
  for (let i = 0; i < dripCount; i++) {
    const dx = startX + rng() * textWidth * 0.9;
    const dy = cy + fontSize * (0.18 + rng() * 0.16);
    const dripLen = height * (0.08 + rng() * 0.22);
    const dripW = 2.2 + rng() * 2.8;
    ctx.globalAlpha = 0.52 + rng() * 0.28;
    ctx.fillRect(dx - dripW * 0.5, dy, dripW, dripLen);
    ctx.beginPath();
    ctx.arc(dx, dy + dripLen, dripW * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grit/erosion specks punched out so sandstone shows through the paint
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const speckCount = Math.round(420 * (width / 512));
  for (let i = 0; i < speckCount; i++) {
    const sx = rng() * width;
    const sy = rng() * height;
    const sr = 0.8 + rng() * 2.4;
    ctx.globalAlpha = 0.25 + rng() * 0.55;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = PBR_ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}
