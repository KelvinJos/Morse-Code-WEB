import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Copy,
  Check,
  LogOut,
  LogIn,
  Send,
  Swords,
  MessageSquare,
  Volume2,
  VolumeX,
  Trophy,
  Play,
  RotateCcw,
  AlertCircle,
  Link2,
  ArrowRight,
  Delete,
} from 'lucide-react';
import {
  getUnitDurationMs,
  MorseSymbol,
  parseMorseToText,
  parseTextToMorseTokens,
  REVERSE_MORSE_MAP,
} from '../data/morseData';
import { AudioSettings, morseAudio, playQuickMorseString } from '../utils/morseAudio';
import { useAuth } from '../contexts/AuthContext';
import {
  ChatMessage,
  DuelType,
  RoomDoc,
  RoomMode,
  SignalPulse,
} from '../types/multiplayer';
import {
  advanceDuelRound,
  createFirestoreRoom,
  joinFirestoreRoom,
  leaveFirestoreRoom,
  resetDuelMatch,
  RoomBusinessError,
  sendRoomChatMessage,
  sendRoomSignalTap,
  startDuelMatch,
  submitDuelAnswer,
  subscribeToMessages,
  subscribeToRoom,
  subscribeToSignals,
  switchRoomMode,
  updateLiveBuffer,
} from '../services/firestoreMultiplayer';
import { TelegraphKeyPad } from './TelegraphKeyPad';

interface MultiplayerViewProps {
  audioSettings: AudioSettings;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
}

const NICKNAME_STORAGE_KEY = 'studio-morse-nickname';

