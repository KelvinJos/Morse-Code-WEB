import {
  addDoc,
  collection,
  doc,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ChatMessage,
  DuelState,
  DuelType,
  RoomDoc,
  RoomMode,
  SignalPulse,
} from '../types/multiplayer';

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
const DUEL_MAX_ROUNDS = 5;

export class RoomBusinessError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function sanitizeNickname(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 24) || 'Pemain';
}

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function sanitizeText(raw: string, maxLen: number): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function createEmptyDuel(): DuelState {
  return {
    status: 'idle',
    duelType: 'ketuk',
    round: 0,
    maxRounds: DUEL_MAX_ROUNDS,
    targetChar: '',
    targetCode: '',
    options: [],
    roundStartedAt: 0,
    roundWinnerId: '',
    roundWinnerName: '',
    hostWrongAnswer: '',
    guestWrongAnswer: '',
    matchWinnerId: '',
  };
}

function randomRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

function randomIndex(max: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

function pickDuelRound(duelType: DuelType, round: number, previousChar?: string): DuelState {
  const candidates = previousChar
    ? MORSE_DUEL_ITEMS.filter((item) => item.char !== previousChar)
    : MORSE_DUEL_ITEMS;
  const target = candidates[randomIndex(candidates.length)];

  const others = MORSE_DUEL_ITEMS.filter((item) => item.char !== target.char);
  const shuffledOthers: string[] = [];
  const used = new Set<number>();
  while (shuffledOthers.length < 3 && used.size < others.length) {
    const idx = randomIndex(others.length);
    if (!used.has(idx)) {
      used.add(idx);
      shuffledOthers.push(others[idx].char);
    }
  }

  const options = [target.char, ...shuffledOthers];
  for (let i = options.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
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
    roundWinnerId: '',
    roundWinnerName: '',
    hostWrongAnswer: '',
    guestWrongAnswer: '',
    matchWinnerId: '',
  };
}

function isPermissionOrAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  return code.includes('permission-denied') || code.includes('unauthenticated');
}

export async function createFirestoreRoom(uid: string, rawNickname: string): Promise<string> {
  const hostName = sanitizeNickname(rawNickname);

  for (let attempt = 0; attempt < 8; attempt++) {
    const roomId = randomRoomCode();
    const roomRef = doc(db, 'rooms', roomId);
    try {
      const created = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (snap.exists()) return false;

        tx.set(roomRef, {
          roomId,
          hostId: uid,
          hostName,
          guestId: '',
          guestName: '',
          hostScore: 0,
          guestScore: 0,
          hostLiveBuffer: '',
          guestLiveBuffer: '',
          mode: 'chat',
          duel: createEmptyDuel(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      });
      if (created) return roomId;
    } catch (error) {
      if (isPermissionOrAuthError(error)) {
        handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
      }
      throw new RoomBusinessError('Gagal membuat ID Room. Periksa koneksi lalu coba lagi.');
    }
  }

  throw new RoomBusinessError('Gagal membuat ID Room unik. Silakan coba lagi.');
}

export async function joinFirestoreRoom(
  uid: string,
  rawRoomCode: string,
  rawNickname: string,
): Promise<string> {
  const roomId = sanitizeRoomCode(rawRoomCode);
  if (roomId.length !== 6) {
    throw new RoomBusinessError('Masukkan ID Room 6 karakter yang valid.');
  }

  const guestName = sanitizeNickname(rawNickname);
  const roomRef = doc(db, 'rooms', roomId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new RoomBusinessError(`ID Room "${roomId}" tidak ditemukan atau sudah berakhir.`);
      }

      const data = snap.data() as RoomDoc;
      if (data.hostId === uid || data.guestId === uid) {
        return;
      }

      if (data.guestId && data.guestId !== '') {
        throw new RoomBusinessError(
          `Room "${roomId}" sudah penuh (maksimal 2 pemain untuk duel 1v1).`,
        );
      }

      tx.update(roomRef, {
        guestId: uid,
        guestName,
        guestScore: 0,
        guestLiveBuffer: '',
        updatedAt: serverTimestamp(),
      });
    });
    return roomId;
  } catch (error) {
    if (error instanceof RoomBusinessError) throw error;
    if (isPermissionOrAuthError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
    }
    throw new RoomBusinessError('Gagal bergabung ke room. Periksa koneksi lalu coba lagi.');
  }
}

