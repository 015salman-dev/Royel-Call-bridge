import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Coins,
  HelpCircle,
  Lightbulb,
  MessageSquare,
  Pause,
  Send,
  WifiOff,
  X,
} from 'lucide-react';
import { chooseBotBid, chooseBotCard } from '../game/ai';
import {
  CHAT_MAX_LENGTH,
  QUICK_EMOJIS,
  SEAT_REACTION_DURATION_MS,
  type SeatReactionItem,
  formatChatTime,
  pushSeatReaction,
  removeSeatReaction,
  type TableChatMessage,
} from '../game/chat';
import { formatCoins } from '../game/coins';
import { SUIT_SYMBOL, getCurrentWinningPlay, getLegalCards } from '../game/engine';
import { type GameState, type SeatIndex } from '../game/types';
import { soundEngine } from '../utils/sound';
import { PlayerAvatar } from './PlayerAvatar';
import { CardBack, PlayingCard, SuitIcon } from './PlayingCard';
import { HeaderVolumeControl } from './VolumeControl';

interface GameTableProps {
  state: GameState;
  mySeat: SeatIndex;
  handCounts?: [number, number, number, number];
  coinBalance?: number;
  muted: boolean;
  volume?: number;
  onToggleMute: () => void;
  onSetVolume?: (next: number) => void;
  onStepVolume?: (delta: number) => void;
  onBid: (bid: number) => void;
  onPlayCard: (cardId: string) => void;
  onPause: () => void;
  onOpenRules: () => void;
  onOpenScoreboard: () => void;
  chatMessages?: TableChatMessage[];
  onSendChat?: (text: string, emoji?: string) => void;
  chatError?: string | null;
  connectionStatus?: 'connected' | 'reconnecting' | 'disconnected';
}

