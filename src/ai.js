import { CONFIG } from './config.js';
import { computeBoatStats, createJetSkiState } from './jetski.js';

/**
 * Tidebreak — Phase 2 AI Rival Drivers
 *
 * Pure JS (zero DOM/WebGL) so `node --test` can import cleanly.
 * Coordinates follow the jet-ski convention:
 * - heading = 0 faces -Z: forward = (-sin(heading), -cos(heading))
 * - right = (cos(heading), -sin(heading))
 * - positive steer (+1) turns right toward +X; negative steer (-1) turns left toward -X
 */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function hashString(str) {
  const s = String(str || 'rival');
  let h = 1;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) % 997;
  }
  return h;
}

function estimateRivalProgress(rival, trackData) {
  const prog = rival?.progress;
  const checkpoints = trackData?.checkpoints;
  if (!prog || !Array.isArray(checkpoints) || checkpoints.length === 0) {
    return 0;
  }
  const passed = prog.checkpointsPassed || 0;
  if (prog.finished) {
    return passed + 1;
  }
  const n = checkpoints.length;
  const nextIdx = (((prog.nextCheckpoint || 0) % n) + n) % n;
  const prevIdx = (nextIdx - 1 + n) % n;
  const nextCp = checkpoints[nextIdx];
  const prevCp = checkpoints[prevIdx];
  const segLen = Math.max(
    1,
    prevCp?.segmentLength ||
      Math.hypot(nextCp.x - prevCp.x, nextCp.z - prevCp.z)
  );
  const distToNext = Math.hypot(
    nextCp.x - (rival.state?.x || 0),
    nextCp.z - (rival.state?.z || 0)
  );
  const frac = clamp(1 - distToNext / segLen, 0, 0.999);
  return passed + frac;
}

/**
 * Create an AI rival driver positioned on the starting grid behind Gate 0.
 */
export function createRivalDriver(rivalSpec, trackData, config = CONFIG) {
  const jetskiCfg = config?.jetski || CONFIG.jetski;
  const trackCfg = config?.track || CONFIG.track;
  const spec = rivalSpec || {};
  const checkpoints = Array.isArray(trackData?.checkpoints)
    ? trackData.checkpoints
    : [];
  const startGate = checkpoints[0] || { x: 0, z: -12, heading: 0 };
  const startHeading = Number.isFinite(startGate.heading) ? startGate.heading : 0;

  const fwdX = -Math.sin(startHeading);
  const fwdZ = -Math.cos(startHeading);
  const rightX = Math.cos(startHeading);
  const rightZ = -Math.sin(startHeading);

  const offsetX = Number.isFinite(spec.startOffset?.x) ? spec.startOffset.x : 0;
  const offsetZ = Number.isFinite(spec.startOffset?.z) ? spec.startOffset.z : 4;

  // Player starts 12 units behind Gate 0; rival offsets position them beside/behind player
  const gridOriginX = startGate.x - fwdX * 12;
  const gridOriginZ = startGate.z - fwdZ * 12;

  const startX = gridOriginX + rightX * offsetX - fwdX * offsetZ;
  const startZ = gridOriginZ + rightZ * offsetX - fwdZ * offsetZ;

  const baseStats = computeBoatStats(
    spec.upgrades || CONFIG.defaultUpgrades,
    jetskiCfg
  );

  const state = createJetSkiState({
    x: startX,
    z: startZ,
    heading: startHeading,
    stats: { ...baseStats },
  });

  const checkpointCount = Math.max(
    1,
    checkpoints.length || trackCfg.waypoints?.length || 10
  );

  const progress = {
    lap: 1,
    totalLaps: trackCfg.laps ?? CONFIG.track.laps ?? 3,
    nextCheckpoint: 0,
    checkpointsPassed: 0,
    checkpointCount,
    finished: false,
    finishTime: null,
    lapTimes: [],
    lastLapStart: 0,
  };

  return {
    id: spec.id || 'rival',
    name: spec.name || 'RIVAL',
    spec,
    laneOffset: Number.isFinite(spec.laneOffset) ? spec.laneOffset : 0,
    skill: Number.isFinite(spec.skill) ? spec.skill : 0.95,
    state,
    progress,
    baseStats,
  };
}

/**
 * Compute steering, boost, and airborne trick inputs for an AI rival driver,
 * applying gentle arcade rubber-banding relative to playerProgress.
 */