export async function leaveFirestoreRoom(uid: string, roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;

      const data = snap.data() as RoomDoc;
      const isHost = data.hostId === uid;
      const isGuest = data.guestId === uid;
      if (!isHost && !isGuest) return;

      const duelInterrupted =
        data.duel.status === 'playing' || data.duel.status === 'round_result';
      const nextDuel = duelInterrupted ? createEmptyDuel() : data.duel;

      if (isHost && (!data.guestId || data.guestId === '')) {
        tx.delete(roomRef);
        return;
      }

      if (isHost && data.guestId) {
        tx.update(roomRef, {
          hostId: data.guestId,
          hostName: data.guestName || 'Pemain',
          hostScore: duelInterrupted ? 0 : data.guestScore,
          hostLiveBuffer: data.guestLiveBuffer || '',
          guestId: '',
          guestName: '',
          guestScore: 0,
          guestLiveBuffer: '',
          duel: nextDuel,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (isGuest) {
        tx.update(roomRef, {
          guestId: '',
          guestName: '',
          guestScore: 0,
          guestLiveBuffer: '',
          duel: nextDuel,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (isPermissionOrAuthError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
    }
  }
}

export async function switchRoomMode(roomId: string, mode: RoomMode): Promise<void> {
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      mode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateLiveBuffer(
  roomId: string,
  isHost: boolean,
  rawBuffer: string,
): Promise<void> {
  const safeBuffer = rawBuffer.replace(/[^.\- /]/g, '').slice(0, 120);
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      [isHost ? 'hostLiveBuffer' : 'guestLiveBuffer']: safeBuffer,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendRoomSignalTap(
  roomId: string,
  uid: string,
  symbol: '.' | '-',
  seq: number,
): Promise<void> {
  const path = `rooms/${roomId}/signals`;
  try {
    await addDoc(collection(db, 'rooms', roomId, 'signals'), {
      senderId: uid,
      symbol,
      seq: Math.max(1, Math.floor(seq)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendRoomChatMessage(
  roomId: string,
  uid: string,
  senderName: string,
  isHost: boolean,
  rawMorse: string,
  rawText: string,
): Promise<void> {
  const morse = sanitizeText(rawMorse, 240);
  const text = sanitizeText(rawText, 120);
  if (!morse && !text) return;

  const path = `rooms/${roomId}/messages`;
  try {
    const batch = writeBatch(db);
    const msgRef = doc(collection(db, 'rooms', roomId, 'messages'));
    batch.set(msgRef, {
      senderId: uid,
      senderName: sanitizeNickname(senderName),
      morse,
      text,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'rooms', roomId), {
      [isHost ? 'hostLiveBuffer' : 'guestLiveBuffer']: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function startDuelMatch(roomId: string, duelType: DuelType): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new RoomBusinessError('Room tidak ditemukan.');
      }
      const data = snap.data() as RoomDoc;
      if (!data.guestId) {
        throw new RoomBusinessError('Menunggu pemain kedua bergabung untuk memulai duel 1v1.');
      }
      if (data.duel.status !== 'idle' && data.duel.status !== 'finished') {
        return;
      }

      tx.update(roomRef, {
        mode: 'duel',
        hostScore: 0,
        guestScore: 0,
        duel: pickDuelRound(duelType, 1),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof RoomBusinessError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function submitDuelAnswer(
  roomId: string,
  uid: string,
  rawAnswer: string,
): Promise<void> {
  const answer = sanitizeText(rawAnswer, 24);
  if (!answer) return;

  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;

      const data = snap.data() as RoomDoc;
      const duel = { ...data.duel };
      if (duel.status !== 'playing') return;

      const isHost = data.hostId === uid;
      const isGuest = data.guestId === uid;
      if (!isHost && !isGuest) return;

      const elapsedMs = Math.max(0, Date.now() - duel.roundStartedAt);
      const isCorrect =
        duel.duelType === 'ketuk'
          ? answer.replace(/\s+/g, '') === duel.targetCode
          : answer.toUpperCase() === duel.targetChar;

      let nextHostScore = data.hostScore;
      let nextGuestScore = data.guestScore;

      if (isCorrect) {
        const speedBonus = Math.max(0, Math.round((5000 - Math.min(5000, elapsedMs)) / 100));
        const earned = Math.min(150, 100 + speedBonus);
        if (isHost) {
          nextHostScore += earned;
          duel.hostWrongAnswer = '';
        } else {
          nextGuestScore += earned;
          duel.guestWrongAnswer = '';
        }

        duel.roundWinnerId = uid;
        duel.roundWinnerName = isHost ? data.hostName : data.guestName;

        if (duel.round >= duel.maxRounds) {
          duel.status = 'finished';
          if (nextHostScore > nextGuestScore) {
            duel.matchWinnerId = data.hostId;
          } else if (nextGuestScore > nextHostScore) {
            duel.matchWinnerId = data.guestId;
          } else {
            duel.matchWinnerId = '';
          }
        } else {
          duel.status = 'round_result';
        }
      } else {
        if (isHost) {
          duel.hostWrongAnswer = answer;
        } else {
          duel.guestWrongAnswer = answer;
        }

        if (duel.duelType === 'tebak' && duel.hostWrongAnswer && duel.guestWrongAnswer) {
          duel.roundWinnerId = '';
          duel.roundWinnerName = '';
          if (duel.round >= duel.maxRounds) {
            duel.status = 'finished';
            if (nextHostScore > nextGuestScore) {
              duel.matchWinnerId = data.hostId;
            } else if (nextGuestScore > nextHostScore) {
              duel.matchWinnerId = data.guestId;
            } else {
              duel.matchWinnerId = '';
            }
          } else {
            duel.status = 'round_result';
          }
        }
      }

      if (isHost) {
        tx.update(roomRef, {
          hostScore: nextHostScore,
          duel,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(roomRef, {
          guestScore: nextGuestScore,
          duel,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function advanceDuelRound(roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const data = snap.data() as RoomDoc;
      if (data.duel.status !== 'round_result' || data.duel.round >= 5 || !data.guestId) {
        return;
      }
      tx.update(roomRef, {
        duel: pickDuelRound(data.duel.duelType, data.duel.round + 1, data.duel.targetChar),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function resetDuelMatch(roomId: string, switchToChat: boolean): Promise<void> {
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      ...(switchToChat ? { mode: 'chat' } : {}),
      hostScore: 0,
      guestScore: 0,
      duel: createEmptyDuel(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToRoom(
  roomId: string,
  onData: (room: RoomDoc | null) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as RoomDoc);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Error already logged with structured context
      }
    },
  );
}

export function subscribeToMessages(
  roomId: string,
  onData: (messages: ChatMessage[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomId}/messages`;
  const q = query(
    collection(db, 'rooms', roomId, 'messages'),
    orderBy('createdAt', 'asc'),
    limitToLast(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ChatMessage[] = snap.docs.map((d) => {
        const raw = d.data() as {
          senderId: string;
          senderName: string;
          morse: string;
          text: string;
          createdAt?: Timestamp | null;
        };
        return {
          id: d.id,
          senderId: raw.senderId,
          senderName: raw.senderName,
          morse: raw.morse,
          text: raw.text,
          createdAtMs: raw.createdAt ? raw.createdAt.toMillis() : Date.now(),
        };
      });
      onData(items);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Error already logged
      }
    },
  );
}

export function subscribeToSignals(
  roomId: string,
  onData: (signals: SignalPulse[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomId}/signals`;
  const q = query(
    collection(db, 'rooms', roomId, 'signals'),
    orderBy('createdAt', 'desc'),
    limit(15),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: SignalPulse[] = snap.docs
        .map((d) => {
          const raw = d.data() as {
            senderId: string;
            symbol: '.' | '-';
            seq: number;
            createdAt?: Timestamp | null;
          };
          return {
            id: d.id,
            senderId: raw.senderId,
            symbol: raw.symbol,
            seq: raw.seq,
            createdAtMs: raw.createdAt ? raw.createdAt.toMillis() : Date.now(),
          };
        })
        .reverse();
      onData(items);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Error already logged
      }
    },
  );
}
