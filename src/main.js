import { CONFIG } from './config.js';
import { createWorld } from './scene.js';
import { getWaveHeight } from './water.js';
import {
  computeBoatStats,
  createJetSkiMesh,
  createJetSkiState,
  createSprayEffect,
  stepJetSkiPhysics,
  syncJetSkiMesh,
} from './jetski.js';
import { createChaseCamera } from './camera.js';
import { createHud } from './hud.js';
import { createInputController } from './input.js';

/**
 * Tidebreak — Phase 1 Main Bootstrap & Game Loop
 *
 * Extension hooks for Phase 2+:
 * - track/checkpoints: pass a track controller into gameState.track and tick in update()
 * - AI rivals: populate gameState.rivals with additional jet-ski states/meshes
 * - ramps & tricks: attach handlers to gameHooks.onTrick and terrain height override
 * - garage upgrades: call applyGarageUpgrades({ acceleration, topSpeed, handling, boost })
 */

function init() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  const world = createWorld(canvas, CONFIG);
  const hud = createHud(CONFIG);
  const controls = hud.getControlElements();
  const input = createInputController(controls, CONFIG.input);

  let upgrades = { ...CONFIG.defaultUpgrades };
  const playerState = createJetSkiState({
    stats: computeBoatStats(upgrades, CONFIG.jetski),
  });

  const jetSkiMesh = createJetSkiMesh(CONFIG);
  world.scene.add(jetSkiMesh);

  const spray = createSprayEffect(world.scene, CONFIG.spray);
  const chaseCamera = createChaseCamera(
    window.innerWidth / Math.max(1, window.innerHeight),
    CONFIG.camera
  );

  // Phase 2+ hooks
  const gameHooks = {
    onTrick: (state) => {
      // Phase 1 no-op hook: Phase 2 will trigger aerial/water trick animations & score
      state.tricksTriggered = (state.tricksTriggered || 0) + 1;
    },
    onCheckpoint: null, // Phase 2 track checkpoint callback
    getExtraSurfaceHeight: null, // Phase 2 ramp height override
  };

  input.onTrick(() => {
    if (gameState.running) {
      gameHooks.onTrick?.(playerState);
    }
  });

  const gameState = {
    running: false,
    elapsedTime: 0,
    player: playerState,
    rivals: [], // Phase 2 AI rivals
    track: null, // Phase 2 track & checkpoints
    fps: 60,
  };

  function surfaceHeightAt(x, z, time) {
    const waveY = getWaveHeight(x, z, time, CONFIG.water.waves);
    if (gameHooks.getExtraSurfaceHeight) {
      return Math.max(waveY, gameHooks.getExtraSurfaceHeight(x, z, time));
    }
    return waveY;
  }

  function applyGarageUpgrades(nextUpgrades = {}) {
    upgrades = { ...CONFIG.defaultUpgrades, ...nextUpgrades };
    playerState.stats = computeBoatStats(upgrades, CONFIG.jetski);
    return playerState.stats;
  }

  function handleResize() {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    world.resize(width, height);
    chaseCamera.resize(width / height);
  }

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleResize, 60);
  });
  handleResize();

  hud.onPlay(() => {
    gameState.running = true;
    input.setEnabled(true);
    hud.hideStartScreen();
  });

  // Initial pose on the waves for the animated title screen backdrop
  syncJetSkiMesh(jetSkiMesh, playerState);
  chaseCamera.reset(playerState);

  let lastTimestamp = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let lastFpsSample = lastTimestamp;
  const frameTimes = [];
  const hudEl = document.getElementById('hud');

  function syncTelemetryDataset() {
    if (!hudEl) return;
    const avgDt =
      frameTimes.length > 0
        ? frameTimes.reduce((sum, v) => sum + v, 0) / frameTimes.length
        : 0;
    const rollingFps = avgDt > 0 ? 1 / avgDt : gameState.fps;
    hudEl.dataset.fps = gameState.fps.toFixed(1);
    hudEl.dataset.rollingFps = rollingFps.toFixed(1);
    hudEl.dataset.dpr = String(world.renderer.getPixelRatio());
    hudEl.dataset.particles = String(spray.maxParticles);
    hudEl.dataset.waterSegments = String(CONFIG.water.segments);
    hudEl.dataset.tricks = String(playerState.tricksTriggered || 0);
    hudEl.dataset.heading = playerState.heading.toFixed(3);
    hudEl.dataset.boostActive = String(Boolean(playerState.boostActive));
  }

  function animate(now) {
    requestAnimationFrame(animate);

    const rawDt = (now - lastTimestamp) / 1000;
    lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Track rolling FPS for telemetry & verification
    fpsAccum += rawDt;
    fpsFrames += 1;
    if (rawDt > 0 && rawDt < 0.5) {
      frameTimes.push(rawDt);
      if (frameTimes.length > 90) frameTimes.shift();
    }
    if (now - lastFpsSample >= 500) {
      gameState.fps = fpsFrames / Math.max(0.001, fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
      lastFpsSample = now;
      syncTelemetryDataset();
    }

    gameState.elapsedTime += dt;
    const inputState = input.getState();

    if (gameState.running) {
      stepJetSkiPhysics(
        playerState,
        inputState,
        dt,
        surfaceHeightAt,
        gameState.elapsedTime,
        CONFIG.jetski
      );
      input.consumeTrick();
    } else {
      // Gentle bobbing at idle while on the start screen
      const idleWave = surfaceHeightAt(playerState.x, playerState.z, gameState.elapsedTime);
      playerState.y = idleWave + CONFIG.jetski.rideHeightOffset;
      playerState.pitch = Math.sin(gameState.elapsedTime * 1.4) * 0.05;
      playerState.roll = Math.cos(gameState.elapsedTime * 1.1) * 0.06;
    }

    syncJetSkiMesh(jetSkiMesh, playerState);
    world.update(gameState.elapsedTime, dt, playerState);
    spray.update(dt, playerState, gameState.running);
    chaseCamera.update(dt, playerState);
    world.render(chaseCamera.camera);

    hud.update(playerState, inputState, {
      fps: gameState.fps,
      running: gameState.running,
    });
  }

  // Lightweight debug/verification handle (also useful for Phase 2 tooling)
  window.__tidebreak = {
    config: CONFIG,
    gameState,
    gameHooks,
    input,
    hud,
    applyGarageUpgrades,
    getMeasuredFps: () => {
      if (frameTimes.length === 0) return gameState.fps;
      const avgDt = frameTimes.reduce((sum, v) => sum + v, 0) / frameTimes.length;
      return avgDt > 0 ? 1 / avgDt : gameState.fps;
    },
    getPixelRatio: () => world.renderer.getPixelRatio(),
    getParticleCap: () => spray.maxParticles,
    startGame: () => {
      gameState.running = true;
      input.setEnabled(true);
      hud.hideStartScreen();
    },
  };

  requestAnimationFrame(animate);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
