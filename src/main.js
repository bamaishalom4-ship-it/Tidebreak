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
  triggerAirTrick,
} from './jetski.js';
import { createChaseCamera } from './camera.js';
import { createHud } from './hud.js';
import { createInputController } from './input.js';
import {
  buildTrackData,
  checkCheckpointCrossing,
  computeRacerProgress,
  createRaceProgress,
  createTrackMesh,
  rankRacers,
} from './track.js';
import { createRampsMesh, evaluateRampContact } from './ramps.js';
import { computeAiInput, createRivalDriver } from './ai.js';
import {
  awardRaceCredits,
  createGarageState,
  purchaseUpgrade,
} from './garage.js';

/**
 * Tidebreak — Phase 2 Main Bootstrap & Race Loop
 *
 * Integrates:
 * - Closed-loop bay track with animated checkpoint gates & 3-lap racing
 * - 3 AI rivals racing on the same arcade jet-ski physics
 * - Floating jump ramps + airborne trick system with boost refill rewards
 * - Persistent Garage with 4 upgrade stats feeding directly into boat physics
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

  // Garage & persistence
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  let garageState = createGarageState(storage, CONFIG.garage);

  // Track & ramps
  const trackData = buildTrackData(CONFIG.track.waypoints);
  const trackVisuals = createTrackMesh(trackData, CONFIG.track);
  world.scene.add(trackVisuals.group);

  const rampsVisuals = createRampsMesh(CONFIG.ramps, CONFIG);
  world.scene.add(rampsVisuals.group);

  // Player state & visuals
  const playerState = createJetSkiState({
    x: 0,
    z: 0,
    heading: trackData.checkpoints[0]?.heading ?? 0,
    stats: computeBoatStats(garageState.upgrades, CONFIG.jetski),
  });
  const jetSkiMesh = createJetSkiMesh(CONFIG);
  world.scene.add(jetSkiMesh);

  const spray = createSprayEffect(world.scene, CONFIG.spray);
  const chaseCamera = createChaseCamera(
    window.innerWidth / Math.max(1, window.innerHeight),
    CONFIG.camera
  );

  // AI Rivals
  const rivals = CONFIG.rivals.roster.map((spec) => {
    const driver = createRivalDriver(spec, trackData, CONFIG);
    const mesh = createJetSkiMesh(CONFIG, spec.palette);
    world.scene.add(mesh);
    return { driver, mesh };
  });

  // Race state
  const gameState = {
    mode: 'start', // 'start' | 'garage' | 'racing' | 'finished'
    running: false,
    elapsedTime: 0,
    raceTime: 0,
    player: playerState,
    playerProgress: createRaceProgress(CONFIG.track.laps, trackData.checkpoints.length),
    playerRank: 1,
    totalRacers: 1 + rivals.length,
    rivals,
    trackData,
    lastReward: null,
    fps: 60,
  };

  function waveHeightAt(x, z, time) {
    return getWaveHeight(x, z, time, CONFIG.water.waves);
  }

  function rampEvalAt(x, z, vx, vz, time) {
    const baseWaveY = waveHeightAt(x, z, time);
    return evaluateRampContact(x, z, vx, vz, CONFIG.ramps, baseWaveY);
  }

  function applyGarageUpgrades(nextUpgrades = {}) {
    garageState.upgrades = { ...CONFIG.defaultUpgrades, ...nextUpgrades };
    playerState.stats = computeBoatStats(garageState.upgrades, CONFIG.jetski);
    return playerState.stats;
  }

  function resetRaceEntities() {
    const startGate = trackData.checkpoints[0];
    const startHeading = startGate ? startGate.heading : 0;

    Object.assign(
      playerState,
      createJetSkiState({
        x: 0,
        y: waveHeightAt(0, 0, gameState.elapsedTime) + CONFIG.jetski.rideHeightOffset,
        z: 0,
        heading: startHeading,
        stats: computeBoatStats(garageState.upgrades, CONFIG.jetski),
      })
    );

    gameState.playerProgress = createRaceProgress(
      CONFIG.track.laps,
      trackData.checkpoints.length
    );
    gameState.raceTime = 0;
    gameState.playerRank = 1;
    gameState.lastReward = null;

    rivals.forEach((entry, idx) => {
      const spec = CONFIG.rivals.roster[idx];
      const fresh = createRivalDriver(spec, trackData, CONFIG);
      entry.driver = fresh;
      entry.driver.state.y =
        waveHeightAt(fresh.state.x, fresh.state.z, gameState.elapsedTime) +
        CONFIG.jetski.rideHeightOffset;
      syncJetSkiMesh(entry.mesh, entry.driver.state);
    });

    syncJetSkiMesh(jetSkiMesh, playerState);
    chaseCamera.reset(playerState);
  }

  // Trick hook (wired to TRICK button & Spacebar)
  const gameHooks = {
    onTrick: (state) => {
      state.tricksTriggered = (state.tricksTriggered || 0) + 1;
      const result = triggerAirTrick(state, CONFIG.tricks);
      if (result.started) {
        hud.showTrickCallout?.(`${result.move.name}!`, 'active');
      }
      return result;
    },
    onCheckpoint: (event) => {
      if (event.lapCompleted && !event.raceFinished) {
        hud.showTrickCallout?.(`LAP ${gameState.playerProgress.lap}/${CONFIG.track.laps}`, 'lap');
      }
    },
  };

  input.onTrick(() => {
    if (gameState.running) {
      gameHooks.onTrick(playerState);
    }
  });

  function startRace() {
    resetRaceEntities();
    gameState.mode = 'racing';
    gameState.running = true;
    input.setEnabled(true);
    hud.hideStartScreen();
    hud.hideGarage?.();
    hud.hideFinishScreen?.();
  }

  function openGarage() {
    gameState.mode = 'garage';
    gameState.running = false;
    input.setEnabled(false);
    hud.hideStartScreen();
    hud.hideFinishScreen?.();
    hud.renderGarage?.(garageState, CONFIG.garage);
    hud.showGarage?.();
  }

  function closeGarageToStart() {
    gameState.mode = 'start';
    gameState.running = false;
    input.setEnabled(false);
    hud.hideGarage?.();
    hud.renderGarage?.(garageState, CONFIG.garage);
    hud.showStartScreen();
  }

  function finishRace() {
    if (gameState.mode === 'finished') return;
    gameState.mode = 'finished';
    gameState.running = false;
    input.setEnabled(false);

    const outcome = awardRaceCredits(
      garageState,
      gameState.playerRank,
      playerState.trickScore,
      gameState.raceTime,
      CONFIG.garage,
      storage
    );
    garageState = outcome.state;
    gameState.lastReward = outcome.reward;

    hud.showFinishScreen?.({
      rank: gameState.playerRank,
      totalRacers: gameState.totalRacers,
      raceTime: gameState.raceTime,
      trickScore: playerState.trickScore,
      cleanLandings: playerState.cleanLandings,
      reward: outcome.reward,
      credits: garageState.credits,
    });
  }

  hud.onPlay(startRace);
  hud.onOpenGarage?.(openGarage);
  hud.onCloseGarage?.(closeGarageToStart);
  hud.onPurchaseUpgrade?.((statKey) => {
    const res = purchaseUpgrade(garageState, statKey, CONFIG.garage, storage);
    if (res.ok) {
      garageState = res.state;
      applyGarageUpgrades(garageState.upgrades);
    }
    hud.renderGarage?.(garageState, CONFIG.garage);
  });
  hud.onRaceAgain?.(startRace);
  hud.renderGarage?.(garageState, CONFIG.garage);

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

  resetRaceEntities();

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
    hudEl.dataset.mode = gameState.mode;
    hudEl.dataset.lap = String(gameState.playerProgress.lap);
    hudEl.dataset.checkpoint = String(gameState.playerProgress.nextCheckpoint);
    hudEl.dataset.rank = String(gameState.playerRank);
    hudEl.dataset.airborne = String(Boolean(playerState.airborne));
    hudEl.dataset.trickScore = String(playerState.trickScore || 0);
    hudEl.dataset.credits = String(garageState.credits || 0);
  }

  function computeNextGateAngle() {
    const cp = trackData.checkpoints[gameState.playerProgress.nextCheckpoint];
    if (!cp) return 0;
    const dx = cp.x - playerState.x;
    const dz = cp.z - playerState.z;
    const forwardX = -Math.sin(playerState.heading);
    const forwardZ = -Math.cos(playerState.heading);
    const rightX = Math.cos(playerState.heading);
    const rightZ = -Math.sin(playerState.heading);
    const fwdDot = dx * forwardX + dz * forwardZ;
    const rightDot = dx * rightX + dz * rightZ;
    return Math.atan2(rightDot, fwdDot);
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
      gameState.raceTime += dt;

      const prevX = playerState.x;
      const prevZ = playerState.z;
      const prevCleanLandings = playerState.cleanLandings || 0;

      stepJetSkiPhysics(
        playerState,
        inputState,
        dt,
        waveHeightAt,
        gameState.elapsedTime,
        CONFIG.jetski,
        rampEvalAt
      );
      input.consumeTrick();

      if ((playerState.cleanLandings || 0) > prevCleanLandings && playerState.lastTrickName) {
        hud.showTrickCallout?.(
          `${playerState.lastTrickName} +${playerState.lastTrickBonus} • BOOST!`,
          'landed'
        );
      }

      const cpEvent = checkCheckpointCrossing(
        gameState.playerProgress,
        prevX,
        prevZ,
        playerState.x,
        playerState.z,
        trackData,
        gameState.raceTime,
        CONFIG.track.gateWidth,
        CONFIG.track.gateCatchRadius
      );
      if (cpEvent.crossed) {
        gameHooks.onCheckpoint?.(cpEvent);
      }

      // Compute player progress for AI rubber-banding
      const playerProgScore = computeRacerProgress(
        playerState,
        gameState.playerProgress,
        trackData
      );

      // Step AI rivals
      const rankingInput = [
        { id: 'player', progress: playerProgScore, finished: gameState.playerProgress.finished, finishTime: gameState.playerProgress.finishTime },
      ];

      for (const entry of rivals) {
        const rival = entry.driver;
        const rPrevX = rival.state.x;
        const rPrevZ = rival.state.z;
        const aiInput = computeAiInput(
          rival,
          trackData,
          playerProgScore,
          gameState.elapsedTime,
          CONFIG.rivals
        );
        if (aiInput.trick && rival.state.airborne && !rival.state.activeTrick) {
          triggerAirTrick(rival.state, CONFIG.tricks);
        }
        stepJetSkiPhysics(
          rival.state,
          aiInput,
          dt,
          waveHeightAt,
          gameState.elapsedTime,
          CONFIG.jetski,
          rampEvalAt
        );
        checkCheckpointCrossing(
          rival.progress,
          rPrevX,
          rPrevZ,
          rival.state.x,
          rival.state.z,
          trackData,
          gameState.raceTime,
          CONFIG.track.gateWidth,
          CONFIG.track.gateCatchRadius
        );
        syncJetSkiMesh(entry.mesh, rival.state);

        rankingInput.push({
          id: rival.id,
          progress: computeRacerProgress(rival.state, rival.progress, trackData),
          finished: rival.progress.finished,
          finishTime: rival.progress.finishTime,
        });
      }

      const ranked = rankRacers(rankingInput);
      const playerEntry = ranked.find((r) => r.id === 'player');
      gameState.playerRank = playerEntry ? playerEntry.rank : 1;

      if (cpEvent.raceFinished) {
        finishRace();
      }
    } else {
      // Gentle bobbing at idle while on start/garage/finish screens
      const idleWave = waveHeightAt(playerState.x, playerState.z, gameState.elapsedTime);
      playerState.y = idleWave + CONFIG.jetski.rideHeightOffset;
      playerState.pitch = Math.sin(gameState.elapsedTime * 1.4) * 0.05;
      playerState.roll = Math.cos(gameState.elapsedTime * 1.1) * 0.06;

      for (const entry of rivals) {
        const rState = entry.driver.state;
        rState.y = waveHeightAt(rState.x, rState.z, gameState.elapsedTime) + CONFIG.jetski.rideHeightOffset;
        rState.pitch = Math.sin(gameState.elapsedTime * 1.3 + rState.x) * 0.04;
        rState.roll = Math.cos(gameState.elapsedTime * 1.0 + rState.z) * 0.05;
        syncJetSkiMesh(entry.mesh, rState);
      }
    }

    syncJetSkiMesh(jetSkiMesh, playerState);
    world.update(gameState.elapsedTime, dt, playerState);
    trackVisuals.update(
      gameState.elapsedTime,
      gameState.playerProgress.nextCheckpoint,
      waveHeightAt
    );
    rampsVisuals.update(gameState.elapsedTime, waveHeightAt);
    spray.update(dt, playerState, gameState.running && !playerState.airborne);
    chaseCamera.update(dt, playerState);
    world.render(chaseCamera.camera);

    hud.update(playerState, inputState, {
      fps: gameState.fps,
      running: gameState.running,
      lap: gameState.playerProgress.lap,
      totalLaps: CONFIG.track.laps,
      checkpoint: gameState.playerProgress.nextCheckpoint,
      totalCheckpoints: trackData.checkpoints.length,
      rank: gameState.playerRank,
      totalRacers: gameState.totalRacers,
      raceTime: gameState.raceTime,
      nextGateAngle: computeNextGateAngle(),
      credits: garageState.credits,
    });
  }

  // Debug & verification handle
  window.__tidebreak = {
    config: CONFIG,
    gameState,
    gameHooks,
    input,
    hud,
    applyGarageUpgrades,
    startRace,
    openGarage,
    finishRace,
    getGarageState: () => garageState,
    getMeasuredFps: () => {
      if (frameTimes.length === 0) return gameState.fps;
      const avgDt = frameTimes.reduce((sum, v) => sum + v, 0) / frameTimes.length;
      return avgDt > 0 ? 1 / avgDt : gameState.fps;
    },
    getPixelRatio: () => world.renderer.getPixelRatio(),
    getParticleCap: () => spray.maxParticles,
  };

  requestAnimationFrame(animate);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
