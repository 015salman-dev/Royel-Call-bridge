import React, { useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Gift,
  Globe,
  KeyRound,
  Lock,
  LogIn,
  Plus,
  RefreshCw,
  Users,
  Zap,
} from 'lucide-react';
import { type User } from '../firebase';
import {
  type CoinWallet,
  DAILY_BONUS_AMOUNT,
  DEFAULT_ENTRY_STAKE,
  ENTRY_STAKE_PRESETS,
  FREE_REFILL_AMOUNT,
  canAffordStake,
  canClaimFreeRefill,
  formatCoins,
  getDailyBonusStatus,
  getProjectedPrizes,
} from '../game/coins';
import {
  DEFAULT_TARGET_POINTS,
  MULTIPLIERS,
  type Multiplier,
  TARGET_POINT_PRESETS,
} from '../game/types';
import { type PublicRoomSummary } from '../server/roomManager';

interface OnlineHubProps {
  user: User | null;
  displayName: string;
  wallet: CoinWallet;
  onClaimDailyBonus: () => void;
  onClaimFreeRefill: (desiredStake?: number) => void;
  status: 'connected' | 'reconnecting' | 'disconnected';
  publicRooms: PublicRoomSummary[];
  error: string | null;
  onClearError: () => void;
  onSignIn: () => Promise<void>;
  onCreateRoom: (opts: {
    isPrivate: boolean;
    multiplier: Multiplier;
    totalRounds: number;
    targetPoints: number;
    entryStake: number;
  }) => void;
  onJoinRoom: (roomCode: string) => void;
  onMatchmake: (opts: {
    multiplier: Multiplier;
    totalRounds: number;
    targetPoints: number;
    entryStake: number;
  }) => void;
  onRefreshRooms: () => void;
  onBack: () => void;
}

