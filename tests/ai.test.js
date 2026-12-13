import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { buildTrackData, checkCheckpointCrossing } from '../src/track.js';
import { computeBoatStats, stepJetSkiPhysics } from '../src/jetski.js';
import { computeAiInput, createRivalDriver } from '../src/ai.js';

function approx(actual, expected, eps = 1e-5, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label ? `${label}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('createRivalDriver initializes grid positions, headings, progress, and upgraded stats', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const startGate = track.checkpoints[0]; // x=0, z=-12, heading=0

  const drivers = CONFIG.rivals.roster.map((spec) =>
    createRivalDriver(spec, track, CONFIG)
  );

  assert.equal(drivers.length, CONFIG.rivals.roster.length);

  drivers.forEach((rival, idx) => {
    const spec = CONFIG.rivals.roster[idx];
    assert.equal(rival.id, spec.id);
    assert.equal(rival.name, spec.name);
    assert.equal(rival.laneOffset, spec.laneOffset);
    assert.equal(rival.skill, spec.skill);

    // Gate 0 heading is 0 (-Z forward), grid origin is 12 units behind gate -> (0, 0)
    // startX = 0 + offsetX, startZ = 0 + offsetZ
    approx(rival.state.x, spec.startOffset.x, 1e-5, `${spec.id} startX`);
    approx(rival.state.z, spec.startOffset.z, 1e-5, `${spec.id} startZ`);
    approx(rival.state.heading, startGate.heading, 1e-5, `${spec.id} heading`);

    // Progress starts at Lap 1, Gate 0
    assert.equal(rival.progress.lap, 1);
    assert.equal(rival.progress.totalLaps, CONFIG.track.laps);
    assert.equal(rival.progress.nextCheckpoint, 0);
    assert.equal(rival.progress.checkpointsPassed, 0);
    assert.equal(rival.progress.finished, false);

    // Upgraded stats match computeBoatStats(spec.upgrades)
    const expectedStats = computeBoatStats(spec.upgrades, CONFIG.jetski);
    approx(
      rival.baseStats.baseMaxSpeed,
      expectedStats.baseMaxSpeed,
      1e-6,
      `${spec.id} baseMaxSpeed`
    );
    approx(
      rival.state.stats.acceleration,
      expectedStats.acceleration,
      1e-6,
      `${spec.id} acceleration`
    );
  });
});

test('computeAiInput steers left and right toward checkpoints and clamps to [-1, 1]', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  // Use VEX (laneOffset = 0) so lateral offset does not skew pure left/right check
  const vexSpec = CONFIG.rivals.roster.find((r) => r.id === 'vex');
  const rival = createRivalDriver(vexSpec, track, CONFIG);
  rival.progress.nextCheckpoint = 1; // cp[1] is at (0, -78), heading = 0

  // Place boat at (-40, -30) facing -Z -> target (0, -78) is to the RIGHT (+X) -> positive steer
  rival.state.x = -40;
  rival.state.z = -30;
  rival.state.heading = 0;
  const rightInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.ok(
    rightInput.steer > 0.25 && rightInput.steer <= 1,
    `Expected positive (right) steer, got ${rightInput.steer}`
  );

  // Place boat at (+40, -30) facing -Z -> target (0, -78) is to the LEFT (-X) -> negative steer
  rival.state.x = 40;
  rival.state.z = -30;
  rival.state.heading = 0;
  const leftInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.ok(
    leftInput.steer < -0.25 && leftInput.steer >= -1,
    `Expected negative (left) steer, got ${leftInput.steer}`
  );

  // Boat facing completely away from target -> steer stays clamped in [-1, 1]
  rival.state.x = 0;
  rival.state.z = -30;
  rival.state.heading = Math.PI;
  const extremeInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.ok(extremeInput.steer >= -1 && extremeInput.steer <= 1);
});

test('computeAiInput activates boost on straights and suppresses boost in sharp turns or cooldown', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const vexSpec = CONFIG.rivals.roster.find((r) => r.id === 'vex');
  const rival = createRivalDriver(vexSpec, track, CONFIG);

  // Align dead-straight with Gate 1 at (0, -78)
  rival.progress.nextCheckpoint = 1;
  rival.state.x = 0;
  rival.state.z = -20;
  rival.state.heading = 0;
  rival.state.boostReady = true;
  rival.state.boostActive = false;
  rival.state.airborne = false;

  const straightInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.ok(
    Math.abs(straightInput.steer) < CONFIG.rivals.boostStraightThreshold,
    `Expected straight steer < ${CONFIG.rivals.boostStraightThreshold}, got ${straightInput.steer}`
  );
  assert.equal(straightInput.boost, true, 'Expected boost activation on straight');

  // Sharp turn: place far to the side so |steer| exceeds boostStraightThreshold
  rival.state.x = -50;
  rival.state.z = -65;
  const cornerInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.ok(Math.abs(cornerInput.steer) >= CONFIG.rivals.boostStraightThreshold);
  assert.equal(cornerInput.boost, false, 'Should not boost during sharp turn');

  // Boost on cooldown: boost must be false even when aligned straight
  rival.state.x = 0;
  rival.state.z = -20;
  rival.state.boostReady = false;
  const cooldownInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.equal(cooldownInput.boost, false, 'Should not boost while on cooldown');

  // Airborne: boost must be false even when boostReady
  rival.state.boostReady = true;
  rival.state.airborne = true;
  const airInput = computeAiInput(rival, track, 0, 0, CONFIG.rivals);
  assert.equal(airInput.boost, false, 'Should not trigger boost while airborne');
});

test('computeAiInput keeps rubber-band baseMaxSpeed strictly within configured bounds', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const kaiSpec = CONFIG.rivals.roster[0];
  const rival = createRivalDriver(kaiSpec, track, CONFIG);

  const nominal = rival.baseStats.baseMaxSpeed * rival.skill;
  const minBound = CONFIG.rivals.rubberBandMinScale * nominal;
  const maxBound = CONFIG.rivals.rubberBandMaxBoost * nominal;

  // Player way ahead -> rival gets catch-up boost, capped at maxBound
  computeAiInput(rival, track, 25, 1.0, CONFIG.rivals);
  const catchupSpeed = rival.state.stats.baseMaxSpeed;
  approx(catchupSpeed, maxBound, 1e-5, 'catch-up upper bound');

  // Player way behind -> rival eases off, floored at minBound
  rival.progress.checkpointsPassed = 20;
  computeAiInput(rival, track, 0, 1.0, CONFIG.rivals);
  const easedSpeed = rival.state.stats.baseMaxSpeed;
  approx(easedSpeed, minBound, 1e-5, 'rubber-band lower bound');

  assert.ok(catchupSpeed > easedSpeed);
  assert.ok(easedSpeed >= minBound - 1e-6);
  assert.ok(catchupSpeed <= maxBound + 1e-6);
});

test('AI rival navigates multiple checkpoints smoothly under jet-ski physics', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const rival = createRivalDriver(CONFIG.rivals.roster[0], track, CONFIG);
  const dt = 1 / 60;
  let t = 0;

  for (let step = 0; step < 60 * 14; step += 1) {
    t += dt;
    const prevX = rival.state.x;
    const prevZ = rival.state.z;
    const aiInput = computeAiInput(rival, track, 2.0, t, CONFIG.rivals);
    stepJetSkiPhysics(rival.state, aiInput, dt, () => 0, t, CONFIG.jetski);
    checkCheckpointCrossing(
      rival.progress,
      prevX,
      prevZ,
      rival.state.x,
      rival.state.z,
      track,
      t,
      CONFIG.track.gateWidth,
      CONFIG.track.gateCatchRadius
    );
  }

  assert.ok(
    rival.progress.checkpointsPassed >= 4,
    `Expected AI rival to pass at least 4 checkpoints in 14s, passed ${rival.progress.checkpointsPassed}`
  );
  assert.ok(Number.isFinite(rival.state.x) && Number.isFinite(rival.state.z));
});