export function computeAiInput(
  rival,
  trackData,
  playerProgress = 0,
  time = 0,
  config = CONFIG.rivals
) {
  const cfg = { ...CONFIG.rivals, ...(config || {}) };
  const checkpoints = trackData?.checkpoints;

  if (!rival || !rival.state || !Array.isArray(checkpoints) || checkpoints.length === 0) {
    return { steer: 0, boost: false, trick: false };
  }

  const state = rival.state;
  const n = checkpoints.length;
  const nextIdx = (((rival.progress?.nextCheckpoint ?? 0) % n) + n) % n;
  const afterIdx = (nextIdx + 1) % n;

  const nextCp = checkpoints[nextIdx];
  const afterCp = checkpoints[afterIdx];

  const seed = hashString(rival.id);
  const dxNext = nextCp.x - state.x;
  const dzNext = nextCp.z - state.z;
  const distToNext = Math.hypot(dxNext, dzNext);

  const lookAheadDist = cfg.lookAheadDist ?? 28;
  const weaveAttenuation = clamp((distToNext - 12) / 16, 0, 1);
  const weave = Math.sin(time * 0.7 + seed * 0.13) * 1.1 * weaveAttenuation;
  const lateralOffset = clamp((rival.laneOffset || 0) + weave, -9.5, 9.5);

  const cpHeading = Number.isFinite(nextCp.heading) ? nextCp.heading : 0;
  const cpRightX = Number.isFinite(nextCp.rightX) ? nextCp.rightX : Math.cos(cpHeading);
  const cpRightZ = Number.isFinite(nextCp.rightZ) ? nextCp.rightZ : -Math.sin(cpHeading);

  let targetX = nextCp.x + cpRightX * lateralOffset;
  let targetZ = nextCp.z + cpRightZ * lateralOffset;

  // Smoothly corner-blend toward the following checkpoint once very close to nextCp
  const blendDist = lookAheadDist * 0.35;
  if (distToNext < blendDist && afterCp) {
    const afterHeading = Number.isFinite(afterCp.heading) ? afterCp.heading : cpHeading;
    const afterRightX = Number.isFinite(afterCp.rightX)
      ? afterCp.rightX
      : Math.cos(afterHeading);
    const afterRightZ = Number.isFinite(afterCp.rightZ)
      ? afterCp.rightZ
      : -Math.sin(afterHeading);

    const afterX = afterCp.x + afterRightX * lateralOffset;
    const afterZ = afterCp.z + afterRightZ * lateralOffset;
    const blendT = clamp(1 - distToNext / Math.max(1, blendDist), 0, 0.55);

    targetX += (afterX - targetX) * blendT;
    targetZ += (afterZ - targetZ) * blendT;
  }

  // Compute relative angle in jet-ski coordinates (heading = 0 -> -Z, +steer -> right / +X)
  const forwardX = -Math.sin(state.heading);
  const forwardZ = -Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = -Math.sin(state.heading);

  const toTargetX = targetX - state.x;
  const toTargetZ = targetZ - state.z;
  const fwdDot = toTargetX * forwardX + toTargetZ * forwardZ;
  const rightDot = toTargetX * rightX + toTargetZ * rightZ;

  const relAngle = Math.atan2(rightDot, fwdDot);
  const steerGain = cfg.steerGain ?? 1.55;
  const steer = clamp(relAngle * steerGain, -1, 1);

  // Gentle arcade rubber-banding within [rubberBandMinScale, rubberBandMaxBoost] * baseMaxSpeed * skill
  const baseStats = rival.baseStats || state.stats;
  const skill = Number.isFinite(rival.skill)
    ? rival.skill
    : Number.isFinite(rival.spec?.skill)
    ? rival.spec.skill
    : 0.95;

  if (baseStats && state.stats) {
    const minScale = cfg.rubberBandMinScale ?? 0.92;
    const maxScale = cfg.rubberBandMaxBoost ?? 1.06;
    const rivalProgress = estimateRivalProgress(rival, trackData);
    const progressGap = (Number(playerProgress) || 0) - rivalProgress;

    const rbScale = clamp(1 + progressGap * 0.04, minScale, maxScale);
    const nominalBase = baseStats.baseMaxSpeed * skill;
    const minSpeed = minScale * nominalBase;
    const maxSpeed = maxScale * nominalBase;

    state.stats.baseMaxSpeed = clamp(nominalBase * rbScale, minSpeed, maxSpeed);
    if (Number.isFinite(baseStats.boostMaxSpeed)) {
      state.stats.boostMaxSpeed = Math.max(
        state.stats.baseMaxSpeed + 2,
        baseStats.boostMaxSpeed * skill * rbScale
      );
    }
  }

  // Trigger boost when aligned straight and boost is ready
  const boostThreshold = cfg.boostStraightThreshold ?? 0.22;
  const boost =
    !state.airborne &&
    Boolean(state.boostReady) &&
    !state.boostActive &&
    fwdDot > 0 &&
    Math.abs(steer) < boostThreshold;

  // Trigger airborne tricks based on rival skill and trick chance
  let trick = false;
  if (state.airborne && !state.activeTrick) {
    const skillFactor = clamp(rival.spec?.skill ?? skill, 0, 1.25);
    const chance = clamp((cfg.trickChance ?? 0.55) * skillFactor, 0, 1);
    const jumpBucket = Math.floor(time * 0.35);
    const pseudo = Math.abs(Math.sin(jumpBucket * 12.9898 + seed * 78.233)) % 1;
    const hasClearance =
      (state.y ?? 0) >= (CONFIG.tricks.minAirHeight ?? 0.65) ||
      (state.vy ?? 0) > -12;
    trick = hasClearance && pseudo < chance;
  }

  return { steer, boost, trick };
}
