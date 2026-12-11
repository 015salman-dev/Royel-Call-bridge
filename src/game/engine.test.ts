import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBid,
  applyCardPlay,
  calculateRoundScore,
  createDeck,
  createInitialGameState,
  dealHands,
  evaluateMatchCompletion,
  getCurrentWinningPlay,
  getLegalCards,
  isBalancedDeal,
  isBalancedHand,
  resolveCompletedTrick,
  startNextRound,
} from './engine';
import { chooseBotBid, chooseBotCard } from './ai';
import { Card, SeatIndex, TrickPlay } from './types';

function c(suit: Card['suit'], rank: Card['rank']): Card {
  return { id: `${suit}-${rank}`, suit, rank };
}

test('standard 52-card deck deals 13 unique cards to 4 players', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  const hands = dealHands();
  assert.equal(hands.length, 4);
  const seen = new Set<string>();
  for (const h of hands) {
    assert.equal(h.length, 13);
    for (const card of h) {
      assert.equal(seen.has(card.id), false);
      seen.add(card.id);
    }
  }
  assert.equal(seen.size, 52);
});

test('balanced deal check rejects extreme honor or suit distributions and dealHands produces varied balanced deals', () => {
  // Void in diamonds -> rejected
  assert.equal(
    isBalancedHand([
      c('spades', 14), c('spades', 10), c('spades', 7), c('spades', 4), c('spades', 2),
      c('hearts', 13), c('hearts', 9), c('hearts', 6), c('hearts', 3),
      c('clubs', 12), c('clubs', 8), c('clubs', 5), c('clubs', 2),
    ]),
    false
  );

  // 8 spades in one hand -> rejected
  assert.equal(
    isBalancedHand([
      c('spades', 14), c('spades', 10), c('spades', 9), c('spades', 8),
      c('spades', 7), c('spades', 6), c('spades', 5), c('spades', 4),
      c('hearts', 13), c('hearts', 3),
      c('clubs', 12), c('clubs', 2),
      c('diamonds', 4),
    ]),
    false
  );

  // 7 high honor cards (J/Q/K/A) -> rejected
  assert.equal(
    isBalancedHand([
      c('spades', 14), c('spades', 13), c('spades', 4),
      c('hearts', 14), c('hearts', 12), c('hearts', 5),
      c('clubs', 14), c('clubs', 11), c('clubs', 6), c('clubs', 2),
      c('diamonds', 13), c('diamonds', 8), c('diamonds', 3),
    ]),
    false
  );

  // Natural balanced 13-card hand -> accepted
  assert.equal(
    isBalancedHand([
      c('spades', 14), c('spades', 9), c('spades', 4),
      c('hearts', 13), c('hearts', 8), c('hearts', 5),
      c('clubs', 12), c('clubs', 7), c('clubs', 3),
      c('diamonds', 10), c('diamonds', 6), c('diamonds', 4), c('diamonds', 2),
    ]),
    true
  );

  // If the first Fisher-Yates pass produces an unshuffled 13-card-per-suit deal, dealHands re-shuffles
  let callCount = 0;
  const mockRng = () => {
    callCount += 1;
    // First 51 calls keep Fisher-Yates swaps as identity (j === i), producing 4 single-suit 13-card hands
    if (callCount <= 51) return 0.999999;
    return Math.random();
  };
  const recoveredHands = dealHands(mockRng);
  assert.equal(isBalancedDeal(recoveredHands), true);
  assert.ok(callCount > 51);

  // Verify 200 real deals remain balanced and varied
  const spadeCounts = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const hands = dealHands();
    assert.equal(isBalancedDeal(hands), true);
    spadeCounts.add(hands[0].filter((card) => card.suit === 'spades').length);
  }
  assert.ok(spadeCounts.size >= 4, 'Balanced dealing should still produce varied hand shapes');
});

test('legal play enforces follow-suit and must-beat rule in led suit', () => {
  const trick: TrickPlay[] = [
    { seat: 0, card: c('hearts', 10) },
    { seat: 1, card: c('hearts', 12) },
  ];
  const hand = [c('hearts', 7), c('hearts', 13), c('hearts', 14), c('spades', 2)];
  const legal = getLegalCards(hand, trick);
  assert.deepEqual(
    legal.map((x) => x.id).sort(),
    ['hearts-13', 'hearts-14'].sort()
  );
});

