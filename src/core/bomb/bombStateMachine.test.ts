import { describe, it, expect } from 'vitest';
import {
  BOMB_DEFUSE_DURATION_SEC,
  BOMB_PLANT_DURATION_SEC,
  BOMB_TIMER_SEC,
  BombStateMachine,
  C4_ARM_CODE,
} from './bombStateMachine';

const SITE_POS = { x: 18, y: 0.9, z: -26 };

describe('BombStateMachine', () => {
  it('requires being inside bombsite to plant and arms after plant duration', () => {
    const bomb = new BombStateMachine();

    // Outside bombsite -> stays Idle
    let res = bomb.step(1.0, {
      isPlantingInput: true,
      inBombsite: false,
      plantPosition: SITE_POS,
      isDefusingInput: false,
      inDefuseRange: false,
    });
    expect(res.state).toBe('Idle');

    // Inside bombsite -> Planting -> Armed
    res = bomb.step(BOMB_PLANT_DURATION_SEC * 0.5, {
      isPlantingInput: true,
      inBombsite: true,
      plantPosition: SITE_POS,
      isDefusingInput: false,
      inDefuseRange: false,
    });
    expect(res.state).toBe('Planting');
    expect(res.plantProgress).toBeCloseTo(0.5, 2);

    res = bomb.step(BOMB_PLANT_DURATION_SEC * 0.6, {
      isPlantingInput: true,
      inBombsite: true,
      plantPosition: SITE_POS,
      isDefusingInput: false,
      inDefuseRange: false,
    });
    expect(res.state).toBe('Armed');
    expect(res.timeRemaining).toBe(BOMB_TIMER_SEC);
  });

  it('arms via 7 keypad digit presses in VR', () => {
    const bomb = new BombStateMachine();
    for (let i = 0; i < C4_ARM_CODE.length - 1; i++) {
      expect(bomb.pressKeypadDigit(SITE_POS)).toBe(false);
      expect(bomb.getState()).toBe('Planting');
    }
    expect(bomb.pressKeypadDigit(SITE_POS)).toBe(true);
    expect(bomb.getState()).toBe('Armed');
  });

  it('accelerates beep frequency as timer approaches 0 and explodes at 0', () => {
    const bomb = new BombStateMachine();
    bomb.armAt(SITE_POS);

    const earlyInterval = BombStateMachine.computeBeepInterval(38);
    const lateInterval = BombStateMachine.computeBeepInterval(2);
    expect(lateInterval).toBeLessThan(earlyInterval);

    const res = bomb.step(BOMB_TIMER_SEC + 0.1, {
      isPlantingInput: false,
      inBombsite: true,
      plantPosition: SITE_POS,
      isDefusingInput: false,
      inDefuseRange: false,
    });
    expect(res.state).toBe('Exploded');
  });

  it('defuses when CT holds defuse in range for full duration', () => {
    const bomb = new BombStateMachine();
    bomb.armAt(SITE_POS);

    let res = bomb.step(BOMB_DEFUSE_DURATION_SEC * 0.5, {
      isPlantingInput: false,
      inBombsite: true,
      plantPosition: SITE_POS,
      isDefusingInput: true,
      inDefuseRange: true,
    });
    expect(res.state).toBe('Armed');
    expect(res.defuseProgress).toBeCloseTo(0.5, 2);

    res = bomb.step(BOMB_DEFUSE_DURATION_SEC * 0.6, {
      isPlantingInput: false,
      inBombsite: true,
      plantPosition: SITE_POS,
      isDefusingInput: true,
      inDefuseRange: true,
    });
    expect(res.state).toBe('Defused');
  });
});
