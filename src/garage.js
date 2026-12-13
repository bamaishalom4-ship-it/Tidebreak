import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getGarageConfig(config) {
  const base = CONFIG.garage;
  if (!config || config === base) return base;
  return {
    ...base,
    ...config,
    statOrder: Array.isArray(config.statOrder) ? config.statOrder : base.statOrder,
    upgradeCosts: Array.isArray(config.upgradeCosts) ? config.upgradeCosts : base.upgradeCosts,
    placementRewards: Array.isArray(config.placementRewards)
      ? config.placementRewards
      : base.placementRewards,
    defaultLivery:
      typeof config.defaultLivery === 'string' && config.defaultLivery.trim().length > 0
        ? config.defaultLivery.trim()
        : base.defaultLivery || 'solar-flare',
    defaultTrackId:
      typeof config.defaultTrackId === 'string' && config.defaultTrackId.trim().length > 0
        ? config.defaultTrackId.trim()
        : base.defaultTrackId || 'coral-bay',
  };
}

function createDefaultUpgrades(statOrder) {
  const upgrades = {};
  for (const key of statOrder) {
    upgrades[key] = 0;
  }
  return upgrades;
}

function sanitizeUnlockedLiveries(rawList, defaultLivery) {
  const result = [];
  const seen = new Set();

  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed.length > 0 && !seen.has(trimmed)) {
          seen.add(trimmed);
          result.push(trimmed);
        }
      }
    }
  }

  if (!seen.has(defaultLivery)) {
    result.unshift(defaultLivery);
  }

  return result;
}

function sanitizeBestTimesByTrack(rawMap) {
  const cleaned = {};
  if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
    for (const [trackId, value] of Object.entries(rawMap)) {
      if (
        typeof trackId === 'string' &&
        trackId.trim().length > 0 &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0
      ) {
        cleaned[trackId.trim()] = value;
      }
    }
  }
  return cleaned;
}

function sanitizeGarageState(raw, cfg) {
  const defaultUpgrades = createDefaultUpgrades(cfg.statOrder);
  const defaultLivery = cfg.defaultLivery || 'solar-flare';
  const defaultTrackId = cfg.defaultTrackId || 'coral-bay';

  if (!raw || typeof raw !== 'object') {
    return {
      credits: cfg.startingCredits,
      upgrades: defaultUpgrades,
      bestRaceTime: null,
      racesCompleted: 0,
      totalTricks: 0,
      selectedLivery: defaultLivery,
      unlockedLiveries: [defaultLivery],
      selectedTrackId: defaultTrackId,
      bestTimesByTrack: {},
      muted: false,
    };
  }

  const credits =
    typeof raw.credits === 'number' && Number.isFinite(raw.credits) && raw.credits >= 0
      ? Math.round(raw.credits)
      : cfg.startingCredits;

  const upgrades = { ...defaultUpgrades };
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const key of cfg.statOrder) {
      const lvl = raw.upgrades[key];
      if (typeof lvl === 'number' && Number.isFinite(lvl)) {
        upgrades[key] = clamp(Math.floor(lvl), 0, cfg.maxLevel);
      }
    }
  }

  const bestRaceTime =
    typeof raw.bestRaceTime === 'number' &&
    Number.isFinite(raw.bestRaceTime) &&
    raw.bestRaceTime > 0
      ? raw.bestRaceTime
      : null;

  const racesCompleted =
    typeof raw.racesCompleted === 'number' &&
    Number.isFinite(raw.racesCompleted) &&
    raw.racesCompleted >= 0
      ? Math.floor(raw.racesCompleted)
      : 0;

  const totalTricks =
    typeof raw.totalTricks === 'number' &&
    Number.isFinite(raw.totalTricks) &&
    raw.totalTricks >= 0
      ? Math.floor(raw.totalTricks)
      : 0;

  const unlockedLiveries = sanitizeUnlockedLiveries(raw.unlockedLiveries, defaultLivery);
  const rawSelectedLivery =
    typeof raw.selectedLivery === 'string' ? raw.selectedLivery.trim() : '';
  const selectedLivery =
    rawSelectedLivery.length > 0 && unlockedLiveries.includes(rawSelectedLivery)
      ? rawSelectedLivery
      : defaultLivery;

  const rawSelectedTrackId =
    typeof raw.selectedTrackId === 'string' ? raw.selectedTrackId.trim() : '';
  const selectedTrackId = rawSelectedTrackId.length > 0 ? rawSelectedTrackId : defaultTrackId;

  const bestTimesByTrack = sanitizeBestTimesByTrack(raw.bestTimesByTrack);
  const muted = Boolean(raw.muted);

  return {
    credits,
    upgrades,
    bestRaceTime,
    racesCompleted,
    totalTricks,
    selectedLivery,
    unlockedLiveries,
    selectedTrackId,
    bestTimesByTrack,
    muted,
  };
}

/**
 * Loads saved garage progression from a Web Storage-compatible object,
 * or initializes clean defaults. Safe in Node without window/localStorage.
 */
