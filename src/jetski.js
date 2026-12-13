import * as THREE from 'three';
import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function sanitizeLevel(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return clamp(num, 0, 5);
}

/**
 * Compute effective jet-ski physics stats from Phase 2 garage upgrade levels (0..5).
 * Pure JS — zero DOM or WebGL calls.
 */
export function computeBoatStats(
  upgrades = CONFIG.defaultUpgrades,
  baseConfig = CONFIG.jetski
) {
  const cfg = { ...CONFIG.jetski, ...(baseConfig || {}) };
  const perLevel = {
    ...CONFIG.jetski.upgradePerLevel,
    ...(cfg.upgradePerLevel || {}),
  };
  const levels = {
    ...CONFIG.defaultUpgrades,
    ...(upgrades || {}),
  };

  const accelLevel = sanitizeLevel(levels.acceleration);
  const topSpeedLevel = sanitizeLevel(levels.topSpeed);
  const handlingLevel = sanitizeLevel(levels.handling);
  const boostLevel = sanitizeLevel(levels.boost);

  const topSpeedMult = 1 + topSpeedLevel * perLevel.topSpeed;
  const accelMult = 1 + accelLevel * perLevel.acceleration;
  const handlingMult = 1 + handlingLevel * perLevel.handling;
  const boostBonusMult = 1 + boostLevel * perLevel.boost;

  const baseMaxSpeed = cfg.baseMaxSpeed * topSpeedMult;
  const baseBoostDelta = Math.max(0, cfg.boostMaxSpeed - cfg.baseMaxSpeed);
  const boostMaxSpeed = baseMaxSpeed + baseBoostDelta * topSpeedMult * boostBonusMult;

  const acceleration = cfg.acceleration * accelMult;
  const boostAcceleration =
    cfg.boostAcceleration * accelMult * (1 + boostLevel * perLevel.boost * 0.5);

  const maxTurnRate = cfg.maxTurnRate * handlingMult;
  const driftGrip = cfg.driftGrip * handlingMult;

  const boostDuration = cfg.boostDuration * (1 + boostLevel * 0.05);
  const boostCooldown = cfg.boostCooldown * Math.max(0.5, 1 - boostLevel * 0.05);

  return {
    baseMaxSpeed,
    boostMaxSpeed,
    acceleration,
    boostAcceleration,
    maxTurnRate,
    driftGrip,
    boostDuration,
    boostCooldown,
    drag: cfg.drag,
    cornerSpeedScrub: cfg.cornerSpeedScrub,
    steerSmoothing: cfg.steerSmoothing,
    carveRollAngle: cfg.carveRollAngle,
  };
}

/**
 * Create a plain serializable jet-ski simulation state.
 * Pure JS — zero DOM or WebGL calls.
 */
export function createJetSkiState(overrides = {}) {
  const stats = overrides.stats ? { ...overrides.stats } : computeBoatStats();
  return {
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    speed: 0,
    vx: 0,
    vz: 0,
    yawRate: 0,
    steerSmoothed: 0,
    pitch: 0,
    roll: 0,
    boostActive: false,
    boostTimer: 0,
    boostCooldownTimer: 0,
    boostReady: true,
    boostMeter: 1,
    tricksTriggered: 0,
    vy: 0,
    airborne: false,
    airTime: 0,
    onRamp: false,
    activeTrick: null,
    trickTimer: 0,
    trickDuration: 0,
    trickIndex: 0,
    trickScore: 0,
    lastTrickName: '',
    lastTrickBonus: 0,
    cleanLandings: 0,
    trickSpinAngle: 0,
    trickFlipAngle: 0,
    trickRollAngle: 0,
    trickCompletedInAir: null,
    ...overrides,
    stats,
  };
}

/**
 * Trigger the next airborne trick move if the jet-ski is airborne and not already mid-trick.
 * Pure JS — zero DOM or WebGL calls.
 */
export function triggerAirTrick(state, trickConfig = CONFIG.tricks) {
  if (!state || !state.airborne || state.activeTrick) {
    return { started: false, move: null };
  }

  const cfg = { ...CONFIG.tricks, ...(trickConfig || {}) };
  const moves =
    Array.isArray(cfg.moves) && cfg.moves.length > 0
      ? cfg.moves
      : CONFIG.tricks.moves;
  if (!moves || moves.length === 0) {
    return { started: false, move: null };
  }

  const minAirHeight = cfg.minAirHeight ?? 0.65;
  const hasAirClearance = (state.y ?? 0) >= minAirHeight || (state.vy ?? 0) > -12;
  if (!hasAirClearance) {
    return { started: false, move: null };
  }

  const currentIdx = Math.max(0, Math.floor(state.trickIndex || 0));
  const move = moves[currentIdx % moves.length];

  state.activeTrick = move;
  state.trickDuration = move.duration;
  state.trickTimer = move.duration;
  state.trickIndex = currentIdx + 1;
  state.trickSpinAngle = 0;
  state.trickFlipAngle = 0;
  state.trickRollAngle = 0;

  return { started: true, move };
}

