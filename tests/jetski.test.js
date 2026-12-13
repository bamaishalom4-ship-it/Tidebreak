import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { getWaveHeight } from '../src/water.js';
import {
  computeBoatStats,
  createJetSkiState,
  stepJetSkiPhysics,
} from '../src/jetski.js';

const FLAT_WATER = () => 0;

function simulateSteps(
  state,
  durationSec,
  inputFn,
  { dt = 1 / 60, waveHeightFn = FLAT_WATER, startTime = 0 } = {}
) {
  const steps = Math.round(durationSec / dt);
  let t = startTime;
  for (let i = 0; i < steps; i++) {
    t += dt;
    const input = typeof inputFn === 'function' ? inputFn(t, i, state) : inputFn;
    stepJetSkiPhysics(state, input, dt, waveHeightFn, t, CONFIG.jetski);
  }
  return t;
}

test('createJetSkiState initializes defaults and applies overrides', () => {
  const s = createJetSkiState();
  assert.equal(s.x, 0);
  assert.equal(s.y, 0);
  assert.equal(s.z, 0);
  assert.equal(s.heading, 0);
  assert.equal(s.speed, 0);
  assert.equal(s.boostActive, false);
  assert.equal(s.boostReady, true);
  assert.equal(s.boostMeter, 1);
  assert.ok(s.stats && s.stats.baseMaxSpeed > 0);

  const custom = createJetSkiState({ x: 10, z: -20, heading: 0.5 });
  assert.equal(custom.x, 10);
  assert.equal(custom.z, -20);
  assert.equal(custom.heading, 0.5);
});

test('constant forward thrust accelerates to baseMaxSpeed along -Z without exceeding cap', () => {
  const state = createJetSkiState();
  const cap = state.stats.baseMaxSpeed;
  const dt = 1 / 60;

  let maxObservedSpeed = 0;
  for (let i = 0; i < 600; i++) {
    stepJetSkiPhysics(
      state,
      { steer: 0, boost: false },
      dt,
      FLAT_WATER,
      i * dt,
      CONFIG.jetski
    );
    if (state.speed > maxObservedSpeed) maxObservedSpeed = state.speed;
    assert.ok(
      state.speed <= cap + 1e-5,
      `Speed ${state.speed} exceeded baseMaxSpeed ${cap} at step ${i}`
    );
  }

  assert.ok(
    state.speed >= cap * 0.95,
    `Expected speed to reach near baseMaxSpeed (${cap}), got ${state.speed}`
  );
  assert.ok(
    maxObservedSpeed <= cap + 1e-5,
    `Max speed ${maxObservedSpeed} exceeded base cap ${cap}`
  );
  assert.ok(state.z < -50, `Expected forward travel along -Z, got z=${state.z}`);
  assert.ok(Math.abs(state.x) < 1e-4, `Expected straight line, got x=${state.x}`);
});

