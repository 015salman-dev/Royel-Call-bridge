import crypto from 'node:crypto';
import { chooseBotBid, chooseBotCard } from '../game/ai.ts';
import {
  applyBid,
  applyCardPlay,
  createInitialGameState,
  resolveCompletedTrick,
  startNextRound,
} from '../game/engine.ts';
import {
  CHAT_MAX_LENGTH,
  ChatRateLimiter,
  isQuickEmoji,
  sanitizeChatMessage,
  type TableChatMessage,
} from '../game/chat.ts';
import {
  DEFAULT_ENTRY_STAKE,
  normalizeEntryStake,
} from '../game/coins.ts';
import {
  BOT_PROFILES,
  getBotThinkDelayMs,
  getRandomDelay,
  pickBotProfiles,
} from '../game/botProfiles.ts';
import {
  type Card,
  DEFAULT_TARGET_POINTS,
  type GameState,
  type Multiplier,
  type SeatIndex,
  TARGET_POINT_PRESETS,
} from '../game/types.ts';

export interface RoomSeat {
  seat: SeatIndex;
  uid: string | null;
  name: string;
  avatar?: string;
  level?: number;
  winRate?: string;
  isBot: boolean;
  connected: boolean;
}

export type ChatMessage = TableChatMessage;

export interface PublicRoomSummary {
  roomCode: string;
  hostUid: string;
  hostName: string;
  isPrivate: boolean;
  multiplier: Multiplier;
  totalRounds: number;
  targetPoints: number | null;
  entryStake: number;
  humanCount: number;
  status: 'waiting' | 'playing' | 'finished';
  createdAt: number;
}

export interface SanitizedPlayer {
  seat: SeatIndex;
  uid?: string;
  name: string;
  avatar?: string;
  level?: number;
  winRate?: string;
  isBot: boolean;
  connected: boolean;
  handCount: number;
  hand: Card[]; // Only populated for the viewing player
  bid: number | null;
  tricksWon: number;
  originalTotalScore: number;
  multipliedTotalScore: number;
}

export interface SanitizedGameState extends Omit<GameState, 'players'> {
  players: [SanitizedPlayer, SanitizedPlayer, SanitizedPlayer, SanitizedPlayer];
}

export interface RoomClientSnapshot {
  roomCode: string;
  hostUid: string;
  isPrivate: boolean;
  multiplier: Multiplier;
  totalRounds: number;
  targetPoints: number | null;
  entryStake: number;
  status: 'waiting' | 'playing' | 'finished';
  isMatchmaking: boolean;
  countdownSeconds: number | null;
  seats: RoomSeat[];
  chat: ChatMessage[];
  mySeat: SeatIndex | null;
  gameState: SanitizedGameState | null;
}

export interface RoomManagerOptions {
  p2DelayRangeSec?: [number, number];
  p3DelayRangeSec?: [number, number];
  p4DelayRangeSec?: [number, number];
  countdownSeconds?: number;
  countdownStepMs?: number;
  rng?: () => number;
}

export interface ServerRoom {
  roomCode: string;
  hostUid: string;
  isPrivate: boolean;
  multiplier: Multiplier;
  totalRounds: number;
  targetPoints: number | null;
  entryStake: number;
  status: 'waiting' | 'playing' | 'finished';
  isMatchmaking: boolean;
  countdownSeconds: number | null;
  seats: [RoomSeat, RoomSeat, RoomSeat, RoomSeat];
  chat: ChatMessage[];
  gameState: GameState | null;
  lastInitialDealer?: SeatIndex;
  createdAt: number;
  pendingTimer: ReturnType<typeof setTimeout> | null;
  matchmakingTimers: ReturnType<typeof setTimeout>[];
  countdownInterval: ReturnType<typeof setInterval> | null;
}

const ALLOWED_MULTIPLIERS = new Set<number>([1, 2, 3, 5]);
const ALLOWED_ONLINE_TARGETS = new Set<number>(TARGET_POINT_PRESETS);

