import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { computeBoatStats } from '../src/jetski.js';
import {
  awardRaceCredits,
  canPurchaseUpgrade,
  computeRaceReward,
  createGarageState,
  getUpgradeCost,
  purchaseUpgrade,
  saveGarageState,
  selectOrUnlockLivery,
  setMuted,
  setSelectedTrack,
} from '../src/garage.js';

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('createGarageState initializes defaults and restores/sanitizes persisted storage safely', () => {
  // Default state without storage
  const fresh = createGarageState(null, CONFIG.garage);
  assert.equal(fresh.credits, CONFIG.garage.startingCredits);
  assert.deepEqual(fresh.upgrades, {
    acceleration: 0,
    topSpeed: 0,
    handling: 0,
    boost: 0,
  });
  assert.equal(fresh.bestRaceTime, null);
  assert.equal(fresh.racesCompleted, 0);
  assert.equal(fresh.totalTricks, 0);

  // Round-trip persistence with mock storage
  const storage = createMockStorage();
  const saved = {
    credits: 640,
    upgrades: { acceleration: 2, topSpeed: 1, handling: 3, boost: 0 },
    bestRaceTime: 58.4,
    racesCompleted: 4,
    totalTricks: 11,
  };
  assert.equal(saveGarageState(saved, storage, CONFIG.garage), true);

  const loaded = createGarageState(storage, CONFIG.garage);
  assert.deepEqual(loaded, {
    ...saved,
    selectedLivery: CONFIG.garage.defaultLivery,
    unlockedLiveries: [CONFIG.garage.defaultLivery],
    selectedTrackId: CONFIG.garage.defaultTrackId,
    bestTimesByTrack: {},
    muted: false,
  });

  // Corrupt JSON falls back cleanly to defaults
  const corruptStorage = createMockStorage({
    [CONFIG.garage.storageKey]: '{not valid json',
  });
  const recovered = createGarageState(corruptStorage, CONFIG.garage);
  assert.equal(recovered.credits, CONFIG.garage.startingCredits);
  assert.deepEqual(recovered.upgrades, {
    acceleration: 0,
    topSpeed: 0,
    handling: 0,
    boost: 0,
  });

  // Throwing storage does not throw
  const brokenStorage = {
    getItem() {
      throw new Error('storage blocked');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  assert.equal(createGarageState(brokenStorage, CONFIG.garage).credits, CONFIG.garage.startingCredits);
  assert.equal(saveGarageState(fresh, brokenStorage, CONFIG.garage), false);
});

test('getUpgradeCost returns progressive costs and null at max level or unknown stat', () => {
  const costs = CONFIG.garage.upgradeCosts;
  for (let lvl = 0; lvl < CONFIG.garage.maxLevel; lvl += 1) {
    assert.equal(getUpgradeCost('acceleration', lvl, CONFIG.garage), costs[lvl]);
    assert.equal(getUpgradeCost('topSpeed', lvl, CONFIG.garage), costs[lvl]);
    assert.equal(getUpgradeCost('handling', lvl, CONFIG.garage), costs[lvl]);
    assert.equal(getUpgradeCost('boost', lvl, CONFIG.garage), costs[lvl]);
  }

  // Strictly increasing cost curve
  for (let i = 1; i < costs.length; i += 1) {
    assert.ok(costs[i] > costs[i - 1], `Expected cost[${i}] > cost[${i - 1}]`);
  }

  // Max level & beyond -> null
  assert.equal(getUpgradeCost('topSpeed', CONFIG.garage.maxLevel, CONFIG.garage), null);
  assert.equal(getUpgradeCost('topSpeed', CONFIG.garage.maxLevel + 2, CONFIG.garage), null);

  // Unknown stat or invalid level -> null
  assert.equal(getUpgradeCost('nitrous', 0, CONFIG.garage), null);
  assert.equal(getUpgradeCost('boost', -1, CONFIG.garage), null);
});

test('purchaseUpgrade handles success, insufficient credits, maxed stat, and persistence', () => {
  const storage = createMockStorage();
  const initial = createGarageState(storage, CONFIG.garage); // starts with 250 CR

  // Level 0 -> 1 costs 150 CR (affordable with 250 CR)
  assert.equal(canPurchaseUpgrade(initial, 'acceleration', CONFIG.garage), true);
  const buy1 = purchaseUpgrade(initial, 'acceleration', CONFIG.garage, storage);
  assert.equal(buy1.ok, true);
  assert.equal(buy1.cost, 150);
  assert.equal(buy1.newLevel, 1);
  assert.equal(buy1.state.credits, 100);
  assert.equal(buy1.state.upgrades.acceleration, 1);
  // Original state was not mutated
  assert.equal(initial.credits, 250);
  assert.equal(initial.upgrades.acceleration, 0);

  // Persisted to storage
  const reloaded = createGarageState(storage, CONFIG.garage);
  assert.equal(reloaded.credits, 100);
  assert.equal(reloaded.upgrades.acceleration, 1);

  // Next purchase costs 250 CR, only 100 CR left -> fails
  assert.equal(canPurchaseUpgrade(buy1.state, 'acceleration', CONFIG.garage), false);
  const buyFail = purchaseUpgrade(buy1.state, 'acceleration', CONFIG.garage, storage);
  assert.equal(buyFail.ok, false);
  assert.equal(buyFail.cost, 250);
  assert.equal(buyFail.newLevel, 1);
  assert.equal(buyFail.state.credits, 100);
  assert.equal(buyFail.state.upgrades.acceleration, 1);

  // Maxed out stat -> fails even with abundant credits
  const maxed = {
    ...buy1.state,
    credits: 99999,
    upgrades: { ...buy1.state.upgrades, topSpeed: CONFIG.garage.maxLevel },
  };
  assert.equal(canPurchaseUpgrade(maxed, 'topSpeed', CONFIG.garage), false);
  const buyMaxed = purchaseUpgrade(maxed, 'topSpeed', CONFIG.garage, storage);
  assert.equal(buyMaxed.ok, false);
  assert.equal(buyMaxed.cost, null);
  assert.equal(buyMaxed.newLevel, CONFIG.garage.maxLevel);
  assert.equal(buyMaxed.state.credits, 99999);

  // Unknown stat -> fails
  const buyUnknown = purchaseUpgrade(maxed, 'wings', CONFIG.garage, storage);
  assert.equal(buyUnknown.ok, false);
  assert.equal(buyUnknown.cost, null);
});

test('computeRaceReward and awardRaceCredits calculate payouts, track bestRaceTime, and persist', () => {
  const r1 = computeRaceReward(1, 800, CONFIG.garage);
  assert.equal(r1.placementCredits, CONFIG.garage.placementRewards[0]); // 300
  assert.equal(r1.trickCredits, Math.round(800 * CONFIG.garage.trickCreditRate)); // 200
  assert.equal(r1.totalCredits, 500);

  const r4 = computeRaceReward(4, 0, CONFIG.garage);
  assert.equal(r4.placementCredits, CONFIG.garage.placementRewards[3]); // 80
  assert.equal(r4.trickCredits, 0);
  assert.equal(r4.totalCredits, 80);

  // Negative trick score clamps to 0, rank > 4 clamps to last placement
  const rClamped = computeRaceReward(99, -200, CONFIG.garage);
  assert.equal(rClamped.placementCredits, CONFIG.garage.placementRewards[3]);
  assert.equal(rClamped.trickCredits, 0);
  assert.equal(rClamped.totalCredits, CONFIG.garage.placementRewards[3]);

  const storage = createMockStorage();
  const s0 = createGarageState(storage, CONFIG.garage);

  // Race 1: 2nd place, 400 pts, 72.5s
  const out1 = awardRaceCredits(s0, 2, 400, 72.5, CONFIG.garage, storage);
  assert.equal(out1.reward.placementCredits, 200);
  assert.equal(out1.reward.trickCredits, 100);
  assert.equal(out1.reward.totalCredits, 300);
  assert.equal(out1.state.credits, s0.credits + 300);
  assert.equal(out1.state.racesCompleted, 1);
  assert.equal(out1.state.bestRaceTime, 72.5);

  // Race 2: slower time (80.0s) preserves bestRaceTime (72.5s)
  const out2 = awardRaceCredits(out1.state, 3, 0, 80.0, CONFIG.garage, storage);
  assert.equal(out2.state.racesCompleted, 2);
  assert.equal(out2.state.bestRaceTime, 72.5);

  // Race 3: faster time (64.2s) updates bestRaceTime and persists
  const out3 = awardRaceCredits(out2.state, 1, 600, 64.2, CONFIG.garage, storage);
  assert.equal(out3.state.racesCompleted, 3);
  assert.equal(out3.state.bestRaceTime, 64.2);

  const persisted = createGarageState(storage, CONFIG.garage);
  assert.equal(persisted.credits, out3.state.credits);
  assert.equal(persisted.racesCompleted, 3);
  assert.equal(persisted.bestRaceTime, 64.2);
});

test('purchased garage upgrades feed directly into computeBoatStats and improve all 4 performance axes', () => {
  const storage = createMockStorage();
  let garage = {
    ...createGarageState(storage, CONFIG.garage),
    credits: 5000,
  };

  const stockStats = computeBoatStats(garage.upgrades, CONFIG.jetski);

  // Buy 2 levels of every upgrade via purchaseUpgrade
  for (const statKey of CONFIG.garage.statOrder) {
    for (let k = 0; k < 2; k += 1) {
      const res = purchaseUpgrade(garage, statKey, CONFIG.garage, storage);
      assert.equal(res.ok, true, `Expected purchase of ${statKey} lvl ${k + 1} to succeed`);
      garage = res.state;
    }
  }

  const upgradedStats = computeBoatStats(garage.upgrades, CONFIG.jetski);
  assert.ok(upgradedStats.acceleration > stockStats.acceleration);
  assert.ok(upgradedStats.baseMaxSpeed > stockStats.baseMaxSpeed);
  assert.ok(upgradedStats.boostMaxSpeed > stockStats.boostMaxSpeed);
  assert.ok(upgradedStats.maxTurnRate > stockStats.maxTurnRate);
  assert.ok(upgradedStats.driftGrip > stockStats.driftGrip);
  assert.ok(upgradedStats.boostDuration > stockStats.boostDuration);
  assert.ok(upgradedStats.boostCooldown < stockStats.boostCooldown);
});

test('selectOrUnlockLivery handles free default equip, paid unlock, free re-equip, insufficient credits, and persistence', () => {
  const storage = createMockStorage();
  const s0 = createGarageState(storage, CONFIG.garage); // 250 CR, solar-flare unlocked

  // Free default equip
  const equipDefault = selectOrUnlockLivery(s0, 'solar-flare', CONFIG.liveries, CONFIG.garage, storage);
  assert.equal(equipDefault.ok, true);
  assert.equal(equipDefault.unlocked, false);
  assert.equal(equipDefault.cost, 0);
  assert.equal(equipDefault.state.credits, 250);
  assert.equal(equipDefault.state.selectedLivery, 'solar-flare');

  // Purchase & unlock paid livery (glacier-pulse costs 100 CR)
  const unlockPaid = selectOrUnlockLivery(
    equipDefault.state,
    'glacier-pulse',
    CONFIG.liveries,
    CONFIG.garage,
    storage
  );
  assert.equal(unlockPaid.ok, true);
  assert.equal(unlockPaid.unlocked, true);
  assert.equal(unlockPaid.cost, 100);
  assert.equal(unlockPaid.state.credits, 150);
  assert.equal(unlockPaid.state.selectedLivery, 'glacier-pulse');
  assert.deepEqual(unlockPaid.state.unlockedLiveries, ['solar-flare', 'glacier-pulse']);

  // Verify persistence
  const reloaded = createGarageState(storage, CONFIG.garage);
  assert.equal(reloaded.credits, 150);
  assert.equal(reloaded.selectedLivery, 'glacier-pulse');
  assert.deepEqual(reloaded.unlockedLiveries, ['solar-flare', 'glacier-pulse']);

  // Switch back to solar-flare, then re-equip glacier-pulse for 0 CR without duplicating
  const backToDefault = selectOrUnlockLivery(
    unlockPaid.state,
    'solar-flare',
    CONFIG.liveries,
    CONFIG.garage,
    storage
  );
  assert.equal(backToDefault.ok, true);
  assert.equal(backToDefault.unlocked, false);
  assert.equal(backToDefault.cost, 0);
  assert.equal(backToDefault.state.credits, 150);

  const reEquipPaid = selectOrUnlockLivery(
    backToDefault.state,
    'glacier-pulse',
    CONFIG.liveries,
    CONFIG.garage,
    storage
  );
  assert.equal(reEquipPaid.ok, true);
  assert.equal(reEquipPaid.unlocked, false);
  assert.equal(reEquipPaid.cost, 0);
  assert.equal(reEquipPaid.state.credits, 150);
  assert.equal(reEquipPaid.state.selectedLivery, 'glacier-pulse');
  assert.deepEqual(reEquipPaid.state.unlockedLiveries, ['solar-flare', 'glacier-pulse']);

  // Reject insufficient credits (midnight-gold costs 300 CR, only 150 CR available)
  const tooExpensive = selectOrUnlockLivery(
    reEquipPaid.state,
    'midnight-gold',
    CONFIG.liveries,
    CONFIG.garage,
    storage
  );
  assert.equal(tooExpensive.ok, false);
  assert.equal(tooExpensive.unlocked, false);
  assert.equal(tooExpensive.cost, 300);
  assert.equal(tooExpensive.state.credits, 150);
  assert.equal(tooExpensive.state.selectedLivery, 'glacier-pulse');
  assert.equal(tooExpensive.state.unlockedLiveries.includes('midnight-gold'), false);

  // Reject unknown livery
  const unknown = selectOrUnlockLivery(
    reEquipPaid.state,
    'nonexistent-livery',
    CONFIG.liveries,
    CONFIG.garage,
    storage
  );
  assert.equal(unknown.ok, false);
  assert.equal(unknown.unlocked, false);
  assert.equal(unknown.cost, null);
});

test('setSelectedTrack and setMuted update and persist preferences cleanly', () => {
  const storage = createMockStorage();
  const s0 = createGarageState(storage, CONFIG.garage);
  assert.equal(s0.selectedTrackId, 'coral-bay');
  assert.equal(s0.muted, false);

  const s1 = setSelectedTrack(s0, 'storm-cove', CONFIG.garage, storage);
  assert.equal(s1.selectedTrackId, 'storm-cove');
  assert.equal(s0.selectedTrackId, 'coral-bay'); // non-mutating

  const s2 = setMuted(s1, true, CONFIG.garage, storage);
  assert.equal(s2.muted, true);
  assert.equal(s1.muted, false); // non-mutating

  const reloaded = createGarageState(storage, CONFIG.garage);
  assert.equal(reloaded.selectedTrackId, 'storm-cove');
  assert.equal(reloaded.muted, true);

  const s3 = setMuted(reloaded, false, CONFIG.garage, storage);
  assert.equal(s3.muted, false);
  assert.equal(createGarageState(storage, CONFIG.garage).muted, false);
});

test('awardRaceCredits scales payout with rewardMultiplier and tracks per-track bestTimesByTrack', () => {
  const storage = createMockStorage();
  const s0 = createGarageState(storage, CONFIG.garage); // 250 CR

  // 1st place (300) + 400 trick pts (100) = 400 base -> x1.3 on storm-cove = 520 CR
  const out1 = awardRaceCredits(s0, 1, 400, 74.5, CONFIG.garage, storage, {
    trackId: 'storm-cove',
    rewardMultiplier: 1.3,
  });
  assert.equal(out1.reward.placementCredits, 300);
  assert.equal(out1.reward.trickCredits, 100);
  assert.equal(out1.reward.totalCredits, 520);
  assert.equal(out1.state.credits, 250 + 520);
  assert.equal(out1.state.bestTimesByTrack['storm-cove'], 74.5);
  assert.equal(out1.state.bestRaceTime, 74.5);

  // Slower run on storm-cove (82.0s) preserves 74.5s; Sunset Atoll x1.15 tracks independently
  const out2 = awardRaceCredits(out1.state, 2, 0, 82.0, CONFIG.garage, storage, {
    trackId: 'storm-cove',
    rewardMultiplier: 1.3,
  });
  assert.equal(out2.reward.totalCredits, Math.round(200 * 1.3));
  assert.equal(out2.state.bestTimesByTrack['storm-cove'], 74.5);

  const out3 = awardRaceCredits(out2.state, 1, 0, 68.2, CONFIG.garage, storage, {
    trackId: 'sunset-atoll',
    rewardMultiplier: 1.15,
  });
  assert.equal(out3.reward.totalCredits, Math.round(300 * 1.15));
  assert.equal(out3.state.bestTimesByTrack['storm-cove'], 74.5);
  assert.equal(out3.state.bestTimesByTrack['sunset-atoll'], 68.2);
  assert.equal(out3.state.bestRaceTime, 68.2);

  // Faster storm-cove run updates storm-cove best without touching sunset-atoll
  const out4 = awardRaceCredits(out3.state, 1, 0, 70.1, CONFIG.garage, storage, {
    trackId: 'storm-cove',
    rewardMultiplier: 1.3,
  });
  assert.equal(out4.state.bestTimesByTrack['storm-cove'], 70.1);
  assert.equal(out4.state.bestTimesByTrack['sunset-atoll'], 68.2);
  assert.equal(out4.state.bestRaceTime, 68.2);

  const reloaded = createGarageState(storage, CONFIG.garage);
  assert.deepEqual(reloaded.bestTimesByTrack, {
    'storm-cove': 70.1,
    'sunset-atoll': 68.2,
  });
});
