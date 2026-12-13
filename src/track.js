import * as THREE from 'three';
import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Build closed-loop track checkpoint data from XZ waypoints.
 * Pure JS — zero DOM or WebGL calls.
 *
 * Coordinate convention: heading 0 faces -Z:
 *   tangentX = -Math.sin(heading), tangentZ = -Math.cos(heading)
 *   heading  = Math.atan2(-tangentX, -tangentZ)
 *   rightX   =  Math.cos(heading) = -tangentZ
 *   rightZ   = -Math.sin(heading) =  tangentX
 */
export function buildTrackData(waypoints = CONFIG.track.waypoints) {
  const pts = Array.isArray(waypoints) ? waypoints : [];
  const count = pts.length;
  if (count === 0) {
    return { checkpoints: [], totalLength: 0 };
  }

  const checkpoints = [];
  let cumulativeDist = 0;

  for (let i = 0; i < count; i += 1) {
    const curr = pts[i];
    const next = pts[(i + 1) % count];
    const dx = next.x - curr.x;
    const dz = next.z - curr.z;
    const segmentLength = Math.hypot(dx, dz);

    let tangentX = 0;
    let tangentZ = -1;
    if (segmentLength > 1e-6) {
      tangentX = dx / segmentLength;
      tangentZ = dz / segmentLength;
    }

    const heading = Math.atan2(-tangentX, -tangentZ);
    const rightX = -tangentZ;
    const rightZ = tangentX;

    checkpoints.push({
      index: i,
      x: curr.x,
      z: curr.z,
      tangentX,
      tangentZ,
      rightX,
      rightZ,
      heading,
      segmentLength,
      cumulativeDist,
    });

    cumulativeDist += segmentLength;
  }

  return {
    checkpoints,
    totalLength: cumulativeDist,
  };
}

/**
 * Create initial per-racer lap and checkpoint progress state.
 * Pure JS — zero DOM or WebGL calls.
 */
export function createRaceProgress(
  totalLaps = CONFIG.track.laps,
  checkpointCount = CONFIG.track.waypoints.length
) {
  return {
    lap: 1,
    totalLaps,
    nextCheckpoint: 0,
    checkpointsPassed: 0,
    checkpointCount,
    finished: false,
    finishTime: null,
    lapTimes: [],
    lastLapStart: 0,
  };
}

/**
 * Check whether movement (prevX, prevZ) -> (x, z) crossed progress.nextCheckpoint.
 * Mutates progress in place and returns { crossed, lapCompleted, raceFinished, checkpointIndex }.
 * Pure JS — zero DOM or WebGL calls.
 */