test('BOOST raises speed cap for 2s, enters cooldown, blocks retrigger, and cycles boostMeter 1 -> 0 -> 1', () => {
  const state = createJetSkiState();
  const baseCap = state.stats.baseMaxSpeed;
  const boostCap = state.stats.boostMaxSpeed;
  const dt = 1 / 60;

  // Reach cruise speed first
  let t = simulateSteps(state, 4.0, { steer: 0, boost: false }, { dt });
  assert.equal(state.boostActive, false);
  assert.equal(state.boostReady, true);
  assert.ok(Math.abs(state.boostMeter - 1) < 1e-6);

  // Trigger boost
  t += dt;
  stepJetSkiPhysics(state, { steer: 0, boost: true }, dt, FLAT_WATER, t, CONFIG.jetski);
  assert.equal(state.boostActive, true);
  assert.equal(state.boostReady, false);

  // Track boost phase (~2.0s)
  let peakBoostSpeed = state.speed;
  let prevMeter = state.boostMeter;
  let activeDuration = dt;

  for (let i = 0; i < 150; i++) {
    t += dt;
    stepJetSkiPhysics(state, { steer: 0, boost: false }, dt, FLAT_WATER, t, CONFIG.jetski);
    if (state.boostActive) {
      activeDuration += dt;
      assert.ok(
        state.boostMeter <= prevMeter + 1e-6,
        `boostMeter should drain during boost: prev=${prevMeter}, now=${state.boostMeter}`
      );
      prevMeter = state.boostMeter;
    } else {
      break;
    }
    if (state.speed > peakBoostSpeed) peakBoostSpeed = state.speed;
    assert.ok(
      state.speed <= boostCap + 1e-5,
      `Speed ${state.speed} exceeded boostMaxSpeed ${boostCap}`
    );
  }

  assert.ok(
    Math.abs(activeDuration - state.stats.boostDuration) < 0.1,
    `Expected boost active for ~${state.stats.boostDuration}s, measured ${activeDuration.toFixed(3)}s`
  );
  assert.ok(
    peakBoostSpeed > baseCap + 3,
    `Expected boost peak speed > ${baseCap + 3}, got ${peakBoostSpeed}`
  );
  assert.equal(state.boostActive, false);
  assert.equal(state.boostReady, false);
  assert.ok(
    state.boostCooldownTimer > 0,
    `Expected cooldown timer > 0 after boost, got ${state.boostCooldownTimer}`
  );
  assert.ok(
    state.boostMeter < 0.15,
    `Expected boostMeter near 0 right after boost ends, got ${state.boostMeter}`
  );

  // During cooldown, holding boost MUST NOT retrigger, and boostMeter must recharge 0 -> 1
  let prevCooldownMeter = state.boostMeter;
  const halfCooldownSteps = Math.floor((state.stats.boostCooldown * 0.5) / dt);
  for (let i = 0; i < halfCooldownSteps; i++) {
    t += dt;
    stepJetSkiPhysics(state, { steer: 0, boost: true }, dt, FLAT_WATER, t, CONFIG.jetski);
    assert.equal(
      state.boostActive,
      false,
      'Boost must not retrigger during cooldown'
    );
    assert.equal(state.boostReady, false);
    assert.ok(
      state.boostMeter >= prevCooldownMeter - 1e-6,
      `boostMeter should recharge during cooldown: prev=${prevCooldownMeter}, now=${state.boostMeter}`
    );
    prevCooldownMeter = state.boostMeter;
  }

  assert.ok(
    state.boostMeter > 0.35 && state.boostMeter < 0.65,
    `Expected boostMeter around 0.5 mid-cooldown, got ${state.boostMeter}`
  );

  // Finish remaining cooldown without pressing boost
  t = simulateSteps(
    state,
    state.stats.boostCooldown * 0.6,
    { steer: 0, boost: false },
    { dt, startTime: t }
  );

  assert.equal(state.boostActive, false);
  assert.equal(state.boostReady, true);
  assert.equal(state.boostCooldownTimer, 0);
  assert.ok(
    Math.abs(state.boostMeter - 1) < 1e-6,
    `Expected boostMeter to recharge to 1, got ${state.boostMeter}`
  );
  assert.ok(
    state.speed <= baseCap + 0.5,
    `Expected speed to decay back to baseMaxSpeed (${baseCap}), got ${state.speed}`
  );

  // Can trigger boost again once cooldown completes
  t += dt;
  stepJetSkiPhysics(state, { steer: 0, boost: true }, dt, FLAT_WATER, t, CONFIG.jetski);
  assert.equal(state.boostActive, true);
});