export const GameTable: React.FC<GameTableProps> = ({
  state,
  mySeat,
  handCounts,
  coinBalance,
  muted,
  volume = 0.8,
  onToggleMute,
  onSetVolume,
  onStepVolume,
  onBid,
  onPlayCard,
  onPause,
  onOpenRules,
  onOpenScoreboard,
  chatMessages = [],
  onSendChat,
  chatError = null,
  connectionStatus = 'connected',
}) => {
  const [hintCardId, setHintCardId] = useState<string | null>(null);
  const [chatBarOpen, setChatBarOpen] = useState(false);
  const [feedOpen, setFeedOpen] = useState(true);
  const [chatInput, setChatInput] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);
  const [seatReactions, setSeatReactions] = useState<
    Partial<Record<SeatIndex, SeatReactionItem[]>>
  >({});

  const lastChatCountRef = useRef(chatMessages.length);
  const seenMsgIdsRef = useRef<Set<string>>(new Set(chatMessages.map((m) => m.id)));
  const reactionTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const mobileChatScrollRef = useRef<HTMLDivElement>(null);
  const desktopChatScrollRef = useRef<HTMLDivElement>(null);

  // Relative seat rotation so mySeat is always bottom
  const bottomSeat = mySeat;
  const leftSeat = ((mySeat + 1) % 4) as SeatIndex;
  const topSeat = ((mySeat + 2) % 4) as SeatIndex;
  const rightSeat = ((mySeat + 3) % 4) as SeatIndex;

  const myPlayer = state.players[bottomSeat];
  const isMyBidTurn = state.phase === 'BIDDING' && state.turnSeat === bottomSeat;
  const isMyPlayTurn = state.phase === 'PLAYING' && state.turnSeat === bottomSeat;

  const legalCards = useMemo(() => {
    if (!isMyPlayTurn) return [];
    return getLegalCards(myPlayer.hand, state.currentTrick);
  }, [isMyPlayTurn, myPlayer.hand, state.currentTrick]);

  const legalIds = useMemo(() => new Set(legalCards.map((c) => c.id)), [legalCards]);

  const suggestedBid = useMemo(() => {
    if (!isMyBidTurn || myPlayer.hand.length === 0) return null;
    return chooseBotBid(myPlayer.hand);
  }, [isMyBidTurn, myPlayer.hand]);

  // Clear hint whenever turn changes
  useEffect(() => {
    setHintCardId(null);
  }, [state.turnSeat, state.phase, state.trickNumber]);

  // Cleanup seat reaction timers on unmount
  useEffect(() => {
    const timers = reactionTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Track unread chat messages, auto-scroll feeds, and pop floating seat reactions
  useEffect(() => {
    const newMsgs = chatMessages.filter((m) => !seenMsgIdsRef.current.has(m.id));
    if (newMsgs.length > 0) {
      newMsgs.forEach((m) => seenMsgIdsRef.current.add(m.id));

      const nonSystem = newMsgs.filter((m) => !m.system);
      if (nonSystem.length > 0) {
        const latest = nonSystem[nonSystem.length - 1];
        soundEngine.playChatBubble(latest.seat === mySeat);
        if (!chatBarOpen || !feedOpen) {
          setUnreadChat((c) => c + nonSystem.length);
        }
      }

      for (const m of nonSystem) {
        if (m.seat !== null) {
          const seat = m.seat;
          const item: SeatReactionItem = { id: m.id, text: m.text, emoji: m.emoji };
          setSeatReactions((prev) => ({
            ...prev,
            [seat]: pushSeatReaction(prev[seat], item),
          }));

          const timer = setTimeout(() => {
            reactionTimersRef.current.delete(m.id);
            setSeatReactions((prev) => {
              const updated = removeSeatReaction(prev[seat], m.id);
              if (updated === prev[seat]) return prev;
              const next = { ...prev };
              if (updated) {
                next[seat] = updated;
              } else {
                delete next[seat];
              }
              return next;
            });
          }, SEAT_REACTION_DURATION_MS + 60);
          reactionTimersRef.current.set(m.id, timer);
        }
      }
    }

    lastChatCountRef.current = chatMessages.length;

    if (mobileChatScrollRef.current) {
      mobileChatScrollRef.current.scrollTop = mobileChatScrollRef.current.scrollHeight;
    }
    if (desktopChatScrollRef.current) {
      desktopChatScrollRef.current.scrollTop = desktopChatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatBarOpen, feedOpen, mySeat]);

  useEffect(() => {
    if (chatBarOpen && feedOpen) {
      setUnreadChat(0);
      if (mobileChatScrollRef.current) {
        mobileChatScrollRef.current.scrollTop = mobileChatScrollRef.current.scrollHeight;
      }
      if (desktopChatScrollRef.current) {
        desktopChatScrollRef.current.scrollTop = desktopChatScrollRef.current.scrollHeight;
      }
    }
  }, [chatBarOpen, feedOpen]);

  const triggerHint = () => {
    if (!isMyPlayTurn || legalCards.length === 0) return;
    const rec = chooseBotCard(state, bottomSeat);
    setHintCardId(rec.id);
  };

  // Keyboard shortcuts: 1-8 for bidding, H for hint, S for scores
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (isMyBidTurn && e.key >= '1' && e.key <= '8') {
        e.preventDefault();
        onBid(Number(e.key));
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        triggerHint();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        onOpenScoreboard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const winningTrickPlay = useMemo(() => {
    return getCurrentWinningPlay(state.currentTrick);
  }, [state.currentTrick]);

  const getCardCount = (seat: SeatIndex): number => {
    if (handCounts) return handCounts[seat];
    return state.players[seat].hand.length;
  };

  const renderFloatingReaction = (
    seat: SeatIndex,
    posClass: string,
    stackClass = 'flex-col items-center gap-1'
  ) => {
    const reactions = seatReactions[seat];
    if (!reactions || reactions.length === 0) return null;

    return (
      <div
        role="status"
        aria-live="polite"
        className={`absolute ${posClass} z-30 pointer-events-none flex ${stackClass}`}
      >
        {reactions.map((reaction) => {
          const isEmojiOnly = Boolean(reaction.emoji && reaction.text === reaction.emoji);
          return (
            <div
              key={reaction.id}
              className={`animate-reaction-pop rounded-xl border border-amber-400/55 bg-[#051d12]/95 shadow-xl ${
                isEmojiOnly
                  ? 'px-2 py-0.5 text-lg sm:text-xl leading-none'
                  : 'px-2 py-1 text-[11px] sm:text-xs font-medium text-amber-100 max-w-[125px] sm:max-w-[165px] truncate'
              }`}
            >
              {reaction.emoji && !isEmojiOnly && (
                <span className="mr-1">{reaction.emoji}</span>
              )}
              <span>{reaction.text}</span>
            </div>
          );
        })}
      </div>
    );
  };

  const renderOpponentSeat = (
    seat: SeatIndex,
    position: 'top' | 'left' | 'right'
  ) => {
    const p = state.players[seat];
    const isTurn =
      (state.phase === 'BIDDING' || state.phase === 'PLAYING') && state.turnSeat === seat;
    const count = getCardCount(seat);
    const visibleBacks = Math.min(count, position === 'top' ? 7 : 5);

    const reactionPos =
      position === 'top'
        ? 'top-full mt-1 left-1/2 -translate-x-1/2'
        : position === 'left'
          ? 'bottom-full mb-1 left-0 sm:left-1/2 sm:-translate-x-1/2'
          : 'bottom-full mb-1 right-0 sm:left-1/2 sm:-translate-x-1/2';

    const reactionStack =
      position === 'top'
        ? 'flex-row items-center justify-center gap-1 whitespace-nowrap'
        : position === 'left'
          ? 'flex-col items-start sm:items-center gap-1'
          : 'flex-col items-end sm:items-center gap-1';

    return (
      <div
        className={`relative flex flex-col items-center gap-1.5 select-none ${
          position === 'left'
            ? 'items-start sm:items-center'
            : position === 'right'
              ? 'items-end sm:items-center'
              : 'items-center'
        }`}
      >
        {renderFloatingReaction(seat, reactionPos, reactionStack)}

        <div
          className={`px-2 py-1 sm:px-3 sm:py-1.5 rounded-xl border transition-colors shadow-lg ${
            isTurn
              ? 'border-amber-400 ring-2 ring-amber-400/55 bg-[#0d3320]/95 shadow-[0_0_20px_rgba(251,191,36,0.28)]'
              : 'border-white/15 bg-[#071f14]/90'
          }`}
        >
          {isTurn && (
            <div className="flex items-center gap-1 text-[9px] sm:text-[10px] font-mono-tabular font-bold uppercase tracking-wider text-amber-300 mb-0.5">
              <span
                className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0"
                aria-hidden="true"
              />
              <span>
                {state.phase === 'BIDDING'
                  ? 'Bidding'
                  : state.currentTrick.length === 0
                    ? 'Leading'
                    : 'Playing'}
              </span>
            </div>
          )}
          <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-sm font-semibold text-white whitespace-nowrap">
            <PlayerAvatar name={p.name} avatar={p.avatar} size="xs" />
            <span className="max-w-[74px] sm:max-w-[115px] truncate">{p.name}</span>
            {p.level !== undefined && (
              <span
                title={p.winRate ? `Level ${p.level} · Win Rate ${p.winRate}` : `Level ${p.level}`}
                className="hidden sm:inline text-[10px] font-mono-tabular font-semibold text-emerald-200/75 bg-white/10 px-1 rounded leading-tight"
              >
                Lv.{p.level}
              </span>
            )}
            {!p.connected && !p.isBot && (
              <WifiOff className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-rose-400 shrink-0" aria-label="Disconnected" />
            )}
            {state.dealerSeat === seat && (
              <span
                title="Dealer"
                aria-label="Dealer"
                className="text-[10px] font-mono-tabular font-bold bg-amber-400/20 text-amber-300 border border-amber-400/60 px-1 rounded leading-tight"
              >
                D
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 sm:gap-3 text-[10px] sm:text-[11px] font-mono-tabular text-emerald-100/75 mt-0.5 whitespace-nowrap">
            <span>
              {p.tricksWon}/{p.bid ?? '—'}
            </span>
            <span className="text-amber-300">
              {p.multipliedTotalScore.toFixed(1)}
              {state.targetPoints !== null && (
                <span className="text-emerald-100/55">/{state.targetPoints}</span>
              )}
            </span>
          </div>
          {state.targetPoints !== null && state.targetPoints > 0 && (
            <div
              className="w-full h-1 rounded-full bg-white/10 overflow-hidden mt-1"
              aria-hidden="true"
            >
              <div
                className={`h-full transition-all duration-300 ${
                  p.multipliedTotalScore >= state.targetPoints * 0.75
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, (p.multipliedTotalScore / state.targetPoints) * 100)
                  )}%`,
                }}
              />
            </div>
          )}
        </div>

        {/* Mini card backs */}
        {count > 0 && (
          <div className="hidden sm:flex items-center justify-center -space-x-4 pt-0.5">
            {Array.from({ length: visibleBacks }).map((_, idx) => (
              <CardBack key={idx} size="xs" />
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderTrickCard = (seat: SeatIndex, slotClass: string) => {
    const play = state.currentTrick.find((t) => t.seat === seat);
    if (!play) return null;
    const isWinning = winningTrickPlay?.seat === seat;

    return (
      <div className={`absolute ${slotClass} animate-trick-pop`}>
        <div
          className={`rounded-xl transition-transform ${
            state.phase === 'TRICK_COMPLETE' && isWinning
              ? 'ring-2 ring-amber-400 scale-105 shadow-[0_0_24px_rgba(251,191,36,0.45)]'
              : ''
          }`}
        >
          <PlayingCard card={play.card} size="md" />
        </div>
      </div>
    );
  };

  const turnRuleCue = useMemo(() => {
    if (isMyBidTurn) {
      return `Your Turn to Bid (1–8) · Suggested: ${suggestedBid}`;
    }
    if (isMyPlayTurn) {
      if (state.currentTrick.length === 0) {
        return 'Your Turn · Lead any card';
      }
      const ledSuit = state.currentTrick[0].card.suit;
      return `Your Turn · Led ${SUIT_SYMBOL[ledSuit]} (${ledSuit}) · Follow & beat if able`;
    }
    if (state.phase === 'TRICK_COMPLETE' && state.lastCompletedTrick) {
      const winner = state.players[state.lastCompletedTrick.winnerSeat];
      return `${winner.name} wins the trick`;
    }
    const activePlayer = state.players[state.turnSeat];
    if (state.phase === 'BIDDING') {
      return `${activePlayer.name} is bidding…`;
    }
    if (state.phase === 'PLAYING' && state.currentTrick.length === 0) {
      return `${activePlayer.name} leads Trick ${state.trickNumber}…`;
    }
    return `${activePlayer.name} is playing…`;
  }, [isMyBidTurn, isMyPlayTurn, suggestedBid, state]);

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendChat || !chatInput.trim()) return;
    onSendChat(chatInput);
    setChatInput('');
  };

  const handleQuickEmoji = (emoji: string) => {
    if (!onSendChat) return;
    onSendChat('', emoji);
  };

  const renderChatFeedItems = () => {
    if (chatMessages.length === 0) {
      return (
        <div className="text-emerald-200/60 text-center py-4">
          No messages yet. Tap an emoji or send a short note.
        </div>
      );
    }

    return chatMessages.map((m) => (
      <div
        key={m.id}
        className={
          m.system
            ? 'text-emerald-200/65 italic px-1'
            : 'bg-black/30 rounded-lg px-2.5 py-1.5 border border-white/5'
        }
      >
        {m.system ? (
          <div className="flex items-baseline justify-between gap-2">
            <span>{m.text}</span>
            <span className="text-[10px] font-mono-tabular text-emerald-200/45 shrink-0">
              {formatChatTime(m.timestamp)}
            </span>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="font-semibold text-amber-300 truncate">{m.senderName}</span>
              <span className="text-[10px] font-mono-tabular text-emerald-100/50 shrink-0">
                {formatChatTime(m.timestamp)}
              </span>
            </div>
            <div className="text-emerald-50/95 break-words">
              {m.emoji && m.text === m.emoji ? (
                <span className="text-lg leading-none">{m.emoji}</span>
              ) : (
                <span>{m.text}</span>
              )}
            </div>
          </div>
        )}
      </div>
    ));
  };

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col bg-[#062416]">
      {/* Green felt card table background */}
      <img
        src="/src/assets/images/game_card_table_felt_1796912303605.jpg"
        alt=""
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none select-none"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(16, 85, 52, 0.35) 0%, rgba(4, 24, 15, 0.85) 85%)',
        }}
      />

      {/* Reconnect Banner (Online Mode) */}
      {state.mode === 'online' && connectionStatus !== 'connected' && (
        <div className="relative z-30 bg-amber-500 text-[#082015] text-xs font-semibold text-center py-1.5 px-4">
          {connectionStatus === 'reconnecting'
            ? 'Connection interrupted — reconnecting to your seat…'
            : 'Disconnected from table server — attempting reconnect…'}
        </div>
      )}

      {/* Top Perimeter HUD Strip */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-3 sm:px-6 py-2 bg-[#051a10]/90 border-b border-white/10 shrink-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-sm text-emerald-50/90 min-w-0">
          <span className="font-display font-bold text-amber-200 whitespace-nowrap">
            Royal Call Bridge
          </span>
          <span className="text-white/30 hidden sm:inline" aria-hidden="true">·</span>
          <span className="font-mono-tabular whitespace-nowrap">
            <span className="sm:hidden">R{state.currentRound}/{state.totalRounds}</span>
            <span className="hidden sm:inline">Round {state.currentRound}/{state.totalRounds}</span>
          </span>
          <span className="text-white/30" aria-hidden="true">·</span>
          <span className="font-mono-tabular whitespace-nowrap">
            <span className="sm:hidden">T{state.trickNumber}/13</span>
            <span className="hidden sm:inline">Trick {state.trickNumber}/13</span>
          </span>
          <span className="text-white/30" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold text-amber-300 whitespace-nowrap">
            <span className="sm:hidden">{state.multiplier}x</span>
            <span className="hidden sm:inline">{state.multiplier}x Multiplier</span>
          </span>
          {state.targetPoints !== null ? (
            <>
              <span className="text-white/30" aria-hidden="true">·</span>
              <span className="font-mono-tabular font-semibold text-emerald-300 whitespace-nowrap">
                <span className="sm:hidden">Goal {state.targetPoints}</span>
                <span className="hidden sm:inline">Target {state.targetPoints} pts</span>
              </span>
            </>
          ) : (
            <>
              <span className="text-white/30 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline text-emerald-100/65 whitespace-nowrap">
                Rounds Only
              </span>
            </>
          )}
          {state.entryStake > 0 && (
            <>
              <span className="text-white/30 hidden md:inline" aria-hidden="true">·</span>
              <span className="hidden md:inline font-mono-tabular text-amber-200 whitespace-nowrap">
                Stake {formatCoins(state.entryStake)}
              </span>
            </>
          )}
          <span className="text-white/30 hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap">
            Trump <SuitIcon suit="spades" className="w-3.5 h-3.5 text-amber-300 inline" />
          </span>
          {state.roomCode && (
            <>
              <span className="text-white/30 hidden lg:inline" aria-hidden="true">·</span>
              <span className="hidden lg:inline font-mono-tabular text-emerald-200">
                Room {state.roomCode}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {coinBalance !== undefined && (
            <div
              className="h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg bg-amber-400/15 border border-amber-400/35 text-[11px] sm:text-xs font-mono-tabular font-bold text-amber-300 flex items-center gap-1 whitespace-nowrap"
              aria-label={`Live coin balance: ${formatCoins(coinBalance)} coins`}
              title="Coin Balance"
            >
              <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{formatCoins(coinBalance)}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenScoreboard}
            aria-label="Open live scorecard"
            title="Scorecard [S]"
            className="h-8 sm:h-9 px-2 sm:px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <BarChart3 className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Scores</span>
          </button>

          {isMyPlayTurn && (
            <button
              type="button"
              onClick={triggerHint}
              aria-label="Show move hint"
              title="Hint [H]"
              className="h-8 sm:h-9 px-2 sm:px-3 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-xs font-medium text-amber-200 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Lightbulb className="w-4 h-4" />
              <span className="hidden sm:inline">Hint</span>
            </button>
          )}

          {onSendChat && (
            <button
              type="button"
              onClick={() => setChatBarOpen((v) => !v)}
              aria-expanded={chatBarOpen}
              aria-label="Toggle chat and emoji bar"
              title="Chat & Emojis"
              className={`relative h-8 sm:h-9 px-2 sm:px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                chatBarOpen
                  ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-100'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              }`}
            >
              <MessageSquare className="w-4 h-4 text-emerald-300" />
              <span className="hidden md:inline">Chat</span>
              {unreadChat > 0 && (
                <span className="font-mono-tabular text-[11px] font-bold text-amber-300">
                  {unreadChat}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="View rules and scoring"
            title="Rules"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/10 hover:bg-white/15 text-white transition-colors flex items-center justify-center"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <HeaderVolumeControl
            muted={muted}
            volume={volume}
            onToggleMute={onToggleMute}
            onSetVolume={onSetVolume ?? ((v) => soundEngine.setVolume(v))}
            onStepVolume={onStepVolume ?? ((d) => soundEngine.stepVolume(d))}
            variant="table"
          />

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause match"
            title="Pause [Esc]"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/10 hover:bg-white/15 text-white transition-colors flex items-center justify-center"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Collapsible Live Chat & Quick-Send Emoji Bar (in-flow so it never blocks table, bids, or score controls) */}
      {chatBarOpen && onSendChat && (
        <section
          aria-label="Live chat and emoji exchange"
          className="relative z-20 shrink-0 bg-[#051c11]/95 border-b border-amber-400/25 px-3 sm:px-6 py-2 space-y-2 shadow-lg"
        >
          {/* Row 1: One-tap Quick Emoji Picker + Feed Toggle + Desktop Inline Input */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
            <div
              className="flex items-center gap-1 overflow-x-auto no-scrollbar"
              role="group"
              aria-label="Quick emoji reactions"
            >
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleQuickEmoji(emoji)}
                  aria-label={`Send ${emoji} reaction`}
                  className="min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl bg-white/10 hover:bg-amber-400/20 active:scale-95 border border-white/10 hover:border-amber-400/40 text-lg leading-none flex items-center justify-center transition-transform shrink-0"
                >
                  {emoji}
                </button>
              ))}
            </div>

            {/* Desktop inline short message input */}
            <form
              onSubmit={handleChatSubmit}
              className="hidden sm:flex items-center gap-2 flex-1 max-w-md"
            >
              <div className="relative flex-1">
                <input
                  type="text"
                  maxLength={CHAT_MAX_LENGTH}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Send short message…"
                  aria-label="Table chat message"
                  className="w-full pl-3 pr-12 py-2 rounded-xl bg-black/35 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono-tabular text-emerald-100/50 pointer-events-none">
                  {chatInput.length}/{CHAT_MAX_LENGTH}
                </span>
              </div>
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="Send message"
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-400 disabled:opacity-45 text-[#082015] hover:bg-amber-300 transition-colors flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setFeedOpen((v) => !v)}
                aria-expanded={feedOpen}
                aria-label={feedOpen ? 'Collapse chat feed' : 'Expand chat feed'}
                className="h-9 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-medium text-emerald-100 flex items-center gap-1 whitespace-nowrap"
              >
                <span>Feed</span>
                {feedOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setChatBarOpen(false)}
                aria-label="Collapse chat and emoji bar"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-emerald-100/80 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {chatError && (
            <div
              role="alert"
              className="text-[11px] font-medium text-amber-200 bg-rose-500/20 border border-rose-400/35 rounded-lg px-2.5 py-1"
            >
              {chatError}
            </div>
          )}

          {/* Mobile Collapsible Feed + Mobile Message Input */}
          {feedOpen && (
            <div
              ref={mobileChatScrollRef}
              className="sm:hidden max-h-[104px] overflow-y-auto space-y-1.5 text-xs pr-1"
            >
              {renderChatFeedItems()}
            </div>
          )}

          <form onSubmit={handleChatSubmit} className="flex sm:hidden items-center gap-1.5">
            <div className="relative flex-1">
              <input
                type="text"
                maxLength={CHAT_MAX_LENGTH}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Say hello…"
                aria-label="Mobile chat message"
                className="w-full pl-3 pr-12 py-2 rounded-xl bg-black/35 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono-tabular text-emerald-100/50 pointer-events-none">
                {chatInput.length}/{CHAT_MAX_LENGTH}
              </span>
            </div>
            <button
              type="submit"
              disabled={!chatInput.trim()}
              aria-label="Send mobile message"
              className="min-w-[44px] min-h-[38px] px-3 rounded-xl bg-amber-400 disabled:opacity-45 text-[#082015] hover:bg-amber-300 transition-colors flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}

      {/* Main Playfield + Desktop Side Chat Feed (non-overlapping flex layout) */}
      <div className="relative z-10 flex-1 flex min-h-0">
      <main className="relative flex-1 flex flex-col justify-between px-3 sm:px-6 py-2 sm:py-3 min-h-0 min-w-0">
        {/* Top Opponent (North) */}
        <div className="flex justify-center">
          {renderOpponentSeat(topSeat, 'top')}
        </div>

        {/* Middle Row: West Opponent + Center Trick Oval + East Opponent */}
        <div className="flex-1 flex items-center justify-between gap-1 sm:gap-2 my-1 min-h-0">
          <div className="w-[88px] sm:w-36 flex justify-start sm:justify-center shrink-0">
            {renderOpponentSeat(leftSeat, 'left')}
          </div>

          {/* Center Trick Oval */}
          <div className="relative flex-1 max-w-md h-[168px] sm:h-[260px] mx-auto flex items-center justify-center">
            <div
              className="absolute inset-1 sm:inset-3 rounded-full border border-amber-300/20 bg-[#08301d]/45 shadow-inner pointer-events-none"
              aria-hidden="true"
            />
            <div className="relative w-[154px] h-[154px] sm:w-[280px] sm:h-[246px]">
              {renderTrickCard(topSeat, 'top-0 left-1/2 -translate-x-1/2')}
              {renderTrickCard(leftSeat, 'left-0 top-1/2 -translate-y-1/2')}
              {renderTrickCard(rightSeat, 'right-0 top-1/2 -translate-y-1/2')}
              {renderTrickCard(bottomSeat, 'bottom-0 left-1/2 -translate-x-1/2')}

              {state.currentTrick.length === 0 && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                  <SuitIcon suit="spades" className="w-5 h-5 sm:w-7 sm:h-7 text-amber-300/35 mb-1" />
                  <span className="text-[11px] sm:text-xs font-medium text-emerald-100/55">
                    {turnRuleCue}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="w-[88px] sm:w-36 flex justify-end sm:justify-center shrink-0">
            {renderOpponentSeat(rightSeat, 'right')}
          </div>
        </div>

        {/* Turn Status Cue & Bidding Bar */}
        <div className="flex flex-col items-center gap-2 mb-1.5">
          {state.currentTrick.length > 0 && (
            <div className="text-xs font-medium text-emerald-100/85 bg-[#061c11]/85 border border-white/10 px-3.5 py-1 rounded-lg">
              {turnRuleCue}
            </div>
          )}

          {isMyBidTurn && (
            <div
              className="w-full max-w-lg rounded-2xl bg-[#072115]/95 border border-amber-400/45 px-3.5 sm:px-4 py-2.5 sm:py-3 shadow-2xl"
              role="region"
              aria-label="Select your bid"
            >
              <div className="flex items-center justify-between text-xs mb-1.5 sm:mb-2">
                <span className="font-semibold text-amber-200">
                  Declare Your Bid (Tricks to Win)
                </span>
                {suggestedBid && (
                  <span className="text-emerald-200/80 font-mono-tabular">
                    Suggested: {suggestedBid}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-8 gap-1.5 sm:gap-2">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => onBid(num)}
                    aria-label={`Bid ${num} tricks`}
                    className={`min-h-[44px] rounded-xl font-mono-tabular font-bold text-base transition-transform active:scale-95 ${
                      suggestedBid === num
                        ? 'bg-amber-400 text-[#082015] hover:bg-amber-300'
                        : 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Player (South - You) Nameplate & Card Hand */}
        <div className="relative flex flex-col items-center gap-1.5 sm:gap-2 pb-1">
          {/* Player Hand */}
          <div
            className="w-full flex items-end justify-center py-1 sm:py-2 px-1 sm:px-2"
            role="group"
            aria-label="Your playing cards"
          >
            <div className="flex items-end justify-center -space-x-[23px] sm:-space-x-6 md:-space-x-5 pt-2">
              {myPlayer.hand.map((card) => {
                const playable = isMyPlayTurn && legalIds.has(card.id);
                const dimmed = isMyPlayTurn && !legalIds.has(card.id);
                return (
                  <PlayingCard
                    key={card.id}
                    card={card}
                    playable={playable}
                    dimmed={dimmed}
                    hinted={hintCardId === card.id}
                    onClick={() => {
                      if (playable) onPlayCard(card.id);
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Bottom Score Strip */}
          <div
            className={`w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border transition-colors ${
              isMyBidTurn || isMyPlayTurn
                ? 'border-amber-400 ring-2 ring-amber-400/45 bg-[#0a2d1b]/95 shadow-[0_0_20px_rgba(251,191,36,0.2)]'
                : 'border-white/15 bg-[#061c11]/90'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-semibold min-w-0 max-w-full">
              {(isMyBidTurn || isMyPlayTurn) && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-mono-tabular font-bold uppercase tracking-wider text-amber-300 shrink-0"
                  aria-label="Your active turn"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"
                    aria-hidden="true"
                  />
                  <span>
                    {isMyBidTurn
                      ? 'Your Bid'
                      : state.currentTrick.length === 0
                        ? 'Your Lead'
                        : 'Your Turn'}
                  </span>
                </span>
              )}
              <span className="truncate max-w-[140px] sm:max-w-[190px]">
                {myPlayer.name} (You)
              </span>
              {state.dealerSeat === bottomSeat && (
                <span
                  title="Dealer"
                  aria-label="Dealer"
                  className="text-[10px] font-mono-tabular font-bold bg-amber-400/20 text-amber-300 border border-amber-400/60 px-1.5 py-0.5 rounded shrink-0"
                >
                  <span className="sm:hidden">D</span>
                  <span className="hidden sm:inline">D · Dealer</span>
                </span>
              )}
              {seatReactions[bottomSeat] && seatReactions[bottomSeat]!.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-1 shrink-0 ml-1"
                >
                  {seatReactions[bottomSeat]!.map((reaction) => {
                    const isEmojiOnly = Boolean(
                      reaction.emoji && reaction.text === reaction.emoji
                    );
                    return (
                      <span
                        key={reaction.id}
                        className={`animate-reaction-pop inline-flex items-center gap-1 rounded-lg bg-amber-400/15 border border-amber-400/45 text-amber-100 shrink-0 ${
                          isEmojiOnly
                            ? 'px-1.5 py-0.5 text-sm sm:text-base leading-none'
                            : 'px-2 py-0.5 text-[11px] sm:text-xs max-w-[92px] sm:max-w-[130px] truncate'
                        }`}
                      >
                        {reaction.emoji && !isEmojiOnly && <span>{reaction.emoji}</span>}
                        <span className="truncate">{reaction.text}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3 text-[11px] sm:text-xs font-mono-tabular">
              <span>
                Tricks: <strong className="text-white">{myPlayer.tricksWon}</strong>/
                <strong className="text-amber-200">{myPlayer.bid ?? '—'}</strong>
              </span>
              <span className="text-white/30" aria-hidden="true">·</span>
              <span>
                Orig:{' '}
                <strong
                  className={
                    myPlayer.originalTotalScore >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {myPlayer.originalTotalScore.toFixed(1)}
                </strong>
              </span>
              <span className="text-white/30" aria-hidden="true">·</span>
              <span>
                {state.multiplier}x Mult:{' '}
                <strong
                  className={
                    myPlayer.multipliedTotalScore >= 0 ? 'text-amber-300' : 'text-rose-300'
                  }
                >
                  {myPlayer.multipliedTotalScore.toFixed(1)}
                </strong>
                {state.targetPoints !== null && (
                  <span className="text-emerald-100/60">/{state.targetPoints}</span>
                )}
              </span>
            </div>
            {state.targetPoints !== null && state.targetPoints > 0 && (
              <div
                className="w-full h-1 rounded-full bg-white/10 overflow-hidden"
                aria-label={`Your progress toward ${state.targetPoints} target points`}
              >
                <div
                  className={`h-full transition-all duration-300 ${
                    myPlayer.multipliedTotalScore >= state.targetPoints * 0.75
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                  }`}
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (myPlayer.multipliedTotalScore / state.targetPoints) * 100)
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Desktop Side Chat Feed (sits cleanly beside the card table without obscuring East seat) */}
      {chatBarOpen && feedOpen && onSendChat && (
        <aside
          className="hidden sm:flex w-72 lg:w-80 shrink-0 my-3 mr-4 rounded-2xl bg-[#072115]/95 border border-amber-400/30 shadow-2xl flex-col overflow-hidden"
          aria-label="Table chat feed"
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
            <span className="font-semibold text-xs text-amber-200">Live Table Feed</span>
            <button
              type="button"
              onClick={() => setFeedOpen(false)}
              aria-label="Hide chat feed"
              className="p-1 rounded-lg hover:bg-white/10 text-emerald-100/75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div ref={desktopChatScrollRef} className="flex-1 p-3 space-y-2 overflow-y-auto text-xs">
            {renderChatFeedItems()}
          </div>
        </aside>
      )}
      </div>
    </div>
  );
};
