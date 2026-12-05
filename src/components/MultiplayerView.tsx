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
} from 'lucide-react';
import {
  MorseSymbol,
  parseMorseToText,
  parseTextToMorseTokens,
  REVERSE_MORSE_MAP,
} from '../data/morseData';
import { AudioSettings, morseAudio, playQuickMorseString } from '../utils/morseAudio';
import {
  ClientWsMessage,
  DuelType,
  RoomMode,
  RoomSnapshot,
  ServerWsMessage,
} from '../types/multiplayer';
import { TelegraphKeyPad } from './TelegraphKeyPad';

interface MultiplayerViewProps {
  audioSettings: AudioSettings;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
}

type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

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
  const [connState, setConnState] = useState<ConnectionState>('connecting');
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
  const [remoteFlashLit, setRemoteFlashLit] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const transportModeRef = useRef<'ws' | 'http'>('ws');
  const clientIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `mp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const maxHttpSeqRef = useRef<number>(0);
  const seenHttpSeqsRef = useRef<Set<number>>(new Set());
  const sseOpenRef = useRef<boolean>(false);
  const pollTimerRef = useRef<number | null>(null);
  const wsOpenTimeoutRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const remoteKeyDownRef = useRef(false);
  const remoteFlashTimerRef = useRef<number | null>(null);
  const lastPlayedDuelRoundRef = useRef<number>(0);
  const prevSentBufferRef = useRef<string>('');
  const unmountedRef = useRef<boolean>(false);

  const onClearInitialRoomCodeRef = useRef(onClearInitialRoomCode);
  onClearInitialRoomCodeRef.current = onClearInitialRoomCode;
  const audioRef = useRef(audioSettings);
  audioRef.current = audioSettings;
  const muteRef = useRef(muteOpponentAudio);
  muteRef.current = muteOpponentAudio;
  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = room?.roomId ?? null;
  const nicknameRef = useRef(nickname);
  nicknameRef.current = nickname;

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, nickname);
    } catch {
      // Ignore
    }
  }, [nickname]);

  const handleServerMessage = useCallback((msg: ServerWsMessage) => {
    if (msg.type === 'pong') return;

    if (msg.type === 'room:error') {
      setErrorMsg(msg.message);
      return;
    }

    if (msg.type === 'room:joined') {
      setErrorMsg(null);
      setPlayerId(msg.playerId);
      setRoom(msg.room);
      onClearInitialRoomCodeRef.current?.();
      return;
    }

    if (msg.type === 'room:state') {
      setRoom(msg.room);
      return;
    }

    if (msg.type === 'chat:message') {
      setRoom((prev) => {
        if (!prev) return prev;
        if (prev.messages.some((m) => m.id === msg.message.id)) return prev;
        return {
          ...prev,
          messages: [...prev.messages, msg.message],
        };
      });
      return;
    }

    if (msg.type === 'signal:remote') {
      const remoteFreq = Math.max(360, audioRef.current.frequency - 140);
      const unitMs = Math.round(1200 / Math.max(5, audioRef.current.wpm));

      if (msg.isKeyDown) {
        remoteKeyDownRef.current = true;
        setRemoteFlashLit(true);
        if (!muteRef.current) {
          morseAudio.startRemoteTone(remoteFreq, audioRef.current.volume);
        }
      } else {
        if (remoteKeyDownRef.current) {
          remoteKeyDownRef.current = false;
          setRemoteFlashLit(false);
          morseAudio.stopRemoteTone();
        } else if (msg.symbol) {
          const dur = msg.symbol === '-' ? unitMs * 3 : unitMs;
          setRemoteFlashLit(true);
          if (remoteFlashTimerRef.current !== null) {
            window.clearTimeout(remoteFlashTimerRef.current);
          }
          remoteFlashTimerRef.current = window.setTimeout(() => {
            setRemoteFlashLit(false);
          }, dur);
          if (!muteRef.current) {
            morseAudio.playTonePulse(dur, remoteFreq, audioRef.current.volume);
          }
        } else {
          setRemoteFlashLit(false);
          morseAudio.stopRemoteTone();
        }
      }

      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          players: prev.players.map((p) =>
            p.id === msg.playerId
              ? { ...p, isKeyDown: msg.isKeyDown, liveBuffer: msg.liveBuffer }
              : p,
          ),
        };
      });
    }
  }, []);

  const processHttpEnvelopes = useCallback(
    (envelopes: Array<{ seq?: number; message?: ServerWsMessage }>) => {
      for (const item of envelopes) {
        if (!item || !item.message) continue;
        if (typeof item.seq === 'number') {
          if (seenHttpSeqsRef.current.has(item.seq)) continue;
          seenHttpSeqsRef.current.add(item.seq);
          if (seenHttpSeqsRef.current.size > 250) {
            const oldest = seenHttpSeqsRef.current.values().next().value;
            if (typeof oldest === 'number') seenHttpSeqsRef.current.delete(oldest);
          }
          if (item.seq > maxHttpSeqRef.current) {
            maxHttpSeqRef.current = item.seq;
          }
        }
        handleServerMessage(item.message);
      }
    },
    [handleServerMessage],
  );

  const cleanupTransports = useCallback(() => {
    if (wsOpenTimeoutRef.current !== null) {
      window.clearTimeout(wsOpenTimeoutRef.current);
      wsOpenTimeoutRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.onopen = null;
      sseRef.current.onmessage = null;
      sseRef.current.onerror = null;
      try {
        sseRef.current.close();
      } catch {
        // Ignore
      }
      sseRef.current = null;
    }
    sseOpenRef.current = false;
  }, []);

  const sendWs = useCallback(
    (payload: ClientWsMessage): boolean => {
      if (transportModeRef.current === 'ws') {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload));
          return true;
        }
      }

      if (transportModeRef.current === 'http') {
        void fetch('/api/mp/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: clientIdRef.current,
            message: payload,
          }),
        })
          .then(async (res) => {
            if (!res.ok) {
              if (res.status >= 500) {
                setErrorMsg('Server sedang sibuk. Mencoba menyambung ulang...');
              }
              return;
            }
            const data = (await res.json()) as {
              events?: Array<{ seq?: number; message?: ServerWsMessage }>;
            };
            if (Array.isArray(data.events)) {
              processHttpEnvelopes(data.events);
            }
          })
          .catch(() => {
            setErrorMsg('Koneksi ke server terputus. Mencoba menyambung kembali...');
          });
        return true;
      }

      setErrorMsg('Koneksi ke server sedang disiapkan. Tunggu sebentar...');
      return false;
    },
    [processHttpEnvelopes],
  );

  const startHttpTransport = useCallback(async () => {
    if (unmountedRef.current) return;
    cleanupTransports();
    transportModeRef.current = 'http';

    try {
      const healthRes = await fetch('/api/health', { cache: 'no-store' });
      if (!healthRes.ok) {
        throw new Error('Server unreachable');
      }
    } catch {
      if (unmountedRef.current) return;
      setConnState('disconnected');
      reconnectTimerRef.current = window.setTimeout(() => {
        void startHttpTransport();
      }, 2500);
      return;
    }

    if (unmountedRef.current) return;
    setConnState('connected');
    setErrorMsg(null);

    const encodedId = encodeURIComponent(clientIdRef.current);
    const es = new EventSource(`/api/mp/events?clientId=${encodedId}`);
    sseRef.current = es;

    es.onopen = () => {
      sseOpenRef.current = true;
      setConnState('connected');
      setErrorMsg(null);
    };

    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data as string) as {
          ready?: boolean;
          seq?: number;
          message?: ServerWsMessage;
        };
        if (parsed.ready) {
          sseOpenRef.current = true;
          return;
        }
        if (parsed.message) {
          processHttpEnvelopes([parsed]);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.onerror = () => {
      sseOpenRef.current = false;
    };

    const schedulePoll = () => {
      if (unmountedRef.current || transportModeRef.current !== 'http') return;
      const delayMs = sseOpenRef.current ? 4000 : activeRoomIdRef.current ? 450 : 1600;
      pollTimerRef.current = window.setTimeout(async () => {
        if (unmountedRef.current || transportModeRef.current !== 'http') return;
        try {
          const res = await fetch(
            `/api/mp/poll?clientId=${encodedId}&since=${maxHttpSeqRef.current}`,
            { cache: 'no-store' },
          );
          if (res.ok) {
            setConnState('connected');
            const data = (await res.json()) as {
              events?: Array<{ seq?: number; message?: ServerWsMessage }>;
            };
            if (Array.isArray(data.events) && data.events.length > 0) {
              processHttpEnvelopes(data.events);
            }
          }
        } catch {
          // Keep trying on next poll tick
        }
        schedulePoll();
      }, delayMs);
    };

    schedulePoll();

    if (activeRoomIdRef.current) {
      sendWs({
        type: 'room:join',
        roomId: activeRoomIdRef.current,
        name: nicknameRef.current || 'Pemain',
      });
    }
  }, [cleanupTransports, processHttpEnvelopes, sendWs]);

  const connectMultiplayer = useCallback(
    (isReconnect = false) => {
      if (unmountedRef.current) return;
      cleanupTransports();
      transportModeRef.current = 'ws';
      setConnState(isReconnect ? 'reconnecting' : 'connecting');

      let settled = false;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      } catch {
        void startHttpTransport();
        return;
      }
      wsRef.current = ws;

      wsOpenTimeoutRef.current = window.setTimeout(() => {
        if (!settled && ws.readyState !== WebSocket.OPEN) {
          settled = true;
          void startHttpTransport();
        }
      }, 2200);

      ws.onopen = () => {
        settled = true;
        if (wsOpenTimeoutRef.current !== null) {
          window.clearTimeout(wsOpenTimeoutRef.current);
          wsOpenTimeoutRef.current = null;
        }
        transportModeRef.current = 'ws';
        setConnState('connected');
        setErrorMsg(null);

        if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);

        if (isReconnect && activeRoomIdRef.current) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              roomId: activeRoomIdRef.current,
              name: nicknameRef.current || 'Pemain',
            }),
          );
        }
      };

      ws.onmessage = (event) => {
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerWsMessage;
        } catch {
          return;
        }
        handleServerMessage(msg);
      };

      ws.onclose = () => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        morseAudio.stopRemoteTone();
        remoteKeyDownRef.current = false;
        setRemoteFlashLit(false);

        if (!settled) {
          settled = true;
          void startHttpTransport();
          return;
        }

        wsRef.current = null;
        if (unmountedRef.current) return;
        setConnState('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          connectMultiplayer(true);
        }, 1800);
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          void startHttpTransport();
        }
      };
    },
    [cleanupTransports, handleServerMessage, startHttpTransport],
  );

  useEffect(() => {
    unmountedRef.current = false;
    connectMultiplayer(false);

    const handlePageUnload = () => {
      if (activeRoomIdRef.current && transportModeRef.current === 'http') {
        try {
          navigator.sendBeacon(
            '/api/mp/action',
            new Blob(
              [
                JSON.stringify({
                  clientId: clientIdRef.current,
                  message: { type: 'room:leave' },
                }),
              ],
              { type: 'application/json' },
            ),
          );
        } catch {
          // Ignore
        }
      }
    };
    window.addEventListener('beforeunload', handlePageUnload);

    return () => {
      unmountedRef.current = true;
      window.removeEventListener('beforeunload', handlePageUnload);
      if (remoteFlashTimerRef.current !== null) window.clearTimeout(remoteFlashTimerRef.current);
      morseAudio.stopRemoteTone();
      if (activeRoomIdRef.current && transportModeRef.current === 'http') {
        handlePageUnload();
      }
      cleanupTransports();
    };
  }, [cleanupTransports, connectMultiplayer]);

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
      return;
    }
    if (prevSentBufferRef.current === combinedChatMorse) return;
    prevSentBufferRef.current = combinedChatMorse;
    sendWs({ type: 'signal:buffer', buffer: combinedChatMorse });
  }, [combinedChatMorse, room, sendWs]);

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    sendWs({ type: 'room:create', name: nickname.trim() || 'Pemain 1' });
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg('Masukkan ID Room terlebih dahulu.');
      return;
    }
    sendWs({
      type: 'room:join',
      roomId: cleaned,
      name: nickname.trim() || 'Pemain 2',
    });
  };

  const handleLeaveRoom = () => {
    sendWs({ type: 'room:leave' });
    morseAudio.stopRemoteTone();
    setRoom(null);
    setPlayerId(null);
    setChatBuffer('');
    setChatMorseStream('');
    setDuelTapBuffer('');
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
      // Ignore
    }
  };

  const handleSendMorseChat = () => {
    if (!combinedChatMorse.trim()) return;
    sendWs({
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
    sendWs({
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
        sendWs({ type: 'duel:submitAnswer', answer: next });
      }
    },
    [duelTapBuffer, room, sendWs],
  );

  const handleDuelSubmitTap = () => {
    if (!duelTapBuffer) return;
    sendWs({ type: 'duel:submitAnswer', answer: duelTapBuffer });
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
                  Buat ID Room baru atau masukkan kode dari teman untuk terhubung langsung.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs text-[var(--ink-secondary)]">
                  {connState === 'connected'
                    ? '● Terhubung'
                    : connState === 'reconnecting'
                      ? '▲ Menyambung ulang'
                      : connState === 'connecting'
                        ? '▲ Menghubungkan'
                        : '✖ Terputus'}
                </span>
                {connState === 'disconnected' && (
                  <button
                    type="button"
                    onClick={() => connectMultiplayer(false)}
                    className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                  >
                    Sambung Ulang
                  </button>
                )}
              </div>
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
                  disabled={connState !== 'connected'}
                  className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>Buat ID Room</span>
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
                  disabled={connState !== 'connected'}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-recessed)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Gabung Room</span>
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
                  02. Sinyal &amp; Audio Real-Time
                </div>
                <p className="mt-1 text-xs leading-relaxed">
                  Setiap ketukan sakelar telegraf lawan langsung memancarkan bunyi nada dan lampu
                  indikator di layar Anda.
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
            <div className="font-mono text-[11px] text-[var(--ink-muted)]">
              ID Room · {room.players.length} / 2 Pemain
            </div>
            <div className="font-mono text-xl font-bold tracking-widest text-[var(--ink-primary)]">
              {room.roomId}
            </div>
          </div>

          <div className="flex items-center gap-2">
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
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1">
            <button
              type="button"
              onClick={() => sendWs({ type: 'mode:switch', mode: 'chat' satisfies RoomMode })}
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
              onClick={() => sendWs({ type: 'mode:switch', mode: 'duel' satisfies RoomMode })}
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
                  me?.isKeyDown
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
              {me?.isKeyDown ? '● Mengirim' : 'Siaga'}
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
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Kirim Sinyal Telegraf Langsung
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
              onSignalStart={() => {
                setRoom((prev) =>
                  prev
                    ? {
                        ...prev,
                        players: prev.players.map((p) =>
                          p.id === playerId ? { ...p, isKeyDown: true } : p,
                        ),
                      }
                    : prev,
                );
                sendWs({ type: 'signal:keyDown' });
              }}
              onSignalEnd={(sym) => {
                setRoom((prev) =>
                  prev
                    ? {
                        ...prev,
                        players: prev.players.map((p) =>
                          p.id === playerId ? { ...p, isKeyDown: false } : p,
                        ),
                      }
                    : prev,
                );
                sendWs({ type: 'signal:keyUp', symbol: sym });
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
                onClick={() => sendWs({ type: 'duel:start', duelType: selectedDuelType })}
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
                      Ketukan Anda: <strong className="text-[var(--ink-primary)]">{duelTapBuffer || '—'}</strong>{' '}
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
                    onSignalStart={() => sendWs({ type: 'signal:keyDown' })}
                    onSignalEnd={(sym) => sendWs({ type: 'signal:keyUp', symbol: sym })}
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
                          onClick={() => sendWs({ type: 'duel:submitAnswer', answer: opt })}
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
                onClick={() => sendWs({ type: 'duel:nextRound' })}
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
                  onClick={() => sendWs({ type: 'duel:start', duelType: room.duel.duelType })}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Main Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendWs({ type: 'duel:reset' });
                    sendWs({ type: 'mode:switch', mode: 'chat' });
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
