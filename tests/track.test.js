import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import {
  buildTrackData,
  checkCheckpointCrossing,
  computeRacerProgress,
  createRaceProgress,
  rankRacers,
} from '../src/track.js';

function approx(actual, expected, eps = 1e-6, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label ? `${label}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('buildTrackData builds closed loop checkpoints with consistent tangents, headings, and lengths', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const count = CONFIG.track.waypoints.length;

  assert.equal(track.checkpoints.length, count);
  assert.ok(track.totalLength > 0);

  let sumLen = 0;
  for (let i = 0; i < count; i += 1) {
    const cp = track.checkpoints[i];
    const curr = CONFIG.track.waypoints[i];
    const next = CONFIG.track.waypoints[(i + 1) % count];

    assert.equal(cp.index, i);
    assert.equal(cp.x, curr.x);
    assert.equal(cp.z, curr.z);

    // Tangent is unit vector pointing toward next waypoint (closed loop wraps last -> 0)
    const expectedDx = next.x - curr.x;
    const expectedDz = next.z - curr.z;
    const expectedLen = Math.hypot(expectedDx, expectedDz);
    approx(cp.segmentLength, expectedLen, 1e-6, `cp[${i}].segmentLength`);
    approx(cp.cumulativeDist, sumLen, 1e-6, `cp[${i}].cumulativeDist`);
    sumLen += expectedLen;

    const tanMag = Math.hypot(cp.tangentX, cp.tangentZ);
    approx(tanMag, 1, 1e-6, `cp[${i}] unit tangent`);

    // Heading convention: heading 0 faces -Z => tangent = (-sin(h), -cos(h))
    approx(-Math.sin(cp.heading), cp.tangentX, 1e-6, `cp[${i}] heading->tangentX`);
    approx(-Math.cos(cp.heading), cp.tangentZ, 1e-6, `cp[${i}] heading->tangentZ`);

    // Right vector is unit and orthogonal to tangent: right = (cos(h), -sin(h))
    approx(Math.cos(cp.heading), cp.rightX, 1e-6, `cp[${i}] rightX`);
    approx(-Math.sin(cp.heading), cp.rightZ, 1e-6, `cp[${i}] rightZ`);
    approx(
      cp.tangentX * cp.rightX + cp.tangentZ * cp.rightZ,
      0,
      1e-6,
      `cp[${i}] tangent dot right`
    );
  }

  // Gate 0 starts along -Z (heading 0) on Coral Bay Circuit
  approx(track.checkpoints[0].heading, 0, 1e-6, 'Gate 0 heading');
  approx(track.totalLength, sumLen, 1e-6, 'totalLength');

  // Empty waypoints safety
  const empty = buildTrackData([]);
  assert.deepEqual(empty, { checkpoints: [], totalLength: 0 });
});

test('checkCheckpointCrossing distinguishes first Gate 0 start vs lap completion and detects 3-lap finish', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const count = track.checkpoints.length;
  const totalLaps = 3;
  const progress = createRaceProgress(totalLaps, count);

  assert.equal(progress.lap, 1);
  assert.equal(progress.nextCheckpoint, 0);
  assert.equal(progress.checkpointsPassed, 0);
  assert.equal(progress.finished, false);
  assert.equal(progress.finishTime, null);

  function crossGate(cpIndex, raceTime) {
    const cp = track.checkpoints[cpIndex];
    const prevX = cp.x - cp.tangentX * 4;
    const prevZ = cp.z - cp.tangentZ * 4;
    const currX = cp.x + cp.tangentX * 4;
    const currZ = cp.z + cp.tangentZ * 4;
    return checkCheckpointCrossing(
      progress,
      prevX,
      prevZ,
      currX,
      currZ,
      track,
      raceTime,
      CONFIG.track.gateWidth,
      CONFIG.track.gateCatchRadius
    );
  }

  // Crossing Gate 1 out of order should NOT trigger
  const outOfOrder = crossGate(1, 0.5);
  assert.equal(outOfOrder.crossed, false);
  assert.equal(progress.nextCheckpoint, 0);
  assert.equal(progress.checkpointsPassed, 0);

  // First crossing of Gate 0 starts Lap 1 (NOT a lap completion!)
  const startEvent = crossGate(0, 1.0);
  assert.equal(startEvent.crossed, true);
  assert.equal(startEvent.lapCompleted, false);
  assert.equal(startEvent.raceFinished, false);
  assert.equal(startEvent.checkpointIndex, 0);
  assert.equal(progress.lap, 1);
  assert.equal(progress.checkpointsPassed, 1);
  assert.equal(progress.nextCheckpoint, 1);
  assert.equal(progress.lapTimes.length, 0);

  // Complete 3 full laps
  let time = 1.0;
  for (let lap = 1; lap <= totalLaps; lap += 1) {
    // Pass Gates 1..count-1
    for (let i = 1; i < count; i += 1) {
      time += 2.0;
      const ev = crossGate(i, time);
      assert.equal(ev.crossed, true, `Lap ${lap} Gate ${i} should cross`);
      assert.equal(ev.lapCompleted, false);
      assert.equal(ev.raceFinished, false);
      assert.equal(ev.checkpointIndex, i);
    }
    assert.equal(progress.nextCheckpoint, 0);

    // Cross Gate 0 to complete the lap
    time += 2.0;
    const lapEv = crossGate(0, time);
    assert.equal(lapEv.crossed, true);
    assert.equal(lapEv.lapCompleted, true);
    assert.equal(lapEv.checkpointIndex, 0);
    assert.equal(progress.lapTimes.length, lap);

    if (lap < totalLaps) {
      assert.equal(lapEv.raceFinished, false);
      assert.equal(progress.finished, false);
      assert.equal(progress.lap, lap + 1);
      assert.equal(progress.nextCheckpoint, 1);
    } else {
      assert.equal(lapEv.raceFinished, true);
      assert.equal(progress.finished, true);
      assert.equal(progress.finishTime, time);
      assert.equal(progress.lap, totalLaps);
    }
  }

  // Verify recorded lap times sum to total race time
  const totalRecorded = progress.lapTimes.reduce((sum, v) => sum + v, 0);
  approx(totalRecorded, progress.finishTime, 1e-6, 'sum of lapTimes');

  // Further gate crossings after finish are ignored
  const afterFinish = crossGate(0, time + 5.0);
  assert.equal(afterFinish.crossed, false);
  assert.equal(afterFinish.raceFinished, false);
  assert.equal(progress.finishTime, time);
});

test('checkCheckpointCrossing rejects off-width misses and reverse crossings, catches fast tunneling', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const cp0 = track.checkpoints[0];

  // Miss wide outside both gateWidth/2 and catchRadius
  const pMiss = createRaceProgress(3, track.checkpoints.length);
  const wideOffset = CONFIG.track.gateWidth + CONFIG.track.gateCatchRadius + 10;
  const missEv = checkCheckpointCrossing(
    pMiss,
    cp0.x + cp0.rightX * wideOffset - cp0.tangentX * 4,
    cp0.z + cp0.rightZ * wideOffset - cp0.tangentZ * 4,
    cp0.x + cp0.rightX * wideOffset + cp0.tangentX * 4,
    cp0.z + cp0.rightZ * wideOffset + cp0.tangentZ * 4,
    track,
    1.0
  );
  assert.equal(missEv.crossed, false);
  assert.equal(pMiss.checkpointsPassed, 0);

  // Moving backward across gate plane should NOT cross
  const pRev = createRaceProgress(3, track.checkpoints.length);
  const revEv = checkCheckpointCrossing(
    pRev,
    cp0.x + cp0.tangentX * 4,
    cp0.z + cp0.tangentZ * 4,
    cp0.x - cp0.tangentX * 4,
    cp0.z - cp0.tangentZ * 4,
    track,
    1.0
  );
  assert.equal(revEv.crossed, false);

  // Fast step passing near gate center (within catchRadius, already past plane) still catches
  const pFast = createRaceProgress(3, track.checkpoints.length);
  const fastEv = checkCheckpointCrossing(
    pFast,
    cp0.x + cp0.tangentX * 2,
    cp0.z + cp0.tangentZ * 2,
    cp0.x + cp0.tangentX * 6,
    cp0.z + cp0.tangentZ * 6,
    track,
    1.5
  );
  assert.equal(fastEv.crossed, true);
  assert.equal(pFast.checkpointsPassed, 1);
});

test('computeRacerProgress increases smoothly toward nextCheckpoint and clamps within [0, 0.999]', () => {
  const track = buildTrackData(CONFIG.track.waypoints);
  const progress = createRaceProgress(3, track.checkpoints.length);

  // Pass Gate 0 so nextCheckpoint is Gate 1 (from (0,-12) -> (0,-78))
  const cp0 = track.checkpoints[0];
  const cp1 = track.checkpoints[1];
  checkCheckpointCrossing(
    progress,
    cp0.x - cp0.tangentX * 2,
    cp0.z - cp0.tangentZ * 2,
    cp0.x + cp0.tangentX * 2,
    cp0.z + cp0.tangentZ * 2,
    track,
    0.5
  );
  assert.equal(progress.checkpointsPassed, 1);
  assert.equal(progress.nextCheckpoint, 1);

  const atStart = computeRacerProgress({ x: cp0.x, z: cp0.z }, progress, track);
  const atMid = computeRacerProgress(
    { x: (cp0.x + cp1.x) * 0.5, z: (cp0.z + cp1.z) * 0.5 },
    progress,
    track
  );
  const nearNext = computeRacerProgress({ x: cp1.x, z: cp1.z }, progress, track);
  const farBehind = computeRacerProgress(
    { x: cp0.x - cp0.tangentX * 500, z: cp0.z - cp0.tangentZ * 500 },
    progress,
    track
  );

  approx(atStart, 1.0, 1e-5, 'at prev checkpoint');
  approx(atMid, 1.5, 1e-5, 'halfway to next checkpoint');
  approx(nearNext, 1.999, 1e-5, 'clamped at 0.999');
  approx(farBehind, 1.0, 1e-5, 'clamped at 0 fraction when far');
  assert.ok(atStart < atMid && atMid < nearNext);

  // Finished racer returns checkpointsPassed cleanly
  progress.finished = true;
  assert.equal(computeRacerProgress({ x: 999, z: 999 }, progress, track), progress.checkpointsPassed);
});

test('rankRacers orders finished racers by lowest finishTime ahead of unfinished racers by highest progress', () => {
  const input = [
    { id: 'racerA', progress: 28.4, finished: false, finishTime: null },
    { id: 'racerB', progress: 31.0, finished: true, finishTime: 64.2 },
    { id: 'racerC', progress: 29.8, finished: false, finishTime: null },
    { id: 'racerD', progress: 31.0, finished: true, finishTime: 61.5 },
  ];

  const ranked = rankRacers(input);

  // Input array is not mutated
  assert.equal(input[0].id, 'racerA');
  assert.equal(input[0].rank, undefined);

  assert.deepEqual(
    ranked.map((r) => ({ id: r.id, rank: r.rank })),
    [
      { id: 'racerD', rank: 1 },
      { id: 'racerB', rank: 2 },
      { id: 'racerC', rank: 3 },
      { id: 'racerA', rank: 4 },
    ]
  );

  // Tie on finishTime falls back to higher progress
  const tied = rankRacers([
    { id: 'lowProg', progress: 30.2, finished: true, finishTime: 60.0 },
    { id: 'highProg', progress: 31.0, finished: true, finishTime: 60.0 },
  ]);
  assert.equal(tied[0].id, 'highProg');
  assert.equal(tied[0].rank, 1);
  assert.equal(tied[1].id, 'lowProg');
  assert.equal(tied[1].rank, 2);

  // Empty / invalid input
  assert.deepEqual(rankRacers([]), []);
  assert.deepEqual(rankRacers(null), []);
});

test('all 3 Phase 3 tracks build valid closed loops with 10 gates, 4 ramps, and safe island clearance', () => {
  const expectedIds = ['coral-bay', 'sunset-atoll', 'storm-cove'];
  assert.deepEqual(
    CONFIG.tracks.map((t) => t.id),
    expectedIds
  );

  const islands = CONFIG.scenery.islands;
  const minClearanceBuffer =
    (CONFIG.collision?.islandPadding ?? 2.2) + (CONFIG.collision?.boatRadius ?? 1.45);

  for (const trackSpec of CONFIG.tracks) {
    assert.equal(trackSpec.waypoints.length, 10, `${trackSpec.id}: expected 10 waypoints`);
    assert.equal(trackSpec.ramps.length, 4, `${trackSpec.id}: expected 4 ramps`);
    assert.ok(trackSpec.laps >= 1, `${trackSpec.id}: expected >= 1 lap`);
    assert.ok(trackSpec.rewardMultiplier >= 1.0, `${trackSpec.id}: rewardMultiplier >= 1`);

    const built = buildTrackData(trackSpec.waypoints);
    assert.equal(built.checkpoints.length, 10, `${trackSpec.id}: expected 10 built gates`);
    assert.ok(built.totalLength > 300, `${trackSpec.id}: expected valid loop length > 300`);

    let sumLen = 0;
    for (let i = 0; i < built.checkpoints.length; i += 1) {
      const cp = built.checkpoints[i];
      const tanMag = Math.hypot(cp.tangentX, cp.tangentZ);
      const rightMag = Math.hypot(cp.rightX, cp.rightZ);
      approx(tanMag, 1, 1e-6, `${trackSpec.id} cp[${i}] unit tangent`);
      approx(rightMag, 1, 1e-6, `${trackSpec.id} cp[${i}] unit right`);
      approx(
        cp.tangentX * cp.rightX + cp.tangentZ * cp.rightZ,
        0,
        1e-6,
        `${trackSpec.id} cp[${i}] orthogonal basis`
      );
      assert.ok(cp.segmentLength > 10, `${trackSpec.id} cp[${i}] segmentLength > 10`);
      sumLen += cp.segmentLength;

      // Verify safe clearance outside every island radius + collision buffer
      for (const island of islands) {
        const dist = Math.hypot(cp.x - island.x, cp.z - island.z);
        const minSafe = island.radius + minClearanceBuffer;
        assert.ok(
          dist > minSafe,
          `${trackSpec.id} waypoint[${i}] (${cp.x},${cp.z}) too close to island (${island.x},${island.z}, r=${island.radius}): dist=${dist.toFixed(2)} <= ${minSafe.toFixed(2)}`
        );
      }
    }

    approx(built.totalLength, sumLen, 1e-6, `${trackSpec.id} closed loop totalLength`);

    // Verify all 4 ramps have valid dimensions and sit outside every island radius
    for (const ramp of trackSpec.ramps) {
      assert.ok(ramp.length > 0 && ramp.width > 0 && ramp.height > 0, `${trackSpec.id} ramp ${ramp.id} valid dims`);
      for (const island of islands) {
        const dist = Math.hypot(ramp.x - island.x, ramp.z - island.z);
        assert.ok(
          dist > island.radius,
          `${trackSpec.id} ramp ${ramp.id} overlaps island (${island.x},${island.z})`
        );
      }
    }
  }
});
