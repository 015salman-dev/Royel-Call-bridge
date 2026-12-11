import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_BONUS_AMOUNT,
  DAILY_BONUS_COOLDOWN_MS,
  FREE_REFILL_AMOUNT,
  STARTING_COINS,
  awardMatchCoins,
  calculateMatchPayout,
  canAffordStake,
  canClaimFreeRefill,
  claimDailyBonus,
  claimFreeRefill,
  createDefaultWallet,
  deductEntryStake,
  getDailyBonusStatus,
  getProjectedPrizes,
} from './coins';

test('default wallet starts at 1000 coins and deducts/awards stakes cleanly', () => {
  let wallet = createDefaultWallet();
  assert.equal(wallet.balance, STARTING_COINS);
  assert.equal(canAffordStake(wallet, 250), true);

  wallet = deductEntryStake(wallet, 250, 'Offline Match 2x', 1000);
  assert.equal(wallet.balance, 750);
  assert.equal(wallet.totalCoinsWagered, 250);

  assert.throws(() => deductEntryStake(wallet, 1000, 'Too High', 1001));

  const payout = calculateMatchPayout({
    entryStake: 250,
    multiplier: 2,
    playerRank: 1,
  });
  // 250 * (2.5 + 0.5 * 2) = 875
  assert.equal(payout.grossPayout, 875);
  assert.equal(payout.netCoins, 625);

  wallet = awardMatchCoins(wallet, payout.grossPayout, '1st Place Reward', 2000);
  assert.equal(wallet.balance, 1625);
  assert.equal(wallet.totalCoinsWon, 875);
});

test('prizes scale with multiplier and free tables award winner bonus', () => {
  const free1x = getProjectedPrizes(0, 1);
  const free5x = getProjectedPrizes(0, 5);
  assert.equal(free1x.firstPlacePrize, 25);
  assert.equal(free5x.firstPlacePrize, 125);
  assert.equal(free5x.secondPlacePrize, 0);

  const p1 = calculateMatchPayout({ entryStake: 100, multiplier: 1, playerRank: 1 });
  const p5 = calculateMatchPayout({ entryStake: 100, multiplier: 5, playerRank: 1 });
  const second = calculateMatchPayout({ entryStake: 100, multiplier: 3, playerRank: 2 });
  const third = calculateMatchPayout({ entryStake: 100, multiplier: 3, playerRank: 3 });

  assert.equal(p1.grossPayout, 300);
  assert.equal(p5.grossPayout, 500);
  assert.equal(second.grossPayout, 100);
  assert.equal(second.netCoins, 0);
  assert.equal(third.grossPayout, 0);
  assert.equal(third.netCoins, -100);
});

test('daily bonus enforces 24h cooldown and free refill unlocks when low on coins', () => {
  const t0 = 1_700_000_000_000;
  let wallet = createDefaultWallet();

  assert.equal(getDailyBonusStatus(wallet, t0).available, true);
  wallet = claimDailyBonus(wallet, t0);
  assert.equal(wallet.balance, STARTING_COINS + DAILY_BONUS_AMOUNT);

  assert.equal(getDailyBonusStatus(wallet, t0 + 1000).available, false);
  assert.throws(() => claimDailyBonus(wallet, t0 + 1000));

  // Cooldown expires after 24h
  assert.equal(getDailyBonusStatus(wallet, t0 + DAILY_BONUS_COOLDOWN_MS).available, true);

  // Refill is blocked when balance is high (1500 >= 100)
  assert.equal(canClaimFreeRefill(wallet, 100), false);
  assert.throws(() => claimFreeRefill(wallet, 100, t0 + 2000));

  // Drain balance down to 50 -> refill unlocks!
  wallet = deductEntryStake(wallet, 1450, 'High Roller', t0 + 3000);
  assert.equal(wallet.balance, 50);
  assert.equal(canClaimFreeRefill(wallet, 100), true);

  wallet = claimFreeRefill(wallet, 100, t0 + 4000);
  assert.equal(wallet.balance, 50 + FREE_REFILL_AMOUNT);
  assert.equal(wallet.refillCount, 1);
});
