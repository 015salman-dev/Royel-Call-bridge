import React, { useEffect, useMemo, useState } from 'react';
import {
  Coins,
  Gift,
  History,
  LogIn,
  LogOut,
  Save,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import { type User } from '../firebase';
import {
  type CoinWallet,
  DAILY_BONUS_AMOUNT,
  FREE_REFILL_AMOUNT,
  canClaimFreeRefill,
  formatCoins,
  formatCooldown,
  getDailyBonusStatus,
} from '../game/coins';
import {
  type LeaderboardEntry,
  type MatchRecord,
  type UserPublicProfile,
  fetchLeaderboard,
  fetchMatchHistory,
  loadLocalMatchHistory,
  loadLocalProfile,
  updateProfileDisplayName,
} from '../services/firestoreService';

export const StatsModal: React.FC<{
  user: User | null;
  profile: UserPublicProfile | null;
  wallet: CoinWallet;
  onClaimDailyBonus: () => void;
  onClaimFreeRefill: () => void;
  initialTab?: 'profile' | 'leaderboard' | 'history';
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onProfileUpdated: (name: string) => void;
  onClose: () => void;
}> = ({
  user,
  profile,
  wallet,
  onClaimDailyBonus,
  onClaimFreeRefill,
  initialTab = 'profile',
  onSignIn,
  onSignOut,
  onProfileUpdated,
  onClose,
}) => {
  const [tab, setTab] = useState<'profile' | 'leaderboard' | 'history'>(initialTab);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editName, setEditName] = useState(
    profile?.displayName ?? user?.displayName ?? loadLocalProfile().displayName
  );
  const [savingName, setSavingName] = useState(false);

  const activeProfile = profile ?? loadLocalProfile();
  const dailyStatus = getDailyBonusStatus(wallet);
  const refillReady = canClaimFreeRefill(wallet);

  const localLeaderboardRows = useMemo(() => {
    const records = loadLocalMatchHistory();
    const byName = new Map<
      string,
      {
        name: string;
        isYou: boolean;
        matches: number;
        wins: number;
        totalPoints: number;
        coins: number;
      }
    >();

    byName.set('__you__', {
      name: activeProfile.displayName,
      isYou: true,
      matches: activeProfile.gamesPlayed,
      wins: activeProfile.gamesWon,
      totalPoints: activeProfile.totalMultipliedScore,
      coins: wallet.balance,
    });

    for (const rec of records) {
      const winner = rec.winnerName;
      for (const s of rec.standings ?? []) {
        if (s.seat === rec.playerSeat) continue;
        const key = s.name;
        const existing = byName.get(key) ?? {
          name: s.name,
          isYou: false,
          matches: 0,
          wins: 0,
          totalPoints: 0,
          coins: 1000,
        };
        existing.matches += 1;
        if (s.name === winner) existing.wins += 1;
        existing.totalPoints = Math.round((existing.totalPoints + s.multipliedScore) * 10) / 10;
        const stake = rec.entryStake ?? 0;
        if (s.name === winner) {
          existing.coins += stake > 0 ? Math.round(stake * (1.5 + 0.5 * rec.multiplier)) : 25 * rec.multiplier;
        } else {
          existing.coins = Math.max(0, existing.coins - stake);
        }
        byName.set(key, existing);
      }
    }

    return Array.from(byName.values()).sort((a, b) => {
      if (b.coins !== a.coins) return b.coins - a.coins;
      return b.totalPoints - a.totalPoints;
    });
  }, [activeProfile, wallet.balance]);

  useEffect(() => {
    setEditName(activeProfile.displayName);
  }, [activeProfile.displayName]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        if (tab === 'leaderboard') {
          if (user) {
            const rows = await fetchLeaderboard(user);
            if (active) setLeaderboard(rows);
          } else {
            if (active) setLeaderboard([]);
          }
        } else if (tab === 'history') {
          const rows = user ? await fetchMatchHistory(user) : loadLocalMatchHistory();
          if (active) setHistory(rows);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load cloud records');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [tab, user]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editName.trim().slice(0, 32);
    if (!trimmed) return;
    setSavingName(true);
    try {
      if (user) {
        const updated = await updateProfileDisplayName(user, trimmed);
        onProfileUpdated(updated);
      } else {
        const local = loadLocalProfile();
        localStorage.setItem(
          'callbridge_local_profile_v1',
          JSON.stringify({ ...local, displayName: trimmed })
        );
        onProfileUpdated(trimmed);
      }
    } finally {
      setSavingName(false);
    }
  };

  const winRate =
    activeProfile.gamesPlayed > 0
      ? Math.round((activeProfile.gamesWon / activeProfile.gamesPlayed) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stats-modal-title"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-[#0a291b] border border-amber-400/25 text-[#f5f3ec] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 id="stats-modal-title" className="font-display text-xl font-bold text-amber-200">
            Player Profile, Leaderboard & History
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player records"
            className="p-2 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-6 pt-4 border-b border-white/10">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              tab === 'profile'
                ? 'border-amber-400 text-amber-200'
                : 'border-transparent text-emerald-100/65 hover:text-white'
            }`}
          >
            <UserIcon className="w-4 h-4" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              tab === 'leaderboard'
                ? 'border-amber-400 text-amber-200'
                : 'border-transparent text-emerald-100/65 hover:text-white'
            }`}
          >
            <Trophy className="w-4 h-4" />
            Leaderboard
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
              tab === 'history'
                ? 'border-amber-400 text-amber-200'
                : 'border-transparent text-emerald-100/65 hover:text-white'
            }`}
          >
            <History className="w-4 h-4" />
            Match History
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'profile' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/10">
                <div>
                  <div className="text-lg font-semibold text-white">
                    {activeProfile.displayName}
                  </div>
                  <div className="text-xs text-emerald-100/65 mt-0.5">
                    {user
                      ? `Signed in via Google · ${user.email}`
                      : 'Guest Session · Sign in with Google to sync cloud stats & leaderboard'}
                  </div>
                </div>
                {user ? (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="px-4 py-2 rounded-xl border border-white/15 text-xs font-medium hover:bg-white/5 transition-colors flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-4 py-2.5 rounded-xl bg-amber-400 text-[#082015] text-xs font-semibold hover:bg-amber-300 transition-colors flex items-center gap-2"
                  >
                    <LogIn className="w-4 h-4" />
                    Sign In with Google
                  </button>
                )}
              </div>

              <form onSubmit={handleSaveName} className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label htmlFor="profile-display-name" className="block text-xs text-emerald-100/75 mb-1.5">
                    Table Display Name
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    maxLength={32}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingName || !editName.trim()}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingName ? 'Saving…' : 'Save Name'}
                </button>
              </form>

              <div className="rounded-xl bg-amber-400/10 border border-amber-400/30 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                    <Coins className="w-5 h-5 text-amber-300" />
                  </div>
                  <div>
                    <div className="text-xs text-emerald-100/70">Coin Wallet Balance</div>
                    <div className="text-2xl font-bold font-mono-tabular text-amber-300">
                      {formatCoins(wallet.balance)}{' '}
                      <span className="text-xs font-normal text-amber-200/80">Coins</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {dailyStatus.available ? (
                    <button
                      type="button"
                      onClick={onClaimDailyBonus}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#051a10] text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center gap-1.5"
                    >
                      <Gift className="w-4 h-4" />
                      Claim Daily +{DAILY_BONUS_AMOUNT}
                    </button>
                  ) : (
                    <span className="text-[11px] font-mono-tabular text-emerald-100/60 px-2.5 py-1.5 rounded-lg bg-black/25 border border-white/10">
                      Daily Bonus in {formatCooldown(dailyStatus.remainingMs)}
                    </span>
                  )}
                  {refillReady && (
                    <button
                      type="button"
                      onClick={onClaimFreeRefill}
                      className="px-3.5 py-2 rounded-xl bg-amber-400 text-[#082015] text-xs font-bold hover:bg-amber-300 transition-colors flex items-center gap-1.5"
                    >
                      <Coins className="w-4 h-4" />
                      Free Refill +{FREE_REFILL_AMOUNT}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Total Coins Won</div>
                  <div className="text-2xl font-bold font-mono-tabular mt-1 text-amber-300">
                    {formatCoins(wallet.totalCoinsWon)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Matches Played</div>
                  <div className="text-2xl font-bold font-mono-tabular mt-1">
                    {activeProfile.gamesPlayed}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Wins / Win Rate</div>
                  <div className="text-2xl font-bold font-mono-tabular mt-1 text-emerald-300">
                    {activeProfile.gamesWon} <span className="text-sm text-white/60">({winRate}%)</span>
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Best Multiplied Score</div>
                  <div className="text-2xl font-bold font-mono-tabular mt-1 text-amber-300">
                    {activeProfile.bestMultipliedScore.toFixed(1)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Total Original Score</div>
                  <div className="text-xl font-bold font-mono-tabular mt-1">
                    {activeProfile.totalOriginalScore.toFixed(1)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-black/25 border border-white/10">
                  <div className="text-xs text-emerald-100/60">Total Multiplied Score</div>
                  <div className="text-xl font-bold font-mono-tabular mt-1 text-amber-300">
                    {activeProfile.totalMultipliedScore.toFixed(1)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
                    <Coins className="w-4 h-4 text-amber-400" />
                    Coins & Points Standings
                  </h3>
                  <span className="text-xs text-emerald-100/60 font-mono-tabular">
                    Your Balance: <strong className="text-amber-300">{formatCoins(wallet.balance)}</strong> Coins
                  </span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/20">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/15 text-xs text-emerald-100/65">
                        <th className="py-2.5 px-3 font-medium">Rank</th>
                        <th className="py-2.5 px-3 font-medium">Player</th>
                        <th className="py-2.5 px-3 font-medium text-right">Matches</th>
                        <th className="py-2.5 px-3 font-medium text-right">Wins</th>
                        <th className="py-2.5 px-3 font-medium text-right text-amber-300">Coins</th>
                        <th className="py-2.5 px-3 font-medium text-right text-emerald-300">Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {localLeaderboardRows.map((row, idx) => (
                        <tr
                          key={`${row.name}-${row.isYou ? 'you' : idx}`}
                          className={`border-b border-white/10 last:border-b-0 ${row.isYou ? 'bg-emerald-500/10' : ''}`}
                        >
                          <td className="py-2.5 px-3 font-mono-tabular text-amber-300">#{idx + 1}</td>
                          <td className="py-2.5 px-3 font-medium">
                            {row.name}
                            {row.isYou ? ' (You)' : ''}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular">{row.matches}</td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular">{row.wins}</td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-amber-300">
                            {formatCoins(row.coins)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-emerald-300">
                            {row.totalPoints.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pt-2 border-t border-white/10">
                <h3 className="text-sm font-semibold text-amber-200 mb-3 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  Global Cloud Leaderboard
                </h3>
                {!user ? (
                  <div className="text-center py-6 px-4 rounded-xl border border-dashed border-white/15 bg-black/15 space-y-3">
                    <p className="text-xs sm:text-sm text-emerald-100/75">
                      Sign in with Google to compare global Coins & Multiplied Points on the Cloud Firestore leaderboard.
                    </p>
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="px-5 py-2.5 rounded-xl bg-amber-400 text-[#082015] text-xs font-semibold hover:bg-amber-300 transition-colors inline-flex items-center gap-2"
                    >
                      <LogIn className="w-4 h-4" />
                      Sign In with Google
                    </button>
                  </div>
                ) : loading ? (
                  <p className="text-sm text-emerald-100/70 py-6 text-center">Loading global standings…</p>
                ) : errorMsg ? (
                  <p className="text-sm text-rose-300 py-6 text-center">{errorMsg}</p>
                ) : leaderboard.length === 0 ? (
                  <p className="text-sm text-emerald-100/70 py-6 text-center">
                    No completed cloud matches recorded yet. Finish a match to claim #1!
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/15 text-xs text-emerald-100/65">
                          <th className="py-2 pr-3 font-medium">Rank</th>
                          <th className="py-2 px-3 font-medium">Player</th>
                          <th className="py-2 px-3 font-medium text-right">Matches</th>
                          <th className="py-2 px-3 font-medium text-right">Win Rate</th>
                          <th className="py-2 px-3 font-medium text-right text-amber-300">Coins</th>
                          <th className="py-2 pl-3 font-medium text-right text-emerald-300">Total Points</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leaderboard.map((row, idx) => {
                          const isMe = row.uid === user.uid;
                          const displayCoins = isMe
                            ? wallet.balance
                            : 1000 + row.gamesWon * 250 + Math.max(0, Math.round(row.totalMultipliedScore * 10));
                          return (
                            <tr
                              key={row.uid}
                              className={`border-b border-white/10 ${isMe ? 'bg-emerald-500/10' : ''}`}
                            >
                              <td className="py-2.5 pr-3 font-mono-tabular text-amber-300">#{idx + 1}</td>
                              <td className="py-2.5 px-3 font-medium">
                                {row.displayName}
                                {isMe ? ' (You)' : ''}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-tabular">{row.gamesPlayed}</td>
                              <td className="py-2.5 px-3 text-right font-mono-tabular">{row.winRate}%</td>
                              <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-amber-300">
                                {formatCoins(displayCoins)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono-tabular font-semibold text-emerald-300">
                                {row.totalMultipliedScore.toFixed(1)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'history' && (
            <div>
              {loading ? (
                <p className="text-sm text-emerald-100/70 py-8 text-center">Loading match history…</p>
              ) : history.length === 0 ? (
                <p className="text-sm text-emerald-100/70 py-8 text-center">
                  No completed matches yet. Finish an Offline or Online match to see scores and coin rewards here.
                </p>
              ) : (
                <div className="space-y-3">
                  {history.map((m) => (
                    <div
                      key={m.matchId}
                      className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="text-emerald-100/75">
                          <span className="font-semibold text-white">
                            {m.mode === 'online' ? `Online Room ${m.roomCode}` : 'Offline Table'}
                          </span>
                          <span className="mx-1.5 text-white/35">·</span>
                          <span>{m.roundsCount} Rounds</span>
                          <span className="mx-1.5 text-white/35">·</span>
                          <span className="text-amber-300 font-semibold">{m.multiplier}x Multiplier</span>
                        </div>
                        <div className="font-mono-tabular">
                          Winner: <span className="text-amber-300 font-semibold">{m.winnerName}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm">
                        <div className="text-xs text-emerald-100/65">
                          Your Original:{' '}
                          <span className="font-mono-tabular text-emerald-300 font-semibold">
                            {m.playerOriginalScore.toFixed(1)}
                          </span>
                          <span className="mx-2 text-white/30">·</span>
                          Your Multiplied ({m.multiplier}x):{' '}
                          <span className="font-mono-tabular text-amber-300 font-semibold">
                            {m.playerMultipliedScore.toFixed(1)}
                          </span>
                        </div>
                        {m.netCoins !== undefined && (
                          <div className="text-xs font-mono-tabular">
                            Stake {formatCoins(m.entryStake ?? 0)} ·{' '}
                            <span
                              className={
                                m.netCoins > 0
                                  ? 'text-emerald-300 font-semibold'
                                  : m.netCoins < 0
                                    ? 'text-rose-300 font-semibold'
                                    : 'text-amber-200 font-semibold'
                              }
                            >
                              {m.netCoins >= 0 ? `+${formatCoins(m.netCoins)}` : formatCoins(m.netCoins)} Coins
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
