import React from 'react';
import { Coins, Home, Play, RotateCcw, ShieldCheck, Trophy, X } from 'lucide-react';
import {
  FREE_REFILL_AMOUNT,
  type MatchPayoutSummary,
  formatCoins,
  getProjectedPrizes,
} from '../game/coins';
import { getStandings, nextSeat } from '../game/engine';
import { type GameState } from '../game/types';
import { InlineVolumeControl } from './VolumeControl';

export const RulesModal: React.FC<{
  onClose: () => void;
}> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#0a291b] border border-amber-400/25 text-[#f5f3ec] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 id="rules-title" className="font-display text-xl font-bold text-amber-200">
            Call Bridge Rules & Scoring
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="p-2 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-sm leading-relaxed text-emerald-50/90">
          <div>
            <h3 className="font-semibold text-amber-300 mb-1">1. Deck & Trump Suit</h3>
            <p>
              Four players use a standard 52-card deck (13 cards each). Spades (♠) are{' '}
              <strong className="text-white">always the trump suit</strong>, beating any Hearts,
              Clubs, or Diamonds. Card ranking is A &gt; K &gt; Q &gt; J &gt; 10 … 2.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-amber-300 mb-1">2. Bidding (Calling Tricks)</h3>
            <p>
              Before play starts, each player declares a bid from <strong className="text-white">1 to 8</strong>{' '}
              representing the minimum number of tricks they expect to win in that round.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-amber-300 mb-1">3. Trick-Taking & Must-Beat Rules</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>Players must follow the led suit if they hold any card of that suit.</li>
              <li>
                If you hold a card of the led suit that beats the current winning card on the table
                (and nobody has trumped yet), you <strong className="text-white">must play a higher card</strong>.
              </li>
              <li>
                If you are void in the led suit, you must play a beating Spade (♠) if you have one.
                Only when you cannot follow suit and cannot beat the current winning Spade may you discard any card.
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-amber-300 mb-1">4. Original & Multiplied Scoring</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong className="text-white">Contract Made (Won ≥ Bid):</strong> Original Score ={' '}
                <span className="font-mono-tabular text-emerald-300">Bid + 0.1 × (Won − Bid)</span>.
              </li>
              <li>
                <strong className="text-white">Contract Failed (Won &lt; Bid):</strong> Original Score ={' '}
                <span className="font-mono-tabular text-rose-300">−Bid</span>.
              </li>
              <li>
                <strong className="text-white">Score Multipliers (1x, 2x, 3x, 5x):</strong> Multiplied
                Score = <span className="font-mono-tabular text-amber-300">Original Score × Multiplier</span>.
                Both original and multiplied totals are shown separately.
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-amber-300 mb-1">5. Winning the Match (Target Points & Rounds)</h3>
            <p>
              When a <strong className="text-white">Target Points</strong> goal is active (e.g., 20 or 30 pts),
              the match ends immediately after any round where a player reaches or crosses that multiplied score.
              If all selected rounds finish first—or in Rounds Only mode—the highest multiplied score wins.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-amber-300 mb-1">6. Coins Economy & Stakes</h3>
            <p>
              Select an <strong className="text-white">Entry Stake</strong> before starting a match.
              1st place wins a multiplier-scaled coin prize, and 2nd place recovers their stake on staked tables.
              Claim your <strong className="text-white">Daily Bonus</strong> or a <strong className="text-white">Free Refill</strong> whenever your balance runs low.
            </p>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};

