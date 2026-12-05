import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  clearUserMorseNotes,
  createUserMorseNote,
  deleteUserMorseNote,
  getOrCreateUser,
  getUserLearningProgress,
  getUserMorseNotes,
  updateUserAudioPreferences,
  upsertUserStageProgress,
} from './src/db/users.ts';
import type {
  ChatMessage,
  ClientWsMessage,
  DuelState,
  DuelType,
  RoomMode,
  RoomPlayer,
  RoomSnapshot,
  ServerWsMessage,
} from './src/types/multiplayer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const MORSE_DUEL_ITEMS: { char: string; code: string }[] = [
  { char: 'E', code: '.' },
  { char: 'T', code: '-' },
  { char: 'I', code: '..' },
  { char: 'A', code: '.-' },
  { char: 'N', code: '-.' },
  { char: 'M', code: '--' },
  { char: 'S', code: '...' },
  { char: 'O', code: '---' },
  { char: 'R', code: '.-.' },
  { char: 'K', code: '-.-' },
  { char: 'D', code: '-..' },
  { char: 'U', code: '..-' },
  { char: 'W', code: '.--' },
  { char: 'G', code: '--.' },
  { char: 'H', code: '....' },
  { char: 'L', code: '.-..' },
  { char: 'B', code: '-...' },
  { char: 'C', code: '-.-.' },
  { char: 'F', code: '..-.' },
  { char: 'P', code: '.--.' },
  { char: 'V', code: '...-' },
  { char: 'Y', code: '-.--' },
  { char: 'Z', code: '--..' },
];

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS_PER_ROOM = 2;
const MAX_CHAT_HISTORY = 60;
const DUEL_MAX_ROUNDS = 5;

interface InternalPlayer extends RoomPlayer {
  clientKey: string;
}

interface InternalRoom {
  roomId: string;
  hostId: string;
  mode: RoomMode;
  players: InternalPlayer[];
  messages: ChatMessage[];
  duel: DuelState;
  updatedAt: number;
}

interface HttpEnvelope {
  seq: number;
  message: ServerWsMessage;
}

interface ClientTransport {
  key: string;
  ws?: WebSocket;
  sseRes?: express.Response;
  sseKeepalive?: ReturnType<typeof setInterval>;
  pendingEvents: HttpEnvelope[];
  lastSeenAt: number;
}