function normalizeOnlineTargetPoints(value: unknown): number {
  const num = Number(value);
  return ALLOWED_ONLINE_TARGETS.has(num) ? num : DEFAULT_TARGET_POINTS;
}

function generateRoomCode(existing: Map<string, ServerRoom>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function cleanText(input: string, maxLen: number): string {
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function sanitizeGameStateForUid(
  state: GameState,
  viewerUid: string
): SanitizedGameState {
  const players = state.players.map((p) => {
    const isSelf = p.uid === viewerUid;
    return {
      seat: p.seat,
      uid: p.uid,
      name: p.name,
      avatar: p.avatar,
      level: p.level,
      winRate: p.winRate,
      isBot: p.isBot,
      connected: p.connected,
      handCount: p.hand.length,
      hand: isSelf ? p.hand : [],
      bid: p.bid,
      tricksWon: p.tricksWon,
      originalTotalScore: p.originalTotalScore,
      multipliedTotalScore: p.multipliedTotalScore,
    };
  }) as [SanitizedPlayer, SanitizedPlayer, SanitizedPlayer, SanitizedPlayer];

  return {
    ...state,
    players,
  };
}

export class RoomManager {
  private rooms = new Map<string, ServerRoom>();
  private userToRoom = new Map<string, string>();
  private chatLimiter = new ChatRateLimiter();
  private onRoomUpdated?: (room: ServerRoom) => void;
  private p2DelayRange: [number, number];
  private p3DelayRange: [number, number];
  private p4DelayRange: [number, number];
  private countdownSecondsDefault: number;
  private countdownStepMs: number;
  private rng: () => number;

  constructor(
    onRoomUpdated?: (room: ServerRoom) => void,
    options: RoomManagerOptions = {}
  ) {
    this.onRoomUpdated = onRoomUpdated;
    this.p2DelayRange = options.p2DelayRangeSec ?? [7, 13];
    this.p3DelayRange = options.p3DelayRangeSec ?? [15, 21];
    this.p4DelayRange = options.p4DelayRangeSec ?? [23, 28];
    this.countdownSecondsDefault = options.countdownSeconds ?? 3;
    this.countdownStepMs = options.countdownStepMs ?? 1000;
    this.rng = options.rng ?? Math.random;
  }

  private emitRoomUpdate(room: ServerRoom): void {
    this.onRoomUpdated?.(room);
  }

  private clearTimer(room: ServerRoom): void {
    if (room.pendingTimer) {
      clearTimeout(room.pendingTimer);
      room.pendingTimer = null;
    }
  }

  private clearMatchmakingTimers(room: ServerRoom): void {
    for (const timer of room.matchmakingTimers) {
      clearTimeout(timer);
    }
    room.matchmakingTimers = [];
    if (room.countdownInterval) {
      clearInterval(room.countdownInterval);
      room.countdownInterval = null;
    }
  }

  private clearCountdown(room: ServerRoom): void {
    if (room.countdownInterval) {
      clearInterval(room.countdownInterval);
      room.countdownInterval = null;
    }
    room.countdownSeconds = null;
  }

  private pickAvailableBotProfile(room: ServerRoom) {
    const usedIds = new Set(room.seats.map((s) => s.uid).filter(Boolean));
    const available = BOT_PROFILES.filter((p) => !usedIds.has(p.id));
    if (available.length > 0) {
      return available[Math.floor(this.rng() * available.length)];
    }
    return pickBotProfiles(1, this.rng)[0];
  }

  public addBotPlayer(roomCode: string, seatNumber?: 2 | 3 | 4): boolean {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room || room.status !== 'waiting') return false;

    const preferredIdx = seatNumber ? ((seatNumber - 1) as SeatIndex) : null;
    const targetSeat =
      (preferredIdx !== null && !room.seats[preferredIdx]?.uid
        ? room.seats[preferredIdx]
        : undefined) ?? room.seats.find((s) => s.uid === null);

    if (!targetSeat) return false;

    const profile = this.pickAvailableBotProfile(room);
    targetSeat.uid = profile.id;
    targetSeat.name = profile.name;
    targetSeat.avatar = profile.avatar;
    targetSeat.level = profile.level;
    targetSeat.winRate = profile.winRate;
    targetSeat.isBot = profile.isBot;
    targetSeat.connected = true;

    room.chat.push({
      id: crypto.randomUUID(),
      seat: targetSeat.seat,
      senderName: 'System',
      text: `${profile.name} joined the table.`,
      timestamp: Date.now(),
      system: true,
    });
    this.emitRoomUpdate(room);
    return true;
  }

  public startCountdown(roomCode: string, seconds = this.countdownSecondsDefault): void {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room || room.status !== 'waiting') return;
    if (room.seats.some((s) => !s.uid)) return;

    this.clearCountdown(room);
    room.countdownSeconds = Math.max(1, Math.floor(seconds));
    room.chat.push({
      id: crypto.randomUUID(),
      seat: null,
      senderName: 'System',
      text: `Table full — match starting in ${room.countdownSeconds}s…`,
      timestamp: Date.now(),
      system: true,
    });
    this.emitRoomUpdate(room);

    room.countdownInterval = setInterval(() => {
      if (!this.rooms.has(room.roomCode) || room.status !== 'waiting') {
        this.clearCountdown(room);
        return;
      }
      if (room.seats.some((s) => !s.uid)) {
        this.clearCountdown(room);
        this.emitRoomUpdate(room);
        return;
      }
      const next = (room.countdownSeconds ?? 1) - 1;
      if (next <= 0) {
        this.clearCountdown(room);
        this.startGame(room.roomCode, room.hostUid);
      } else {
        room.countdownSeconds = next;
        this.emitRoomUpdate(room);
      }
    }, this.countdownStepMs);
  }

  private scheduleMatchmakingSequence(room: ServerRoom): void {
    this.clearMatchmakingTimers(room);
    room.isMatchmaking = true;

    const p2Delay = getRandomDelay(this.p2DelayRange[0], this.p2DelayRange[1], this.rng);
    const p3Delay = getRandomDelay(this.p3DelayRange[0], this.p3DelayRange[1], this.rng);
    const p4Delay = getRandomDelay(this.p4DelayRange[0], this.p4DelayRange[1], this.rng);

    const t2 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode) || room.status !== 'waiting') return;
      this.addBotPlayer(room.roomCode, 2);
      if (room.seats.every((s) => Boolean(s.uid)) && room.countdownSeconds === null) {
        this.clearMatchmakingTimers(room);
        this.startCountdown(room.roomCode, this.countdownSecondsDefault);
      }
    }, p2Delay);

    const t3 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode) || room.status !== 'waiting') return;
      this.addBotPlayer(room.roomCode, 3);
      if (room.seats.every((s) => Boolean(s.uid)) && room.countdownSeconds === null) {
        this.clearMatchmakingTimers(room);
        this.startCountdown(room.roomCode, this.countdownSecondsDefault);
      }
    }, p3Delay);

    const t4 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode) || room.status !== 'waiting') return;
      this.addBotPlayer(room.roomCode, 4);
      if (room.seats.every((s) => Boolean(s.uid)) && room.countdownSeconds === null) {
        this.startCountdown(room.roomCode, this.countdownSecondsDefault);
      }
    }, p4Delay);

    room.matchmakingTimers.push(t2, t3, t4);
  }

  public getRoom(roomCode: string): ServerRoom | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  public getUserRoomCode(uid: string): string | undefined {
    return this.userToRoom.get(uid);
  }

  public listPublicRooms(): PublicRoomSummary[] {
    const list: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.isPrivate || room.status === 'finished') continue;
      const humanCount = room.seats.filter((s) => s.uid && !s.isBot).length;
      const hasOpenSeat = room.seats.some((s) => !s.uid);
      if (room.status === 'waiting' && humanCount < 4 && hasOpenSeat) {
        list.push({
          roomCode: room.roomCode,
          hostUid: room.hostUid,
          hostName: room.seats[0]?.name || 'Host',
          isPrivate: room.isPrivate,
          multiplier: room.multiplier,
          totalRounds: room.totalRounds,
          targetPoints: room.targetPoints,
          entryStake: room.entryStake,
          humanCount,
          status: room.status,
          createdAt: room.createdAt,
        });
      }
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  public getSnapshotForUser(roomCode: string, uid: string): RoomClientSnapshot | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return null;
    const seatObj = room.seats.find((s) => s.uid === uid) ?? null;
    return {
      roomCode: room.roomCode,
      hostUid: room.hostUid,
      isPrivate: room.isPrivate,
      multiplier: room.multiplier,
      totalRounds: room.totalRounds,
      targetPoints: room.targetPoints,
      entryStake: room.entryStake,
      status: room.status,
      isMatchmaking: room.isMatchmaking,
      countdownSeconds: room.countdownSeconds,
      seats: room.seats,
      chat: room.chat.slice(-50),
      mySeat: seatObj ? seatObj.seat : null,
      gameState: room.gameState ? sanitizeGameStateForUid(room.gameState, uid) : null,
    };
  }

  public createRoom(params: {
    uid: string;
    name: string;
    isPrivate: boolean;
    multiplier: number;
    totalRounds: number;
    targetPoints?: number | null;
    entryStake?: number;
  }): ServerRoom {
    const cleanName = cleanText(params.name, 28) || 'Player';
    const multiplier: Multiplier = ALLOWED_MULTIPLIERS.has(params.multiplier)
      ? (params.multiplier as Multiplier)
      : 1;
    const totalRounds = Math.max(1, Math.min(10, Math.floor(params.totalRounds || 5)));
    const targetPoints = normalizeOnlineTargetPoints(params.targetPoints);
    const entryStake =
      params.entryStake !== undefined ? normalizeEntryStake(params.entryStake) : DEFAULT_ENTRY_STAKE;

    // Leave any prior waiting room
    const prevCode = this.userToRoom.get(params.uid);
    if (prevCode) {
      this.leaveRoom(prevCode, params.uid);
    }

    const roomCode = generateRoomCode(this.rooms);
    const seats: [RoomSeat, RoomSeat, RoomSeat, RoomSeat] = [
      { seat: 0, uid: params.uid, name: cleanName, isBot: false, connected: true },
      { seat: 1, uid: null, name: 'Open Seat', isBot: false, connected: false },
      { seat: 2, uid: null, name: 'Open Seat', isBot: false, connected: false },
      { seat: 3, uid: null, name: 'Open Seat', isBot: false, connected: false },
    ];

    const stakeText = entryStake > 0 ? `Stake ${entryStake} Coins` : 'Free Table';
    const room: ServerRoom = {
      roomCode,
      hostUid: params.uid,
      isPrivate: Boolean(params.isPrivate),
      multiplier,
      totalRounds,
      targetPoints,
      entryStake,
      status: 'waiting',
      isMatchmaking: false,
      countdownSeconds: null,
      seats,
      chat: [
        {
          id: crypto.randomUUID(),
          seat: null,
          senderName: 'System',
          text: `${cleanName} created room ${roomCode} (${multiplier}x score multiplier · Target ${targetPoints} pts · ${stakeText}).`,
          timestamp: Date.now(),
          system: true,
        },
      ],
      gameState: null,
      createdAt: Date.now(),
      pendingTimer: null,
      matchmakingTimers: [],
      countdownInterval: null,
    };

    this.rooms.set(roomCode, room);
    this.userToRoom.set(params.uid, roomCode);
    this.emitRoomUpdate(room);
    return room;
  }

  public joinRoom(params: {
    roomCode: string;
    uid: string;
    name: string;
  }): { room: ServerRoom; reconnected: boolean } {
    const code = cleanText(params.roomCode, 12).toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      throw new Error(`Room ${code} not found`);
    }

    const cleanName = cleanText(params.name, 28) || 'Player';

    // Check reconnect first
    const existingSeat = room.seats.find((s) => s.uid === params.uid);
    if (existingSeat) {
      existingSeat.connected = true;
      existingSeat.name = cleanName;
      if (room.gameState) {
        const gsPlayer = room.gameState.players[existingSeat.seat];
        gsPlayer.connected = true;
        gsPlayer.name = cleanName;
      }
      this.userToRoom.set(params.uid, code);
      room.chat.push({
        id: crypto.randomUUID(),
        seat: existingSeat.seat,
        senderName: 'System',
        text: `${cleanName} reconnected to Seat ${existingSeat.seat + 1}.`,
        timestamp: Date.now(),
        system: true,
      });
      this.emitRoomUpdate(room);
      return { room, reconnected: true };
    }

    if (room.status !== 'waiting') {
      throw new Error('Match already in progress');
    }

    const openSeat = room.seats.find((s) => s.uid === null && !s.isBot);
    if (!openSeat) {
      throw new Error('Room is full');
    }

    const prevCode = this.userToRoom.get(params.uid);
    if (prevCode && prevCode !== code) {
      this.leaveRoom(prevCode, params.uid);
    }

    openSeat.uid = params.uid;
    openSeat.name = cleanName;
    openSeat.isBot = false;
    openSeat.connected = true;
    this.userToRoom.set(params.uid, code);

    room.chat.push({
      id: crypto.randomUUID(),
      seat: openSeat.seat,
      senderName: 'System',
      text: `${cleanName} joined the table.`,
      timestamp: Date.now(),
      system: true,
    });
    this.emitRoomUpdate(room);
    if (room.isMatchmaking && room.seats.every((s) => Boolean(s.uid)) && room.countdownSeconds === null) {
      this.clearMatchmakingTimers(room);
      this.startCountdown(room.roomCode, this.countdownSecondsDefault);
    }
    return { room, reconnected: false };
  }

  public publicMatchmaking(params: {
    uid: string;
    name: string;
    multiplier: Multiplier;
    totalRounds: number;
    targetPoints?: number | null;
    entryStake?: number;
  }): { room: ServerRoom; reconnected: boolean; created: boolean } {
    const existingCode = this.userToRoom.get(params.uid);
    if (existingCode && this.rooms.has(existingCode)) {
      const existing = this.rooms.get(existingCode)!;
      if (existing.status !== 'finished') {
        return { ...this.joinRoom({ roomCode: existingCode, uid: params.uid, name: params.name }), created: false };
      }
    }

    const targetPoints = normalizeOnlineTargetPoints(params.targetPoints);
    const entryStake =
      params.entryStake !== undefined ? normalizeEntryStake(params.entryStake) : DEFAULT_ENTRY_STAKE;
    const publicWaiting =
      this.listPublicRooms().find(
        (r) =>
          r.multiplier === params.multiplier &&
          r.targetPoints === targetPoints &&
          r.entryStake === entryStake &&
          r.humanCount < 4
      ) ??
      this.listPublicRooms().find(
        (r) => r.multiplier === params.multiplier && r.entryStake === entryStake && r.humanCount < 4
      ) ??
      this.listPublicRooms().find((r) => r.entryStake <= entryStake && r.humanCount < 4) ??
      this.listPublicRooms()[0];

    if (publicWaiting) {
      return {
        ...this.joinRoom({ roomCode: publicWaiting.roomCode, uid: params.uid, name: params.name }),
        created: false,
      };
    }

    const createdRoom = this.createRoom({
      uid: params.uid,
      name: params.name,
      isPrivate: false,
      multiplier: params.multiplier,
      totalRounds: params.totalRounds,
      targetPoints,
      entryStake,
    });
    this.scheduleMatchmakingSequence(createdRoom);
    this.emitRoomUpdate(createdRoom);
    return { room: createdRoom, reconnected: false, created: true };
  }

  public leaveRoom(roomCode: string, uid: string): void {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return;
    const seat = room.seats.find((s) => s.uid === uid);
    if (!seat) return;

    this.userToRoom.delete(uid);

    if (room.status === 'waiting' || room.status === 'finished') {
      const leavingName = seat.name;
      seat.uid = null;
      seat.name = 'Open Seat';
      seat.avatar = undefined;
      seat.level = undefined;
      seat.winRate = undefined;
      seat.isBot = false;
      seat.connected = false;

      if (room.countdownSeconds !== null) {
        this.clearCountdown(room);
      }

      const remainingHumans = room.seats.filter((s) => s.uid && !s.isBot);
      if (remainingHumans.length === 0) {
        this.clearMatchmakingTimers(room);
        this.clearTimer(room);
        this.rooms.delete(room.roomCode);
        return;
      }
      if (room.hostUid === uid) {
        room.hostUid = remainingHumans[0].uid!;
      }
      if (room.status === 'waiting') {
        room.chat.push({
          id: crypto.randomUUID(),
          seat: null,
          senderName: 'System',
          text: `${leavingName} left the lobby.`,
          timestamp: Date.now(),
          system: true,
        });
      }
      this.emitRoomUpdate(room);
      return;
    }

    // Active game: mark disconnected so user can reconnect!
    seat.connected = false;
    if (room.gameState) {
      room.gameState.players[seat.seat].connected = false;
    }
    this.emitRoomUpdate(room);
  }

  public markDisconnected(uid: string): ServerRoom | null {
    const code = this.userToRoom.get(uid);
    if (!code) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    const seat = room.seats.find((s) => s.uid === uid);
    if (!seat) return null;

    seat.connected = false;
    if (room.gameState) {
      room.gameState.players[seat.seat].connected = false;
    }
    room.chat.push({
      id: crypto.randomUUID(),
      seat: seat.seat,
      senderName: 'System',
      text: `${seat.name} disconnected (seat held for reconnect).`,
      timestamp: Date.now(),
      system: true,
    });
    this.emitRoomUpdate(room);
    return room;
  }

  public updateRoomSettings(
    roomCode: string,
    uid: string,
    settings: {
      multiplier?: number;
      isPrivate?: boolean;
      totalRounds?: number;
      targetPoints?: number | null;
      entryStake?: number;
    }
  ): ServerRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) throw new Error('Room not found');
    if (room.hostUid !== uid) throw new Error('Only the room creator can modify settings');
    if (room.status !== 'waiting') throw new Error('Cannot change settings after start');

    if (settings.multiplier !== undefined && ALLOWED_MULTIPLIERS.has(settings.multiplier)) {
      room.multiplier = settings.multiplier as Multiplier;
    }
    if (settings.isPrivate !== undefined) {
      room.isPrivate = Boolean(settings.isPrivate);
    }
    if (settings.totalRounds !== undefined) {
      room.totalRounds = Math.max(1, Math.min(10, Math.floor(settings.totalRounds)));
    }
    if (settings.targetPoints !== undefined) {
      const nextTarget = Number(settings.targetPoints);
      if (ALLOWED_ONLINE_TARGETS.has(nextTarget)) {
        room.targetPoints = nextTarget;
      }
    }
    if (settings.entryStake !== undefined) {
      room.entryStake = normalizeEntryStake(settings.entryStake);
    }
    this.emitRoomUpdate(room);
    return room;
  }

  public startGame(roomCode: string, requesterUid: string): ServerRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) throw new Error('Room not found');
    if (room.hostUid !== requesterUid) {
      throw new Error('Only the room creator can start the match');
    }
    if (room.status !== 'waiting') {
      throw new Error('Match already started');
    }

    this.clearMatchmakingTimers(room);
    room.isMatchmaking = false;
    room.countdownSeconds = null;

    const usedBotIds = new Set(room.seats.map((s) => s.uid).filter(Boolean));
    const freshBotPool = BOT_PROFILES.filter((p) => !usedBotIds.has(p.id));
    let botIdx = 0;
    for (const seat of room.seats) {
      if (!seat.uid) {
        const profile = freshBotPool[botIdx] ?? pickBotProfiles(1, this.rng)[0];
        botIdx++;
        seat.isBot = profile.isBot;
        seat.uid = profile.id;
        seat.name = profile.name;
        seat.avatar = profile.avatar;
        seat.level = profile.level;
        seat.winRate = profile.winRate;
        seat.connected = true;
      }
    }

    const initialDealer: SeatIndex =
      room.lastInitialDealer === undefined
        ? 0
        : (((room.lastInitialDealer + 1) % 4) as SeatIndex);
    room.lastInitialDealer = initialDealer;

    room.status = 'playing';
    room.gameState = createInitialGameState({
      matchId: `online_${room.roomCode}_${Date.now()}`,
      mode: 'online',
      roomCode: room.roomCode,
      multiplier: room.multiplier,
      totalRounds: room.totalRounds,
      targetPoints: room.targetPoints,
      entryStake: room.entryStake,
      initialDealerSeat: initialDealer,
      playerProfiles: [
        {
          name: room.seats[0].name,
          isBot: room.seats[0].isBot,
          uid: room.seats[0].uid ?? undefined,
          avatar: room.seats[0].avatar,
          level: room.seats[0].level,
          winRate: room.seats[0].winRate,
        },
        {
          name: room.seats[1].name,
          isBot: room.seats[1].isBot,
          uid: room.seats[1].uid ?? undefined,
          avatar: room.seats[1].avatar,
          level: room.seats[1].level,
          winRate: room.seats[1].winRate,
        },
        {
          name: room.seats[2].name,
          isBot: room.seats[2].isBot,
          uid: room.seats[2].uid ?? undefined,
          avatar: room.seats[2].avatar,
          level: room.seats[2].level,
          winRate: room.seats[2].winRate,
        },
        {
          name: room.seats[3].name,
          isBot: room.seats[3].isBot,
          uid: room.seats[3].uid ?? undefined,
          avatar: room.seats[3].avatar,
          level: room.seats[3].level,
          winRate: room.seats[3].winRate,
        },
      ],
    });

    const targetLabel = room.targetPoints ? ` · Target ${room.targetPoints} pts` : '';
    const stakeLabel = room.entryStake > 0 ? ` · Stake ${room.entryStake} Coins` : ' · Free Table';
    room.chat.push({
      id: crypto.randomUUID(),
      seat: null,
      senderName: 'System',
      text: `Match started · ${room.multiplier}x Score Multiplier · ${room.totalRounds} Rounds${targetLabel}${stakeLabel}`,
      timestamp: Date.now(),
      system: true,
    });

    this.emitRoomUpdate(room);
    this.scheduleNextAutomation(room);
    return room;
  }

  public submitBid(roomCode: string, uid: string, bid: number): ServerRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room || !room.gameState) throw new Error('Active match not found');
    const seatObj = room.seats.find((s) => s.uid === uid);
    if (!seatObj) throw new Error('Player is not seated in this room');

    room.gameState = applyBid(room.gameState, seatObj.seat, bid);
    this.emitRoomUpdate(room);
    this.scheduleNextAutomation(room);
    return room;
  }

  public submitPlayCard(roomCode: string, uid: string, cardId: string): ServerRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room || !room.gameState) throw new Error('Active match not found');
    const seatObj = room.seats.find((s) => s.uid === uid);
    if (!seatObj) throw new Error('Player is not seated in this room');

    room.gameState = applyCardPlay(room.gameState, seatObj.seat, cardId);
    this.emitRoomUpdate(room);
    this.scheduleNextAutomation(room);
    return room;
  }

  public advanceRound(roomCode: string, uid: string): ServerRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room || !room.gameState) throw new Error('Active match not found');
    const seatObj = room.seats.find((s) => s.uid === uid);
    if (!seatObj) throw new Error('Player is not seated in this room');

    if (room.gameState.phase === 'ROUND_SUMMARY') {
      room.gameState = startNextRound(room.gameState);
      this.emitRoomUpdate(room);
      this.scheduleNextAutomation(room);
    }
    return room;
  }

  public addChatMessage(
    roomCode: string,
    uid: string,
    rawText: string,
    rawEmoji?: string
  ): ChatMessage {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) throw new Error('Room not found');
    const seatObj = room.seats.find((s) => s.uid === uid);
    if (!seatObj) throw new Error('Must be in room to chat');

    let emoji: string | undefined;
    if (rawEmoji && rawEmoji.trim()) {
      const candidate = rawEmoji.trim();
      if (!isQuickEmoji(candidate)) {
        throw new Error('Unsupported emoji reaction');
      }
      emoji = candidate;
    }

    const text = sanitizeChatMessage(rawText ?? '', CHAT_MAX_LENGTH);
    if (!text && !emoji) throw new Error('Message cannot be empty');

    const rate = this.chatLimiter.checkAndRecord(
      `${room.roomCode}:${uid}`,
      emoji && !text ? emoji : `${emoji ?? ''}:${text}`
    );
    if (!rate.allowed) {
      throw new Error(rate.reason || 'Please slow down before sending again.');
    }

    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      seat: seatObj.seat,
      senderName: seatObj.name,
      text: text || emoji!,
      emoji,
      timestamp: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) {
      room.chat = room.chat.slice(-100);
    }
    this.emitRoomUpdate(room);
    return msg;
  }

  public scheduleNextAutomation(room: ServerRoom): void {
    this.clearTimer(room);
    const state = room.gameState;
    if (!state) return;

    if (state.phase === 'TRICK_COMPLETE') {
      room.pendingTimer = setTimeout(() => {
        if (!room.gameState || room.gameState.phase !== 'TRICK_COMPLETE') return;
        room.gameState = resolveCompletedTrick(room.gameState);
        if (room.gameState.phase === 'MATCH_OVER') {
          room.status = 'finished';
        }
        this.emitRoomUpdate(room);
        this.scheduleNextAutomation(room);
      }, 1100);
      return;
    }

    if (state.phase === 'BIDDING' || state.phase === 'PLAYING') {
      const activeSeat = room.seats[state.turnSeat];
      if (!activeSeat) return;

      if (activeSeat.isBot) {
        const delayMs = getBotThinkDelayMs(activeSeat.uid);
        room.pendingTimer = setTimeout(() => {
          if (!room.gameState) return;
          if (room.gameState.phase === 'BIDDING') {
            const bid = chooseBotBid(room.gameState.players[activeSeat.seat].hand);
            room.gameState = applyBid(room.gameState, activeSeat.seat, bid);
          } else if (room.gameState.phase === 'PLAYING') {
            const card = chooseBotCard(room.gameState, activeSeat.seat);
            room.gameState = applyCardPlay(room.gameState, activeSeat.seat, card.id);
          }
          this.emitRoomUpdate(room);
          this.scheduleNextAutomation(room);
        }, delayMs);
      } else if (!activeSeat.connected) {
        // Reconnect grace: if human disconnected, auto-play after 18s so match doesn't freeze
        room.pendingTimer = setTimeout(() => {
          if (!room.gameState) return;
          const currentActive = room.seats[room.gameState.turnSeat];
          if (!currentActive || currentActive.connected) return;
          if (room.gameState.phase === 'BIDDING') {
            const bid = chooseBotBid(room.gameState.players[currentActive.seat].hand);
            room.gameState = applyBid(room.gameState, currentActive.seat, bid);
          } else if (room.gameState.phase === 'PLAYING') {
            const card = chooseBotCard(room.gameState, currentActive.seat);
            room.gameState = applyCardPlay(room.gameState, currentActive.seat, card.id);
          }
          this.emitRoomUpdate(room);
          this.scheduleNextAutomation(room);
        }, 18000);
      }
    }
  }

  public dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearMatchmakingTimers(room);
      this.clearTimer(room);
    }
  }
}
