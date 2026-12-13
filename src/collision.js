import { CONFIG } from './config.js';

/**
 * Tidebreak — Phase 3 Collision System
 *
 * Pure JS (zero DOM/WebGL) shoreline & boat-to-boat elastic separation.
 */

function clampBoatSpeed(boat) {
  const vx = Number(boat.vx) || 0;
  const vz = Number(boat.vz) || 0;
  const speed = Math.hypot(vx, vz);
  const maxAllowed =
    (boat.stats?.boostMaxSpeed || CONFIG.jetski.boostMaxSpeed || 40) * 1.15;

  if (speed > maxAllowed && speed > 1e-6) {
    const scale = maxAllowed / speed;
    boat.vx = vx * scale;
    boat.vz = vz * scale;
    boat.speed = maxAllowed;
  } else {
    boat.vx = vx;
    boat.vz = vz;
    boat.speed = speed;
  }
}

/**
 * Resolve collisions between a boat and circular island shorelines.
 * Pushes penetrating boats cleanly outside `radius + islandPadding + boatRadius`
 * and smoothly deflects inward velocity outward with speed scrub.
 */
export function resolveIslandCollisions(
  boatState,
  islands = CONFIG.scenery.islands,
  config = CONFIG.collision
) {
  if (!boatState || !Array.isArray(islands) || islands.length === 0) {
    return { collided: false, island: null };
  }

  const cfg = config || CONFIG.collision;
  const boatRadius = Number.isFinite(cfg.boatRadius)
    ? cfg.boatRadius
    : CONFIG.collision.boatRadius ?? 1.45;
  const islandPadding = Number.isFinite(cfg.islandPadding)
    ? cfg.islandPadding
    : CONFIG.collision.islandPadding ?? 2.2;
  const bounceFactor = Number.isFinite(cfg.islandBounceFactor)
    ? cfg.islandBounceFactor
    : CONFIG.collision.islandBounceFactor ?? 0.45;
  const speedKeep = Number.isFinite(cfg.islandSpeedKeep)
    ? cfg.islandSpeedKeep
    : CONFIG.collision.islandSpeedKeep ?? 0.72;

  let collided = false;
  let hitIsland = null;

  for (let i = 0; i < islands.length; i += 1) {
    const island = islands[i];
    if (!island) continue;

    const ix = Number(island.x) || 0;
    const iz = Number(island.z) || 0;
    const radius = Number.isFinite(island.radius) && island.radius > 0 ? island.radius : 20;
    const minDist = radius + islandPadding + boatRadius;

    const dx = boatState.x - ix;
    const dz = boatState.z - iz;
    const distSq = dx * dx + dz * dz;

    if (distSq < minDist * minDist) {
      let nx = 1;
      let nz = 0;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
      } else {
        const vx = Number(boatState.vx) || 0;
        const vz = Number(boatState.vz) || 0;
        const vMag = Math.hypot(vx, vz);
        if (vMag > 1e-4) {
          nx = -vx / vMag;
          nz = -vz / vMag;
        }
      }

      // Push boat cleanly outside shoreline radius
      boatState.x = ix + nx * minDist;
      boatState.z = iz + nz * minDist;

      // Deflect inward velocity outward smoothly and apply speed scrub
      let vx = Number(boatState.vx) || 0;
      let vz = Number(boatState.vz) || 0;
      const vn = vx * nx + vz * nz;

      if (vn < 0) {
        vx = (vx - (1 + bounceFactor) * vn * nx) * speedKeep;
        vz = (vz - (1 + bounceFactor) * vn * nz) * speedKeep;
      }

      boatState.vx = vx;
      boatState.vz = vz;
      boatState.speed = Math.hypot(vx, vz);

      collided = true;
      hitIsland = island;
    }
  }

  return { collided, island: hitIsland };
}

/**
 * Resolve pairwise circle collisions between all boats (index 0 is the player).
 * Skips pairs where one boat is clearly airborne above the other (|a.y - b.y| > 2.2).
 */
export function resolveBoatCollisions(boats = [], config = CONFIG.collision) {
  if (!Array.isArray(boats) || boats.length < 2) {
    return { collisions: 0, playerCollided: false };
  }

  const cfg = config || CONFIG.collision;
  const boatRadius = Number.isFinite(cfg.boatRadius)
    ? cfg.boatRadius
    : CONFIG.collision.boatRadius ?? 1.45;
  const bounceImpulse = Number.isFinite(cfg.boatBounceImpulse)
    ? cfg.boatBounceImpulse
    : CONFIG.collision.boatBounceImpulse ?? 3.6;

  const minDist = boatRadius * 2;
  const minDistSq = minDist * minDist;
  const maxAirHeightDiff = 2.2;

  let collisions = 0;
  let playerCollided = false;

  for (let i = 0; i < boats.length; i += 1) {
    const a = boats[i];
    if (!a) continue;

    for (let j = i + 1; j < boats.length; j += 1) {
      const b = boats[j];
      if (!b) continue;

      const ay = Number(a.y) || 0;
      const by = Number(b.y) || 0;
      if (Math.abs(ay - by) > maxAirHeightDiff) {
        continue;
      }

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDistSq) {
        let nx = 1;
        let nz = 0;
        let dist = 0;

        if (distSq > 1e-8) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          nz = dz / dist;
        }

        // Separate equally along the normal
        const halfOverlap = (minDist - dist) * 0.5;
        a.x -= nx * halfOverlap;
        a.z -= nz * halfOverlap;
        b.x += nx * halfOverlap;
        b.z += nz * halfOverlap;

        // Apply light elastic impulse if boats are moving toward each other
        const avx = Number(a.vx) || 0;
        const avz = Number(a.vz) || 0;
        const bvx = Number(b.vx) || 0;
        const bvz = Number(b.vz) || 0;
        const relVn = (bvx - avx) * nx + (bvz - avz) * nz;

        if (relVn < 0) {
          const impulse = Math.max(bounceImpulse * 0.5, -relVn * 0.55) + bounceImpulse * 0.25;
          a.vx = avx - nx * impulse;
          a.vz = avz - nz * impulse;
          b.vx = bvx + nx * impulse;
          b.vz = bvz + nz * impulse;
        }

        clampBoatSpeed(a);
        clampBoatSpeed(b);

        collisions += 1;
        if (i === 0 || j === 0) {
          playerCollided = true;
        }
      }
    }
  }

  return { collisions, playerCollided };
}
