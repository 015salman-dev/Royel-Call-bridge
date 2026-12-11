import { getCurrentWinningPlay, getLegalCards } from './engine.ts';
import { type Card, type GameState, type Rank, SUITS, type SeatIndex, type Suit, TRUMP_SUIT } from './types.ts';

function countSuit(hand: Card[], suit: Suit): Card[] {
  return hand.filter((c) => c.suit === suit).sort((a, b) => b.rank - a.rank);
}

/**
 * Intelligent Call Bridge bidding estimator (returns 1..8).
 * Evaluates trump strength, length, high side-suit winners, and ruffing voids.
 */
export function chooseBotBid(hand: Card[]): number {
  let expectedTricks = 0;

  const spades = countSuit(hand, TRUMP_SUIT);
  const spadeRanks = new Set(spades.map((c) => c.rank));

  if (spadeRanks.has(14)) expectedTricks += 1.0;
  if (spadeRanks.has(13)) expectedTricks += spades.length >= 2 ? 0.9 : 0.65;
  if (spadeRanks.has(12)) expectedTricks += spades.length >= 3 ? 0.7 : 0.35;
  if (spadeRanks.has(11)) expectedTricks += spades.length >= 4 ? 0.45 : 0.15;

  // Extra trump length beyond 3 almost always scores tricks
  if (spades.length >= 4) {
    expectedTricks += (spades.length - 3) * 0.65;
  }

  for (const suit of SUITS) {
    if (suit === TRUMP_SUIT) continue;
    const suitCards = countSuit(hand, suit);
    const len = suitCards.length;

    if (len === 0 && spades.length >= 3) {
      expectedTricks += 0.55;
      continue;
    }
    if (len === 1 && spades.length >= 3 && suitCards[0].rank < 14) {
      expectedTricks += 0.3;
    }

    const ranks = new Set(suitCards.map((c) => c.rank));
    if (ranks.has(14)) {
      expectedTricks += len <= 5 ? 0.95 : 0.75;
    }
    if (ranks.has(13) && len >= 2) {
      expectedTricks += len <= 4 ? 0.65 : 0.45;
    }
    if (ranks.has(12) && len >= 3) {
      expectedTricks += len <= 4 ? 0.3 : 0.15;
    }
  }

  const bid = Math.round(expectedTricks - 0.15);
  return Math.max(1, Math.min(8, bid));
}

function getRemainingHigherCardsCount(
  card: Card,
  hand: Card[],
  playedCards: Card[]
): number {
  const seen = new Set<string>([
    ...hand.map((c) => c.id),
    ...playedCards.map((c) => c.id),
  ]);
  let higherUnseen = 0;
  for (let r = card.rank + 1; r <= 14; r++) {
    const id = `${card.suit}-${r as Rank}`;
    if (!seen.has(id)) {
      higherUnseen++;
    }
  }
  return higherUnseen;
}

function isMasterCard(card: Card, hand: Card[], playedCards: Card[]): boolean {
  return getRemainingHigherCardsCount(card, hand, playedCards) === 0;
}

function cardBeatsPlay(candidate: Card, targetCard: Card, ledSuit: Suit): boolean {
  if (candidate.suit === TRUMP_SUIT && targetCard.suit !== TRUMP_SUIT) return true;
  if (candidate.suit === TRUMP_SUIT && targetCard.suit === TRUMP_SUIT) {
    return candidate.rank > targetCard.rank;
  }
  if (targetCard.suit === TRUMP_SUIT) return false;
  if (candidate.suit === ledSuit && targetCard.suit === ledSuit) {
    return candidate.rank > targetCard.rank;
  }
  return false;
}

/**
 * Intelligent Call Bridge card-playing AI.
 * Tracks played cards, bid targets, trump conservation, and cheapest-win / safe-dump logic.
 */
export function chooseBotCard(state: GameState, seat: SeatIndex): Card {
  const player = state.players[seat];
  const hand = player.hand;
  const legal = getLegalCards(hand, state.currentTrick);

  if (legal.length === 1) return legal[0];

  const bid = player.bid ?? 1;
  const tricksNeeded = Math.max(0, bid - player.tricksWon);
  const wantsTrick = tricksNeeded > 0;

  // Leading a trick
  if (state.currentTrick.length === 0) {
    const nonSpades = legal.filter((c) => c.suit !== TRUMP_SUIT);
    const spades = legal.filter((c) => c.suit === TRUMP_SUIT);

    // Cash guaranteed side-suit masters first when needing tricks
    if (wantsTrick) {
      const sideMasters = nonSpades
        .filter((c) => isMasterCard(c, hand, state.playedCards))
        .sort((a, b) => b.rank - a.rank);
      if (sideMasters.length > 0) return sideMasters[0];

      // Pull trumps if holding master spade and strong trump length
      const spadeMasters = spades.filter((c) => isMasterCard(c, hand, state.playedCards));
      if (spadeMasters.length > 0 && spades.length >= 3) {
        return spadeMasters[0];
      }
    }

    // Otherwise lead low from a side suit (prefer short suits to create ruffing voids if wanting tricks)
    if (nonSpades.length > 0) {
      const bySuit = new Map<Suit, Card[]>();
      for (const c of nonSpades) {
        const list = bySuit.get(c.suit) ?? [];
        list.push(c);
        bySuit.set(c.suit, list);
      }
      const candidates = [...nonSpades].sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        const lenA = bySuit.get(a.suit)!.length;
        const lenB = bySuit.get(b.suit)!.length;
        return wantsTrick ? lenA - lenB : lenB - lenA;
      });
      return candidates[0];
    }

    // Only spades left
    const sortedSpades = [...spades].sort((a, b) => a.rank - b.rank);
    return wantsTrick ? sortedSpades[sortedSpades.length - 1] : sortedSpades[0];
  }

  // Following in a trick
  const ledSuit = state.currentTrick[0].card.suit;
  const winningPlay = getCurrentWinningPlay(state.currentTrick)!;
  const isLastSeat = state.currentTrick.length === 3;

  const winningLegal = legal
    .filter((c) => cardBeatsPlay(c, winningPlay.card, ledSuit))
    .sort((a, b) => {
      // Prefer non-spade winners over spending spades, and lowest rank among winners
      if (a.suit !== b.suit) {
        return a.suit === TRUMP_SUIT ? 1 : -1;
      }
      return a.rank - b.rank;
    });

  const losingLegal = legal
    .filter((c) => !cardBeatsPlay(c, winningPlay.card, ledSuit))
    .sort((a, b) => {
      // Prefer shedding non-spades, lowest rank first
      if (a.suit !== b.suit) {
        return a.suit === TRUMP_SUIT ? 1 : -1;
      }
      return a.rank - b.rank;
    });

  if (wantsTrick) {
    if (winningLegal.length > 0) {
      if (isLastSeat) {
        // Guaranteed win with the cheapest winning card
        return winningLegal[0];
      }
      // 2nd or 3rd seat: win with master or strongest available of the winning suit if affordable
      const masterWin = winningLegal.find((c) => isMasterCard(c, hand, state.playedCards));
      if (masterWin) return masterWin;
      return winningLegal[0];
    }
    // Cannot win: dump lowest non-trump card
    return losingLegal[0];
  }

  // Already met bid: avoid over-committing trumps or high cards
  if (losingLegal.length > 0) {
    return losingLegal[0];
  }
  return winningLegal[0];
}
