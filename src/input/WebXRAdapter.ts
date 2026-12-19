import * as THREE from 'three';
import type { InputPoseState } from '@core/types';
import type { HapticPulse, InputAdapter } from './InputAdapter';

// Pre-allocated scratch objects for zero-GC polling
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _prevHead = new THREE.Vector3();
const _prevLeft = new THREE.Vector3();
const _prevRight = new THREE.Vector3();
// Standard Quest 3 Oculus Touch Plus firearm grip pitch offset (-27.5 deg)
// so rifles/pistols point naturally along the wrist/forearm axis without bending the wrist down.
const _gripPitchOffset = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -0.48
);

export interface WebXRSourceSnapshot {
  session: XRSession | null;
  referenceSpace: XRReferenceSpace | null;
  frame: XRFrame | null;
  camera: THREE.Camera | null;
}

/**
 * WebXR 6DoF adapter for Meta Quest 3 (Oculus Touch Plus controllers).
 * Reads real HMD & dual controller poses + gamepad axes/buttons + haptic actuators
 * directly from the active XRFrame without React state updates.
 */
export class WebXRAdapter implements InputAdapter {
  readonly mode = 'vr' as const;

  private snapshot: WebXRSourceSnapshot = {
    session: null,
    referenceSpace: null,
    frame: null,
    camera: null,
  };

  private prevPrimaryLeft = false;
  private prevSecondaryLeft = false;
  private prevPrimaryRight = false;
  private prevSecondaryRight = false;
  private initializedPrev = false;

  setFrameContext(
    session: XRSession | null,
    referenceSpace: XRReferenceSpace | null,
    frame: XRFrame | null,
    camera: THREE.Camera | null
  ): void {
    this.snapshot.session = session;
    this.snapshot.referenceSpace = referenceSpace;
    this.snapshot.frame = frame;
    this.snapshot.camera = camera;
  }

  attach(): void {
    this.initializedPrev = false;
  }

  detach(): void {
    this.snapshot.session = null;
    this.snapshot.referenceSpace = null;
    this.snapshot.frame = null;
  }