/**
 * Advance arcade jet-ski physics by dt seconds.
 * Coordinate convention:
 * - Forward at heading = 0 is -Z: forwardX = -sin(heading), forwardZ = -cos(heading)
 * - Positive input.steer (+1 = right) decreases heading (turns toward +X)
 * - Negative input.steer (-1 = left) increases heading (turns toward -X)
 * Pure JS — zero DOM or WebGL calls.
 */
export function stepJetSkiPhysics(
  state,
  input = {},
  dt = 1 / 60,
  waveHeightFn = () => 0,
  time = 0,
  config = CONFIG.jetski,
  rampEvalFn = null
) {
  if (!Number.isFinite(dt) || dt <= 0) {
    return state;
  }

  const cfg = { ...CONFIG.jetski, ...(config || {}) };
  if (!state.stats) {
    state.stats = computeBoatStats(CONFIG.defaultUpgrades, cfg);
  }
  const stats = state.stats;

  // 1. Boost state machine
  const boostRequested = Boolean(input?.boost);
  if (boostRequested && !state.boostActive && state.boostCooldownTimer <= 0) {
    state.boostActive = true;
    state.boostTimer = stats.boostDuration;
    state.boostReady = false;
  }

  const isBoostingThisStep = Boolean(state.boostActive);

  if (state.boostActive) {
    state.boostTimer -= dt;
    if (state.boostTimer <= 1e-6) {
      const overflow = Math.max(0, -state.boostTimer);
      state.boostActive = false;
      state.boostTimer = 0;
      state.boostCooldownTimer = Math.max(0, stats.boostCooldown - overflow);
      if (state.boostCooldownTimer <= 1e-6) {
        state.boostCooldownTimer = 0;
        state.boostReady = true;
      } else {
        state.boostReady = false;
      }
    } else {
      state.boostReady = false;
    }
  } else if (state.boostCooldownTimer > 0) {
    state.boostCooldownTimer -= dt;
    if (state.boostCooldownTimer <= 1e-6) {
      state.boostCooldownTimer = 0;
      state.boostReady = true;
    } else {
      state.boostReady = false;
    }
  } else {
    state.boostCooldownTimer = 0;
    state.boostReady = true;
  }

  if (state.boostActive) {
    state.boostMeter =
      stats.boostDuration > 0
        ? clamp(state.boostTimer / stats.boostDuration, 0, 1)
        : 0;
  } else if (state.boostCooldownTimer > 0) {
    state.boostMeter =
      stats.boostCooldown > 0
        ? clamp(1 - state.boostCooldownTimer / stats.boostCooldown, 0, 1)
        : 1;
  } else {
    state.boostMeter = 1;
  }

  // 2. Steering smoothing & heading update
  const isAirborne = Boolean(state.airborne);
  const airSteerFactor = isAirborne ? (cfg.airSteerFactor ?? 0.32) : 1.0;

  const rawSteer = clamp(Number(input?.steer) || 0, -1, 1);
  const steerAlpha = 1 - Math.exp(-stats.steerSmoothing * dt);
  state.steerSmoothed += (rawSteer - state.steerSmoothed) * steerAlpha;

  const currentSpeedNorm = clamp(
    state.speed / Math.max(1, stats.baseMaxSpeed),
    0,
    1
  );
  const turnResponsiveness = 0.72 + 0.28 * currentSpeedNorm;
  state.yawRate =
    -state.steerSmoothed * stats.maxTurnRate * turnResponsiveness * airSteerFactor;
  state.heading += state.yawRate * dt;

  const forwardX = -Math.sin(state.heading);
  const forwardZ = -Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = -Math.sin(state.heading);

  // 3. Constant forward thrust, speed cap, and boost coast-down
  let currentSpeed = Math.hypot(state.vx, state.vz);
  if (currentSpeed === 0 && state.speed > 0) {
    state.vx = forwardX * state.speed;
    state.vz = forwardZ * state.speed;
    currentSpeed = state.speed;
  }

  const targetMaxSpeed = isBoostingThisStep
    ? stats.boostMaxSpeed
    : stats.baseMaxSpeed;
  const activeAccel = isBoostingThisStep
    ? stats.boostAcceleration
    : stats.acceleration;
  const turnMagnitude = Math.abs(state.steerSmoothed);

  let nextSpeed = currentSpeed;
  if (isAirborne) {
    // Carry horizontal launch momentum cleanly through the air
    nextSpeed = currentSpeed;
  } else if (currentSpeed <= targetMaxSpeed) {
    const cornerScrub =
      currentSpeed * stats.cornerSpeedScrub * turnMagnitude * dt;
    nextSpeed = currentSpeed + activeAccel * dt - cornerScrub;
    nextSpeed = clamp(nextSpeed, 0, targetMaxSpeed);
  } else {
    // Smoothly decelerate back toward baseMaxSpeed after boost ends
    const excess = currentSpeed - targetMaxSpeed;
    const coastDecay =
      Math.max(0.9, stats.drag * 3.5) + stats.cornerSpeedScrub * turnMagnitude;
    nextSpeed = targetMaxSpeed + excess * Math.exp(-coastDecay * dt);
    if (nextSpeed - targetMaxSpeed < 1e-4) {
      nextSpeed = targetMaxSpeed;
    }
  }

  // 4. Drift/slide velocity blending toward heading direction via driftGrip
  const desiredVx = forwardX * nextSpeed;
  const desiredVz = forwardZ * nextSpeed;

  if (currentSpeed < 0.05) {
    state.vx = desiredVx;
    state.vz = desiredVz;
  } else {
    const effectiveGrip = stats.driftGrip * airSteerFactor;
    const gripAlpha = 1 - Math.exp(-effectiveGrip * dt);
    const oldDirX = state.vx / currentSpeed;
    const oldDirZ = state.vz / currentSpeed;

    const scaledOldVx = oldDirX * nextSpeed;
    const scaledOldVz = oldDirZ * nextSpeed;

    const blendedVx = scaledOldVx + (desiredVx - scaledOldVx) * gripAlpha;
    const blendedVz = scaledOldVz + (desiredVz - scaledOldVz) * gripAlpha;
    const blendedMag = Math.hypot(blendedVx, blendedVz);

    if (blendedMag > 1e-5) {
      // Preserve speed with slight natural geometric slip scrub during sharp drifts
      let finalSpeed = isAirborne
        ? nextSpeed
        : blendedMag + (nextSpeed - blendedMag) * 0.72;
      if (!isAirborne && currentSpeed <= targetMaxSpeed) {
        finalSpeed = Math.min(finalSpeed, targetMaxSpeed);
      }
      state.vx = (blendedVx / blendedMag) * finalSpeed;
      state.vz = (blendedVz / blendedMag) * finalSpeed;
    } else {
      state.vx = desiredVx;
      state.vz = desiredVz;
    }
  }

  state.speed = Math.hypot(state.vx, state.vz);
  if (
    !isAirborne &&
    !isBoostingThisStep &&
    currentSpeed <= stats.baseMaxSpeed &&
    state.speed > stats.baseMaxSpeed
  ) {
    const scale = stats.baseMaxSpeed / state.speed;
    state.vx *= scale;
    state.vz *= scale;
    state.speed = stats.baseMaxSpeed;
  }

  // 5. Integrate horizontal position
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  // 6. Hull heaving, ramp riding, airborne jump/tricks, and wave pitch/roll
  const sampleWave =
    typeof waveHeightFn === 'function'
      ? (px, pz) => waveHeightFn(px, pz, time)
      : () => 0;

  const halfL = cfg.hullLengthHalf;
  const halfW = cfg.hullWidthHalf;

  const centerH = sampleWave(state.x, state.z);
  const bowH = sampleWave(state.x + forwardX * halfL, state.z + forwardZ * halfL);
  const sternH = sampleWave(state.x - forwardX * halfL, state.z - forwardZ * halfL);
  const starboardH = sampleWave(state.x + rightX * halfW, state.z + rightZ * halfW);
  const portH = sampleWave(state.x - rightX * halfW, state.z - rightZ * halfW);

  const avgWaveHeight =
    (centerH * 2 + bowH + sternH + starboardH + portH) / 6;
  const waterTargetY = avgWaveHeight + cfg.rideHeightOffset;

  // Positive pitch lifts bow (-Z) upward (+Y)
  const wavePitch = Math.atan2(bowH - sternH, 2 * halfL) * cfg.wavePitchScale;
  const boostPitch = isBoostingThisStep ? 0.045 : 0;

  // Positive roll lifts starboard (+X) upward; carving right (+steer) banks right (negative roll)
  const waveRoll =
    Math.atan2(starboardH - portH, 2 * halfW) * cfg.waveRollScale;
  const speedRatio = clamp(state.speed / Math.max(1, stats.baseMaxSpeed), 0, 1.2);
  const carveRoll =
    -state.steerSmoothed * stats.carveRollAngle * (0.35 + 0.65 * speedRatio);

  const heaveAlpha = 1 - Math.exp(-cfg.heaveSmoothing * dt);
  const pitchAlpha = 1 - Math.exp(-cfg.pitchSmoothing * dt);
  const rollAlpha = 1 - Math.exp(-cfg.rollSmoothing * dt);

  if (!state.airborne) {
    const rampHit =
      typeof rampEvalFn === 'function'
        ? rampEvalFn(state.x, state.z, state.vx, state.vz, time)
        : null;

    if (rampHit && rampHit.onRamp) {
      const rampTargetY = rampHit.surfaceY + cfg.rideHeightOffset;
      const rampHeaveAlpha = 1 - Math.exp(-Math.max(cfg.heaveSmoothing * 2.4, 24) * dt);
      const rampPitchAlpha = 1 - Math.exp(-Math.max(cfg.pitchSmoothing * 1.8, 14) * dt);
      const targetRampPitch = (rampHit.slopeAngle || 0) + boostPitch;

      state.y += (rampTargetY - state.y) * rampHeaveAlpha;
      state.pitch += (targetRampPitch - state.pitch) * rampPitchAlpha;
      state.roll += (carveRoll * 0.45 - state.roll) * rollAlpha;

      if (rampHit.nearLip && (rampHit.launchSpeedY || 0) > 0) {
        state.y = Math.max(state.y, rampTargetY);
        state.airborne = true;
        state.vy = rampHit.launchSpeedY;
        state.airTime = 0;
        state.onRamp = false;
        state.trickCompletedInAir = null;
      } else {
        state.onRamp = true;
        state.vy = 0;
      }
    } else {
      state.onRamp = false;
      state.vy = 0;
      const targetPitch = wavePitch + boostPitch;
      const targetRoll = waveRoll + carveRoll;

      state.y += (waterTargetY - state.y) * heaveAlpha;
      state.pitch += (targetPitch - state.pitch) * pitchAlpha;
      state.roll += (targetRoll - state.roll) * rollAlpha;
    }
  } else {
    state.onRamp = false;

    const gravity = cfg.gravity ?? CONFIG.jetski.gravity ?? 22.0;
    state.vy -= gravity * dt;
    state.y += state.vy * dt;
    state.airTime = (state.airTime || 0) + dt;

    // Gentle airborne pitch arc & roll attitude
    const airPitchTarget = clamp(
      Math.atan2(state.vy, Math.max(8, state.speed)) * 0.85,
      -0.45,
      0.55
    );
    const airAttitudeAlpha = 1 - Math.exp(-5.0 * dt);
    state.pitch += (airPitchTarget - state.pitch) * airAttitudeAlpha;
    state.roll += (carveRoll * 0.4 - state.roll) * airAttitudeAlpha;

    // Initiate trick from input if airborne & idle
    if (input?.trick && !state.activeTrick) {
      triggerAirTrick(state, CONFIG.tricks);
    }

    // Advance active trick animation
    let activeProgressBeforeClear = 0;
    const activeMoveBeforeClear = state.activeTrick;
    if (state.activeTrick) {
      const duration = Math.max(
        0.05,
        state.trickDuration || state.activeTrick.duration || 0.65
      );
      state.trickTimer -= dt;
      const p = clamp(1 - state.trickTimer / duration, 0, 1);
      activeProgressBeforeClear = p;

      const axis = state.activeTrick.axis;
      if (axis === 'spin') {
        state.trickSpinAngle = p * Math.PI * 2;
        state.trickFlipAngle = 0;
        state.trickRollAngle = 0;
      } else if (axis === 'flip') {
        state.trickSpinAngle = 0;
        state.trickFlipAngle = p * Math.PI * 2;
        state.trickRollAngle = 0;
      } else if (axis === 'roll') {
        state.trickSpinAngle = 0;
        state.trickFlipAngle = 0;
        state.trickRollAngle = p * Math.PI * 2;
      } else if (axis === 'whip') {
        state.trickSpinAngle = p * Math.PI * 2;
        state.trickFlipAngle = Math.sin(p * Math.PI) * 0.3;
        state.trickRollAngle = Math.sin(p * Math.PI) * 1.1;
      } else {
        state.trickSpinAngle = p * Math.PI * 2;
        state.trickFlipAngle = 0;
        state.trickRollAngle = 0;
      }

      if (state.trickTimer <= 0) {
        state.trickCompletedInAir = state.activeTrick;
        state.activeTrick = null;
        state.trickTimer = 0;
        state.trickDuration = 0;
        state.trickSpinAngle = 0;
        state.trickFlipAngle = 0;
        state.trickRollAngle = 0;
      }
    }

    // Splashdown detection
    if (state.y <= waterTargetY && state.vy <= 0) {
      state.airborne = false;
      state.y = waterTargetY;
      state.vy = 0;
      state.onRamp = false;

      const minCompletion = CONFIG.tricks.minLandingCompletion ?? 0.65;
      let landedTrick = null;
      let failedTrick = false;

      if (state.trickCompletedInAir) {
        landedTrick = state.trickCompletedInAir;
      } else if (activeMoveBeforeClear) {
        if (activeProgressBeforeClear >= minCompletion) {
          landedTrick = activeMoveBeforeClear;
        } else {
          failedTrick = true;
        }
      }

      if (landedTrick) {
        const pts = landedTrick.points || 0;
        state.trickScore = (state.trickScore || 0) + pts;
        state.lastTrickName = landedTrick.name || '';
        state.lastTrickBonus = pts;
        state.cleanLandings = (state.cleanLandings || 0) + 1;

        // Clean trick landing refills boost
        state.boostCooldownTimer = 0;
        state.boostReady = true;
        if (!state.boostActive) {
          state.boostMeter = 1;
        }
      } else if (failedTrick) {
        const scrub = clamp(cfg.failedTrickScrub ?? 0.18, 0, 0.5);
        const factor = 1 - scrub;
        state.vx *= factor;
        state.vz *= factor;
        state.speed = Math.hypot(state.vx, state.vz);
      } else {
        const splashScrub = clamp(cfg.splashScrubFactor ?? 0.08, 0, 0.35);
        if ((state.airTime || 0) > 0.25 && splashScrub > 0) {
          const factor = 1 - splashScrub * 0.5;
          state.vx *= factor;
          state.vz *= factor;
          state.speed = Math.hypot(state.vx, state.vz);
        }
      }

      state.activeTrick = null;
      state.trickCompletedInAir = null;
      state.trickTimer = 0;
      state.trickDuration = 0;
      state.trickSpinAngle = 0;
      state.trickFlipAngle = 0;
      state.trickRollAngle = 0;
    }
  }

  return state;
}

