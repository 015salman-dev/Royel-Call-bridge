import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VOLUME, MAX_VOLUME, SoundEngine, VOLUME_STEP } from './sound';

test('SoundEngine tracks unmuted events and blocks all sound triggers while muted', () => {
  const engine = new SoundEngine();
  assert.equal(engine.isMuted(), false);
  assert.equal(engine.getVolume(), DEFAULT_VOLUME);

  engine.playShuffleDeal();
  engine.playBidClick();
  engine.playCardSnap();
  engine.playTrickWin(true);
  engine.playChatBubble(true);
  engine.playRoundEnd(true);
  engine.playMatchWin(true);

  const beforeMute = engine.getPlayedCounts();
  assert.deepEqual(beforeMute, {
    shuffleDeal: 1,
    cardSnap: 1,
    bidClick: 1,
    trickWin: 1,
    roundEnd: 1,
    matchWin: 1,
    chatBubble: 1,
  });

  // While muted, calling any sound method should not trigger audio playback counts
  engine.setMuted(true);
  assert.equal(engine.isMuted(), true);
  engine.playShuffleDeal();
  engine.playBidClick();
  engine.playCardSnap();
  engine.playTrickWin(false);
  engine.playChatBubble(false);
  engine.playRoundEnd(false);
  engine.playMatchWin(false);

  assert.deepEqual(engine.getPlayedCounts(), beforeMute);

  // Unmuting restores playback cleanly
  engine.setMuted(false);
  assert.equal(engine.isMuted(), false);
  engine.playChatBubble(true);
  assert.equal(engine.getPlayedCounts().chatBubble, 2);
});

test('SoundEngine defaults to 0.8 (80%), unmutes on direct setVolume(0.8), and steps up to 3.0x', () => {
  const engine = new SoundEngine();
  assert.equal(engine.getVolume(), 0.8);
  assert.equal(MAX_VOLUME, 3.0);
  assert.equal(VOLUME_STEP, 0.2);

  assert.equal(engine.stepVolume(VOLUME_STEP), 1.0);
  assert.equal(engine.stepVolume(VOLUME_STEP), 1.2);

  // Step up to max 3.0x clamp
  let v = engine.getVolume();
  for (let i = 0; i < 12; i++) {
    v = engine.stepVolume(VOLUME_STEP);
  }
  assert.equal(v, 3.0);
  assert.equal(engine.stepVolume(VOLUME_STEP), 3.0);

  // Step down cleanly to 0.0
  for (let i = 0; i < 16; i++) {
    v = engine.stepVolume(-VOLUME_STEP);
  }
  assert.equal(v, 0.0);
  assert.equal(engine.isMuted(), true);

  // Setting 0.8 directly unmutes and sets 80%
  assert.equal(engine.setVolume(0.8), 0.8);
  assert.equal(engine.isMuted(), false);

  // Direct setVolume clamps bounds cleanly
  assert.equal(engine.setVolume(4.2), 3.0);
  assert.equal(engine.setVolume(-0.4), 0.0);
  assert.equal(engine.isMuted(), true);
});
