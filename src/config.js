/**
 * Tidebreak — Central Configuration (Phase 1 + Phase 2)
 *
 * All tunable parameters for rendering, ocean waves, scenery, arcade physics,
 * race track checkpoints, floating ramps & tricks, AI rivals, and the garage.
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
    fogFar: 360,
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
     * (getWaveHeight) and the water vertex/fragment shader.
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
      { x: -34, z: -40, color: 0xff4d30 },
      { x: 34, z: -40, color: 0xffc82e },
      { x: -38, z: -95, color: 0xff4d30 },
      { x: 38, z: -95, color: 0xffc82e },
      { x: 75, z: -65, color: 0xffc82e },
      { x: -55, z: -25, color: 0xff4d30 },
    ],
  },

  /**
   * Default garage upgrade levels (0..5 scale).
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

    // Airborne jump & landing physics (Phase 2)
    gravity: 22.0,
    airSteerFactor: 0.32,
    splashScrubFactor: 0.08,
    failedTrickScrub: 0.18,

    // Phase 2 garage upgrade step multipliers per upgrade level (0..5)
    upgradePerLevel: {
      acceleration: 0.08, // +8% acceleration per level
      topSpeed: 0.06, // +6% base & boost top speed per level
      handling: 0.07, // +7% turn rate & grip per level
      boost: 0.08, // +8% boost speed bonus & -5% cooldown per level
    },
  },

  /**
   * Phase 2: Closed-loop tropical bay circuit with checkpoint gates.
   * Gate 0 is the Start/Finish arch; heading starts along -Z.
   */
  track: {
    name: 'Coral Bay Circuit',
    laps: 3,
    gateWidth: 28,
    gateCatchRadius: 18,
    waypoints: [
      { x: 0, z: -12 },
      { x: 0, z: -78 },
      { x: -10, z: -142 },
      { x: 55, z: -165 },
      { x: 142, z: -108 },
      { x: 102, z: -18 },
      { x: 75, z: 65 },
      { x: 10, z: 105 },
      { x: -65, z: 90 },
      { x: -52, z: 26 },
    ],
    colors: {
      activeGate: 0x00ffd0,
      upcomingGate: 0xff6b2b,
      finishGate: 0xffd12e,
      pylonStripe: 0xf7fbff,
    },
  },

  /**
   * Phase 2: Floating jump ramps aligned with the racing circuit.
   * Heading follows the same convention as jet-skis (0 = -Z forward).
   */
  ramps: [
    { id: 'ramp-straight', x: 0, z: -48, heading: 0.0, length: 13, width: 8.5, height: 3.1, launchBoost: 1.15 },
    { id: 'ramp-east', x: 122, z: -62, heading: 2.72, length: 13, width: 8.5, height: 3.2, launchBoost: 1.15 },
    { id: 'ramp-south', x: 42, z: 86, heading: 1.02, length: 13, width: 8.5, height: 3.0, launchBoost: 1.12 },
    { id: 'ramp-west', x: -58, z: 56, heading: -0.2, length: 12, width: 8.5, height: 2.9, launchBoost: 1.12 },
  ],

  /**
   * Phase 2: Airborne trick definitions and rewards.
   */
  tricks: {
    minAirHeight: 0.65,
    minLandingCompletion: 0.65,
    boostRefillRatio: 1.0, // Clean landing restores full boost ready
    moves: [
      { id: 'spin360', name: '360 SPIN', points: 250, duration: 0.62, axis: 'spin' },
      { id: 'barrel', name: 'BARREL ROLL', points: 300, duration: 0.68, axis: 'roll' },
      { id: 'backflip', name: 'BACKFLIP', points: 400, duration: 0.78, axis: 'flip' },
      { id: 'whip', name: 'TIDAL WHIP', points: 350, duration: 0.65, axis: 'whip' },
    ],
  },

  /**
   * Phase 2: AI Rivals configuration.
   */
  rivals: {
    lookAheadDist: 28,
    steerGain: 1.55,
    rubberBandMaxBoost: 1.06,
    rubberBandMinScale: 0.92,
    boostStraightThreshold: 0.22,
    trickChance: 0.55,
    roster: [
      {
        id: 'kai',
        name: 'KAI',
        startOffset: { x: -4.8, z: 2.0 },
        laneOffset: -4.5,
        skill: 0.96,
        upgrades: { acceleration: 1, topSpeed: 1, handling: 1, boost: 1 },
        palette: {
          hull: 0x00c8ff,
          hullLower: 0x0078b5,
          accent: 0xffe64d,
          vest: 0xff5a1f,
          helmet: 0xf6f9fc,
        },
      },
      {
        id: 'mara',
        name: 'MARA',
        startOffset: { x: 4.8, z: 2.0 },
        laneOffset: 4.5,
        skill: 0.92,
        upgrades: { acceleration: 1, topSpeed: 0, handling: 2, boost: 1 },
        palette: {
          hull: 0x5ae62e,
          hullLower: 0x269918,
          accent: 0xffffff,
          vest: 0x162436,
          helmet: 0xffe64d,
        },
      },
      {
        id: 'vex',
        name: 'VEX',
        startOffset: { x: 0, z: 6.5 },
        laneOffset: 0.0,
        skill: 1.01,
        upgrades: { acceleration: 2, topSpeed: 1, handling: 1, boost: 2 },
        palette: {
          hull: 0xff2d7a,
          hullLower: 0xb01252,
          accent: 0x00f5d4,
          vest: 0xf7fbff,
          helmet: 0x161b26,
        },
      },
    ],
  },

  /**
   * Phase 2: Garage persistence, upgrade costs, and race rewards.
   */
  garage: {
    storageKey: 'tidebreak_save_v1',
    startingCredits: 250,
    maxLevel: 5,
    statOrder: ['acceleration', 'topSpeed', 'handling', 'boost'],
    statMeta: {
      acceleration: { label: 'Acceleration', short: 'ACCEL', desc: 'Faster launch & recovery' },
      topSpeed: { label: 'Top Speed', short: 'SPEED', desc: 'Higher cruise & boost cap' },
      handling: { label: 'Handling', short: 'CARVE', desc: 'Sharper turns & drift grip' },
      boost: { label: 'Boost System', short: 'BOOST', desc: 'Stronger burst & faster recharge' },
    },
    upgradeCosts: [150, 250, 400, 600, 850],
    placementRewards: [300, 200, 130, 80],
    trickCreditRate: 0.25,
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
};
