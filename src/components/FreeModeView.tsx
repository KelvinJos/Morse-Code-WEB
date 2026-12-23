import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Play, Pause, Square, Copy, Check, Trash2 } from 'lucide-react';
import { MorseSymbol, parseMorseToText } from '../data/morseData';
import { AudioSettings, MorseSequencePlayer, PlaybackCursor, PlaybackStatus } from '../utils/morseAudio';
import { useAuth } from '../contexts/AuthContext';
import { TelegraphKeyPad } from './TelegraphKeyPad';
import { MorseVisualStrip } from './MorseVisualStrip';
import { AudioControlBar } from './AudioControlBar';

interface FreeModeViewProps {
  audioSettings: AudioSettings;
  onAudioSettingsChange: (next: AudioSettings) => void;
}

interface TapHistoryItem {
  id: string;
  morse: string;
  text: string;
  timestamp: string;
}

const HISTORY_STORAGE_KEY = 'studio-morse-free-history';

export const FreeModeView: React.FC<FreeModeViewProps> = ({
  audioSettings,
  onAudioSettingsChange,
}) => {
  const { user, savedNotes, saveMorseNote, deleteMorseNote, clearAllMorseNotes } = useAuth();
  const [morseStream, setMorseStream] = useState('');
  const [currentBuffer, setCurrentBuffer] = useState('');
  const [autoCommit, setAutoCommit] = useState(true);
  const [copied, setCopied] = useState<'text' | 'morse' | null>(null);
  const [history, setHistory] = useState<TapHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as TapHistoryItem[]) : [];
    } catch {
      return [];
    }
  });

  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');
  const [cursor, setCursor] = useState<PlaybackCursor | null>(null);
  const playerRef = useRef<MorseSequencePlayer | null>(null);

  if (!playerRef.current) {
    playerRef.current = new MorseSequencePlayer({
      onCursor: setCursor,
      onStatus: setPlaybackStatus,
    });
  }

  useEffect(() => {
    playerRef.current?.updateSettings(audioSettings);
  }, [audioSettings]);

  useEffect(() => {
    return () => {
      playerRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 8)));
    } catch {
      // Ignore
    }
  }, [history]);

  const combinedMorse = useMemo(() => {
    const base = morseStream.trimEnd();
    if (!currentBuffer) return base;
    return base ? `${base} ${currentBuffer}` : currentBuffer;
  }, [currentBuffer, morseStream]);

  const decoded = useMemo(() => parseMorseToText(combinedMorse), [combinedMorse]);

  const playbackTokens = useMemo(
    () =>
      decoded.tokens.map((t) => ({
        id: t.id,
        char: t.char,
        code: t.code,
        isWordSpace: t.isWordSpace,
        supported: t.valid,
      })),
    [decoded.tokens],
  );

  const handleAppendSymbol = useCallback((sym: MorseSymbol) => {
    playerRef.current?.stop();
    setCurrentBuffer((prev) => prev + sym);
  }, []);

  const handleCommitChar = useCallback(() => {
    setCurrentBuffer((buf) => {
      if (!buf) return '';
      setMorseStream((prev) => {
        const clean = prev.trimEnd();
        return clean ? `${clean} ${buf}` : buf;
      });
      return '';
    });
  }, []);

  const handleWordSpace = useCallback(() => {
    setMorseStream((prev) => {
      const clean = prev.trimEnd();
      if (!clean || clean.endsWith('/')) return clean;
      return `${clean} /`;
    });
  }, []);

  const handleBackspace = useCallback(() => {
    playerRef.current?.stop();
    if (currentBuffer.length > 0) {
      setCurrentBuffer((prev) => prev.slice(0, -1));
      return;
    }
    setMorseStream((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return '';
      const parts = trimmed.split(' ');
      parts.pop();
      return parts.join(' ');
    });
  }, [currentBuffer]);

  const handleClear = () => {
    playerRef.current?.stop();
    if (combinedMorse && decoded.text.trim()) {
      if (user) {
        void saveMorseNote({
          source: 'bebas',
          morse: combinedMorse,
          decodedText: decoded.text.trim(),
        });
      } else {
        const item: TapHistoryItem = {
          id: `${Date.now()}`,
          morse: combinedMorse,
          text: decoded.text.trim(),
          timestamp: new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };
        setHistory((prev) => [item, ...prev].slice(0, 8));
      }
    }
    setCurrentBuffer('');
    setMorseStream('');
  };

  const handleCopy = async (value: string, type: 'text' | 'morse') => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(type);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Ignore
    }
  };

  const handlePlayToggle = () => {
    const player = playerRef.current;
    if (!player) return;
    if (playbackStatus === 'playing') {
      player.pause();
    } else if (playbackStatus === 'paused') {
      player.resume(audioSettings);
    } else {
      player.play(playbackTokens, audioSettings);
    }
  };

  return (
    <div className="space-y-8">
      {/* Unified 12-Col Instrument Console */}
      <div className="fresh-panel grid grid-cols-1 divide-y divide-[var(--border-hairline)] overflow-hidden lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left Zone (7 cols): Telegraph Key Module */}
        <section className="p-6 lg:col-span-7">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
              01. Sakelar Ketuk Telegraf
            </h2>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              Tekan singkat untuk Titik, tahan lebih lama untuk Garis, atau gunakan Spasi.
            </p>
          </div>

          <TelegraphKeyPad
            audioSettings={audioSettings}
            autoCommit={autoCommit}
            onToggleAutoCommit={setAutoCommit}
            currentBuffer={currentBuffer}
            onAppendSymbol={handleAppendSymbol}
            onCommitChar={handleCommitChar}
            onWordSpace={handleWordSpace}
            onBackspace={handleBackspace}
          />
        </section>

        {/* Right Zone (5 cols): Live Readout & Transport */}
        <section className="flex flex-col justify-between p-6 lg:col-span-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                02. Transkrip Langsung
              </h2>
              <button
                type="button"
                onClick={handleClear}
                disabled={!combinedMorse}
                className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:text-[var(--status-err-text)] disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simpan &amp; Bersihkan</span>
              </button>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                <span>Terjemahan Teks</span>
                <button
                  type="button"
                  onClick={() => handleCopy(decoded.text, 'text')}
                  disabled={!decoded.text}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] disabled:opacity-40"
                >
                  {copied === 'text' ? (
                    <>
                      <Check className="h-3 w-3" /> Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Salin Teks
                    </>
                  )}
                </button>
              </div>
              <div className="min-h-[88px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-xl font-bold tracking-wide text-[var(--ink-primary)]">
                {decoded.text || (
                  <span className="text-sm font-normal text-[var(--ink-muted)]">
                    Mulai ketuk untuk menerjemahkan...
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                <span>Rangkaian Kode Morse</span>
                <button
                  type="button"
                  onClick={() => handleCopy(combinedMorse, 'morse')}
                  disabled={!combinedMorse}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] disabled:opacity-40"
                >
                  {copied === 'morse' ? (
                    <>
                      <Check className="h-3 w-3" /> Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Salin Morse
                    </>
                  )}
                </button>
              </div>
              <div className="min-h-[76px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 font-mono text-sm leading-relaxed tracking-widest text-[var(--ink-secondary)]">
                {combinedMorse || '—'}
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={handlePlayToggle}
              disabled={playbackTokens.filter((t) => t.supported && !t.isWordSpace).length === 0}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {playbackStatus === 'playing' ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Jeda</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{playbackStatus === 'paused' ? 'Lanjutkan' : 'Putar Ulang'}</span>
                </>
              )}
            </button>
            {playbackStatus !== 'idle' && (
              <button
                type="button"
                onClick={() => playerRef.current?.stop()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Berhenti</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Rhythm Strip */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-[var(--ink-primary)]">Pita Visual Ketukan</h3>
        <MorseVisualStrip
          tokens={playbackTokens}
          cursor={cursor}
          audioSettings={audioSettings}
          emptyMessage="Huruf yang Anda ketuk akan tampil berurutan di pita visual ini."
        />
      </section>

      {/* Calibration Deck */}
      <AudioControlBar settings={audioSettings} onChange={onAudioSettingsChange} />

      {/* Clean Ledger History */}
      {(user ? savedNotes.length > 0 : history.length > 0) && (
        <section className="fresh-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Riwayat Sesi Tersimpan
            </h3>
            <button
              type="button"
              onClick={() => {
                if (user) {
                  void clearAllMorseNotes();
                } else {
                  setHistory([]);
                }
              }}
              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--status-err-text)]"
            >
              Hapus Semua
            </button>
          </div>
          <div className="divide-y divide-[var(--border-hairline)]">
            <AnimatePresence initial={false}>
              {user
                ? savedNotes.map((note) => (
                    <motion.div
                      layout
                      key={note.id}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 transition-colors hover:bg-[var(--bg-recessed)]/45"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink-primary)]">
                          {note.decodedText}
                        </div>
                        <div className="truncate font-mono text-xs text-[var(--ink-muted)]">
                          {note.morse} ·{' '}
                          {new Date(note.createdAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() => {
                            playerRef.current?.stop();
                            setCurrentBuffer('');
                            setMorseStream(note.morse);
                          }}
                          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          Muat ke Studio
                        </motion.button>
                        <motion.button
                          whileTap={{ scale: 0.92 }}
                          type="button"
                          onClick={() => void deleteMorseNote(note.id)}
                          aria-label="Hapus catatan"
                          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 text-xs text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-err-border)] hover:text-[var(--status-err-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </motion.button>
                      </div>
                    </motion.div>
                  ))
                : history.map((item) => (
                    <motion.div
                      layout
                      key={item.id}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 transition-colors hover:bg-[var(--bg-recessed)]/45"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink-primary)]">
                          {item.text}
                        </div>
                        <div className="truncate font-mono text-xs text-[var(--ink-muted)]">
                          {item.morse} · {item.timestamp}
                        </div>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => {
                          playerRef.current?.stop();
                          setCurrentBuffer('');
                          setMorseStream(item.morse);
                        }}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        Muat ke Studio
                      </motion.button>
                    </motion.div>
                  ))}
            </AnimatePresence>
          </div>
        </section>
      )}
    </div>
  );
};