  poll(dt: number, out: InputPoseState): void {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    out.mode = 'vr';
    out.adsActive = false;
    out.quickSlot = null;

    const { session, referenceSpace, frame, camera } = this.snapshot;

    if (!this.initializedPrev) {
      _prevHead.set(out.head.position.x, out.head.position.y, out.head.position.z);
      _prevLeft.set(
        out.leftHand.pose.position.x,
        out.leftHand.pose.position.y,
        out.leftHand.pose.position.z
      );
      _prevRight.set(
        out.rightHand.pose.position.x,
        out.rightHand.pose.position.y,
        out.rightHand.pose.position.z
      );
      this.initializedPrev = true;
    }

    // 1. Head pose from XRViewerPose (preferred) or camera fallback
    if (frame && referenceSpace) {
      const viewerPose = frame.getViewerPose(referenceSpace);
      if (viewerPose) {
        const t = viewerPose.transform;
        out.head.linearVelocity.x = (t.position.x - _prevHead.x) / safeDt;
        out.head.linearVelocity.y = (t.position.y - _prevHead.y) / safeDt;
        out.head.linearVelocity.z = (t.position.z - _prevHead.z) / safeDt;

        out.head.position.x = t.position.x;
        out.head.position.y = t.position.y;
        out.head.position.z = t.position.z;
        out.head.quaternion.x = t.orientation.x;
        out.head.quaternion.y = t.orientation.y;
        out.head.quaternion.z = t.orientation.z;
        out.head.quaternion.w = t.orientation.w;

        _prevHead.set(t.position.x, t.position.y, t.position.z);
      }
    } else if (camera) {
      camera.getWorldPosition(_pos);
      camera.getWorldQuaternion(_quat);
      out.head.position.x = _pos.x;
      out.head.position.y = _pos.y;
      out.head.position.z = _pos.z;
      out.head.quaternion.x = _quat.x;
      out.head.quaternion.y = _quat.y;
      out.head.quaternion.z = _quat.z;
      out.head.quaternion.w = _quat.w;
    }

    // Reset per-frame edges
    out.moveAxis.x = 0;
    out.moveAxis.y = 0;
    out.turnAxis = 0;
    out.reloadBtn = false;
    out.laserToggleBtn = false;
    out.calibrateHeightBtn = false;
    out.skipRoundBtn = false;
    out.crouchBtn = false;
    out.jumpBtn = false;
    out.interactBtn = false;

    if (!session || !referenceSpace || !frame) return;

    // 2. Dual Oculus Touch Plus controllers
    for (const source of session.inputSources) {
      if (source.handedness !== 'left' && source.handedness !== 'right') continue;
      const isLeft = source.handedness === 'left';
      const handOut = isLeft ? out.leftHand : out.rightHand;
      const prevVec = isLeft ? _prevLeft : _prevRight;

      const space = source.gripSpace ?? source.targetRaySpace;
      if (space) {
        const pose = frame.getPose(space, referenceSpace);
        if (pose) {
          const t = pose.transform;
          handOut.pose.linearVelocity.x = (t.position.x - prevVec.x) / safeDt;
          handOut.pose.linearVelocity.y = (t.position.y - prevVec.y) / safeDt;
          handOut.pose.linearVelocity.z = (t.position.z - prevVec.z) / safeDt;

          handOut.pose.position.x = t.position.x;
          handOut.pose.position.y = t.position.y;
          handOut.pose.position.z = t.position.z;
          // Apply Quest 3 natural firearm pitch alignment on gripSpace
          _quat.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w);
          if (space === source.gripSpace) {
            _quat.multiply(_gripPitchOffset);
          }
          handOut.pose.quaternion.x = _quat.x;
          handOut.pose.quaternion.y = _quat.y;
          handOut.pose.quaternion.z = _quat.z;
          handOut.pose.quaternion.w = _quat.w;
          handOut.tracked = true;

          prevVec.set(t.position.x, t.position.y, t.position.z);
        } else {
          handOut.tracked = false;
        }
      }

      const gp = source.gamepad;
      if (!gp) continue;

      // Standard xr-standard mapping on Quest 3:
      // buttons[0]: trigger, buttons[1]: squeeze/grip, buttons[3]: thumbstick click,
      // buttons[4]: A/X, buttons[5]: B/Y
      // axes[2]: thumbstick X, axes[3]: thumbstick Y (-1 = forward)
      handOut.trigger = gp.buttons[0]?.value ?? 0;
      handOut.grip = gp.buttons[1]?.value ?? 0;
      handOut.thumbstickClick = Boolean(gp.buttons[3]?.pressed);
      handOut.primaryBtn = Boolean(gp.buttons[4]?.pressed);
      handOut.secondaryBtn = Boolean(gp.buttons[5]?.pressed);

      const axisX = gp.axes.length >= 4 ? gp.axes[2] : (gp.axes[0] ?? 0);
      const axisY = gp.axes.length >= 4 ? gp.axes[3] : (gp.axes[1] ?? 0);

      if (isLeft) {
        out.moveAxis.x = Math.abs(axisX) > 0.1 ? axisX : 0;
        out.moveAxis.y = Math.abs(axisY) > 0.1 ? -axisY : 0; // Invert so up = +1 forward

        // X button (edge) -> toggle laser; Y button (edge) -> calibrate standing height
        if (handOut.primaryBtn && !this.prevPrimaryLeft) {
          out.laserToggleBtn = true;
        }
        if (handOut.secondaryBtn && !this.prevSecondaryLeft) {
          out.calibrateHeightBtn = true;
        }
        if (handOut.thumbstickClick) {
          out.skipRoundBtn = true;
        }
        this.prevPrimaryLeft = handOut.primaryBtn;
        this.prevSecondaryLeft = handOut.secondaryBtn;
      } else {
        out.turnAxis = Math.abs(axisX) > 0.15 ? axisX : 0;
        // Right stick click -> optional fallback crouch; A button -> jump (cleanly separated from interact)
        out.crouchBtn = handOut.thumbstickClick;
        out.jumpBtn = handOut.primaryBtn && !this.prevPrimaryRight;
        // Trigger or Grip near C4 handles plant/defuse without accidentally jumping
        out.interactBtn = handOut.trigger > 0.5 || handOut.grip > 0.65;

        // B button (edge) -> MVP reload
        if (handOut.secondaryBtn && !this.prevSecondaryRight) {
          out.reloadBtn = true;
        }
        this.prevPrimaryRight = handOut.primaryBtn;
        this.prevSecondaryRight = handOut.secondaryBtn;
      }
    }
  }

  triggerHaptics(pulse: HapticPulse): void {
    const session = this.snapshot.session;
    if (!session) return;

    const intensity = Math.max(0, Math.min(1, pulse.intensity));
    const duration = Math.max(10, Math.min(500, pulse.durationMs));

    for (const source of session.inputSources) {
      if (
        pulse.hand !== 'both' &&
        source.handedness !== pulse.hand
      ) {
        continue;
      }
      const gp = source.gamepad as Gamepad & {
        hapticActuators?: Array<{ pulse(value: number, duration: number): Promise<boolean> }>;
      };
      const actuator = gp?.hapticActuators?.[0];
      if (actuator && typeof actuator.pulse === 'function') {
        void actuator.pulse(intensity, duration);
      }
    }
  }
}
