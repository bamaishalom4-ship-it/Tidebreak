import * as THREE from 'three';
import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Create a smooth arcade chase camera positioned behind (+Z relative to boat's -Z forward)
 * and above the jet-ski, with lateral drift lag, look-ahead targeting, and speed-based FOV.
 */
export function createChaseCamera(aspect = 16 / 9, config = CONFIG.camera) {
  const cfg = { ...CONFIG.camera, ...(config || {}) };
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;

  const camera = new THREE.PerspectiveCamera(
    cfg.baseFov,
    safeAspect,
    cfg.near,
    cfg.far
  );

  // Reusable vectors — zero per-frame allocations
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const currentLook = new THREE.Vector3(0, cfg.lookAheadHeight, -cfg.lookAheadDistance);
  let lastFov = cfg.baseFov;
  let airBlend = 0;

  function computeTargets(state) {
    const heading = state?.heading || 0;
    const x = state?.x || 0;
    const y = state?.y || 0;
    const z = state?.z || 0;
    const steer = clamp(state?.steerSmoothed || 0, -1, 1);

    const forwardX = -Math.sin(heading);
    const forwardZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);

    // Subtle lateral drift lag from carving & sideways slide velocity
    const lateralSlip = (state?.vx || 0) * rightX + (state?.vz || 0) * rightZ;
    const rawLateralOffset = -steer * cfg.lateralLag - lateralSlip * 0.06;
    const lateralOffset = clamp(
      rawLateralOffset,
      -cfg.lateralLag * 1.4,
      cfg.lateralLag * 1.4
    );

    // Smoothly pull back and lift camera during ramp jumps so flips & ocean stay framed
    const followDist =
      cfg.followDistance + (state?.boostActive ? 0.45 : 0) + airBlend * 1.75;
    const camHeightScale = 0.48 + airBlend * 0.24;
    const camY = Math.max(
      cfg.followHeight * 0.75,
      y * camHeightScale + cfg.followHeight + airBlend * 1.35
    );

    desiredPos.set(
      x - forwardX * followDist + rightX * lateralOffset,
      camY,
      z - forwardZ * followDist + rightZ * lateralOffset
    );

    const lookDist = cfg.lookAheadDistance + airBlend * 2.2;
    const lookHeightScale = 0.35 + airBlend * 0.22;
    const lookTurnLead = steer * 1.1;
    desiredLook.set(
      x + forwardX * lookDist + rightX * lookTurnLead,
      y * lookHeightScale + cfg.lookAheadHeight - airBlend * 0.3,
      z + forwardZ * lookDist + rightZ * lookTurnLead
    );
  }

  function reset(state) {
    airBlend = state?.airborne ? 1 : 0;
    computeTargets(state);
    camera.position.copy(desiredPos);
    currentLook.copy(desiredLook);
    camera.fov = cfg.baseFov;
    lastFov = cfg.baseFov;
    camera.updateProjectionMatrix();
    camera.lookAt(currentLook);
  }

  function resize(nextAspect) {
    if (!Number.isFinite(nextAspect) || nextAspect <= 0) return;
    camera.aspect = nextAspect;
    camera.updateProjectionMatrix();
  }

  function update(dt, state) {
    if (!Number.isFinite(dt) || dt <= 0 || !state) return;

    const targetAirBlend = state.airborne ? 1 : state.onRamp ? 0.35 : 0;
    const airRate = state.airborne ? 4.2 : 5.5;
    const airAlpha = 1 - Math.exp(-airRate * dt);
    airBlend += (targetAirBlend - airBlend) * airAlpha;

    computeTargets(state);

    const posAlpha = 1 - Math.exp(-cfg.positionSmoothing * dt);
    const lookAlpha = 1 - Math.exp(-cfg.lookSmoothing * dt);
    const fovAlpha = 1 - Math.exp(-cfg.fovSmoothing * dt);

    camera.position.lerp(desiredPos, posAlpha);
    currentLook.lerp(desiredLook, lookAlpha);
    camera.lookAt(currentLook);

    // Smooth speed-based + airborne jump FOV widening (baseFov -> maxFov)
    const baseMax = state.stats?.baseMaxSpeed || CONFIG.jetski.baseMaxSpeed;
    const boostMax = state.stats?.boostMaxSpeed || CONFIG.jetski.boostMaxSpeed;
    const speed = Math.max(0, state.speed || 0);

    const cruiseNorm = clamp(speed / Math.max(1, baseMax), 0, 1);
    const boostNorm = clamp(
      (speed - baseMax) / Math.max(1, boostMax - baseMax),
      0,
      1
    );
    const speedT = clamp(
      cruiseNorm * 0.55 +
        boostNorm * 0.45 +
        (state.boostActive ? 0.08 : 0) +
        airBlend * 0.22,
      0,
      1
    );

    const targetFov = cfg.baseFov + (cfg.maxFov - cfg.baseFov) * speedT;
    camera.fov += (targetFov - camera.fov) * fovAlpha;

    if (Math.abs(camera.fov - lastFov) > 0.01) {
      lastFov = camera.fov;
      camera.updateProjectionMatrix();
    }
  }

  return {
    camera,
    update,
    resize,
    reset,
  };
}
