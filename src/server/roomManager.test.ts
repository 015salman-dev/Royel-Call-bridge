import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from './roomManager';

test('server room manager enforces hidden hands, multiplier, and reconnects', () => {
  const manager = new RoomManager();
  const room = manager.createRoom({
    uid: 'user-1',
    name: 'Alice',
    isPrivate: false,
    multiplier: 3,
    totalRounds: 3,
  });

  assert.equal(room.multiplier, 3);
  assert.equal(room.roomCode.length, 6);

  const joined = manager.joinRoom({
    roomCode: room.roomCode,
    uid: 'user-2',
    name: 'Bob',
  });
  assert.equal(joined.reconnected, false);
  assert.equal(joined.room.seats[1].uid, 'user-2');

  // Non-host cannot start
  assert.throws(() => manager.startGame(room.roomCode, 'user-2'));

  // Host starts -> fills remaining 2 seats with bots and deals 13 cards
  manager.startGame(room.roomCode, 'user-1');

  const aliceSnap = manager.getSnapshotForUser(room.roomCode, 'user-1')!;
  assert.equal(aliceSnap.mySeat, 0);
  assert.equal(aliceSnap.gameState?.players[0].hand.length, 13);
  assert.equal(aliceSnap.gameState?.players[1].hand.length, 0); // Hidden!
  assert.equal(aliceSnap.gameState?.players[1].handCount, 13);

  // Disconnect Bob & reconnect -> gets same seat and cards back
  manager.markDisconnected('user-2');
  assert.equal(room.seats[1].connected, false);

  const rejoined = manager.joinRoom({
    roomCode: room.roomCode,
    uid: 'user-2',
    name: 'Bob',
  });
  assert.equal(rejoined.reconnected, true);
  assert.equal(room.seats[1].connected, true);

  const bobSnap = manager.getSnapshotForUser(room.roomCode, 'user-2')!;
  assert.equal(bobSnap.mySeat, 1);
  assert.equal(bobSnap.gameState?.players[1].hand.length, 13);

  manager.dispose();
});

test('server room manager enforces 120-char chat limit, quick emojis, and rate limiting', () => {
  const manager = new RoomManager();
  const room = manager.createRoom({
    uid: 'host-1',
    name: 'Host',
    isPrivate: true,
    multiplier: 2,
    totalRounds: 3,
  });

  // 120 char cap
  const longText = 'x'.repeat(160);
  const longMsg = manager.addChatMessage(room.roomCode, 'host-1', longText);
  assert.equal(longMsg.text.length, 120);
  assert.equal(longMsg.seat, 0);

  // Reject unsupported emoji
  assert.throws(() => manager.addChatMessage(room.roomCode, 'host-1', '', '💩'));

  // Reject spam within min gap (<700ms)
  assert.throws(() => manager.addChatMessage(room.roomCode, 'host-1', '', '🔥'));

  manager.dispose();
});

test('server room manager defaults online targetPoints to 20 and propagates host updates to GameState', () => {
  const manager = new RoomManager();
  const room = manager.createRoom({
    uid: 'host-t',
    name: 'Host',
    isPrivate: false,
    multiplier: 2,
    totalRounds: 5,
  });

  assert.equal(room.targetPoints, 20);
  assert.equal(room.entryStake, 100);
  const listed = manager.listPublicRooms().find((r) => r.roomCode === room.roomCode);
  assert.equal(listed?.targetPoints, 20);
  assert.equal(listed?.entryStake, 100);

  manager.updateRoomSettings(room.roomCode, 'host-t', { targetPoints: 30, entryStake: 250 });
  assert.equal(room.targetPoints, 30);
  assert.equal(room.entryStake, 250);

  manager.startGame(room.roomCode, 'host-t');
  const snap = manager.getSnapshotForUser(room.roomCode, 'host-t')!;
  assert.equal(snap.targetPoints, 30);
  assert.equal(snap.entryStake, 250);
  assert.equal(snap.gameState?.targetPoints, 30);
  assert.equal(snap.gameState?.entryStake, 250);

  manager.dispose();
});

test('publicMatchmaking sequentially seats opponents, runs 3s countdown, and starts match', async () => {
  const countdownEvents: Array<number | null> = [];
  const statuses: string[] = [];

  const manager = new RoomManager(
    (updatedRoom) => {
      countdownEvents.push(updatedRoom.countdownSeconds);
      statuses.push(updatedRoom.status);
    },
    {
      p2DelayRangeSec: [0, 0],
      p3DelayRangeSec: [0, 0],
      p4DelayRangeSec: [0, 0],
      countdownSeconds: 3,
      countdownStepMs: 15,
    }
  );

  // Override schedule timing via fast sequential checks using explicit delays
  const { room } = manager.publicMatchmaking({
    uid: 'mm-host',
    name: 'Salman',
    multiplier: 2,
    totalRounds: 5,
    targetPoints: 20,
    entryStake: 100,
  });

  assert.equal(room.isMatchmaking, true);
  assert.equal(room.seats.filter((s) => Boolean(s.uid)).length, 1);

  await new Promise((resolve) => setTimeout(resolve, 140));

  assert.equal(room.status, 'playing');
  assert.equal(room.countdownSeconds, null);
  assert.equal(room.seats.filter((s) => Boolean(s.uid)).length, 4);
  assert.equal(new Set(room.seats.map((s) => s.uid)).size, 4);
  assert.ok(countdownEvents.includes(3));
  assert.ok(countdownEvents.includes(2));
  assert.ok(countdownEvents.includes(1));
  assert.ok(statuses.includes('playing'));
  assert.equal(room.gameState?.players[0].hand.length, 13);

  manager.dispose();
});