export const MultiplayerView: React.FC<MultiplayerViewProps> = ({
  audioSettings,
  initialRoomCode,
  onClearInitialRoomCode,
}) => {
  const { user, authLoading, signInWithGoogle } = useAuth();

  const [nickname, setNickname] = useState<string>(() => {
    try {
      return localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode ?? '');
  const [lobbyAction, setLobbyAction] = useState<'create' | 'join' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomDoc | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [muteOpponentAudio, setMuteOpponentAudio] = useState(false);
  const [copiedType, setCopiedType] = useState<'id' | 'link' | null>(null);

  const [chatMorseStream, setChatMorseStream] = useState('');
  const [chatBuffer, setChatBuffer] = useState('');
  const [chatAutoCommit, setChatAutoCommit] = useState(true);
  const [quickTextInput, setQuickTextInput] = useState('');

  const [selectedDuelType, setSelectedDuelType] = useState<DuelType>('ketuk');
  const [duelTapBuffer, setDuelTapBuffer] = useState('');
  const [isLocalKeyDown, setIsLocalKeyDown] = useState(false);
  const [remoteFlashLit, setRemoteFlashLit] = useState(false);

  const signalSeqRef = useRef<number>(1);
  const roomJoinedAtMsRef = useRef<number>(0);
  const playedSignalIdsRef = useRef<Set<string>>(new Set());
  const signalTimersRef = useRef<number[]>([]);
  const bufferDebounceRef = useRef<number | null>(null);
  const prevSentBufferRef = useRef<string>('');
  const lastPlayedDuelRoundRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  const onClearInitialRoomCodeRef = useRef(onClearInitialRoomCode);
  onClearInitialRoomCodeRef.current = onClearInitialRoomCode;
  const audioRef = useRef(audioSettings);
  audioRef.current = audioSettings;
  const muteRef = useRef(muteOpponentAudio);
  muteRef.current = muteOpponentAudio;

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (user && !nickname) {
      const first = user.displayName?.trim().split(/\s+/)[0] || '';
      if (first) {
        setNickname(first.slice(0, 24));
      }
    }
  }, [nickname, user]);

  useEffect(() => {
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, nickname);
    } catch {
      // Ignore
    }
  }, [nickname]);

  const clearSignalTimers = useCallback(() => {
    for (const id of signalTimersRef.current) {
      window.clearTimeout(id);
    }
    signalTimersRef.current = [];
    setRemoteFlashLit(false);
  }, []);

  const resetRoomState = useCallback(
    (message?: string) => {
      clearSignalTimers();
      if (bufferDebounceRef.current !== null) {
        window.clearTimeout(bufferDebounceRef.current);
        bufferDebounceRef.current = null;
      }
      playedSignalIdsRef.current.clear();
      prevSentBufferRef.current = '';
      lastPlayedDuelRoundRef.current = 0;
      morseAudio.stopRemoteTone();
      setActiveRoomId(null);
      setRoom(null);
      setMessages([]);
      setIsLocalKeyDown(false);
      setChatBuffer('');
      setChatMorseStream('');
      setDuelTapBuffer('');
      if (message) {
        setErrorMsg(message);
      }
    },
    [clearSignalTimers],
  );

  const scheduleOpponentSignals = useCallback(
    (pulses: SignalPulse[], myUid: string) => {
      const fresh = pulses.filter(
        (p) =>
          p.senderId !== myUid &&
          !playedSignalIdsRef.current.has(p.id) &&
          p.createdAtMs >= roomJoinedAtMsRef.current - 1500,
      );

      for (const p of pulses) {
        playedSignalIdsRef.current.add(p.id);
      }
      if (playedSignalIdsRef.current.size > 120) {
        const recent = new Set(pulses.map((p) => p.id));
        playedSignalIdsRef.current = recent;
      }

      if (fresh.length === 0) return;

      const toPlay = fresh.slice(-10);
      const unitMs = getUnitDurationMs(audioRef.current.wpm);
      const remoteFreq = Math.max(360, audioRef.current.frequency - 140);

      let offsetMs = 0;
      for (const sig of toPlay) {
        const dur = sig.symbol === '-' ? unitMs * 3 : unitMs;
        const startTimer = window.setTimeout(() => {
          if (unmountedRef.current) return;
          setRemoteFlashLit(true);
          if (!muteRef.current) {
            morseAudio.playTonePulse(dur, remoteFreq, audioRef.current.volume);
          }
        }, offsetMs);

        const endTimer = window.setTimeout(() => {
          if (unmountedRef.current) return;
          setRemoteFlashLit(false);
        }, offsetMs + dur);

        signalTimersRef.current.push(startTimer, endTimer);
        offsetMs += dur + unitMs;
      }
    },
    [],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearSignalTimers();
      if (bufferDebounceRef.current !== null) {
        window.clearTimeout(bufferDebounceRef.current);
      }
      morseAudio.stopRemoteTone();
    };
  }, [clearSignalTimers]);

  // Real-time Firestore listeners (only attached while authenticated & inside a room)
  useEffect(() => {
    if (!user?.uid || !activeRoomId) return;

    const uid = user.uid;
    let disposed = false;

    const unsubRoom = subscribeToRoom(
      activeRoomId,
      (nextRoom) => {
        if (disposed) return;
        if (!nextRoom) {
          resetRoomState('Room telah berakhir karena semua pemain keluar.');
          return;
        }
        if (nextRoom.hostId !== uid && nextRoom.guestId !== uid) {
          resetRoomState('Sesi Anda di room ini telah berakhir.');
          return;
        }
        setRoom(nextRoom);
      },
      () => {
        if (!disposed) {
          setErrorMsg('Koneksi sinkronisasi room terganggu. Memuat ulang...');
        }
      },
    );

    const unsubMessages = subscribeToMessages(
      activeRoomId,
      (nextMessages) => {
        if (!disposed) {
          setMessages(nextMessages);
        }
      },
      () => {
        // Non-fatal; room listener handles critical errors
      },
    );

    const unsubSignals = subscribeToSignals(
      activeRoomId,
      (pulses) => {
        if (!disposed) {
          scheduleOpponentSignals(pulses, uid);
        }
      },
      () => {
        // Non-fatal
      },
    );

    return () => {
      disposed = true;
      unsubRoom();
      unsubMessages();
      unsubSignals();
    };
  }, [activeRoomId, resetRoomState, scheduleOpponentSignals, user?.uid]);

  // Leave room gracefully if user signs out
  useEffect(() => {
    if (!user && activeRoomId) {
      resetRoomState();
    }
  }, [activeRoomId, resetRoomState, user]);

  useEffect(() => {
    if (!room || room.mode !== 'duel' || room.duel.status !== 'playing') {
      if (room?.duel.status !== 'playing') {
        lastPlayedDuelRoundRef.current = 0;
      }
      return;
    }
    if (room.duel.round !== lastPlayedDuelRoundRef.current) {
      lastPlayedDuelRoundRef.current = room.duel.round;
      setDuelTapBuffer('');
      if (room.duel.duelType === 'tebak' && room.duel.targetChar) {
        playQuickMorseString(
          parseTextToMorseTokens(room.duel.targetChar).tokens,
          audioSettings,
        );
      }
    }
  }, [audioSettings, room]);

  const isHost = Boolean(user?.uid && room && room.hostId === user.uid);

  const me = useMemo(() => {
    if (!room || !user?.uid) return null;
    if (room.hostId === user.uid) {
      return {
        id: room.hostId,
        name: room.hostName,
        score: room.hostScore,
        liveBuffer: room.hostLiveBuffer,
      };
    }
    if (room.guestId === user.uid) {
      return {
        id: room.guestId,
        name: room.guestName,
        score: room.guestScore,
        liveBuffer: room.guestLiveBuffer,
      };
    }
    return null;
  }, [room, user?.uid]);

  const opponent = useMemo(() => {
    if (!room || !user?.uid) return null;
    if (room.hostId === user.uid) {
      return room.guestId
        ? {
            id: room.guestId,
            name: room.guestName,
            score: room.guestScore,
            liveBuffer: room.guestLiveBuffer,
          }
        : null;
    }
    return {
      id: room.hostId,
      name: room.hostName,
      score: room.hostScore,
      liveBuffer: room.hostLiveBuffer,
    };
  }, [room, user?.uid]);

  const playerCount = room ? (room.guestId ? 2 : 1) : 0;

  const combinedChatMorse = useMemo(() => {
    const base = chatMorseStream.trimEnd();
    if (!chatBuffer) return base;
    return base ? `${base} ${chatBuffer}` : chatBuffer;
  }, [chatBuffer, chatMorseStream]);

  const decodedChatDraft = useMemo(
    () => parseMorseToText(combinedChatMorse),
    [combinedChatMorse],
  );

  // Debounce live draft buffer writes (>= 1s) to respect Firestore quota efficiency
  useEffect(() => {
    if (!room || !activeRoomId || room.mode !== 'chat') {
      prevSentBufferRef.current = '';
      if (bufferDebounceRef.current !== null) {
        window.clearTimeout(bufferDebounceRef.current);
        bufferDebounceRef.current = null;
      }
      return;
    }
    if (prevSentBufferRef.current === combinedChatMorse) return;
    prevSentBufferRef.current = combinedChatMorse;

    if (bufferDebounceRef.current !== null) {
      window.clearTimeout(bufferDebounceRef.current);
    }
    bufferDebounceRef.current = window.setTimeout(() => {
      bufferDebounceRef.current = null;
      void updateLiveBuffer(activeRoomId, isHost, combinedChatMorse).catch(() => {});
    }, 1000);
  }, [activeRoomId, combinedChatMorse, isHost, room]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || lobbyAction) return;
    setErrorMsg(null);
    setLobbyAction('create');

    try {
      const createdId = await createFirestoreRoom(user.uid, nickname || user.displayName || 'Pemain 1');
      roomJoinedAtMsRef.current = Date.now();
      playedSignalIdsRef.current.clear();
      setActiveRoomId(createdId);
      onClearInitialRoomCodeRef.current?.();
    } catch (err) {
      if (err instanceof RoomBusinessError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal membuat ID Room. Pastikan akun terverifikasi dan koneksi stabil.');
      }
    } finally {
      setLobbyAction(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || lobbyAction) return;
    setErrorMsg(null);

    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg('Masukkan ID Room terlebih dahulu.');
      return;
    }

    setLobbyAction('join');
    try {
      const joinedId = await joinFirestoreRoom(
        user.uid,
        cleaned,
        nickname || user.displayName || 'Pemain 2',
      );
      roomJoinedAtMsRef.current = Date.now();
      playedSignalIdsRef.current.clear();
      setActiveRoomId(joinedId);
      onClearInitialRoomCodeRef.current?.();
    } catch (err) {
      if (err instanceof RoomBusinessError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal bergabung ke room. Periksa ID Room dan koneksi Anda.');
      }
    } finally {
      setLobbyAction(null);
    }
  };

  const handleLeaveRoom = async () => {
    const targetRoomId = activeRoomId;
    const uid = user?.uid;
    resetRoomState();
    if (targetRoomId && uid) {
      await leaveFirestoreRoom(uid, targetRoomId).catch(() => {});
    }
  };

  const handleCopyInvite = async (type: 'id' | 'link') => {
    if (!room) return;
    const value =
      type === 'id'
        ? room.roomId
        : `${window.location.origin}${window.location.pathname}?room=${room.roomId}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  const emitTapPulse = useCallback(
    (sym: '.' | '-') => {
      if (!activeRoomId || !user?.uid) return;
      const nextSeq = signalSeqRef.current++;
      void sendRoomSignalTap(activeRoomId, user.uid, sym, nextSeq).catch(() => {});
    },
    [activeRoomId, user?.uid],
  );

  const handleSendMorseChat = () => {
    if (!activeRoomId || !user?.uid || !me || !combinedChatMorse.trim()) return;
    if (bufferDebounceRef.current !== null) {
      window.clearTimeout(bufferDebounceRef.current);
      bufferDebounceRef.current = null;
    }
    prevSentBufferRef.current = '';
    const morseToSend = combinedChatMorse.trim();
    const textToSend = decodedChatDraft.text.trim() || '—';
    setChatBuffer('');
    setChatMorseStream('');
    void sendRoomChatMessage(
      activeRoomId,
      user.uid,
      me.name,
      isHost,
      morseToSend,
      textToSend,
    ).catch(() => {
      setErrorMsg('Gagal mengirim pesan. Coba lagi.');
    });
  };

  const handleSendQuickTextChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || !user?.uid || !me) return;
    const cleaned = quickTextInput.trim();
    if (!cleaned) return;
    const parsed = parseTextToMorseTokens(cleaned);
    setQuickTextInput('');
    void sendRoomChatMessage(
      activeRoomId,
      user.uid,
      me.name,
      isHost,
      parsed.morseString,
      cleaned.toUpperCase(),
    ).catch(() => {
      setErrorMsg('Gagal mengirim pesan teks. Coba lagi.');
    });
  };

  const handleDuelTapSymbol = useCallback(
    (sym: MorseSymbol) => {
      if (!room || !activeRoomId || !user?.uid || room.duel.status !== 'playing') return;
      const next = duelTapBuffer + sym;
      setDuelTapBuffer(next);
      if (next === room.duel.targetCode) {
        void submitDuelAnswer(activeRoomId, user.uid, next).catch(() => {});
      }
    },
    [activeRoomId, duelTapBuffer, room, user?.uid],
  );

  const handleDuelSubmitTap = () => {
    if (!activeRoomId || !user?.uid || !duelTapBuffer) return;
    void submitDuelAnswer(activeRoomId, user.uid, duelTapBuffer).catch(() => {});
  };

  const remoteFreq = Math.max(360, audioSettings.frequency - 140);

  // --- LOBBY VIEW ---
  if (!activeRoomId || !room) {
    return (
      <div className="space-y-6">
        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-sm text-[var(--status-err-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Lobby Pane (7 cols) */}
          <section className="fresh-panel space-y-6 p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  Lobi Koneksi 1v1 (ID Room)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Buat ID Room baru atau masukkan kode dari teman untuk terhubung langsung.
                </p>
              </div>
              <span className="font-mono text-xs text-[var(--ink-secondary)]">
                {authLoading
                  ? 'Memeriksa akun...'
                  : !user
                    ? 'Perlu Masuk Google'
                    : lobbyAction
                      ? 'Menghubungkan...'
                      : 'Siap Terhubung'}
              </span>
            </div>

            {!authLoading && !user ? (
              <div className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Masuk untuk Bermain Multiplayer 1v1
                </h3>
                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  Masuk dengan Akun Google agar dapat membuat ID Room, mengirim sinyal telegraf
                  real-time, dan bertanding duel 1v1 dengan aman di perangkat mana pun.
                </p>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Masuk dengan Google</span>
                </button>
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="mp-nickname"
                    className="block text-xs font-medium text-[var(--ink-secondary)]"
                  >
                    Nama Panggilan Anda
                  </label>
                  <input
                    id="mp-nickname"
                    type="text"
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Misal: Operator Budi"
                    className="mt-2 h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:bg-[var(--bg-panel)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <form
                    onSubmit={handleCreateRoom}
                    className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                        Buat Room Baru
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                        Menghasilkan ID Room 6 karakter untuk mengundang 1 lawan.
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={authLoading || !user || lobbyAction !== null}
                      className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Users className="h-4 w-4" aria-hidden="true" />
                      <span>{lobbyAction === 'create' ? 'Membuat Room...' : 'Buat ID Room'}</span>
                    </button>
                  </form>

                  <form
                    onSubmit={handleJoinRoom}
                    className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5"
                  >
                    <div>
                      <label
                        htmlFor="mp-room-id"
                        className="block text-sm font-semibold text-[var(--ink-primary)]"
                      >
                        Gabung Pakai ID Room
                      </label>
                      <input
                        id="mp-room-id"
                        type="text"
                        maxLength={6}
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="Contoh: A7K9M2"
                        className="mt-2.5 h-10 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 font-mono text-sm font-semibold tracking-widest text-[var(--ink-primary)] uppercase placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:normal-case focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={authLoading || !user || lobbyAction !== null}
                      className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-recessed)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>{lobbyAction === 'join' ? 'Bergabung...' : 'Gabung Room'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </form>
                </div>
              </>
            )}
          </section>

          {/* Right Guide Pane (5 cols) */}
          <aside className="fresh-panel space-y-5 p-6 lg:col-span-5">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Prosedur Sesi Multiplayer 1v1
            </h3>
            <ol className="space-y-4 text-sm text-[var(--ink-secondary)]">
              <li className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  01 · Bagikan ID Room
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Salin kode ID Room atau tautan undangan lalu kirim ke teman Anda (dibatasi
                  maksimal 2 pemain per room).
                </p>
              </li>
              <li className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  02 · Sinyal &amp; Audio Real-Time
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Setiap ketukan sakelar telegraf lawan langsung memancarkan bunyi nada dan lampu
                  indikator di layar Anda.
                </p>
              </li>
              <li className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  03 · Obrolan &amp; Duel Adu Cepat
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Kirim pesan Morse dua arah atau mulai Duel Adu Cepat 5 ronde untuk bertanding
                  kecepatan.
                </p>
              </li>
            </ol>
          </aside>
        </div>
      </div>
    );
  }

  // --- ACTIVE ROOM VIEW ---
  const myWrongAnswer = isHost ? room.duel.hostWrongAnswer : room.duel.guestWrongAnswer;
  const parsedOpponentBuffer = opponent?.liveBuffer
    ? parseMorseToText(opponent.liveBuffer).text
    : '';

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-sm text-[var(--status-err-text)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Room Top Bar */}
      <section className="fresh-panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)]">
              <span>ID Room · {playerCount} / 2 Pemain</span>
              <span>·</span>
              <span className="font-semibold text-[var(--status-ok-text)]">Terhubung</span>
            </div>
            <div className="font-mono text-xl font-bold tracking-widest text-[var(--ink-primary)]">
              {room.roomId}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyInvite('id')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {copiedType === 'id' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok-text)]" />
                  <span>ID Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin ID</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyInvite('link')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {copiedType === 'link' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok-text)]" />
                  <span>Tautan Tersalin</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Salin Tautan</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1">
            <button
              type="button"
              onClick={() => void switchRoomMode(room.roomId, 'chat' satisfies RoomMode)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                room.mode === 'chat'
                  ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Obrolan Telegraf</span>
            </button>
            <button
              type="button"
              onClick={() => void switchRoomMode(room.roomId, 'duel' satisfies RoomMode)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                room.mode === 'duel'
                  ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Swords className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Duel Adu Cepat</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMuteOpponentAudio((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            {muteOpponentAudio ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[var(--status-err-text)]" aria-hidden="true" />
                <span>Suara Lawan: Bisu</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>Suara Lawan: Aktif</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleLeaveRoom()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--status-err-text)] transition-opacity hover:opacity-90"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </section>

      {/* Dual 1v1 Signal Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Me */}
        <div className="fresh-panel p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className={`inline-block h-4 w-4 rounded-full border transition-all ${
                  isLocalKeyDown
                    ? 'border-[var(--signal-dit)] bg-[var(--signal-dit)] ring-4 ring-[var(--accent-soft)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-recessed)]'
                }`}
              />
              <div>
                <div className="text-sm font-semibold text-[var(--ink-primary)]">
                  {me?.name ?? 'Anda'} (Anda)
                </div>
                <div className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                  {audioSettings.frequency} Hz · Skor: {me?.score ?? 0}
                </div>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
              {isLocalKeyDown ? 'Mengirim' : 'Siaga'}
            </span>
          </div>
          {room.mode === 'chat' && (
            <div className="mt-3 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--ink-secondary)]">
              Ketikan Anda: {combinedChatMorse || '—'}
              {decodedChatDraft.text ? ` (${decodedChatDraft.text})` : ''}
            </div>
          )}
        </div>

        {/* Opponent */}
        <div className="fresh-panel p-5">
          {opponent ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 rounded-full border transition-all ${
                      remoteFlashLit
                        ? 'border-[var(--accent)] bg-[var(--accent)] ring-4 ring-[var(--accent-soft)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-recessed)]'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-semibold text-[var(--ink-primary)]">
                      {opponent.name} (Lawan)
                    </div>
                    <div className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                      {remoteFreq} Hz · Skor: {opponent.score}
                    </div>
                  </div>
                </div>
                <span
                  className={`font-mono text-xs font-semibold ${
                    remoteFlashLit ? 'text-[var(--accent)]' : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {remoteFlashLit ? 'Mengetuk' : 'Terhubung'}
                </span>
              </div>
              {room.mode === 'chat' && (
                <div className="mt-3 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--ink-secondary)]">
                  Ketikan lawan: {opponent.liveBuffer || '—'}
                  {parsedOpponentBuffer ? ` (${parsedOpponentBuffer})` : ''}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full min-h-[68px] flex-col justify-center">
              <div className="text-sm font-semibold text-[var(--ink-primary)]">
                Menunggu Lawan Bergabung (1 / 2)
              </div>
              <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                Bagikan ID Room <strong className="font-mono">{room.roomId}</strong> atau salin
                tautan undangan di atas.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Sub-mode A: Telegraph Chat */}
      {room.mode === 'chat' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="fresh-panel space-y-5 p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Kirim Sinyal Telegraf
              </h3>
              <span className="text-xs text-[var(--ink-muted)]">
                Suara ketukan terdengar langsung di perangkat lawan
              </span>
            </div>

            <TelegraphKeyPad
              compact
              audioSettings={audioSettings}
              autoCommit={chatAutoCommit}
              onToggleAutoCommit={setChatAutoCommit}
              currentBuffer={chatBuffer}
              onSignalStart={() => setIsLocalKeyDown(true)}
              onSignalEnd={(sym) => {
                setIsLocalKeyDown(false);
                emitTapPulse(sym);
              }}
              onAppendSymbol={(sym) => setChatBuffer((prev) => prev + sym)}
              onCommitChar={() => {
                setChatBuffer((buf) => {
                  if (!buf) return '';
                  setChatMorseStream((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${buf}` : buf));
                  return '';
                });
              }}
              onWordSpace={() => {
                setChatMorseStream((prev) => {
                  const clean = prev.trimEnd();
                  if (!clean || clean.endsWith('/')) return clean;
                  return `${clean} /`;
                });
              }}
              onBackspace={() => {
                if (chatBuffer.length > 0) {
                  setChatBuffer((prev) => prev.slice(0, -1));
                  return;
                }
                setChatMorseStream((prev) => {
                  const parts = prev.trimEnd().split(' ');
                  parts.pop();
                  return parts.join(' ');
                });
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-[var(--ink-muted)]">Draf Pesan Ketukan</div>
                <div className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                  {decodedChatDraft.text || 'Belum ada teks'}
                </div>
                <div className="truncate font-mono text-xs text-[var(--ink-secondary)]">
                  {combinedChatMorse || '—'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChatBuffer('');
                    setChatMorseStream('');
                  }}
                  disabled={!combinedChatMorse}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-40"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={handleSendMorseChat}
                  disabled={!combinedChatMorse}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] shadow-sm hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kirim Pesan</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSendQuickTextChat} className="flex gap-2">
              <input
                type="text"
                maxLength={80}
                value={quickTextInput}
                onChange={(e) => setQuickTextInput(e.target.value)}
                placeholder="Atau ketik teks biasa untuk langsung dikirim sebagai Morse..."
                className="h-10 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:bg-[var(--bg-panel)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickTextInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-recessed)] disabled:opacity-40"
              >
                <span>Kirim Teks</span>
              </button>
            </form>
          </section>

          {/* Right: Message Ledger */}
          <section className="fresh-panel flex flex-col overflow-hidden lg:col-span-5">
            <div className="border-b border-[var(--border-hairline)] px-5 py-4">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Riwayat Pesan Room
              </h3>
              <p className="text-xs text-[var(--ink-secondary)]">
                Klik tombol putar untuk mendengarkan ulang pesan.
              </p>
            </div>

            <div className="max-h-[460px] flex-1 space-y-2.5 overflow-y-auto bg-[var(--bg-canvas)]/50 p-4">
              {messages.length === 0 ? (
                <div className="flex min-h-[260px] items-center justify-center p-6 text-center text-xs text-[var(--ink-muted)]">
                  Belum ada pesan. Ketuk sakelar telegraf atau ketik teks untuk menyapa lawan.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === user?.uid;
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-2xl border p-3.5 ${
                        isMine
                          ? 'border-[var(--border-hairline)] bg-[var(--bg-panel)]'
                          : 'border-[var(--accent)]/30 bg-[var(--accent-soft)]/55'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {msg.senderName} {isMine ? '(Anda)' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            playQuickMorseString(
                              parseTextToMorseTokens(msg.text).tokens,
                              audioSettings,
                            )
                          }
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Putar</span>
                        </button>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
                        {msg.text}
                      </div>
                      <div className="mt-1 font-mono text-xs tracking-wider text-[var(--ink-secondary)]">
                        {msg.morse}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* Sub-mode B: 1v1 Speed Duel Arena */}
      {room.mode === 'duel' && (
        <section className="fresh-panel p-5 sm:p-6">
          {room.duel.status === 'idle' && (
            <div className="mx-auto max-w-xl space-y-6 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Swords className="h-7 w-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-[var(--ink-primary)]">
                  Duel Adu Cepat 1v1 (5 Ronde)
                </h3>
                <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                  Pemain tercepat yang menjawab dengan benar memenangkan poin setiap ronde.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 text-left sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSelectedDuelType('ketuk')}
                  className={`rounded-2xl border p-4 transition-all ${
                    selectedDuelType === 'ketuk'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 shadow-sm ring-1 ring-[var(--accent)]/25'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-sm font-semibold text-[var(--ink-primary)]">
                    Duel Ketuk Telegraf
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    Balapan mengetuk titik dan garis sesuai karakter target tercepat.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedDuelType('tebak')}
                  className={`rounded-2xl border p-4 transition-all ${
                    selectedDuelType === 'tebak'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 shadow-sm ring-1 ring-[var(--accent)]/25'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-sm font-semibold text-[var(--ink-primary)]">
                    Duel Tebak Suara &amp; Simbol
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    Dengarkan suara kode Morse dan pilih huruf paling cepat dan tepat.
                  </p>
                </button>
              </div>

              <button
                type="button"
                disabled={playerCount < 2}
                onClick={() =>
                  void startDuelMatch(room.roomId, selectedDuelType).catch((err) => {
                    if (err instanceof RoomBusinessError) setErrorMsg(err.message);
                  })
                }
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>
                  {playerCount < 2 ? 'Menunggu Pemain Kedua...' : 'Mulai Duel Sekarang'}
                </span>
              </button>
            </div>
          )}

          {room.duel.status === 'playing' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 font-mono text-xs tabular-nums">
                <span className="font-semibold text-[var(--ink-primary)]">
                  Ronde {room.duel.round} / {room.duel.maxRounds} ·{' '}
                  {room.duel.duelType === 'ketuk' ? 'Duel Ketuk' : 'Duel Tebak Suara'}
                </span>
                <span className="text-[var(--ink-secondary)]">
                  Skor: {me?.score ?? 0} — {opponent?.score ?? 0}
                </span>
              </div>

              {room.duel.duelType === 'ketuk' ? (
                <div className="space-y-5">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6 text-center">
                    <span className="text-xs text-[var(--ink-secondary)]">
                      Ketuk kode Morse berikut secepat mungkin
                    </span>
                    <div className="mt-1 text-5xl font-bold text-[var(--ink-primary)]">
                      {room.duel.targetChar}
                    </div>
                    <div className="mt-2 font-mono text-lg font-semibold tracking-widest text-[var(--accent)]">
                      {room.duel.targetCode}
                    </div>
                    <div className="mt-3 font-mono text-xs text-[var(--ink-secondary)]">
                      Ketukan Anda:{' '}
                      <strong className="text-[var(--ink-primary)]">
                        {duelTapBuffer || '—'}
                      </strong>{' '}
                      {duelTapBuffer && REVERSE_MORSE_MAP[duelTapBuffer]
                        ? `(${REVERSE_MORSE_MAP[duelTapBuffer]})`
                        : ''}
                    </div>
                  </div>

                  {myWrongAnswer && (
                    <div className="rounded-xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-center text-xs font-medium text-[var(--status-err-text)]">
                      Ketukan sebelumnya belum cocok. Hapus dan ketuk ulang.
                    </div>
                  )}

                  <TelegraphKeyPad
                    compact
                    audioSettings={audioSettings}
                    autoCommit={false}
                    currentBuffer={duelTapBuffer}
                    onSignalStart={() => setIsLocalKeyDown(true)}
                    onSignalEnd={(sym) => {
                      setIsLocalKeyDown(false);
                      emitTapPulse(sym);
                    }}
                    onAppendSymbol={handleDuelTapSymbol}
                    onCommitChar={handleDuelSubmitTap}
                    onWordSpace={() => {}}
                    onBackspace={() => setDuelTapBuffer((prev) => prev.slice(0, -1))}
                  />

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setDuelTapBuffer('')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
                    >
                      <Delete className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset Ketukan</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDuelSubmitTap}
                      disabled={!duelTapBuffer}
                      className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-40"
                    >
                      Kirim Jawaban
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mx-auto max-w-xl space-y-5">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6 text-center">
                    <div className="flex items-center gap-2">
                      {room.duel.targetCode.split('').map((sym, idx) =>
                        sym === '.' ? (
                          <span
                            key={idx}
                            className="inline-block h-4 w-4 rounded-full bg-[var(--signal-dit)]"
                          />
                        ) : (
                          <span
                            key={idx}
                            className="inline-block h-4 w-10 rounded-full bg-[var(--signal-dah)]"
                          />
                        ),
                      )}
                    </div>
                    <div className="mt-3 font-mono text-2xl font-bold tracking-widest text-[var(--ink-primary)]">
                      {room.duel.targetCode}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        playQuickMorseString(
                          parseTextToMorseTokens(room.duel.targetChar).tokens,
                          audioSettings,
                        )
                      }
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Putar Ulang Suara</span>
                    </button>
                  </div>

                  {myWrongAnswer ? (
                    <div className="rounded-xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-center text-sm font-medium text-[var(--status-err-text)]">
                      Pilihan Anda ({myWrongAnswer}) kurang tepat. Menunggu jawaban lawan...
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {room.duel.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            if (user?.uid) {
                              void submitDuelAnswer(room.roomId, user.uid, opt).catch(() => {});
                            }
                          }}
                          className="flex min-h-[68px] items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-2xl font-bold text-[var(--ink-primary)] transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50"
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {room.duel.status === 'round_result' && (
            <div className="mx-auto max-w-lg space-y-5 py-4 text-center">
              <div className="font-mono text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                Hasil Ronde {room.duel.round} / {room.duel.maxRounds}
              </div>
              <h3 className="text-xl font-bold text-[var(--ink-primary)]">
                {room.duel.roundWinnerName
                  ? `${room.duel.roundWinnerName} memenangkan ronde ini!`
                  : 'Belum ada pemenang di ronde ini'}
              </h3>
              <p className="text-sm text-[var(--ink-secondary)]">
                Jawaban tepat:{' '}
                <strong className="text-[var(--ink-primary)]">{room.duel.targetChar}</strong> (
                <span className="font-mono font-semibold">{room.duel.targetCode}</span>)
              </p>

              <button
                type="button"
                onClick={() => void advanceDuelRound(room.roomId).catch(() => {})}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] shadow-sm hover:bg-[var(--accent-hover)]"
              >
                <span>Lanjut ke Ronde {room.duel.round + 1}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {room.duel.status === 'finished' && (
            <div className="mx-auto max-w-lg space-y-5 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Trophy className="h-7 w-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-2xl font-bold text-[var(--ink-primary)]">
                  {room.duel.matchWinnerId && room.duel.matchWinnerId === user?.uid
                    ? 'Selamat, Anda Menang!'
                    : room.duel.matchWinnerId
                      ? `${opponent?.name ?? 'Lawan'} Menang!`
                      : 'Pertandingan Berakhir Seri!'}
                </h3>
                <p className="mt-1 font-mono text-sm text-[var(--ink-secondary)] tabular-nums">
                  Skor Akhir: {me?.name} ({me?.score ?? 0}) vs {opponent?.name ?? 'Lawan'} (
                  {opponent?.score ?? 0})
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    void startDuelMatch(room.roomId, room.duel.duelType).catch((err) => {
                      if (err instanceof RoomBusinessError) setErrorMsg(err.message);
                    })
                  }
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] shadow-sm hover:bg-[var(--accent-hover)]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Main Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => void resetDuelMatch(room.roomId, true).catch(() => {})}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-sm font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>Kembali ke Obrolan</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