export function createGarageState(storage = null, config = CONFIG.garage) {
  const cfg = getGarageConfig(config);
  let parsed = null;

  if (storage && typeof storage.getItem === 'function') {
    try {
      const rawText = storage.getItem(cfg.storageKey);
      if (typeof rawText === 'string' && rawText.trim().length > 0) {
        parsed = JSON.parse(rawText);
      }
    } catch {
      parsed = null;
    }
  }

  return sanitizeGarageState(parsed, cfg);
}

/**
 * Safely persists garage progression to a Web Storage-compatible object.
 */
export function saveGarageState(garageState, storage = null, config = CONFIG.garage) {
  const cfg = getGarageConfig(config);
  if (!garageState || !storage || typeof storage.setItem !== 'function') {
    return false;
  }

  try {
    storage.setItem(cfg.storageKey, JSON.stringify(garageState));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the credit cost for upgrading a stat from `currentLevel` to `currentLevel + 1`,
 * or `null` if the stat is unknown or already at max level.
 */
export function getUpgradeCost(statKey, currentLevel, config = CONFIG.garage) {
  const cfg = getGarageConfig(config);
  if (!cfg.statOrder.includes(statKey)) {
    return null;
  }
  if (typeof currentLevel !== 'number' || !Number.isFinite(currentLevel) || currentLevel < 0) {
    return null;
  }

  const level = Math.floor(currentLevel);
  if (level >= cfg.maxLevel) {
    return null;
  }

  const cost = cfg.upgradeCosts[level];
  return typeof cost === 'number' && Number.isFinite(cost) ? cost : null;
}

/**
 * Checks whether the player can afford and is eligible for the next upgrade level.
 */
export function canPurchaseUpgrade(garageState, statKey, config = CONFIG.garage) {
  const cfg = getGarageConfig(config);
  if (!garageState || !garageState.upgrades || !cfg.statOrder.includes(statKey)) {
    return false;
  }

  const currentLevel = garageState.upgrades[statKey] ?? 0;
  const cost = getUpgradeCost(statKey, currentLevel, cfg);
  return cost !== null && typeof garageState.credits === 'number' && garageState.credits >= cost;
}

/**
 * Attempts to buy one level of `statKey`. Returns an updated state and persists on success.
 */
export function purchaseUpgrade(garageState, statKey, config = CONFIG.garage, storage = null) {
  const cfg = getGarageConfig(config);
  const isKnown = cfg.statOrder.includes(statKey);
  const currentLevel = isKnown ? (garageState?.upgrades?.[statKey] ?? 0) : 0;
  const cost = getUpgradeCost(statKey, currentLevel, cfg);

  if (
    !garageState ||
    !garageState.upgrades ||
    cost === null ||
    typeof garageState.credits !== 'number' ||
    garageState.credits < cost
  ) {
    return {
      ok: false,
      state: garageState,
      cost,
      newLevel: currentLevel,
    };
  }

  const newLevel = currentLevel + 1;
  const updatedState = {
    ...garageState,
    credits: garageState.credits - cost,
    upgrades: {
      ...garageState.upgrades,
      [statKey]: newLevel,
    },
  };

  saveGarageState(updatedState, storage, cfg);

  return {
    ok: true,
    state: updatedState,
    cost,
    newLevel,
  };
}

/**
 * Computes race payout from finishing placement (1..4) and trick points earned.
 */
export function computeRaceReward(rank, trickScore = 0, config = CONFIG.garage) {
  const cfg = getGarageConfig(config);
  const rewards = cfg.placementRewards;
  const numericRank = typeof rank === 'number' && Number.isFinite(rank) ? rank : rewards.length;
  const index = clamp(Math.round(numericRank) - 1, 0, Math.max(0, rewards.length - 1));

  const placementCredits = rewards[index] ?? 0;
  const safeTrickScore =
    typeof trickScore === 'number' && Number.isFinite(trickScore) ? Math.max(0, trickScore) : 0;
  const trickCredits = Math.round(safeTrickScore * cfg.trickCreditRate);
  const totalCredits = placementCredits + trickCredits;

  return {
    placementCredits,
    trickCredits,
    totalCredits,
  };
}

/**
 * Awards post-race credits, increments completed races, updates best race time
 * (overall and per-track when `options.trackId` is supplied), and persists.
 */
export function awardRaceCredits(
  garageState,
  rank,
  trickScore = 0,
  raceTime = null,
  config = CONFIG.garage,
  storage = null,
  options = {}
) {
  const cfg = getGarageConfig(config);
  const baseState = sanitizeGarageState(garageState, cfg);
  const baseReward = computeRaceReward(rank, trickScore, cfg);

  const rewardMultiplier =
    options &&
    typeof options.rewardMultiplier === 'number' &&
    Number.isFinite(options.rewardMultiplier) &&
    options.rewardMultiplier > 0
      ? options.rewardMultiplier
      : 1;

  const totalCredits =
    rewardMultiplier !== 1
      ? Math.round(baseReward.totalCredits * rewardMultiplier)
      : baseReward.totalCredits;

  const reward = {
    placementCredits: baseReward.placementCredits,
    trickCredits: baseReward.trickCredits,
    totalCredits,
  };

  const validTime =
    typeof raceTime === 'number' && Number.isFinite(raceTime) && raceTime > 0 ? raceTime : null;
  const bestRaceTime =
    validTime !== null && (baseState.bestRaceTime === null || validTime < baseState.bestRaceTime)
      ? validTime
      : baseState.bestRaceTime;

  const bestTimesByTrack = { ...baseState.bestTimesByTrack };
  const trackId =
    options && typeof options.trackId === 'string' && options.trackId.trim().length > 0
      ? options.trackId.trim()
      : null;

  if (trackId && validTime !== null) {
    const prevTrackBest = bestTimesByTrack[trackId];
    if (prevTrackBest === undefined || validTime < prevTrackBest) {
      bestTimesByTrack[trackId] = validTime;
    }
  }

  const updatedState = {
    ...baseState,
    credits: baseState.credits + reward.totalCredits,
    racesCompleted: baseState.racesCompleted + 1,
    bestRaceTime,
    bestTimesByTrack,
    upgrades: { ...baseState.upgrades },
    unlockedLiveries: [...baseState.unlockedLiveries],
  };

  saveGarageState(updatedState, storage, cfg);

  return {
    state: updatedState,
    reward,
  };
}

/**
 * Selects an already-unlocked hull livery for free, or unlocks and equips a paid
 * livery when the player has enough credits. Persists on success.
 */
export function selectOrUnlockLivery(
  garageState,
  liveryId,
  liveries = CONFIG.liveries,
  config = CONFIG.garage,
  storage = null
) {
  const cfg = getGarageConfig(config);
  const catalog = Array.isArray(liveries) ? liveries : CONFIG.liveries;
  const livery =
    typeof liveryId === 'string'
      ? catalog.find((entry) => entry && entry.id === liveryId)
      : null;

  if (!garageState || !livery) {
    return {
      ok: false,
      unlocked: false,
      state: garageState,
      cost: livery?.cost ?? null,
    };
  }

  const baseState = sanitizeGarageState(garageState, cfg);
  const isUnlocked = baseState.unlockedLiveries.includes(livery.id);

  if (isUnlocked) {
    const updatedState = {
      ...baseState,
      selectedLivery: livery.id,
      upgrades: { ...baseState.upgrades },
      unlockedLiveries: [...baseState.unlockedLiveries],
      bestTimesByTrack: { ...baseState.bestTimesByTrack },
    };
    saveGarageState(updatedState, storage, cfg);
    return {
      ok: true,
      unlocked: false,
      state: updatedState,
      cost: 0,
    };
  }

  const cost =
    typeof livery.cost === 'number' && Number.isFinite(livery.cost)
      ? Math.max(0, Math.round(livery.cost))
      : 0;

  if (baseState.credits < cost) {
    return {
      ok: false,
      unlocked: false,
      state: garageState,
      cost,
    };
  }

  const updatedState = {
    ...baseState,
    credits: baseState.credits - cost,
    selectedLivery: livery.id,
    upgrades: { ...baseState.upgrades },
    unlockedLiveries: [...baseState.unlockedLiveries, livery.id],
    bestTimesByTrack: { ...baseState.bestTimesByTrack },
  };
  saveGarageState(updatedState, storage, cfg);

  return {
    ok: true,
    unlocked: true,
    state: updatedState,
    cost,
  };
}

/**
 * Updates the active selected circuit ID and persists the updated state.
 */
export function setSelectedTrack(
  garageState,
  trackId,
  config = CONFIG.garage,
  storage = null
) {
  const cfg = getGarageConfig(config);
  const baseState = sanitizeGarageState(garageState, cfg);
  const nextTrackId =
    typeof trackId === 'string' && trackId.trim().length > 0
      ? trackId.trim()
      : baseState.selectedTrackId;

  const updatedState = {
    ...baseState,
    selectedTrackId: nextTrackId,
    upgrades: { ...baseState.upgrades },
    unlockedLiveries: [...baseState.unlockedLiveries],
    bestTimesByTrack: { ...baseState.bestTimesByTrack },
  };

  saveGarageState(updatedState, storage, cfg);
  return updatedState;
}

/**
 * Updates audio mute preference and persists the updated state.
 */
export function setMuted(garageState, muted, config = CONFIG.garage, storage = null) {
  const cfg = getGarageConfig(config);
  const baseState = sanitizeGarageState(garageState, cfg);

  const updatedState = {
    ...baseState,
    muted: Boolean(muted),
    upgrades: { ...baseState.upgrades },
    unlockedLiveries: [...baseState.unlockedLiveries],
    bestTimesByTrack: { ...baseState.bestTimesByTrack },
  };

  saveGarageState(updatedState, storage, cfg);
  return updatedState;
}
