import * as THREE from 'three';
import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Evaluate whether (x, z) is riding on any floating jump ramp.
 * Pure JS — zero DOM or WebGL calls.
 *
 * Coordinate convention: heading 0 faces -Z:
 *   fwd   = (-sin(h), -cos(h))
 *   right = ( cos(h), -sin(h))
 * Local frame:
 *   u in [-length/2, +length/2]  (entry at -length/2 -> lip at +length/2)
 *   v in [-width/2,  +width/2]
 */
export function evaluateRampContact(
  x,
  z,
  vx = 0,
  vz = 0,
  ramps = CONFIG.ramps,
  baseWaveY = 0
) {
  const list = Array.isArray(ramps) ? ramps : [];

  for (let i = 0; i < list.length; i += 1) {
    const ramp = list[i];
    if (!ramp) continue;

    const h = ramp.heading || 0;
    const fwdX = -Math.sin(h);
    const fwdZ = -Math.cos(h);
    const rightX = Math.cos(h);
    const rightZ = -Math.sin(h);

    const dx = x - ramp.x;
    const dz = z - ramp.z;
    const u = dx * fwdX + dz * fwdZ;
    const v = dx * rightX + dz * rightZ;

    const halfL = ramp.length * 0.5;
    const halfW = ramp.width * 0.5;

    if (u >= -halfL && u <= halfL && v >= -halfW && v <= halfW) {
      const progress = ramp.length > 0 ? clamp((u + halfL) / ramp.length, 0, 1) : 0;
      const surfaceY = baseWaveY + progress * ramp.height;
      const slopeAngle = Math.atan2(ramp.height, ramp.length);
      const vFwd = vx * fwdX + vz * fwdZ;
      const nearLip = progress >= 0.84 && vFwd > 6;
      const launchSpeedY = nearLip
        ? Math.max(
            8.5,
            vFwd * Math.sin(slopeAngle) * (ramp.launchBoost || 1.15) + 4.5
          )
        : 0;

      return {
        onRamp: true,
        ramp,
        u,
        v,
        progress,
        surfaceY,
        slopeAngle,
        launchSpeedY,
        nearLip,
      };
    }
  }

  return {
    onRamp: false,
    ramp: null,
    surfaceY: baseWaveY,
    slopeAngle: 0,
    launchSpeedY: 0,
    nearLip: false,
  };
}

/**
 * Build a low-poly triangular wedge BufferGeometry facing -Z:
 * entry edge at z = +length/2 (y = 0), launch lip at z = -length/2 (y = height).
 */
