import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_PROFILES,
  getBotProfileById,
  getBotThinkDelayMs,
  getRandomDelay,
  pickBotProfiles,
} from './botProfiles';

test('botProfiles includes Rafiul Islam and Nadia Rahman with realistic metadata', () => {
  const rafiul = getBotProfileById('bot_101');
  assert.ok(rafiul);
  assert.equal(rafiul.name, 'Rafiul Islam');
  assert.equal(rafiul.avatar, '/avatars/user_12.png');
  assert.equal(rafiul.level, 14);
  assert.equal(rafiul.winRate, '54%');
  assert.equal(rafiul.isBot, true);
  assert.equal(rafiul.minDelayMs, 600);
  assert.equal(rafiul.maxDelayMs, 1800);

  const nadia = getBotProfileById('bot_102');
  assert.ok(nadia);
  assert.equal(nadia.name, 'Nadia Rahman');
  assert.equal(nadia.avatar, '/avatars/user_27.png');
  assert.equal(nadia.level, 9);
  assert.equal(nadia.winRate, '48%');
  assert.equal(nadia.isBot, true);
  assert.equal(nadia.minDelayMs, 700);
  assert.equal(nadia.maxDelayMs, 2000);

  for (const profile of BOT_PROFILES) {
    assert.equal(profile.isBot, true);
    assert.equal(/\bbot\b/i.test(profile.name), false);
  }
});

test('pickBotProfiles returns distinct profiles and getBotThinkDelayMs stays within bounds', () => {
  const picked = pickBotProfiles(3, () => 0.25);
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked.map((p) => p.id)).size, 3);

  assert.equal(getBotThinkDelayMs('bot_101', () => 0), 600);
  assert.equal(getBotThinkDelayMs('bot_101', () => 1), 1800);
  assert.equal(getBotThinkDelayMs('bot_102', () => 0.5), 1350);
  assert.equal(getBotThinkDelayMs('unknown_id', () => 0.5), 1200);
});

test('getRandomDelay returns whole-second delays in milliseconds within [min, max]', () => {
  assert.equal(getRandomDelay(7, 13, () => 0), 7000);
  assert.equal(getRandomDelay(7, 13, () => 0.9999), 13000);
  assert.equal(getRandomDelay(15, 21, () => 0), 15000);
  assert.equal(getRandomDelay(15, 21, () => 0.9999), 21000);
  assert.equal(getRandomDelay(23, 28, () => 0), 23000);
  assert.equal(getRandomDelay(23, 28, () => 0.9999), 28000);
});
