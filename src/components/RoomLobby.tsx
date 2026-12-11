import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Coins, Copy, Globe, Lock, Play, Send, Users } from 'lucide-react';
import { CHAT_MAX_LENGTH, QUICK_EMOJIS, formatChatTime } from '../game/chat';
import {
  type CoinWallet,
  ENTRY_STAKE_PRESETS,
  FREE_REFILL_AMOUNT,
  canAffordStake,
  canClaimFreeRefill,
  formatCoins,
  getProjectedPrizes,
} from '../game/coins';
import {
  DEFAULT_TARGET_POINTS,
  MULTIPLIERS,
  type Multiplier,
  TARGET_POINT_PRESETS,
} from '../game/types';
import { type RoomClientSnapshot } from '../server/roomManager';
import { PlayerAvatar } from './PlayerAvatar';

interface RoomLobbyProps {
  snapshot: RoomClientSnapshot;
  myUid: string;
  wallet: CoinWallet;
  onClaimFreeRefill: (desiredStake?: number) => void;
  onUpdateSettings: (opts: {
    isPrivate?: boolean;
    multiplier?: Multiplier;
    targetPoints?: number;
    entryStake?: number;
  }) => void;
  onStartMatch: () => void;
  onLeave: () => void;
  onSendChat: (text: string, emoji?: string) => void;
  chatError?: string | null;
}