const DEFAULT_JETSKI_PALETTE = {
  hull: 0xff5a1f,
  hullLower: 0xd93800,
  accent: 0x00d9ff,
  vest: 0x00c8f0,
  helmet: 0xf6f9fc,
};

/**
 * Build a vibrant low-poly arcade jet-ski + rider mesh facing -Z.
 * Accepts an optional color palette for rivals while keeping the iconic orange player default.
 */
export function createJetSkiMesh(config = CONFIG, palette = null) {
  void config;
  const pal = {
    ...DEFAULT_JETSKI_PALETTE,
    ...(palette || {}),
  };

  const group = new THREE.Group();
  group.name = 'JetSki';
  group.rotation.order = 'YXZ';

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'BodyPivot';
  bodyPivot.rotation.order = 'YXZ';
  group.add(bodyPivot);

  // Materials — bright sunlit low-poly palette
  const hullOrangeMat = new THREE.MeshStandardMaterial({
    color: pal.hull,
    roughness: 0.32,
    metalness: 0.08,
    flatShading: true,
  });
  const hullLowerMat = new THREE.MeshStandardMaterial({
    color: pal.hullLower,
    roughness: 0.4,
    metalness: 0.05,
    flatShading: true,
  });
  const whiteStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf7fbff,
    roughness: 0.25,
    metalness: 0.05,
    flatShading: true,
  });
  const accentCyanMat = new THREE.MeshStandardMaterial({
    color: pal.accent,
    roughness: 0.3,
    metalness: 0.15,
    flatShading: true,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1b222c,
    roughness: 0.65,
    metalness: 0.12,
    flatShading: true,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0x141820,
    roughness: 0.8,
    metalness: 0.04,
    flatShading: true,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x8ea0b2,
    roughness: 0.35,
    metalness: 0.65,
    flatShading: true,
  });
  const windshieldMat = new THREE.MeshStandardMaterial({
    color: 0x0a2e42,
    roughness: 0.12,
    metalness: 0.25,
    transparent: true,
    opacity: 0.58,
    flatShading: true,
  });

  // --- Lower V-bottom hull ---
  const keelGeo = new THREE.CylinderGeometry(0.56, 0.24, 2.25, 4);
  keelGeo.rotateY(Math.PI / 4);
  keelGeo.rotateX(Math.PI / 2);
  const keel = new THREE.Mesh(keelGeo, hullLowerMat);
  keel.scale.set(1.18, 0.56, 1.0);
  keel.position.set(0, -0.02, 0.15);
  bodyPivot.add(keel);

  // --- Main upper hull deck ---
  const mainDeck = new THREE.Mesh(
    new THREE.BoxGeometry(1.14, 0.32, 2.15),
    hullOrangeMat
  );
  mainDeck.position.set(0, 0.18, 0.18);
  bodyPivot.add(mainDeck);

  // --- Tapered bow / nose prow pointing toward -Z ---
  const noseGeo = new THREE.ConeGeometry(0.68, 1.35, 4);
  noseGeo.rotateY(Math.PI / 4);
  noseGeo.rotateX(-Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, hullOrangeMat);
  nose.scale.set(1.18, 0.44, 1.0);
  nose.position.set(0, 0.16, -1.35);
  bodyPivot.add(nose);

  // Lower nose V-keel continuation
  const noseKeelGeo = new THREE.ConeGeometry(0.54, 1.25, 4);
  noseKeelGeo.rotateY(Math.PI / 4);
  noseKeelGeo.rotateX(-Math.PI / 2);
  const noseKeel = new THREE.Mesh(noseKeelGeo, hullLowerMat);
  noseKeel.scale.set(1.05, 0.34, 1.0);
  noseKeel.position.set(0, 0.01, -1.28);
  bodyPivot.add(noseKeel);

  // --- Side sponsons & bumper rails ---
  for (const side of [-1, 1]) {
    const sponson = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 1.95),
      hullOrangeMat
    );
    sponson.position.set(side * 0.62, 0.12, 0.25);
    sponson.rotation.z = side * -0.18;
    bodyPivot.add(sponson);

    const rubRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.09, 2.25),
      darkTrimMat
    );
    rubRail.position.set(side * 0.69, 0.18, 0.12);
    bodyPivot.add(rubRail);

    // Side racing accent
    const flankStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.08, 1.45),
      accentCyanMat
    );
    flankStripe.position.set(side * 0.66, 0.26, 0.05);
    bodyPivot.add(flankStripe);

    // Dark footwell deck pad
    const footwell = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.04, 1.22),
      darkTrimMat
    );
    footwell.position.set(side * 0.42, 0.35, 0.48);
    bodyPivot.add(footwell);
  }

  // --- Sculpted front hood & racing stripe ---
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.28, 1.05),
    hullOrangeMat
  );
  hood.position.set(0, 0.42, -0.52);
  hood.rotation.x = 0.22;
  bodyPivot.add(hood);

  const hoodStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.04, 1.42),
    whiteStripeMat
  );
  hoodStripe.position.set(0, 0.54, -0.68);
  hoodStripe.rotation.x = 0.24;
  bodyPivot.add(hoodStripe);

  // --- Tinted translucent windshield ---
  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(0.64, 0.32, 0.06),
    windshieldMat
  );
  windshield.position.set(0, 0.68, -0.46);
  windshield.rotation.x = -0.62;
  bodyPivot.add(windshield);

  // --- Dark stepped seat & rear grab deck ---
  const seatBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.24, 1.12),
    seatMat
  );
  seatBase.position.set(0, 0.44, 0.45);
  bodyPivot.add(seatBase);

  const seatBolster = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.14, 0.36),
    seatMat
  );
  seatBolster.position.set(0, 0.54, 0.05);
  seatBolster.rotation.x = 0.25;
  bodyPivot.add(seatBolster);

  const rearDeck = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.14, 0.42),
    darkTrimMat
  );
  rearDeck.position.set(0, 0.28, 1.24);
  bodyPivot.add(rearDeck);

  // --- Steerable handlebars ---
  const handlebars = new THREE.Group();
  handlebars.name = 'Handlebars';
  handlebars.position.set(0, 0.66, -0.22);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.07, 0.24, 6),
    darkTrimMat
  );
  stem.position.set(0, -0.06, 0);
  stem.rotation.x = -0.2;
  handlebars.add(stem);

  const barCenter = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.08, 0.12),
    darkTrimMat
  );
  barCenter.position.set(0, 0.06, 0.02);
  handlebars.add(barCenter);

  const crossBarGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.84, 6);
  crossBarGeo.rotateZ(Math.PI / 2);
  const crossBar = new THREE.Mesh(crossBarGeo, metalMat);
  crossBar.position.set(0, 0.06, 0.04);
  handlebars.add(crossBar);

  for (const side of [-1, 1]) {
    const gripGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.22, 6);
    gripGeo.rotateZ(Math.PI / 2);
    const grip = new THREE.Mesh(gripGeo, seatMat);
    grip.position.set(side * 0.36, 0.06, 0.07);
    grip.rotation.y = side * -0.18;
    handlebars.add(grip);

    const barEnd = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.06, 0.06),
      accentCyanMat
    );
    barEnd.position.set(side * 0.47, 0.06, 0.09);
    handlebars.add(barEnd);
  }
  bodyPivot.add(handlebars);

  // --- Rear jet thruster & boost glow ---
  const nozzleOuterGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.26, 8);
  nozzleOuterGeo.rotateX(Math.PI / 2);
  const nozzleOuter = new THREE.Mesh(nozzleOuterGeo, darkTrimMat);
  nozzleOuter.position.set(0, 0.1, 1.38);
  bodyPivot.add(nozzleOuter);

  const boostGlow = new THREE.Group();
  boostGlow.name = 'BoostGlow';
  boostGlow.position.set(0, 0.1, 1.5);

  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xd9ffff,
    transparent: true,
    opacity: 0.9,
  });
  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x00d9ff,
    transparent: true,
    opacity: 0.62,
  });

  const innerFlameGeo = new THREE.ConeGeometry(0.11, 0.72, 6);
  innerFlameGeo.rotateX(Math.PI / 2);
  innerFlameGeo.translate(0, 0, 0.36);
  const innerFlame = new THREE.Mesh(innerFlameGeo, innerFlameMat);
  boostGlow.add(innerFlame);

  const outerFlameGeo = new THREE.ConeGeometry(0.18, 1.15, 6);
  outerFlameGeo.rotateX(Math.PI / 2);
  outerFlameGeo.translate(0, 0, 0.57);
  const outerFlame = new THREE.Mesh(outerFlameGeo, outerFlameMat);
  boostGlow.add(outerFlame);

  boostGlow.visible = false;
  bodyPivot.add(boostGlow);

  // --- Stylized low-poly rider leaning forward ---
  const rider = new THREE.Group();
  rider.name = 'Rider';
  rider.position.set(0, 0.56, 0.36);

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1b2838,
    roughness: 0.7,
    metalness: 0.05,
    flatShading: true,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: pal.vest,
    roughness: 0.45,
    metalness: 0.08,
    flatShading: true,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: pal.helmet,
    roughness: 0.25,
    metalness: 0.12,
    flatShading: true,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x0d1b26,
    roughness: 0.1,
    metalness: 0.5,
    flatShading: true,
  });

  // Torso leaning forward toward handlebars
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.24), suitMat);
  torso.position.set(0, 0.34, -0.08);
  torso.rotation.x = -0.34;
  rider.add(torso);

  // Bright life vest over torso for silhouette contrast from chase camera
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.28), vestMat);
  vest.position.set(0, 0.36, -0.08);
  vest.rotation.x = -0.34;
  rider.add(vest);

  // Helmeted head
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), helmetMat);
  head.position.set(0, 0.72, -0.22);
  rider.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.16), visorMat);
  visor.position.set(0, 0.72, -0.32);
  rider.add(visor);

  // Arms reaching forward to grips + bent legs
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.46), suitMat);
    arm.position.set(side * 0.29, 0.38, -0.33);
    arm.rotation.y = side * -0.18;
    arm.rotation.x = 0.42;
    rider.add(arm);

    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.38), suitMat);
    thigh.position.set(side * 0.24, 0.05, 0.04);
    thigh.rotation.x = 0.28;
    thigh.rotation.y = side * 0.12;
    rider.add(thigh);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.14), suitMat);
    shin.position.set(side * 0.34, -0.1, 0.16);
    shin.rotation.x = -0.35;
    rider.add(shin);
  }

  bodyPivot.add(rider);

  group.userData = {
    bodyPivot,
    handlebars,
    boostGlow,
    boostInnerMat: innerFlameMat,
    boostOuterMat: outerFlameMat,
    rider,
    paletteMaterials: {
      hull: hullOrangeMat,
      hullLower: hullLowerMat,
      accent: accentCyanMat,
      vest: vestMat,
      helmet: helmetMat,
    },
  };

  return group;
}