export function checkCheckpointCrossing(
  progress,
  prevX,
  prevZ,
  x,
  z,
  trackData,
  raceTime = 0,
  gateWidth = CONFIG.track.gateWidth,
  catchRadius = CONFIG.track.gateCatchRadius
) {
  const noEvent = {
    crossed: false,
    lapCompleted: false,
    raceFinished: false,
    checkpointIndex: -1,
  };

  if (
    !progress ||
    progress.finished ||
    !trackData ||
    !Array.isArray(trackData.checkpoints) ||
    trackData.checkpoints.length === 0
  ) {
    return noEvent;
  }

  const count = trackData.checkpoints.length;
  const cpIndex = ((progress.nextCheckpoint % count) + count) % count;
  const cp = trackData.checkpoints[cpIndex];
  if (!cp) return noEvent;

  const halfWidth = gateWidth * 0.5;
  const pdx = prevX - cp.x;
  const pdz = prevZ - cp.z;
  const cdx = x - cp.x;
  const cdz = z - cp.z;

  const prevFwd = pdx * cp.tangentX + pdz * cp.tangentZ;
  const currFwd = cdx * cp.tangentX + cdz * cp.tangentZ;
  const prevLat = pdx * cp.rightX + pdz * cp.rightZ;
  const currLat = cdx * cp.rightX + cdz * cp.rightZ;

  // 1. Exact gate plane crossing in forward direction within gateWidth / 2
  let crossedGateLine = false;
  if ((prevFwd <= 0 && currFwd > 0) || (prevFwd < 0 && currFwd >= 0)) {
    const denom = currFwd - prevFwd;
    const t = Math.abs(denom) > 1e-8 ? clamp(-prevFwd / denom, 0, 1) : 0;
    const crossLat = prevLat + (currLat - prevLat) * t;
    if (Math.abs(crossLat) <= halfWidth) {
      crossedGateLine = true;
    }
  }

  // 2. Anti-tunneling proximity catch once boat reaches or passes the gate plane
  let caughtByRadius = false;
  if (!crossedGateLine && catchRadius > 0 && currFwd >= 0) {
    const segDx = x - prevX;
    const segDz = z - prevZ;
    const segLenSq = segDx * segDx + segDz * segDz;
    let segT = 0;
    if (segLenSq > 1e-8) {
      segT = clamp(((cp.x - prevX) * segDx + (cp.z - prevZ) * segDz) / segLenSq, 0, 1);
    }
    const nearX = prevX + segDx * segT;
    const nearZ = prevZ + segDz * segT;
    const distSq = (nearX - cp.x) * (nearX - cp.x) + (nearZ - cp.z) * (nearZ - cp.z);
    if (distSq <= catchRadius * catchRadius) {
      caughtByRadius = true;
    }
  }

  if (!crossedGateLine && !caughtByRadius) {
    return noEvent;
  }

  // Checkpoint crossed — apply exact lap/finish progression rules
  const effectiveCount = progress.checkpointCount || count;
  let lapCompleted = false;
  let raceFinished = false;

  if (cpIndex === 0 && progress.checkpointsPassed >= effectiveCount) {
    lapCompleted = true;
    progress.lapTimes.push(raceTime - progress.lastLapStart);
    progress.lastLapStart = raceTime;
    progress.checkpointsPassed += 1;

    if (progress.lap >= progress.totalLaps) {
      progress.finished = true;
      progress.finishTime = raceTime;
      progress.nextCheckpoint = 0;
      raceFinished = true;
    } else {
      progress.lap += 1;
      progress.nextCheckpoint = count > 1 ? 1 : 0;
    }
  } else {
    progress.checkpointsPassed += 1;
    progress.nextCheckpoint = (cpIndex + 1) % count;
  }

  return {
    crossed: true,
    lapCompleted,
    raceFinished,
    checkpointIndex: cpIndex,
  };
}

/**
 * Compute continuous scalar race progress:
 *   checkpointsPassed + clamped [0, 0.999] fraction toward nextCheckpoint.
 * Pure JS — zero DOM or WebGL calls.
 */
export function computeRacerProgress(racerState, progress, trackData) {
  if (
    !progress ||
    !trackData ||
    !Array.isArray(trackData.checkpoints) ||
    trackData.checkpoints.length === 0
  ) {
    return 0;
  }

  const base = progress.checkpointsPassed || 0;
  if (progress.finished || !racerState) {
    return base;
  }

  const count = trackData.checkpoints.length;
  const nextIdx = ((progress.nextCheckpoint % count) + count) % count;
  const prevIdx = (nextIdx - 1 + count) % count;
  const nextCp = trackData.checkpoints[nextIdx];
  const prevCp = trackData.checkpoints[prevIdx];
  if (!nextCp || !prevCp) return base;

  const segLen = Math.max(1, prevCp.segmentLength || 1);
  const distToNext = Math.hypot(nextCp.x - racerState.x, nextCp.z - racerState.z);
  const fraction = clamp(1 - distToNext / segLen, 0, 0.999);

  return base + fraction;
}

/**
 * Sort racers: finished racers first (lowest finishTime), then unfinished
 * racers (highest progress). Returns cloned entries with 1-based rank.
 * Pure JS — zero DOM or WebGL calls.
 */
