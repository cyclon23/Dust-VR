import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DUST2_BLOCKS } from '@world/map/dust2Layout';
import {
  DUST2_MATERIAL_KEYS,
  PBR_ANISOTROPY,
  PBR_TEXTURE_SIZE,
  WEAPON_MATERIAL_KEYS,
  createDust2PbrBundle,
  createGraffitiTexture,
  createPbrTextureSet,
  createSeededRng,
  createWeaponPbrBundle,
} from './pbrTextures';

interface MockCanvas2dRecord {
  width: number;
  height: number;
  lastImageData: { data: Uint8ClampedArray; width: number; height: number } | null;
}

function installMockDocumentCanvas(): MockCanvas2dRecord[] {
  const created: MockCanvas2dRecord[] = [];
  const mockDoc = {
    createElement(tag: string) {
      if (tag !== 'canvas') {
        throw new Error(`Unexpected tag: ${tag}`);
      }
      const record: MockCanvas2dRecord = {
        width: 0,
        height: 0,
        lastImageData: null,
      };
      created.push(record);

      const ctx = {
        fillStyle: '#000000',
        strokeStyle: '#000000',
        lineWidth: 1,
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        font: '12px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        shadowColor: 'transparent',
        shadowBlur: 0,
        createImageData(w: number, h: number) {
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        },
        putImageData(img: { data: Uint8ClampedArray; width: number; height: number }) {
          record.lastImageData = img;
        },
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        fillText: vi.fn(),
        measureText: (text: string) => ({ width: text.length * 40 }),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
      };

      const canvas = {
        get width() {
          return record.width;
        },
        set width(v: number) {
          record.width = v;
        },
        get height() {
          return record.height;
        },
        set height(v: number) {
          record.height = v;
        },
        getContext(kind: string) {
          return kind === '2d' ? ctx : null;
        },
      };
      return canvas;
    },
  };

  vi.stubGlobal('document', mockDoc);
  return created;
}

describe('Procedural PBR texture generator', () => {
  let canvasRecords: MockCanvas2dRecord[];

  beforeEach(() => {
    canvasRecords = installMockDocumentCanvas();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('produces deterministic PRNG sequences for identical seeds', () => {
    const a = createSeededRng(123456);
    const b = createSeededRng(123456);
    for (let i = 0; i < 32; i++) {
      const va = a();
      const vb = b();
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
    }
  });

  it('generates all 8 Dust 2 PBR sets at 512x512 with proper color spaces, wrapping, anisotropy, and clean dispose', () => {
    const bundle = createDust2PbrBundle();

    expect(Object.keys(bundle.sets)).toHaveLength(DUST2_MATERIAL_KEYS.length);

    for (const key of DUST2_MATERIAL_KEYS) {
      const set = bundle.sets[key];
      expect(set.map.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(set.bumpMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(set.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);

      for (const tex of [set.map, set.bumpMap, set.roughnessMap]) {
        expect(tex.wrapS).toBe(THREE.RepeatWrapping);
        expect(tex.wrapT).toBe(THREE.RepeatWrapping);
        expect(tex.anisotropy).toBe(PBR_ANISOTROPY);
      }
    }

    // 8 materials x 3 maps = 24 canvases at 512x512
    expect(canvasRecords).toHaveLength(DUST2_MATERIAL_KEYS.length * 3);
    for (const rec of canvasRecords) {
      expect(rec.width).toBe(PBR_TEXTURE_SIZE);
      expect(rec.height).toBe(PBR_TEXTURE_SIZE);
      expect(rec.lastImageData).not.toBeNull();
    }

    const disposeSpy = vi.spyOn(bundle.sets.sandFloor.map, 'dispose');
    bundle.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it('generates identical pixel data across deterministic repeated calls', () => {
    const setA = createPbrTextureSet('sandstoneWall', { size: 64 });
    const firstAlbedo = canvasRecords[0].lastImageData?.data;
    const setB = createPbrTextureSet('sandstoneWall', { size: 64 });
    const secondAlbedo = canvasRecords[3].lastImageData?.data;

    expect(firstAlbedo).toBeDefined();
    expect(secondAlbedo).toBeDefined();
    expect(firstAlbedo).toEqual(secondAlbedo);

    setA.dispose();
    setB.dispose();
  });

  it('exports reusable weaponWood and weaponMetal PBR sets for Bloque 4', () => {
    const weapons = createWeaponPbrBundle();
    expect(Object.keys(weapons.sets)).toEqual(WEAPON_MATERIAL_KEYS);
    for (const key of WEAPON_MATERIAL_KEYS) {
      const set = weapons.sets[key];
      expect(set.map.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(set.bumpMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(set.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);
    }
    weapons.dispose();
  });

  it('creates weathered graffiti signage textures with SRGBColorSpace and ClampToEdgeWrapping', () => {
    for (const label of ['A →', '← B', 'SITE A', 'SITE B']) {
      const tex = createGraffitiTexture(label);
      expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(tex.wrapS).toBe(THREE.ClampToEdgeWrapping);
      expect(tex.wrapT).toBe(THREE.ClampToEdgeWrapping);
      expect(tex.anisotropy).toBe(PBR_ANISOTROPY);
      tex.dispose();
    }
  });

  it('keeps Dust2Map instanced shadow batches within the <= 12 draw-call Quest 3 budget', () => {
    const keys = new Set<string>();
    for (const block of DUST2_BLOCKS) {
      const casts =
        block.materialKey !== 'siteAccent' &&
        block.category !== 'floor' &&
        block.category !== 'ramp';
      keys.add(`${block.materialKey}:${casts ? 'cast' : 'recv'}`);
    }
    expect(keys.size).toBeLessThanOrEqual(12);
  });
});
