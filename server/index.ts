import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import type { Action, OfficeLayout, Peer } from '../src/types';
import { bearerToken, createAuth } from './auth';
import { JsonStore } from './store';
import { cleanName, cleanTag, cleanText, cleanUid, validateLayout } from './validation';
import type { CharacterAppearance } from '../src/character';
import { normalizeCharacterAppearance } from '../src/character';
import { canPlantGarden } from '../src/garden';
import { getMats, matSeatIsFree, matSeats } from '../src/mat';

try {
  process.loadEnvFile?.('.env');
} catch {
  // .env is optional.
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';
const production = process.env.NODE_ENV === 'production';
const adminUsername = process.env.ADMIN_USERNAME || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || 'AIBAT@2026';
const authSecret = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');

if (!process.env.ADMIN_PASSWORD) {
  console.warn(
    '[security] ADMIN_PASSWORD is using the development default. Set ADMIN_PASSWORD in .env before sharing this app.',
  );
}
if (production && !process.env.AUTH_SECRET) {
  console.warn('[security] AUTH_SECRET is empty. Tokens will expire when the server restarts.');
}

const auth = createAuth({
  username: adminUsername,
  password: adminPassword,
  secret: authSecret,
});
const store = new JsonStore(
  process.env.DATA_FILE
    ? path.resolve(root, process.env.DATA_FILE)
    : path.join(root, 'data', 'state.json'),
);
await store.init();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'aibat-office', time: Date.now() });
});

const loginAttempts = new Map<string, number[]>();
app.post('/api/admin/login', (req, res) => {
  const address = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (loginAttempts.get(address) || []).filter((time) => now - time < 15 * 60_000);
  if (recent.length >= 8) {
    res.status(429).json({ error: 'Quá nhiều lần đăng nhập sai. Thử lại sau 15 phút.' });
    return;
  }
  const username = String(req.body?.username ?? '');
  const password = String(req.body?.password ?? '');
  const session = auth.login(username, password);
  if (!session) {
    recent.push(now);
    loginAttempts.set(address, recent);
    res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu.' });
    return;
  }
  loginAttempts.delete(address);
  res.json(session);
});

app.get('/api/admin/session', (req, res) => {
  const claims = auth.verify(bearerToken(req.headers.authorization));
  if (!claims) {
    res.status(401).json({ error: 'Phiên quản trị không hợp lệ hoặc đã hết hạn.' });
    return;
  }
  res.json({ ok: true, expiresAt: claims.exp });
});

app.post('/api/admin/logout', (req, res) => {
  auth.revoke(bearerToken(req.headers.authorization));
  res.status(204).end();
});

const dist = path.join(root, 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      !req.path.startsWith('/api') &&
      !req.path.startsWith('/socket.io')
    ) {
      res.sendFile(path.join(dist, 'index.html'));
      return;
    }
    next();
  });
}