/**
 * Live-recolor a jet-ski mesh's palette materials in place without rebuilding geometry.
 */
export function applyJetSkiPalette(meshGroup, palette) {
  const mats = meshGroup?.userData?.paletteMaterials;
  if (!mats || !palette) return false;

  let updated = false;
  const keys = ['hull', 'hullLower', 'accent', 'vest', 'helmet'];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const mat = mats[key];
    const colorVal = palette[key];
    if (mat && mat.color && colorVal !== undefined && colorVal !== null) {
      if (typeof colorVal === 'number' && typeof mat.color.setHex === 'function') {
        mat.color.setHex(colorVal);
      } else if (typeof mat.color.set === 'function') {
        mat.color.set(colorVal);
      }
      updated = true;
    }
  }
  return updated;
}

/**
 * Sync the jet-ski 3D mesh group transform, trick body pivot, handlebar twist, rider lean, and boost glow.
 */
export function syncJetSkiMesh(meshGroup, state) {
  if (!meshGroup || !state) return;

  meshGroup.position.set(state.x, state.y, state.z);
  meshGroup.rotation.order = 'YXZ';
  meshGroup.rotation.y = state.heading;
  meshGroup.rotation.x = state.pitch;
  meshGroup.rotation.z = state.roll;

  const steer = clamp(state.steerSmoothed || 0, -1, 1);
  const { bodyPivot, handlebars, boostGlow, boostInnerMat, boostOuterMat, rider } =
    meshGroup.userData || {};

  if (bodyPivot) {
    bodyPivot.rotation.order = 'YXZ';
    bodyPivot.rotation.y = state.trickSpinAngle || 0;
    bodyPivot.rotation.x = state.trickFlipAngle || 0;
    bodyPivot.rotation.z = state.trickRollAngle || 0;
  }

  if (handlebars) {
    // Turning right (+steer) rotates handlebars clockwise from above (-Y)
    handlebars.rotation.y = -steer * 0.42;
  }

  if (rider) {
    rider.rotation.z = -steer * 0.22;
    rider.rotation.x = state.boostActive ? -0.15 : 0;
  }

  if (boostGlow) {
    const speedRatio = clamp(
      (state.speed || 0) / Math.max(1, state.stats?.baseMaxSpeed || CONFIG.jetski.baseMaxSpeed),
      0,
      1.5
    );
    if (state.boostActive) {
      boostGlow.visible = true;
      const pulse = 0.92 + 0.16 * Math.sin((state.boostTimer || 0) * 42);
      boostGlow.scale.set(1.15 * pulse, 1.15 * pulse, 1.65 * pulse);
      if (boostInnerMat) boostInnerMat.opacity = 0.95;
      if (boostOuterMat) boostOuterMat.opacity = 0.72;
    } else if (speedRatio > 0.25) {
      boostGlow.visible = true;
      const jetScale = 0.35 + speedRatio * 0.35;
      boostGlow.scale.set(0.65, 0.65, jetScale);
      if (boostInnerMat) boostInnerMat.opacity = 0.35;
      if (boostOuterMat) boostOuterMat.opacity = 0.22;
    } else {
      boostGlow.visible = false;
    }
  }
}