function createWedgeGeometry(width, length, height, keelDepth = 0.45) {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const yb = -keelDepth;

  // 8 corner points of the submerged-base wedge
  const tl0 = [-hw, 0, hl];
  const tr0 = [hw, 0, hl];
  const bl0 = [-hw, yb, hl];
  const br0 = [hw, yb, hl];

  const tl1 = [-hw, height, -hl];
  const tr1 = [hw, height, -hl];
  const bl1 = [-hw, yb, -hl];
  const br1 = [hw, yb, -hl];

  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  // Top sloped deck (+Y, +Z outward normal)
  pushTri(tl0, tr0, tr1);
  pushTri(tl0, tr1, tl1);

  // Front vertical wall under launch lip (-Z outward normal)
  pushTri(tr1, br1, bl1);
  pushTri(tr1, bl1, tl1);

  // Back entry skirt (+Z outward normal)
  pushTri(tl0, bl0, br0);
  pushTri(tl0, br0, tr0);

  // Right side wall (+X outward normal)
  pushTri(tr0, br0, br1);
  pushTri(tr0, br1, tr1);

  // Left side wall (-X outward normal)
  pushTri(tl1, bl1, bl0);
  pushTri(tl1, bl0, tl0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create low-poly floating wedge jump ramps with bright yellow/orange chevron
 * deck stripes and twin side pontoons that gently bob on the ocean waves.
 */
export function createRampsMesh(ramps = CONFIG.ramps, config = CONFIG) {
  const group = new THREE.Group();
  const list = Array.isArray(ramps) ? ramps : [];

  // Shared materials for lean rendering & 60 FPS
  const deckHullMat = new THREE.MeshLambertMaterial({ color: 0xff7a1a });
  const pontoonMat = new THREE.MeshLambertMaterial({ color: 0x1e2c3d });
  const railMat = new THREE.MeshLambertMaterial({ color: 0xffd12e });
  const chevronYellowMat = new THREE.MeshBasicMaterial({ color: 0xffe94d });
  const chevronWhiteMat = new THREE.MeshBasicMaterial({ color: 0xfffdf5 });
  const lipGlowMat = new THREE.MeshBasicMaterial({ color: 0x00ffd0 });

  const rampEntries = [];

  for (let i = 0; i < list.length; i += 1) {
    const ramp = list[i];
    if (!ramp) continue;

    const length = ramp.length || 13;
    const width = ramp.width || 8.5;
    const height = ramp.height || 3.0;
    const heading = ramp.heading || 0;
    const slopeAngle = Math.atan2(height, length);
    const slopeLen = Math.hypot(length, height);

    const rampGroup = new THREE.Group();
    rampGroup.position.set(ramp.x, 0, ramp.z);
    rampGroup.rotation.order = 'YXZ';
    rampGroup.rotation.y = heading;

    // Main wedge hull
    const wedgeGeo = createWedgeGeometry(width, length, height, 0.45);
    const wedgeMesh = new THREE.Mesh(wedgeGeo, deckHullMat);
    rampGroup.add(wedgeMesh);

    // Twin side floating pontoons (low-poly hexagonal cylinders)
    const pontoonGeo = new THREE.CylinderGeometry(0.52, 0.56, length * 1.04, 6);
    pontoonGeo.rotateX(Math.PI * 0.5);
    const pontoonOffsetX = width * 0.5 + 0.5;

    const leftPontoon = new THREE.Mesh(pontoonGeo, pontoonMat);
    leftPontoon.position.set(-pontoonOffsetX, 0.02, 0);
    const rightPontoon = new THREE.Mesh(pontoonGeo, pontoonMat);
    rightPontoon.position.set(pontoonOffsetX, 0.02, 0);
    rampGroup.add(leftPontoon, rightPontoon);

    // Sloped deck overlay group (parallel to wedge deck)
    const deckOverlay = new THREE.Group();
    deckOverlay.position.set(0, height * 0.5 + 0.04, 0);
    deckOverlay.rotation.x = slopeAngle;

    // Side safety curbs along the sloped deck
    const railGeo = new THREE.BoxGeometry(0.32, 0.24, slopeLen);
    const leftRail = new THREE.Mesh(railGeo, railMat);
    leftRail.position.set(-width * 0.5 + 0.16, 0.08, 0);
    const rightRail = new THREE.Mesh(railGeo, railMat);
    rightRail.position.set(width * 0.5 - 0.16, 0.08, 0);
    deckOverlay.add(leftRail, rightRail);

    // 3 bold forward-pointing (-Z) chevron stripes on the deck
    const armLen = width * 0.38;
    const armGeo = new THREE.BoxGeometry(armLen, 0.07, 0.72);
    const chevronOffsets = [slopeLen * 0.26, 0, -slopeLen * 0.26];

    for (let c = 0; c < chevronOffsets.length; c += 1) {
      const mat = c === 2 ? chevronWhiteMat : chevronYellowMat;
      const zPos = chevronOffsets[c];

      const leftArm = new THREE.Mesh(armGeo, mat);
      leftArm.position.set(-armLen * 0.38, 0.02, zPos);
      leftArm.rotation.y = 0.52;

      const rightArm = new THREE.Mesh(armGeo, mat);
      rightArm.position.set(armLen * 0.38, 0.02, zPos);
      rightArm.rotation.y = -0.52;

      deckOverlay.add(leftArm, rightArm);
    }

    // Bright launch-lip edge strip at front of ramp (-Z)
    const lipGeo = new THREE.BoxGeometry(width - 0.4, 0.12, 0.42);
    const lipBar = new THREE.Mesh(lipGeo, lipGlowMat);
    lipBar.position.set(0, 0.05, -slopeLen * 0.5 + 0.21);
    deckOverlay.add(lipBar);

    rampGroup.add(deckOverlay);
    group.add(rampGroup);

    const fwdX = -Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);

    rampEntries.push({
      ramp,
      rampGroup,
      halfL: length * 0.5,
      halfW: width * 0.5,
      fwdX,
      fwdZ,
      rightX,
      rightZ,
      phaseOffset: i * 1.4,
    });
  }

  function update(time = 0, waveHeightFn = null) {
    const sampleWave =
      typeof waveHeightFn === 'function' ? waveHeightFn : () => 0;

    for (let i = 0; i < rampEntries.length; i += 1) {
      const entry = rampEntries[i];
      const { ramp, rampGroup, halfL, halfW, fwdX, fwdZ, rightX, rightZ } = entry;

      const centerY = sampleWave(ramp.x, ramp.z, time);
      const bowY = sampleWave(ramp.x + fwdX * halfL, ramp.z + fwdZ * halfL, time);
      const sternY = sampleWave(ramp.x - fwdX * halfL, ramp.z - fwdZ * halfL, time);
      const leftY = sampleWave(ramp.x - rightX * halfW, ramp.z - rightZ * halfW, time);
      const rightY = sampleWave(ramp.x + rightX * halfW, ramp.z + rightZ * halfW, time);

      rampGroup.position.y = centerY;
      // Gently pitch & roll with wave slope (damped so deck aligns tightly with physics)
      rampGroup.rotation.x = Math.atan2(bowY - sternY, ramp.length || 13) * 0.35;
      rampGroup.rotation.z = Math.atan2(leftY - rightY, ramp.width || 8.5) * 0.35;
    }

    // Subtle shimmer on launch lip bar
    const shimmer = 0.72 + 0.28 * Math.sin(time * 5.0);
    lipGlowMat.color.setRGB(0, shimmer, 0.82 * shimmer + 0.18);
  }

  update(0, null);

  return { group, update };
}
