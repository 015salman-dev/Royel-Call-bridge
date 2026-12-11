import {
  type Card,
  type GameState,
  type MatchEndReason,
  type Multiplier,
  type PlayerRoundResult,
  type PlayerState,
  RANKS,
  type Rank,
  type RoundSummary,
  SUITS,
  type SeatIndex,
  type Suit,
  TRUMP_SUIT,
  type TrickPlay,
} from './types.ts';

export const SUIT_ORDER: Record<Suit, number> = {
  spades: 0,
  hearts: 1,
  clubs: 2,
  diamonds: 3,
};

export const SUIT_SYMBOL: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
};

export function formatRank(rank: Rank): string {
  switch (rank) {
    case 14:
      return 'A';
    case 13:
      return 'K';
    case 12:
      return 'Q';
    case 11:
      return 'J';
    default:
      return String(rank);
  }
}

export function cardLabel(card: Card): string {
  return `${formatRank(card.rank)}${SUIT_SYMBOL[card.suit]}`;
}

export function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
      });
    }
  }
  return deck;
}

export function shuffleDeck(deck: Card[], rng: () => number = Math.random): Card[] {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortHand(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => {
    if (a.suit !== b.suit) {
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    }
    return b.rank - a.rank;
  });
}

export const MAX_BALANCED_DEAL_ATTEMPTS = 250;

export function isBalancedHand(hand: readonly Card[]): boolean {
  if (hand.length !== 13) return false;
  const suitCounts: Record<Suit, number> = {
    spades: 0,
    hearts: 0,
    clubs: 0,
    diamonds: 0,
  };
  let honorCount = 0;

  for (const card of hand) {
    suitCounts[card.suit] += 1;
    if (card.rank >= 11) {
      honorCount += 1;
    }
  }

  // Avoid extreme honor concentration (0 honors or 7+ J/Q/K/A honor cards)
  if (honorCount === 0 || honorCount >= 7) {
    return false;
  }

  // Avoid extreme single-suit distributions (0 cards / void or 8+ cards of one suit)
  for (const suit of SUITS) {
    const count = suitCounts[suit];
    if (count === 0 || count >= 8) {
      return false;
    }
  }

  return true;
}

export function isBalancedDeal(hands: readonly (readonly Card[])[]): boolean {
  return hands.length === 4 && hands.every((hand) => isBalancedHand(hand));
}

export function dealHands(rng: () => number = Math.random): [Card[], Card[], Card[], Card[]] {
  const baseDeck = createDeck();
  let lastDeal: [Card[], Card[], Card[], Card[]] | null = null;

  for (let attempt = 0; attempt < MAX_BALANCED_DEAL_ATTEMPTS; attempt++) {
    const deck = shuffleDeck(baseDeck, rng);
    const rawHands: [Card[], Card[], Card[], Card[]] = [
      deck.slice(0, 13),
      deck.slice(13, 26),
      deck.slice(26, 39),
      deck.slice(39, 52),
    ];
    lastDeal = rawHands;

    if (isBalancedDeal(rawHands)) {
      return [
        sortHand(rawHands[0]),
        sortHand(rawHands[1]),
        sortHand(rawHands[2]),
        sortHand(rawHands[3]),
      ];
    }
  }

  const fallback = lastDeal!;
  return [
    sortHand(fallback[0]),
    sortHand(fallback[1]),
    sortHand(fallback[2]),
    sortHand(fallback[3]),
  ];
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex;
}

/**
 * Determines which play is currently winning an incomplete or complete trick.
 * Spades are always trump. Otherwise, highest card of the led suit wins.
 */
export function getCurrentWinningPlay(trick: TrickPlay[]): TrickPlay | null {
  if (trick.length === 0) return null;
  const ledSuit = trick[0].card.suit;
  let winner = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const contender = trick[i];
    const winnerIsTrump = winner.card.suit === TRUMP_SUIT;
    const contenderIsTrump = contender.card.suit === TRUMP_SUIT;

    if (contenderIsTrump && !winnerIsTrump) {
      winner = contender;
    } else if (contenderIsTrump && winnerIsTrump) {
      if (contender.card.rank > winner.card.rank) {
        winner = contender;
      }
    } else if (!winnerIsTrump && contender.card.suit === ledSuit) {
      if (contender.card.rank > winner.card.rank) {
        winner = contender;
      }
    }
  }

  return winner;
}

