import { describe, expect, it } from 'vitest';
import {
  CT_SPAWN_SLOTS,
  DUST2_ZONES,
  T_SPAWN_SLOTS,
  getBombsiteAt,
  getSpawnSlot,
  getSurfaceAt,
  getZoneAt,
  isPointInAnyBombsite,
  isPointInZone,
} from './zones';
import {
  DUST2_BLOCKS,
  colliderBoxes,
  raycastBlocks,
  raycastWorldBoxes,
  wallColliderBoxes,
} from '@world/map/dust2Layout';

describe('Dust 2 zones and spawn layout', () => {
  it('defines all required zones for complete Dust 2 (A, B, Mid, Tunnels, Spawns)', () => {
    const ids = DUST2_ZONES.map((z) => z.id);
    expect(ids).toContain('BombsiteA');
    expect(ids).toContain('BombsiteB');
    expect(ids).toContain('TSpawn');
    expect(ids).toContain('CTSpawn');
    expect(ids).toContain('LongA');
    expect(ids).toContain('Pit');
    expect(ids).toContain('ShortA');
    expect(ids).toContain('Mid');
    expect(ids).toContain('CTMid');
    expect(ids).toContain('UpperTunnels');
    expect(ids).toContain('LowerTunnels');
  });

  it('places all 5 T spawn slots inside TSpawn and clear of walls/cover', () => {
    expect(T_SPAWN_SLOTS).toHaveLength(5);
    for (const slot of T_SPAWN_SLOTS) {
      expect(slot.team).toBe('T');
      expect(isPointInZone(slot.position, 'TSpawn')).toBe(true);
      expect(getZoneAt(slot.position)).toBe('TSpawn');

      // Check player chest/head at spawn does not intersect any solid wall/cover box
      for (const box of wallColliderBoxes) {
        const insideXZ =
          slot.position.x > box.min.x - 0.3 &&
          slot.position.x < box.max.x + 0.3 &&
          slot.position.z > box.min.z - 0.3 &&
          slot.position.z < box.max.z + 0.3;
        const insideY = slot.position.y + 0.5 < box.max.y && slot.position.y + 1.6 > box.min.y;
        expect(insideXZ && insideY).toBe(false);
      }
    }
  });

  it('places all 5 CT spawn slots inside CTSpawn and clear of walls/cover', () => {
    expect(CT_SPAWN_SLOTS).toHaveLength(5);
    for (const slot of CT_SPAWN_SLOTS) {
      expect(slot.team).toBe('CT');
      expect(isPointInZone(slot.position, 'CTSpawn')).toBe(true);
      expect(getZoneAt(slot.position)).toBe('CTSpawn');

      for (const box of wallColliderBoxes) {
        const insideXZ =
          slot.position.x > box.min.x - 0.3 &&
          slot.position.x < box.max.x + 0.3 &&
          slot.position.z > box.min.z - 0.3 &&
          slot.position.z < box.max.z + 0.3;
        const insideY = slot.position.y + 0.5 < box.max.y && slot.position.y + 1.6 > box.min.y;
        expect(insideXZ && insideY).toBe(false);
      }
    }
  });

  it('wraps spawn slot indices cleanly', () => {
    expect(getSpawnSlot('T', 0).id).toBe('t-spawn-0');
    expect(getSpawnSlot('T', 5).id).toBe('t-spawn-0');
    expect(getSpawnSlot('CT', 2).id).toBe('ct-spawn-2');
    expect(getSpawnSlot('CT', -1).id).toBe('ct-spawn-4');
  });

  it('identifies BombsiteA, LongA, Pit, ShortA, and out-of-bounds positions accurately', () => {
    // Default bomb position in Bombsite A (both ground ref and platform y = 0.9m)
    expect(isPointInZone({ x: 18, y: 0.9, z: -26 }, 'BombsiteA')).toBe(true);
    expect(isPointInZone({ x: 18, y: 0.1, z: -26 }, 'BombsiteA')).toBe(true);
    expect(getZoneAt({ x: 18, y: 0.9, z: -26 })).toBe('BombsiteA');

    // Long A corridor
    expect(getZoneAt({ x: 17, y: 0, z: -8 })).toBe('LongA');
    expect(isPointInZone({ x: 17, y: 0, z: -8 }, 'BombsiteA')).toBe(false);

    // Pit recessed area (takes priority over LongA)
    expect(getZoneAt({ x: 27, y: -1.2, z: 4 })).toBe('Pit');
    expect(isPointInZone({ x: 27, y: -1.2, z: 4 }, 'Pit')).toBe(true);

    // Short A catwalk
    expect(getZoneAt({ x: 5, y: 0.9, z: -21 })).toBe('ShortA');

    // Bombsite B, Upper/Lower Tunnels, Mid & CT Mid
    expect(isPointInZone({ x: -27.0, y: 0, z: -27.2 }, 'BombsiteB')).toBe(true);
    expect(getZoneAt({ x: -27.0, y: 0, z: -27.2 })).toBe('BombsiteB');
    expect(isPointInAnyBombsite({ x: 18, y: 0.9, z: -26 })).toBe(true);
    expect(isPointInAnyBombsite({ x: -27.0, y: 0, z: -27.2 })).toBe(true);
    expect(isPointInAnyBombsite({ x: -10.5, y: 0, z: -2 })).toBe(false);
    expect(getBombsiteAt({ x: 18, y: 0.9, z: -26 })).toBe('BombsiteA');
    expect(getBombsiteAt({ x: -27.0, y: 0, z: -27.2 })).toBe('BombsiteB');
    expect(getBombsiteAt({ x: -10.5, y: 0, z: -2 })).toBeNull();

    expect(getZoneAt({ x: -10.5, y: 0, z: 14 })).toBe('Mid'); // Suicide
    expect(getZoneAt({ x: -10.5, y: 0, z: -3 })).toBe('Mid');
    expect(getZoneAt({ x: -10.5, y: 0, z: -21 })).toBe('CTMid');
    expect(getZoneAt({ x: -29.0, y: 0.9, z: 0 })).toBe('UpperTunnels');
    expect(getZoneAt({ x: -20.0, y: 0, z: -6.8 })).toBe('LowerTunnels');

    // Far outside arena
    expect(getZoneAt({ x: 120, y: 0, z: 120 })).toBeNull();
  });

  it('resolves footstep surfaces accurately across sand, concrete, metal, and wood', () => {
    // T Spawn, Long A, Pit & Bombsite B sand
    expect(getSurfaceAt({ x: 0, y: 0, z: 21 })).toBe('sand');
    expect(getSurfaceAt({ x: 17, y: 0, z: -8 })).toBe('sand');
    expect(getSurfaceAt({ x: 27, y: -1.2, z: 4 })).toBe('sand');
    expect(getSurfaceAt({ x: -27.0, y: 0, z: -27.2 })).toBe('sand');

    // Concrete in Long Doors, Bombsite A platform, CT Spawn, Upper Tunnels & B Back Plat
    expect(getSurfaceAt({ x: 16.5, y: 0, z: 5.5 })).toBe('concrete');
    expect(getSurfaceAt({ x: 20, y: 0.9, z: -27 })).toBe('concrete');
    expect(getSurfaceAt({ x: -2, y: 0, z: -31 })).toBe('concrete');
    expect(getSurfaceAt({ x: -29.0, y: 0.9, z: 0 })).toBe('concrete');
    expect(getSurfaceAt({ x: -30.0, y: 0.9, z: -32.0 })).toBe('concrete');

    // Metal thresholds & atop Long Car / B Car hoods
    expect(getSurfaceAt({ x: 16.6, y: 0.02, z: 2.5 })).toBe('metal');
    expect(getSurfaceAt({ x: 23.8, y: 1.05, z: -8.8 })).toBe('metal');
    expect(getSurfaceAt({ x: -33.4, y: 1.05, z: -21.2 })).toBe('metal');

    // Wood atop Bombsite A default cover crate & Mid Xbox
    expect(getSurfaceAt({ x: 17.1, y: 1.95, z: -26.5 })).toBe('wood');
    expect(getSurfaceAt({ x: -3.0, y: 1.05, z: -8.5 })).toBe('wood');
  });

  it('exports colliderBoxes, raycastBlocks, crouch-height cover (~1.05m), and working raycastWorldBoxes', () => {
    expect(colliderBoxes.length).toBeGreaterThan(20);
    expect(raycastBlocks.length).toBeGreaterThan(20);

    // Verify crouch cover blocks exist at ~1.05m height
    const crouchCovers = DUST2_BLOCKS.filter(
      (b) => (b.category === 'cover' || b.category === 'crate') && Math.abs(b.size.y - 1.05) < 0.05
    );
    expect(crouchCovers.length).toBeGreaterThanOrEqual(6);

    // Raycast through open Long Doors gap (x = 16.6) toward Long A should NOT hit at z = 2.5
    const clearShot = raycastWorldBoxes(
      { x: 16.6, y: 1.5, z: 6.0 },
      { x: 0, y: 0, z: -1 },
      10.0
    );
    expect(clearShot).toBeNull();

    // Raycast directly at the left metal Long Door (x = 14.8, z = 2.45) should hit metal
    const doorShot = raycastWorldBoxes(
      { x: 14.8, y: 1.5, z: 6.0 },
      { x: 0, y: 0, z: -1 },
      10.0
    );
    expect(doorShot).not.toBeNull();
    expect(doorShot?.blockId).toBe('door-long-metal-left');
    expect(doorShot?.surface).toBe('metal');
    expect(doorShot?.distance).toBeCloseTo(3.47, 1);

    // Mid Doors iconic vertical sniper slit at x = -10.5 allows clean LOS from Suicide into CT Mid
    const midSlitShot = raycastWorldBoxes(
      { x: -10.5, y: 1.65, z: 14.0 },
      { x: 0, y: 0, z: -1 },
      40.0
    );
    expect(midSlitShot).toBeNull();

    // Adjacent Mid Doors metal leaves stop bullets at z = -13
    const midLeftDoorHit = raycastWorldBoxes(
      { x: -11.5, y: 1.65, z: -8.0 },
      { x: 0, y: 0, z: -1 },
      10.0
    );
    expect(midLeftDoorHit?.blockId).toBe('door-mid-metal-left');
    expect(midLeftDoorHit?.surface).toBe('metal');

    const midRightDoorHit = raycastWorldBoxes(
      { x: -9.6, y: 1.65, z: -8.0 },
      { x: 0, y: 0, z: -1 },
      10.0
    );
    expect(midRightDoorHit?.blockId).toBe('door-mid-metal-right');
    expect(midRightDoorHit?.surface).toBe('metal');

    // B Window: open above sill (y = 1.6) and solid at sill (y = 0.5)
    const bWindowClear = raycastWorldBoxes(
      { x: -14.0, y: 1.6, z: -28.4 },
      { x: -1, y: 0, z: 0 },
      6.0
    );
    expect(bWindowClear).toBeNull();

    const bWindowSillHit = raycastWorldBoxes(
      { x: -14.0, y: 0.5, z: -28.4 },
      { x: -1, y: 0, z: 0 },
      6.0
    );
    expect(bWindowSillHit?.blockId).toBe('wall-b-window-sill');
  });

  it('guarantees zero floor holes on a 1.0 m grid across complete Dust 2 (A, Mid, Tunnels & B)', () => {
    const walkableGroundBoxes = colliderBoxes.filter(
      (b) => b.category === 'floor' || b.category === 'ramp' || b.category === 'stairs'
    );
    const downDir = { x: 0, y: -1, z: 0 };
    const missingPoints: string[] = [];

    // 1. Check every playable zone (including Mid, Upper/Lower Tunnels, CT Mid & Bombsite B) every 1.0 m
    for (const zone of DUST2_ZONES) {
      for (let x = Math.ceil(zone.min.x); x <= Math.floor(zone.max.x); x += 1.0) {
        for (let z = Math.ceil(zone.min.z); z <= Math.floor(zone.max.z); z += 1.0) {
          const hit = raycastWorldBoxes({ x, y: 5, z }, downDir, 12, walkableGroundBoxes);
          if (!hit || hit.point.y < -1.3 || hit.point.y > 1.1) {
            missingPoints.push(`${zone.id}(${x},${z})`);
          }
        }
      }
    }

    // 2. Verify entire Dust 2 interior arena (x: -36..27, z: -34..27) on a 1.0 m grid
    for (let x = -36.0; x <= 27.0; x += 1.0) {
      for (let z = -34.0; z <= 27.0; z += 1.0) {
        const hit = raycastWorldBoxes({ x, y: 5, z }, downDir, 12, walkableGroundBoxes);
        if (!hit || hit.point.y < -1.3 || hit.point.y > 1.1) {
          missingPoints.push(`arena(${x},${z})`);
        }
      }
    }

    expect(missingPoints).toEqual([]);
  });
});
