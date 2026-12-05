import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Copy,
  Check,
  LogOut,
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
  RefreshCw,
} from 'lucide-react';
import {
  getUnitDurationMs,
  MorseSymbol,
  parseMorseToText,
  parseTextToMorseTokens,
  REVERSE_MORSE_MAP,
} from '../data/morseData';
import { AudioSettings, morseAudio, playQuickMorseString } from '../utils/morseAudio';
import {
  CreateOrJoinResponse,
  DuelType,
  MultiplayerAction,
  RoomMode,
  RoomSnapshot,
  RoomSyncResponse,
  SignalPulse,
} from '../types/multiplayer';
import { TelegraphKeyPad } from './TelegraphKeyPad';

interface MultiplayerViewProps {
  audioSettings: AudioSettings;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
}

type SyncStatus = 'idle' | 'synced' | 'syncing' | 'error';

const NICKNAME_STORAGE_KEY = 'studio-morse-nickname';

export const MultiplayerView: React.FC<MultiplayerViewProps> = ({
  audioSettings,
  initialRoomCode,
  onClearInitialRoomCode,
}) => {
  const [nickname, setNickname] = useState<string>(() => {
    try {
      return localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode ?? '');
  const [lobbyAction, setLobbyAction] = useState<'create' | 'join' | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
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

  // Guest session token kept strictly in memory (never persisted to storage)
  const playerTokenRef = useRef<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  playerIdRef.current = playerId;

  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = room?.roomId ?? null;
  const playerCountRef = useRef<number>(0);
  playerCountRef.current = room?.players.length ?? 0;

  const lastSeqRef = useRef<number>(0);
  const lastPlayedSignalSeqRef = useRef<number>(0);
  const sessionGenRef = useRef<number>(0);
  const pollTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const consecutiveFailuresRef = useRef<number>(0);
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
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, nickname);
    } catch {
      // Ignore storage errors
    }
  }, [nickname]);

  const clearSignalTimers = useCallback(() => {
    for (const id of signalTimersRef.current) {
      window.clearTimeout(id);
    }
    signalTimersRef.current = [];
    setRemoteFlashLit(false);
  }, []);

  const clearPollingTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const scheduleOpponentSignals = useCallback((signals: SignalPulse[]) => {
    const myId = playerIdRef.current;
    if (!myId || signals.length === 0) return;

    const fresh = signals.filter(
      (s) => s.playerId !== myId && s.seq > lastPlayedSignalSeqRef.current,
    );
    if (fresh.length === 0) return;

    const maxSeq = fresh[fresh.length - 1].seq;
    lastPlayedSignalSeqRef.current = Math.max(lastPlayedSignalSeqRef.current, maxSeq);

    // Cap burst playback after background return so audio doesn't backlog
    const toPlay = fresh.slice(-12);
    const unitMs = getUnitDurationMs(audioRef.current.wpm);
    const remoteFreq = Math.max(360, audioRef.current.frequency - 140);

    let offsetMs = 0;
    for (const sig of toPlay) {
      const dur = sig.symbol === '-' ? unitMs * 3 : unitMs;
      const startTimer = window.setTimeout(() => {
        if (unmountedRef.current || !activeRoomIdRef.current) return;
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

    // Prune completed timer references periodically
    if (signalTimersRef.current.length > 60) {
      signalTimersRef.current = signalTimersRef.current.slice(-30);
    }
  }, []);

  const resetToLobby = useCallback(
    (message?: string) => {
      sessionGenRef.current += 1;
      clearPollingTimer();
      clearSignalTimers();
      if (bufferDebounceRef.current !== null) {
        window.clearTimeout(bufferDebounceRef.current);
        bufferDebounceRef.current = null;
      }
      playerTokenRef.current = null;
      lastSeqRef.current = 0;
      lastPlayedSignalSeqRef.current = 0;
      consecutiveFailuresRef.current = 0;
      prevSentBufferRef.current = '';
      lastPlayedDuelRoundRef.current = 0;
      morseAudio.stopRemoteTone();
      setRoom(null);
      setPlayerId(null);
      setSyncStatus('idle');
      setIsLocalKeyDown(false);
      setChatBuffer('');
      setChatMorseStream('');
      setDuelTapBuffer('');
      if (message) {
        setErrorMsg(message);
      }
    },
    [clearPollingTimer, clearSignalTimers],
  );

  const applySyncResponse = useCallback(
    (data: RoomSyncResponse, expectedGen: number) => {
      if (unmountedRef.current || expectedGen !== sessionGenRef.current) return;
      consecutiveFailuresRef.current = 0;
      setSyncStatus('synced');
      setErrorMsg(null);
      lastSeqRef.current = Math.max(lastSeqRef.current, data.latestSeq);
      setRoom(data.room);
      if (Array.isArray(data.signals) && data.signals.length > 0) {
        scheduleOpponentSignals(data.signals);
      }
    },
    [scheduleOpponentSignals],
  );

  const syncRoomOnce = useCallback(async () => {
    const roomId = activeRoomIdRef.current;
    const token = playerTokenRef.current;
    if (!roomId || !token || syncInFlightRef.current || unmountedRef.current) return;

    const gen = sessionGenRef.current;
    syncInFlightRef.current = true;
    try {
      const res = await fetch(
        `/api/mp/rooms/${encodeURIComponent(roomId)}/state?sinceSeq=${lastSeqRef.current}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        },
      );

      if (unmountedRef.current || gen !== sessionGenRef.current) return;

      if (res.status === 401 || res.status === 404) {
        let serverMsg = 'Sesi room telah berakhir.';
        try {
          const errBody = (await res.json()) as { error?: string };
          if (errBody.error) serverMsg = errBody.error;
        } catch {
          // Ignore parse error
        }
        resetToLobby(serverMsg);
        return;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = (await res.json()) as RoomSyncResponse;
      applySyncResponse(data, gen);
    } catch {
      if (unmountedRef.current || gen !== sessionGenRef.current) return;
      consecutiveFailuresRef.current += 1;
      setSyncStatus(consecutiveFailuresRef.current >= 3 ? 'error' : 'syncing');
    } finally {
      syncInFlightRef.current = false;
    }
  }, [applySyncResponse, resetToLobby]);

  useEffect(() => {
    const activeRoomId = room?.roomId;
    if (!activeRoomId || !playerTokenRef.current) {
      clearPollingTimer();
      return;
    }

    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled || unmountedRef.current) return;
      clearPollingTimer();
      if (document.visibilityState === 'hidden') return;

      const delayMs = playerCountRef.current >= 2 ? 450 : 1400;
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelled || unmountedRef.current) return;
        await syncRoomOnce();
        scheduleNext();
      }, delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncRoomOnce().then(() => {
          if (!cancelled) scheduleNext();
        });
      } else {
        clearPollingTimer();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleNext();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearPollingTimer();
    };
  }, [clearPollingTimer, room?.roomId, syncRoomOnce]);

  useEffect(() => {
    unmountedRef.current = false;

    const sendLeaveBeacon = () => {
      const roomId = activeRoomIdRef.current;
      const token = playerTokenRef.current;
      if (!roomId || !token) return;
      try {
        navigator.sendBeacon(
          `/api/mp/rooms/${encodeURIComponent(roomId)}/leave`,
          new Blob([JSON.stringify({ playerToken: token })], { type: 'application/json' }),
        );
      } catch {
        // Ignore beacon errors
      }
    };

    window.addEventListener('beforeunload', sendLeaveBeacon);
    return () => {
      unmountedRef.current = true;
      window.removeEventListener('beforeunload', sendLeaveBeacon);
      clearPollingTimer();
      clearSignalTimers();
      if (bufferDebounceRef.current !== null) {
        window.clearTimeout(bufferDebounceRef.current);
      }
      morseAudio.stopRemoteTone();
      sendLeaveBeacon();
    };
  }, [clearPollingTimer, clearSignalTimers]);

  const sendAction = useCallback(
    async (action: MultiplayerAction): Promise<boolean> => {
      const roomId = activeRoomIdRef.current;
      const token = playerTokenRef.current;
      if (!roomId || !token) return false;

      const gen = sessionGenRef.current;
      try {
        const res = await fetch(`/api/mp/rooms/${encodeURIComponent(roomId)}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action,
            sinceSeq: lastSeqRef.current,
          }),
        });

        if (unmountedRef.current || gen !== sessionGenRef.current) return false;

        if (res.status === 401 || res.status === 404) {
          let serverMsg = 'Sesi room telah berakhir.';
          try {
            const errBody = (await res.json()) as { error?: string };
            if (errBody.error) serverMsg = errBody.error;
          } catch {
            // Ignore
          }
          resetToLobby(serverMsg);
          return false;
        }

        if (!res.ok) {
          let errText = 'Aksi gagal diproses. Silakan coba lagi.';
          try {
            const errBody = (await res.json()) as { error?: string };
            if (errBody.error) errText = errBody.error;
          } catch {
            // Ignore
          }
          setErrorMsg(errText);
          return false;
        }

        const data = (await res.json()) as RoomSyncResponse;
        applySyncResponse(data, gen);
        return true;
      } catch {
        if (unmountedRef.current || gen !== sessionGenRef.current) return false;
        setSyncStatus('syncing');
        setErrorMsg('Gangguan jaringan sementara. Mencoba menyinkronkan...');
        return false;
      }
    },
    [applySyncResponse, resetToLobby],
  );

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

  const me = useMemo(
    () => room?.players.find((p) => p.id === playerId) ?? null,
    [playerId, room],
  );
  const opponent = useMemo(
    () => room?.players.find((p) => p.id !== playerId) ?? null,
    [playerId, room],
  );

  const combinedChatMorse = useMemo(() => {
    const base = chatMorseStream.trimEnd();
    if (!chatBuffer) return base;
    return base ? `${base} ${chatBuffer}` : chatBuffer;
  }, [chatBuffer, chatMorseStream]);

  const decodedChatDraft = useMemo(
    () => parseMorseToText(combinedChatMorse),
    [combinedChatMorse],
  );

  useEffect(() => {
    if (!room || room.mode !== 'chat') {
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
      void sendAction({ type: 'signal:buffer', buffer: combinedChatMorse });
    }, 240);
  }, [combinedChatMorse, room, sendAction]);

  const enterRoomSession = (data: CreateOrJoinResponse) => {
    sessionGenRef.current += 1;
    clearSignalTimers();
    playerTokenRef.current = data.playerToken;
    lastSeqRef.current = data.latestSeq;
    lastPlayedSignalSeqRef.current = data.latestSeq;
    consecutiveFailuresRef.current = 0;
    prevSentBufferRef.current = '';
    setErrorMsg(null);
    setPlayerId(data.playerId);
    setRoom(data.room);
    setSyncStatus('synced');
    setChatBuffer('');
    setChatMorseStream('');
    setDuelTapBuffer('');
    onClearInitialRoomCodeRef.current?.();
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lobbyAction) return;
    setErrorMsg(null);
    setLobbyAction('create');

    try {
      const res = await fetch('/api/mp/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nickname.trim() || 'Pemain 1' }),
      });

      const body = (await res.json()) as Partial<CreateOrJoinResponse> & { error?: string };
      if (!res.ok || !body.playerToken || !body.room || !body.playerId) {
        setErrorMsg(body.error || 'Gagal membuat ID Room. Silakan coba lagi.');
        return;
      }
      enterRoomSession(body as CreateOrJoinResponse);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server. Periksa koneksi internet Anda lalu coba lagi.');
    } finally {
      setLobbyAction(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lobbyAction) return;
    setErrorMsg(null);

    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg('Masukkan ID Room terlebih dahulu.');
      return;
    }

    setLobbyAction('join');
    try {
      const res = await fetch('/api/mp/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: cleaned,
          name: nickname.trim() || 'Pemain 2',
        }),
      });

      const body = (await res.json()) as Partial<CreateOrJoinResponse> & { error?: string };
      if (!res.ok || !body.playerToken || !body.room || !body.playerId) {
        setErrorMsg(body.error || 'Gagal bergabung ke ID Room tersebut.');
        return;
      }
      enterRoomSession(body as CreateOrJoinResponse);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server. Periksa koneksi internet Anda lalu coba lagi.');
    } finally {
      setLobbyAction(null);
    }
  };

  const handleLeaveRoom = () => {
    const roomId = activeRoomIdRef.current;
    const token = playerTokenRef.current;
    resetToLobby();

    if (roomId && token) {
      void fetch(`/api/mp/rooms/${encodeURIComponent(roomId)}/leave`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ playerToken: token }),
      }).catch(() => {
        // Ignore network errors during leave
      });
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
      // Ignore clipboard failures
    }
  };

  const handleSendMorseChat = () => {
    if (!combinedChatMorse.trim()) return;
    if (bufferDebounceRef.current !== null) {
      window.clearTimeout(bufferDebounceRef.current);
      bufferDebounceRef.current = null;
    }
    prevSentBufferRef.current = '';
    void sendAction({
      type: 'chat:send',
      morse: combinedChatMorse.trim(),
      text: decodedChatDraft.text.trim() || '—',
    });
    setChatBuffer('');
    setChatMorseStream('');
  };

  const handleSendQuickTextChat = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickTextInput.trim();
    if (!cleaned) return;
    const parsed = parseTextToMorseTokens(cleaned);
    void sendAction({
      type: 'chat:send',
      morse: parsed.morseString,
      text: cleaned.toUpperCase(),
    });
    setQuickTextInput('');
  };

  const handleDuelTapSymbol = useCallback(
    (sym: MorseSymbol) => {
      if (!room || room.duel.status !== 'playing') return;
      const next = duelTapBuffer + sym;
      setDuelTapBuffer(next);
      if (next === room.duel.targetCode) {
        void sendAction({ type: 'duel:submitAnswer', answer: next });
      }
    },
    [duelTapBuffer, room, sendAction],
  );

  const handleDuelSubmitTap = () => {
    if (!duelTapBuffer) return;
    void sendAction({ type: 'duel:submitAnswer', answer: duelTapBuffer });
  };

  const remoteFreq = Math.max(360, audioSettings.frequency - 140);

  // --- LOBBY VIEW ---
  if (!room) {
    return (
      <div className="space-y-6">
        {errorMsg && (
          <div className="flex items-start gap-2.5 border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-sm text-[var(--status-err-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left Lobby Pane (7 cols) */}
          <section className="space-y-6 p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  Lobi Koneksi 1v1 (ID Room)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Buat ID Room baru atau masukkan kode dari teman untuk bermain bersama.
                </p>
              </div>
              <span className="font-mono text-xs text-[var(--ink-secondary)]">
                {lobbyAction ? '▲ Menghubungkan...' : '● Siap Terhubung'}
              </span>
            </div>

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
                className="mt-2 h-11 w-full rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--border-strong)] focus:bg-[var(--bg-panel)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)] sm:grid-cols-2">
              <form
                onSubmit={handleCreateRoom}
                className="flex flex-col justify-between bg-[var(--bg-canvas)] p-5"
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
                  disabled={lobbyAction !== null}
                  className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>{lobbyAction === 'create' ? 'Membuat Room...' : 'Buat ID Room'}</span>
                </button>
              </form>

              <form
                onSubmit={handleJoinRoom}
                className="flex flex-col justify-between bg-[var(--bg-canvas)] p-5"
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
                    maxLength={12}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: A7K9M2"
                    className="mt-2.5 h-10 w-full rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 font-mono text-sm font-semibold tracking-widest text-[var(--ink-primary)] uppercase placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:normal-case focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={lobbyAction !== null}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-recessed)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>{lobbyAction === 'join' ? 'Bergabung...' : 'Gabung Room'}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            </div>
          </section>

          {/* Right Guide Pane (5 cols) */}
          <aside className="space-y-5 bg-[var(--bg-canvas)] p-6 lg:col-span-5">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Prosedur Sesi Multiplayer 1v1
            </h3>
            <ol className="divide-y divide-[var(--border-hairline)] text-sm text-[var(--ink-secondary)]">
              <li className="pb-3.5">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  01. Bagikan ID Room
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Salin kode ID Room atau tautan undangan lalu kirim ke teman Anda (dibatasi
                  maksimal 2 pemain per room).
                </p>
              </li>
              <li className="py-3.5">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  02. Sinyal &amp; Audio Telegraf
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Setiap ketukan sakelar telegraf lawan memancarkan bunyi nada dan lampu indikator
                  secara otomatis di perangkat Anda.
                </p>
              </li>
              <li className="pt-3.5">
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  03. Obrolan &amp; Duel Adu Cepat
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
  const mySubmission = me ? room.duel.lastSubmissionBy[me.id] : undefined;
  const parsedOpponentBuffer = opponent?.liveBuffer
    ? parseMorseToText(opponent.liveBuffer).text
    : '';

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="flex items-start gap-2.5 border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-sm text-[var(--status-err-text)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Room Top Bar */}
      <section className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-5 py-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)]">
              <span>
                ID Room · {room.players.length} / 2 Pemain
              </span>
              <span>·</span>
              <span
                className={
                  syncStatus === 'error'
                    ? 'text-[var(--status-err-text)]'
                    : syncStatus === 'syncing'
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--status-ok-text)]'
                }
              >
                {syncStatus === 'error'
                  ? 'Gangguan jaringan'
                  : syncStatus === 'syncing'
                    ? 'Menyinkronkan...'
                    : 'Tersinkron'}
              </span>
            </div>
            <div className="font-mono text-xl font-bold tracking-widest text-[var(--ink-primary)]">
              {room.roomId}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyInvite('id')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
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
              onClick={() => handleCopyInvite('link')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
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

            {syncStatus === 'error' && (
              <button
                type="button"
                onClick={() => void syncRoomOnce()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--status-err-text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba Lagi</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1">
            <button
              type="button"
              onClick={() => void sendAction({ type: 'mode:switch', mode: 'chat' satisfies RoomMode })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                room.mode === 'chat'
                  ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Obrolan Telegraf</span>
            </button>
            <button
              type="button"
              onClick={() => void sendAction({ type: 'mode:switch', mode: 'duel' satisfies RoomMode })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                room.mode === 'duel'
                  ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)]'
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
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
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
            onClick={handleLeaveRoom}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--status-err-text)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </section>

      {/* Dual 1v1 Signal Matrix */}
      <section className="grid grid-cols-1 gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)] md:grid-cols-2">
        {/* Me */}
        <div className="bg-[var(--bg-panel)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className={`inline-block h-4 w-4 rounded-[2px] border transition-colors ${
                  isLocalKeyDown
                    ? 'border-[var(--signal-dit)] bg-[var(--signal-dit)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-recessed)]'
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
              {isLocalKeyDown ? '● Mengirim' : 'Siaga'}
            </span>
          </div>
          {room.mode === 'chat' && (
            <div className="mt-3 border-t border-[var(--border-hairline)] pt-2.5 font-mono text-xs text-[var(--ink-secondary)]">
              Ketikan Anda: {combinedChatMorse || '—'}
              {decodedChatDraft.text ? ` (${decodedChatDraft.text})` : ''}
            </div>
          )}
        </div>

        {/* Opponent */}
        <div className="bg-[var(--bg-panel)] p-5">
          {opponent ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 rounded-[2px] border transition-colors ${
                      opponent.isKeyDown || remoteFlashLit
                        ? 'border-[var(--accent)] bg-[var(--accent)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-recessed)]'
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
                    opponent.isKeyDown || remoteFlashLit
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {opponent.isKeyDown || remoteFlashLit ? '● Mengetuk' : 'Terhubung'}
                </span>
              </div>
              {room.mode === 'chat' && (
                <div className="mt-3 border-t border-[var(--border-hairline)] pt-2.5 font-mono text-xs text-[var(--ink-secondary)]">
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
        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <section className="space-y-5 p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Kirim Sinyal Telegraf
              </h3>
              <span className="text-xs text-[var(--ink-muted)]">
                Suara ketukan terdengar otomatis di perangkat lawan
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
                void sendAction({ type: 'signal:tap', symbol: sym });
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

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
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
                  className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={handleSendMorseChat}
                  disabled={!combinedChatMorse}
                  className="inline-flex items-center gap-1.5 rounded-[4px] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40"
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
                className="h-10 flex-1 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--border-strong)] focus:bg-[var(--bg-panel)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickTextInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] hover:bg-[var(--bg-recessed)] disabled:opacity-40"
              >
                <span>Kirim Teks</span>
              </button>
            </form>
          </section>

          {/* Right: Message Ledger */}
          <section className="flex flex-col bg-[var(--bg-canvas)] lg:col-span-5">
            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-5 py-4">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Riwayat Pesan Room
              </h3>
              <p className="text-xs text-[var(--ink-secondary)]">
                Klik tombol putar untuk mendengarkan ulang pesan.
              </p>
            </div>

            <div className="max-h-[460px] flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto">
              {room.messages.length === 0 ? (
                <div className="flex min-h-[260px] items-center justify-center p-6 text-center text-xs text-[var(--ink-muted)]">
                  Belum ada pesan. Ketuk sakelar telegraf atau ketik teks untuk menyapa lawan.
                </div>
              ) : (
                room.messages.map((msg) => {
                  const isMine = msg.senderId === playerId;
                  return (
                    <div
                      key={msg.id}
                      className={`p-4 ${
                        isMine ? 'bg-[var(--bg-panel)]' : 'bg-[var(--accent-soft)]/50'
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
        <section className="border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
          {room.duel.status === 'idle' && (
            <div className="mx-auto max-w-xl space-y-6 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[4px] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Swords className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-xl font-semibold text-[var(--ink-primary)]">
                  Duel Adu Cepat 1v1 (5 Ronde)
                </h3>
                <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                  Pemain tercepat yang menjawab dengan benar memenangkan poin setiap ronde.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)] text-left sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSelectedDuelType('ketuk')}
                  className={`relative p-4 transition-colors ${
                    selectedDuelType === 'ketuk'
                      ? 'bg-[var(--bg-panel)]'
                      : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-panel)]'
                  }`}
                >
                  {selectedDuelType === 'ketuk' && (
                    <span className="absolute top-0 right-0 left-0 h-[3px] bg-[var(--accent)]" />
                  )}
                  <div className="text-sm font-semibold text-[var(--ink-primary)]">
                    Duel Ketuk Telegraf
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                    Balapan mengetuk titik dan garis sesuai karakter target tercepat.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedDuelType('tebak')}
                  className={`relative p-4 transition-colors ${
                    selectedDuelType === 'tebak'
                      ? 'bg-[var(--bg-panel)]'
                      : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-panel)]'
                  }`}
                >
                  {selectedDuelType === 'tebak' && (
                    <span className="absolute top-0 right-0 left-0 h-[3px] bg-[var(--accent)]" />
                  )}
                  <div className="text-sm font-semibold text-[var(--ink-primary)]">
                    Duel Tebak Suara &amp; Simbol
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                    Dengarkan suara kode Morse dan pilih huruf paling cepat dan tepat.
                  </p>
                </button>
              </div>

              <button
                type="button"
                disabled={room.players.length < 2}
                onClick={() => void sendAction({ type: 'duel:start', duelType: selectedDuelType })}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-[4px] bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>
                  {room.players.length < 2 ? 'Menunggu Pemain Kedua...' : 'Mulai Duel Sekarang'}
                </span>
              </button>
            </div>
          )}

          {room.duel.status === 'playing' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3 font-mono text-xs tabular-nums">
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
                  <div className="flex flex-col items-center justify-center border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6 text-center">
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

                  {mySubmission && !mySubmission.correct && (
                    <div className="border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2 text-center text-xs font-medium text-[var(--status-err-text)]">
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
                      void sendAction({ type: 'signal:tap', symbol: sym });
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
                      className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)]"
                    >
                      <Delete className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset Ketukan</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDuelSubmitTap}
                      disabled={!duelTapBuffer}
                      className="rounded-[4px] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-40"
                    >
                      Kirim Jawaban
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mx-auto max-w-xl space-y-5">
                  <div className="flex flex-col items-center justify-center border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6 text-center">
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
                            className="inline-block h-4 w-10 rounded-[2px] bg-[var(--signal-dah)]"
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
                      className="mt-3 inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:border-[var(--border-strong)]"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Putar Ulang Suara</span>
                    </button>
                  </div>

                  {mySubmission && !mySubmission.correct ? (
                    <div className="border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-center text-sm font-medium text-[var(--status-err-text)]">
                      Pilihan Anda ({mySubmission.value}) kurang tepat. Menunggu jawaban lawan...
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)] sm:grid-cols-4">
                      {room.duel.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => void sendAction({ type: 'duel:submitAnswer', answer: opt })}
                          className="flex min-h-[64px] items-center justify-center bg-[var(--bg-panel)] text-2xl font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-canvas)]"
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
              <h3 className="text-xl font-semibold text-[var(--ink-primary)]">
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
                onClick={() => void sendAction({ type: 'duel:nextRound' })}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
              >
                <span>Lanjut ke Ronde {room.duel.round + 1}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {room.duel.status === 'finished' && (
            <div className="mx-auto max-w-lg space-y-5 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[4px] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Trophy className="h-7 w-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-2xl font-semibold text-[var(--ink-primary)]">
                  {room.duel.matchWinnerId === playerId
                    ? 'Selamat, Anda Menang!'
                    : room.duel.matchWinnerId
                      ? `${room.players.find((p) => p.id === room.duel.matchWinnerId)?.name ?? 'Lawan'} Menang!`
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
                    void sendAction({ type: 'duel:start', duelType: room.duel.duelType })
                  }
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Main Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await sendAction({ type: 'duel:reset' });
                    await sendAction({ type: 'mode:switch', mode: 'chat' });
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-sm font-semibold text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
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
