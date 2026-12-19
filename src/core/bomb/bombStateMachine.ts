import type { BombState, Vec3 } from '@core/types';

export const BOMB_TIMER_SEC = 40.0;
export const BOMB_PLANT_DURATION_SEC = 3.2;
export const BOMB_DEFUSE_DURATION_SEC = 5.0;
export const BOMB_INTERACT_RADIUS_M = 2.0;
export const C4_ARM_CODE = '7355608';

export interface BombStepResult {
  state: BombState;
  stateChanged: boolean;
  shouldBeep: boolean;
  beepUrgency: number; // 0..1
  timeRemaining: number;
  plantProgress: number; // 0..1
  defuseProgress: number; // 0..1
}

export class BombStateMachine {
  private state: BombState = 'Idle';
  private timeRemaining = BOMB_TIMER_SEC;
  private plantProgress = 0;
  private defuseProgress = 0;
  private keypadDigitsEntered = 0;
  private beepAccumulator = 0;
  private position: Vec3 = { x: 18, y: 0.9, z: -26 };

  reset(): void {
    this.state = 'Idle';
    this.timeRemaining = BOMB_TIMER_SEC;
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.keypadDigitsEntered = 0;
    this.beepAccumulator = 0;
  }

  getState(): BombState {
    return this.state;
  }

  getTimeRemaining(): number {
    return this.timeRemaining;
  }

  getPlantProgress(): number {
    return this.plantProgress;
  }

  getDefuseProgress(): number {
    return this.defuseProgress;
  }

  getKeypadDigitsEntered(): number {
    return this.keypadDigitsEntered;
  }

  getPosition(): Readonly<Vec3> {
    return this.position;
  }

  /**
   * Advances planting via individual 3D keypad digit presses in VR (7 digits = armed).
   */
  pressKeypadDigit(plantPosition: Vec3): boolean {
    if (this.state !== 'Idle' && this.state !== 'Planting') return false;
    this.state = 'Planting';
    this.keypadDigitsEntered = Math.min(C4_ARM_CODE.length, this.keypadDigitsEntered + 1);
    this.plantProgress = this.keypadDigitsEntered / C4_ARM_CODE.length;
    if (this.keypadDigitsEntered >= C4_ARM_CODE.length) {
      this.armAt(plantPosition);
      return true;
    }
    return false;
  }

  /**
   * Immediately arms the bomb at the given world position (used by bot planter or completed plant).
   */
  armAt(plantPosition: Vec3): void {
    this.position.x = plantPosition.x;
    this.position.y = plantPosition.y;
    this.position.z = plantPosition.z;
    this.state = 'Armed';
    this.timeRemaining = BOMB_TIMER_SEC;
    this.plantProgress = 1;
    this.defuseProgress = 0;
    this.beepAccumulator = 0;
  }

  /**
   * Computes current beep interval in seconds (accelerates from 1.0s down to 0.12s).
   */
  static computeBeepInterval(timeRemaining: number): number {
    const ratio = Math.max(0, Math.min(1, timeRemaining / BOMB_TIMER_SEC));
    return 0.12 + 0.88 * Math.pow(ratio, 1.35);
  }

  step(
    dt: number,
    options: {
      isPlantingInput: boolean;
      inBombsite: boolean;
      plantPosition: Vec3;
      isDefusingInput: boolean;
      inDefuseRange: boolean;
    }
  ): BombStepResult {
    const prevState = this.state;
    let shouldBeep = false;
    let beepUrgency = 0;

    if (this.state === 'Idle' || this.state === 'Planting') {
      if (options.isPlantingInput && options.inBombsite) {
        this.state = 'Planting';
        this.plantProgress = Math.min(1, this.plantProgress + dt / BOMB_PLANT_DURATION_SEC);
        this.keypadDigitsEntered = Math.floor(this.plantProgress * C4_ARM_CODE.length);
        if (this.plantProgress >= 1) {
          this.armAt(options.plantPosition);
          shouldBeep = true;
          beepUrgency = 0.2;
        }
      } else if (!options.isPlantingInput && this.keypadDigitsEntered === 0) {
        this.state = 'Idle';
        this.plantProgress = 0;
      } else if (!options.inBombsite) {
        this.state = 'Idle';
        this.plantProgress = 0;
        this.keypadDigitsEntered = 0;
      }
    } else if (this.state === 'Armed') {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      beepUrgency = 1 - this.timeRemaining / BOMB_TIMER_SEC;

      const interval = BombStateMachine.computeBeepInterval(this.timeRemaining);
      this.beepAccumulator += dt;
      if (this.beepAccumulator >= interval) {
        this.beepAccumulator -= interval;
        shouldBeep = true;
      }

      if (options.isDefusingInput && options.inDefuseRange) {
        this.defuseProgress = Math.min(1, this.defuseProgress + dt / BOMB_DEFUSE_DURATION_SEC);
        if (this.defuseProgress >= 1) {
          this.state = 'Defused';
        }
      } else {
        this.defuseProgress = 0;
      }

      if (this.state === 'Armed' && this.timeRemaining <= 0) {
        this.state = 'Exploded';
      }
    }

    return {
      state: this.state,
      stateChanged: this.state !== prevState,
      shouldBeep,
      beepUrgency,
      timeRemaining: this.timeRemaining,
      plantProgress: this.plantProgress,
      defuseProgress: this.defuseProgress,
    };
  }
}
