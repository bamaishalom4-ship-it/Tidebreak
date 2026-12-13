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
  const startTrackBadgeEl = document.getElementById('start-track-badge');
  const trackSelectorEl = document.getElementById('track-selector');
  const garageBtn = document.getElementById('garage-btn');

  // Phase 3 Global Mute element
  const muteBtn = document.getElementById('mute-btn');
  const muteLabelEl = muteBtn?.querySelector('.mute-label') ?? null;

  const rankValueEl = document.getElementById('rank-value');
  const lapValueEl = document.getElementById('lap-value');
  const timerValueEl = document.getElementById('timer-value');
  const scoreValueEl = document.getElementById('score-value');
  const gateArrowEl = document.getElementById('gate-arrow');
  const trickCalloutEl = document.getElementById('trick-callout');

  // Phase 2 & 3 Garage elements
  const garageScreen = document.getElementById('garage-screen');
  const garageCreditsEl = document.getElementById('garage-credits');
  const garageCloseBtn = document.getElementById('garage-close-btn');
  const garageRaceBtn = document.getElementById('garage-race-btn');
  const liveryPickerEl = document.getElementById('livery-picker');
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

  // Phase 2 & 3 Finish Screen elements
  const finishScreen = document.getElementById('finish-screen');
  const finishTrackEl = document.getElementById('finish-track');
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
  const selectTrackCallbacks = new Set();
  const selectLiveryCallbacks = new Set();
  const toggleMuteCallbacks = new Set();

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
  muteBtn?.addEventListener('click', () => {
    invokeCallbacks(toggleMuteCallbacks);
  });

  trackSelectorEl?.addEventListener('click', (event) => {
    const pill = event.target?.closest?.('.track-pill[data-track]');
    const trackId = pill?.dataset?.track;
    if (trackId) {
      invokeCallbacks(selectTrackCallbacks, trackId);
    }
  });

  liveryPickerEl?.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('.livery-btn[data-livery]');
    if (!btn || btn.disabled) return;
    const liveryId = btn.dataset.livery;
    if (liveryId) {
      invokeCallbacks(selectLiveryCallbacks, liveryId);
    }
  });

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

  function onSelectTrack(cb) {
    return registerCallback(selectTrackCallbacks, cb);
  }

  function onSelectLivery(cb) {
    return registerCallback(selectLiveryCallbacks, cb);
  }

  function onToggleMute(cb) {
    return registerCallback(toggleMuteCallbacks, cb);
  }

  function setMuteState(muted) {
    if (!muteBtn) return;
    const isMuted = Boolean(muted);
    muteBtn.classList.toggle('is-muted', isMuted);
    muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    muteBtn.setAttribute('data-muted', isMuted ? 'true' : 'false');
    muteBtn.setAttribute(
      'aria-label',
      isMuted ? 'Unmute sound effects' : 'Mute sound effects'
    );
    const labelText = isMuted ? 'MUTED' : 'SFX ON';
    if (muteLabelEl) {
      muteLabelEl.textContent = labelText;
    } else {
      muteBtn.textContent = labelText;
    }
  }

  function formatTrackTag(track) {
    const rawDiff = String(track?.difficulty || 'STD').toUpperCase();
    const shortDiff = rawDiff === 'MEDIUM' ? 'MED' : rawDiff;
    const mult =
      typeof track?.rewardMultiplier === 'number' && Number.isFinite(track.rewardMultiplier)
        ? track.rewardMultiplier
        : 1;
    if (mult > 1.001) {
      const bonusPct = Math.round((mult - 1) * 100);
      return `${shortDiff} +${bonusPct}%`;
    }
    return shortDiff;
  }

  function createTrackPillElement(track) {
    const btn = document.createElement('button');
    btn.className = 'track-pill';
    btn.type = 'button';
    btn.dataset.track = track.id;

    const top = document.createElement('span');
    top.className = 'track-pill-top';

    const name = document.createElement('span');
    name.className = 'track-pill-name';
    top.appendChild(name);

    const tag = document.createElement('span');
    tag.className = 'track-pill-tag';
    top.appendChild(tag);

    const meta = document.createElement('span');
    meta.className = 'track-pill-meta';

    btn.appendChild(top);
    btn.appendChild(meta);
    return btn;
  }

  function renderTrackSelector(
    selectedTrackId,
    tracks = config?.tracks ?? CONFIG.tracks,
    bestTimesByTrack = {}
  ) {
    const trackList = Array.isArray(tracks) && tracks.length > 0 ? tracks : CONFIG.tracks;
    const activeTrack =
      trackList.find((t) => t.id === selectedTrackId) || trackList[0] || null;

    if (startTrackBadgeEl && activeTrack?.name) {
      startTrackBadgeEl.textContent = `${String(activeTrack.name).toUpperCase()} CIRCUIT`;
    }

    if (!trackSelectorEl) return;

    const existingById = new Map();
    for (const pill of trackSelectorEl.querySelectorAll('.track-pill[data-track]')) {
      if (pill.dataset.track) {
        existingById.set(pill.dataset.track, pill);
      }
    }

    const needsRebuild =
      existingById.size !== trackList.length ||
      trackList.some((t) => !existingById.has(t.id));

    if (needsRebuild) {
      trackSelectorEl.textContent = '';
      existingById.clear();
      for (const track of trackList) {
        const pill = createTrackPillElement(track);
        trackSelectorEl.appendChild(pill);
        existingById.set(track.id, pill);
      }
    }

    const activeId = activeTrack?.id ?? selectedTrackId;
    for (const track of trackList) {
      const pill = existingById.get(track.id);
      if (!pill) continue;

      const isSelected = track.id === activeId;
      pill.classList.toggle('is-selected', isSelected);
      pill.dataset.selected = isSelected ? 'true' : 'false';
      pill.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

      const nameEl = pill.querySelector('.track-pill-name');
      const tagEl = pill.querySelector('.track-pill-tag');
      const metaEl = pill.querySelector('.track-pill-meta');

      if (nameEl) {
        nameEl.textContent = track.name || track.id;
      }
      if (tagEl) {
        tagEl.textContent = formatTrackTag(track);
      }
      if (metaEl) {
        const bestTime =
          bestTimesByTrack &&
          typeof bestTimesByTrack[track.id] === 'number' &&
          Number.isFinite(bestTimesByTrack[track.id]) &&
          bestTimesByTrack[track.id] > 0
            ? bestTimesByTrack[track.id]
            : null;
        if (bestTime !== null) {
          metaEl.textContent = `BEST ${formatRaceTime(bestTime)}`;
          metaEl.classList.add('has-best');
        } else {
          metaEl.textContent = track.subtitle || `${track.laps ?? 3} LAPS`;
          metaEl.classList.remove('has-best');
        }
      }
    }
  }

  function createLiveryButtonElement(livery) {
    const btn = document.createElement('button');
    btn.className = 'livery-btn';
    btn.type = 'button';
    btn.dataset.livery = livery.id;

    const chip = document.createElement('span');
    chip.className = 'livery-chip';
    chip.setAttribute('aria-hidden', 'true');

    const name = document.createElement('span');
    name.className = 'livery-name';

    const status = document.createElement('span');
    status.className = 'livery-status';

    btn.appendChild(chip);
    btn.appendChild(name);
    btn.appendChild(status);
    return btn;
  }

  function renderLiveryPicker(garageState, cfg, liveries) {
    if (!liveryPickerEl) return;
    const liveryList =
      Array.isArray(liveries) && liveries.length > 0 ? liveries : CONFIG.liveries;
    const defaultLivery = cfg?.defaultLivery || CONFIG.garage.defaultLivery || 'solar-flare';
    const selectedLivery = garageState?.selectedLivery || defaultLivery;
    const credits = garageState?.credits ?? cfg?.startingCredits ?? 0;

    const unlockedSet = new Set(
      Array.isArray(garageState?.unlockedLiveries)
        ? garageState.unlockedLiveries
        : [defaultLivery]
    );
    unlockedSet.add(defaultLivery);

    const existingById = new Map();
    for (const btn of liveryPickerEl.querySelectorAll('.livery-btn[data-livery]')) {
      if (btn.dataset.livery) {
        existingById.set(btn.dataset.livery, btn);
      }
    }

    const needsRebuild =
      existingById.size !== liveryList.length ||
      liveryList.some((l) => !existingById.has(l.id));

    if (needsRebuild) {
      liveryPickerEl.textContent = '';
      existingById.clear();
      for (const livery of liveryList) {
        const btn = createLiveryButtonElement(livery);
        liveryPickerEl.appendChild(btn);
        existingById.set(livery.id, btn);
      }
    }

    for (const livery of liveryList) {
      const btn = existingById.get(livery.id);
      if (!btn) continue;

      const isEquipped = selectedLivery === livery.id;
      const isUnlocked = isEquipped || unlockedSet.has(livery.id);
      const cost =
        typeof livery.cost === 'number' && Number.isFinite(livery.cost)
          ? Math.max(0, Math.round(livery.cost))
          : 0;
      const canAfford = credits >= cost;

      let state = 'locked';
      let statusText = `${cost} CR`;
      if (isEquipped) {
        state = 'equipped';
        statusText = 'EQUIPPED';
      } else if (isUnlocked) {
        state = 'owned';
        statusText = 'OWNED';
      } else if (canAfford) {
        state = 'buyable';
        statusText = `${cost} CR`;
      }

      btn.classList.toggle('is-selected', isEquipped);
      btn.dataset.state = state;
      btn.setAttribute('aria-pressed', isEquipped ? 'true' : 'false');
      btn.disabled = state === 'locked';

      const chipEl = btn.querySelector('.livery-chip');
      const nameEl = btn.querySelector('.livery-name');
      const statusEl = btn.querySelector('.livery-status');

      if (chipEl) {
        if (livery.swatch) chipEl.style.setProperty('--swatch-main', livery.swatch);
        if (livery.accentSwatch) {
          chipEl.style.setProperty('--swatch-accent', livery.accentSwatch);
        }
      }
      if (nameEl) {
        nameEl.textContent = livery.name || livery.id;
      }
      if (statusEl) {
        statusEl.textContent = statusText;
      }
    }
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

  function renderGarage(
    garageState = {},
    garageCfg = config?.garage ?? CONFIG.garage,
    liveries = config?.liveries ?? CONFIG.liveries
  ) {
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

    renderLiveryPicker(garageState, cfg, liveries);
  }

  function showFinishScreen(summary = {}) {
    const rank = summary.rank ?? 1;
    const totalRacers = summary.totalRacers ?? 4;
    const raceTime = summary.raceTime ?? 0;
    const trickScore = summary.trickScore ?? 0;
    const rewardCredits = summary.reward?.totalCredits ?? 0;
    const totalCredits = summary.credits ?? 0;
    const trackName =
      typeof summary.trackName === 'string' && summary.trackName.trim().length > 0
        ? summary.trackName.trim()
        : '';

    if (finishTrackEl) {
      if (trackName) {
        finishTrackEl.textContent = trackName.toUpperCase();
        finishTrackEl.classList.remove('is-hidden');
      } else {
        finishTrackEl.textContent = '';
        finishTrackEl.classList.add('is-hidden');
      }
    }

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
    onSelectTrack,
    onSelectLivery,
    onToggleMute,
    showStartScreen,
    hideStartScreen,
    showGarage,
    hideGarage,
    renderGarage,
    renderTrackSelector,
    setMuteState,
    showFinishScreen,
    hideFinishScreen,
    showTrickCallout,
    update,
  };
}
