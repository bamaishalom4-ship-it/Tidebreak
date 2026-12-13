import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * HUD & Start Screen DOM controller for Tidebreak.
 * Minimizes per-frame DOM writes by diffing cached telemetry values.
 *
 * @param {object} config - Root CONFIG object
 */
export function createHud(config = CONFIG) {
  const startScreen = document.getElementById('start-screen');
  const hudRoot = document.getElementById('hud');
  const playBtn = document.getElementById('play-btn');

  const speedValueEl = document.getElementById('speed-value');
  const boostBarFillEl = document.getElementById('boost-bar-fill');
  const boostStatusEl = document.getElementById('boost-status');
  const boostPanelEl = boostBarFillEl?.closest('.boost-panel') ?? null;

  const steerZone = document.getElementById('steer-zone');
  const steerKnob = document.getElementById('steer-knob');
  const boostBtn = document.getElementById('boost-btn');
  const trickBtn = document.getElementById('trick-btn');
  const tiltBtn = document.getElementById('tilt-btn');
  const tiltLabelEl = tiltBtn?.querySelector('.tilt-label') ?? null;

  const playCallbacks = new Set();

  // Cached DOM state to avoid redundant per-frame style/text mutations
  let lastSpeedText = '';
  let lastBoostWidth = '';
  let lastBoostState = '';
  let lastBoostPressed = false;
  let lastSteerPx = NaN;
  let lastSteerActive = false;
  let lastSteerAria = 0;
  let lastTiltKey = '';
  let lastTricksTriggered = 0;
  let trickFeedbackTimer = null;
  let maxKnobTravelPx = 48;

  function measureSteerTravel() {
    if (!steerZone || !steerKnob) return;
    const zoneWidth = steerZone.clientWidth;
    const knobWidth = steerKnob.offsetWidth;
    if (zoneWidth > 0 && knobWidth > 0) {
      maxKnobTravelPx = Math.max(20, (zoneWidth - knobWidth) * 0.5 - 8);
    }
  }

  function handlePlayTrigger() {
    for (const cb of playCallbacks) {
      try {
        cb();
      } catch {
        // Keep UI responsive
      }
    }
  }

  playBtn?.addEventListener('click', handlePlayTrigger);
  window.addEventListener('resize', measureSteerTravel);
  window.addEventListener('orientationchange', () => {
    setTimeout(measureSteerTravel, 60);
  });

  function getControlElements() {
    return {
      steerZone,
      steerKnob,
      boostBtn,
      trickBtn,
      tiltBtn,
      playBtn,
    };
  }

  function onPlay(cb) {
    if (typeof cb !== 'function') return () => {};
    playCallbacks.add(cb);
    return () => playCallbacks.delete(cb);
  }

  function showStartScreen() {
    startScreen?.classList.remove('is-hidden');
    startScreen?.setAttribute('aria-hidden', 'false');
    hudRoot?.classList.add('is-hidden');
    hudRoot?.setAttribute('aria-hidden', 'true');
  }

  function hideStartScreen() {
    startScreen?.classList.add('is-hidden');
    startScreen?.setAttribute('aria-hidden', 'true');
    hudRoot?.classList.remove('is-hidden');
    hudRoot?.setAttribute('aria-hidden', 'false');
    measureSteerTravel();
  }

  function flashTrickButton() {
    if (!trickBtn) return;
    trickBtn.classList.add('is-triggered');
    if (trickFeedbackTimer !== null) {
      clearTimeout(trickFeedbackTimer);
    }
    trickFeedbackTimer = setTimeout(() => {
      trickFeedbackTimer = null;
      trickBtn.classList.remove('is-triggered');
    }, 220);
  }

  function update(jetSkiState = {}, inputState = {}, telemetry = {}) {
    // 1. Speed readout (km/h)
    const speedScale = config?.jetski?.speedDisplayScale ?? CONFIG.jetski.speedDisplayScale;
    const speedKmh = Math.max(0, Math.round((jetSkiState.speed ?? 0) * speedScale));
    const speedText = String(speedKmh);
    if (speedValueEl && speedText !== lastSpeedText) {
      speedValueEl.textContent = speedText;
      lastSpeedText = speedText;
    }

    // 2. Boost meter width & visual state ('ready' | 'active' | 'charging')
    const isBoostActive = Boolean(jetSkiState.boostActive);
    const isBoostReady =
      !isBoostActive &&
      (jetSkiState.boostReady ?? (jetSkiState.boostCooldownTimer ?? 0) <= 0);
    const boostState = isBoostActive ? 'active' : isBoostReady ? 'ready' : 'charging';

    const meterRatio = clamp(
      typeof jetSkiState.boostMeter === 'number'
        ? jetSkiState.boostMeter
        : isBoostReady
          ? 1
          : 0,
      0,
      1
    );
    const boostWidth = `${(meterRatio * 100).toFixed(1)}%`;

    if (boostBarFillEl && boostWidth !== lastBoostWidth) {
      boostBarFillEl.style.width = boostWidth;
      lastBoostWidth = boostWidth;
    }

    if (boostState !== lastBoostState) {
      lastBoostState = boostState;
      boostBarFillEl?.setAttribute('data-state', boostState);
      boostStatusEl?.setAttribute('data-state', boostState);
      boostPanelEl?.setAttribute('data-state', boostState);
      boostBtn?.setAttribute('data-state', boostState);

      if (boostStatusEl) {
        boostStatusEl.textContent =
          boostState === 'active'
            ? 'BOOST!'
            : boostState === 'ready'
              ? 'READY'
              : 'CHARGING';
      }
    }

    const boostPressed = Boolean(inputState.boost);
    if (boostBtn && boostPressed !== lastBoostPressed) {
      boostBtn.classList.toggle('is-pressed', boostPressed);
      lastBoostPressed = boostPressed;
    }

    // 3. Steering knob offset & active styling
    const steer = clamp(inputState.steer ?? 0, -1, 1);
    const steerPx = Math.round(steer * maxKnobTravelPx * 2) / 2;
    if (steerKnob && steerPx !== lastSteerPx) {
      steerKnob.style.transform = `translate3d(${steerPx}px, 0, 0)`;
      lastSteerPx = steerPx;
    }

    const steerActive = Boolean(inputState.pointerSteerActive) || Math.abs(steer) > 0.01;
    if (steerZone && steerActive !== lastSteerActive) {
      steerZone.classList.toggle('is-active', steerActive);
      lastSteerActive = steerActive;
    }

    const steerAria = Math.round(steer * 100);
    if (steerZone && steerAria !== lastSteerAria) {
      steerZone.setAttribute('aria-valuenow', String(steerAria));
      lastSteerAria = steerAria;
    }

    // 4. Tilt toggle active label
    const tiltEnabled = Boolean(inputState.tiltEnabled);
    const tiltStatus = inputState.tiltStatus || (tiltEnabled ? 'on' : 'off');
    const tiltKey = `${tiltEnabled}:${tiltStatus}`;
    if (tiltBtn && tiltKey !== lastTiltKey) {
      lastTiltKey = tiltKey;
      tiltBtn.classList.toggle('is-active', tiltEnabled);
      const unavailable =
        !tiltEnabled && (tiltStatus === 'unavailable' || tiltStatus === 'denied');
      tiltBtn.classList.toggle('is-unavailable', unavailable);
      tiltBtn.setAttribute('aria-pressed', tiltEnabled ? 'true' : 'false');

      const labelText = tiltEnabled
        ? 'TILT: ON'
        : tiltStatus === 'denied'
          ? 'TILT: DENIED'
          : tiltStatus === 'unavailable'
            ? 'TILT: N/A'
            : 'TILT: OFF';
      if (tiltLabelEl) {
        tiltLabelEl.textContent = labelText;
      } else {
        tiltBtn.textContent = labelText;
      }
    }

    // 5. Trick button tap/spacebar feedback (Phase 1 hook)
    const tricksTriggered = jetSkiState.tricksTriggered ?? 0;
    if (tricksTriggered > lastTricksTriggered) {
      lastTricksTriggered = tricksTriggered;
      flashTrickButton();
    } else if (!telemetry?.running) {
      lastTricksTriggered = tricksTriggered;
    }
  }

  measureSteerTravel();

  return {
    getControlElements,
    onPlay,
    showStartScreen,
    hideStartScreen,
    update,
  };
}
