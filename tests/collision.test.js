import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { resolveBoatCollisions, resolveIslandCollisions } from '../src/collision.js';

function approx(actual, expected, eps = 1e-5, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label ? `${label}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('resolveIslandCollisions is a no-op in open water and pushes penetrating boats outside radius + padding + boatRadius', () => {
  const islands = [{ x: 100, z: -50, radius: 20 }];
  const cfg = CONFIG.collision;
  const minDist = 20 + cfg.islandPadding + cfg.boatRadius;

  // Open water: far from island -> no-op
  const openBoat = { x: 0, z: 0, vx: 12, vz: -8, speed: Math.hypot(12, -8) };
  const openRes = resolveIslandCollisions(openBoat, islands, cfg);
  assert.equal(openRes.collided, false);
  assert.equal(openRes.island, null);
  assert.equal(openBoat.x, 0);
  assert.equal(openBoat.z, 0);
  assert.equal(openBoat.vx, 12);
  assert.equal(openBoat.vz, -8);

  // Penetrating boat moving directly inward toward island center along +X -> -X
  const hitBoat = {
    x: 100 + 15, // inside minDist (23.65)
    z: -50,
    vx: -20, // moving straight into island center
    vz: 4, // slight tangential component
    speed: Math.hypot(-20, 4),
  };
  const prevSpeed = hitBoat.speed;

  const hitRes = resolveIslandCollisions(hitBoat, islands, cfg);
  assert.equal(hitRes.collided, true);
  assert.equal(hitRes.island, islands[0]);

  // Pushed cleanly outside minDist along outward normal (+1, 0)
  const distAfter = Math.hypot(hitBoat.x - 100, hitBoat.z - -50);
  approx(distAfter, minDist, 1e-5, 'distance after push-out');
  approx(hitBoat.x, 100 + minDist, 1e-5, 'x pushed along outward normal');
  approx(hitBoat.z, -50, 1e-5, 'z unchanged on X-axis normal');

  // Inward velocity reflected outward with bounceFactor & scrubbed by speedKeep
  const expectedVx = (-20 - (1 + cfg.islandBounceFactor) * -20) * cfg.islandSpeedKeep;
  const expectedVz = 4 * cfg.islandSpeedKeep;
  assert.ok(hitBoat.vx > 0, 'inward velocity deflected outward');
  approx(hitBoat.vx, expectedVx, 1e-5, 'deflected vx');
  approx(hitBoat.vz, expectedVz, 1e-5, 'scrubbed tangential vz');
  approx(hitBoat.speed, Math.hypot(hitBoat.vx, hitBoat.vz), 1e-5, 'speed synced with velocity');
  assert.ok(hitBoat.speed < prevSpeed, 'speed scrubbed on island impact');
});

test('resolveIslandCollisions handles exact center overlap and empty inputs without NaN', () => {
  const islands = [{ x: 10, z: 10, radius: 12 }];
  const cfg = CONFIG.collision;
  const minDist = 12 + cfg.islandPadding + cfg.boatRadius;

  const centered = { x: 10, z: 10, vx: 0, vz: -10, speed: 10 };
  const res = resolveIslandCollisions(centered, islands, cfg);
  assert.equal(res.collided, true);
  assert.ok(Number.isFinite(centered.x) && Number.isFinite(centered.z));
  assert.ok(Number.isFinite(centered.vx) && Number.isFinite(centered.vz));
  approx(Math.hypot(centered.x - 10, centered.z - 10), minDist, 1e-5, 'pushed to minDist from center');

  assert.deepEqual(resolveIslandCollisions(null, islands, cfg), { collided: false, island: null });
  assert.deepEqual(resolveIslandCollisions(centered, [], cfg), { collided: false, island: null });
});

test('resolveBoatCollisions separates overlapping boats, applies elastic impulse, and tracks playerCollided', () => {
  const cfg = CONFIG.collision;
  const minDist = cfg.boatRadius * 2;

  // Player (index 0) and Rival (index 1) overlapping and moving toward each other along X
  const player = { x: 0, y: 0.2, z: 0, vx: 10, vz: 0, speed: 10 };
  const rival = { x: 1.5, y: 0.2, z: 0, vx: -10, vz: 0, speed: 10 };

  const res = resolveBoatCollisions([player, rival], cfg);
  assert.equal(res.collisions, 1);
  assert.equal(res.playerCollided, true);

  // Equally separated to minDist
  const distAfter = Math.hypot(rival.x - player.x, rival.z - player.z);
  approx(distAfter, minDist, 1e-5, 'separated to 2 * boatRadius');
  approx((player.x + rival.x) * 0.5, 0.75, 1e-5, 'midpoint preserved');

  // Approaching velocity receives opposing impulse
  assert.ok(player.vx < 10, 'player vx pushed back along -normal');
  assert.ok(rival.vx > -10, 'rival vx pushed forward along +normal');
  approx(player.speed, Math.hypot(player.vx, player.vz), 1e-5, 'player speed synced');
  approx(rival.speed, Math.hypot(rival.vx, rival.vz), 1e-5, 'rival speed synced');

  // Rival-to-rival collision does NOT set playerCollided
  const farPlayer = { x: -50, y: 0, z: -50, vx: 5, vz: 0, speed: 5 };
  const r1 = { x: 10, y: 0, z: 10, vx: 4, vz: 0, speed: 4 };
  const r2 = { x: 11, y: 0, z: 10, vx: -4, vz: 0, speed: 4 };

  const rivalOnlyRes = resolveBoatCollisions([farPlayer, r1, r2], cfg);
  assert.equal(rivalOnlyRes.collisions, 1);
  assert.equal(rivalOnlyRes.playerCollided, false);
  assert.equal(farPlayer.x, -50);
  assert.ok(Math.hypot(r2.x - r1.x, r2.z - r1.z) >= minDist - 1e-5);
});

test('resolveBoatCollisions skips pairs when airborne height difference exceeds 2.2', () => {
  const cfg = CONFIG.collision;

  // Same XZ coordinates, but boat A is flying 2.6m above boat B (> 2.2)
  const flyingPlayer = { x: 5, y: 2.8, z: 5, vx: 15, vz: 0, speed: 15 };
  const waterRival = { x: 5.5, y: 0.2, z: 5, vx: 12, vz: 0, speed: 12 };

  const airRes = resolveBoatCollisions([flyingPlayer, waterRival], cfg);
  assert.equal(airRes.collisions, 0);
  assert.equal(airRes.playerCollided, false);
  assert.equal(flyingPlayer.x, 5);
  assert.equal(waterRival.x, 5.5);

  // Within 2.2m vertical difference -> DOES collide
  const lowJumpPlayer = { x: 5, y: 2.0, z: 5, vx: 15, vz: 0, speed: 15 };
  const lowRes = resolveBoatCollisions([lowJumpPlayer, waterRival], cfg);
  assert.equal(lowRes.collisions, 1);
  assert.equal(lowRes.playerCollided, true);

  // Edge cases: fewer than 2 boats
  assert.deepEqual(resolveBoatCollisions([], cfg), { collisions: 0, playerCollided: false });
  assert.deepEqual(resolveBoatCollisions([flyingPlayer], cfg), { collisions: 0, playerCollided: false });
});
