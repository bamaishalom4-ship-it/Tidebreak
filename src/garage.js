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
  };
}

function createDefaultUpgrades(statOrder) {
  const upgrades = {};
  for (const key of statOrder) {
    upgrades[key] = 0;
  }
  return upgrades;
}

function sanitizeGarageState(raw, cfg) {
  const defaultUpgrades = createDefaultUpgrades(cfg.statOrder);
  if (!raw || typeof raw !== 'object') {
    return {
      credits: cfg.startingCredits,
      upgrades: defaultUpgrades,
      bestRaceTime: null,
      racesCompleted: 0,
      totalTricks: 0,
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

  return {
    credits,
    upgrades,
    bestRaceTime,
    racesCompleted,
    totalTricks,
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
 * Awards post-race credits, increments completed races, updates best race time, and persists.
 */
export function awardRaceCredits(
  garageState,
  rank,
  trickScore = 0,
  raceTime = null,
  config = CONFIG.garage,
  storage = null
) {
  const cfg = getGarageConfig(config);
  const baseState = sanitizeGarageState(garageState, cfg);
  const reward = computeRaceReward(rank, trickScore, cfg);

  const validTime =
    typeof raceTime === 'number' && Number.isFinite(raceTime) && raceTime > 0 ? raceTime : null;
  const bestRaceTime =
    validTime !== null && (baseState.bestRaceTime === null || validTime < baseState.bestRaceTime)
      ? validTime
      : baseState.bestRaceTime;

  const updatedState = {
    ...baseState,
    credits: baseState.credits + reward.totalCredits,
    racesCompleted: baseState.racesCompleted + 1,
    bestRaceTime,
    upgrades: { ...baseState.upgrades },
  };

  saveGarageState(updatedState, storage, cfg);

  return {
    state: updatedState,
    reward,
  };
}