/**
 * Computes strictly legal Call Bridge cards for the current player:
 * 1. Leading: any card in hand.
 * 2. Following suit: must follow led suit. If led suit is still winning (not trumped
 *    by a non-led spade) and player has a higher card of the led suit, must beat it.
 * 3. Void in led suit: must play a spade that beats the current winning card if possible
 *    (any spade if no spade played yet, or a higher spade if a spade is winning).
 * 4. Only if void in led suit AND unable to beat the winning spade may play any card.
 */
export function getLegalCards(hand: Card[], currentTrick: TrickPlay[]): Card[] {
  if (hand.length === 0) return [];
  if (currentTrick.length === 0) return hand;

  const ledSuit = currentTrick[0].card.suit;
  const winningPlay = getCurrentWinningPlay(currentTrick)!;
  const suitCards = hand.filter((c) => c.suit === ledSuit);

  if (suitCards.length > 0) {
    if (winningPlay.card.suit === TRUMP_SUIT && ledSuit !== TRUMP_SUIT) {
      // Already trumped; cannot beat with led suit, so any led-suit card is legal
      return suitCards;
    }
    const beatingSuitCards = suitCards.filter((c) => c.rank > winningPlay.card.rank);
    return beatingSuitCards.length > 0 ? beatingSuitCards : suitCards;
  }

  // Void in led suit
  const spades = hand.filter((c) => c.suit === TRUMP_SUIT);
  if (winningPlay.card.suit === TRUMP_SUIT) {
    const beatingSpades = spades.filter((c) => c.rank > winningPlay.card.rank);
    return beatingSpades.length > 0 ? beatingSpades : hand;
  }

  return spades.length > 0 ? spades : hand;
}

export function isLegalPlay(hand: Card[], currentTrick: TrickPlay[], cardId: string): boolean {
  return getLegalCards(hand, currentTrick).some((c) => c.id === cardId);
}

/**
 * Call Bridge scoring:
 * - Made contract (tricksWon >= bid): originalScore = bid + 0.1 * (tricksWon - bid)
 * - Failed contract (tricksWon < bid): originalScore = -bid
 * - Multiplied score = originalScore * multiplier (x1, x2, x3, x5)
 */
export function calculateRoundScore(
  bid: number,
  tricksWon: number,
  multiplier: Multiplier
): {
  made: boolean;
  originalScore: number;
  multipliedScore: number;
} {
  const made = tricksWon >= bid;
  const originalScore = made
    ? roundToOneDecimal(bid + (tricksWon - bid) * 0.1)
    : roundToOneDecimal(-bid);
  const multipliedScore = roundToOneDecimal(originalScore * multiplier);
  return { made, originalScore, multipliedScore };
}

export function evaluateMatchCompletion(
  players: readonly Pick<PlayerState, 'multipliedTotalScore'>[],
  currentRound: number,
  totalRounds: number,
  targetPoints: number | null
): {
  isMatchOver: boolean;
  matchEndReason: MatchEndReason | null;
} {
  if (
    targetPoints !== null &&
    targetPoints > 0 &&
    players.some((p) => p.multipliedTotalScore >= targetPoints)
  ) {
    return { isMatchOver: true, matchEndReason: 'target_reached' };
  }
  if (currentRound >= totalRounds) {
    return { isMatchOver: true, matchEndReason: 'rounds_completed' };
  }
  return { isMatchOver: false, matchEndReason: null };
}