test('steering smooths steerSmoothed, clamps input, and turns right (-heading/+X) and left (+heading/-X)', () => {
  const dt = 1 / 60;

  // Steering smoothing check
  const smoothState = createJetSkiState();
  stepJetSkiPhysics(smoothState, { steer: 1, boost: false }, dt, FLAT_WATER, dt, CONFIG.jetski);
  assert.ok(
    smoothState.steerSmoothed > 0 && smoothState.steerSmoothed < 0.5,
    `Expected smoothed steering on first step, got ${smoothState.steerSmoothed}`
  );

  // Input clamping check (steer: 5 should match steer: 1)
  const clampedA = createJetSkiState();
  const clampedB = createJetSkiState();
  simulateSteps(clampedA, 0.5, { steer: 1, boost: false }, { dt });
  simulateSteps(clampedB, 0.5, { steer: 5, boost: false }, { dt });
  assert.ok(Math.abs(clampedA.heading - clampedB.heading) < 1e-9);
  assert.ok(Math.abs(clampedA.steerSmoothed - clampedB.steerSmoothed) < 1e-9);

  // Right turn (+1): heading decreases, boat moves toward +X
  const rightState = createJetSkiState();
  simulateSteps(rightState, 1.0, { steer: 1, boost: false }, { dt });
  assert.ok(
    rightState.heading < -0.5,
    `Right steer should decrease heading, got ${rightState.heading}`
  );
  assert.ok(
    rightState.x > 1.0,
    `Right steer should move boat toward +X, got x=${rightState.x}`
  );

  // Left turn (-1): heading increases, boat moves toward -X
  const leftState = createJetSkiState();
  simulateSteps(leftState, 1.0, { steer: -1, boost: false }, { dt });
  assert.ok(
    leftState.heading > 0.5,
    `Left steer should increase heading, got ${leftState.heading}`
  );
  assert.ok(
    leftState.x < -1.0,
    `Left steer should move boat toward -X, got x=${leftState.x}`
  );

  // Symmetry
  assert.ok(Math.abs(rightState.heading + leftState.heading) < 1e-6);
  assert.ok(Math.abs(rightState.x + leftState.x) < 1e-6);
});

test('drift velocity lags behind heading during sharp turns and realigns when straightening', () => {
  const state = createJetSkiState();
  const dt = 1 / 60;

  // Build up straight speed along -Z
  let t = simulateSteps(state, 3.0, { steer: 0, boost: false }, { dt });

  // Carve sharply right for 0.35s
  t = simulateSteps(state, 0.35, { steer: 1, boost: false }, { dt, startTime: t });

  const forwardX = -Math.sin(state.heading);
  const forwardZ = -Math.cos(state.heading);
  const velMag = Math.hypot(state.vx, state.vz);
  assert.ok(velMag > 5, `Expected non-trivial speed, got ${velMag}`);

  // Dot product between unit velocity and unit forward should be < 1 (visible slip angle)
  const dotTurn = (state.vx * forwardX + state.vz * forwardZ) / velMag;
  const slipAngleTurn = Math.acos(Math.max(-1, Math.min(1, dotTurn)));
  assert.ok(
    slipAngleTurn > 0.05,
    `Expected drift slip angle > 0.05 rad during sharp turn, got ${slipAngleTurn.toFixed(4)}`
  );

  // Straighten out for 1.5s: velocity should realign closely with heading
  simulateSteps(state, 1.5, { steer: 0, boost: false }, { dt, startTime: t });
  const fx2 = -Math.sin(state.heading);
  const fz2 = -Math.cos(state.heading);
  const v2 = Math.hypot(state.vx, state.vz);
  const dotStraight = (state.vx * fx2 + state.vz * fz2) / v2;
  const slipAngleStraight = Math.acos(Math.max(-1, Math.min(1, dotStraight)));

  assert.ok(
    slipAngleStraight < slipAngleTurn * 0.35,
    `Expected drift to realign after straightening: turn=${slipAngleTurn.toFixed(4)}, straight=${slipAngleStraight.toFixed(4)}`
  );
});

