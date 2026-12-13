import { CONFIG } from './config.js';
import { canPurchaseUpgrade, getUpgradeCost } from './garage.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatOrdinal(rank) {
  const n = Math.max(1, Math.round(Number.isFinite(rank) ? rank : 1));
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}TH`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}ST`;
  if (mod10 === 2) return `${n}ND`;
  if (mod10 === 3) return `${n}RD`;
  return `${n}TH`;
}

function formatRaceTime(seconds) {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalTenths = Math.floor(safeSeconds * 10 + 1e-6);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatCredits(amount) {
  const value = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  return `${value} CR`;
}

function invokeCallbacks(callbackSet, ...args) {
  for (const cb of callbackSet) {
    try {
      cb(...args);
    } catch {
      // Keep UI responsive
    }
  }
}

/**
 * HUD, Start Screen, Garage Modal, and Finish Screen DOM controller for Tidebreak.
 * Minimizes per-frame DOM writes by diffing cached telemetry values.
 *
 * @param {object} config - Root CONFIG object
 */
export function createHud(config = CONFIG) {
  // Phase 1 core elements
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

  // Phase 2 Start & Race HUD elements
  const startCreditsEl = document.getElementById('start-credits');
  const garageBtn = document.getElementById('garage-btn');

  const rankValueEl = document.getElementById('rank-value');
  const lapValueEl = document.getElementById('lap-value');
  const timerValueEl = document.getElementById('timer-value');
  const scoreValueEl = document.getElementById('score-value');
  const gateArrowEl = document.getElementById('gate-arrow');
  const trickCalloutEl = document.getElementById('trick-callout');

  // Phase 2 Garage elements
  const garageScreen = document.getElementById('garage-screen');
  const garageCreditsEl = document.getElementById('garage-credits');
  const garageCloseBtn = document.getElementById('garage-close-btn');
  const garageRaceBtn = document.getElementById('garage-race-btn');
  const upgradeCards = new Map();
  const upgradeButtons = document.querySelectorAll('.upgrade-buy-btn[data-stat]');
  for (const card of document.querySelectorAll('.upgrade-card[data-stat]')) {
    const stat = card.dataset.stat;
    if (stat) {
      upgradeCards.set(stat, {
        card,
        nameEl: card.querySelector('.upgrade-name'),
        levelEl: card.querySelector('.upgrade-level'),
        pips: Array.from(card.querySelectorAll('.upgrade-pips .pip')),
        bonusEl: card.querySelector('.upgrade-bonus'),
        descEl: card.querySelector('.upgrade-desc'),
        buyBtn: card.querySelector('.upgrade-buy-btn'),
      });
    }
  }

  // Phase 2 Finish Screen elements
  const finishScreen = document.getElementById('finish-screen');
  const finishRankEl = document.getElementById('finish-rank');
  const finishTimeEl = document.getElementById('finish-time');
  const finishScoreEl = document.getElementById('finish-score');
  const finishRewardEl = document.getElementById('finish-reward');
  const finishCreditsEl = document.getElementById('finish-credits');
  const raceAgainBtn = document.getElementById('race-again-btn');
  const finishGarageBtn = document.getElementById('finish-garage-btn');

  // Event callback registries
  const playCallbacks = new Set();
  const openGarageCallbacks = new Set();
  const closeGarageCallbacks = new Set();
  const purchaseUpgradeCallbacks = new Set();
  const raceAgainCallbacks = new Set();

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
  let lastAirborne = null;
  let lastRankText = '';
  let lastRankAttr = '';
  let lastLapText = '';
  let lastTimerText = '';
  let lastScoreText = '';
  let lastGateDeg = NaN;
  let lastCreditsText = '';

  let trickFeedbackTimer = null;
  let calloutTimer = null;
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
    invokeCallbacks(playCallbacks);
  }

  function handleOpenGarage() {
    invokeCallbacks(openGarageCallbacks);
  }

  function handleCloseGarage() {
    invokeCallbacks(closeGarageCallbacks);
  }

  function handleRaceAgain() {
    invokeCallbacks(raceAgainCallbacks);
  }

  playBtn?.addEventListener('click', handlePlayTrigger);
  garageRaceBtn?.addEventListener('click', handlePlayTrigger);
  garageBtn?.addEventListener('click', handleOpenGarage);
  finishGarageBtn?.addEventListener('click', handleOpenGarage);
  garageCloseBtn?.addEventListener('click', handleCloseGarage);
  raceAgainBtn?.addEventListener('click', handleRaceAgain);

  for (const btn of upgradeButtons) {
    btn.addEventListener('click', () => {
      const statKey = btn.dataset.stat;
      if (statKey) {
        invokeCallbacks(purchaseUpgradeCallbacks, statKey);
      }
    });
  }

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

  function registerCallback(set, cb) {
    if (typeof cb !== 'function') return () => {};
    set.add(cb);
    return () => set.delete(cb);
  }

  function onPlay(cb) {
    return registerCallback(playCallbacks, cb);
  }

  function onOpenGarage(cb) {
    return registerCallback(openGarageCallbacks, cb);
  }

  function onCloseGarage(cb) {
    return registerCallback(closeGarageCallbacks, cb);
  }

  function onPurchaseUpgrade(cb) {
    return registerCallback(purchaseUpgradeCallbacks, cb);
  }

  function onRaceAgain(cb) {
    return registerCallback(raceAgainCallbacks, cb);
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

  function showGarage() {
    garageScreen?.classList.remove('is-hidden');
    garageScreen?.setAttribute('aria-hidden', 'false');
    hudRoot?.classList.add('is-hidden');
    hudRoot?.setAttribute('aria-hidden', 'true');
  }

  function hideGarage() {
    garageScreen?.classList.add('is-hidden');
    garageScreen?.setAttribute('aria-hidden', 'true');
  }

  function syncCreditsDisplay(credits) {
    const creditsText = formatCredits(credits);
    if (creditsText === lastCreditsText) return;
    lastCreditsText = creditsText;
    if (startCreditsEl) startCreditsEl.textContent = creditsText;
    if (garageCreditsEl) garageCreditsEl.textContent = creditsText;
  }

  function renderGarage(garageState = {}, garageCfg = config?.garage ?? CONFIG.garage) {
    const cfg = garageCfg ?? CONFIG.garage;
    const credits = garageState?.credits ?? cfg.startingCredits ?? 0;
    const upgrades = garageState?.upgrades ?? {};
    const maxLevel = cfg.maxLevel ?? CONFIG.garage.maxLevel;
    const statOrder = cfg.statOrder ?? CONFIG.garage.statOrder;
    const statMeta = cfg.statMeta ?? CONFIG.garage.statMeta;
    const perLevelMap = config?.jetski?.upgradePerLevel ?? CONFIG.jetski.upgradePerLevel;

    const creditsText = formatCredits(credits);
    lastCreditsText = creditsText;
    if (startCreditsEl) startCreditsEl.textContent = creditsText;
    if (garageCreditsEl) garageCreditsEl.textContent = creditsText;

    for (const statKey of statOrder) {
      const refs = upgradeCards.get(statKey);
      if (!refs) continue;

      const level = clamp(Math.floor(upgrades[statKey] ?? 0), 0, maxLevel);
      const cost = getUpgradeCost(statKey, level, cfg);
      const isMax = cost === null;
      const affordable = !isMax && canPurchaseUpgrade(garageState, statKey, cfg);
      const meta = statMeta?.[statKey];
      const perLevel = perLevelMap?.[statKey] ?? 0.05;
      const totalBonusPct = Math.round(level * perLevel * 100);
      const shortLabel = meta?.short ?? statKey.toUpperCase();

      refs.card.dataset.maxed = isMax ? 'true' : 'false';

      if (refs.nameEl && meta?.label) {
        refs.nameEl.textContent = meta.label.toUpperCase();
      }
      if (refs.levelEl) {
        refs.levelEl.textContent = `LV ${level}/${maxLevel}`;
      }
      if (refs.bonusEl) {
        refs.bonusEl.textContent = `+${totalBonusPct}% ${shortLabel}`;
      }
      if (refs.descEl && meta?.desc) {
        refs.descEl.textContent = meta.desc;
      }

      refs.pips.forEach((pip, idx) => {
        pip.classList.toggle('is-filled', idx < level);
      });

      if (refs.buyBtn) {
        if (isMax) {
          refs.buyBtn.textContent = 'MAX';
          refs.buyBtn.disabled = true;
          refs.buyBtn.dataset.state = 'max';
        } else {
          refs.buyBtn.textContent = `${cost} CR`;
          refs.buyBtn.disabled = !affordable;
          refs.buyBtn.dataset.state = affordable ? 'ready' : 'locked';
        }
      }
    }
  }

  function showFinishScreen(summary = {}) {
    const rank = summary.rank ?? 1;
    const totalRacers = summary.totalRacers ?? 4;
    const raceTime = summary.raceTime ?? 0;
    const trickScore = summary.trickScore ?? 0;
    const rewardCredits = summary.reward?.totalCredits ?? 0;
    const totalCredits = summary.credits ?? 0;

    if (finishRankEl) {
      finishRankEl.textContent = `${formatOrdinal(rank)} / ${totalRacers}`;
    }
    if (finishTimeEl) {
      finishTimeEl.textContent = formatRaceTime(raceTime);
    }
    if (finishScoreEl) {
      finishScoreEl.textContent = `${Math.max(0, Math.round(trickScore))} PTS`;
    }
    if (finishRewardEl) {
      finishRewardEl.textContent = `+${Math.max(0, Math.round(rewardCredits))} CR`;
    }
    if (finishCreditsEl) {
      finishCreditsEl.textContent = formatCredits(totalCredits);
    }

    syncCreditsDisplay(totalCredits);

    finishScreen?.classList.remove('is-hidden');
    finishScreen?.setAttribute('aria-hidden', 'false');
    hudRoot?.classList.add('is-hidden');
    hudRoot?.setAttribute('aria-hidden', 'true');
  }

  function hideFinishScreen() {
    finishScreen?.classList.add('is-hidden');
    finishScreen?.setAttribute('aria-hidden', 'true');
  }

  function showTrickCallout(text, kind = 'active') {
    if (!trickCalloutEl || !text) return;
    trickCalloutEl.textContent = String(text);
    trickCalloutEl.setAttribute('data-kind', kind || 'active');
    trickCalloutEl.classList.remove('is-visible');
    void trickCalloutEl.offsetWidth;
    trickCalloutEl.classList.add('is-visible');

    if (calloutTimer !== null) {
      clearTimeout(calloutTimer);
    }
    calloutTimer = setTimeout(() => {
      calloutTimer = null;
      trickCalloutEl.classList.remove('is-visible');
    }, 1600);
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

    // 5. Trick button tap/spacebar feedback & airborne highlight
    const tricksTriggered = jetSkiState.tricksTriggered ?? 0;
    if (tricksTriggered > lastTricksTriggered) {
      lastTricksTriggered = tricksTriggered;
      flashTrickButton();
    } else if (!telemetry?.running) {
      lastTricksTriggered = tricksTriggered;
    }

    const airborne = Boolean(jetSkiState.airborne);
    if (trickBtn && airborne !== lastAirborne) {
      lastAirborne = airborne;
      trickBtn.setAttribute('data-airborne', airborne ? 'true' : 'false');
    }

    // 6. Race Position (e.g. 1ST/4)
    const rank = clamp(Math.round(telemetry.rank ?? 1), 1, Math.max(1, telemetry.totalRacers ?? 4));
    const totalRacers = Math.max(1, Math.round(telemetry.totalRacers ?? 4));
    const rankText = `${formatOrdinal(rank)}/${totalRacers}`;
    const rankAttr = String(rank);
    if (rankValueEl && rankText !== lastRankText) {
      rankValueEl.textContent = rankText;
      lastRankText = rankText;
    }
    if (rankValueEl && rankAttr !== lastRankAttr) {
      rankValueEl.setAttribute('data-rank', rankAttr);
      lastRankAttr = rankAttr;
    }

    // 7. Lap counter (e.g. LAP 1/3)
    const totalLaps = Math.max(1, Math.round(telemetry.totalLaps ?? config?.track?.laps ?? 3));
    const lap = clamp(Math.round(telemetry.lap ?? 1), 1, totalLaps);
    const lapText = `LAP ${lap}/${totalLaps}`;
    if (lapValueEl && lapText !== lastLapText) {
      lapValueEl.textContent = lapText;
      lastLapText = lapText;
    }

    // 8. Race timer (MM:SS.d)
    const timerText = formatRaceTime(telemetry.raceTime ?? 0);
    if (timerValueEl && timerText !== lastTimerText) {
      timerValueEl.textContent = timerText;
      lastTimerText = timerText;
    }

    // 9. Trick score (e.g. 0 PTS)
    const score = Math.max(0, Math.round(jetSkiState.trickScore ?? 0));
    const scoreText = `${score} PTS`;
    if (scoreValueEl && scoreText !== lastScoreText) {
      scoreValueEl.textContent = scoreText;
      lastScoreText = scoreText;
    }

    // 10. Next-Gate Compass rotation
    if (gateArrowEl && typeof telemetry.nextGateAngle === 'number' && Number.isFinite(telemetry.nextGateAngle)) {
      const deg = Math.round(((telemetry.nextGateAngle * 180) / Math.PI) * 2) / 2;
      if (deg !== lastGateDeg) {
        gateArrowEl.style.transform = `rotate(${deg}deg)`;
        lastGateDeg = deg;
      }
    }

    // 11. Credits display sync
    if (typeof telemetry.credits === 'number') {
      syncCreditsDisplay(telemetry.credits);
    }
  }

  measureSteerTravel();

  return {
    getControlElements,
    onPlay,
    onOpenGarage,
    onCloseGarage,
    onPurchaseUpgrade,
    onRaceAgain,
    showStartScreen,
    hideStartScreen,
    showGarage,
    hideGarage,
    renderGarage,
    showFinishScreen,
    hideFinishScreen,
    showTrickCallout,
    update,
  };
}
