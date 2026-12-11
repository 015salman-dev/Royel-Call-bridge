import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { WebSocket, WebSocketServer } from 'ws';
import { type Multiplier } from './src/game/types.ts';
import { cleanText, RoomManager, type ServerRoom } from './src/server/roomManager.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId safely for verifyIdToken (needs no IAM)
let firebaseProjectId = '';
try {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    firebaseProjectId = parsed.projectId ?? '';
  }
} catch {
  firebaseProjectId = '';
}

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;
const adminAuth = adminApp ? getAuth(adminApp) : null;

interface ClientSession {
  ws: WebSocket;
  uid: string | null;
  name: string;
  isVerifiedFirebase: boolean;
}

const sessionsByWs = new Map<WebSocket, ClientSession>();
const socketsByUid = new Map<string, Set<WebSocket>>();

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: ServerRoom, manager: RoomManager): void {
  for (const seat of room.seats) {
    if (!seat.uid || seat.isBot) continue;
    const sockets = socketsByUid.get(seat.uid);
    if (!sockets) continue;
    const snapshot = manager.getSnapshotForUser(room.roomCode, seat.uid);
    if (!snapshot) continue;
    for (const ws of sockets) {
      sendJson(ws, { type: 'room:state', payload: snapshot });
    }
  }
  broadcastPublicRooms(manager);
}

function broadcastPublicRooms(manager: RoomManager): void {
  const list = manager.listPublicRooms();
  for (const session of sessionsByWs.values()) {
    if (session.uid) {
      sendJson(session.ws, { type: 'rooms:list', payload: list });
    }
  }
}

const roomManager = new RoomManager((room) => {
  broadcastRoom(room, roomManager);
});