test('legal play allows any led-suit card if trick was already trumped by spade', () => {
  const trick: TrickPlay[] = [
    { seat: 0, card: c('hearts', 13) },
    { seat: 1, card: c('spades', 3) },
  ];
  const hand = [c('hearts', 5), c('hearts', 14), c('spades', 10)];
  const legal = getLegalCards(hand, trick);
  assert.deepEqual(
    legal.map((x) => x.id).sort(),
    ['hearts-14', 'hearts-5'].sort()
  );
});

test('legal play requires beating spade when void in led suit', () => {
  const trick: TrickPlay[] = [
    { seat: 0, card: c('diamonds', 11) },
    { seat: 1, card: c('spades', 7) },
  ];
  const hand = [c('spades', 4), c('spades', 9), c('clubs', 14)];
  const legal = getLegalCards(hand, trick);
  assert.deepEqual(
    legal.map((x) => x.id),
    ['spades-9']
  );

  // If only lower spade and non-spades, any card is legal
  const handNoBeatingSpade = [c('spades', 4), c('clubs', 14), c('hearts', 2)];
  const legalAny = getLegalCards(handNoBeatingSpade, trick);
  assert.equal(legalAny.length, 3);
});

test('trick winner picks highest spade over higher non-spade', () => {
  const trick: TrickPlay[] = [
    { seat: 0, card: c('hearts', 14) },
    { seat: 1, card: c('spades', 2) },
    { seat: 2, card: c('hearts', 13) },
    { seat: 3, card: c('spades', 5) },
  ];
  const winner = getCurrentWinningPlay(trick);
  assert.equal(winner?.seat, 3);
  assert.equal(winner?.card.id, 'spades-5');
});

test('scoring computes original and multiplied score separately', () => {
  // Made bid 3 with 5 tricks -> 3.2 original, x3 -> 9.6 multiplied
  const made = calculateRoundScore(3, 5, 3);
  assert.equal(made.made, true);
  assert.equal(made.originalScore, 3.2);
  assert.equal(made.multipliedScore, 9.6);

  // Failed bid 4 with 3 tricks -> -4 original, x5 -> -20 multiplied
  const failed = calculateRoundScore(4, 3, 5);
  assert.equal(failed.made, false);
  assert.equal(failed.originalScore, -4);
  assert.equal(failed.multipliedScore, -20);
});

test('full simulated 2-round AI bot game completes cleanly with valid scores', () => {
  let state = createInitialGameState({
    mode: 'offline',
    multiplier: 5,
    totalRounds: 2,
    playerProfiles: [
      { name: 'You', isBot: true },
      { name: 'West', isBot: true },
      { name: 'North', isBot: true },
      { name: 'East', isBot: true },
    ],
  });

  for (let round = 1; round <= 2; round++) {
    assert.equal(state.phase, 'BIDDING');
    for (let i = 0; i < 4; i++) {
      const seat = state.turnSeat as SeatIndex;
      const bid = chooseBotBid(state.players[seat].hand);
      assert.ok(bid >= 1 && bid <= 8);
      state = applyBid(state, seat, bid);
    }
    assert.equal(state.phase, 'PLAYING');

    for (let trick = 1; trick <= 13; trick++) {
      for (let play = 0; play < 4; play++) {
        const seat = state.turnSeat;
        const card = chooseBotCard(state, seat);
        state = applyCardPlay(state, seat, card.id);
      }
      assert.equal(state.phase, 'TRICK_COMPLETE');
      state = resolveCompletedTrick(state);
    }

    if (round === 1) {
      assert.equal(state.phase, 'ROUND_SUMMARY');
      assert.equal(state.roundHistory.length, 1);
      state = startNextRound(state);
    } else {
      assert.equal(state.phase, 'MATCH_OVER');
      assert.equal(state.roundHistory.length, 2);
      assert.equal(state.matchEndReason, 'rounds_completed');
    }
  }

  for (const p of state.players) {
    assert.equal(
      Math.round(p.originalTotalScore * 5 * 10) / 10,
      p.multipliedTotalScore
    );
  }
});

