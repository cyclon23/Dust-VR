import { BombStateMachine } from '@core/bomb/bombStateMachine';
import {
  applyDamage,
  computeDamageDirectionAngle,
  createCombatantVitals,
  type CombatantVitals,
} from '@core/combat/combatSystem';
import { MatchStateMachine } from '@core/match/matchStateMachine';
import { gameEvents, liveFrameState } from '@core/runtimeStore';
import type { HitboxZone, Team, Vec3, WeaponId } from '@core/types';
import { isPointInZone } from '@world/zones/zones';

/**
 * Runtime coordinator bridging pure core state machines (Match, Bomb, Player Vitals)
 * with 3D entities (PlayerRig, BombEntity, Stage 4 BotManager) without React state.
 */
class MatchRuntime {
  readonly match = new MatchStateMachine();
  readonly bomb = new BombStateMachine();
  playerVitals: CombatantVitals = createCombatantVitals('player', 'T');

  // Updated each frame by BotManager (Stage 4); defaults to 0 bots when solo
  aliveBotsT = 0;
  aliveBotsCT = 0;
  botManagerActive = false;

  resetForNewRound(playerTeam: Team): void {
    this.bomb.reset();
    this.playerVitals = createCombatantVitals('player', playerTeam);

    liveFrameState.playerHp = this.playerVitals.hp;
    liveFrameState.playerArmor = this.playerVitals.armor;
    liveFrameState.playerAlive = true;
    liveFrameState.playerDamageFlash = 0;
    liveFrameState.bombState = 'Idle';
    liveFrameState.bombTimeRemaining = 40;
    liveFrameState.bombPlantProgress = 0;
    liveFrameState.bombDefuseProgress = 0;
  }

  /**
   * Called by Stage 4 bots when they shoot and hit the player.
   */
  damagePlayer(
    attackerId: string,
    attackerTeam: Team,
    weaponId: WeaponId,
    rawDamage: number,
    zone: HitboxZone,
    attackerOrigin: Vec3
  ): boolean {
    const res = applyDamage(this.playerVitals, attackerTeam, rawDamage, zone, false);
    if (!res.applied) return false;

    liveFrameState.playerHp = res.remainingHp;
    liveFrameState.playerArmor = res.remainingArmor;
    liveFrameState.playerAlive = !res.killed;
    liveFrameState.playerDamageFlash = Math.min(1, liveFrameState.playerDamageFlash + 0.65);
    liveFrameState.playerDamageAngle = computeDamageDirectionAngle(
      liveFrameState.playerHeadWorldPos,
      liveFrameState.playerRigYaw,
      attackerOrigin
    );

    gameEvents.emit('damage', {
      attackerId,
      attackerTeam,
      victimId: 'player',
      victimTeam: this.playerVitals.team,
      weaponId,
      zone,
      damage: res.hpDamage,
      origin: attackerOrigin,
      isKill: res.killed,
      isHeadshot: zone === 'head',
    });

    gameEvents.emit('playerDamaged', {
      damage: res.hpDamage,
      directionAngleRad: liveFrameState.playerDamageAngle,
      hpRemaining: res.remainingHp,
    });

    if (res.killed) {
      liveFrameState.lastBannerText = 'ELIMINADO — Pulsa N para siguiente ronda';
      liveFrameState.lastBannerTimer = 4.0;
      gameEvents.emit('playerDied', { killerId: attackerId });
    }

    return true;
  }

  /**
   * Called by Stage 4 T-bot bomb carrier upon reaching Bombsite A or Bombsite B.
   */
  botArmBomb(position: Vec3): void {
    if (this.bomb.getState() === 'Idle' || this.bomb.getState() === 'Planting') {
      this.bomb.armAt(position);
      const siteLabel = isPointInZone(position, 'BombsiteB') ? 'SITE B' : 'SITE A';
      liveFrameState.bombState = 'Armed';
      liveFrameState.bombPosition.x = position.x;
      liveFrameState.bombPosition.y = position.y;
      liveFrameState.bombPosition.z = position.z;
      liveFrameState.lastBannerText = `BOMB PLANTED AT ${siteLabel}!`;
      liveFrameState.lastBannerTimer = 3.0;
      gameEvents.emit('bombStateChanged', {
        state: 'Armed',
        position: { ...position },
        timeRemaining: this.bomb.getTimeRemaining(),
      });
      gameEvents.emit('radioCallout', {
        key: 'bomb_planted',
        text: 'Bomb has been planted!',
      });
    }
  }

  /**
   * Called by Stage 4 CT-bot upon completing defusal.
   */
  botDefuseBomb(): void {
    if (this.bomb.getState() === 'Armed') {
      const pos = this.bomb.getPosition();
      this.bomb.step(10, {
        isPlantingInput: false,
        inBombsite: true,
        plantPosition: pos,
        isDefusingInput: true,
        inDefuseRange: true,
      });
      liveFrameState.bombState = 'Defused';
      liveFrameState.lastBannerText = 'BOMB HAS BEEN DEFUSED!';
      liveFrameState.lastBannerTimer = 3.0;
      gameEvents.emit('bombStateChanged', {
        state: 'Defused',
        position: { ...pos },
        timeRemaining: 0,
      });
      gameEvents.emit('radioCallout', {
        key: 'bomb_defused',
        text: 'Bomb has been defused!',
      });
    }
  }

  getAliveCounts(): { aliveT: number; aliveCT: number } {
    const playerAliveT = this.playerVitals.alive && this.playerVitals.team === 'T' ? 1 : 0;
    const playerAliveCT = this.playerVitals.alive && this.playerVitals.team === 'CT' ? 1 : 0;

    if (!this.botManagerActive) {
      // Solo practice mode: keep opposing team count >= 1 so rounds don't end immediately
      return {
        aliveT: Math.max(playerAliveT, this.playerVitals.team === 'CT' ? 1 : playerAliveT),
        aliveCT: Math.max(playerAliveCT, this.playerVitals.team === 'T' ? 1 : playerAliveCT),
      };
    }

    return {
      aliveT: this.aliveBotsT + playerAliveT,
      aliveCT: this.aliveBotsCT + playerAliveCT,
    };
  }
}

export const matchRuntime = new MatchRuntime();
