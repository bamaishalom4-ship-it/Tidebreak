import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { getWaveHeight, getWaveNormal } from '../src/water.js';

test('getWaveHeight and getWaveNormal are deterministic', () => {
  const h1 = getWaveHeight(12.5, -34.2, 4.75);
  const h2 = getWaveHeight(12.5, -34.2, 4.75);
  assert.equal(h1, h2);

  const n1 = getWaveNormal(12.5, -34.2, 4.75);
  const n2 = getWaveNormal(12.5, -34.2, 4.75);
  assert.deepEqual(n1, n2);
});

test('getWaveHeight matches exact sine-sum wave equation', () => {
  const singleWave = [
    { dirX: 0.6, dirZ: -0.8, amplitude: 0.5, freq: 0.2, speed: 1.5, phase: 0.7 },
  ];
  const x = 10;
  const z = -15;
  const time = 2.4;

  const expected =
    0.5 * Math.sin(0.6 * x * 0.2 + -0.8 * z * 0.2 + time * 1.5 + 0.7);
  const actual = getWaveHeight(x, z, time, singleWave);

  assert.ok(
    Math.abs(actual - expected) < 1e-12,
    `Expected ${expected}, got ${actual}`
  );
});

test('getWaveHeight progresses over time at a fixed position', () => {
  const samples = [];
  for (let i = 0; i < 12; i++) {
    samples.push(getWaveHeight(5, -10, i * 0.35));
  }
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  assert.ok(
    max - min > 0.2,
    `Expected wave height to vary over time, got range ${max - min}`
  );
});

test('getWaveHeight varies spatially at a fixed time', () => {
  const samples = [];
  for (let x = -40; x <= 40; x += 10) {
    for (let z = -40; z <= 40; z += 10) {
      samples.push(getWaveHeight(x, z, 1.25));
    }
  }
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  assert.ok(
    max - min > 0.3,
    `Expected wave height to vary spatially, got range ${max - min}`
  );
});

test('getWaveHeight is bounded by the sum of wave amplitudes', () => {
  const maxAmplitude = CONFIG.water.waves.reduce(
    (sum, w) => sum + Math.abs(w.amplitude),
    0
  );
  assert.ok(maxAmplitude > 0);

  for (let t = 0; t <= 10; t += 1.25) {
    for (let x = -120; x <= 120; x += 17) {
      for (let z = -120; z <= 120; z += 19) {
        const h = getWaveHeight(x, z, t);
        assert.ok(Number.isFinite(h), `Height should be finite, got ${h}`);
        assert.ok(
          Math.abs(h) <= maxAmplitude + 1e-9,
          `Height ${h} exceeded amplitude sum ${maxAmplitude}`
        );
      }
    }
  }
});

test('zero-wave case returns 0 height and upward unit normal', () => {
  assert.equal(getWaveHeight(15, -22, 3.1, []), 0);
  const nEmpty = getWaveNormal(15, -22, 3.1, []);
  assert.equal(nEmpty.x, 0);
  assert.equal(nEmpty.y, 1);
  assert.equal(nEmpty.z, 0);

  const zeroAmpWaves = [
    { dirX: 1, dirZ: 0, amplitude: 0, freq: 0.2, speed: 2.0, phase: 0.5 },
  ];
  assert.equal(getWaveHeight(8, 9, 1.5, zeroAmpWaves), 0);
  const nZero = getWaveNormal(8, 9, 1.5, zeroAmpWaves);
  assert.ok(Math.abs(nZero.x) < 1e-12);
  assert.ok(Math.abs(nZero.y - 1) < 1e-12);
  assert.ok(Math.abs(nZero.z) < 1e-12);
});

test('getWaveNormal returns unit-length upward normal consistent with surface gradient', () => {
  const eps = 1e-4;
  for (let t = 0; t <= 4; t += 1.0) {
    for (let x = -30; x <= 30; x += 15) {
      for (let z = -30; z <= 30; z += 15) {
        const n = getWaveNormal(x, z, t);
        const len = Math.hypot(n.x, n.y, n.z);

        assert.ok(
          Math.abs(len - 1) < 1e-6,
          `Normal length should be ~1, got ${len}`
        );
        assert.ok(n.y > 0, `Normal should point upward (y > 0), got ${n.y}`);

        // Compare analytical normal against finite-difference partial derivatives
        const dhdx =
          (getWaveHeight(x + eps, z, t) - getWaveHeight(x - eps, z, t)) /
          (2 * eps);
        const dhdz =
          (getWaveHeight(x, z + eps, t) - getWaveHeight(x, z - eps, t)) /
          (2 * eps);

        const slopeX = -n.x / n.y;
        const slopeZ = -n.z / n.y;

        assert.ok(
          Math.abs(slopeX - dhdx) < 1e-4,
          `dh/dx mismatch at (${x},${z},${t}): analytical=${slopeX}, fd=${dhdx}`
        );
        assert.ok(
          Math.abs(slopeZ - dhdz) < 1e-4,
          `dh/dz mismatch at (${x},${z},${t}): analytical=${slopeZ}, fd=${dhdz}`
        );
      }
    }
  }
});