const server = http.createServer(app);
const allowedOrigins = [
  ...(process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
];
if (production && !process.env.CLIENT_ORIGIN) {
  console.warn(
    '[security] CLIENT_ORIGIN is empty. Only localhost origins are accepted by Socket.IO.',
  );
}
const io = new Server(server, {
  path: '/socket.io',
  maxHttpBufferSize: 1_000_000,
  cors: {
    origin: (origin, callback) => {
      if (!production || !origin || allowedOrigins.includes(origin)) callback(null, true);
      else callback(new Error('Origin is not allowed.'));
    },
    credentials: true,
  },
});

interface Session {
  socketId: string;
  uid: string;
  name: string;
  x: number;
  z: number;
  ry: number;
  seat: string | null;
  action: Action | null;
  matSeat: string | null;
  fightUntil: number;
  lastFightAt: number;
  appearance: CharacterAppearance;
  stamps: number[];
}

const sessions = new Map<string, Session>();

function peerOf(session: Session): Peer {
  return {
    sessionId: session.socketId,
    uid: session.uid,
    name: session.name,
    x: session.x,
    z: session.z,
    ry: session.ry,
    seat: session.seat,
    action: session.action,
    appearance: session.appearance,
  };
}

function snapshotFor(session: Session) {
  return {
    self: peerOf(session),
    peers: [...sessions.values()].filter((s) => s.socketId !== session.socketId).map(peerOf),
    chat: store.get().chat,
    layout: store.get().layout,
    tags: store.get().tags,
    garden: store.get().garden,
  };
}

function broadcastCount(): void {
  io.emit('presence:count', sessions.size);
}

function verifyAdmin(token: unknown): boolean {
  return !!auth.verify(typeof token === 'string' ? token : undefined);
}

type Acknowledge = (response: unknown) => void;
function guarded<T>(handler: (payload: T, ack?: Acknowledge) => Promise<void>) {
  return (payload: T, ack?: Acknowledge): void => {
    const respond = typeof ack === 'function' ? ack : undefined;
    void handler(payload, respond).catch((error) => {
      console.error('[aibat] Request failed:', error);
      respond?.({ ok: false, error: 'Không lưu được dữ liệu trên server. Hãy thử lại.' });
    });
  };
}

io.on('connection', (socket) => {
  socket.on(
    'join',
    (
      payload: { name?: unknown; uid?: unknown; appearance?: unknown },
      ack?: (response: unknown) => void,
    ) => {
      const uid = cleanUid(payload?.uid);
      const name = cleanName(payload?.name);
      const session: Session = {
        socketId: socket.id,
        uid,
        name,
        x: 0,
        z: 2.5,
        ry: Math.PI,
        seat: null,
        action: null,
        matSeat: null,
        fightUntil: 0,
        lastFightAt: 0,
        appearance: normalizeCharacterAppearance(payload?.appearance),
        stamps: [],
      };
      sessions.set(socket.id, session);
      socket.emit('init', snapshotFor(session));
      socket.broadcast.emit('peer:join', peerOf(session));
      broadcastCount();
      ack?.({ ok: true, self: peerOf(session) });
    },
  );

  socket.on('mat:reserve', (payload: { matId?: unknown; seatIds?: unknown }, ack?: Acknowledge) => {
    const session = sessions.get(socket.id);
    if (!session) {
      ack?.({ ok: false, error: 'Bạn cần vào văn phòng trước khi ngồi chiếu.' });
      return;
    }
    const mat = getMats(store.get().layout).find((item) => item.id === payload?.matId);
    if (!mat || !Array.isArray(payload?.seatIds)) {
      ack?.({ ok: false, error: 'Chiếu nhậu không còn trong bố cục.' });
      return;
    }
    const seats = matSeats(mat);
    const chosen = payload.seatIds
      .map((id) => seats.find((candidate) => candidate.id === id))
      .find(
        (candidate) =>
          candidate && matSeatIsFree(candidate.id, sessions.values(), session.socketId),
      );
    if (!chosen) {
      ack?.({ ok: false, error: 'Chiếu nhậu đã hết chỗ trống phù hợp.' });
      return;
    }
    session.matSeat = chosen.id;
    session.seat = chosen.id;
    session.action = null;
    socket.broadcast.emit('peer:update', peerOf(session));
    ack?.({ ok: true, seat: chosen });
  });

  socket.on('mat:release', (payload: { seatId?: unknown }) => {
    const session = sessions.get(socket.id);
    if (!session || session.matSeat !== payload?.seatId) return;
    session.matSeat = null;
    session.seat = null;
    if (session.action === 'cheers') session.action = null;
    socket.broadcast.emit('peer:update', peerOf(session));
  });

  socket.on(
    'presence',
    (payload: { x?: unknown; z?: unknown; ry?: unknown; seat?: unknown; action?: unknown }) => {
      const session = sessions.get(socket.id);
      if (!session) return;
      const x = Number(payload?.x);
      const z = Number(payload?.z);
      const ry = Number(payload?.ry);
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(ry)) return;
      session.x = Math.max(-100, Math.min(100, x));
      session.z = Math.max(-100, Math.min(100, z));
      session.ry = ry;
      const requestedSeat = typeof payload?.seat === 'string' ? payload.seat.slice(0, 70) : null;
      let reservedSeat = session.matSeat;
      if (requestedSeat?.includes(':mat:')) {
        const validSeat = getMats(store.get().layout)
          .flatMap(matSeats)
          .find((candidate) => candidate.id === requestedSeat);
        const occupied = !matSeatIsFree(requestedSeat, sessions.values(), session.socketId);
        if (!validSeat || occupied) {
          reservedSeat = null;
          socket.emit('mat:unavailable');
        } else reservedSeat = requestedSeat;
        session.matSeat = reservedSeat;
        session.seat = reservedSeat;
      } else session.seat = reservedSeat || requestedSeat;
      session.action =
        payload?.action === 'dance' ||
        payload?.action === 'pray' ||
        payload?.action === 'poo' ||
        payload?.action === 'drink' ||
        payload?.action === 'smoke' ||
        payload?.action === 'call' ||
        (payload?.action === 'cheers' && session.matSeat === requestedSeat && !!requestedSeat)
          ? payload.action
          : null;
      if (session.action === 'cheers' && session.matSeat) {
        const position = getMats(store.get().layout)
          .flatMap(matSeats)
          .find((candidate) => candidate.id === session.matSeat);
        if (position) {
          session.x = position.x;
          session.z = position.z;
          session.ry = position.ry;
        }
      }
      socket.broadcast.emit('peer:update', peerOf(session));
    },
  );

  socket.on('appearance:update', (appearance: unknown) => {
    const session = sessions.get(socket.id);
    if (!session) return;
    session.appearance = normalizeCharacterAppearance(appearance);
    socket.broadcast.emit('peer:update', peerOf(session));
  });

  socket.on(
    'garden:plant',
    guarded(async (_payload: unknown, ack?: (response: unknown) => void) => {
      const session = sessions.get(socket.id);
      if (!session) {
        ack?.({ ok: false, error: 'Bạn cần vào văn phòng trước khi trồng cây.' });
        return;
      }
      const garden = await store.update((state) => {
        if (!canPlantGarden(state.garden.plantedAt)) return null;
        state.garden = { plantedAt: Date.now(), plantedBy: session.name };
        return state.garden;
      });
      if (!garden) {
        ack?.({ ok: false, error: 'Cây hiện vẫn đang trong vòng đời 3 ngày.' });
        return;
      }
      io.emit('garden:updated', garden);
      ack?.({ ok: true, garden });
    }),
  );

  socket.on(
    'fight:start',
    guarded(async (payload: { targetSessionId?: unknown }, ack?: (response: unknown) => void) => {
      const attacker = sessions.get(socket.id);
      const targetSessionId =
        typeof payload?.targetSessionId === 'string' ? payload.targetSessionId : '';
      const target = sessions.get(targetSessionId);
      if (!attacker || !target || target.socketId === attacker.socketId) {
        ack?.({ ok: false, error: 'Người được chọn không còn trong văn phòng.' });
        return;
      }
      if (Math.hypot(attacker.x - target.x, attacker.z - target.z) > 4) {
        ack?.({ ok: false, error: 'Hãy đi lại gần người đó trước khi đánh vui.' });
        return;
      }
      const now = Date.now();
      if (
        attacker.fightUntil > now ||
        target.fightUntil > now ||
        now - attacker.lastFightAt < 4000
      ) {
        ack?.({ ok: false, error: 'Chờ một chút rồi hãy đánh vui tiếp nhé.' });
        return;
      }
      const event = {
        attackerSessionId: attacker.socketId,
        targetSessionId: target.socketId,
        at: now,
        duration: 1800,
      };
      attacker.lastFightAt = target.lastFightAt = now;
      attacker.fightUntil = target.fightUntil = now + event.duration;
      io.emit('fight:started', event);
      ack?.({ ok: true, event });
    }),
  );

  socket.on(
    'chat:send',
    guarded(
      async (
        payload: { clientId?: unknown; text?: unknown },
        ack?: (response: unknown) => void,
      ) => {
        const session = sessions.get(socket.id);
        if (!session) {
          ack?.({ ok: false, error: 'Bạn cần vào phòng trước khi chat.' });
          return;
        }
        const clientId = String(payload?.clientId ?? '').slice(0, 100);
        const text = cleanText(payload?.text);
        if (!clientId || !text) {
          ack?.({ ok: false, error: 'Tin nhắn không hợp lệ.' });
          return;
        }

        const existing = store
          .get()
          .chat.find((m) => m.clientId === clientId && m.uid === session.uid);
        if (existing) {
          ack?.({ ok: true, message: existing });
          return;
        }

        const now = Date.now();
        session.stamps = session.stamps.filter((stamp) => now - stamp < 5000);
        if (session.stamps.length >= 5) {
          ack?.({ ok: false, error: 'Bạn gửi quá nhanh, thử lại sau vài giây.' });
          return;
        }
        session.stamps.push(now);

        const message = {
          id: crypto.randomUUID(),
          clientId,
          uid: session.uid,
          name: session.name,
          text,
          ts: now,
        };
        const savedMessage = await store.update((state) => {
          const duplicate = state.chat.find(
            (m) => m.clientId === clientId && m.uid === session.uid,
          );
          if (duplicate) return duplicate;
          state.chat.push(message);
          if (state.chat.length > 200) state.chat = state.chat.slice(-200);
          return message;
        });
        io.emit('chat:new', savedMessage);
        ack?.({ ok: true, message: savedMessage });
      },
    ),
  );

  socket.on(
    'layout:save',
    guarded(
      async (payload: { token?: unknown; layout?: unknown }, ack?: (response: unknown) => void) => {
        if (!verifyAdmin(payload?.token)) {
          ack?.({ ok: false, error: 'Bạn không có quyền xuất bản bố cục.' });
          return;
        }
        const layout = validateLayout(payload?.layout);
        if (!layout) {
          ack?.({ ok: false, error: 'Bố cục không hợp lệ.' });
          return;
        }
        const expectedVersion = Number(
          payload?.layout && typeof payload.layout === 'object'
            ? (payload.layout as { version?: unknown }).version
            : NaN,
        );
        const saved = await store.update((state) => {
          const currentVersion = state.layout?.version ?? 0;
          if (expectedVersion !== currentVersion) return null;
          layout.version = Math.max(Date.now(), currentVersion + 1);
          layout.updatedAt = Date.now();
          state.layout = layout;
          return layout;
        });
        if (!saved) {
          ack?.({
            ok: false,
            error: 'Bố cục đã được người khác cập nhật. Tải bản mới nhất rồi áp dụng lại.',
            conflict: true,
            layout: store.get().layout,
          });
          return;
        }
        const validMatSeats = new Set(
          getMats(saved)
            .flatMap(matSeats)
            .map((seat) => seat.id),
        );
        for (const session of sessions.values()) {
          if (!session.matSeat || validMatSeats.has(session.matSeat)) continue;
          session.matSeat = null;
          session.seat = null;
          if (session.action === 'cheers') session.action = null;
          io.to(session.socketId).emit('mat:unavailable');
          socket.broadcast.emit('peer:update', peerOf(session));
        }
        io.emit('layout:updated', saved);
        ack?.({ ok: true, layout: saved });
      },
    ),
  );

  socket.on(
    'tag:set',
    guarded(
      async (
        payload: { token?: unknown; uid?: unknown; label?: unknown },
        ack?: (response: unknown) => void,
      ) => {
        if (!verifyAdmin(payload?.token)) {
          ack?.({ ok: false, error: 'Bạn không có quyền cập nhật thẻ.' });
          return;
        }
        const uid = cleanUid(payload?.uid);
        const label = cleanTag(payload?.label);
        await store.update((state) => {
          if (label) state.tags[uid] = label;
          else delete state.tags[uid];
        });
        io.emit('tags:updated', store.get().tags);
        ack?.({ ok: true });
      },
    ),
  );

  socket.on('disconnect', () => {
    sessions.delete(socket.id);
    socket.broadcast.emit('peer:leave', { sessionId: socket.id });
    broadcastCount();
  });
});

server.listen(port, host, () => {
  console.log(`[aibat] Server listening on http://${host}:${port}`);
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.log('[aibat] Development mode: open the Vite URL (usually http://localhost:5173).');
  }
});

function shutdown(signal: string): void {
  console.log(`[aibat] ${signal} received, closing server.`);
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export type { OfficeLayout };