function createDropletTexture() {
  if (typeof document === 'undefined') return null;
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.55, 'rgba(235, 252, 255, 0.85)');
  grad.addColorStop(1, 'rgba(200, 245, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Lightweight water spray particle system strictly capped at <= 150 particles.
 * Uses pre-allocated typed arrays with zero per-frame object allocations.
 */
export function createSprayEffect(scene, config = CONFIG.spray) {
  const cfg = { ...CONFIG.spray, ...(config || {}) };
  const maxParticles = Math.min(
    Math.max(1, Math.floor(cfg.maxParticles ?? 150)),
    150
  );

  const positions = new Float32Array(maxParticles * 3);
  const colors = new Float32Array(maxParticles * 3);
  const vx = new Float32Array(maxParticles);
  const vy = new Float32Array(maxParticles);
  const vz = new Float32Array(maxParticles);
  const age = new Float32Array(maxParticles);
  const life = new Float32Array(maxParticles);
  const alive = new Uint8Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    positions[i * 3 + 1] = -9999;
    colors[i * 3] = 0.94;
    colors[i * 3 + 1] = 0.99;
    colors[i * 3 + 2] = 1.0;
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  const colorAttr = new THREE.BufferAttribute(colors, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positionAttr);
  geometry.setAttribute('color', colorAttr);

  const dropletMap = createDropletTexture();
  const material = new THREE.PointsMaterial({
    size: cfg.particleSize ?? 0.42,
    color: cfg.color ?? 0xf0fcff,
    map: dropletMap || undefined,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'WaterSpray';
  points.frustumCulled = false;

  if (scene && typeof scene.add === 'function') {
    scene.add(points);
  }

  let cursor = 0;
  let emitAccumulator = 0;

  const gravity = cfg.gravity ?? 13.5;
  const minLife = cfg.minLifetime ?? 0.35;
  const maxLife = cfg.maxLifetime ?? 0.85;
  const emitRateBase = cfg.emitRateBase ?? 55;
  const emitRateBoost = cfg.emitRateBoost ?? 120;

  function spawnParticle(state, forwardX, forwardZ, rightX, rightZ) {
    const idx = cursor;
    cursor = (cursor + 1) % maxParticles;

    const p3 = idx * 3;
    const isRearJet = Math.random() < 0.6;
    const boostMult = state.boostActive ? 1.45 : 1.0;
    const steer = state.steerSmoothed || 0;

    if (isRearJet) {
      const lateralJitter = (Math.random() - 0.5) * 0.45;
      positions[p3] = state.x - forwardX * 1.55 + rightX * lateralJitter;
      positions[p3 + 1] = state.y + 0.14 + Math.random() * 0.15;
      positions[p3 + 2] = state.z - forwardZ * 1.55 + rightZ * lateralJitter;

      const backSpeed = (4.0 + Math.random() * 6.0) * boostMult;
      const spread = (Math.random() - 0.5) * 3.2;
      vx[idx] = state.vx * 0.35 - forwardX * backSpeed + rightX * spread;
      vy[idx] = (2.8 + Math.random() * 3.8) * boostMult;
      vz[idx] = state.vz * 0.35 - forwardZ * backSpeed + rightZ * spread;
    } else {
      // Side chine spray — amplified on the carving edge
      const biasSide =
        Math.abs(steer) > 0.15 && Math.random() < 0.72
          ? Math.sign(steer)
          : Math.random() < 0.5
          ? -1
          : 1;
      const aftOffset = -0.15 - Math.random() * 0.85;
      positions[p3] =
        state.x + forwardX * aftOffset + rightX * biasSide * 0.65;
      positions[p3 + 1] = state.y + 0.04 + Math.random() * 0.12;
      positions[p3 + 2] =
        state.z + forwardZ * aftOffset + rightZ * biasSide * 0.65;

      const outSpeed = (2.4 + Math.random() * 3.6 + Math.abs(steer) * 2.5) * boostMult;
      vx[idx] = state.vx * 0.45 + rightX * biasSide * outSpeed;
      vy[idx] = (1.8 + Math.random() * 2.8 + Math.abs(steer) * 1.4) * boostMult;
      vz[idx] = state.vz * 0.45 + rightZ * biasSide * outSpeed;
    }

    age[idx] = 0;
    life[idx] = minLife + Math.random() * (maxLife - minLife);
    alive[idx] = 1;

    if (state.boostActive) {
      colors[p3] = 0.78;
      colors[p3 + 1] = 0.98;
      colors[p3 + 2] = 1.0;
    } else {
      colors[p3] = 0.95;
      colors[p3 + 1] = 0.99;
      colors[p3 + 2] = 1.0;
    }
  }

  function update(dt, state, active = true) {
    if (!Number.isFinite(dt) || dt <= 0) return;

    const dragFactor = Math.max(0, 1 - 1.25 * dt);

    for (let i = 0; i < maxParticles; i++) {
      if (!alive[i]) continue;
      age[i] += dt;
      const p3 = i * 3;
      if (age[i] >= life[i]) {
        alive[i] = 0;
        positions[p3 + 1] = -9999;
        continue;
      }

      vy[i] -= gravity * dt;
      vx[i] *= dragFactor;
      vz[i] *= dragFactor;

      positions[p3] += vx[i] * dt;
      positions[p3 + 1] += vy[i] * dt;
      positions[p3 + 2] += vz[i] * dt;

      const fade = 1 - age[i] / life[i];
      colors[p3] = 0.72 + 0.28 * fade;
      colors[p3 + 1] = 0.88 + 0.12 * fade;
      colors[p3 + 2] = 0.95 + 0.05 * fade;
    }

    if (active && state && state.speed > 1.5) {
      const forwardX = -Math.sin(state.heading);
      const forwardZ = -Math.cos(state.heading);
      const rightX = Math.cos(state.heading);
      const rightZ = -Math.sin(state.heading);

      const baseMax = state.stats?.baseMaxSpeed || CONFIG.jetski.baseMaxSpeed;
      const speedNorm = clamp(state.speed / Math.max(1, baseMax), 0.15, 1.4);
      const turnBonus = 1 + Math.abs(state.steerSmoothed || 0) * 0.45;
      const baseRate = state.boostActive ? emitRateBoost : emitRateBase;
      const emitRate = baseRate * speedNorm * turnBonus;

      emitAccumulator += emitRate * dt;
      let toSpawn = Math.floor(emitAccumulator);
      if (toSpawn > 0) {
        emitAccumulator -= toSpawn;
        if (toSpawn > 20) toSpawn = 20;
        for (let s = 0; s < toSpawn; s++) {
          spawnParticle(state, forwardX, forwardZ, rightX, rightZ);
        }
      }
    } else {
      emitAccumulator = 0;
    }

    positionAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
  }

  return {
    points,
    maxParticles,
    update,
  };
}