let globalHttpSeq = 0;
const rooms = new Map<string, InternalRoom>();
const clientTransports = new Map<string, ClientTransport>();
const clientToSession = new Map<string, { roomId: string; playerId: string }>();
let activeHttpCapture: { clientKey: string; events: HttpEnvelope[] } | null = null;

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pemain';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 24) || 'Pemain';
}

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function generateRoomId(): string {
  for (let attempt = 0; attempt < 16; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return `RM${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function createEmptyDuel(): DuelState {
  return {
    status: 'idle',
    duelType: 'ketuk',
    round: 0,
    maxRounds: DUEL_MAX_ROUNDS,
    targetChar: '',
    targetCode: '',
    options: [],
    roundStartedAt: 0,
    roundWinnerId: null,
    roundWinnerName: null,
    lastSubmissionBy: {},
    matchWinnerId: null,
  };
}

function pickDuelRound(duelType: DuelType, round: number, previousChar?: string): DuelState {
  const candidates = previousChar
    ? MORSE_DUEL_ITEMS.filter((item) => item.char !== previousChar)
    : MORSE_DUEL_ITEMS;
  const target = candidates[crypto.randomInt(0, candidates.length)];

  const others = MORSE_DUEL_ITEMS.filter((item) => item.char !== target.char);
  const shuffledOthers: string[] = [];
  const used = new Set<number>();
  while (shuffledOthers.length < 3 && used.size < others.length) {
    const idx = crypto.randomInt(0, others.length);
    if (!used.has(idx)) {
      used.add(idx);
      shuffledOthers.push(others[idx].char);
    }
  }

  const options = [target.char, ...shuffledOthers];
  for (let i = options.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [options[i], options[j]] = [options[j], options[i]];
  }

  return {
    status: 'playing',
    duelType,
    round,
    maxRounds: DUEL_MAX_ROUNDS,
    targetChar: target.char,
    targetCode: target.code,
    options,
    roundStartedAt: Date.now(),
    roundWinnerId: null,
    roundWinnerName: null,
    lastSubmissionBy: {},
    matchWinnerId: null,
  };
}

function toSnapshot(room: InternalRoom): RoomSnapshot {
  return {
    roomId: room.roomId,
    hostId: room.hostId,
    mode: room.mode,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      isKeyDown: p.isKeyDown,
      liveBuffer: p.liveBuffer,
    })),
    messages: room.messages,
    duel: room.duel,
  };
}

function getOrCreateHttpTransport(clientKey: string): ClientTransport {
  let transport = clientTransports.get(clientKey);
  if (!transport) {
    transport = {
      key: clientKey,
      pendingEvents: [],
      lastSeenAt: Date.now(),
    };
    clientTransports.set(clientKey, transport);
  }
  transport.lastSeenAt = Date.now();
  return transport;
}

function sanitizeClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleaned)) return null;
  return cleaned;
}

function sendToClient(clientKey: string, payload: ServerWsMessage): void {
  const transport = clientTransports.get(clientKey);
  if (!transport) return;

  if (transport.ws) {
    if (transport.ws.readyState === WebSocket.OPEN) {
      transport.ws.send(JSON.stringify(payload));
    }
    return;
  }

  const envelope: HttpEnvelope = { seq: ++globalHttpSeq, message: payload };
  if (activeHttpCapture && activeHttpCapture.clientKey === clientKey) {
    activeHttpCapture.events.push(envelope);
  }
  if (transport.sseRes && !transport.sseRes.writableEnded) {
    try {
      transport.sseRes.write(`data: ${JSON.stringify(envelope)}\n\n`);
    } catch {
      // Ignore write error; poll queue retains event
    }
  }
  transport.pendingEvents.push(envelope);
  if (transport.pendingEvents.length > 120) {
    transport.pendingEvents.splice(0, transport.pendingEvents.length - 120);
  }
}

function broadcastRoom(room: InternalRoom, payload: ServerWsMessage, excludePlayerId?: string): void {
  for (const player of room.players) {
    if (excludePlayerId && player.id === excludePlayerId) continue;
    sendToClient(player.clientKey, payload);
  }
}

function removePlayerFromCurrentRoom(clientKey: string): void {
  const session = clientToSession.get(clientKey);
  if (!session) return;
  clientToSession.delete(clientKey);

  const room = rooms.get(session.roomId);
  if (!room) return;

  room.players = room.players.filter((p) => p.id !== session.playerId);
  room.updatedAt = Date.now();

  if (room.players.length === 0) {
    rooms.delete(room.roomId);
    return;
  }

  if (room.hostId === session.playerId) {
    room.hostId = room.players[0].id;
  }

  // If a duel was running and opponent left, pause/reset back to idle safely
  if (room.duel.status === 'playing' || room.duel.status === 'round_result') {
    room.duel = createEmptyDuel();
  }

  broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
}

function handleClientMessage(clientKey: string, msg: ClientWsMessage): void {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

  if (msg.type === 'ping') {
    sendToClient(clientKey, { type: 'pong' });
    return;
  }

  if (msg.type === 'room:create') {
    removePlayerFromCurrentRoom(clientKey);
    const roomId = generateRoomId();
    const playerId = crypto.randomUUID();
    const name = sanitizeName(msg.name);

    const newRoom: InternalRoom = {
      roomId,
      hostId: playerId,
      mode: 'chat',
      players: [
        {
          id: playerId,
          name,
          score: 0,
          isKeyDown: false,
          liveBuffer: '',
          clientKey,
        },
      ],
      messages: [],
      duel: createEmptyDuel(),
      updatedAt: Date.now(),
    };

    rooms.set(roomId, newRoom);
    clientToSession.set(clientKey, { roomId, playerId });
    sendToClient(clientKey, { type: 'room:joined', playerId, room: toSnapshot(newRoom) });
    return;
  }

  if (msg.type === 'room:join') {
    const roomId = sanitizeRoomId(msg.roomId);
    if (!roomId || roomId.length < 4) {
      sendToClient(clientKey, {
        type: 'room:error',
        message: 'Masukkan ID Room yang valid (minimal 4 karakter).',
      });
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      sendToClient(clientKey, {
        type: 'room:error',
        message: `ID Room "${roomId}" tidak ditemukan atau sudah berakhir.`,
      });
      return;
    }

    const existingSession = clientToSession.get(clientKey);
    if (existingSession && existingSession.roomId === roomId) {
      sendToClient(clientKey, {
        type: 'room:joined',
        playerId: existingSession.playerId,
        room: toSnapshot(room),
      });
      return;
    }

    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      sendToClient(clientKey, {
        type: 'room:error',
        message: `Room "${roomId}" sudah penuh (maksimal 2 pemain untuk duel 1v1).`,
      });
      return;
    }

    removePlayerFromCurrentRoom(clientKey);
    const playerId = crypto.randomUUID();
    const name = sanitizeName(msg.name);

    room.players.push({
      id: playerId,
      name,
      score: 0,
      isKeyDown: false,
      liveBuffer: '',
      clientKey,
    });
    room.updatedAt = Date.now();
    clientToSession.set(clientKey, { roomId, playerId });

    const snapshot = toSnapshot(room);
    sendToClient(clientKey, { type: 'room:joined', playerId, room: snapshot });
    broadcastRoom(room, { type: 'room:state', room: snapshot }, playerId);
    return;
  }

  if (msg.type === 'room:leave') {
    removePlayerFromCurrentRoom(clientKey);
    return;
  }

  const session = clientToSession.get(clientKey);
  if (!session) {
    sendToClient(clientKey, {
      type: 'room:error',
      message: 'Anda belum bergabung ke dalam room.',
    });
    return;
  }

  const room = rooms.get(session.roomId);
  if (!room) {
    clientToSession.delete(clientKey);
    sendToClient(clientKey, { type: 'room:error', message: 'Room sudah tidak tersedia.' });
    return;
  }

  const player = room.players.find((p) => p.id === session.playerId);
  if (!player) return;

  room.updatedAt = Date.now();

  if (msg.type === 'mode:switch') {
    const nextMode: RoomMode = msg.mode === 'duel' ? 'duel' : 'chat';
    room.mode = nextMode;
    broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
    return;
  }

  if (msg.type === 'signal:keyDown') {
    player.isKeyDown = true;
    broadcastRoom(
      room,
      {
        type: 'signal:remote',
        playerId: player.id,
        isKeyDown: true,
        liveBuffer: player.liveBuffer,
      },
      player.id,
    );
    return;
  }

  if (msg.type === 'signal:keyUp') {
    player.isKeyDown = false;
    const sym = msg.symbol === '.' || msg.symbol === '-' ? msg.symbol : undefined;
    if (sym) {
      player.liveBuffer = (player.liveBuffer + sym).slice(0, 16);
    }
    broadcastRoom(
      room,
      {
        type: 'signal:remote',
        playerId: player.id,
        isKeyDown: false,
        liveBuffer: player.liveBuffer,
        symbol: sym,
      },
      player.id,
    );
    return;
  }

  if (msg.type === 'signal:buffer') {
    const safeBuffer =
      typeof msg.buffer === 'string'
        ? msg.buffer.replace(/[^.\- /]/g, '').slice(0, 120)
        : '';
    player.liveBuffer = safeBuffer;
    broadcastRoom(
      room,
      {
        type: 'signal:remote',
        playerId: player.id,
        isKeyDown: player.isKeyDown,
        liveBuffer: player.liveBuffer,
      },
      player.id,
    );
    return;
  }

  if (msg.type === 'chat:send') {
    const morse = sanitizeText(msg.morse, 240);
    const text = sanitizeText(msg.text, 120);
    if (!morse && !text) return;

    player.liveBuffer = '';
    player.isKeyDown = false;

    const chatMsg: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: player.id,
      senderName: player.name,
      morse,
      text,
      createdAt: Date.now(),
    };
    room.messages = [...room.messages, chatMsg].slice(-MAX_CHAT_HISTORY);

    broadcastRoom(room, { type: 'chat:message', message: chatMsg });
    broadcastRoom(
      room,
      {
        type: 'signal:remote',
        playerId: player.id,
        isKeyDown: false,
        liveBuffer: '',
      },
      player.id,
    );
    return;
  }

  if (msg.type === 'duel:start') {
    if (room.players.length < 2) {
      sendToClient(clientKey, {
        type: 'room:error',
        message: 'Menunggu pemain kedua bergabung untuk memulai duel 1v1.',
      });
      return;
    }
    const duelType: DuelType = msg.duelType === 'tebak' ? 'tebak' : 'ketuk';
    for (const p of room.players) {
      p.score = 0;
    }
    room.mode = 'duel';
    room.duel = pickDuelRound(duelType, 1);
    broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
    return;
  }

  if (msg.type === 'duel:submitAnswer') {
    if (room.duel.status !== 'playing') return;
    if (room.duel.lastSubmissionBy[player.id]?.correct) return;

    const rawAnswer = sanitizeText(msg.answer, 24);
    if (!rawAnswer) return;

    const elapsedMs = Math.max(0, Date.now() - room.duel.roundStartedAt);
    const isCorrect =
      room.duel.duelType === 'ketuk'
        ? rawAnswer.replace(/\s+/g, '') === room.duel.targetCode
        : rawAnswer.toUpperCase() === room.duel.targetChar;

    room.duel.lastSubmissionBy[player.id] = {
      value: rawAnswer,
      correct: isCorrect,
      timeMs: elapsedMs,
    };

    if (isCorrect) {
      const speedBonus = Math.max(0, Math.round((5000 - Math.min(5000, elapsedMs)) / 100));
      player.score += 100 + speedBonus;
      room.duel.roundWinnerId = player.id;
      room.duel.roundWinnerName = player.name;

      if (room.duel.round >= room.duel.maxRounds) {
        room.duel.status = 'finished';
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        if (sorted.length === 2 && sorted[0].score > sorted[1].score) {
          room.duel.matchWinnerId = sorted[0].id;
        } else {
          room.duel.matchWinnerId = null;
        }
      } else {
        room.duel.status = 'round_result';
      }
    } else if (room.duel.duelType === 'tebak') {
      // In choice mode, if both players guessed wrong, conclude the round with no winner
      const wrongCount = room.players.filter(
        (p) => room.duel.lastSubmissionBy[p.id] && !room.duel.lastSubmissionBy[p.id].correct,
      ).length;
      if (wrongCount >= room.players.length) {
        room.duel.roundWinnerId = null;
        room.duel.roundWinnerName = null;
        if (room.duel.round >= room.duel.maxRounds) {
          room.duel.status = 'finished';
          const sorted = [...room.players].sort((a, b) => b.score - a.score);
          room.duel.matchWinnerId =
            sorted.length === 2 && sorted[0].score > sorted[1].score ? sorted[0].id : null;
        } else {
          room.duel.status = 'round_result';
        }
      }
    }

    broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
    return;
  }

  if (msg.type === 'duel:nextRound') {
    if (room.duel.status !== 'round_result') return;
    if (room.players.length < 2) return;
    const nextRound = room.duel.round + 1;
    room.duel = pickDuelRound(room.duel.duelType, nextRound, room.duel.targetChar);
    broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
    return;
  }

  if (msg.type === 'duel:reset') {
    for (const p of room.players) {
      p.score = 0;
    }
    room.duel = createEmptyDuel();
    broadcastRoom(room, { type: 'room:state', room: toSnapshot(room) });
  }
}

// Periodically prune stale HTTP transports & idle rooms
setInterval(() => {
  const now = Date.now();
  const httpIdleCutoff = now - 25 * 1000;
  for (const [key, transport] of clientTransports.entries()) {
    if (!transport.ws) {
      const hasOpenSse = Boolean(transport.sseRes && !transport.sseRes.writableEnded);
      if (!hasOpenSse && transport.lastSeenAt < httpIdleCutoff) {
        removePlayerFromCurrentRoom(key);
        clientTransports.delete(key);
      }
    }
  }

  const roomCutoff = now - 45 * 60 * 1000;
  for (const [id, room] of rooms.entries()) {
    if (room.updatedAt < roomCutoff) {
      rooms.delete(id);
    }
  }
}, 10 * 1000).unref();

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/me/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const [progressRows, noteRows] = await Promise.all([
        getUserLearningProgress(user.id),
        getUserMorseNotes(user.id),
      ]);

      res.json({
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        },
        audioSettings: {
          wpm: user.audioWpm,
          frequency: user.audioFrequency,
          volume: user.audioVolume / 100,
        },
        learningProgress: progressRows.map((row) => ({
          stageId: row.stageId,
          bestScore: row.bestScore,
          completed: row.completed,
          tapMastered: row.tapMastered,
        })),
        notes: noteRows.map((note) => ({
          id: note.id,
          source: note.source,
          morse: note.morse,
          decodedText: note.decodedText,
          createdAt: note.createdAt,
        })),
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memuat profil pengguna.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/me/audio', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const wpm = Number(req.body?.wpm);
      const frequency = Number(req.body?.frequency);
      const volume = Number(req.body?.volume);
      if (!Number.isFinite(wpm) || !Number.isFinite(frequency) || !Number.isFinite(volume)) {
        res.status(400).json({ error: 'Nilai pengaturan audio tidak valid.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const updated = await updateUserAudioPreferences(user.id, {
        wpm,
        frequency,
        volumePercent: Math.round(volume * 100),
      });

      res.json({
        audioSettings: {
          wpm: updated.audioWpm,
          frequency: updated.audioFrequency,
          volume: updated.audioVolume / 100,
        },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menyimpan pengaturan audio.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/me/progress/:stageId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const stageId = Number(req.params.stageId);
      if (![1, 2, 3].includes(stageId)) {
        res.status(400).json({ error: 'Tahap belajar tidak valid.' });
        return;
      }

      const quizScorePct =
        typeof req.body?.quizScorePct === 'number' ? req.body.quizScorePct : undefined;
      const tapIncrement =
        typeof req.body?.tapIncrement === 'number' ? req.body.tapIncrement : undefined;

      const user = await getOrCreateUser(uid, email, displayName);
      const row = await upsertUserStageProgress(user.id, stageId, {
        quizScorePct,
        tapIncrement,
      });

      res.json({
        stageId: row.stageId,
        bestScore: row.bestScore,
        completed: row.completed,
        tapMastered: row.tapMastered,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memperbarui progres belajar.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/me/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const morse = sanitizeText(req.body?.morse, 600);
      const decodedText = sanitizeText(req.body?.decodedText, 300);
      const source = req.body?.source === 'penerjemah' ? 'penerjemah' : 'bebas';

      if (!morse || !decodedText) {
        res.status(400).json({ error: 'Isi kode Morse dan teks tidak boleh kosong.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const note = await createUserMorseNote(user.id, {
        source,
        morse,
        decodedText,
      });

      res.status(201).json({
        note: {
          id: note.id,
          source: note.source,
          morse: note.morse,
          decodedText: note.decodedText,
          createdAt: note.createdAt,
        },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menyimpan catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/me/notes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const noteId = Number(req.params.id);
      if (!Number.isInteger(noteId) || noteId <= 0) {
        res.status(400).json({ error: 'ID catatan tidak valid.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const deleted = await deleteUserMorseNote(user.id, noteId);
      if (!deleted) {
        res.status(404).json({ error: 'Catatan tidak ditemukan.' });
        return;
      }

      res.json({ deletedId: deleted.id });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menghapus catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/me/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      await clearUserMorseNotes(user.id);
      res.json({ ok: true });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal membersihkan catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  // HTTP SSE & Polling endpoints for multiplayer fallback when WebSockets are blocked by proxies
  app.get('/api/mp/events', (req, res) => {
    const clientId = sanitizeClientId(req.query.clientId);
    if (!clientId) {
      res.status(400).json({ error: 'clientId tidak valid.' });
      return;
    }

    const clientKey = `http:${clientId}`;
    const transport = getOrCreateHttpTransport(clientKey);

    if (transport.sseKeepalive) {
      clearInterval(transport.sseKeepalive);
      transport.sseKeepalive = undefined;
    }
    if (transport.sseRes && !transport.sseRes.writableEnded) {
      try {
        transport.sseRes.end();
      } catch {
        // Ignore
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    transport.sseRes = res;
    res.write('retry: 2000\n');
    res.write(`data: ${JSON.stringify({ ready: true })}\n\n`);

    const session = clientToSession.get(clientKey);
    if (session) {
      const room = rooms.get(session.roomId);
      if (room) {
        const envelope: HttpEnvelope = {
          seq: ++globalHttpSeq,
          message: { type: 'room:state', room: toSnapshot(room) },
        };
        res.write(`data: ${JSON.stringify(envelope)}\n\n`);
      }
    }

    transport.sseKeepalive = setInterval(() => {
      if (res.writableEnded) return;
      transport.lastSeenAt = Date.now();
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore
      }
    }, 12000);

    req.on('close', () => {
      if (transport.sseKeepalive) {
        clearInterval(transport.sseKeepalive);
        transport.sseKeepalive = undefined;
      }
      if (transport.sseRes === res) {
        transport.sseRes = undefined;
      }
    });
  });

  app.get('/api/mp/poll', (req, res) => {
    const clientId = sanitizeClientId(req.query.clientId);
    if (!clientId) {
      res.status(400).json({ error: 'clientId tidak valid.' });
      return;
    }

    const clientKey = `http:${clientId}`;
    const transport = getOrCreateHttpTransport(clientKey);
    const since = Number(req.query.since) || 0;

    const events = transport.pendingEvents.filter((item) => item.seq > since);
    if (since === 0) {
      const session = clientToSession.get(clientKey);
      if (session) {
        const room = rooms.get(session.roomId);
        if (room) {
          events.push({
            seq: ++globalHttpSeq,
            message: { type: 'room:state', room: toSnapshot(room) },
          });
        }
      }
    }

    res.json({
      ok: true,
      events,
      latestSeq: globalHttpSeq,
    });
  });

  app.post('/api/mp/action', (req, res) => {
    const clientId = sanitizeClientId(req.body?.clientId);
    const message = req.body?.message as ClientWsMessage | undefined;
    if (!clientId || !message || typeof message !== 'object' || typeof message.type !== 'string') {
      res.status(400).json({ error: 'Permintaan aksi multiplayer tidak valid.' });
      return;
    }

    const clientKey = `http:${clientId}`;
    getOrCreateHttpTransport(clientKey);

    const captured: HttpEnvelope[] = [];
    activeHttpCapture = { clientKey, events: captured };
    try {
      handleClientMessage(clientKey, message);
    } finally {
      activeHttpCapture = null;
    }

    res.json({
      ok: true,
      events: captured,
    });
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 8 * 1024,
  });

  wss.on('connection', (ws) => {
    const clientKey = `ws:${crypto.randomUUID()}`;
    clientTransports.set(clientKey, {
      key: clientKey,
      ws,
      pendingEvents: [],
      lastSeenAt: Date.now(),
    });

    ws.on('message', (data) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(data.toString()) as ClientWsMessage;
      } catch {
        sendToClient(clientKey, { type: 'room:error', message: 'Format pesan tidak valid.' });
        return;
      }
      handleClientMessage(clientKey, msg);
    });

    ws.on('close', () => {
      removePlayerFromCurrentRoom(clientKey);
      clientTransports.delete(clientKey);
    });

    ws.on('error', () => {
      removePlayerFromCurrentRoom(clientKey);
      clientTransports.delete(clientKey);
    });
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqPath = (request.url || '/').split('?')[0];
    if (reqPath === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio Morse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
