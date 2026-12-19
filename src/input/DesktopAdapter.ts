import * as THREE from 'three';
import type { HolsterSlot, InputPoseState } from '@core/types';
import type { HapticPulse, InputAdapter } from './InputAdapter';

// Pre-allocated scratch math objects (zero allocations in poll)
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _headQuat = new THREE.Quaternion();
const _handOffsetRight = new THREE.Vector3();
const _handOffsetLeft = new THREE.Vector3();
const _prevRightPos = new THREE.Vector3();
const _prevLeftPos = new THREE.Vector3();

/**
 * Desktop 6DoF adapter:
 * - PointerLock mouse look -> synthetic head quaternion
 * - WASD -> moveAxis (Shift = stealth walk < 50% speed)
 * - Right-click -> physical Bodycam ADS (raises 3D weapon iron sights to eye level)
 * - Left-click -> right trigger
 * - Ctrl / C -> crouch
 * - Space -> jump
 * - R -> reload, L -> laser toggle, E -> interact (plant/defuse), H -> calibrate height, N -> skip round
 * - 1/2/3/4 -> holster quick-slot
 */
export class DesktopAdapter implements InputAdapter {
  readonly mode = 'desktop' as const;

  private targetEl: HTMLElement | null = null;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private leftMouseDown = false;
  private rightMouseDown = false;
  private autoAdsOnFire = true;
  private autoAdsHoldTimer = 0;
  private canAds = true;
  private adsBlend = 0;
  private crouchBlend = 0;
  private standingHeight = 1.72;
  private pointerLocked = false;

