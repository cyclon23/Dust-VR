import { describe, it, expect } from 'vitest';
import {
  applyDamage,
  computeDamageDirectionAngle,
  createCombatantVitals,
} from './combatSystem';

describe('combatSystem', () => {
  it('blocks friendly fire by default', () => {
    const victim = createCombatantVitals('p1', 'T');
    const res = applyDamage(victim, 'T', 50, 'torso', false);
    expect(res.applied).toBe(false);
    expect(victim.hp).toBe(100);
  });

  it('absorbs torso damage with armor and kills when HP reaches 0', () => {
    const victim = createCombatantVitals('ct1', 'CT');
    const hit1 = applyDamage(victim, 'T', 40, 'torso', false);
    expect(hit1.applied).toBe(true);
    expect(hit1.armorDamage).toBeCloseTo(14, 1);
    expect(hit1.hpDamage).toBeCloseTo(26, 1);
    expect(victim.alive).toBe(true);

    const headshot = applyDamage(victim, 'T', 144, 'head', false);
    expect(headshot.killed).toBe(true);
    expect(victim.alive).toBe(false);
    expect(victim.hp).toBe(0);
  });

  it('computes relative damage direction angle correctly', () => {
    // Facing -Z (yaw = 0), attacker directly to the right (+X) -> +PI/2
    const rightAngle = computeDamageDirectionAngle(
      { x: 0, y: 0, z: 0 },
      0,
      { x: 10, y: 0, z: 0 }
    );
    expect(rightAngle).toBeCloseTo(Math.PI / 2, 3);
  });
});
