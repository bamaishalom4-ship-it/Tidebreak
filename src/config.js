/**
 * Tidebreak — Central Configuration (Phase 1 + Phase 2 + Phase 3)
 *
 * All tunable parameters for rendering, ocean waves, multi-track environments,
 * arcade & airborne trick physics, AI rivals, collisions, synthesized audio,
 * and Garage upgrades + hull liveries.
 */

const CORAL_BAY_WAVES = [
  { dirX: 0.86, dirZ: 0.51, amplitude: 0.38, freq: 0.085, speed: 1.55, phase: 0.0 },
  { dirX: -0.45, dirZ: 0.89, amplitude: 0.24, freq: 0.135, speed: 2.05, phase: 1.3 },
  { dirX: 0.22, dirZ: -0.97, amplitude: 0.15, freq: 0.21, speed: 2.65, phase: 2.7 },
  { dirX: -0.92, dirZ: -0.39, amplitude: 0.09, freq: 0.31, speed: 3.2, phase: 0.9 },
];

const SUNSET_ATOLL_WAVES = [
  { dirX: 0.78, dirZ: 0.62, amplitude: 0.44, freq: 0.08, speed: 1.65, phase: 0.4 },
  { dirX: -0.58, dirZ: 0.81, amplitude: 0.28, freq: 0.13, speed: 2.15, phase: 1.7 },
  { dirX: 0.31, dirZ: -0.95, amplitude: 0.17, freq: 0.2, speed: 2.7, phase: 2.2 },
  { dirX: -0.88, dirZ: -0.47, amplitude: 0.11, freq: 0.3, speed: 3.35, phase: 0.6 },
];

const STORM_COVE_WAVES = [
  { dirX: 0.91, dirZ: 0.41, amplitude: 0.5, freq: 0.095, speed: 2.0, phase: 0.2 },
  { dirX: -0.42, dirZ: 0.91, amplitude: 0.33, freq: 0.155, speed: 2.55, phase: 1.1 },
  { dirX: 0.25, dirZ: -0.97, amplitude: 0.21, freq: 0.23, speed: 3.1, phase: 2.9 },
  { dirX: -0.94, dirZ: -0.34, amplitude: 0.13, freq: 0.35, speed: 3.8, phase: 1.4 },
];

const CORAL_BAY_WAYPOINTS = [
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
];

