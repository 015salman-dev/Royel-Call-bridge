import { type Multiplier } from './types.ts';

export const STARTING_COINS = 1000;
export const ENTRY_STAKE_PRESETS = [0, 50, 100, 250, 500] as const;
export const DEFAULT_ENTRY_STAKE = 100;
export const DAILY_BONUS_AMOUNT = 500;
export const FREE_REFILL_AMOUNT = 300;
export const LOW_BALANCE_THRESHOLD = 100;
export const DAILY_BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const WALLET_STORAGE_KEY = 'callbridge_coin_wallet_v1';

export interface CoinTransaction {
  id: string;
  type: 'stake' | 'payout' | 'daily_bonus' | 'free_refill';
  amount: number; // positive credit, negative debit
  balanceAfter: number;
  label: string;
  timestamp: number;
}

export interface CoinWallet {
  balance: number;
  totalCoinsWon: number;
  totalCoinsWagered: number;
  lastDailyClaimAt: number | null;
  refillCount: number;
  recentTransactions: CoinTransaction[];
}

export interface MatchPayoutSummary {
  entryStake: number;
  multiplier: Multiplier;
  firstPlacePrize: number;
  secondPlacePrize: number;
  playerRank: number; // 1..4
  grossPayout: number;
  netCoins: number;
}

export function createDefaultWallet(): CoinWallet {
  return {
    balance: STARTING_COINS,
    totalCoinsWon: 0,
    totalCoinsWagered: 0,
    lastDailyClaimAt: null,
    refillCount: 0,
    recentTransactions: [],
  };
}

export function normalizeEntryStake(stake: unknown): number {
  const n = Number(stake);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_ENTRY_STAKE;
  if ((ENTRY_STAKE_PRESETS as readonly number[]).includes(n)) return n;
  return DEFAULT_ENTRY_STAKE;
}

/**
 * Calculates 1st and 2nd place coin payouts for a 4-player table.
 * - Free tables (stake 0) still award a modest multiplier-scaled winner bonus.
 * - Staked tables award 1st place: stake * (2.5 + 0.5 * multiplier) (300 at 1x, 500 at 5x for 100 stake)
 *   and return 1x stake to 2nd place.
 */
export function getProjectedPrizes(
  entryStake: number,
  multiplier: Multiplier
): { firstPlacePrize: number; secondPlacePrize: number } {
  const stake = Math.max(0, Math.floor(entryStake));
  if (stake === 0) {
    return {
      firstPlacePrize: 25 * multiplier,
      secondPlacePrize: 0,
    };
  }
  return {
    firstPlacePrize: Math.round(stake * (2.5 + 0.5 * multiplier)),
    secondPlacePrize: stake,
  };
}

export function calculateMatchPayout(params: {
  entryStake: number;
  multiplier: Multiplier;
  playerRank: number; // 1-indexed rank from standings
}): MatchPayoutSummary {
  const { entryStake, multiplier, playerRank } = params;
  const stake = Math.max(0, Math.floor(entryStake));
  const { firstPlacePrize, secondPlacePrize } = getProjectedPrizes(stake, multiplier);

  let grossPayout = 0;
  if (playerRank === 1) {
    grossPayout = firstPlacePrize;
  } else if (playerRank === 2) {
    grossPayout = secondPlacePrize;
  }

  return {
    entryStake: stake,
    multiplier,
    firstPlacePrize,
    secondPlacePrize,
    playerRank,
    grossPayout,
    netCoins: grossPayout - stake,
  };
}

export function canAffordStake(wallet: Pick<CoinWallet, 'balance'>, entryStake: number): boolean {
  const stake = Math.max(0, Math.floor(entryStake));
  return wallet.balance >= stake;
}

export function deductEntryStake(
  wallet: CoinWallet,
  entryStake: number,
  label = 'Match Entry Stake',
  now: number = Date.now()
): CoinWallet {
  const stake = Math.max(0, Math.floor(entryStake));
  if (stake === 0) return wallet;
  if (wallet.balance < stake) {
    throw new Error(`Insufficient coins: need ${stake} coins to enter.`);
  }
  const nextBalance = wallet.balance - stake;
  const tx: CoinTransaction = {
    id: `tx-stake-${now}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'stake',
    amount: -stake,
    balanceAfter: nextBalance,
    label,
    timestamp: now,
  };
  return {
    ...wallet,
    balance: nextBalance,
    totalCoinsWagered: wallet.totalCoinsWagered + stake,
    recentTransactions: [tx, ...wallet.recentTransactions].slice(0, 15),
  };
}

export function awardMatchCoins(
  wallet: CoinWallet,
  grossPayout: number,
  label = 'Match Reward',
  now: number = Date.now()
): CoinWallet {
  const payout = Math.max(0, Math.floor(grossPayout));
  if (payout === 0) return wallet;
  const nextBalance = wallet.balance + payout;
  const tx: CoinTransaction = {
    id: `tx-win-${now}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'payout',
    amount: payout,
    balanceAfter: nextBalance,
    label,
    timestamp: now,
  };
  return {
    ...wallet,
    balance: nextBalance,
    totalCoinsWon: wallet.totalCoinsWon + payout,
    recentTransactions: [tx, ...wallet.recentTransactions].slice(0, 15),
  };
}