test('hull responds smoothly to wave heave, pitch slope, and live ocean waves', () => {
  const dt = 1 / 60;

  // Heave response on elevated water plane
  const heaveState = createJetSkiState();
  const elevatedHeight = 2.0;
  simulateSteps(
    heaveState,
    1.5,
    { steer: 0, boost: false },
    { dt, waveHeightFn: () => elevatedHeight }
  );
  const expectedY = elevatedHeight + CONFIG.jetski.rideHeightOffset;
  assert.ok(
    Math.abs(heaveState.y - expectedY) < 0.05,
    `Expected heave y near ${expectedY}, got ${heaveState.y}`
  );

  // Pitch response on sloped surfaces (forward is -Z)
  const bowUpState = createJetSkiState();
  const bowDownState = createJetSkiState();
  // Higher water at more negative Z => bow is higher than stern
  simulateSteps(
    bowUpState,
    0.8,
    { steer: 0, boost: false },
    { dt, waveHeightFn: (_x, z) => -0.2 * z }
  );
  // Lower water at more negative Z => bow is lower than stern
  simulateSteps(
    bowDownState,
    0.8,
    { steer: 0, boost: false },
    { dt, waveHeightFn: (_x, z) => 0.2 * z }
  );

  assert.ok(
    bowUpState.pitch > 0.05,
    `Expected positive (bow-up) pitch when bow is higher, got ${bowUpState.pitch}`
  );
  assert.ok(
    bowDownState.pitch < -0.05,
    `Expected negative (bow-down) pitch when bow is lower, got ${bowDownState.pitch}`
  );

  // Live wave riding stays finite and produces dynamic heave & pitch
  const oceanState = createJetSkiState();
  const ys = [];
  const pitches = [];
  let t = 0;
  for (let i = 0; i < 180; i++) {
    t += dt;
    stepJetSkiPhysics(
      oceanState,
      { steer: 0, boost: false },
      dt,
      (x, z, time) => getWaveHeight(x, z, time, CONFIG.water.waves),
      t,
      CONFIG.jetski
    );
    assert.ok(Number.isFinite(oceanState.y));
    assert.ok(Number.isFinite(oceanState.pitch));
    assert.ok(Number.isFinite(oceanState.roll));
    ys.push(oceanState.y);
    pitches.push(oceanState.pitch);
  }

  assert.ok(
    Math.max(...ys) - Math.min(...ys) > 0.1,
    'Expected visible heave variation on live ocean waves'
  );
  assert.ok(
    Math.max(...pitches) - Math.min(...pitches) > 0.02,
    'Expected visible pitch variation on live ocean waves'
  );
});

test('Phase 2 garage upgrades scale acceleration, topSpeed, handling, and boost stats', () => {
  const stock = computeBoatStats(CONFIG.defaultUpgrades, CONFIG.jetski);
  assert.equal(stock.baseMaxSpeed, CONFIG.jetski.baseMaxSpeed);
  assert.equal(stock.boostMaxSpeed, CONFIG.jetski.boostMaxSpeed);
  assert.equal(stock.acceleration, CONFIG.jetski.acceleration);
  assert.equal(stock.maxTurnRate, CONFIG.jetski.maxTurnRate);
  assert.equal(stock.driftGrip, CONFIG.jetski.driftGrip);
  assert.equal(stock.boostDuration, CONFIG.jetski.boostDuration);
  assert.equal(stock.boostCooldown, CONFIG.jetski.boostCooldown);

  const accelUp = computeBoatStats({ ...CONFIG.defaultUpgrades, acceleration: 3 }, CONFIG.jetski);
  assert.ok(accelUp.acceleration > stock.acceleration);
  assert.equal(accelUp.baseMaxSpeed, stock.baseMaxSpeed);

  const speedUp = computeBoatStats({ ...CONFIG.defaultUpgrades, topSpeed: 3 }, CONFIG.jetski);
  assert.ok(speedUp.baseMaxSpeed > stock.baseMaxSpeed);
  assert.ok(speedUp.boostMaxSpeed > stock.boostMaxSpeed);

  const handlingUp = computeBoatStats({ ...CONFIG.defaultUpgrades, handling: 3 }, CONFIG.jetski);
  assert.ok(handlingUp.maxTurnRate > stock.maxTurnRate);
  assert.ok(handlingUp.driftGrip > stock.driftGrip);

  const boostUp = computeBoatStats({ ...CONFIG.defaultUpgrades, boost: 3 }, CONFIG.jetski);
  assert.ok(boostUp.boostMaxSpeed > stock.boostMaxSpeed);
  assert.ok(boostUp.boostCooldown < stock.boostCooldown);
  assert.ok(boostUp.boostCooldown > 0);

  // Verify upgraded boat achieves higher cruise speed in actual physics step
  const stockBoat = createJetSkiState({ stats: stock });
  const maxBoat = createJetSkiState({
    stats: computeBoatStats(
      { acceleration: 5, topSpeed: 5, handling: 5, boost: 5 },
      CONFIG.jetski
    ),
  });
  simulateSteps(stockBoat, 5.0, { steer: 0, boost: false });
  simulateSteps(maxBoat, 5.0, { steer: 0, boost: false });
  assert.ok(
    maxBoat.speed > stockBoat.speed + 5,
    `Expected upgraded boat (${maxBoat.speed}) to be much faster than stock (${stockBoat.speed})`
  );
});