export const OnlineHub: React.FC<OnlineHubProps> = ({
  user,
  displayName,
  wallet,
  onClaimDailyBonus,
  onClaimFreeRefill,
  status,
  publicRooms,
  error,
  onClearError,
  onSignIn,
  onCreateRoom,
  onJoinRoom,
  onMatchmake,
  onRefreshRooms,
  onBack,
}) => {
  const [multiplier, setMultiplier] = useState<Multiplier>(1);
  const [totalRounds, setTotalRounds] = useState<number>(5);
  const [targetPoints, setTargetPoints] = useState<number>(DEFAULT_TARGET_POINTS);
  const [entryStake, setEntryStake] = useState<number>(
    canAffordStake(wallet, DEFAULT_ENTRY_STAKE) ? DEFAULT_ENTRY_STAKE : 0
  );
  const [isPrivate, setIsPrivate] = useState<boolean>(false);
  const [joinCode, setJoinCode] = useState<string>('');

  const dailyStatus = getDailyBonusStatus(wallet);
  const refillReady = canClaimFreeRefill(wallet, entryStake);
  const affordable = canAffordStake(wallet, entryStake);
  const { firstPlacePrize, secondPlacePrize } = getProjectedPrizes(entryStake, multiplier);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    onJoinRoom(joinCode);
  };

  return (
    <div className="min-h-full w-full bg-[#062114] text-[#f5f3ec] flex flex-col">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 px-4 sm:px-8 py-4 border-b border-white/10 bg-[#04170e]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/15 transition-colors"
            aria-label="Back to title screen"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-amber-200">
              Online Multiplayer Lounge
            </h1>
            <p className="text-xs text-emerald-100/65">
              Playing as <strong className="text-white">{displayName}</strong>
              <span className="mx-1.5 text-white/30">·</span>
              <span>{status === 'connected' ? 'Server Connected' : 'Connecting…'}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center gap-1.5 text-xs font-mono-tabular font-bold text-amber-300"
            aria-label={`Coin balance: ${formatCoins(wallet.balance)} coins`}
          >
            <Coins className="w-4 h-4 text-amber-400" />
            <span>{formatCoins(wallet.balance)}</span>
          </div>

          {dailyStatus.available ? (
            <button
              type="button"
              onClick={onClaimDailyBonus}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#051a10] text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center gap-1.5"
            >
              <Gift className="w-3.5 h-3.5" />
              Daily +{DAILY_BONUS_AMOUNT}
            </button>
          ) : refillReady ? (
            <button
              type="button"
              onClick={() => onClaimFreeRefill(entryStake)}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#051a10] text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center gap-1.5"
            >
              <Coins className="w-3.5 h-3.5" />
              Free Refill +{FREE_REFILL_AMOUNT}
            </button>
          ) : null}

          {!user && (
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 rounded-xl bg-amber-400 text-[#082015] text-xs font-semibold hover:bg-amber-300 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              Google Sign-In
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-sm"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={onClearError}
              className="text-xs underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create Room Card */}
          <section className="rounded-2xl bg-[#0a2a1b] border border-amber-400/20 p-6 space-y-5 shadow-xl">
            <div>
              <h2 className="font-display text-lg font-bold text-amber-200 flex items-center gap-2">
                <Plus className="w-5 h-5 text-amber-400" />
                Create a Room
              </h2>
              <p className="text-xs text-emerald-100/65 mt-1">
                Host a public table or private room code and choose the score multiplier.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-100/80 mb-2">
                Game Score Multiplier
              </label>
              <div className="grid grid-cols-4 gap-2">
                {MULTIPLIERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMultiplier(m)}
                    className={`py-2.5 rounded-xl font-mono-tabular font-bold text-sm transition-colors ${
                      multiplier === m
                        ? 'bg-amber-400 text-[#082015]'
                        : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {m}x
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-emerald-100/80 mb-2">
                  Rounds
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[3, 5, 7].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTotalRounds(r)}
                      className={`py-2 rounded-lg font-mono-tabular text-xs font-semibold ${
                        totalRounds === r
                          ? 'bg-emerald-500 text-[#051a10]'
                          : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-emerald-100/80 mb-2">
                  Room Visibility
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPrivate(false)}
                    className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 ${
                      !isPrivate
                        ? 'bg-emerald-500 text-[#051a10] font-semibold'
                        : 'bg-black/30 text-emerald-100/80 border border-white/10'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPrivate(true)}
                    className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 ${
                      isPrivate
                        ? 'bg-emerald-500 text-[#051a10] font-semibold'
                        : 'bg-black/30 text-emerald-100/80 border border-white/10'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Private
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-100/80 mb-2">
                Target Points Goal <span className="text-emerald-100/50">(first to reach wins, or max rounds)</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {TARGET_POINT_PRESETS.map((pts) => (
                  <button
                    key={pts}
                    type="button"
                    onClick={() => setTargetPoints(pts)}
                    className={`py-2 rounded-xl font-mono-tabular font-bold text-xs transition-colors ${
                      targetPoints === pts
                        ? 'bg-amber-400 text-[#082015]'
                        : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {pts} pts
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-emerald-100/80 mb-2">
                <span>Entry Stake (Coins)</span>
                <span className="font-mono-tabular text-[11px] text-amber-300">
                  1st: {formatCoins(firstPlacePrize)}
                  {secondPlacePrize > 0 ? ` · 2nd: ${formatCoins(secondPlacePrize)}` : ''}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Online entry stake">
                {ENTRY_STAKE_PRESETS.map((stake) => {
                  const canAfford = canAffordStake(wallet, stake);
                  return (
                    <button
                      key={stake}
                      type="button"
                      onClick={() => setEntryStake(stake)}
                      className={`py-2 rounded-xl font-mono-tabular font-bold text-xs transition-colors ${
                        entryStake === stake
                          ? 'bg-amber-400 text-[#082015]'
                          : canAfford
                            ? 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                            : 'bg-black/20 text-white/35 border border-white/5'
                      }`}
                    >
                      {stake === 0 ? 'Free' : stake}
                    </button>
                  );
                })}
              </div>
              {!affordable && (
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-400/30 rounded-lg px-3 py-1.5">
                  <span>Need {formatCoins(entryStake)} coins for this stake.</span>
                  {refillReady && (
                    <button
                      type="button"
                      onClick={() => onClaimFreeRefill(entryStake)}
                      className="text-amber-300 font-semibold underline shrink-0"
                    >
                      Claim +{FREE_REFILL_AMOUNT}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={status !== 'connected' || !affordable}
                onClick={() =>
                  onCreateRoom({ isPrivate, multiplier, totalRounds, targetPoints, entryStake })
                }
                className="py-3 px-4 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors disabled:opacity-50"
              >
                Create {isPrivate ? 'Private' : 'Public'} Room
              </button>
              <button
                type="button"
                disabled={status !== 'connected' || !affordable}
                onClick={() => onMatchmake({ multiplier, totalRounds, targetPoints, entryStake })}
                className="py-3 px-4 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 font-semibold text-sm hover:bg-emerald-500/30 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Zap className="w-4 h-4 text-amber-300" />
                Public Matchmaking
              </button>
            </div>
          </section>

          {/* Join by Code & Public Rooms */}
          <section className="rounded-2xl bg-[#0a2a1b] border border-white/10 p-6 space-y-5 shadow-xl flex flex-col">
            <div>
              <h2 className="font-display text-lg font-bold text-amber-200 flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400" />
                Join by Room Code
              </h2>
              <form onSubmit={handleJoinSubmit} className="mt-3 flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter 6-char code (e.g. AB4K9M)"
                  aria-label="Room code"
                  className="flex-1 px-4 py-2.5 rounded-xl bg-black/30 border border-white/15 font-mono-tabular uppercase tracking-widest text-sm text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={status !== 'connected' || joinCode.trim().length < 4}
                  className="px-5 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors disabled:opacity-50"
                >
                  Join
                </button>
              </form>
            </div>

            <div className="border-t border-white/10 pt-4 flex-1 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-emerald-100 flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-300" />
                  Open Public Tables
                </h3>
                <button
                  type="button"
                  onClick={onRefreshRooms}
                  aria-label="Refresh public rooms"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100/70 hover:text-white transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              {publicRooms.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-8 text-center text-xs text-emerald-100/60 border border-dashed border-white/10 rounded-xl">
                  No waiting public tables right now. Create one or click Public Matchmaking.
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {publicRooms.map((r) => (
                    <div
                      key={r.roomCode}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/10"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {r.hostName}&apos;s Table{' '}
                          <span className="font-mono-tabular text-amber-300 ml-1">
                            #{r.roomCode}
                          </span>
                        </div>
                        <div className="text-xs text-emerald-100/65 font-mono-tabular">
                          {r.humanCount}/4 Players · {r.multiplier}x · {r.totalRounds} Rounds · {r.targetPoints ?? DEFAULT_TARGET_POINTS} pts · {r.entryStake > 0 ? `${r.entryStake} Coins` : 'Free'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canAffordStake(wallet, r.entryStake)}
                        onClick={() => onJoinRoom(r.roomCode)}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-[#051a10] text-xs font-semibold hover:bg-emerald-400 transition-colors disabled:opacity-45"
                      >
                        {canAffordStake(wallet, r.entryStake) ? 'Join' : 'Low Coins'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