test('dealer and starting bid/lead rotate sequentially left across rounds while trick winners lead next trick', () => {
  let state = createInitialGameState({
    mode: 'offline',
    multiplier: 1,
    totalRounds: 4,
    initialDealerSeat: 0,
    playerProfiles: [
      { name: 'You', isBot: true },
      { name: 'Bot Cyrus', isBot: true },
      { name: 'Bot Aria', isBot: true },
      { name: 'Bot Vance', isBot: true },
    ],
  });

  const expectedDealers: SeatIndex[] = [0, 1, 2, 3];
  const expectedFirstStarters: SeatIndex[] = [1, 2, 3, 0];

  for (let roundIdx = 0; roundIdx < 4; roundIdx++) {
    assert.equal(state.dealerSeat, expectedDealers[roundIdx]);
    assert.equal(state.phase, 'BIDDING');
    assert.equal(state.turnSeat, expectedFirstStarters[roundIdx]);

    for (let i = 0; i < 4; i++) {
      const expectedBidder = ((expectedFirstStarters[roundIdx] + i) % 4) as SeatIndex;
      assert.equal(state.turnSeat, expectedBidder);
      state = applyBid(state, expectedBidder, chooseBotBid(state.players[expectedBidder].hand));
    }

    assert.equal(state.phase, 'PLAYING');
    // Left of dealer leads Trick 1
    assert.equal(state.turnSeat, expectedFirstStarters[roundIdx]);

    for (let trick = 1; trick <= 13; trick++) {
      for (let play = 0; play < 4; play++) {
        const seat = state.turnSeat;
        const card = chooseBotCard(state, seat);
        state = applyCardPlay(state, seat, card.id);
      }
      assert.equal(state.phase, 'TRICK_COMPLETE');
      const trickWinner = state.lastCompletedTrick!.winnerSeat;
      state = resolveCompletedTrick(state);
      if (trick < 13) {
        assert.equal(state.phase, 'PLAYING');
        assert.equal(state.turnSeat, trickWinner);
      }
    }

    if (roundIdx < 3) {
      assert.equal(state.phase, 'ROUND_SUMMARY');
      state = startNextRound(state);
    } else {
      assert.equal(state.phase, 'MATCH_OVER');
    }
  }
});

test('targetPoints ends match immediately on threshold cross or falls back to rounds_completed', () => {
  assert.deepEqual(
    evaluateMatchCompletion(
      [
        { multipliedTotalScore: 19.9 },
        { multipliedTotalScore: 12 },
        { multipliedTotalScore: 5 },
        { multipliedTotalScore: -4 },
      ],
      1,
      5,
      20
    ),
    { isMatchOver: false, matchEndReason: null }
  );

  assert.deepEqual(
    evaluateMatchCompletion(
      [
        { multipliedTotalScore: 20 },
        { multipliedTotalScore: 12 },
        { multipliedTotalScore: 5 },
        { multipliedTotalScore: -4 },
      ],
      1,
      5,
      20
    ),
    { isMatchOver: true, matchEndReason: 'target_reached' }
  );

  assert.deepEqual(
    evaluateMatchCompletion(
      [
        { multipliedTotalScore: 14 },
        { multipliedTotalScore: 12 },
        { multipliedTotalScore: 5 },
        { multipliedTotalScore: -4 },
      ],
      5,
      5,
      20
    ),
    { isMatchOver: true, matchEndReason: 'rounds_completed' }
  );

  // Rounds Only (targetPoints = null) never stops early regardless of score
  assert.deepEqual(
    evaluateMatchCompletion(
      [
        { multipliedTotalScore: 65 },
        { multipliedTotalScore: 12 },
        { multipliedTotalScore: 5 },
        { multipliedTotalScore: -4 },
      ],
      2,
      5,
      null
    ),
    { isMatchOver: false, matchEndReason: null }
  );

  // End-to-end simulation: 5x multiplier + 10-point target ends before 7 rounds
  let state = createInitialGameState({
    mode: 'offline',
    multiplier: 5,
    totalRounds: 7,
    targetPoints: 10,
    initialDealerSeat: 0,
    playerProfiles: [
      { name: 'You', isBot: true },
      { name: 'Bot Cyrus', isBot: true },
      { name: 'Bot Aria', isBot: true },
      { name: 'Bot Vance', isBot: true },
    ],
  });

  while (state.phase !== 'MATCH_OVER') {
    for (let i = 0; i < 4; i++) {
      state = applyBid(state, state.turnSeat, 1);
    }
    for (let trick = 1; trick <= 13; trick++) {
      for (let play = 0; play < 4; play++) {
        const seat = state.turnSeat;
        const card = chooseBotCard(state, seat);
        state = applyCardPlay(state, seat, card.id);
      }
      state = resolveCompletedTrick(state);
    }
    if (state.phase === 'ROUND_SUMMARY') {
      state = startNextRound(state);
    }
  }

  assert.equal(state.matchEndReason, 'target_reached');
  assert.ok(state.roundHistory.length < 7);
  assert.ok(state.players.some((p) => p.multipliedTotalScore >= 10));
});