export const PauseModal: React.FC<{
  onResume: () => void;
  onRestart?: () => void;
  onExit: () => void;
  canRestart: boolean;
  muted?: boolean;
  volume?: number;
  onToggleMute?: () => void;
  onSetVolume?: (next: number) => void;
  onStepVolume?: (delta: number) => void;
}> = ({
  onResume,
  onRestart,
  onExit,
  canRestart,
  muted = false,
  volume = 0.8,
  onToggleMute,
  onSetVolume,
  onStepVolume,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#0a291b] border border-amber-400/25 text-[#f5f3ec] p-6 shadow-2xl text-center">
        <h2 id="pause-title" className="font-display text-2xl font-bold text-amber-200 mb-2">
          Match Paused
        </h2>
        <p className="text-sm text-emerald-100/70 mb-5">
          Take a breather or adjust your table options.
        </p>

        {onToggleMute && onSetVolume && onStepVolume && (
          <div className="mb-4">
            <InlineVolumeControl
              muted={muted}
              volume={volume}
              onToggleMute={onToggleMute}
              onSetVolume={onSetVolume}
              onStepVolume={onStepVolume}
            />
          </div>
        )}

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 px-4 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4" />
            Resume Match
          </button>

          {canRestart && onRestart && (
            <button
              type="button"
              onClick={onRestart}
              className="w-full py-3 px-4 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15 transition-colors flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              Restart Offline Match
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            className="w-full py-3 px-4 rounded-xl border border-white/15 text-emerald-100/85 font-medium text-sm hover:bg-white/5 transition-colors flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" />
            Exit to Title
          </button>
        </div>
      </div>
    </div>
  );
};

export const ScoreboardModal: React.FC<{
  state: GameState;
  mySeat: number;
  onClose: () => void;
}> = ({ state, mySeat, onClose }) => {
  const standings = getStandings(state.players);
  const { firstPlacePrize, secondPlacePrize } = getProjectedPrizes(
    state.entryStake ?? 0,
    state.multiplier
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scoreboard-title"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-[#0a291b] border border-amber-400/25 text-[#f5f3ec] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 id="scoreboard-title" className="font-display text-xl font-bold text-amber-200">
              Live Scorecard
            </h2>
            <p className="text-xs text-emerald-100/65 mt-0.5">
              Round {state.currentRound} of {state.totalRounds} · Multiplier {state.multiplier}x ·{' '}
              {state.targetPoints !== null ? `Target: ${state.targetPoints} pts` : 'Rounds Only'} ·{' '}
              {state.entryStake > 0
                ? `Stake: ${formatCoins(state.entryStake)} (1st: ${formatCoins(firstPlacePrize)}${
                    secondPlacePrize > 0 ? `, 2nd: ${formatCoins(secondPlacePrize)}` : ''
                  })`
                : `Free Table (1st: +${formatCoins(firstPlacePrize)} Coins)`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scorecard"
            className="p-2 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {state.targetPoints !== null && (
            <div className="rounded-xl bg-black/30 border border-amber-400/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-emerald-100/80">
                Race to <strong className="text-amber-300 font-mono-tabular">{state.targetPoints} pts</strong>
              </span>
              <span className="font-mono-tabular text-emerald-200">
                Leader: <strong className="text-white">{standings[0].name}</strong> (
                {standings[0].multipliedTotalScore.toFixed(1)} / {state.targetPoints} pts ·{' '}
                {Math.max(0, state.targetPoints - standings[0].multipliedTotalScore).toFixed(1)} away)
              </span>
            </div>
          )}

          {/* Cumulative Standings */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-white/15 text-emerald-100/65 text-xs">
                  <th className="py-2 pr-3 font-medium">Rank</th>
                  <th className="py-2 px-3 font-medium">Player</th>
                  <th className="py-2 px-3 font-medium text-right">Current Bid</th>
                  <th className="py-2 px-3 font-medium text-right">Tricks</th>
                  <th className="py-2 px-3 font-medium text-right">Original Score</th>
                  <th className="py-2 px-3 font-medium text-right text-amber-300">
                    Multiplied ({state.multiplier}x)
                  </th>
                  {state.targetPoints !== null && (
                    <th className="py-2 pl-3 font-medium text-right">Target Progress</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {standings.map((p, idx) => {
                  const pct =
                    state.targetPoints && state.targetPoints > 0
                      ? Math.max(0, Math.min(100, (p.multipliedTotalScore / state.targetPoints) * 100))
                      : 0;
                  return (
                    <tr
                      key={p.seat}
                      className={`border-b border-white/10 ${p.seat === mySeat ? 'bg-emerald-500/10' : ''}`}
                    >
                      <td className="py-2.5 pr-3 font-mono-tabular text-amber-300">#{idx + 1}</td>
                      <td className="py-2.5 px-3 font-medium">
                        {p.name}
                        {p.seat === mySeat ? ' (You)' : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">
                        {p.bid ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">{p.tricksWon}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-tabular ${
                          p.originalTotalScore >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {p.originalTotalScore.toFixed(1)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-tabular font-semibold ${
                          p.multipliedTotalScore >= 0 ? 'text-amber-300' : 'text-rose-300'
                        }`}
                      >
                        {p.multipliedTotalScore.toFixed(1)}
                      </td>
                      {state.targetPoints !== null && (
                        <td className="py-2.5 pl-3 text-right font-mono-tabular min-w-[115px]">
                          <div className="text-xs text-emerald-100/80">
                            {p.multipliedTotalScore.toFixed(1)}/{state.targetPoints}
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mt-1">
                            <div
                              className={`h-full ${pct >= 75 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Round-by-Round Breakdown */}
          {state.roundHistory.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-emerald-100/70 mb-2">
                Completed Rounds Breakdown (Original / {state.multiplier}x Multiplied)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/15 text-emerald-100/60">
                      <th className="py-2 pr-3 font-medium">Round</th>
                      {state.players.map((p) => (
                        <th key={p.seat} className="py-2 px-2 font-medium text-right">
                          {p.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {state.roundHistory.map((r) => (
                      <tr key={r.roundNumber} className="border-b border-white/10">
                        <td className="py-2 pr-3 font-mono-tabular text-emerald-100/75">
                          R{r.roundNumber}
                        </td>
                        {r.results.map((res) => (
                          <td key={res.seat} className="py-2 px-2 text-right font-mono-tabular">
                            <span className={res.made ? 'text-emerald-300' : 'text-rose-300'}>
                              {res.originalScore > 0 ? `+${res.originalScore.toFixed(1)}` : res.originalScore.toFixed(1)}
                            </span>
                            <span className="text-white/35 mx-1">/</span>
                            <span className="text-amber-300 font-semibold">
                              {res.multipliedScore > 0 ? `+${res.multipliedScore.toFixed(1)}` : res.multipliedScore.toFixed(1)}
                            </span>
                            <div className="text-[11px] text-white/45">
                              {res.tricksWon}/{res.bid}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const RoundOrMatchModal: React.FC<{
  state: GameState;
  mySeat: number;
  isHost: boolean;
  payoutSummary?: MatchPayoutSummary | null;
  coinBalance?: number;
  canRefill?: boolean;
  onClaimRefill?: () => void;
  onNextRound: () => void;
  onPlayAgain: () => void;
  onExit: () => void;
}> = ({
  state,
  mySeat,
  isHost,
  payoutSummary = null,
  coinBalance,
  canRefill = false,
  onClaimRefill,
  onNextRound,
  onPlayAgain,
  onExit,
}) => {
  const isMatchOver = state.phase === 'MATCH_OVER';
  const latestRound = state.roundHistory[state.roundHistory.length - 1];
  const standings = getStandings(state.players);
  const winner = standings[0];
  const iWon = winner.seat === mySeat;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#0a291b] border border-amber-400/35 text-[#f5f3ec] shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 id="summary-title" className="font-display text-2xl font-bold text-amber-200 flex items-center gap-2.5">
              {isMatchOver && <Trophy className="w-6 h-6 text-amber-400" />}
              {isMatchOver
                ? iWon
                  ? 'Victory — Match Complete'
                  : `${winner.name} Wins the Match`
                : `Round ${state.currentRound} of ${state.totalRounds} Complete`}
            </h2>
            <p className="text-xs text-emerald-100/70 mt-1">
              {isMatchOver ? (
                state.matchEndReason === 'target_reached' && state.targetPoints !== null ? (
                  <>
                    <strong className="text-emerald-300">Target Reached ({state.targetPoints} pts)</strong>{' '}
                    in Round {state.roundHistory.length} · Multiplier {state.multiplier}x
                  </>
                ) : (
                  <>
                    All {state.totalRounds} Rounds Completed
                    {state.targetPoints !== null ? ` (Target ${state.targetPoints} pts)` : ''} · Multiplier{' '}
                    {state.multiplier}x
                  </>
                )
              ) : (
                <>
                  Score Multiplier: {state.multiplier}x
                  {state.targetPoints !== null ? ` · Target: ${state.targetPoints} pts` : ''} · Next Dealer:{' '}
                  <strong className="text-amber-200">{state.players[nextSeat(state.dealerSeat)].name}</strong>
                </>
              )}
            </p>
          </div>
          {state.mode === 'online' && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4" />
              Server Verified
            </div>
          )}
        </div>

        <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto">
          {latestRound && (
            <div>
              <h3 className="text-xs font-semibold text-emerald-100/70 mb-2">
                Round {latestRound.roundNumber} Results
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/15 text-xs text-emerald-100/65">
                      <th className="py-2 pr-3 font-medium">Player</th>
                      <th className="py-2 px-3 font-medium text-right">Bid</th>
                      <th className="py-2 px-3 font-medium text-right">Won</th>
                      <th className="py-2 px-3 font-medium text-right">Original Score</th>
                      <th className="py-2 pl-3 font-medium text-right text-amber-300">
                        Multiplied ({state.multiplier}x)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestRound.results.map((r) => (
                      <tr
                        key={r.seat}
                        className={`border-b border-white/10 ${r.seat === mySeat ? 'bg-emerald-500/10' : ''}`}
                      >
                        <td className="py-2.5 pr-3 font-medium">
                          {r.name}
                          {r.seat === mySeat ? ' (You)' : ''}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular">{r.bid}</td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular">{r.tricksWon}</td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono-tabular ${
                            r.made ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {r.originalScore > 0 ? `+${r.originalScore.toFixed(1)}` : r.originalScore.toFixed(1)}
                        </td>
                        <td
                          className={`py-2.5 pl-3 text-right font-mono-tabular font-semibold ${
                            r.made ? 'text-amber-300' : 'text-rose-300'
                          }`}
                        >
                          {r.multipliedScore > 0 ? `+${r.multipliedScore.toFixed(1)}` : r.multipliedScore.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-emerald-100/70 mb-2">
              {isMatchOver ? 'Final Match Standings' : 'Cumulative Totals'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {standings.map((p, idx) => (
                <div
                  key={p.seat}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl border ${
                    idx === 0
                      ? 'border-amber-400/50 bg-amber-400/10'
                      : 'border-white/10 bg-black/20'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold">
                      #{idx + 1} {p.name}
                      {p.seat === mySeat ? ' (You)' : ''}
                    </div>
                    <div className="text-xs text-emerald-100/65 font-mono-tabular">
                      Orig: {p.originalTotalScore.toFixed(1)}
                      {state.targetPoints !== null && (
                        <span>
                          {' '}
                          · {p.multipliedTotalScore.toFixed(1)}/{state.targetPoints} pts
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold font-mono-tabular text-amber-300">
                      {p.multipliedTotalScore.toFixed(1)}
                    </div>
                    <div className="text-[11px] text-emerald-100/60">
                      {state.targetPoints !== null &&
                      p.multipliedTotalScore >= state.targetPoints
                        ? 'Target Reached'
                        : `${state.multiplier}x Multiplied`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {isMatchOver && payoutSummary && (
            <div className="rounded-xl bg-black/35 border border-amber-400/35 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                  <Coins className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <div className="text-xs text-emerald-100/70">
                    Match Coins Settlement · Rank #{payoutSummary.playerRank}
                    {payoutSummary.entryStake > 0
                      ? ` · Stake ${formatCoins(payoutSummary.entryStake)}`
                      : ' · Free Table'}
                  </div>
                  <div className="text-sm font-bold font-mono-tabular mt-0.5 flex flex-wrap items-center gap-2">
                    <span
                      className={
                        payoutSummary.grossPayout > 0 ? 'text-amber-300' : 'text-emerald-100/70'
                      }
                    >
                      {payoutSummary.grossPayout > 0
                        ? `+${formatCoins(payoutSummary.grossPayout)} Coins Awarded`
                        : '0 Coins Won'}
                    </span>
                    <span className="text-white/30">·</span>
                    <span
                      className={
                        payoutSummary.netCoins > 0
                          ? 'text-emerald-300'
                          : payoutSummary.netCoins < 0
                            ? 'text-rose-300'
                            : 'text-amber-200'
                      }
                    >
                      Net {payoutSummary.netCoins >= 0 ? `+${formatCoins(payoutSummary.netCoins)}` : formatCoins(payoutSummary.netCoins)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {coinBalance !== undefined && (
                  <div className="text-right">
                    <div className="text-[11px] text-emerald-100/60">Your Balance</div>
                    <div className="text-sm font-bold font-mono-tabular text-amber-300">
                      {formatCoins(coinBalance)} Coins
                    </div>
                  </div>
                )}
                {canRefill && onClaimRefill && (
                  <button
                    type="button"
                    onClick={onClaimRefill}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#051a10] text-xs font-bold hover:bg-emerald-400 transition-colors"
                  >
                    Free Refill +{FREE_REFILL_AMOUNT}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2.5 rounded-xl border border-white/15 text-sm font-medium text-emerald-100/85 hover:bg-white/5 transition-colors"
          >
            Exit to Title
          </button>

          {!isMatchOver ? (
            isHost || state.mode === 'offline' ? (
              <button
                type="button"
                onClick={onNextRound}
                className="px-6 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors"
              >
                Start Round {state.currentRound + 1}
              </button>
            ) : (
              <span className="text-sm text-emerald-100/75">
                Waiting for host or click to ready next round…
              </span>
            )
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="px-6 py-2.5 rounded-xl bg-amber-400 text-[#082015] font-semibold text-sm hover:bg-amber-300 transition-colors"
            >
              {state.mode === 'online' ? 'Return to Lobby' : 'Play Again'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
