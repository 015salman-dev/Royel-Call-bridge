import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { type User, db, handleFirestoreError, OperationType } from '../firebase';
import { type Multiplier } from '../game/types';

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  avatarSeed: string;
  gamesPlayed: number;
  gamesWon: number;
  totalOriginalScore: number;
  totalMultipliedScore: number;
  bestMultipliedScore: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  soundEnabled: boolean;
  preferredMultiplier: Multiplier;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  gamesPlayed: number;
  gamesWon: number;
  totalMultipliedScore: number;
  bestMultipliedScore: number;
  winRate: number;
}

export interface MatchStandingItem {
  seat: number;
  name: string;
  isBot: boolean;
  originalScore: number;
  multipliedScore: number;
}

export interface MatchRecord {
  matchId: string;
  ownerId: string;
  mode: 'offline' | 'online';
  roomCode: string;
  multiplier: Multiplier;
  roundsCount: number;
  winnerName: string;
  winnerSeat: number;
  playerSeat: number;
  playerOriginalScore: number;
  playerMultipliedScore: number;
  entryStake?: number;
  coinsAwarded?: number;
  netCoins?: number;
  standings: MatchStandingItem[];
  createdAtMs?: number;
}

export interface RoomDirectoryItem {
  roomCode: string;
  hostId: string;
  hostName: string;
  isPrivate: boolean;
  multiplier: Multiplier;
  roundsCount: number;
  playerCount: number;
  status: 'waiting' | 'playing' | 'finished';
}

const LOCAL_HISTORY_KEY = 'callbridge_local_history_v1';
const LOCAL_PROFILE_KEY = 'callbridge_local_profile_v1';