export function rankRacers(racers) {
  if (!Array.isArray(racers)) return [];

  const cloned = racers.map((entry) => ({ ...entry }));
  cloned.sort((a, b) => {
    const aFinished = Boolean(a.finished);
    const bFinished = Boolean(b.finished);

    if (aFinished && bFinished) {
      const aTime = Number.isFinite(a.finishTime) ? a.finishTime : Infinity;
      const bTime = Number.isFinite(b.finishTime) ? b.finishTime : Infinity;
      if (aTime !== bTime) return aTime - bTime;
    } else if (aFinished !== bFinished) {
      return aFinished ? -1 : 1;
    }

    const aProg = Number.isFinite(a.progress) ? a.progress : 0;
    const bProg = Number.isFinite(b.progress) ? b.progress : 0;
    return bProg - aProg;
  });

  return cloned.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

/**
 * Build low-poly floating checkpoint gate meshes, checkered start/finish arch,
 * and pulsing active next-gate directional chevron beacon.
 */
export function createTrackMesh(trackData, config = CONFIG.track) {
  const cfg = {
    ...CONFIG.track,
    ...(config || {}),
    colors: {
      ...CONFIG.track.colors,
      ...(config?.colors || {}),
    },
  };

  const group = new THREE.Group();
  const checkpoints = trackData?.checkpoints || [];
  const gateWidth = cfg.gateWidth;
  const halfWidth = gateWidth * 0.5;

  // Shared low-poly buoy geometries
  const collarGeo = new THREE.CylinderGeometry(1.35, 1.5, 0.65, 8);
  const lowerBodyGeo = new THREE.CylinderGeometry(0.88, 1.12, 2.2, 8);
  const stripeGeo = new THREE.CylinderGeometry(0.76, 0.88, 0.95, 8);
  const capGeo = new THREE.ConeGeometry(0.76, 1.45, 8);

  // Shared materials (swapped dynamically for active highlight with zero allocations)
  const collarMat = new THREE.MeshLambertMaterial({ color: 0x1a2636 });
  const stripeMat = new THREE.MeshLambertMaterial({ color: cfg.colors.pylonStripe });
  const upcomingMat = new THREE.MeshLambertMaterial({ color: cfg.colors.upcomingGate });
  const finishMat = new THREE.MeshLambertMaterial({ color: cfg.colors.finishGate });
  const activeMat = new THREE.MeshLambertMaterial({
    color: cfg.colors.activeGate,
    emissive: new THREE.Color(cfg.colors.activeGate),
    emissiveIntensity: 0.45,
  });

  const buildBuoy = (xOffset, primaryMat) => {
    const buoy = new THREE.Group();
    buoy.position.set(xOffset, 0, 0);

    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.y = 0.15;
    buoy.add(collar);

    const lower = new THREE.Mesh(lowerBodyGeo, primaryMat);
    lower.position.y = 1.45;
    buoy.add(lower);

    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.y = 3.0;
    buoy.add(stripe);

    const cap = new THREE.Mesh(capGeo, primaryMat);
    cap.position.y = 4.2;
    buoy.add(cap);

    return {
      group: buoy,
      coloredMeshes: [lower, cap],
    };
  };

  const gateEntries = [];

  for (let i = 0; i < checkpoints.length; i += 1) {
    const cp = checkpoints[i];
    const gateGroup = new THREE.Group();
    gateGroup.position.set(cp.x, 0, cp.z);
    gateGroup.rotation.y = cp.heading;

    const baseMat = i === 0 ? finishMat : upcomingMat;
    const leftBuoy = buildBuoy(-halfWidth, baseMat);
    const rightBuoy = buildBuoy(halfWidth, baseMat);
    gateGroup.add(leftBuoy.group, rightBuoy.group);

    let archGroup = null;
    if (i === 0) {
      // Checkered Start / Finish overhead arch
      archGroup = new THREE.Group();
      const towerGeo = new THREE.CylinderGeometry(0.42, 0.55, 10.2, 8);
      const towerMat = new THREE.MeshLambertMaterial({ color: 0xf7fbff });
      const trimMat = new THREE.MeshLambertMaterial({ color: cfg.colors.finishGate });
      const blackMat = new THREE.MeshLambertMaterial({ color: 0x111722 });

      const leftTower = new THREE.Mesh(towerGeo, towerMat);
      leftTower.position.set(-halfWidth, 5.2, 0);
      const rightTower = new THREE.Mesh(towerGeo, towerMat);
      rightTower.position.set(halfWidth, 5.2, 0);
      archGroup.add(leftTower, rightTower);

      // Main white banner beam
      const bannerWidth = gateWidth + 1.4;
      const bannerHeight = 2.0;
      const bannerGeo = new THREE.BoxGeometry(bannerWidth, bannerHeight, 0.65);
      const banner = new THREE.Mesh(bannerGeo, towerMat);
      banner.position.set(0, 9.8, 0);
      archGroup.add(banner);

      // Top & bottom golden trim strips
      const trimGeo = new THREE.BoxGeometry(bannerWidth + 0.3, 0.28, 0.78);
      const topTrim = new THREE.Mesh(trimGeo, trimMat);
      topTrim.position.set(0, 10.92, 0);
      const botTrim = new THREE.Mesh(trimGeo, trimMat);
      botTrim.position.set(0, 8.68, 0);
      archGroup.add(topTrim, botTrim);

      // Low-poly alternating checkered tiles (8 columns x 2 rows)
      const cols = 8;
      const tileW = bannerWidth / cols;
      const tileH = bannerHeight * 0.5;
      const tileGeo = new THREE.BoxGeometry(tileW * 0.98, tileH * 0.96, 0.72);
      for (let c = 0; c < cols; c += 1) {
        const row = c % 2;
        const tile = new THREE.Mesh(tileGeo, blackMat);
        tile.position.set(
          -bannerWidth * 0.5 + tileW * (c + 0.5),
          9.8 + (row === 0 ? tileH * 0.5 : -tileH * 0.5),
          0
        );
        archGroup.add(tile);
      }

      gateGroup.add(archGroup);
    }

    group.add(gateGroup);

    gateEntries.push({
      index: i,
      cp,
      gateGroup,
      leftBuoy,
      rightBuoy,
      archGroup,
      leftWorldX: cp.x - cp.rightX * halfWidth,
      leftWorldZ: cp.z - cp.rightZ * halfWidth,
      rightWorldX: cp.x + cp.rightX * halfWidth,
      rightWorldZ: cp.z + cp.rightZ * halfWidth,
      coloredMeshes: [...leftBuoy.coloredMeshes, ...rightBuoy.coloredMeshes],
      isActive: false,
    });
  }

  // Glowing pulsing directional arch & floating chevron beacon for the CURRENT active gate
  const beaconGroup = new THREE.Group();
  const beaconArchMat = new THREE.MeshBasicMaterial({
    color: cfg.colors.activeGate,
    transparent: true,
    opacity: 0.78,
  });
  const beaconAccentMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
  });

  // Translucent overhead gate bar & vertical side guide beams
  const guideBeamGeo = new THREE.CylinderGeometry(0.22, 0.34, 7.6, 6);
  const leftBeam = new THREE.Mesh(guideBeamGeo, beaconArchMat);
  leftBeam.position.set(-halfWidth, 4.4, 0);
  const rightBeam = new THREE.Mesh(guideBeamGeo, beaconArchMat);
  rightBeam.position.set(halfWidth, 4.4, 0);

  const topBarGeo = new THREE.BoxGeometry(gateWidth, 0.45, 0.45);
  const topBar = new THREE.Mesh(topBarGeo, beaconArchMat);
  topBar.position.set(0, 8.2, 0);
  beaconGroup.add(leftBeam, rightBeam, topBar);

  // Floating double chevron pointing down into the active gate
  const chevronPivot = new THREE.Group();
  chevronPivot.position.set(0, 12.2, 0);

  const armGeo = new THREE.BoxGeometry(3.4, 0.65, 0.55);
  const buildChevron = (yOffset, scale, mat) => {
    const c = new THREE.Group();
    c.position.y = yOffset;
    c.scale.setScalar(scale);

    const leftArm = new THREE.Mesh(armGeo, mat);
    leftArm.position.set(-1.1, 0.55, 0);
    leftArm.rotation.z = -0.58;

    const rightArm = new THREE.Mesh(armGeo, mat);
    rightArm.position.set(1.1, 0.55, 0);
    rightArm.rotation.z = 0.58;

    c.add(leftArm, rightArm);
    return c;
  };

  chevronPivot.add(buildChevron(0, 1.0, beaconArchMat));
  chevronPivot.add(buildChevron(1.8, 0.78, beaconAccentMat));
  beaconGroup.add(chevronPivot);

  beaconGroup.visible = checkpoints.length > 0;
  group.add(beaconGroup);

  function update(time = 0, nextCheckpointIndex = 0, waveHeightFn = null) {
    const sampleWave =
      typeof waveHeightFn === 'function' ? waveHeightFn : () => 0;
    const count = gateEntries.length;
    const activeIdx = count > 0 ? ((nextCheckpointIndex % count) + count) % count : -1;

    for (let i = 0; i < count; i += 1) {
      const entry = gateEntries[i];
      const shouldBeActive = i === activeIdx;

      if (entry.isActive !== shouldBeActive) {
        entry.isActive = shouldBeActive;
        const mat = shouldBeActive ? activeMat : i === 0 ? finishMat : upcomingMat;
        for (let m = 0; m < entry.coloredMeshes.length; m += 1) {
          entry.coloredMeshes[m].material = mat;
        }
      }

      const leftWaveY = sampleWave(entry.leftWorldX, entry.leftWorldZ, time);
      const rightWaveY = sampleWave(entry.rightWorldX, entry.rightWorldZ, time);

      entry.leftBuoy.group.position.y = leftWaveY;
      entry.rightBuoy.group.position.y = rightWaveY;

      // Gentle buoyant sway on floating buoys
      const swayPhase = time * 1.85 + i * 1.1;
      entry.leftBuoy.group.rotation.z = Math.sin(swayPhase) * 0.08;
      entry.leftBuoy.group.rotation.x = Math.cos(swayPhase * 0.8) * 0.06;
      entry.rightBuoy.group.rotation.z = Math.cos(swayPhase + 0.7) * 0.08;
      entry.rightBuoy.group.rotation.x = Math.sin(swayPhase * 0.8 + 0.4) * 0.06;

      if (entry.archGroup) {
        entry.archGroup.position.y = (leftWaveY + rightWaveY) * 0.22;
      }

      if (shouldBeActive) {
        beaconGroup.visible = true;
        beaconGroup.position.set(
          entry.cp.x,
          (leftWaveY + rightWaveY) * 0.35,
          entry.cp.z
        );
        beaconGroup.rotation.y = entry.cp.heading;

        // Place beacon slightly higher on Start/Finish gate so it clears the checkered arch
        const baseChevronY = i === 0 ? 13.6 : 11.6;
        chevronPivot.position.y = baseChevronY + Math.sin(time * 4.6) * 0.85;
        topBar.visible = i !== 0;

        const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
        beaconArchMat.opacity = 0.55 + pulse * 0.35;
        beaconAccentMat.opacity = 0.7 + pulse * 0.3;
        const chevronScale = 0.94 + pulse * 0.14;
        chevronPivot.scale.set(chevronScale, chevronScale, chevronScale);
      }
    }
  }

  // Initialize materials & beacon on Gate 0
  update(0, 0, null);

  return { group, update };
}
