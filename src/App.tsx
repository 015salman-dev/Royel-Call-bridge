import React, { Component, useCallback, useEffect, useRef, useState } from 'react';
import { Coins, Gift, HelpCircle, LogIn, Trophy, Users } from 'lucide-react';
import {
  auth,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from './firebase';
import { GameTable } from './components/GameTable';
import {
  PauseModal,
  RoundOrMatchModal,
  RulesModal,
  ScoreboardModal,
} from './components/Modals';
import { OnlineHub } from './components/OnlineHub';
import { RoomLobby } from './components/RoomLobby';
import { StatsModal } from './components/StatsModal';
import { HeaderVolumeControl } from './components/VolumeControl';
import { chooseBotBid, chooseBotCard } from './game/ai';
import {
  getBotThinkDelayMs,
  pickBotProfiles,
} from './game/botProfiles';
import {
  BOT_TABLE_QUIPS,
  CHAT_MAX_LENGTH,
  ChatRateLimiter,
  QUICK_EMOJIS,
  isQuickEmoji,
  sanitizeChatMessage,
  type TableChatMessage,
} from './game/chat';
import {
  type CoinWallet,
  DAILY_BONUS_AMOUNT,
  DEFAULT_ENTRY_STAKE,
  ENTRY_STAKE_PRESETS,
  FREE_REFILL_AMOUNT,
  type MatchPayoutSummary,
  awardMatchCoins,
  calculateMatchPayout,
  canAffordStake,
  canClaimFreeRefill,
  claimDailyBonus,
  claimFreeRefill,
  deductEntryStake,
  formatCoins,
  getDailyBonusStatus,
  getProjectedPrizes,
  loadCoinWallet,
  saveCoinWallet,
} from './game/coins';
import {
  applyBid,
  applyCardPlay,
  createInitialGameState,
  getStandings,
  nextSeat,
  resolveCompletedTrick,
  startNextRound,
} from './game/engine';
import {
  DEFAULT_TARGET_POINTS,
  type GameState,
  MULTIPLIERS,
  type Multiplier,
  type SeatIndex,
  TARGET_POINT_PRESETS,
} from './game/types';
import { useMultiplayer } from './hooks/useMultiplayer';
import {
  type UserPublicProfile,
  ensureUserProfile,
  loadLocalProfile,
  recordMatchToFirestore,
} from './services/firestoreService';
import { soundEngine, VOLUME_STEP } from './utils/sound';

const CHARGED_MATCHES_KEY = 'callbridge_charged_matches_v1';
const SETTLED_MATCHES_KEY = 'callbridge_settled_matches_v1';

function readMatchIdSet(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function appendMatchId(storageKey: string, memSet: Set<string>, id: string): void {
  memSet.add(id);
  try {
    const persisted = readMatchIdSet(storageKey);
    persisted.add(id);
    const trimmed = Array.from(persisted).slice(-50);
    localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
}

class ErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#062114] text-white flex items-center justify-center p-6">
          <div className="max-w-md rounded-2xl bg-[#0a2a1b] border border-amber-400/30 p-6 text-center space-y-4">
            <h1 className="font-display text-2xl font-bold text-amber-200">
              Table Interrupted
            </h1>
            <p className="text-sm text-emerald-100/75">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm"
            >
              Reload Table
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type ScreenMode = 'TITLE' | 'OFFLINE_PLAYING' | 'ONLINE_HUB';

function MainApp() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserPublicProfile | null>(null);
  const [screen, setScreen] = useState<ScreenMode>('TITLE');

  const [offlineMultiplier, setOfflineMultiplier] = useState<Multiplier>(1);
  const [offlineRounds, setOfflineRounds] = useState<number>(5);
  const [offlineTargetPoints, setOfflineTargetPoints] = useState<number | null>(
    DEFAULT_TARGET_POINTS
  );
  const [wallet, setWallet] = useState<CoinWallet>(() => loadCoinWallet());
  const [offlineEntryStake, setOfflineEntryStake] = useState<number>(() =>
    canAffordStake(loadCoinWallet(), DEFAULT_ENTRY_STAKE) ? DEFAULT_ENTRY_STAKE : 0
  );
  const [coinNotice, setCoinNotice] = useState<string | null>(null);
  const [settledPayouts, setSettledPayouts] = useState<Record<string, MatchPayoutSummary>>({});
  const [offlineState, setOfflineState] = useState<GameState | null>(null);

  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [volume, setVolume] = useState(() => soundEngine.getVolume());
  const [showRules, setShowRules] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [statsTab, setStatsTab] = useState<'profile' | 'leaderboard' | 'history' | null>(null);
  const [offlineChat, setOfflineChat] = useState<TableChatMessage[]>([]);
  const [offlineChatError, setOfflineChatError] = useState<string | null>(null);

  const walletRef = useRef<CoinWallet>(wallet);
  const chargedMatchIdsRef = useRef<Set<string>>(readMatchIdSet(CHARGED_MATCHES_KEY));
  const settledMatchIdsRef = useRef<Set<string>>(readMatchIdSet(SETTLED_MATCHES_KEY));
  const settledPayoutsRef = useRef<Record<string, MatchPayoutSummary>>({});
  const recordedMatchIdsRef = useRef<Set<string>>(new Set());
  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const botChatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBotTrickReactRef = useRef<number>(0);
  const lastTrickReactKeyRef = useRef<string>('');
  const nextInitialDealerRef = useRef<SeatIndex>(0);
  const offlineChatErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineRateLimiterRef = useRef<ChatRateLimiter>(new ChatRateLimiter());

  const commitWallet = useCallback((updater: (prev: CoinWallet) => CoinWallet) => {
    const next = updater(walletRef.current);
    walletRef.current = next;
    saveCoinWallet(next);
    setWallet(next);
    return next;
  }, []);

  useEffect(() => {
    if (!coinNotice) return;
    const timer = setTimeout(() => setCoinNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [coinNotice]);

  const handleClaimDailyBonus = useCallback(() => {
    if (!getDailyBonusStatus(walletRef.current).available) return;
    commitWallet((prev) => claimDailyBonus(prev));
    soundEngine.playBidClick();
    setCoinNotice(`+${formatCoins(DAILY_BONUS_AMOUNT)} Coins Daily Bonus claimed!`);
  }, [commitWallet]);

  const handleClaimFreeRefill = useCallback(
    (desiredStake?: number) => {
      const target = desiredStake ?? offlineEntryStake;
      if (!canClaimFreeRefill(walletRef.current, target)) return;
      commitWallet((prev) => claimFreeRefill(prev, target));
      soundEngine.playBidClick();
      setCoinNotice(`+${formatCoins(FREE_REFILL_AMOUNT)} Coins Free Refill added!`);
    },
    [commitWallet, offlineEntryStake]
  );

  const displayName =
    profile?.displayName ?? user?.displayName ?? loadLocalProfile().displayName ?? 'Player';

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const loaded = await ensureUserProfile(nextUser);
          if (loaded) setProfile(loaded.publicProfile);
        } catch (err) {
          console.error('Failed to sync user profile:', err);
        }
      } else {
        setProfile(null);
      }
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Sign in failed:', err);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const toggleMute = useCallback(() => {
    const next = !soundEngine.isMuted();
    soundEngine.setMuted(next);
    setMuted(soundEngine.isMuted());
    setVolume(soundEngine.getVolume());
    if (!next) {
      soundEngine.unlock();
      soundEngine.playBidClick();
    }
  }, []);

  const handleSetVolume = useCallback((nextVolume: number) => {
    const applied = soundEngine.setVolume(nextVolume);
    setVolume(applied);
    setMuted(soundEngine.isMuted());
  }, []);

  const handleStepVolume = useCallback((delta: number) => {
    const applied = soundEngine.stepVolume(delta);
    setVolume(applied);
    setMuted(soundEngine.isMuted());
    if (applied > 0) {
      soundEngine.playBidClick();
    }
  }, []);

  const startOfflineMatch = useCallback(
    (
      mult: Multiplier = offlineMultiplier,
      rounds: number = offlineRounds,
      targetPts: number | null = offlineTargetPoints,
      stake: number = offlineEntryStake
    ) => {
      if (!canAffordStake(walletRef.current, stake)) {
        setCoinNotice(
          `Need ${formatCoins(stake)} Coins to enter. Use Free Refill or select a lower stake.`
        );
        return;
      }

      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (botChatTimerRef.current) clearTimeout(botChatTimerRef.current);
      offlineRateLimiterRef.current.clear('human');
      const initialDealer = nextInitialDealerRef.current;
      nextInitialDealerRef.current = nextSeat(initialDealer);

      const matchId = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (stake > 0) {
        appendMatchId(CHARGED_MATCHES_KEY, chargedMatchIdsRef.current, matchId);
        commitWallet((prev) =>
          deductEntryStake(prev, stake, `Offline Entry (${mult}x)`)
        );
      }

      const [opp1, opp2, opp3] = pickBotProfiles(3);
      const fresh = createInitialGameState({
        mode: 'offline',
        matchId,
        multiplier: mult,
        totalRounds: rounds,
        targetPoints: targetPts,
        entryStake: stake,
        initialDealerSeat: initialDealer,
        playerProfiles: [
          { name: displayName, isBot: false },
          {
            uid: opp1.id,
            name: opp1.name,
            avatar: opp1.avatar,
            level: opp1.level,
            winRate: opp1.winRate,
            isBot: opp1.isBot,
          },
          {
            uid: opp2.id,
            name: opp2.name,
            avatar: opp2.avatar,
            level: opp2.level,
            winRate: opp2.winRate,
            isBot: opp2.isBot,
          },
          {
            uid: opp3.id,
            name: opp3.name,
            avatar: opp3.avatar,
            level: opp3.level,
            winRate: opp3.winRate,
            isBot: opp3.isBot,
          },
        ],
      });
      setOfflineState(fresh);
      const targetDesc = targetPts ? `Target ${targetPts} pts` : 'Rounds Only';
      const stakeDesc = stake > 0 ? `${formatCoins(stake)} Coins stake` : 'Free Table';
      setOfflineChat([
        {
          id: `sys-${Date.now()}`,
          seat: null,
          senderName: 'System',
          text: `Offline match started · ${mult}x multiplier · ${rounds} rounds · ${targetDesc} · ${stakeDesc}`,
          timestamp: Date.now(),
          system: true,
        },
      ]);
      setOfflineChatError(null);
      setPaused(false);
      setShowScoreboard(false);
      setScreen('OFFLINE_PLAYING');
      soundEngine.playShuffleDeal();
    },
    [commitWallet, displayName, offlineEntryStake, offlineMultiplier, offlineRounds, offlineTargetPoints]
  );

  // Sync document.body.dataset.state for Game Shell compliance
  const multiplayer = useMultiplayer(user, displayName, screen === 'ONLINE_HUB');

  const activeOnlineGame =
    screen === 'ONLINE_HUB' && multiplayer.roomSnapshot?.gameState
      ? multiplayer.roomSnapshot.gameState
      : null;

  // Deduct online entry stake once per matchId when online match starts
  useEffect(() => {
    if (screen !== 'ONLINE_HUB' || !activeOnlineGame || activeOnlineGame.phase === 'MATCH_OVER') {
      return;
    }
    const stake = activeOnlineGame.entryStake ?? 0;
    if (stake <= 0) return;
    const matchId =
      activeOnlineGame.matchId ??
      (multiplayer.roomSnapshot ? `online_${multiplayer.roomSnapshot.roomCode}` : null);
    if (!matchId) return;
    if (
      chargedMatchIdsRef.current.has(matchId) ||
      readMatchIdSet(CHARGED_MATCHES_KEY).has(matchId)
    ) {
      chargedMatchIdsRef.current.add(matchId);
      return;
    }

    appendMatchId(CHARGED_MATCHES_KEY, chargedMatchIdsRef.current, matchId);
    const charge = Math.min(stake, walletRef.current.balance);
    if (charge > 0) {
      commitWallet((prev) =>
        deductEntryStake(
          prev,
          charge,
          `Online Room ${activeOnlineGame.roomCode ?? ''} Stake`
        )
      );
    }
  }, [screen, activeOnlineGame, multiplayer.roomSnapshot, commitWallet]);

  useEffect(() => {
    const activePhase =
      screen === 'OFFLINE_PLAYING'
        ? offlineState?.phase
        : activeOnlineGame?.phase;

    if (screen === 'TITLE') {
      document.body.dataset.state = 'title';
    } else if (paused) {
      document.body.dataset.state = 'paused';
    } else if (activePhase === 'MATCH_OVER') {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, paused, offlineState?.phase, activeOnlineGame?.phase]);

  // ?autostart=1 support
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const autoStake = canAffordStake(walletRef.current, DEFAULT_ENTRY_STAKE)
        ? DEFAULT_ENTRY_STAKE
        : 0;
      startOfflineMatch(1, 3, DEFAULT_TARGET_POINTS, autoStake);
    }
  }, [startOfflineMatch]);

  // Title Screen Enter/Space start & global Escape / M shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleStepVolume(VOLUME_STEP);
        return;
      }

      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleStepVolume(-VOLUME_STEP);
        return;
      }

      if (screen === 'TITLE' && !showRules && !statsTab) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (canAffordStake(walletRef.current, offlineEntryStake)) {
            startOfflineMatch();
          }
        }
        return;
      }

      if ((screen === 'OFFLINE_PLAYING' || activeOnlineGame) && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if (showRules) setShowRules(false);
        else if (showScoreboard) setShowScoreboard(false);
        else setPaused((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, showRules, showScoreboard, statsTab, activeOnlineGame, startOfflineMatch, toggleMute, handleStepVolume, offlineEntryStake]);

  // Offline Mode AI Bot Turn Loop
  useEffect(() => {
    if (screen !== 'OFFLINE_PLAYING' || !offlineState || paused) return;

    if (offlineState.phase === 'TRICK_COMPLETE') {
      const winnerSeat = offlineState.lastCompletedTrick?.winnerSeat;
      const winnerIsHuman = winnerSeat === 0;
      soundEngine.playTrickWin(winnerIsHuman);

      const trickKey = `${offlineState.currentRound}-${offlineState.trickNumber}`;
      if (
        winnerSeat !== undefined &&
        !winnerIsHuman &&
        lastTrickReactKeyRef.current !== trickKey
      ) {
        lastTrickReactKeyRef.current = trickKey;
        const now = Date.now();
        if (now - lastBotTrickReactRef.current > 6500 && Math.random() < 0.35) {
          lastBotTrickReactRef.current = now;
          const winnerName = offlineState.players[winnerSeat]?.name ?? 'Bot';
          const emoji = QUICK_EMOJIS[Math.floor(Math.random() * QUICK_EMOJIS.length)];
          setOfflineChat((prev) => [
            ...prev.slice(-99),
            {
              id: `bot-win-${now}-${Math.random().toString(36).slice(2, 6)}`,
              seat: winnerSeat,
              senderName: winnerName,
              text: emoji,
              emoji,
              timestamp: now,
            },
          ]);
        }
      }

      botTimerRef.current = setTimeout(() => {
        setOfflineState((prev) => (prev ? resolveCompletedTrick(prev) : prev));
      }, 950);
      return () => {
        if (botTimerRef.current) clearTimeout(botTimerRef.current);
      };
    }

    if (offlineState.phase === 'BIDDING' || offlineState.phase === 'PLAYING') {
      const activePlayer = offlineState.players[offlineState.turnSeat];
      if (!activePlayer.isBot) return;

      const thinkDelayMs = getBotThinkDelayMs(activePlayer.uid);
      botTimerRef.current = setTimeout(() => {
        setOfflineState((prev) => {
          if (!prev) return prev;
          const p = prev.players[prev.turnSeat];
          if (!p.isBot) return prev;
          if (prev.phase === 'BIDDING') {
            const bid = chooseBotBid(p.hand);
            soundEngine.playBidClick();
            return applyBid(prev, prev.turnSeat, bid);
          }
          if (prev.phase === 'PLAYING') {
            const card = chooseBotCard(prev, prev.turnSeat);
            soundEngine.playCardSnap();
            return applyCardPlay(prev, prev.turnSeat, card.id);
          }
          return prev;
        });
      }, thinkDelayMs);

      return () => {
        if (botTimerRef.current) clearTimeout(botTimerRef.current);
      };
    }
  }, [screen, offlineState, paused]);

  const offlineRoundSoundRef = useRef<string | null>(null);
  useEffect(() => {
    if (screen !== 'OFFLINE_PLAYING' || !offlineState || offlineState.phase !== 'ROUND_SUMMARY') {
      return;
    }
    const key = `${offlineState.matchId ?? 'off'}-r${offlineState.currentRound}`;
    if (offlineRoundSoundRef.current === key) return;
    offlineRoundSoundRef.current = key;
    const latest = offlineState.roundHistory[offlineState.roundHistory.length - 1];
    const myRes = latest?.results.find((r) => r.seat === 0);
    soundEngine.playRoundEnd(Boolean(myRes?.made));
  }, [screen, offlineState]);

  const onlineAudioSnapshotRef = useRef<{
    matchId: string;
    round: number;
    phase: string;
    bidsCount: number;
    playedCount: number;
    trickKey: string;
    turnSeat: SeatIndex;
  } | null>(null);

  useEffect(() => {
    if (screen !== 'ONLINE_HUB' || !activeOnlineGame || !multiplayer.roomSnapshot) {
      onlineAudioSnapshotRef.current = null;
      return;
    }

    const mySeat = multiplayer.roomSnapshot.mySeat ?? 0;
    const matchId = activeOnlineGame.matchId ?? multiplayer.roomSnapshot.roomCode;
    const bidsCount = activeOnlineGame.players.filter((p) => p.bid !== null).length;
    const playedCount = activeOnlineGame.playedCards.length;
    const trickKey = `${activeOnlineGame.currentRound}-${activeOnlineGame.trickNumber}`;
    const prev = onlineAudioSnapshotRef.current;

    if (!prev || prev.matchId !== matchId) {
      if (activeOnlineGame.phase === 'BIDDING' && bidsCount === 0 && playedCount === 0) {
        soundEngine.playShuffleDeal();
      }
    } else {
      if (activeOnlineGame.currentRound > prev.round) {
        soundEngine.playShuffleDeal();
      }
      if (bidsCount > prev.bidsCount && prev.turnSeat !== mySeat) {
        soundEngine.playBidClick();
      }
      if (playedCount > prev.playedCount && prev.turnSeat !== mySeat) {
        soundEngine.playCardSnap();
      }
      if (
        activeOnlineGame.phase === 'TRICK_COMPLETE' &&
        (prev.phase !== 'TRICK_COMPLETE' || prev.trickKey !== trickKey)
      ) {
        soundEngine.playTrickWin(activeOnlineGame.lastCompletedTrick?.winnerSeat === mySeat);
      }
      if (activeOnlineGame.phase === 'ROUND_SUMMARY' && prev.phase !== 'ROUND_SUMMARY') {
        const latest = activeOnlineGame.roundHistory[activeOnlineGame.roundHistory.length - 1];
        const myRes = latest?.results.find((r) => r.seat === mySeat);
        soundEngine.playRoundEnd(Boolean(myRes?.made));
      }
    }

    onlineAudioSnapshotRef.current = {
      matchId,
      round: activeOnlineGame.currentRound,
      phase: activeOnlineGame.phase,
      bidsCount,
      playedCount,
      trickKey,
      turnSeat: activeOnlineGame.turnSeat,
    };
  }, [screen, activeOnlineGame, multiplayer.roomSnapshot]);

  // Settle coins + record completed matches (Offline and Online) to Firestore + local history
  useEffect(() => {
    const state =
      screen === 'OFFLINE_PLAYING'
        ? offlineState
        : (activeOnlineGame as unknown as GameState | null);
    const mySeat: SeatIndex =
      screen === 'OFFLINE_PLAYING'
        ? 0
        : (multiplayer.roomSnapshot?.mySeat ?? 0);

    if (!state || state.phase !== 'MATCH_OVER') return;
    const matchKey =
      state.matchId ??
      `${state.mode}-${state.roomCode ?? 'offline'}-${state.totalRounds}-${state.players[mySeat].multipliedTotalScore}-${state.roundHistory.length}`;

    if (recordedMatchIdsRef.current.has(matchKey)) return;
    recordedMatchIdsRef.current.add(matchKey);

    const standings = getStandings(state.players);
    const winner = standings[0];
    const me = state.players[mySeat];
    const playerRank = Math.max(1, standings.findIndex((p) => p.seat === mySeat) + 1);
    soundEngine.playMatchWin(winner.seat === mySeat);

    const computedPayout = calculateMatchPayout({
      entryStake: state.entryStake ?? 0,
      multiplier: state.multiplier,
      playerRank,
    });

    const alreadySettled =
      settledMatchIdsRef.current.has(matchKey) ||
      readMatchIdSet(SETTLED_MATCHES_KEY).has(matchKey);

    if (!alreadySettled) {
      appendMatchId(SETTLED_MATCHES_KEY, settledMatchIdsRef.current, matchKey);
      if (computedPayout.grossPayout > 0) {
        commitWallet((prev) =>
          awardMatchCoins(
            prev,
            computedPayout.grossPayout,
            `${state.mode === 'online' ? 'Online' : 'Offline'} #${playerRank} (${state.multiplier}x)`
          )
        );
      }
    } else {
      settledMatchIdsRef.current.add(matchKey);
    }

    settledPayoutsRef.current[matchKey] = computedPayout;
    setSettledPayouts((prev) => ({ ...prev, [matchKey]: computedPayout }));

    const roundsPlayed = Math.max(1, state.roundHistory.length || state.totalRounds);
    const matchId = state.matchId ?? `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    recordMatchToFirestore(user, {
      matchId,
      ownerId: user?.uid ?? 'guest',
      mode: state.mode,
      roomCode: state.roomCode ?? 'OFFLINE',
      multiplier: state.multiplier,
      roundsCount: roundsPlayed,
      winnerName: winner.name,
      winnerSeat: winner.seat,
      playerSeat: mySeat,
      playerOriginalScore: me.originalTotalScore,
      playerMultipliedScore: me.multipliedTotalScore,
      entryStake: state.entryStake ?? 0,
      coinsAwarded: computedPayout.grossPayout,
      netCoins: computedPayout.netCoins,
      standings: standings.map((s) => ({
        seat: s.seat,
        name: s.name,
        isBot: s.isBot,
        originalScore: s.originalTotalScore,
        multipliedScore: s.multipliedTotalScore,
      })),
      createdAtMs: Date.now(),
    })
      .then(async () => {
        if (user) {
          const refreshed = await ensureUserProfile(user);
          if (refreshed) setProfile(refreshed.publicProfile);
        }
      })
      .catch((err) => console.error('Failed to record match:', err));
  }, [screen, offlineState, activeOnlineGame, multiplayer.roomSnapshot?.mySeat, user, commitWallet]);

  // Offline Handlers
  const handleOfflineBid = (bid: number) => {
    if (!offlineState) return;
    soundEngine.playBidClick();
    setOfflineState((prev) => (prev ? applyBid(prev, 0, bid) : prev));
  };

  const handleOfflinePlay = (cardId: string) => {
    if (!offlineState) return;
    soundEngine.playCardSnap();
    setOfflineState((prev) => (prev ? applyCardPlay(prev, 0, cardId) : prev));
  };

  const handleOfflineSendChat = useCallback(
    (rawText: string, rawEmoji?: string) => {
      let emoji: string | undefined;
      if (rawEmoji && rawEmoji.trim()) {
        const candidate = rawEmoji.trim();
        if (!isQuickEmoji(candidate)) return;
        emoji = candidate;
      }

      const text = sanitizeChatMessage(rawText ?? '', CHAT_MAX_LENGTH);
      if (!text && !emoji) return;

      const rate = offlineRateLimiterRef.current.checkAndRecord(
        'human',
        emoji && !text ? emoji : `${emoji ?? ''}:${text}`
      );
      if (!rate.allowed) {
        setOfflineChatError(rate.reason || 'Please slow down before sending again.');
        if (offlineChatErrorTimerRef.current) clearTimeout(offlineChatErrorTimerRef.current);
        offlineChatErrorTimerRef.current = setTimeout(() => setOfflineChatError(null), 3000);
        return;
      }

      setOfflineChatError(null);
      const humanMsg: TableChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        seat: 0,
        senderName: displayName,
        text: text || emoji!,
        emoji,
        timestamp: Date.now(),
      };
      setOfflineChat((prev) => [...prev.slice(-99), humanMsg]);

      // Friendly opponent reaction (emoji or short quip) for lively solo table play
      if (botChatTimerRef.current) clearTimeout(botChatTimerRef.current);
      const playersSnapshot = offlineState?.players;
      botChatTimerRef.current = setTimeout(() => {
        const botSeat = ((Math.floor(Math.random() * 3) + 1) as SeatIndex);
        const fallbackNames: Record<number, string> = {
          1: 'Rafiul Islam',
          2: 'Nadia Rahman',
          3: 'Tanvir Ahmed',
        };
        const senderName = playersSnapshot?.[botSeat]?.name ?? fallbackNames[botSeat] ?? 'Player';
        const useQuip = Math.random() < 0.35;
        const replyEmoji = QUICK_EMOJIS[Math.floor(Math.random() * QUICK_EMOJIS.length)];
        const replyText = useQuip
          ? BOT_TABLE_QUIPS[Math.floor(Math.random() * BOT_TABLE_QUIPS.length)]
          : replyEmoji;
        const replyMsg: TableChatMessage = {
          id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          seat: botSeat,
          senderName,
          text: replyText,
          emoji: useQuip ? undefined : replyEmoji,
          timestamp: Date.now(),
        };
        setOfflineChat((prev) => [...prev.slice(-99), replyMsg]);
      }, 750);
    },
    [displayName, offlineState?.players]
  );

  const handleExitToTitle = () => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    if (botChatTimerRef.current) clearTimeout(botChatTimerRef.current);
    if (screen === 'ONLINE_HUB' && multiplayer.roomSnapshot) {
      multiplayer.leaveRoom(multiplayer.roomSnapshot.roomCode);
    }
    setOfflineState(null);
    setPaused(false);
    setShowScoreboard(false);
    setScreen('TITLE');
  };

  // Render Offline Table
  if (screen === 'OFFLINE_PLAYING' && offlineState) {
    const offlineMatchKey = offlineState.matchId ?? '';
    const offlinePayout =
      settledPayouts[offlineMatchKey] ?? settledPayoutsRef.current[offlineMatchKey] ?? null;

    return (
      <div className="h-screen w-screen overflow-hidden relative">
        <GameTable
          state={offlineState}
          mySeat={0}
          coinBalance={wallet.balance}
          muted={muted}
          volume={volume}
          onToggleMute={toggleMute}
          onSetVolume={handleSetVolume}
          onStepVolume={handleStepVolume}
          onBid={handleOfflineBid}
          onPlayCard={handleOfflinePlay}
          onPause={() => setPaused(true)}
          onOpenRules={() => setShowRules(true)}
          onOpenScoreboard={() => setShowScoreboard(true)}
          chatMessages={offlineChat}
          onSendChat={handleOfflineSendChat}
          chatError={offlineChatError}
        />

        {paused && (
          <PauseModal
            canRestart
            muted={muted}
            volume={volume}
            onToggleMute={toggleMute}
            onSetVolume={handleSetVolume}
            onStepVolume={handleStepVolume}
            onResume={() => setPaused(false)}
            onRestart={() => startOfflineMatch()}
            onExit={handleExitToTitle}
          />
        )}

        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
        {showScoreboard && (
          <ScoreboardModal
            state={offlineState}
            mySeat={0}
            onClose={() => setShowScoreboard(false)}
          />
        )}

        {(offlineState.phase === 'ROUND_SUMMARY' || offlineState.phase === 'MATCH_OVER') && (
          <RoundOrMatchModal
            state={offlineState}
            mySeat={0}
            isHost
            payoutSummary={offlinePayout}
            coinBalance={wallet.balance}
            canRefill={canClaimFreeRefill(wallet, offlineEntryStake)}
            onClaimRefill={() => handleClaimFreeRefill(offlineEntryStake)}
            onNextRound={() => {
              soundEngine.playShuffleDeal();
              setOfflineState((prev) => (prev ? startNextRound(prev) : prev));
            }}
            onPlayAgain={() =>
              startOfflineMatch(
                offlineMultiplier,
                offlineRounds,
                offlineTargetPoints,
                canAffordStake(walletRef.current, offlineEntryStake) ? offlineEntryStake : 0
              )
            }
            onExit={handleExitToTitle}
          />
        )}
      </div>
    );
  }

  // Render Online Mode (Hub -> Lobby -> Live Table)
  if (screen === 'ONLINE_HUB') {
    const snap = multiplayer.roomSnapshot;

    if (snap && snap.gameState) {
      const mySeat = snap.mySeat ?? 0;
      const handCounts: [number, number, number, number] = [
        snap.gameState.players[0].handCount,
        snap.gameState.players[1].handCount,
        snap.gameState.players[2].handCount,
        snap.gameState.players[3].handCount,
      ];
      const normalizedState = snap.gameState as unknown as GameState;
      const onlineMatchKey = normalizedState.matchId ?? '';
      const onlinePayout =
        settledPayouts[onlineMatchKey] ?? settledPayoutsRef.current[onlineMatchKey] ?? null;

      return (
        <div className="h-screen w-screen overflow-hidden relative">
          {multiplayer.reconnectedNotice && (
            <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-emerald-500 text-[#051a10] text-xs font-semibold shadow-lg">
              Reconnected to Seat {mySeat + 1} in Room {snap.roomCode}
            </div>
          )}

          <GameTable
            state={normalizedState}
            mySeat={mySeat}
            handCounts={handCounts}
            coinBalance={wallet.balance}
            muted={muted}
            volume={volume}
            onToggleMute={toggleMute}
            onSetVolume={handleSetVolume}
            onStepVolume={handleStepVolume}
            onBid={(bid) => {
              soundEngine.playBidClick();
              multiplayer.submitBid(snap.roomCode, bid);
            }}
            onPlayCard={(cardId) => {
              soundEngine.playCardSnap();
              multiplayer.submitPlayCard(snap.roomCode, cardId);
            }}
            onPause={() => setPaused(true)}
            onOpenRules={() => setShowRules(true)}
            onOpenScoreboard={() => setShowScoreboard(true)}
            chatMessages={snap.chat}
            onSendChat={(text, emoji) => multiplayer.sendChat(snap.roomCode, text, emoji)}
            chatError={multiplayer.chatError}
            connectionStatus={multiplayer.status}
          />

          {paused && (
            <PauseModal
              canRestart={false}
              muted={muted}
              volume={volume}
              onToggleMute={toggleMute}
              onSetVolume={handleSetVolume}
              onStepVolume={handleStepVolume}
              onResume={() => setPaused(false)}
              onExit={handleExitToTitle}
            />
          )}

          {showRules && <RulesModal onClose={() => setShowRules(false)} />}
          {showScoreboard && (
            <ScoreboardModal
              state={normalizedState}
              mySeat={mySeat}
              onClose={() => setShowScoreboard(false)}
            />
          )}

          {(normalizedState.phase === 'ROUND_SUMMARY' || normalizedState.phase === 'MATCH_OVER') && (
            <RoundOrMatchModal
              state={normalizedState}
              mySeat={mySeat}
              isHost={snap.hostUid === multiplayer.myUid}
              payoutSummary={onlinePayout}
              coinBalance={wallet.balance}
              canRefill={canClaimFreeRefill(wallet, normalizedState.entryStake ?? 0)}
              onClaimRefill={() => handleClaimFreeRefill(normalizedState.entryStake ?? 0)}
              onNextRound={() => multiplayer.advanceRound(snap.roomCode)}
              onPlayAgain={() => {
                multiplayer.leaveRoom(snap.roomCode);
              }}
              onExit={handleExitToTitle}
            />
          )}
        </div>
      );
    }

    if (snap) {
      return (
        <div className="h-screen w-screen overflow-y-auto">
          <RoomLobby
            snapshot={snap}
            myUid={multiplayer.myUid}
            wallet={wallet}
            onClaimFreeRefill={handleClaimFreeRefill}
            onUpdateSettings={(opts) => multiplayer.updateRoomSettings(snap.roomCode, opts)}
            onStartMatch={() => multiplayer.startRoomMatch(snap.roomCode)}
            onLeave={() => multiplayer.leaveRoom(snap.roomCode)}
            onSendChat={(text, emoji) => multiplayer.sendChat(snap.roomCode, text, emoji)}
            chatError={multiplayer.chatError}
          />
        </div>
      );
    }

    return (
      <div className="h-screen w-screen overflow-y-auto">
        <OnlineHub
          user={user}
          displayName={displayName}
          wallet={wallet}
          onClaimDailyBonus={handleClaimDailyBonus}
          onClaimFreeRefill={handleClaimFreeRefill}
          status={multiplayer.status}
          publicRooms={multiplayer.publicRooms}
          error={multiplayer.error}
          onClearError={multiplayer.clearError}
          onSignIn={handleSignIn}
          onCreateRoom={multiplayer.createRoom}
          onJoinRoom={multiplayer.joinRoom}
          onMatchmake={multiplayer.matchmake}
          onRefreshRooms={multiplayer.refreshRooms}
          onBack={() => setScreen('TITLE')}
        />
      </div>
    );
  }

  // TITLE SCREEN (Full-viewport Game Shell with negative-space composition)
  const dailyStatus = getDailyBonusStatus(wallet);
  const refillReady = canClaimFreeRefill(wallet, offlineEntryStake);
  const affordableOffline = canAffordStake(wallet, offlineEntryStake);
  const projectedPrizes = getProjectedPrizes(offlineEntryStake, offlineMultiplier);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#04160d] text-[#f5f3ec] flex flex-col justify-between">
      {/* Generated atmospheric parlor key-art backdrop */}
      <img
        src="/src/assets/images/title_bg_parlor_1796912304096.jpg"
        alt=""
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-right pointer-events-none select-none opacity-85"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(4,22,13,0.97) 0%, rgba(4,22,13,0.90) 42%, rgba(4,22,13,0.45) 75%, rgba(4,22,13,0.28) 100%)',
        }}
      />

      {/* Minimal Top Utility Row (Profile/Leaderboard, Coin Wallet, Bonus/Refill, Rules, Mute) */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-5 sm:px-10 pt-5">
        <button
          type="button"
          onClick={() => setStatsTab('profile')}
          className="text-xs sm:text-sm font-medium text-emerald-100/85 hover:text-amber-200 transition-colors flex items-center gap-2"
        >
          <Trophy className="w-4 h-4 text-amber-300" />
          <span>{user ? `${displayName} · Leaderboard` : 'Profile & Leaderboard'}</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setStatsTab('leaderboard')}
            data-coin-balance="true"
            aria-label={`Coin balance ${formatCoins(wallet.balance)}`}
            className="h-9 px-3 rounded-xl bg-amber-400/15 border border-amber-400/35 text-xs font-mono-tabular font-bold text-amber-200 hover:bg-amber-400/25 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Coins className="w-4 h-4 text-amber-300" />
            <span>{formatCoins(wallet.balance)}</span>
          </button>

          {dailyStatus.available && (
            <button
              type="button"
              onClick={handleClaimDailyBonus}
              className="h-9 px-3 rounded-xl bg-amber-400 text-[#082015] hover:bg-amber-300 text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-md"
            >
              <Gift className="w-3.5 h-3.5" />
              <span>Daily +{formatCoins(DAILY_BONUS_AMOUNT)}</span>
            </button>
          )}

          {!dailyStatus.available && refillReady && (
            <button
              type="button"
              onClick={() => handleClaimFreeRefill(offlineEntryStake)}
              className="h-9 px-3 rounded-xl bg-emerald-500 text-[#051a10] hover:bg-emerald-400 text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-md"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>Free Refill +{formatCoins(FREE_REFILL_AMOUNT)}</span>
            </button>
          )}

          {!user && (
            <button
              type="button"
              onClick={handleSignIn}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5 text-amber-300" />
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRules(true)}
            aria-label="Rules and scoring"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <HeaderVolumeControl
            muted={muted}
            volume={volume}
            onToggleMute={toggleMute}
            onSetVolume={handleSetVolume}
            onStepVolume={handleStepVolume}
            variant="title"
          />
        </div>
      </div>

      {coinNotice && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-amber-400 text-[#082015] text-xs font-bold shadow-xl"
        >
          {coinNotice}
        </div>
      )}

      {/* Left-Third Focal Title Lockup & Menu */}
      <main className="relative z-10 flex-1 flex items-center px-5 sm:px-10 py-6">
        <div className="w-full max-w-md space-y-6">
          {/* Bespoke inline SVG Crest + Responsive Display Lockup */}
          <div className="flex items-center gap-4">
            <svg
              viewBox="0 0 68 76"
              className="w-16 h-[72px] shrink-0"
              role="img"
              aria-label="Royal Call Bridge emblem"
            >
              <rect x="2" y="2" width="64" height="72" rx="11" fill="#093420" stroke="#e5c158" strokeWidth="2.2" />
              <rect x="7" y="7" width="54" height="62" rx="7" fill="none" stroke="#e5c158" strokeOpacity="0.3" strokeWidth="1" />
              <path
                d="M34 16C25 28 14 35 14 46c0 7 5.4 12 12 12 3.1 0 5.8-1.3 8-3.4 2.2 2.1 4.9 3.4 8 3.4 6.6 0 12-5 12-12 0-11-11-18-20-30zm-2.2 42c-.5 3.6-2.2 6.6-5.8 8.8h16c-3.6-2.2-5.3-5.2-5.8-8.8h-4.4z"
                fill="#e5c158"
              />
            </svg>
            <div className="min-w-0">
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#f8f5ec] leading-tight tracking-tight">
                Royal Call Bridge
              </h1>
              <p className="text-xs sm:text-sm font-medium text-[#c9dfd2] mt-1">
                4-Player Trick-Taking · Spades Always Trump
              </p>
            </div>
          </div>

          {/* Offline Table Setup */}
          <div className="space-y-4 rounded-2xl bg-[#072115]/90 border border-amber-400/20 p-5 shadow-2xl">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-medium text-emerald-100/75 mb-2">
                  Score Multiplier
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {MULTIPLIERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOfflineMultiplier(m)}
                      className={`py-2 rounded-lg font-mono-tabular text-xs font-bold transition-colors ${
                        offlineMultiplier === m
                          ? 'bg-amber-400 text-[#082015]'
                          : 'bg-black/35 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {m}x
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-emerald-100/75 mb-2">
                  Match Rounds
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[3, 5, 7].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setOfflineRounds(r)}
                      className={`py-2 rounded-lg font-mono-tabular text-xs font-bold transition-colors ${
                        offlineRounds === r
                          ? 'bg-emerald-500 text-[#051a10]'
                          : 'bg-black/35 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-emerald-100/75 mb-2">
                <span>Target Points Goal</span>
                <span className="text-[11px] text-emerald-100/55">
                  {offlineTargetPoints ? `First to ${offlineTargetPoints} pts or ${offlineRounds} rounds` : `${offlineRounds} rounds only`}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Target points goal">
                <button
                  type="button"
                  onClick={() => setOfflineTargetPoints(null)}
                  className={`py-2 px-1 rounded-lg text-[11px] font-bold transition-colors ${
                    offlineTargetPoints === null
                      ? 'bg-emerald-500 text-[#051a10]'
                      : 'bg-black/35 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  Rounds Only
                </button>
                {TARGET_POINT_PRESETS.map((pts) => (
                  <button
                    key={pts}
                    type="button"
                    onClick={() => setOfflineTargetPoints(pts)}
                    className={`py-2 rounded-lg font-mono-tabular text-xs font-bold transition-colors ${
                      offlineTargetPoints === pts
                        ? 'bg-amber-400 text-[#082015]'
                        : 'bg-black/35 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {pts} pts
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-emerald-100/75 mb-2">
                <span>Entry Stake</span>
                <span className="text-[11px] font-mono-tabular text-amber-200/90">
                  1st: {formatCoins(projectedPrizes.firstPlacePrize)}
                  {projectedPrizes.secondPlacePrize > 0
                    ? ` · 2nd: ${formatCoins(projectedPrizes.secondPlacePrize)}`
                    : ''}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Entry stake">
                {ENTRY_STAKE_PRESETS.map((stake) => {
                  const canPlayStake = canAffordStake(wallet, stake);
                  return (
                    <button
                      key={stake}
                      type="button"
                      onClick={() => setOfflineEntryStake(stake)}
                      className={`py-2 px-1 rounded-lg font-mono-tabular text-xs font-bold transition-colors ${
                        offlineEntryStake === stake
                          ? canPlayStake
                            ? 'bg-amber-400 text-[#082015]'
                            : 'bg-rose-400/90 text-[#082015]'
                          : canPlayStake
                          ? 'bg-black/35 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                          : 'bg-black/25 text-emerald-100/35 border border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {stake === 0 ? 'Free' : formatCoins(stake)}
                    </button>
                  );
                })}
              </div>
            </div>

            {!affordableOffline && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-100">
                <span>Need {formatCoins(offlineEntryStake)} Coins for this stake.</span>
                <div className="flex items-center gap-1.5">
                  {dailyStatus.available && (
                    <button
                      type="button"
                      onClick={handleClaimDailyBonus}
                      className="px-2.5 py-1 rounded-lg bg-amber-400 text-[#082015] font-bold hover:bg-amber-300"
                    >
                      Daily +{DAILY_BONUS_AMOUNT}
                    </button>
                  )}
                  {refillReady && (
                    <button
                      type="button"
                      onClick={() => handleClaimFreeRefill(offlineEntryStake)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500 text-[#051a10] font-bold hover:bg-emerald-400"
                    >
                      Free Refill +{FREE_REFILL_AMOUNT}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                data-start="true"
                disabled={!affordableOffline}
                onClick={() => startOfflineMatch()}
                className="w-full py-3.5 px-5 rounded-xl bg-amber-400 text-[#082015] font-bold text-sm hover:bg-amber-300 disabled:opacity-45 disabled:cursor-not-allowed transition-colors shadow-lg"
              >
                {offlineEntryStake > 0
                  ? `Play Offline · Stake ${formatCoins(offlineEntryStake)}`
                  : 'Play Offline · Free Table'}
              </button>

              <button
                type="button"
                onClick={() => setScreen('ONLINE_HUB')}
                className="w-full py-3 px-5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-50 font-semibold text-sm hover:bg-emerald-500/30 transition-colors flex items-center justify-center gap-2"
              >
                <Users className="w-4 h-4 text-amber-300" />
                Online Multiplayer
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Single flat bottom control-hint line */}
      <footer className="relative z-10 px-5 sm:px-10 pb-4 text-xs text-emerald-100/60">
        Click Card Play · Keys 1–8 Bid · H Hint · S Scores · M Mute · Esc Pause
      </footer>

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {statsTab && (
        <StatsModal
          user={user}
          profile={profile}
          wallet={wallet}
          onClaimDailyBonus={handleClaimDailyBonus}
          onClaimFreeRefill={() => handleClaimFreeRefill()}
          initialTab={statsTab}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onProfileUpdated={(name) =>
            setProfile((prev) => (prev ? { ...prev, displayName: name } : prev))
          }
          onClose={() => setStatsTab(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
