/**
 * Tidebreak — Central Configuration (all tunable parameters)
 *
 * Structured so Phase 2+ systems (tracks/checkpoints, AI rivals, ramps/tricks,
 * and garage upgrades) can plug directly into these defaults.
 */

export const CONFIG = {
  renderer: {
    maxPixelRatio: 1.5, // Hard cap for mobile/browser performance
    antialias: true,
    powerPreference: 'high-performance',
  },

  scene: {
    skyColor: 0x72c8f2,
    horizonColor: 0xbfeaff,
    fogNear: 90,
    fogFar: 340,
    sunColor: 0xfff6dc,
    sunIntensity: 1.9,
    sunPosition: { x: 85, y: 110, z: 60 },
    hemiSkyColor: 0x9fe0ff,
    hemiGroundColor: 0x1b6d7a,
    hemiIntensity: 0.85,
  },

  water: {
    size: 560,
    segments: 96, // Lower if FPS drops below 50fps
    deepColor: 0x073b66,
    shallowColor: 0x1cb5b0,
    foamColor: 0xe8fbff,
    fresnelPower: 2.6,
    wakeFoamRadius: 5.5,
    wakeTrailLength: 18.0,
    /**
     * Sine-sum wave components shared identically between JS physics
     * (getWaveHeight) and the water vertex shader.
     * Each wave: y += amplitude * sin(dirX * x * freq + dirZ * z * freq + time * speed + phase)
     */
    waves: [
      { dirX: 0.86, dirZ: 0.51, amplitude: 0.38, freq: 0.085, speed: 1.55, phase: 0.0 },
      { dirX: -0.45, dirZ: 0.89, amplitude: 0.24, freq: 0.135, speed: 2.05, phase: 1.3 },
      { dirX: 0.22, dirZ: -0.97, amplitude: 0.15, freq: 0.21, speed: 2.65, phase: 2.7 },
      { dirX: -0.92, dirZ: -0.39, amplitude: 0.09, freq: 0.31, speed: 3.2, phase: 0.9 },
    ],
  },

  scenery: {
    islands: [
      { x: -75, z: -95, radius: 22, height: 15, palms: 3, seed: 1 },
      { x: 95, z: -120, radius: 28, height: 20, palms: 4, seed: 2 },
      { x: 130, z: 45, radius: 19, height: 12, palms: 2, seed: 3 },
      { x: -120, z: 65, radius: 25, height: 17, palms: 3, seed: 4 },
      { x: 15, z: -210, radius: 34, height: 24, palms: 5, seed: 5 },
      { x: -15, z: 165, radius: 21, height: 13, palms: 2, seed: 6 },
    ],
    buoys: [
      { x: -18, z: -40, color: 0xff4d30 },
      { x: 18, z: -40, color: 0xffc82e },
      { x: -24, z: -95, color: 0xff4d30 },
      { x: 24, z: -95, color: 0xffc82e },
      { x: 45, z: -145, color: 0xff4d30 },
      { x: 75, z: -65, color: 0xffc82e },
      { x: -55, z: -20, color: 0xff4d30 },
      { x: -45, z: 45, color: 0xffc82e },
    ],
  },

  /**
   * Default garage upgrade levels (0..5 scale for Phase 2 Garage).
   * Level 0 = stock Phase 1 performance.
   */
  defaultUpgrades: {
    acceleration: 0,
    topSpeed: 0,
    handling: 0,
    boost: 0,
  },

  jetski: {
    // Base arcade physics (world units/sec; displayed km/h = speed * speedDisplayScale)
    baseMaxSpeed: 28.0,
    boostMaxSpeed: 40.0,
    acceleration: 15.0,
    boostAcceleration: 28.0,
    drag: 0.45,
    cornerSpeedScrub: 0.14,
    speedDisplayScale: 3.0, // 28 u/s -> ~84 km/h, 40 u/s -> ~120 km/h

    // Steering & drift
    maxTurnRate: 2.15, // rad/sec
    steerSmoothing: 8.5, // higher = snappier steering response
    driftGrip: 3.4, // lower = wider slide/drift, higher = tighter carve
    carveRollAngle: 0.34, // radians lean into turns

    // Boost
    boostDuration: 2.0, // seconds
    boostCooldown: 5.0, // seconds

    // Wave riding / buoyancy
    hullLengthHalf: 1.55,
    hullWidthHalf: 0.65,
    rideHeightOffset: 0.14,
    heaveSmoothing: 10.0,
    pitchSmoothing: 8.0,
    rollSmoothing: 9.0,
    wavePitchScale: 0.85,
    waveRollScale: 0.55,

    // Phase 2 garage upgrade step multipliers per upgrade level (0..5)
    upgradePerLevel: {
      acceleration: 0.08, // +8% acceleration per level
      topSpeed: 0.06, // +6% base & boost top speed per level
      handling: 0.07, // +7% turn rate & grip per level
      boost: 0.08, // +8% boost speed bonus & -5% cooldown per level
    },
  },

  camera: {
    followDistance: 8.2,
    followHeight: 3.6,
    lookAheadDistance: 8.5,
    lookAheadHeight: 1.0,
    positionSmoothing: 6.5,
    lookSmoothing: 9.0,
    lateralLag: 0.9,
    baseFov: 60,
    maxFov: 78,
    fovSmoothing: 5.5,
    near: 0.25,
    far: 550,
  },

  spray: {
    maxParticles: 150, // Strictly capped at 150
    emitRateBase: 55, // particles/sec at cruise
    emitRateBoost: 120, // particles/sec during boost
    minLifetime: 0.35,
    maxLifetime: 0.85,
    gravity: 13.5,
    particleSize: 0.42,
    color: 0xf0fcff,
  },

  input: {
    deadzone: 0.1,
    steerMaxDragPx: 68,
    tiltMaxDegrees: 28,
    tiltDeadzoneDegrees: 3.5,
  },

  // Phase 2 extension placeholders (read-only hooks in Phase 1)
  phases: {
    track: null, // Phase 2: spline + checkpoint gates
    aiRivals: [], // Phase 2: AI jet-ski state array
    ramps: [], // Phase 2: jump ramps for airborne trick windows
  },
};
