import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_MAX_LENGTH,
  ChatRateLimiter,
  QUICK_EMOJIS,
  formatChatTime,
  isQuickEmoji,
  pushSeatReaction,
  removeSeatReaction,
  sanitizeChatMessage,
} from './chat.ts';

test('sanitizeChatMessage strips control chars, collapses whitespace, and enforces 120 char limit', () => {
  const dirty = '  Hello\u0007   world\n\t!  ' + 'a'.repeat(150);
  const clean = sanitizeChatMessage(dirty);
  assert.equal(clean.length, CHAT_MAX_LENGTH);
  assert.ok(clean.startsWith('Hello world ! a'));
});

test('isQuickEmoji validates supported emoji reactions', () => {
  for (const emoji of QUICK_EMOJIS) {
    assert.equal(isQuickEmoji(emoji), true);
  }
  assert.equal(isQuickEmoji('not-an-emoji'), false);
});

test('formatChatTime formats HH:MM reliably', () => {
  const ts = new Date(2026, 0, 1, 9, 5, 0).getTime();
  assert.equal(formatChatTime(ts), '09:05');
});

test('ChatRateLimiter enforces min gap, sliding window, and duplicate spam protection', () => {
  const limiter = new ChatRateLimiter();
  const base = 1_000_000;

  assert.equal(limiter.checkAndRecord('u1', 'Nice!', base).allowed, true);
  // Too fast (< 700ms)
  const fast = limiter.checkAndRecord('u1', 'Wow', base + 200);
  assert.equal(fast.allowed, false);
  assert.ok(fast.retryAfterMs > 0);

  // Send 4 more distinct messages spaced 800ms apart (total 5 in window)
  assert.equal(limiter.checkAndRecord('u1', 'Msg 2', base + 800).allowed, true);
  assert.equal(limiter.checkAndRecord('u1', 'Msg 3', base + 1600).allowed, true);
  assert.equal(limiter.checkAndRecord('u1', 'Msg 4', base + 2400).allowed, true);
  assert.equal(limiter.checkAndRecord('u1', 'Msg 5', base + 3200).allowed, true);

  // 6th within 6000ms window should be blocked
  const overWindow = limiter.checkAndRecord('u1', 'Msg 6', base + 4000);
  assert.equal(overWindow.allowed, false);

  // Duplicate spam guard on separate user
  assert.equal(limiter.checkAndRecord('u2', '👏', base).allowed, true);
  assert.equal(limiter.checkAndRecord('u2', '👏', base + 1000).allowed, true);
  const dupBlocked = limiter.checkAndRecord('u2', '👏', base + 2000);
  assert.equal(dupBlocked.allowed, false);
});

test('pushSeatReaction stacks up to 2 distinct reactions and replaces identical consecutive ones', () => {
  let list = pushSeatReaction(undefined, { id: '1', text: '🔥', emoji: '🔥' });
  assert.equal(list.length, 1);

  // Identical consecutive reaction replaces instead of duplicating
  list = pushSeatReaction(list, { id: '2', text: '🔥', emoji: '🔥' });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '2');

  // Second distinct reaction stacks cleanly
  list = pushSeatReaction(list, { id: '3', text: 'Nice play!' });
  assert.equal(list.length, 2);
  assert.deepEqual(
    list.map((r) => r.id),
    ['2', '3']
  );

  // Third distinct reaction trims oldest to keep max 2
  list = pushSeatReaction(list, { id: '4', text: '👏', emoji: '👏' });
  assert.equal(list.length, 2);
  assert.deepEqual(
    list.map((r) => r.id),
    ['3', '4']
  );

  // Removing by ID cleans up cleanly
  const afterRemove = removeSeatReaction(list, '3');
  assert.equal(afterRemove?.length, 1);
  assert.equal(removeSeatReaction(afterRemove, '4'), undefined);
});