export function getDailyBonusStatus(
  wallet: Pick<CoinWallet, 'lastDailyClaimAt'>,
  now: number = Date.now()
): { available: boolean; remainingMs: number } {
  if (!wallet.lastDailyClaimAt) {
    return { available: true, remainingMs: 0 };
  }
  const elapsed = now - wallet.lastDailyClaimAt;
  if (elapsed >= DAILY_BONUS_COOLDOWN_MS) {
    return { available: true, remainingMs: 0 };
  }
  return { available: false, remainingMs: DAILY_BONUS_COOLDOWN_MS - elapsed };
}

export function claimDailyBonus(wallet: CoinWallet, now: number = Date.now()): CoinWallet {
  const status = getDailyBonusStatus(wallet, now);
  if (!status.available) {
    throw new Error('Daily bonus already claimed. Come back later or use Free Refill when low.');
  }
  const nextBalance = wallet.balance + DAILY_BONUS_AMOUNT;
  const tx: CoinTransaction = {
    id: `tx-daily-${now}`,
    type: 'daily_bonus',
    amount: DAILY_BONUS_AMOUNT,
    balanceAfter: nextBalance,
    label: 'Daily Bonus',
    timestamp: now,
  };
  return {
    ...wallet,
    balance: nextBalance,
    lastDailyClaimAt: now,
    recentTransactions: [tx, ...wallet.recentTransactions].slice(0, 15),
  };
}

export function canClaimFreeRefill(
  wallet: Pick<CoinWallet, 'balance'>,
  desiredStake: number = LOW_BALANCE_THRESHOLD
): boolean {
  const threshold = Math.max(LOW_BALANCE_THRESHOLD, desiredStake);
  return wallet.balance < threshold;
}

export function claimFreeRefill(
  wallet: CoinWallet,
  desiredStake: number = LOW_BALANCE_THRESHOLD,
  now: number = Date.now()
): CoinWallet {
  if (!canClaimFreeRefill(wallet, desiredStake)) {
    throw new Error('Free Refill is available when your balance runs low.');
  }
  const nextBalance = wallet.balance + FREE_REFILL_AMOUNT;
  const tx: CoinTransaction = {
    id: `tx-refill-${now}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'free_refill',
    amount: FREE_REFILL_AMOUNT,
    balanceAfter: nextBalance,
    label: 'Free Coin Refill',
    timestamp: now,
  };
  return {
    ...wallet,
    balance: nextBalance,
    refillCount: wallet.refillCount + 1,
    recentTransactions: [tx, ...wallet.recentTransactions].slice(0, 15),
  };
}

export function formatCoins(amount: number): string {
  return Math.round(amount).toLocaleString('en-US');
}

export function formatCooldown(ms: number): string {
  const totalMins = Math.max(1, Math.ceil(ms / 60000));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export function loadCoinWallet(): CoinWallet {
  try {
    const raw = localStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultWallet();
      localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<CoinWallet>;
    return {
      balance:
        typeof parsed.balance === 'number' && Number.isFinite(parsed.balance) && parsed.balance >= 0
          ? Math.floor(parsed.balance)
          : STARTING_COINS,
      totalCoinsWon: typeof parsed.totalCoinsWon === 'number' ? parsed.totalCoinsWon : 0,
      totalCoinsWagered: typeof parsed.totalCoinsWagered === 'number' ? parsed.totalCoinsWagered : 0,
      lastDailyClaimAt:
        typeof parsed.lastDailyClaimAt === 'number' ? parsed.lastDailyClaimAt : null,
      refillCount: typeof parsed.refillCount === 'number' ? parsed.refillCount : 0,
      recentTransactions: Array.isArray(parsed.recentTransactions)
        ? parsed.recentTransactions.slice(0, 15)
        : [],
    };
  } catch {
    return createDefaultWallet();
  }
}

export function saveCoinWallet(wallet: CoinWallet): void {
  try {
    localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(wallet));
  } catch {
    // Ignore storage quota errors
  }
}