  // One-shot latches cleared after poll
  private pendingLaserToggle = false;
  private pendingReload = false;
  private pendingCalibrate = false;
  private pendingSkipRound = false;
  private pendingQuickSlot: HolsterSlot | null = null;

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (e.code === 'KeyL' && !e.repeat) this.pendingLaserToggle = true;
    if (e.code === 'KeyR' && !e.repeat) this.pendingReload = true;
    if (e.code === 'KeyH' && !e.repeat) this.pendingCalibrate = true;
    if (e.code === 'KeyN' && !e.repeat) this.pendingSkipRound = true;
    if (e.code === 'Digit1') this.pendingQuickSlot = 'primary';
    if (e.code === 'Digit2') this.pendingQuickSlot = 'secondary';
    if (e.code === 'Digit3') this.pendingQuickSlot = 'melee';
    if (e.code === 'Digit4') this.pendingQuickSlot = 'bomb';
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.pointerLocked) return;
    const sensitivity = THREE.MathUtils.lerp(0.0022, 0.0014, this.adsBlend);
    this.yaw -= e.movementX * sensitivity;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * sensitivity));
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.pointerLocked) return;
    if (e.button === 0) this.leftMouseDown = true;
    if (e.button === 2) this.rightMouseDown = true;
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.leftMouseDown = false;
    if (e.button === 2) this.rightMouseDown = false;
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onPointerLockChange = () => {
    this.pointerLocked =
      typeof document !== 'undefined' && document.pointerLockElement !== null;
    if (!this.pointerLocked) {
      this.leftMouseDown = false;
      this.rightMouseDown = false;
      this.autoAdsHoldTimer = 0;
    }
  };

  setStandingHeight(height: number): void {
    this.standingHeight = height;
  }

  setAutoAdsOnFire(enabled: boolean): void {
    this.autoAdsOnFire = enabled;
    if (!enabled) {
      this.autoAdsHoldTimer = 0;
    }
  }

  setCanAds(canAds: boolean): void {
    this.canAds = canAds;
    if (!canAds) {
      this.autoAdsHoldTimer = 0;
    }
  }

  getAdsBlend(): number {
    return this.adsBlend;
  }

  setLookAngles(yaw: number, pitch = 0): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  getYaw(): number {
    return this.yaw;
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  requestPointerLock(): void {
    if (this.targetEl && typeof this.targetEl.requestPointerLock === 'function') {
      try {
        const res = this.targetEl.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore pointer-lock rejections in restricted/embedded contexts
      }
    }
  }

  attach(element?: HTMLElement | null): void {
    this.targetEl = element ?? (typeof document !== 'undefined' ? document.body : null);
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  detach(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.keys.clear();
  }

  poll(dt: number, out: InputPoseState): void {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    out.mode = 'desktop';

    const crouchPressed = this.keys.has('ControlLeft') || this.keys.has('KeyC');
    const stealthPressed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Smooth crouch height interpolation for synthetic head pose
    const targetCrouch = crouchPressed ? 1 : 0;
    this.crouchBlend += (targetCrouch - this.crouchBlend) * Math.min(1, safeDt * 12);
    const eyeY = this.standingHeight - this.crouchBlend * 0.62;

    // Movement axes (Shift limits magnitude to 0.42 -> stealth walk < 0.5)
    let moveX = 0;
    let moveY = 0;
    if (this.keys.has('KeyD')) moveX += 1;
    if (this.keys.has('KeyA')) moveX -= 1;
    if (this.keys.has('KeyW')) moveY += 1;
    if (this.keys.has('KeyS')) moveY -= 1;

    const len = Math.hypot(moveX, moveY);
    if (len > 0.001) {
      const scale = stealthPressed ? 0.42 : 1.0;
      moveX = (moveX / len) * scale;
      moveY = (moveY / len) * scale;
    }

    out.moveAxis.x = moveX;
    out.moveAxis.y = moveY;
    out.turnAxis = 0;

    // Head pose (local to XR origin)
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _headQuat.setFromEuler(_euler);

    out.head.position.x = 0;
    out.head.position.y = eyeY;
    out.head.position.z = 0;
    out.head.quaternion.x = _headQuat.x;
    out.head.quaternion.y = _headQuat.y;
    out.head.quaternion.z = _headQuat.z;
    out.head.quaternion.w = _headQuat.w;
    out.head.linearVelocity.x = 0;
    out.head.linearVelocity.y = 0;
    out.head.linearVelocity.z = 0;

    // Smooth Bodycam ADS blend: right-click OR Auto-ADS on fire (with 0.45s release cooldown)
    if (this.autoAdsOnFire && this.canAds) {
      if (this.leftMouseDown) {
        this.autoAdsHoldTimer = 0.45;
      } else if (this.autoAdsHoldTimer > 0) {
        this.autoAdsHoldTimer = Math.max(0, this.autoAdsHoldTimer - safeDt);
      }
    } else {
      this.autoAdsHoldTimer = 0;
    }

    const adsEngaged =
      this.canAds &&
      (this.rightMouseDown ||
        (this.autoAdsOnFire && (this.leftMouseDown || this.autoAdsHoldTimer > 0)));
    const targetAds = adsEngaged ? 1 : 0;
    const adsRate = targetAds > this.adsBlend ? 18 : 11;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, safeDt * adsRate);
    if (this.adsBlend < 0.001 && targetAds === 0) {
      this.adsBlend = 0;
    }

    // Right hand (dominant) synthetic 6DoF pose relative to head
    _prevRightPos.set(
      out.rightHand.pose.position.x,
      out.rightHand.pose.position.y,
      out.rightHand.pose.position.z
    );
    _prevLeftPos.set(
      out.leftHand.pose.position.x,
      out.leftHand.pose.position.y,
      out.leftHand.pose.position.z
    );

    // Hip pose vs ADS iron-sight eye alignment (weapon sights sit at y = 0.068m above grip origin)
    const rx = THREE.MathUtils.lerp(0.18, 0.0, this.adsBlend);
    const ry = THREE.MathUtils.lerp(-0.18, -0.068, this.adsBlend);
    const rz = THREE.MathUtils.lerp(-0.34, -0.26, this.adsBlend);
    _handOffsetRight.set(rx, ry, rz).applyQuaternion(_headQuat);

    // Left hand (support foregrip) directly underneath the rifle handguard axis
    const lx = THREE.MathUtils.lerp(0.175, -0.004, this.adsBlend);
    const ly = THREE.MathUtils.lerp(-0.185, -0.072, this.adsBlend);
    const lz = THREE.MathUtils.lerp(-0.62, -0.54, this.adsBlend);
    _handOffsetLeft.set(lx, ly, lz).applyQuaternion(_headQuat);

    out.rightHand.pose.position.x = _handOffsetRight.x;
    out.rightHand.pose.position.y = eyeY + _handOffsetRight.y;
    out.rightHand.pose.position.z = _handOffsetRight.z;
    out.rightHand.pose.quaternion.x = _headQuat.x;
    out.rightHand.pose.quaternion.y = _headQuat.y;
    out.rightHand.pose.quaternion.z = _headQuat.z;
    out.rightHand.pose.quaternion.w = _headQuat.w;
    out.rightHand.pose.linearVelocity.x = (out.rightHand.pose.position.x - _prevRightPos.x) / safeDt;
    out.rightHand.pose.linearVelocity.y = (out.rightHand.pose.position.y - _prevRightPos.y) / safeDt;
    out.rightHand.pose.linearVelocity.z = (out.rightHand.pose.position.z - _prevRightPos.z) / safeDt;
    out.rightHand.trigger = this.leftMouseDown ? 1 : 0;
    out.rightHand.grip = 1;
    out.rightHand.primaryBtn = this.keys.has('KeyE');
    out.rightHand.secondaryBtn = this.keys.has('KeyG');
    out.rightHand.thumbstickClick = crouchPressed;
    out.rightHand.tracked = true;

    out.leftHand.pose.position.x = _handOffsetLeft.x;
    out.leftHand.pose.position.y = eyeY + _handOffsetLeft.y;
    out.leftHand.pose.position.z = _handOffsetLeft.z;
    out.leftHand.pose.quaternion.x = _headQuat.x;
    out.leftHand.pose.quaternion.y = _headQuat.y;
    out.leftHand.pose.quaternion.z = _headQuat.z;
    out.leftHand.pose.quaternion.w = _headQuat.w;
    out.leftHand.pose.linearVelocity.x = (out.leftHand.pose.position.x - _prevLeftPos.x) / safeDt;
    out.leftHand.pose.linearVelocity.y = (out.leftHand.pose.position.y - _prevLeftPos.y) / safeDt;
    out.leftHand.pose.linearVelocity.z = (out.leftHand.pose.position.z - _prevLeftPos.z) / safeDt;
    out.leftHand.trigger = this.keys.has('KeyE') ? 1 : 0;
    out.leftHand.grip = 1; // Always stabilizing rifle in Desktop mode
    out.leftHand.primaryBtn = false;
    out.leftHand.secondaryBtn = false;
    out.leftHand.thumbstickClick = false;
    out.leftHand.tracked = true;

    out.crouchBtn = crouchPressed;
    out.jumpBtn = this.keys.has('Space');
    out.reloadBtn = this.pendingReload;
    out.laserToggleBtn = this.pendingLaserToggle;
    out.adsActive = adsEngaged;
    out.quickSlot = this.pendingQuickSlot;
    out.interactBtn = this.keys.has('KeyE');
    out.calibrateHeightBtn = this.pendingCalibrate;
    out.skipRoundBtn = this.pendingSkipRound;

    // Reset one-shot latches
    this.pendingReload = false;
    this.pendingLaserToggle = false;
    this.pendingQuickSlot = null;
    this.pendingCalibrate = false;
    this.pendingSkipRound = false;
  }

  triggerHaptics(_pulse: HapticPulse): void {
    // No-op on Desktop
  }
}
