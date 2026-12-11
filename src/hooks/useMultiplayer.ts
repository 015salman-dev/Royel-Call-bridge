import { useCallback, useEffect, useRef, useState } from 'react';
import { type User } from '../firebase';
import { type Multiplier } from '../game/types';
import { type PublicRoomSummary, type RoomClientSnapshot } from '../server/roomManager';
import { syncFirestoreRoomListing } from '../services/firestoreService';

const GUEST_ID_KEY = 'callbridge_guest_uid_v1';

function getOrCreateGuestId(): string {
  try {
    const saved = localStorage.getItem(GUEST_ID_KEY);
    if (saved && /^guest_[a-zA-Z0-9_-]{8,64}$/.test(saved)) {
      return saved;
    }
    const fresh = `guest_${crypto.randomUUID().replace(/-/g, '')}`;
    localStorage.setItem(GUEST_ID_KEY, fresh);
    return fresh;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 14)}abcdef`;
  }
}

export function useMultiplayer(user: User | null, displayName: string, enabled: boolean) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [roomSnapshot, setRoomSnapshot] = useState<RoomClientSnapshot | null>(null);
  const [reconnectedNotice, setReconnectedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [myUid, setMyUid] = useState<string>(user?.uid ?? getOrCreateGuestId());

  const userRef = useRef(user);
  const nameRef = useRef(displayName);
  userRef.current = user;
  nameRef.current = displayName;

  const sendPayload = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const authenticateSocket = useCallback(async (ws: WebSocket) => {
    const currentUser = userRef.current;
    const name = nameRef.current || currentUser?.displayName || 'Player';
    if (currentUser) {
      try {
        const token = await currentUser.getIdToken();
        ws.send(JSON.stringify({ type: 'auth', token, name }));
        return;
      } catch {
        // Fallback to guest ID if token fetch fails
      }
    }
    const guestId = getOrCreateGuestId();
    ws.send(JSON.stringify({ type: 'auth', guestId, name }));
  }, []);

  useEffect(() => {
    if (!enabled) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      setStatus('disconnected');
      return;
    }

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
        setError(null);
        authenticateSocket(ws);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            payload?: unknown;
            message?: string;
            scope?: string;
            reconnected?: boolean;
          };
          if (msg.type === 'auth:ok') {
            const p = msg.payload as { uid: string };
            setMyUid(p.uid);
          } else if (msg.type === 'rooms:list') {
            setPublicRooms((msg.payload as PublicRoomSummary[]) ?? []);
          } else if (msg.type === 'room:state') {
            const snap = msg.payload as RoomClientSnapshot;
            setRoomSnapshot(snap);
            if (msg.reconnected) {
              setReconnectedNotice(true);
              setTimeout(() => setReconnectedNotice(false), 3500);
            }
            if (userRef.current && snap.hostUid === userRef.current.uid) {
              const humanCount = snap.seats.filter((s) => s.uid && !s.isBot).length;
              const hostSeat = snap.seats.find((s) => s.uid === snap.hostUid);
              syncFirestoreRoomListing(userRef.current, {
                roomCode: snap.roomCode,
                hostId: snap.hostUid,
                hostName: hostSeat?.name || snap.seats[0]?.name || 'Host',
                isPrivate: snap.isPrivate,
                multiplier: snap.multiplier,
                roundsCount: snap.totalRounds,
                playerCount: Math.max(1, humanCount),
                status: snap.status,
              }).catch(() => {});
            }
          } else if (msg.type === 'room:left') {
            setRoomSnapshot(null);
            setChatError(null);
          } else if (msg.type === 'error') {
            if (msg.scope === 'chat') {
              setChatError(msg.message || 'Message blocked');
              if (chatErrorTimerRef.current) clearTimeout(chatErrorTimerRef.current);
              chatErrorTimerRef.current = setTimeout(() => setChatError(null), 3200);
            } else {
              setError(msg.message || 'Multiplayer error');
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setStatus('reconnecting');
        reconnectTimerRef.current = setTimeout(connect, 1800);
      };

      ws.onerror = () => {
        // Close handler handles reconnect
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [enabled, authenticateSocket]);

  // Re-auth when Firebase user changes while socket is open
  useEffect(() => {
    if (enabled && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      authenticateSocket(wsRef.current);
    }
  }, [user, displayName, enabled, authenticateSocket]);

  return {
    status,
    myUid,
    publicRooms,
    roomSnapshot,
    reconnectedNotice,
    error,
    chatError,
    clearError: () => setError(null),
    clearChatError: () => setChatError(null),
    refreshRooms: () => sendPayload({ type: 'rooms:list' }),
    createRoom: (opts: {
      isPrivate: boolean;
      multiplier: Multiplier;
      totalRounds: number;
      targetPoints?: number;
      entryStake?: number;
    }) => sendPayload({ type: 'room:create', ...opts, name: displayName }),
    joinRoom: (roomCode: string) =>
      sendPayload({ type: 'room:join', roomCode: roomCode.trim().toUpperCase(), name: displayName }),
    matchmake: (opts: {
      multiplier: Multiplier;
      totalRounds: number;
      targetPoints?: number;
      entryStake?: number;
    }) => sendPayload({ type: 'room:matchmake', ...opts, name: displayName }),
    updateRoomSettings: (
      roomCode: string,
      opts: {
        isPrivate?: boolean;
        multiplier?: Multiplier;
        totalRounds?: number;
        targetPoints?: number;
        entryStake?: number;
      }
    ) => sendPayload({ type: 'room:settings', roomCode, ...opts }),
    leaveRoom: (roomCode: string) => sendPayload({ type: 'room:leave', roomCode }),
    startRoomMatch: (roomCode: string) => sendPayload({ type: 'room:start', roomCode }),
    submitBid: (roomCode: string, bid: number) =>
      sendPayload({ type: 'game:bid', roomCode, bid }),
    submitPlayCard: (roomCode: string, cardId: string) =>
      sendPayload({ type: 'game:play', roomCode, cardId }),
    advanceRound: (roomCode: string) => sendPayload({ type: 'game:next_round', roomCode }),
    sendChat: (roomCode: string, text: string, emoji?: string) =>
      sendPayload({ type: 'chat:send', roomCode, text, emoji }),
  };
}