const CORAL_BAY_RAMPS = [
  { id: 'ramp-straight', x: 0, z: -48, heading: 0.0, length: 13, width: 8.5, height: 3.1, launchBoost: 1.15 },
  { id: 'ramp-east', x: 122, z: -62, heading: 2.72, length: 13, width: 8.5, height: 3.2, launchBoost: 1.15 },
  { id: 'ramp-south', x: 42, z: 86, heading: 1.02, length: 13, width: 8.5, height: 3.0, launchBoost: 1.12 },
  { id: 'ramp-west', x: -58, z: 56, heading: -0.2, length: 12, width: 8.5, height: 2.9, launchBoost: 1.12 },
];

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
    waves: CORAL_BAY_WAVES,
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
   */
  defaultUpgrades: {
    acceleration: 0,
    topSpeed: 0,
    handling: 0,
    boost: 0,
  },

  jetski: {
    baseMaxSpeed: 28.0,
    boostMaxSpeed: 40.0,
    acceleration: 15.0,
    boostAcceleration: 28.0,
    drag: 0.45,
    cornerSpeedScrub: 0.14,
    speedDisplayScale: 3.0,

    maxTurnRate: 2.15,
    steerSmoothing: 8.5,
    driftGrip: 3.4,
    carveRollAngle: 0.34,

    boostDuration: 2.0,
    boostCooldown: 5.0,

    hullLengthHalf: 1.55,
    hullWidthHalf: 0.65,
    rideHeightOffset: 0.14,
    heaveSmoothing: 10.0,
    pitchSmoothing: 8.0,
    rollSmoothing: 9.0,
    wavePitchScale: 0.85,
    waveRollScale: 0.55,

    gravity: 22.0,
    airSteerFactor: 0.32,
    splashScrubFactor: 0.08,
    failedTrickScrub: 0.18,

    upgradePerLevel: {
      acceleration: 0.08,
      topSpeed: 0.06,
      handling: 0.07,
      boost: 0.08,
    },
  },

  /**
   * Default track config (Coral Bay Circuit) — kept at CONFIG.track for
   * backwards compatibility with Phase 2 tests and imports.
   */
  track: {
    id: 'coral-bay',
    name: 'Coral Bay Circuit',
    laps: 3,
    gateWidth: 28,
    gateCatchRadius: 18,
    waypoints: CORAL_BAY_WAYPOINTS,
    colors: {
      activeGate: 0x00ffd0,
      upcomingGate: 0xff6b2b,
      finishGate: 0xffd12e,
      pylonStripe: 0xf7fbff,
    },
  },

  /**
   * Default ramps (Coral Bay) — kept at CONFIG.ramps for backwards compatibility.
   */
  ramps: CORAL_BAY_RAMPS,

  /**
   * Phase 3: Selectable racing circuits with distinct weather/lighting,
   * ocean palettes, wave energy, gate layouts, jump ramps, and credit multipliers.
   */
  tracks: [
    {
      id: 'coral-bay',
      name: 'Coral Bay',
      subtitle: 'Balanced tropical circuit',
      difficulty: 'EASY',
      laps: 3,
      rewardMultiplier: 1.0,
      gateWidth: 28,
      gateCatchRadius: 18,
      waypoints: CORAL_BAY_WAYPOINTS,
      ramps: CORAL_BAY_RAMPS,
      sceneTheme: {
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
      waterTheme: {
        deepColor: 0x073b66,
        shallowColor: 0x1cb5b0,
        foamColor: 0xe8fbff,
        fresnelPower: 2.6,
        waves: CORAL_BAY_WAVES,
      },
    },
    {
      id: 'sunset-atoll',
      name: 'Sunset Atoll',
      subtitle: 'Golden swell & wide sweepers',
      difficulty: 'MEDIUM',
      laps: 3,
      rewardMultiplier: 1.15,
      gateWidth: 28,
      gateCatchRadius: 18,
      waypoints: [
        { x: 0, z: -12 },
        { x: -10, z: -72 },
        { x: -58, z: -142 },
        { x: -125, z: -110 },
        { x: -135, z: -22 },
        { x: -172, z: 65 },
        { x: -95, z: 132 },
        { x: 30, z: 120 },
        { x: 72, z: 42 },
        { x: 48, z: -12 },
      ],
      ramps: [
        { id: 'sunset-r1', x: -5, z: -44, heading: 0.16, length: 13, width: 8.5, height: 3.3, launchBoost: 1.18 },
        { id: 'sunset-r2', x: -131, z: -64, heading: -3.03, length: 13, width: 8.5, height: 3.3, launchBoost: 1.18 },
        { id: 'sunset-r3', x: -32, z: 126, heading: -1.66, length: 13, width: 8.5, height: 3.2, launchBoost: 1.16 },
        { id: 'sunset-r4', x: 60, z: 14, heading: 0.42, length: 12.5, width: 8.5, height: 3.1, launchBoost: 1.14 },
      ],
      sceneTheme: {
        skyColor: 0xe06b48,
        horizonColor: 0xffcfa1,
        fogNear: 85,
        fogFar: 350,
        sunColor: 0xffd58f,
        sunIntensity: 2.05,
        sunPosition: { x: -110, y: 55, z: -90 },
        hemiSkyColor: 0xffb88c,
        hemiGroundColor: 0x263859,
        hemiIntensity: 0.82,
      },
      waterTheme: {
        deepColor: 0x0b224d,
        shallowColor: 0x168a99,
        foamColor: 0xfff0dc,
        fresnelPower: 2.8,
        waves: SUNSET_ATOLL_WAVES,
      },
    },
    {
      id: 'storm-cove',
      name: 'Storm Cove',
      subtitle: 'Heavy chop & tight slalom',
      difficulty: 'PRO',
      laps: 3,
      rewardMultiplier: 1.3,
      gateWidth: 26,
      gateCatchRadius: 17,
      waypoints: [
        { x: 0, z: -12 },
        { x: 26, z: -68 },
        { x: -24, z: -122 },
        { x: 38, z: -155 },
        { x: 95, z: -58 },
        { x: 52, z: 8 },
        { x: 88, z: 86 },
        { x: 12, z: 118 },
        { x: -58, z: 72 },
        { x: -36, z: 18 },
      ],
      ramps: [
        { id: 'storm-r1', x: 13, z: -40, heading: -0.43, length: 13, width: 8.5, height: 3.4, launchBoost: 1.2 },
        { id: 'storm-r2', x: 62, z: -102, heading: -2.6, length: 13, width: 8.5, height: 3.4, launchBoost: 1.2 },
        { id: 'storm-r3', x: 48, z: 102, heading: 1.18, length: 13, width: 8.5, height: 3.2, launchBoost: 1.18 },
        { id: 'storm-r4', x: -47, z: 44, heading: -0.38, length: 12.5, width: 8.5, height: 3.2, launchBoost: 1.18 },
      ],
      sceneTheme: {
        skyColor: 0x3b5875,
        horizonColor: 0x7c9ab3,
        fogNear: 75,
        fogFar: 300,
        sunColor: 0xd4e8ff,
        sunIntensity: 1.45,
        sunPosition: { x: 65, y: 95, z: -45 },
        hemiSkyColor: 0x8ea9c4,
        hemiGroundColor: 0x10283b,
        hemiIntensity: 0.78,
      },
      waterTheme: {
        deepColor: 0x061f36,
        shallowColor: 0x136b78,
        foamColor: 0xf4fbff,
        fresnelPower: 2.3,
        waves: STORM_COVE_WAVES,
      },
    },
  ],

  /**
   * Phase 3: Hull paint liveries selectable/unlockable in the Garage.
   */
  liveries: [
    {
      id: 'solar-flare',
      name: 'Solar Flare',
      cost: 0,
      swatch: '#ff5a1f',
      accentSwatch: '#00d9ff',
      palette: {
        hull: 0xff5a1f,
        hullLower: 0xd93800,
        accent: 0x00d9ff,
        vest: 0x00c8f0,
        helmet: 0xf6f9fc,
      },
    },
    {
      id: 'glacier-pulse',
      name: 'Glacier Pulse',
      cost: 100,
      swatch: '#e8f7ff',
      accentSwatch: '#00e5ff',
      palette: {
        hull: 0xeaf7ff,
        hullLower: 0x88b4cc,
        accent: 0x00e5ff,
        vest: 0x0099ff,
        helmet: 0x0f2538,
      },
    },
    {
      id: 'viper-volt',
      name: 'Viper Volt',
      cost: 150,
      swatch: '#7dff1a',
      accentSwatch: '#18222e',
      palette: {
        hull: 0x7dff1a,
        hullLower: 0x3ba800,
        accent: 0x18222e,
        vest: 0x151e29,
        helmet: 0x7dff1a,
      },
    },
    {
      id: 'crimson-tide',
      name: 'Crimson Tide',
      cost: 200,
      swatch: '#e6223a',
      accentSwatch: '#ffd036',
      palette: {
        hull: 0xe6223a,
        hullLower: 0x990e22,
        accent: 0xffd036,
        vest: 0xffd036,
        helmet: 0xfafcff,
      },
    },
    {
      id: 'midnight-gold',
      name: 'Midnight Gold',
      cost: 300,
      swatch: '#1c2433',
      accentSwatch: '#ffd036',
      palette: {
        hull: 0x1c2433,
        hullLower: 0x0d121c,
        accent: 0xffd036,
        vest: 0xffc41f,
        helmet: 0xffd036,
      },
    },
  ],

  /**
   * Phase 3: Island shoreline & boat-to-boat collision tuning.
   */
  collision: {
    boatRadius: 1.45,
    islandPadding: 2.2,
    islandBounceFactor: 0.45,
    islandSpeedKeep: 0.72,
    boatBounceImpulse: 3.6,
  },

  /**
   * Phase 3: Synthesized Web Audio defaults.
   */
  audio: {
    masterVolume: 0.34,
    engineBaseHz: 68,
    engineMaxHz: 185,
    boostBonusHz: 46,
    wakeVolume: 0.14,
  },

  tricks: {
    minAirHeight: 0.65,
    minLandingCompletion: 0.65,
    boostRefillRatio: 1.0,
    moves: [
      { id: 'spin360', name: '360 SPIN', points: 250, duration: 0.62, axis: 'spin' },
      { id: 'barrel', name: 'BARREL ROLL', points: 300, duration: 0.68, axis: 'roll' },
      { id: 'backflip', name: 'BACKFLIP', points: 400, duration: 0.78, axis: 'flip' },
      { id: 'whip', name: 'TIDAL WHIP', points: 350, duration: 0.65, axis: 'whip' },
    ],
  },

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
    defaultLivery: 'solar-flare',
    defaultTrackId: 'coral-bay',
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
    emitRateBase: 55,
    emitRateBoost: 120,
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