async function resolveSessionIdentity(
  msg: Record<string, unknown>
): Promise<{ uid: string; name: string; isVerifiedFirebase: boolean }> {
  const fallbackName =
    typeof msg.name === 'string' ? cleanText(msg.name, 28) || 'Player' : 'Player';

  if (typeof msg.token === 'string' && msg.token.length > 20 && adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(msg.token);
      const tokenName =
        typeof decoded.name === 'string' && decoded.name.trim()
          ? cleanText(decoded.name, 28)
          : fallbackName;
      return {
        uid: decoded.uid,
        name: fallbackName !== 'Player' ? fallbackName : tokenName,
        isVerifiedFirebase: true,
      };
    } catch {
      throw new Error('Invalid authentication token');
    }
  }

  if (typeof msg.guestId === 'string' && /^guest_[a-zA-Z0-9_-]{8,64}$/.test(msg.guestId)) {
    return {
      uid: msg.guestId,
      name: fallbackName,
      isVerifiedFirebase: false,
    };
  }

  throw new Error('Authentication required');
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const session: ClientSession = {
      ws,
      uid: null,
      name: 'Player',
      isVerifiedFirebase: false,
    };
    sessionsByWs.set(ws, session);

    ws.on('message', async (raw) => {
      let data: { type?: string; [key: string]: unknown };
      try {
        data = JSON.parse(raw.toString()) as { type?: string; [key: string]: unknown };
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid JSON payload' });
        return;
      }

      try {
        if (data.type === 'auth') {
          const identity = await resolveSessionIdentity(data);

          // Remove from old uid set if re-authing
          if (session.uid && session.uid !== identity.uid) {
            socketsByUid.get(session.uid)?.delete(ws);
          }

          session.uid = identity.uid;
          session.name = identity.name;
          session.isVerifiedFirebase = identity.isVerifiedFirebase;

          if (!socketsByUid.has(identity.uid)) {
            socketsByUid.set(identity.uid, new Set());
          }
          socketsByUid.get(identity.uid)!.add(ws);

          sendJson(ws, {
            type: 'auth:ok',
            payload: {
              uid: identity.uid,
              name: identity.name,
              isVerifiedFirebase: identity.isVerifiedFirebase,
            },
          });
          sendJson(ws, { type: 'rooms:list', payload: roomManager.listPublicRooms() });

          // Automatic reconnect check
          const activeRoomCode = roomManager.getUserRoomCode(identity.uid);
          if (activeRoomCode) {
            const room = roomManager.getRoom(activeRoomCode);
            if (room && room.status !== 'finished') {
              roomManager.joinRoom({
                roomCode: activeRoomCode,
                uid: identity.uid,
                name: identity.name,
              });
              const snap = roomManager.getSnapshotForUser(activeRoomCode, identity.uid);
              if (snap) {
                sendJson(ws, { type: 'room:state', payload: snap, reconnected: true });
              }
            }
          }
          return;
        }

        if (!session.uid) {
          sendJson(ws, { type: 'error', message: 'Authenticate before sending game actions' });
          return;
        }

        switch (data.type) {
          case 'rooms:list': {
            sendJson(ws, { type: 'rooms:list', payload: roomManager.listPublicRooms() });
            break;
          }
          case 'room:create': {
            const name = typeof data.name === 'string' ? data.name : session.name;
            const multiplier = Number(data.multiplier ?? 1);
            const totalRounds = Number(data.totalRounds ?? 5);
            const targetPoints = data.targetPoints !== undefined ? Number(data.targetPoints) : undefined;
            const entryStake = data.entryStake !== undefined ? Number(data.entryStake) : undefined;
            const isPrivate = Boolean(data.isPrivate);
            const room = roomManager.createRoom({
              uid: session.uid,
              name,
              isPrivate,
              multiplier,
              totalRounds,
              targetPoints,
              entryStake,
            });
            const snap = roomManager.getSnapshotForUser(room.roomCode, session.uid);
            sendJson(ws, { type: 'room:state', payload: snap });
            break;
          }
          case 'room:join': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            const name = typeof data.name === 'string' ? data.name : session.name;
            const { room, reconnected } = roomManager.joinRoom({
              roomCode,
              uid: session.uid,
              name,
            });
            const snap = roomManager.getSnapshotForUser(room.roomCode, session.uid);
            sendJson(ws, { type: 'room:state', payload: snap, reconnected });
            break;
          }
          case 'room:matchmake': {
            const name = typeof data.name === 'string' ? data.name : session.name;
            const rawMult = Number(data.multiplier ?? 1);
            const multiplier: Multiplier =
              rawMult === 2 || rawMult === 3 || rawMult === 5 ? rawMult : 1;
            const totalRounds = Number(data.totalRounds ?? 5);
            const targetPoints = data.targetPoints !== undefined ? Number(data.targetPoints) : undefined;
            const entryStake = data.entryStake !== undefined ? Number(data.entryStake) : undefined;
            const { room, reconnected } = roomManager.publicMatchmaking({
              uid: session.uid,
              name,
              multiplier,
              totalRounds,
              targetPoints,
              entryStake,
            });
            const snap = roomManager.getSnapshotForUser(room.roomCode, session.uid);
            sendJson(ws, { type: 'room:state', payload: snap, reconnected });
            break;
          }
          case 'room:leave': {
            const roomCode =
              typeof data.roomCode === 'string'
                ? data.roomCode
                : roomManager.getUserRoomCode(session.uid) ?? '';
            if (roomCode) {
              roomManager.leaveRoom(roomCode, session.uid);
              sendJson(ws, { type: 'room:left', roomCode });
              broadcastPublicRooms(roomManager);
            }
            break;
          }
          case 'room:settings': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            roomManager.updateRoomSettings(roomCode, session.uid, {
              multiplier: data.multiplier !== undefined ? Number(data.multiplier) : undefined,
              isPrivate: data.isPrivate !== undefined ? Boolean(data.isPrivate) : undefined,
              totalRounds: data.totalRounds !== undefined ? Number(data.totalRounds) : undefined,
              targetPoints: data.targetPoints !== undefined ? Number(data.targetPoints) : undefined,
              entryStake: data.entryStake !== undefined ? Number(data.entryStake) : undefined,
            });
            break;
          }
          case 'room:start': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            roomManager.startGame(roomCode, session.uid);
            break;
          }
          case 'game:bid': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            const bid = Number(data.bid);
            roomManager.submitBid(roomCode, session.uid, bid);
            break;
          }
          case 'game:play': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            const cardId = typeof data.cardId === 'string' ? data.cardId : '';
            roomManager.submitPlayCard(roomCode, session.uid, cardId);
            break;
          }
          case 'game:next_round': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            roomManager.advanceRound(roomCode, session.uid);
            break;
          }
          case 'chat:send': {
            const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
            const text = typeof data.text === 'string' ? data.text : '';
            const emoji = typeof data.emoji === 'string' ? data.emoji : undefined;
            roomManager.addChatMessage(roomCode, session.uid, text, emoji);
            break;
          }
          default:
            sendJson(ws, { type: 'error', message: `Unknown action: ${String(data.type)}` });
        }
      } catch (err) {
        sendJson(ws, {
          type: 'error',
          scope: data.type === 'chat:send' ? 'chat' : 'room',
          message: err instanceof Error ? err.message : 'Action failed',
        });
      }
    });

    ws.on('close', () => {
      sessionsByWs.delete(ws);
      if (session.uid) {
        const set = socketsByUid.get(session.uid);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            socketsByUid.delete(session.uid);
            roomManager.markDisconnected(session.uid);
          }
        }
      }
    });
  });

  const distPath = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
  const useViteDev =
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && !hasBuiltDist);

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Royal Call Bridge server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
