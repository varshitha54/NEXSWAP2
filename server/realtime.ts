import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { db } from '../src/db/index.ts';
import { profiles } from '../src/db/schema.ts';
import { eq } from 'drizzle-orm';
import { verifySessionToken } from './authSession.ts';

interface AuthenticatedSocket extends WebSocket {
  profileId?: number;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<AuthenticatedSocket>>();

function registerSocket(profileId: number, ws: AuthenticatedSocket) {
  ws.profileId = profileId;
  let set = userSockets.get(profileId);
  if (!set) {
    set = new Set();
    userSockets.set(profileId, set);
  }
  set.add(ws);
}

function unregisterSocket(ws: AuthenticatedSocket) {
  if (!ws.profileId) return;
  const set = userSockets.get(ws.profileId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      userSockets.delete(ws.profileId);
    }
  }
}

export function emitToUser(profileId: number, event: string, payload: unknown) {
  const set = userSockets.get(profileId);
  if (!set || set.size === 0) return;
  const data = JSON.stringify({ event, payload });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
}

export function attachWebSocketServer(httpServer: Server) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const host = String(request.headers['x-forwarded-host'] || request.headers.host || 'localhost')
        .split(',')[0]
        .trim();
      const parsed = new URL(request.url || '/', `http://${host}`);
      if (parsed.pathname !== '/ws') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (socket: AuthenticatedSocket) => {
    socket.isAlive = true;

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    socket.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string' && msg.token.trim()) {
          const token = msg.token.trim();
          let profileRow: { id: number; isSuspended: boolean } | undefined;
          const session = verifySessionToken(token);
          if (session) {
            const rows = await db
              .select({ id: profiles.id, isSuspended: profiles.isSuspended, uid: profiles.uid })
              .from(profiles)
              .where(eq(profiles.id, session.pid))
              .limit(1);
            if (rows[0] && rows[0].uid === session.uid) {
              profileRow = { id: rows[0].id, isSuspended: rows[0].isSuspended };
            }
          } else {
            const decoded = await adminAuth.verifyIdToken(token);
            const rows = await db
              .select({ id: profiles.id, isSuspended: profiles.isSuspended })
              .from(profiles)
              .where(eq(profiles.uid, decoded.uid))
              .limit(1);
            profileRow = rows[0];
          }

          if (profileRow && !profileRow.isSuspended) {
            unregisterSocket(socket);
            registerSocket(profileRow.id, socket);
            socket.send(
              JSON.stringify({
                event: 'auth:ready',
                payload: { profileId: profileRow.id },
              }),
            );
          } else {
            socket.send(JSON.stringify({ event: 'auth:error', payload: { message: 'Account unavailable' } }));
          }
        } else if (msg.type === 'ping') {
          socket.send(JSON.stringify({ event: 'pong', payload: {} }));
        }
      } catch {
        socket.send(JSON.stringify({ event: 'auth:error', payload: { message: 'Authentication failed' } }));
      }
    });

    socket.on('error', () => {
      unregisterSocket(socket);
    });

    socket.on('close', () => {
      unregisterSocket(socket);
    });
  });

  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const s = client as AuthenticatedSocket;
      if (s.isAlive === false) {
        unregisterSocket(s);
        s.terminate();
        continue;
      }
      s.isAlive = false;
      s.ping();
    }
  }, 25000);

  wss.on('close', () => clearInterval(heartbeat));

  return {
    wss,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const client of wss.clients) {
          try {
            client.terminate();
          } catch {
            // ignore close error
          }
        }
        wss.close(() => resolve());
      }),
  };
}
