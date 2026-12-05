import crypto from 'crypto';
import { and, asc, desc, eq, gt, lt } from 'drizzle-orm';
import { db } from './index.ts';
import { mpMessages, mpPlayers, mpRooms, mpSignals } from './schema.ts';
import type {
  CreateOrJoinResponse,
  DuelState,
  DuelType,
  MultiplayerAction,
  RoomMode,
  RoomSnapshot,
  RoomSyncResponse,
  SignalPulse,
} from '../types/multiplayer.ts';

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
const PLAYER_IDLE_TIMEOUT_MS = 35 * 1000;
const ROOM_IDLE_TIMEOUT_MS = 45 * 60 * 1000;
const SIGNAL_RETENTION_MS = 60 * 1000;

export class RoomActionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pemain';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 24) || 'Pemain';
}

export function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyTokenHash(token: string, expectedHash: string): boolean {
  const actualBuf = Buffer.from(hashToken(token), 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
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

function parseDuelJson(raw: string): DuelState {
  try {
    return JSON.parse(raw) as DuelState;
  } catch {
    return createEmptyDuel();
  }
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

function randomRoomCode(): string {
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

async function pruneRoomIdlePlayers(roomId: string): Promise<boolean> {
  const idleCutoff = new Date(Date.now() - PLAYER_IDLE_TIMEOUT_MS);
  const removed = await db
    .delete(mpPlayers)
    .where(and(eq(mpPlayers.roomId, roomId), lt(mpPlayers.lastSeenAt, idleCutoff)))
    .returning();

  if (removed.length === 0) return true;

  const remaining = await db
    .select()
    .from(mpPlayers)
    .where(eq(mpPlayers.roomId, roomId))
    .orderBy(asc(mpPlayers.joinedAt));

  if (remaining.length === 0) {
    await db.delete(mpRooms).where(eq(mpRooms.roomId, roomId));
    return false;
  }

  const roomRows = await db
    .select()
    .from(mpRooms)
    .where(eq(mpRooms.roomId, roomId))
    .limit(1);
  const room = roomRows[0];
  if (!room) return false;

  const removedIds = new Set(removed.map((p) => p.id));
  let nextHost = room.hostPlayerId;
  if (removedIds.has(nextHost)) {
    nextHost = remaining[0].id;
  }

  const currentDuel = parseDuelJson(room.duelJson);
  const nextDuel =
    currentDuel.status === 'playing' || currentDuel.status === 'round_result'
      ? createEmptyDuel()
      : currentDuel;

  await db
    .update(mpRooms)
    .set({
      hostPlayerId: nextHost,
      duelJson: JSON.stringify(nextDuel),
      updatedAt: new Date(),
    })
    .where(eq(mpRooms.roomId, roomId));

  return true;
}

export async function pruneExpiredRoomsAndSignals(): Promise<void> {
  try {
    const roomCutoff = new Date(Date.now() - ROOM_IDLE_TIMEOUT_MS);
    const signalCutoff = new Date(Date.now() - SIGNAL_RETENTION_MS);
    await Promise.all([
      db.delete(mpRooms).where(lt(mpRooms.updatedAt, roomCutoff)),
      db.delete(mpSignals).where(lt(mpSignals.createdAt, signalCutoff)),
    ]);
  } catch (error) {
    console.error('Failed to prune expired multiplayer data:', error);
  }
}

async function buildRoomSnapshot(
  roomId: string,
  sinceSeq?: number,
): Promise<RoomSyncResponse | null> {
  const roomRows = await db
    .select()
    .from(mpRooms)
    .where(eq(mpRooms.roomId, roomId))
    .limit(1);
  const room = roomRows[0];
  if (!room) return null;

  const [playersRows, messageRows, signalRows, latestSigRows] = await Promise.all([
    db
      .select()
      .from(mpPlayers)
      .where(eq(mpPlayers.roomId, roomId))
      .orderBy(asc(mpPlayers.joinedAt)),
    db
      .select()
      .from(mpMessages)
      .where(eq(mpMessages.roomId, roomId))
      .orderBy(asc(mpMessages.createdAt))
      .limit(MAX_CHAT_HISTORY),
    typeof sinceSeq === 'number'
      ? db
          .select()
          .from(mpSignals)
          .where(and(eq(mpSignals.roomId, roomId), gt(mpSignals.seq, sinceSeq)))
          .orderBy(asc(mpSignals.seq))
          .limit(60)
      : Promise.resolve([]),
    db
      .select({ seq: mpSignals.seq })
      .from(mpSignals)
      .where(eq(mpSignals.roomId, roomId))
      .orderBy(desc(mpSignals.seq))
      .limit(1),
  ]);

  const latestSeq = Math.max(
    sinceSeq ?? 0,
    latestSigRows[0]?.seq ?? 0,
    signalRows[signalRows.length - 1]?.seq ?? 0,
  );

  const snapshot: RoomSnapshot = {
    roomId: room.roomId,
    hostId: room.hostPlayerId,
    mode: room.mode === 'duel' ? 'duel' : 'chat',
    players: playersRows.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      isKeyDown: p.isKeyDown,
      liveBuffer: p.liveBuffer,
    })),
    messages: messageRows.map((m) => ({
      id: m.id,
      senderId: m.senderId,
      senderName: m.senderName,
      morse: m.morse,
      text: m.text,
      createdAt: m.createdAt.getTime(),
    })),
    duel: parseDuelJson(room.duelJson),
  };

  const signals: SignalPulse[] = signalRows
    .filter((s) => s.symbol === '.' || s.symbol === '-')
    .map((s) => ({
      seq: s.seq,
      playerId: s.playerId,
      symbol: s.symbol as '.' | '-',
    }));

  return {
    room: snapshot,
    signals,
    latestSeq,
  };
}

export async function createMultiplayerRoom(rawName: unknown): Promise<CreateOrJoinResponse> {
  try {
    const name = sanitizeName(rawName);
    const playerId = crypto.randomUUID();
    const playerToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(playerToken);
    const emptyDuelJson = JSON.stringify(createEmptyDuel());

    let createdRoomId = '';
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = randomRoomCode();
      const existing = await db
        .select({ roomId: mpRooms.roomId })
        .from(mpRooms)
        .where(eq(mpRooms.roomId, candidate))
        .limit(1);
      if (existing.length > 0) continue;

      await db.transaction(async (tx) => {
        await tx.insert(mpRooms).values({
          roomId: candidate,
          hostPlayerId: playerId,
          mode: 'chat',
          duelJson: emptyDuelJson,
          updatedAt: new Date(),
        });
        await tx.insert(mpPlayers).values({
          id: playerId,
          roomId: candidate,
          tokenHash,
          name,
          score: 0,
          isKeyDown: false,
          liveBuffer: '',
          joinedAt: new Date(),
          lastSeenAt: new Date(),
        });
      });

      createdRoomId = candidate;
      break;
    }

    if (!createdRoomId) {
      throw new Error('Gagal menghasilkan ID Room unik.');
    }

    const state = await buildRoomSnapshot(createdRoomId, 0);
    if (!state) {
      throw new Error('Room tidak ditemukan setelah dibuat.');
    }

    return {
      playerId,
      playerToken,
      room: state.room,
      latestSeq: state.latestSeq,
    };
  } catch (error) {
    if (error instanceof RoomActionError) throw error;
    console.error('Database createMultiplayerRoom failed:', error);
    throw new Error('Gagal membuat room baru. Silakan coba lagi.', { cause: error });
  }
}

