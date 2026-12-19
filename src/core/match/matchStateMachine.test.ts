import { describe, it, expect } from 'vitest';
import {
  FREEZE_TIME_SEC,
  LIVE_ROUND_SEC,
  MatchStateMachine,
  ROUND_END_SEC,
} from './matchStateMachine';

describe('MatchStateMachine', () => {
  it('transitions FreezeTime -> Live -> BombPlanted -> RoundEnd -> next FreezeTime', () => {
    const match = new MatchStateMachine();
    expect(match.getSnapshot().phase).toBe('FreezeTime');

    // Finish FreezeTime
    let out = match.step(FREEZE_TIME_SEC + 0.1, {
      bombState: 'Idle',
      bombTimeRemaining: 40,
      aliveT: 3,
      aliveCT: 3,
    });
    expect(out.snapshot.phase).toBe('Live');

    // Bomb planted
    out = match.step(1.0, {
      bombState: 'Armed',
      bombTimeRemaining: 39,
      aliveT: 3,
      aliveCT: 3,
    });
    expect(out.snapshot.phase).toBe('BombPlanted');

    // Bomb defused -> CT wins
    out = match.step(1.0, {
      bombState: 'Defused',
      bombTimeRemaining: 30,
      aliveT: 1,
      aliveCT: 2,
    });
    expect(out.snapshot.phase).toBe('RoundEnd');
    expect(out.snapshot.scoreCT).toBe(1);
    expect(out.snapshot.lastWinner).toBe('CT');

    // RoundEnd expires -> Round 2 FreezeTime
    out = match.step(ROUND_END_SEC + 0.1, {
      bombState: 'Defused',
      bombTimeRemaining: 0,
      aliveT: 1,
      aliveCT: 2,
    });
    expect(out.roundResetTriggered).toBe(true);
    expect(out.snapshot.roundNumber).toBe(2);
    expect(out.snapshot.phase).toBe('FreezeTime');
  });

  it('awards T round when all CTs are eliminated and CT when time expires', () => {
    const match = new MatchStateMachine();
    match.step(FREEZE_TIME_SEC + 0.1, {
      bombState: 'Idle',
      bombTimeRemaining: 40,
      aliveT: 3,
      aliveCT: 3,
    });

    let out = match.step(1.0, {
      bombState: 'Idle',
      bombTimeRemaining: 40,
      aliveT: 2,
      aliveCT: 0,
    });
    expect(out.snapshot.lastWinner).toBe('T');
    expect(out.snapshot.scoreT).toBe(1);

    // Next round -> expire timer
    match.skipToNextRound();
    match.step(FREEZE_TIME_SEC + 0.1, {
      bombState: 'Idle',
      bombTimeRemaining: 40,
      aliveT: 3,
      aliveCT: 3,
    });
    out = match.step(LIVE_ROUND_SEC + 1, {
      bombState: 'Idle',
      bombTimeRemaining: 40,
      aliveT: 1,
      aliveCT: 1,
    });
    expect(out.snapshot.lastWinner).toBe('CT');
    expect(out.snapshot.lastReason).toBe('Time Expired');
  });
});