export function sanitizeDisplayName(name: string | null | undefined, fallback = 'Player'): string {
  const clean = (name ?? '').trim().replace(/\s+/g, ' ');
  return (clean || fallback).slice(0, 32);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function loadLocalMatchHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalMatchHistory(record: MatchRecord): void {
  try {
    const existing = loadLocalMatchHistory().filter((r) => r.matchId !== record.matchId);
    const updated = [record, ...existing].slice(0, 30);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalProfile(): UserPublicProfile {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (raw) {
      return JSON.parse(raw) as UserPublicProfile;
    }
  } catch {
    // ignore
  }
  return {
    uid: 'guest-local',
    displayName: 'Player',
    avatarSeed: 'royal-spade',
    gamesPlayed: 0,
    gamesWon: 0,
    totalOriginalScore: 0,
    totalMultipliedScore: 0,
    bestMultipliedScore: 0,
  };
}

export function updateLocalProfileWithMatch(
  playerName: string,
  won: boolean,
  originalScore: number,
  multipliedScore: number
): UserPublicProfile {
  const current = loadLocalProfile();
  const next: UserPublicProfile = {
    ...current,
    displayName: sanitizeDisplayName(playerName, current.displayName),
    gamesPlayed: current.gamesPlayed + 1,
    gamesWon: current.gamesWon + (won ? 1 : 0),
    totalOriginalScore: round1(current.totalOriginalScore + originalScore),
    totalMultipliedScore: round1(current.totalMultipliedScore + multipliedScore),
    bestMultipliedScore:
      current.gamesPlayed === 0
        ? multipliedScore
        : Math.max(current.bestMultipliedScore, multipliedScore),
  };
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export async function ensureUserProfile(user: User): Promise<{
  publicProfile: UserPublicProfile;
  privateInfo: UserPrivateInfo;
} | null> {
  if (!user.emailVerified) return null;
  const uid = user.uid;
  const publicPath = `users/${uid}/public/profile`;
  const privatePath = `users/${uid}/private/info`;
  const publicRef = doc(db, 'users', uid, 'public', 'profile');
  const privateRef = doc(db, 'users', uid, 'private', 'info');

  let publicSnap;
  try {
    publicSnap = await getDoc(publicRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  let publicProfile: UserPublicProfile;
  if (!publicSnap.exists()) {
    const displayName = sanitizeDisplayName(user.displayName, 'Card Master');
    const payload = {
      uid,
      displayName,
      avatarSeed: uid.slice(0, 16),
      gamesPlayed: 0,
      gamesWon: 0,
      totalOriginalScore: 0,
      totalMultipliedScore: 0,
      bestMultipliedScore: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(publicRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, publicPath);
    }
    publicProfile = {
      uid,
      displayName,
      avatarSeed: uid.slice(0, 16),
      gamesPlayed: 0,
      gamesWon: 0,
      totalOriginalScore: 0,
      totalMultipliedScore: 0,
      bestMultipliedScore: 0,
    };

    // Ensure leaderboard row exists too
    const lbPath = `leaderboard/${uid}`;
    try {
      await setDoc(doc(db, 'leaderboard', uid), {
        uid,
        displayName,
        gamesPlayed: 0,
        gamesWon: 0,
        totalMultipliedScore: 0,
        bestMultipliedScore: 0,
        winRate: 0,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, lbPath);
    }
  } else {
    publicProfile = publicSnap.data() as UserPublicProfile;
  }

  let privateSnap;
  try {
    privateSnap = await getDoc(privateRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  let privateInfo: UserPrivateInfo;
  if (!privateSnap.exists()) {
    const email = (user.email ?? '').slice(0, 128);
    try {
      await setDoc(privateRef, {
        uid,
        email,
        soundEnabled: true,
        preferredMultiplier: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, privatePath);
    }
    privateInfo = {
      uid,
      email,
      soundEnabled: true,
      preferredMultiplier: 1,
    };
  } else {
    privateInfo = privateSnap.data() as UserPrivateInfo;
  }

  return { publicProfile, privateInfo };
}

export async function updateProfileDisplayName(
  user: User,
  displayName: string
): Promise<string> {
  const cleanName = sanitizeDisplayName(displayName, 'Player');
  if (!user.emailVerified) return cleanName;
  const uid = user.uid;

  try {
    await updateDoc(doc(db, 'users', uid, 'public', 'profile'), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/public/profile`);
  }

  try {
    await updateDoc(doc(db, 'leaderboard', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `leaderboard/${uid}`);
  }

  return cleanName;
}

export async function recordMatchToFirestore(
  user: User | null,
  record: MatchRecord
): Promise<void> {
  saveLocalMatchHistory(record);
  const won = record.winnerSeat === record.playerSeat;
  const myStanding = record.standings.find((s) => s.seat === record.playerSeat);
  updateLocalProfileWithMatch(
    myStanding?.name ?? 'Player',
    won,
    record.playerOriginalScore,
    record.playerMultipliedScore
  );

  if (!user || !user.emailVerified) return;

  const uid = user.uid;
  const matchPath = `matches/${record.matchId}`;
  try {
    await setDoc(doc(db, 'matches', record.matchId), {
      matchId: record.matchId.slice(0, 128),
      ownerId: uid,
      mode: record.mode,
      roomCode: record.roomCode.slice(0, 12),
      multiplier: record.multiplier,
      roundsCount: record.roundsCount,
      winnerName: sanitizeDisplayName(record.winnerName, 'Winner'),
      winnerSeat: record.winnerSeat,
      playerSeat: record.playerSeat,
      playerOriginalScore: record.playerOriginalScore,
      playerMultipliedScore: record.playerMultipliedScore,
      standings: record.standings.slice(0, 4),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, matchPath);
  }

  // Update public profile and leaderboard totals
  const profilePath = `users/${uid}/public/profile`;
  const profileRef = doc(db, 'users', uid, 'public', 'profile');
  try {
    const snap = await getDoc(profileRef);
    const prev = snap.exists()
      ? (snap.data() as UserPublicProfile)
      : {
          uid,
          displayName: sanitizeDisplayName(user.displayName, 'Card Master'),
          avatarSeed: uid.slice(0, 16),
          gamesPlayed: 0,
          gamesWon: 0,
          totalOriginalScore: 0,
          totalMultipliedScore: 0,
          bestMultipliedScore: 0,
        };

    const gamesPlayed = prev.gamesPlayed + 1;
    const gamesWon = prev.gamesWon + (won ? 1 : 0);
    const totalOriginalScore = round1(prev.totalOriginalScore + record.playerOriginalScore);
    const totalMultipliedScore = round1(prev.totalMultipliedScore + record.playerMultipliedScore);
    const bestMultipliedScore =
      prev.gamesPlayed === 0
        ? record.playerMultipliedScore
        : Math.max(prev.bestMultipliedScore, record.playerMultipliedScore);
    const winRate = gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 1000) / 10 : 0;

    if (snap.exists()) {
      await updateDoc(profileRef, {
        gamesPlayed,
        gamesWon,
        totalOriginalScore,
        totalMultipliedScore,
        bestMultipliedScore,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(profileRef, {
        uid,
        displayName: prev.displayName,
        avatarSeed: prev.avatarSeed,
        gamesPlayed,
        gamesWon,
        totalOriginalScore,
        totalMultipliedScore,
        bestMultipliedScore,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const lbRef = doc(db, 'leaderboard', uid);
    const lbSnap = await getDoc(lbRef);
    if (lbSnap.exists()) {
      await updateDoc(lbRef, {
        displayName: prev.displayName,
        gamesPlayed,
        gamesWon,
        totalMultipliedScore,
        bestMultipliedScore,
        winRate,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(lbRef, {
        uid,
        displayName: prev.displayName,
        gamesPlayed,
        gamesWon,
        totalMultipliedScore,
        bestMultipliedScore,
        winRate,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function fetchLeaderboard(user: User | null): Promise<LeaderboardEntry[]> {
  if (!user) return [];
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, path),
      where('gamesPlayed', '>=', 0),
      orderBy('gamesPlayed'),
      orderBy('totalMultipliedScore', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LeaderboardEntry)
      .sort((a, b) => b.totalMultipliedScore - a.totalMultipliedScore);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMatchHistory(user: User | null): Promise<MatchRecord[]> {
  if (!user) return loadLocalMatchHistory();
  const path = 'matches';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    const remote = snap.docs.map((d) => {
      const data = d.data() as MatchRecord & { createdAt?: Timestamp };
      return {
        ...data,
        createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
      };
    });
    return remote.length > 0 ? remote : loadLocalMatchHistory();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

const VALID_ROOM_CODE_RE = /^[A-Z0-9]{6}$/;

interface RoomSyncEntry {
  lastSignature: string | null;
  terminal: boolean;
  tail: Promise<void>;
}

const roomSyncRegistry = new Map<string, RoomSyncEntry>();

export function normalizeRoomDirectoryItem(
  hostUid: string,
  room: RoomDirectoryItem
): RoomDirectoryItem | null {
  const roomCode = room.roomCode.trim().toUpperCase();
  if (!VALID_ROOM_CODE_RE.test(roomCode) || room.hostId !== hostUid) {
    return null;
  }
  const roundsCount = Math.max(1, Math.min(10, Math.floor(room.roundsCount || 5)));
  const playerCount = Math.max(1, Math.min(4, Math.floor(room.playerCount || 1)));
  return {
    roomCode,
    hostId: hostUid,
    hostName: sanitizeDisplayName(room.hostName, 'Host'),
    isPrivate: Boolean(room.isPrivate),
    multiplier: room.multiplier,
    roundsCount,
    playerCount,
    status: room.status,
  };
}

export function resetRoomSyncRegistryForTests(): void {
  roomSyncRegistry.clear();
}

export async function syncFirestoreRoomListing(
  user: User | null,
  room: RoomDirectoryItem
): Promise<void> {
  if (!user || !user.emailVerified) return;
  const normalized = normalizeRoomDirectoryItem(user.uid, room);
  if (!normalized) return;

  const signature = JSON.stringify(normalized);
  let entry = roomSyncRegistry.get(normalized.roomCode);
  if (!entry) {
    entry = { lastSignature: null, terminal: false, tail: Promise.resolve() };
    roomSyncRegistry.set(normalized.roomCode, entry);
  }

  if (entry.terminal || entry.lastSignature === signature) {
    return entry.tail;
  }

  entry.lastSignature = signature;

  const run = entry.tail.then(async () => {
    const path = `rooms/${normalized.roomCode}`;
    const ref = doc(db, 'rooms', normalized.roomCode);

    let existingSnap;
    try {
      existingSnap = await getDoc(ref);
    } catch (error) {
      if (entry.lastSignature === signature) entry.lastSignature = null;
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (!existingSnap.exists()) {
      // Rules allow initial room creation only in 'waiting' status.
      if (normalized.status !== 'waiting') {
        return;
      }
      try {
        await setDoc(ref, {
          roomCode: normalized.roomCode,
          hostId: user.uid,
          hostName: normalized.hostName,
          isPrivate: normalized.isPrivate,
          multiplier: normalized.multiplier,
          roundsCount: normalized.roundsCount,
          playerCount: normalized.playerCount,
          status: 'waiting',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        if (entry.lastSignature === signature) entry.lastSignature = null;
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return;
    }

    const existingData = existingSnap.data() as Partial<RoomDirectoryItem>;
    if (existingData.hostId !== user.uid) {
      // Original Firestore doc owner transferred out; keep directory doc untouched.
      return;
    }
    if (existingData.status === 'finished') {
      entry.terminal = true;
      return;
    }

    const isUnchanged =
      existingData.hostName === normalized.hostName &&
      existingData.isPrivate === normalized.isPrivate &&
      existingData.multiplier === normalized.multiplier &&
      existingData.roundsCount === normalized.roundsCount &&
      existingData.playerCount === normalized.playerCount &&
      existingData.status === normalized.status;

    if (isUnchanged) {
      return;
    }

    try {
      await updateDoc(ref, {
        hostName: normalized.hostName,
        isPrivate: normalized.isPrivate,
        multiplier: normalized.multiplier,
        roundsCount: normalized.roundsCount,
        playerCount: normalized.playerCount,
        status: normalized.status,
        updatedAt: serverTimestamp(),
      });
      if (normalized.status === 'finished') {
        entry.terminal = true;
      }
    } catch (error) {
      if (entry.lastSignature === signature) entry.lastSignature = null;
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  });

  entry.tail = run.catch(() => {});
  return run;
}

export async function deleteFirestoreRoomListing(
  user: User | null,
  roomCode: string
): Promise<void> {
  if (!user || !user.emailVerified) return;
  const normalizedCode = roomCode.trim().toUpperCase();
  if (!VALID_ROOM_CODE_RE.test(normalizedCode)) return;
  try {
    const ref = doc(db, 'rooms', normalizedCode);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.hostId === user.uid) {
      await deleteDoc(ref);
    }
  } catch {
    // Ignore cleanup errors if room already removed
  }
}