export function createInitialGameState(params: {
  matchId?: string;
  mode: 'offline' | 'online';
  roomCode?: string;
  multiplier: Multiplier;
  totalRounds: number;
  targetPoints?: number | null;
  entryStake?: number;
  initialDealerSeat?: SeatIndex;
  playerProfiles: [
    { name: string; isBot: boolean; uid?: string; avatar?: string; level?: number; winRate?: string },
    { name: string; isBot: boolean; uid?: string; avatar?: string; level?: number; winRate?: string },
    { name: string; isBot: boolean; uid?: string; avatar?: string; level?: number; winRate?: string },
    { name: string; isBot: boolean; uid?: string; avatar?: string; level?: number; winRate?: string },
  ];
  rng?: () => number;
}): GameState {
  const rng = params.rng ?? Math.random;
  const hands = dealHands(rng);
  const dealerSeat: SeatIndex =
    params.initialDealerSeat ?? (Math.floor(rng() * 4) as SeatIndex);
  const firstTurn = nextSeat(dealerSeat);

  const players: [PlayerState, PlayerState, PlayerState, PlayerState] = [0, 1, 2, 3].map(
    (idx) => {
      const seat = idx as SeatIndex;
      const profile = params.playerProfiles[seat];
      return {
        seat,
        uid: profile.uid,
        name: profile.name,
        avatar: profile.avatar,
        level: profile.level,
        winRate: profile.winRate,
        isBot: profile.isBot,
        connected: true,
        hand: hands[seat],
        bid: null,
        tricksWon: 0,
        originalTotalScore: 0,
        multipliedTotalScore: 0,
      };
    }
  ) as [PlayerState, PlayerState, PlayerState, PlayerState];

  return {
    matchId: params.matchId ?? `m_${Date.now()}_${Math.floor(rng() * 1e6)}`,
    mode: params.mode,
    roomCode: params.roomCode,
    multiplier: params.multiplier,
    totalRounds: params.totalRounds,
    targetPoints: params.targetPoints ?? null,
    entryStake: Math.max(0, Math.floor(params.entryStake ?? 0)),
    matchEndReason: null,
    currentRound: 1,
    dealerSeat,
    turnSeat: firstTurn,
    phase: 'BIDDING',
    players,
    currentTrick: [],
    lastCompletedTrick: null,
    playedCards: [],
    roundHistory: [],
    trickNumber: 1,
  };
}

export function applyBid(state: GameState, seat: SeatIndex, bid: number): GameState {
  if (state.phase !== 'BIDDING') {
    throw new Error('Cannot bid outside BIDDING phase');
  }
  if (state.turnSeat !== seat) {
    throw new Error(`Not seat ${seat}'s turn to bid`);
  }
  if (!Number.isInteger(bid) || bid < 1 || bid > 8) {
    throw new Error('Bid must be an integer between 1 and 8');
  }

  const players = state.players.map((p) =>
    p.seat === seat ? { ...p, bid } : p
  ) as [PlayerState, PlayerState, PlayerState, PlayerState];

  const allBid = players.every((p) => p.bid !== null);
  const nextTurn = nextSeat(seat);

  if (allBid) {
    return {
      ...state,
      players,
      phase: 'PLAYING',
      turnSeat: nextSeat(state.dealerSeat),
    };
  }

  return {
    ...state,
    players,
    turnSeat: nextTurn,
  };
}

export function applyCardPlay(state: GameState, seat: SeatIndex, cardId: string): GameState {
  if (state.phase !== 'PLAYING') {
    throw new Error('Cannot play a card outside PLAYING phase');
  }
  if (state.turnSeat !== seat) {
    throw new Error(`Not seat ${seat}'s turn to play`);
  }

  const player = state.players[seat];
  const card = player.hand.find((c) => c.id === cardId);
  if (!card) {
    throw new Error('Card not in player hand');
  }
  if (!isLegalPlay(player.hand, state.currentTrick, cardId)) {
    throw new Error(`Illegal play: ${cardLabel(card)} violates Call Bridge rules`);
  }

  const updatedHand = player.hand.filter((c) => c.id !== cardId);
  const updatedTrick: TrickPlay[] = [...state.currentTrick, { seat, card }];
  const updatedPlayedCards = [...state.playedCards, card];

  const playersWithCardRemoved = state.players.map((p) =>
    p.seat === seat ? { ...p, hand: updatedHand } : p
  ) as [PlayerState, PlayerState, PlayerState, PlayerState];

  if (updatedTrick.length < 4) {
    return {
      ...state,
      players: playersWithCardRemoved,
      currentTrick: updatedTrick,
      playedCards: updatedPlayedCards,
      turnSeat: nextSeat(seat),
    };
  }

  // Trick complete (4 cards played)
  const winningPlay = getCurrentWinningPlay(updatedTrick)!;
  const winnerSeat = winningPlay.seat;

  const playersAfterTrick = playersWithCardRemoved.map((p) =>
    p.seat === winnerSeat ? { ...p, tricksWon: p.tricksWon + 1 } : p
  ) as [PlayerState, PlayerState, PlayerState, PlayerState];

  return {
    ...state,
    players: playersAfterTrick,
    currentTrick: updatedTrick,
    lastCompletedTrick: {
      plays: updatedTrick,
      winnerSeat,
    },
    playedCards: updatedPlayedCards,
    phase: 'TRICK_COMPLETE',
    turnSeat: winnerSeat,
  };
}

