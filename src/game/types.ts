export type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds';

export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
}

export type SeatIndex = 0 | 1 | 2 | 3;

export type Multiplier = 1 | 2 | 3 | 5;

export type GamePhase =
  | 'BIDDING'
  | 'PLAYING'
  | 'TRICK_COMPLETE'
  | 'ROUND_SUMMARY'
  | 'MATCH_OVER';

export interface TrickPlay {
  seat: SeatIndex;
  card: Card;
}

export interface PlayerRoundResult {
  seat: SeatIndex;
  name: string;
  isBot: boolean;
  bid: number;
  tricksWon: number;
  made: boolean;
  originalScore: number;
  multipliedScore: number;
}

export interface RoundSummary {
  roundNumber: number;
  multiplier: Multiplier;
  results: PlayerRoundResult[];
}

export interface PlayerState {
  seat: SeatIndex;
  uid?: string;
  name: string;
  avatar?: string;
  level?: number;
  winRate?: string;
  isBot: boolean;
  connected: boolean;
  hand: Card[];
  bid: number | null;
  tricksWon: number;
  originalTotalScore: number;
  multipliedTotalScore: number;
}

export type MatchEndReason = 'target_reached' | 'rounds_completed';

export interface GameState {
  matchId?: string;
  mode: 'offline' | 'online';
  roomCode?: string;
  multiplier: Multiplier;
  totalRounds: number;
  targetPoints: number | null;
  entryStake: number;
  matchEndReason: MatchEndReason | null;
  currentRound: number;
  dealerSeat: SeatIndex;
  turnSeat: SeatIndex;
  phase: GamePhase;
  players: [PlayerState, PlayerState, PlayerState, PlayerState];
  currentTrick: TrickPlay[];
  lastCompletedTrick: {
    plays: TrickPlay[];
    winnerSeat: SeatIndex;
  } | null;
  playedCards: Card[];
  roundHistory: RoundSummary[];
  trickNumber: number; // 1..13
}

export const SUITS: readonly Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const MULTIPLIERS: readonly Multiplier[] = [1, 2, 3, 5];
export const TARGET_POINT_PRESETS: readonly number[] = [20, 30, 50];
export const DEFAULT_TARGET_POINTS = 20;
export const TRUMP_SUIT: Suit = 'spades';
