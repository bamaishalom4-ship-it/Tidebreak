import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { evaluateRampContact } from '../src/ramps.js';

function approx(actual, expected, eps = 1e-6, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label ? `${label}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('evaluateRampContact returns off-ramp defaults when outside all ramps', () => {
  const baseWaveY = 0.42;
  const res = evaluateRampContact(500, 500, 0, -20, CONFIG.ramps, baseWaveY);

  assert.equal(res.onRamp, false);
  assert.equal(res.ramp, null);
  assert.equal(res.surfaceY, baseWaveY);
  assert.equal(res.slopeAngle, 0);
  assert.equal(res.launchSpeedY, 0);
  assert.equal(res.nearLip, false);

  // Just outside lateral width of ramp-straight (x=0, z=-48, width=8.5 => halfW=4.25)
  const sideMiss = evaluateRampContact(4.5, -48, 0, -25, CONFIG.ramps, 0);
  assert.equal(sideMiss.onRamp, false);

  // Just before entry edge (length=13 => halfL=6.5, heading 0 => entry at z=-41.5)
  const beforeEntry = evaluateRampContact(0, -41.0, 0, -25, CONFIG.ramps, 0);
  assert.equal(beforeEntry.onRamp, false);
});

test('evaluateRampContact computes elevation profile and slopeAngle along heading-0 ramp', () => {
  const ramp = CONFIG.ramps[0]; // ramp-straight: x=0, z=-48, heading=0, length=13, width=8.5, height=3.1
  const halfL = ramp.length * 0.5;
  const expectedSlope = Math.atan2(ramp.height, ramp.length);
  const baseWaveY = 0.35;

  // Entry edge (u = -halfL => z = ramp.z + halfL)
  const entry = evaluateRampContact(ramp.x, ramp.z + halfL, 0, -20, [ramp], baseWaveY);
  assert.equal(entry.onRamp, true);
  assert.equal(entry.ramp, ramp);
  approx(entry.progress, 0, 1e-6, 'entry progress');
  approx(entry.surfaceY, baseWaveY, 1e-6, 'entry surfaceY');
  approx(entry.slopeAngle, expectedSlope, 1e-6, 'entry slopeAngle');
  assert.equal(entry.nearLip, false);
  assert.equal(entry.launchSpeedY, 0);

  // Center (u = 0 => progress = 0.5)
  const mid = evaluateRampContact(ramp.x, ramp.z, 0, -20, [ramp], baseWaveY);
  assert.equal(mid.onRamp, true);
  approx(mid.progress, 0.5, 1e-6, 'mid progress');
  approx(mid.surfaceY, baseWaveY + ramp.height * 0.5, 1e-6, 'mid surfaceY');
  approx(mid.slopeAngle, expectedSlope, 1e-6, 'mid slopeAngle');
  assert.equal(mid.nearLip, false);
  assert.equal(mid.launchSpeedY, 0);

  // Launch lip (u = +halfL => z = ramp.z - halfL)
  const lip = evaluateRampContact(ramp.x, ramp.z - halfL, 0, -25, [ramp], baseWaveY);
  assert.equal(lip.onRamp, true);
  approx(lip.progress, 1.0, 1e-6, 'lip progress');
  approx(lip.surfaceY, baseWaveY + ramp.height, 1e-6, 'lip surfaceY');
  approx(lip.slopeAngle, expectedSlope, 1e-6, 'lip slopeAngle');
  assert.equal(lip.nearLip, true);
  assert.ok(lip.launchSpeedY >= 8.5, `Expected launchSpeedY >= 8.5, got ${lip.launchSpeedY}`);
});

test('evaluateRampContact lip launch requires forward speed > 6 and scales with speed', () => {
  const ramp = CONFIG.ramps[0];
  // Position at progress = 0.9 (u = 0.4 * length)
  const uTarget = 0.4 * ramp.length;
  const zNearLip = ramp.z - uTarget; // heading 0 => fwd = (0, -1)

  // Too slow (vFwd = 5 <= 6): on ramp, but NOT nearLip launch
  const slow = evaluateRampContact(ramp.x, zNearLip, 0, -5, [ramp], 0);
  assert.equal(slow.onRamp, true);
  assert.ok(slow.progress >= 0.84);
  assert.equal(slow.nearLip, false);
  assert.equal(slow.launchSpeedY, 0);

  // Moving backward down the ramp (vFwd = -20): NOT nearLip launch
  const reverse = evaluateRampContact(ramp.x, zNearLip, 0, 20, [ramp], 0);
  assert.equal(reverse.onRamp, true);
  assert.equal(reverse.nearLip, false);
  assert.equal(reverse.launchSpeedY, 0);

  // Cruise speed (vFwd = 20) vs boost speed (vFwd = 40)
  const cruise = evaluateRampContact(ramp.x, zNearLip, 0, -20, [ramp], 0);
  const boost = evaluateRampContact(ramp.x, zNearLip, 0, -40, [ramp], 0);
  assert.equal(cruise.nearLip, true);
  assert.equal(boost.nearLip, true);
  assert.ok(cruise.launchSpeedY >= 8.5);
  assert.ok(
    boost.launchSpeedY > cruise.launchSpeedY,
    `Expected boost launch (${boost.launchSpeedY}) > cruise launch (${cruise.launchSpeedY})`
  );
});

test('evaluateRampContact respects arbitrary ramp headings for local coordinates and velocity', () => {
  // Test every rotated ramp in CONFIG.ramps
  for (const ramp of CONFIG.ramps) {
    const fwdX = -Math.sin(ramp.heading);
    const fwdZ = -Math.cos(ramp.heading);
    const rightX = Math.cos(ramp.heading);
    const rightZ = -Math.sin(ramp.heading);

    // Point near lip along ramp's own heading, slightly off-center laterally (within halfWidth)
    const u = ramp.length * 0.42; // progress = 0.92
    const v = ramp.width * 0.25;
    const wx = ramp.x + fwdX * u + rightX * v;
    const wz = ramp.z + fwdZ * u + rightZ * v;

    // Velocity aligned with ramp forward direction at 28 u/s
    const speed = 28;
    const hit = evaluateRampContact(wx, wz, fwdX * speed, fwdZ * speed, CONFIG.ramps, 0.2);

    assert.equal(hit.onRamp, true, `Expected hit on ${ramp.id}`);
    assert.equal(hit.ramp.id, ramp.id);
    approx(hit.u, u, 1e-5, `${ramp.id} u`);
    approx(hit.v, v, 1e-5, `${ramp.id} v`);
    approx(hit.progress, 0.92, 1e-5, `${ramp.id} progress`);
    approx(hit.surfaceY, 0.2 + 0.92 * ramp.height, 1e-5, `${ramp.id} surfaceY`);
    assert.equal(hit.nearLip, true, `${ramp.id} nearLip`);
    assert.ok(hit.launchSpeedY >= 8.5, `${ramp.id} launchSpeedY`);

    // Velocity perpendicular to ramp should NOT launch (vFwd == 0)
    const sideways = evaluateRampContact(
      wx,
      wz,
      rightX * speed,
      rightZ * speed,
      CONFIG.ramps,
      0.2
    );
    assert.equal(sideways.onRamp, true);
    assert.equal(sideways.nearLip, false, `${ramp.id} sideways should not launch`);
    assert.equal(sideways.launchSpeedY, 0);
  }
});
