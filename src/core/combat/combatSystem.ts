import type { HitboxZone, Team, Vec3 } from '@core/types';

export interface CombatantVitals {
  id: string;
  team: Team;
  hp: number;
  armor: number;
  alive: boolean;
}

export interface DamageResult {
  applied: boolean;
  hpDamage: number;
  armorDamage: number;
  killed: boolean;
  remainingHp: number;
  remainingArmor: number;
}

export function createCombatantVitals(id: string, team: Team): CombatantVitals {
  return {
    id,
    team,
    hp: 100,
    armor: 100,
    alive: true,
  };
}

/**
 * Applies Counter-Strike-style damage with armor absorption and friendlyFire guard.
 * Note: `rawDamage` already includes the weapon's hitbox zone multiplier.
 */
export function applyDamage(
  victim: CombatantVitals,
  attackerTeam: Team,
  rawDamage: number,
  zone: HitboxZone,
  friendlyFire = false
): DamageResult {
  if (!victim.alive || rawDamage <= 0) {
    return {
      applied: false,
      hpDamage: 0,
      armorDamage: 0,
      killed: false,
      remainingHp: victim.hp,
      remainingArmor: victim.armor,
    };
  }

  if (!friendlyFire && victim.team === attackerTeam) {
    return {
      applied: false,
      hpDamage: 0,
      armorDamage: 0,
      killed: false,
      remainingHp: victim.hp,
      remainingArmor: victim.armor,
    };
  }

  // Legs bypass armor; torso absorbs 35%; helmet absorbs 20% of headshots
  let hpDamage = rawDamage;
  let armorDamage = 0;

  if (victim.armor > 0 && zone !== 'legs') {
    const absorptionRatio = zone === 'head' ? 0.2 : 0.35;
    const absorbed = Math.min(victim.armor, rawDamage * absorptionRatio);
    armorDamage = absorbed;
    hpDamage = Math.max(1, rawDamage - absorbed);
    victim.armor = Math.max(0, victim.armor - armorDamage);
  }

  victim.hp = Math.max(0, victim.hp - hpDamage);
  const killed = victim.hp <= 0;
  if (killed) {
    victim.alive = false;
  }

  return {
    applied: true,
    hpDamage,
    armorDamage,
    killed,
    remainingHp: victim.hp,
    remainingArmor: victim.armor,
  };
}

/**
 * Computes relative horizontal angle (radians, 0 = straight ahead, +PI/2 = right, -PI/2 = left)
 * from victim's forward yaw toward the attacker origin.
 */
export function computeDamageDirectionAngle(
  victimPos: Vec3,
  victimYawRad: number,
  attackerPos: Vec3
): number {
  const dx = attackerPos.x - victimPos.x;
  const dz = attackerPos.z - victimPos.z;
  // In Three.js right-handed coords, forward at yaw=0 is (0, 0, -1)
  const worldAngle = Math.atan2(dx, -dz);
  let rel = worldAngle - victimYawRad;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  return rel;
}