export const RoomLobby: React.FC<RoomLobbyProps> = ({
  snapshot,
  myUid,
  wallet,
  onClaimFreeRefill,
  onUpdateSettings,
  onStartMatch,
  onLeave,
  onSendChat,
  chatError = null,
}) => {
  const [copied, setCopied] = useState(false);
  const [chatText, setChatText] = useState('');
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const isHost = snapshot.hostUid === myUid;
  const affordable = canAffordStake(wallet, snapshot.entryStake);
  const refillReady = canClaimFreeRefill(wallet, snapshot.entryStake);
  const { firstPlacePrize } = getProjectedPrizes(snapshot.entryStake, snapshot.multiplier);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [snapshot.chat.length]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText);
    setChatText('');
  };

  const seatedCount = snapshot.seats.filter((s) => Boolean(s.uid)).length;
  const countdownActive = snapshot.countdownSeconds !== null;

  return (
    <div className="min-h-full w-full bg-[#062114] text-[#f5f3ec] flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-4 border-b border-white/10 bg-[#04170e]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onLeave}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/15 transition-colors"
            aria-label="Leave room"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-amber-200">
                Room{' '}
                <span className="font-mono-tabular text-white tracking-wider">
                  {snapshot.roomCode}
                </span>
              </h1>
              <button
                type="button"
                onClick={copyCode}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium flex items-center gap-1 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <p className="text-xs text-emerald-100/65 mt-0.5">
              {snapshot.isPrivate ? 'Private Room' : 'Public Room'}
              <span className="mx-1.5 text-white/30">·</span>
              <span className="text-amber-300 font-mono-tabular">{snapshot.multiplier}x Multiplier</span>
              <span className="mx-1.5 text-white/30">·</span>
              <span className="font-mono-tabular">{snapshot.totalRounds} Rounds</span>
              <span className="mx-1.5 text-white/30">·</span>
              <span className="text-emerald-200 font-mono-tabular">
                Target {snapshot.targetPoints ?? DEFAULT_TARGET_POINTS} pts
              </span>
              <span className="mx-1.5 text-white/30">·</span>
              <span className="text-amber-200 font-mono-tabular">
                {snapshot.entryStake > 0
                  ? `Stake ${snapshot.entryStake} (1st: ${formatCoins(firstPlacePrize)})`
                  : `Free Table (1st: +${formatCoins(firstPlacePrize)})`}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center gap-1.5 text-xs font-mono-tabular font-bold text-amber-300">
            <Coins className="w-4 h-4 text-amber-400" />
            <span>{formatCoins(wallet.balance)}</span>
          </div>

          {!affordable && refillReady && (
            <button
              type="button"
              onClick={() => onClaimFreeRefill(snapshot.entryStake)}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#051a10] text-xs font-bold hover:bg-emerald-400 transition-colors"
            >
              Refill +{FREE_REFILL_AMOUNT}
            </button>
          )}

          {isHost && (
            <button
              type="button"
              disabled={!affordable || countdownActive}
              onClick={onStartMatch}
              className="px-5 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors flex items-center gap-2 disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {!affordable
                ? 'Insufficient Coins'
                : countdownActive
                  ? `Starting in ${snapshot.countdownSeconds}s…`
                  : 'Start Match'}
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 4 Table Seats & Host Settings */}
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-2xl bg-[#0a2a1b] border border-white/10 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-lg font-bold text-amber-200 flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                Table Seats ({seatedCount}/4 Players Seated)
              </h2>
              {countdownActive ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="px-3 py-1 rounded-lg bg-amber-400/20 border border-amber-400/50 text-xs font-mono-tabular font-bold text-amber-300"
                >
                  Match starting in {snapshot.countdownSeconds}s…
                </span>
              ) : (
                snapshot.isMatchmaking &&
                seatedCount < 4 && (
                  <span
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-xs font-medium text-emerald-200"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Finding players…
                  </span>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {snapshot.seats.map((seat) => {
                const isMe = seat.uid === myUid;
                const isRoomHost = seat.uid === snapshot.hostUid;
                return (
                  <div
                    key={seat.seat}
                    className={`p-4 rounded-xl border flex items-center justify-between ${
                      seat.uid
                        ? isMe
                          ? 'bg-emerald-500/15 border-emerald-400/40'
                          : 'bg-black/25 border-white/15'
                        : 'bg-black/15 border-dashed border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {seat.uid && (
                        <PlayerAvatar name={seat.name} avatar={seat.avatar} size="md" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs text-emerald-100/60 font-mono-tabular flex items-center gap-2">
                          <span>Seat {seat.seat + 1}</span>
                          {seat.level !== undefined && (
                            <span className="text-amber-300/85">
                              Lv.{seat.level}
                              {seat.winRate ? ` · ${seat.winRate}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-white mt-0.5 truncate">
                          {seat.uid ? seat.name : 'Waiting for player…'}
                          {isMe ? ' (You)' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs font-mono-tabular text-amber-300 shrink-0">
                      {isRoomHost ? 'Host' : seat.uid ? (seat.connected ? 'Ready' : 'Reconnecting') : 'Empty'}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {isHost && (
            <section className="rounded-2xl bg-[#0a2a1b] border border-amber-400/20 p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-amber-200">
                Room Creator Controls
              </h2>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-emerald-100/75 mb-1.5">Score Multiplier</div>
                  <div className="flex items-center gap-2">
                    {MULTIPLIERS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSettings({ multiplier: m })}
                        className={`px-3.5 py-2 rounded-xl font-mono-tabular font-bold text-xs ${
                          snapshot.multiplier === m
                            ? 'bg-amber-400 text-[#082015]'
                            : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {m}x
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-emerald-100/75 mb-1.5">Target Points</div>
                  <div className="flex items-center gap-2">
                    {TARGET_POINT_PRESETS.map((pts) => (
                      <button
                        key={pts}
                        type="button"
                        onClick={() => onUpdateSettings({ targetPoints: pts })}
                        className={`px-3 py-2 rounded-xl font-mono-tabular font-bold text-xs ${
                          (snapshot.targetPoints ?? DEFAULT_TARGET_POINTS) === pts
                            ? 'bg-emerald-500 text-[#051a10]'
                            : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {pts} pts
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-emerald-100/75 mb-1.5">Entry Stake</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ENTRY_STAKE_PRESETS.map((stake) => (
                      <button
                        key={stake}
                        type="button"
                        onClick={() => onUpdateSettings({ entryStake: stake })}
                        className={`px-3 py-2 rounded-xl font-mono-tabular font-bold text-xs ${
                          snapshot.entryStake === stake
                            ? 'bg-amber-400 text-[#082015]'
                            : 'bg-black/30 text-emerald-100/80 border border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {stake === 0 ? 'Free' : stake}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-emerald-100/75 mb-1.5">Privacy</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ isPrivate: false })}
                      className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
                        !snapshot.isPrivate
                          ? 'bg-emerald-500 text-[#051a10] font-semibold'
                          : 'bg-black/30 text-emerald-100/80 border border-white/10'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Public
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ isPrivate: true })}
                      className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
                        snapshot.isPrivate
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
            </section>
          )}
        </div>

        {/* Room Chat Panel with Quick Emojis, Timestamps, Auto-scroll & Rate Limit */}
        <section className="rounded-2xl bg-[#0a2a1b] border border-white/10 flex flex-col h-[410px] lg:h-[460px] overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 font-semibold text-sm text-amber-200 flex items-center justify-between">
            <span>Room Chat</span>
            <span className="text-[11px] font-mono-tabular text-emerald-100/55">
              Max {CHAT_MAX_LENGTH} chars
            </span>
          </div>

          <div
            className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-1"
            role="group"
            aria-label="Lobby quick emojis"
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onSendChat('', emoji)}
                aria-label={`Send ${emoji} reaction`}
                className="flex-1 min-w-[34px] h-9 rounded-xl bg-white/10 hover:bg-amber-400/20 active:scale-95 border border-white/10 text-base flex items-center justify-center"
              >
                {emoji}
              </button>
            ))}
          </div>

          <div ref={chatScrollRef} className="flex-1 p-3 space-y-2 overflow-y-auto text-xs">
            {snapshot.chat.map((m) => (
              <div
                key={m.id}
                className={
                  m.system
                    ? 'text-emerald-200/65 italic'
                    : 'bg-black/25 rounded-lg px-2.5 py-2 border border-white/5'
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
                    <span className="text-emerald-50/90 break-words">
                      {m.emoji && m.text === m.emoji ? (
                        <span className="text-lg leading-none">{m.emoji}</span>
                      ) : (
                        m.text
                      )}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {chatError && (
            <div
              role="alert"
              className="mx-3 mb-2 text-[11px] font-medium text-amber-200 bg-rose-500/20 border border-rose-400/35 rounded-lg px-2.5 py-1.5"
            >
              {chatError}
            </div>
          )}

          <form onSubmit={handleChat} className="p-3 border-t border-white/10 flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                maxLength={CHAT_MAX_LENGTH}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Chat with table…"
                aria-label="Room chat message"
                className="w-full pl-3 pr-12 py-2 rounded-xl bg-black/30 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono-tabular text-emerald-100/50 pointer-events-none">
                {chatText.length}/{CHAT_MAX_LENGTH}
              </span>
            </div>
            <button
              type="submit"
              disabled={!chatText.trim()}
              aria-label="Send message"
              className="min-w-[44px] px-3.5 py-2 rounded-xl bg-amber-400 disabled:opacity-45 text-[#082015] hover:bg-amber-300 transition-colors flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </main>
    </div>
  );
};