export async function joinMultiplayerRoom(
  rawRoomId: unknown,
  rawName: unknown,
): Promise<CreateOrJoinResponse> {
  try {
    const roomId = sanitizeRoomId(rawRoomId);
    if (!roomId || roomId.length < 4) {
      throw new RoomActionError(400, 'Masukkan ID Room yang valid (minimal 4 karakter).');
    }

    const stillExists = await pruneRoomIdlePlayers(roomId);
    if (!stillExists) {
      throw new RoomActionError(
        404,
        `ID Room "${roomId}" tidak ditemukan atau sudah berakhir.`,
      );
    }

    const name = sanitizeName(rawName);
    const playerId = crypto.randomUUID();
    const playerToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(playerToken);

    await db.transaction(async (tx) => {
      const roomRows = await tx
        .select()
        .from(mpRooms)
        .where(eq(mpRooms.roomId, roomId))
        .limit(1);
      if (roomRows.length === 0) {
        throw new RoomActionError(
          404,
          `ID Room "${roomId}" tidak ditemukan atau sudah berakhir.`,
        );
      }

      const playersRows = await tx
        .select()
        .from(mpPlayers)
        .where(eq(mpPlayers.roomId, roomId));

      if (playersRows.length >= MAX_PLAYERS_PER_ROOM) {
        throw new RoomActionError(
          409,
          `Room "${roomId}" sudah penuh (maksimal 2 pemain untuk duel 1v1).`,
        );
      }

      await tx.insert(mpPlayers).values({
        id: playerId,
        roomId,
        tokenHash,
        name,
        score: 0,
        isKeyDown: false,
        liveBuffer: '',
        joinedAt: new Date(),
        lastSeenAt: new Date(),
      });

      await tx
        .update(mpRooms)
        .set({ updatedAt: new Date() })
        .where(eq(mpRooms.roomId, roomId));
    });

    const state = await buildRoomSnapshot(roomId, 0);
    if (!state) {
      throw new RoomActionError(404, 'Room sudah tidak tersedia.');
    }

    return {
      playerId,
      playerToken,
      room: state.room,
      latestSeq: state.latestSeq,
    };
  } catch (error) {
    if (error instanceof RoomActionError) throw error;
    console.error('Database joinMultiplayerRoom failed:', error);
    throw new Error('Gagal bergabung ke room. Silakan coba lagi.', { cause: error });
  }
}

