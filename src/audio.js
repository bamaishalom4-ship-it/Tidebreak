import { CONFIG } from './config.js';

/**
 * Tidebreak — Phase 3 Synthesized Web Audio Engine
 *
 * Pure procedural Web Audio API engine (zero external audio files).
 * Safely degrades to a no-op in Node or headless environments without AudioContext.
 */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getAudioContextCtor() {
  if (typeof globalThis === 'undefined') return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

function createWhiteNoiseBuffer(ctx, durationSeconds = 1.5) {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function safeSetTarget(param, value, time, timeConstant) {
  if (!param) return;
  try {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(value, time, Math.max(0.005, timeConstant));
    } else {
      param.value = value;
    }
  } catch {
    // Ignore parameter scheduling errors on closed/mocked contexts
  }
}

function disconnectNodes(nodes) {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Ignore already-disconnected nodes
    }
  }
}

export function createAudioEngine(config = CONFIG.audio) {
  const cfg = {
    ...CONFIG.audio,
    ...(config || {}),
  };

  const masterVolume = Number.isFinite(cfg.masterVolume) ? cfg.masterVolume : 0.34;
  const engineBaseHz = Number.isFinite(cfg.engineBaseHz) ? cfg.engineBaseHz : 68;
  const engineMaxHz = Number.isFinite(cfg.engineMaxHz) ? cfg.engineMaxHz : 185;
  const boostBonusHz = Number.isFinite(cfg.boostBonusHz) ? cfg.boostBonusHz : 46;
  const wakeVolume = Number.isFinite(cfg.wakeVolume) ? cfg.wakeVolume : 0.14;

  let ctx = null;
  let masterGain = null;
  let noiseBuffer = null;

  // Continuous engine graph
  let engineOscPrimary = null;
  let engineOscSub = null;
  let engineSubGain = null;
  let engineFilter = null;
  let engineGain = null;

  // Continuous water wake spray graph
  let wakeSource = null;
  let wakeFilter = null;
  let wakeGain = null;

  let muted = false;
  let destroyed = false;

  function canPlaySfx() {
    return !destroyed && !muted && Boolean(ctx) && Boolean(masterGain);
  }

  function initGraph() {
    if (destroyed || ctx) return Boolean(ctx);
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
      const now = ctx.currentTime || 0;

      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0 : masterVolume, now);
      masterGain.connect(ctx.destination);

      noiseBuffer = createWhiteNoiseBuffer(ctx, 1.5);

      // Hydrojet engine hum: sawtooth + warm sub triangle through low-pass filter
      engineOscPrimary = ctx.createOscillator();
      engineOscPrimary.type = 'sawtooth';
      engineOscPrimary.frequency.setValueAtTime(engineBaseHz, now);

      engineOscSub = ctx.createOscillator();
      engineOscSub.type = 'triangle';
      engineOscSub.frequency.setValueAtTime(engineBaseHz * 0.5, now);

      engineSubGain = ctx.createGain();
      engineSubGain.gain.setValueAtTime(0.65, now);

      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.setValueAtTime(240, now);
      engineFilter.Q.setValueAtTime(2.0, now);

      engineGain = ctx.createGain();
      engineGain.gain.setValueAtTime(0.0, now);

      engineOscPrimary.connect(engineFilter);
      engineOscSub.connect(engineSubGain);
      engineSubGain.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(masterGain);

      engineOscPrimary.start(now);
      engineOscSub.start(now);

      // Water wake spray: looping white-noise buffer through band-pass filter
      wakeSource = ctx.createBufferSource();
      wakeSource.buffer = noiseBuffer;
      wakeSource.loop = true;

      wakeFilter = ctx.createBiquadFilter();
      wakeFilter.type = 'bandpass';
      wakeFilter.frequency.setValueAtTime(750, now);
      wakeFilter.Q.setValueAtTime(0.95, now);

      wakeGain = ctx.createGain();
      wakeGain.gain.setValueAtTime(0.0, now);

      wakeSource.connect(wakeFilter);
      wakeFilter.connect(wakeGain);
      wakeGain.connect(masterGain);

      wakeSource.start(now);

      return true;
    } catch {
      ctx = null;
      masterGain = null;
      noiseBuffer = null;
      engineOscPrimary = null;
      engineOscSub = null;
      engineSubGain = null;
      engineFilter = null;
      engineGain = null;
      wakeSource = null;
      wakeFilter = null;
      wakeGain = null;
      return false;
    }
  }

  function unlock() {
    if (destroyed) return false;
    if (!ctx) {
      initGraph();
    }
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        const res = ctx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (ctx && masterGain && !destroyed) {
      const now = ctx.currentTime || 0;
      safeSetTarget(masterGain.gain, muted ? 0 : masterVolume, now, 0.03);
    }
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function update(jetSkiState, running, dt = 0.016) {
    if (destroyed || !ctx || !engineGain || !wakeGain) return;

    const now = ctx.currentTime || 0;
    const smoothTau = clamp(Number.isFinite(dt) && dt > 0 ? dt * 3.0 : 0.05, 0.025, 0.12);

    if (!running || muted || !jetSkiState) {
      safeSetTarget(engineGain.gain, 0, now, 0.06);
      safeSetTarget(wakeGain.gain, 0, now, 0.05);
      return;
    }

    const baseMax =
      jetSkiState.stats?.baseMaxSpeed || CONFIG.jetski.baseMaxSpeed || 28;
    const speed = Math.max(0, Number(jetSkiState.speed) || 0);
    const speedNorm = clamp(speed / Math.max(1, baseMax), 0, 1.35);
    const clampedSpeed = Math.min(1, speedNorm);
    const boostActive = Boolean(jetSkiState.boostActive);
    const airborne = Boolean(jetSkiState.airborne);
    const carveIntensity = clamp(Math.abs(Number(jetSkiState.steerSmoothed) || 0), 0, 1);

    // Engine pitch & filter modulation
    const airRevHz = airborne ? 22 : 0;
    const targetHz =
      engineBaseHz +
      (engineMaxHz - engineBaseHz) * clampedSpeed +
      (boostActive ? boostBonusHz : 0) +
      airRevHz;

    safeSetTarget(engineOscPrimary.frequency, targetHz, now, smoothTau);
    safeSetTarget(engineOscSub.frequency, targetHz * 0.5, now, smoothTau);

    const filterCutoff =
      230 +
      clampedSpeed * 560 +
      (boostActive ? 320 : 0) +
      (airborne ? 110 : 0);
    safeSetTarget(engineFilter.frequency, filterCutoff, now, smoothTau);

    const targetEngineGain =
      (0.14 + clampedSpeed * 0.14 + (boostActive ? 0.06 : 0)) *
      (airborne ? 0.85 : 1.0);
    safeSetTarget(engineGain.gain, targetEngineGain, now, smoothTau);

    // Wake spray noise: modulated by speed & carving, ducking smoothly to 0 when airborne
    if (airborne) {
      safeSetTarget(wakeGain.gain, 0, now, 0.04);
    } else {
      const wakeFreq = 680 + clampedSpeed * 1150 + carveIntensity * 720;
      const wakeQ = 0.85 + carveIntensity * 0.65;
      const wakeLevel =
        wakeVolume *
        clamp(
          clampedSpeed * 0.8 + carveIntensity * 0.55 * Math.min(1, clampedSpeed * 1.6),
          0,
          1.25
        );
      safeSetTarget(wakeFilter.frequency, wakeFreq, now, smoothTau);
      safeSetTarget(wakeFilter.Q, wakeQ, now, smoothTau);
      safeSetTarget(wakeGain.gain, wakeLevel, now, smoothTau);
    }
  }

  function scheduleTone({
    type = 'triangle',
    startFreq,
    endFreq = startFreq,
    startTime,
    duration,
    peakGain = 0.25,
    attack = 0.01,
    filterFreq = null,
    filterQ = 1.0,
  }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const nodes = [osc, gain];

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration
      );
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (filterFreq !== null) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, startTime);
      filter.Q.setValueAtTime(filterQ, startTime);
      osc.connect(filter);
      filter.connect(gain);
      nodes.push(filter);
    } else {
      osc.connect(gain);
    }

    gain.connect(masterGain);
    osc.onended = () => disconnectNodes(nodes);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function scheduleNoiseBurst({
    startTime,
    duration,
    startFreq,
    endFreq = startFreq,
    q = 1.2,
    peakGain = 0.22,
    attack = 0.015,
    filterType = 'bandpass',
  }) {
    if (!noiseBuffer) return;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const nodes = [src, filter, gain];

    src.buffer = noiseBuffer;
    src.loop = true;

    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        startTime + duration
      );
    }
    filter.Q.setValueAtTime(q, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);

    src.onended = () => disconnectNodes(nodes);
    const offset = Math.random() * 0.5;
    src.start(startTime, offset);
    src.stop(startTime + duration + 0.02);
  }

  function playBoost() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      // Sub punch
      scheduleTone({
        type: 'sine',
        startFreq: 130,
        endFreq: 44,
        startTime: now,
        duration: 0.24,
        peakGain: 0.42,
        attack: 0.008,
      });
      // Resonant turbo sweep
      scheduleTone({
        type: 'sawtooth',
        startFreq: 170,
        endFreq: 540,
        startTime: now,
        duration: 0.34,
        peakGain: 0.16,
        attack: 0.02,
        filterFreq: 1600,
        filterQ: 4.5,
      });
      scheduleNoiseBurst({
        startTime: now,
        duration: 0.36,
        startFreq: 480,
        endFreq: 2600,
        q: 2.2,
        peakGain: 0.24,
        attack: 0.025,
      });
    } catch {
      // Safe no-op
    }
  }

  function playRampLaunch() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      // Airy upward pitch whoosh
      scheduleNoiseBurst({
        startTime: now,
        duration: 0.32,
        startFreq: 380,
        endFreq: 2200,
        q: 1.4,
        peakGain: 0.24,
        attack: 0.02,
      });
      scheduleTone({
        type: 'triangle',
        startFreq: 210,
        endFreq: 610,
        startTime: now,
        duration: 0.26,
        peakGain: 0.18,
        attack: 0.015,
      });
    } catch {
      // Safe no-op
    }
  }

  function playTrickStart() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      // Snappy rising synth triad chirp (C5 -> E5 -> G5)
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        scheduleTone({
          type: 'triangle',
          startFreq: freq,
          endFreq: freq * 1.03,
          startTime: now + idx * 0.042,
          duration: 0.11,
          peakGain: 0.2,
          attack: 0.006,
        });
      });
    } catch {
      // Safe no-op
    }
  }

  function playTrickLand(clean = true) {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      if (clean) {
        // Bright celebratory chord arpeggio (C5 -> E5 -> G5 -> C6)
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          scheduleTone({
            type: idx === notes.length - 1 ? 'sine' : 'triangle',
            startFreq: freq,
            endFreq: freq,
            startTime: now + idx * 0.048,
            duration: 0.22 + idx * 0.03,
            peakGain: 0.22,
            attack: 0.008,
          });
        });
      } else {
        // Muffled low thump + splash
        scheduleTone({
          type: 'sine',
          startFreq: 125,
          endFreq: 46,
          startTime: now,
          duration: 0.22,
          peakGain: 0.34,
          attack: 0.008,
          filterFreq: 320,
        });
        scheduleNoiseBurst({
          startTime: now,
          duration: 0.28,
          startFreq: 720,
          endFreq: 280,
          q: 0.9,
          peakGain: 0.24,
          attack: 0.012,
        });
      }
    } catch {
      // Safe no-op
    }
  }

  function playSplash(intensity = 0.8) {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      const level = clamp(Number.isFinite(intensity) ? intensity : 0.8, 0.15, 1.5);
      scheduleNoiseBurst({
        startTime: now,
        duration: 0.2 + level * 0.14,
        startFreq: 950 + level * 520,
        endFreq: 340,
        q: 0.85,
        peakGain: clamp(0.18 * level, 0.06, 0.34),
        attack: 0.01,
      });
    } catch {
      // Safe no-op
    }
  }

  function playCheckpoint(isLap = false, isFinish = false) {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      if (isFinish) {
        // Full 4-note victory chord fanfare (C5 -> E5 -> G5 -> C6 + harmonic bloom)
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          scheduleTone({
            type: 'triangle',
            startFreq: freq,
            endFreq: freq,
            startTime: now + idx * 0.075,
            duration: 0.36 + (idx === notes.length - 1 ? 0.22 : 0),
            peakGain: 0.24,
            attack: 0.01,
          });
        });
        scheduleTone({
          type: 'sine',
          startFreq: 523.25,
          endFreq: 523.25,
          startTime: now + 0.225,
          duration: 0.5,
          peakGain: 0.16,
          attack: 0.015,
        });
      } else if (isLap) {
        // Ascending 3-note lap fanfare (D5 -> F#5 -> A5)
        const notes = [587.33, 739.99, 880.0];
        notes.forEach((freq, idx) => {
          scheduleTone({
            type: 'triangle',
            startFreq: freq,
            endFreq: freq,
            startTime: now + idx * 0.07,
            duration: 0.24,
            peakGain: 0.23,
            attack: 0.008,
          });
        });
      } else {
        // Crisp single-note gate ping
        scheduleTone({
          type: 'sine',
          startFreq: 880,
          endFreq: 932.33,
          startTime: now,
          duration: 0.15,
          peakGain: 0.22,
          attack: 0.006,
        });
      }
    } catch {
      // Safe no-op
    }
  }

  function playCollision() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      // Low-pitched rubbery buoy/hull thump
      scheduleTone({
        type: 'sine',
        startFreq: 145,
        endFreq: 45,
        startTime: now,
        duration: 0.17,
        peakGain: 0.38,
        attack: 0.005,
        filterFreq: 360,
      });
      scheduleNoiseBurst({
        startTime: now,
        duration: 0.08,
        startFreq: 320,
        endFreq: 160,
        q: 1.6,
        peakGain: 0.14,
        attack: 0.005,
      });
    } catch {
      // Safe no-op
    }
  }

  function playUiClick() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      scheduleTone({
        type: 'triangle',
        startFreq: 760,
        endFreq: 520,
        startTime: now,
        duration: 0.048,
        peakGain: 0.16,
        attack: 0.004,
      });
    } catch {
      // Safe no-op
    }
  }

  function playUpgrade() {
    if (!canPlaySfx()) return;
    try {
      const now = ctx.currentTime || 0;
      // Bright 2-note purchase chime (G5 -> C6)
      scheduleTone({
        type: 'triangle',
        startFreq: 783.99,
        endFreq: 783.99,
        startTime: now,
        duration: 0.14,
        peakGain: 0.22,
        attack: 0.006,
      });
      scheduleTone({
        type: 'sine',
        startFreq: 1046.5,
        endFreq: 1046.5,
        startTime: now + 0.07,
        duration: 0.26,
        peakGain: 0.24,
        attack: 0.006,
      });
    } catch {
      // Safe no-op
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;

    const stoppable = [engineOscPrimary, engineOscSub, wakeSource];
    for (const node of stoppable) {
      if (!node) continue;
      try {
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }

    disconnectNodes([
      engineOscPrimary,
      engineOscSub,
      engineSubGain,
      engineFilter,
      engineGain,
      wakeSource,
      wakeFilter,
      wakeGain,
      masterGain,
    ]);

    if (ctx && typeof ctx.close === 'function') {
      try {
        const res = ctx.close();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
    }

    ctx = null;
    masterGain = null;
    noiseBuffer = null;
    engineOscPrimary = null;
    engineOscSub = null;
    engineSubGain = null;
    engineFilter = null;
    engineGain = null;
    wakeSource = null;
    wakeFilter = null;
    wakeGain = null;
  }

  return {
    unlock,
    setMuted,
    isMuted,
    update,
    playBoost,
    playRampLaunch,
    playTrickStart,
    playTrickLand,
    playSplash,
    playCheckpoint,
    playCollision,
    playUiClick,
    playUpgrade,
    destroy,
  };
}