export function resolveCompletedTrick(state: GameState): GameState {
  if (state.phase !== 'TRICK_COMPLETE' || !state.lastCompletedTrick) {
    return state;
  }

  const isRoundOver = state.players.every((p) => p.hand.length === 0);
  if (!isRoundOver) {
    return {
      ...state,
      currentTrick: [],
      phase: 'PLAYING',
      trickNumber: state.trickNumber + 1,
      turnSeat: state.lastCompletedTrick.winnerSeat,
    };
  }

  // Round over: compute original and multiplied scores for all 4 players
  const results: PlayerRoundResult[] = state.players.map((p) => {
    const bid = p.bid ?? 1;
    const { made, originalScore, multipliedScore } = calculateRoundScore(
      bid,
      p.tricksWon,
      state.multiplier
    );
    return {
      seat: p.seat,
      name: p.name,
      isBot: p.isBot,
      bid,
      tricksWon: p.tricksWon,
      made,
      originalScore,
      multipliedScore,
    };
  });

  const roundSummary: RoundSummary = {
    roundNumber: state.currentRound,
    multiplier: state.multiplier,
    results,
  };

  const updatedPlayers = state.players.map((p) => {
    const res = results[p.seat];
    return {
      ...p,
      originalTotalScore: roundToOneDecimal(p.originalTotalScore + res.originalScore),
      multipliedTotalScore: roundToOneDecimal(p.multipliedTotalScore + res.multipliedScore),
    };
  }) as [PlayerState, PlayerState, PlayerState, PlayerState];

  const { isMatchOver, matchEndReason } = evaluateMatchCompletion(
    updatedPlayers,
    state.currentRound,
    state.totalRounds,
    state.targetPoints
  );

  return {
    ...state,
    players: updatedPlayers,
    currentTrick: [],
    roundHistory: [...state.roundHistory, roundSummary],
    matchEndReason,
    phase: isMatchOver ? 'MATCH_OVER' : 'ROUND_SUMMARY',
  };
}

export function startNextRound(state: GameState, rng: () => number = Math.random): GameState {
  if (state.phase !== 'ROUND_SUMMARY') {
    throw new Error('Cannot start next round unless in ROUND_SUMMARY');
  }
  const hands = dealHands(rng);
  const nextDealer = nextSeat(state.dealerSeat);
  const firstTurn = nextSeat(nextDealer);

  const players = state.players.map((p) => ({
    ...p,
    hand: hands[p.seat],
    bid: null,
    tricksWon: 0,
  })) as [PlayerState, PlayerState, PlayerState, PlayerState];

  return {
    ...state,
    currentRound: state.currentRound + 1,
    dealerSeat: nextDealer,
    turnSeat: firstTurn,
    phase: 'BIDDING',
    players,
    currentTrick: [],
    lastCompletedTrick: null,
    playedCards: [],
    trickNumber: 1,
  };
}

export function getStandings(players: readonly PlayerState[]): PlayerState[] {
  return [...players].sort((a, b) => {
    if (b.multipliedTotalScore !== a.multipliedTotalScore) {
      return b.multipliedTotalScore - a.multipliedTotalScore;
    }
    return b.originalTotalScore - a.originalTotalScore;
  });
}