async function verifyRoomPlayer(roomId: string, playerToken: string) {
  if (!playerToken) {
    throw new RoomActionError(401, 'Sesi pemain tidak valid.');
  }

  const playersRows = await db
    .select()
    .from(mpPlayers)
    .where(eq(mpPlayers.roomId, roomId));

  const matched = playersRows.find((p) => verifyTokenHash(playerToken, p.tokenHash));
  if (!matched) {
    throw new RoomActionError(401, 'Anda sudah keluar atau sesi room telah berakhir.');
  }
  return matched;
}

export async function syncMultiplayerRoomState(
  rawRoomId: unknown,
  playerToken: string,
  sinceSeq: number,
): Promise<RoomSyncResponse> {
  try {
    const roomId = sanitizeRoomId(rawRoomId);
    if (!roomId) {
      throw new RoomActionError(400, 'ID Room tidak valid.');
    }

    const player = await verifyRoomPlayer(roomId, playerToken);

    await db
      .update(mpPlayers)
      .set({ lastSeenAt: new Date() })
      .where(eq(mpPlayers.id, player.id));

    const stillExists = await pruneRoomIdlePlayers(roomId);
    if (!stillExists) {
      throw new RoomActionError(404, 'Room sudah berakhir.');
    }

    const state = await buildRoomSnapshot(roomId, Math.max(0, Math.floor(sinceSeq)));
    if (!state) {
      throw new RoomActionError(404, 'Room tidak ditemukan.');
    }

    return state;
  } catch (error) {
    if (error instanceof RoomActionError) throw error;
    console.error('Database syncMultiplayerRoomState failed:', error);
    throw new Error('Gagal menyinkronkan status room.', { cause: error });
  }
}

export async function leaveMultiplayerRoom(
  rawRoomId: unknown,
  playerToken: string,
): Promise<void> {
  try {
    const roomId = sanitizeRoomId(rawRoomId);
    if (!roomId || !playerToken) return;

    const playersRows = await db
      .select()
      .from(mpPlayers)
      .where(eq(mpPlayers.roomId, roomId));

    const leaving = playersRows.find((p) => verifyTokenHash(playerToken, p.tokenHash));
    if (!leaving) return;

    await db.delete(mpPlayers).where(eq(mpPlayers.id, leaving.id));

    const remaining = playersRows.filter((p) => p.id !== leaving.id);
    if (remaining.length === 0) {
      await db.delete(mpRooms).where(eq(mpRooms.roomId, roomId));
      return;
    }

    const roomRows = await db
      .select()
      .from(mpRooms)
      .where(eq(mpRooms.roomId, roomId))
      .limit(1);
    const room = roomRows[0];
    if (!room) return;

    const nextHost = room.hostPlayerId === leaving.id ? remaining[0].id : room.hostPlayerId;
    const currentDuel = parseDuelJson(room.duelJson);
    const nextDuel =
      currentDuel.status === 'playing' || currentDuel.status === 'round_result'
        ? createEmptyDuel()
        : currentDuel;

    await db
      .update(mpRooms)
      .set({
        hostPlayerId: nextHost,
        duelJson: JSON.stringify(nextDuel),
        updatedAt: new Date(),
      })
      .where(eq(mpRooms.roomId, roomId));
  } catch (error) {
    console.error('Database leaveMultiplayerRoom failed:', error);
    throw new Error('Gagal keluar dari room.', { cause: error });
  }
}

