import type { BombState, MatchPhase, Team } from '@core/types';

export const FREEZE_TIME_SEC = 4.0;
export const LIVE_ROUND_SEC = 115.0;
export const ROUND_END_SEC = 4.0;

export interface MatchSnapshot {
  phase: MatchPhase;
  roundNumber: number;
  scoreT: number;
  scoreCT: number;
  phaseTimeRemaining: number;
  lastWinner: Team | null;
  lastReason: string;
}

export interface MatchStepOutput {
  snapshot: MatchSnapshot;
  phaseChanged: boolean;
  roundResetTriggered: boolean;
}

export class MatchStateMachine {
  private phase: MatchPhase = 'FreezeTime';
  private roundNumber = 1;
  private scoreT = 0;
  private scoreCT = 0;
  private phaseTimeRemaining = FREEZE_TIME_SEC;
  private lastWinner: Team | null = null;
  private lastReason = '';

  getSnapshot(): MatchSnapshot {
    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      scoreT: this.scoreT,
      scoreCT: this.scoreCT,
      phaseTimeRemaining: this.phaseTimeRemaining,
      lastWinner: this.lastWinner,
      lastReason: this.lastReason,
    };
  }

  resetMatch(): MatchSnapshot {
    this.phase = 'FreezeTime';
    this.roundNumber = 1;
    this.scoreT = 0;
    this.scoreCT = 0;
    this.phaseTimeRemaining = FREEZE_TIME_SEC;
    this.lastWinner = null;
    this.lastReason = '';
    return this.getSnapshot();
  }

  /**
   * Immediately starts the next round (e.g., player presses skip round after dying).
   */
  skipToNextRound(): MatchStepOutput {
    if (this.phase !== 'RoundEnd') {
      this.roundNumber += 1;
    } else {
      this.roundNumber += 1;
    }
    this.phase = 'FreezeTime';
    this.phaseTimeRemaining = FREEZE_TIME_SEC;
    this.lastWinner = null;
    this.lastReason = '';
    return {
      snapshot: this.getSnapshot(),
      phaseChanged: true,
      roundResetTriggered: true,
    };
  }

  private endRound(winner: Team, reason: string): void {
    this.phase = 'RoundEnd';
    this.phaseTimeRemaining = ROUND_END_SEC;
    this.lastWinner = winner;
    this.lastReason = reason;
    if (winner === 'T') {
      this.scoreT += 1;
    } else {
      this.scoreCT += 1;
    }
  }

  step(
    dt: number,
    context: {
      bombState: BombState;
      bombTimeRemaining: number;
      aliveT: number;
      aliveCT: number;
    }
  ): MatchStepOutput {
    const prevPhase = this.phase;
    let roundResetTriggered = false;

    if (this.phase === 'FreezeTime') {
      this.phaseTimeRemaining = Math.max(0, this.phaseTimeRemaining - dt);
      if (this.phaseTimeRemaining <= 0) {
        this.phase = 'Live';
        this.phaseTimeRemaining = LIVE_ROUND_SEC;
      }
    } else if (this.phase === 'Live') {
      this.phaseTimeRemaining = Math.max(0, this.phaseTimeRemaining - dt);

      if (context.bombState === 'Armed') {
        this.phase = 'BombPlanted';
        this.phaseTimeRemaining = context.bombTimeRemaining;
      } else if (context.aliveCT <= 0) {
        this.endRound('T', 'All CTs Eliminated');
      } else if (context.aliveT <= 0) {
        this.endRound('CT', 'All Ts Eliminated');
      } else if (this.phaseTimeRemaining <= 0) {
        this.endRound('CT', 'Time Expired');
      }
    } else if (this.phase === 'BombPlanted') {
      this.phaseTimeRemaining = context.bombTimeRemaining;

      if (context.bombState === 'Exploded') {
        this.endRound('T', 'Bomb Exploded');
      } else if (context.bombState === 'Defused') {
        this.endRound('CT', 'Bomb Defused');
      } else if (context.aliveCT <= 0) {
        this.endRound('T', 'All CTs Eliminated');
      }
    } else if (this.phase === 'RoundEnd') {
      this.phaseTimeRemaining = Math.max(0, this.phaseTimeRemaining - dt);
      if (this.phaseTimeRemaining <= 0) {
        this.roundNumber += 1;
        this.phase = 'FreezeTime';
        this.phaseTimeRemaining = FREEZE_TIME_SEC;
        roundResetTriggered = true;
      }
    }

    return {
      snapshot: this.getSnapshot(),
      phaseChanged: this.phase !== prevPhase,
      roundResetTriggered,
    };
  }
}