export async function executeMultiplayerAction(
  rawRoomId: unknown,
  playerToken: string,
  action: MultiplayerAction,
  sinceSeq: number,
): Promise<RoomSyncResponse> {
  try {
    const roomId = sanitizeRoomId(rawRoomId);
    if (!roomId) {
      throw new RoomActionError(400, 'ID Room tidak valid.');
    }

    const player = await verifyRoomPlayer(roomId, playerToken);

    await db.transaction(async (tx) => {
      const roomRows = await tx
        .select()
        .from(mpRooms)
        .where(eq(mpRooms.roomId, roomId))
        .limit(1);
      const room = roomRows[0];
      if (!room) {
        throw new RoomActionError(404, 'Room sudah tidak tersedia.');
      }

      const playersRows = await tx
        .select()
        .from(mpPlayers)
        .where(eq(mpPlayers.roomId, roomId))
        .orderBy(asc(mpPlayers.joinedAt));

      await tx
        .update(mpPlayers)
        .set({ lastSeenAt: new Date() })
        .where(eq(mpPlayers.id, player.id));

      if (action.type === 'mode:switch') {
        const nextMode: RoomMode = action.mode === 'duel' ? 'duel' : 'chat';
        await tx
          .update(mpRooms)
          .set({ mode: nextMode, updatedAt: new Date() })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'signal:tap') {
        const sym = action.symbol === '-' ? '-' : '.';
        await tx.insert(mpSignals).values({
          roomId,
          playerId: player.id,
          symbol: sym,
          createdAt: new Date(),
        });
        await tx
          .update(mpRooms)
          .set({ updatedAt: new Date() })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'signal:buffer') {
        const safeBuffer =
          typeof action.buffer === 'string'
            ? action.buffer.replace(/[^.\- /]/g, '').slice(0, 120)
            : '';
        await tx
          .update(mpPlayers)
          .set({ liveBuffer: safeBuffer, lastSeenAt: new Date() })
          .where(eq(mpPlayers.id, player.id));
        await tx
          .update(mpRooms)
          .set({ updatedAt: new Date() })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'chat:send') {
        const morse = sanitizeText(action.morse, 240);
        const text = sanitizeText(action.text, 120);
        if (!morse && !text) return;

        await tx
          .update(mpPlayers)
          .set({ liveBuffer: '', isKeyDown: false, lastSeenAt: new Date() })
          .where(eq(mpPlayers.id, player.id));

        await tx.insert(mpMessages).values({
          id: crypto.randomUUID(),
          roomId,
          senderId: player.id,
          senderName: player.name,
          morse,
          text,
          createdAt: new Date(),
        });

        const allMsgs = await tx
          .select({ id: mpMessages.id })
          .from(mpMessages)
          .where(eq(mpMessages.roomId, roomId))
          .orderBy(desc(mpMessages.createdAt));

        if (allMsgs.length > MAX_CHAT_HISTORY) {
          for (const staleMsg of allMsgs.slice(MAX_CHAT_HISTORY)) {
            await tx.delete(mpMessages).where(eq(mpMessages.id, staleMsg.id));
          }
        }

        await tx
          .update(mpRooms)
          .set({ updatedAt: new Date() })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'duel:start') {
        if (playersRows.length < 2) {
          throw new RoomActionError(
            400,
            'Menunggu pemain kedua bergabung untuk memulai duel 1v1.',
          );
        }
        const duelType: DuelType = action.duelType === 'tebak' ? 'tebak' : 'ketuk';
        await tx
          .update(mpPlayers)
          .set({ score: 0 })
          .where(eq(mpPlayers.roomId, roomId));

        const nextDuel = pickDuelRound(duelType, 1);
        await tx
          .update(mpRooms)
          .set({
            mode: 'duel',
            duelJson: JSON.stringify(nextDuel),
            updatedAt: new Date(),
          })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'duel:submitAnswer') {
        const [lockedRoom] = await tx
          .update(mpRooms)
          .set({ updatedAt: new Date() })
          .where(eq(mpRooms.roomId, roomId))
          .returning();
        if (!lockedRoom) return;

        const duel = parseDuelJson(lockedRoom.duelJson);
        if (duel.status !== 'playing') return;
        if (duel.lastSubmissionBy[player.id]?.correct) return;

        const rawAnswer = sanitizeText(action.answer, 24);
        if (!rawAnswer) return;

        const elapsedMs = Math.max(0, Date.now() - duel.roundStartedAt);
        const isCorrect =
          duel.duelType === 'ketuk'
            ? rawAnswer.replace(/\s+/g, '') === duel.targetCode
            : rawAnswer.toUpperCase() === duel.targetChar;

        duel.lastSubmissionBy[player.id] = {
          value: rawAnswer,
          correct: isCorrect,
          timeMs: elapsedMs,
        };

        if (isCorrect) {
          const speedBonus = Math.max(
            0,
            Math.round((5000 - Math.min(5000, elapsedMs)) / 100),
          );
          const nextScore = player.score + 100 + speedBonus;
          await tx
            .update(mpPlayers)
            .set({ score: nextScore, lastSeenAt: new Date() })
            .where(eq(mpPlayers.id, player.id));

          duel.roundWinnerId = player.id;
          duel.roundWinnerName = player.name;

          const updatedScores = playersRows.map((p) => ({
            id: p.id,
            score: p.id === player.id ? nextScore : p.score,
          }));

          if (duel.round >= duel.maxRounds) {
            duel.status = 'finished';
            const sorted = [...updatedScores].sort((a, b) => b.score - a.score);
            duel.matchWinnerId =
              sorted.length === 2 && sorted[0].score > sorted[1].score
                ? sorted[0].id
                : null;
          } else {
            duel.status = 'round_result';
          }
        } else if (duel.duelType === 'tebak') {
          const wrongCount = playersRows.filter(
            (p) => duel.lastSubmissionBy[p.id] && !duel.lastSubmissionBy[p.id].correct,
          ).length;
          if (wrongCount >= playersRows.length) {
            duel.roundWinnerId = null;
            duel.roundWinnerName = null;
            if (duel.round >= duel.maxRounds) {
              duel.status = 'finished';
              const sorted = [...playersRows].sort((a, b) => b.score - a.score);
              duel.matchWinnerId =
                sorted.length === 2 && sorted[0].score > sorted[1].score
                  ? sorted[0].id
                  : null;
            } else {
              duel.status = 'round_result';
            }
          }
        }

        await tx
          .update(mpRooms)
          .set({
            duelJson: JSON.stringify(duel),
            updatedAt: new Date(),
          })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'duel:nextRound') {
        const duel = parseDuelJson(room.duelJson);
        if (duel.status !== 'round_result') return;
        if (playersRows.length < 2) return;
        const nextDuel = pickDuelRound(duel.duelType, duel.round + 1, duel.targetChar);
        await tx
          .update(mpRooms)
          .set({
            duelJson: JSON.stringify(nextDuel),
            updatedAt: new Date(),
          })
          .where(eq(mpRooms.roomId, roomId));
        return;
      }

      if (action.type === 'duel:reset') {
        await tx
          .update(mpPlayers)
          .set({ score: 0 })
          .where(eq(mpPlayers.roomId, roomId));
        await tx
          .update(mpRooms)
          .set({
            duelJson: JSON.stringify(createEmptyDuel()),
            updatedAt: new Date(),
          })
          .where(eq(mpRooms.roomId, roomId));
      }
    });

    const state = await buildRoomSnapshot(roomId, Math.max(0, Math.floor(sinceSeq)));
    if (!state) {
      throw new RoomActionError(404, 'Room sudah tidak tersedia.');
    }
    return state;
  } catch (error) {
    if (error instanceof RoomActionError) throw error;
    console.error('Database executeMultiplayerAction failed:', error);
    throw new Error('Gagal memproses aksi multiplayer.', { cause: error });
  }
}
