import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bookmark,
  Copy,
  Check,
  Play,
  Pause,
  Square,
  Trash2,
  AlertTriangle,
  Radio,
} from 'lucide-react';
import {
  MorseSymbol,
  parseMorseToText,
  parseTextToMorseTokens,
  TextMorseToken,
} from '../data/morseData';
import {
  AudioSettings,
  MorseSequencePlayer,
  PlaybackCursor,
  PlaybackStatus,
} from '../utils/morseAudio';
import { useAuth } from '../contexts/AuthContext';
import { MorseVisualStrip } from './MorseVisualStrip';
import { AudioControlBar } from './AudioControlBar';
import { TelegraphKeyPad } from './TelegraphKeyPad';

interface TranslatorViewProps {
  audioSettings: AudioSettings;
  onAudioSettingsChange: (next: AudioSettings) => void;
}

type Direction = 'text-to-morse' | 'morse-to-text';

const PRESETS = [
  { label: 'HALO DUNIA', value: 'HALO DUNIA' },
  { label: 'SOS', value: 'SOS' },
  { label: 'BELAJAR MORSE', value: 'BELAJAR MORSE' },
];

export const TranslatorView: React.FC<TranslatorViewProps> = ({
  audioSettings,
  onAudioSettingsChange,
}) => {
  const { user, saveMorseNote } = useAuth();
  const [direction, setDirection] = useState<Direction>('text-to-morse');
  const [textInput, setTextInput] = useState('HALO DUNIA');
  const [morseInput, setMorseInput] = useState('.... .- .-.. --- / -.. ..- -. .. .-');
  const [copiedField, setCopiedField] = useState<'input' | 'output' | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [showKeyPad, setShowKeyPad] = useState(false);
  const [keyBuffer, setKeyBuffer] = useState('');
  const [autoCommit, setAutoCommit] = useState(true);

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

  const textParse = useMemo(() => parseTextToMorseTokens(textInput), [textInput]);
  const morseParse = useMemo(() => parseMorseToText(morseInput), [morseInput]);

  const activeTokens: TextMorseToken[] = useMemo(() => {
    if (direction === 'text-to-morse') {
      return textParse.tokens;
    }
    return morseParse.tokens.map((t) => ({
      id: t.id,
      char: t.char,
      code: t.code,
      isWordSpace: t.isWordSpace,
      supported: t.valid,
    }));
  }, [direction, morseParse.tokens, textParse.tokens]);

  const outputDisplay =
    direction === 'text-to-morse' ? textParse.morseString : morseParse.text;

  const handleDirectionChange = (nextDir: Direction) => {
    playerRef.current?.stop();
    if (nextDir === direction) return;
    if (nextDir === 'morse-to-text') {
      setMorseInput(textParse.morseString);
    } else {
      setTextInput(morseParse.text);
    }
    setDirection(nextDir);
  };

  const handleCopy = async (content: string, field: 'input' | 'output') => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Ignore
    }
  };

  const handleClear = () => {
    playerRef.current?.stop();
    setKeyBuffer('');
    if (direction === 'text-to-morse') {
      setTextInput('');
    } else {
      setMorseInput('');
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
      player.play(activeTokens, audioSettings);
    }
  };

  const handleStop = () => {
    playerRef.current?.stop();
  };

  const commitKeyBuffer = useCallback(() => {
    if (!keyBuffer) return;
    setMorseInput((prev) => {
      const trimmed = prev.trimEnd();
      return trimmed ? `${trimmed} ${keyBuffer}` : keyBuffer;
    });
    setKeyBuffer('');
    setDirection('morse-to-text');
  }, [keyBuffer]);

  const handleAppendSymbol = useCallback((sym: MorseSymbol) => {
    setDirection('morse-to-text');
    setKeyBuffer((prev) => prev + sym);
  }, []);

  const handleKeyWordSpace = useCallback(() => {
    setMorseInput((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed || trimmed.endsWith('/')) return trimmed;
      return `${trimmed} /`;
    });
  }, []);

  const handleKeyBackspace = useCallback(() => {
    if (keyBuffer.length > 0) {
      setKeyBuffer((prev) => prev.slice(0, -1));
      return;
    }
    setMorseInput((prev) => prev.trimEnd().slice(0, -1));
  }, [keyBuffer]);

  const insertMorseToken = (token: string) => {
    playerRef.current?.stop();
    setDirection('morse-to-text');
    setMorseInput((prev) => {
      if (token === ' ') {
        return prev.endsWith(' ') || prev === '' ? prev : `${prev} `;
      }
      if (token === '/') {
        const clean = prev.trimEnd();
        return clean ? `${clean} / ` : '';
      }
      return prev + token;
    });
  };

  const isSignalLit = Boolean(cursor?.isSignalOn);

  return (
    <div className="space-y-8">
      {/* Direction Segmented Switch & Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)]/85 p-1"
          role="tablist"
          aria-label="Arah terjemahan"
        >
          {(
            [
              { id: 'text-to-morse', label: 'Teks → Kode Morse' },
              { id: 'morse-to-text', label: 'Kode Morse → Teks' },
            ] as const
          ).map((item) => {
            const active = direction === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleDirectionChange(item.id)}
                className={`relative rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="translator-dir-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                    className="absolute inset-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] shadow-xs"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[var(--ink-muted)]">Contoh cepat:</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                playerRef.current?.stop();
                if (direction === 'text-to-morse') {
                  setTextInput(preset.value);
                } else {
                  setMorseInput(parseTextToMorseTokens(preset.value).morseString);
                }
              }}
              className="font-mono font-semibold whitespace-nowrap text-[var(--ink-secondary)] underline decoration-[var(--border-strong)]/50 underline-offset-4 transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Split Workbench */}
      <div className="fresh-panel grid grid-cols-1 divide-y divide-[var(--border-hairline)] overflow-hidden lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Left Pane: Input */}
        <section className="flex flex-col p-6">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="translator-input"
              className="text-sm font-semibold text-[var(--ink-primary)]"
            >
              {direction === 'text-to-morse' ? '01. Masukan Teks' : '01. Masukan Kode Morse'}
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  handleDirectionChange(
                    direction === 'text-to-morse' ? 'morse-to-text' : 'text-to-morse',
                  )
                }
                title="Tukar arah terjemahan"
                className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:text-[var(--accent)]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tukar</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:text-[var(--status-err-text)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bersihkan</span>
              </button>
            </div>
          </div>

          <textarea
            id="translator-input"
            rows={4}
            value={direction === 'text-to-morse' ? textInput : morseInput}
            onChange={(e) => {
              playerRef.current?.stop();
              if (direction === 'text-to-morse') {
                setTextInput(e.target.value);
              } else {
                setMorseInput(e.target.value);
              }
            }}
            placeholder={
              direction === 'text-to-morse'
                ? 'Ketik huruf, angka, atau kalimat di sini...'
                : 'Ketik titik (.) dan garis (-), pisahkan huruf dengan spasi dan kata dengan / ...'
            }
            className={`mt-4 w-full flex-1 resize-y rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--bg-panel)] focus:outline-none ${
              direction === 'morse-to-text' ? 'font-mono tracking-wider' : ''
            }`}
          />

          {direction === 'morse-to-text' && (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => insertMorseToken('.')}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
              >
                . Titik
              </button>
              <button
                type="button"
                onClick={() => insertMorseToken('-')}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
              >
                - Garis
              </button>
              <button
                type="button"
                onClick={() => insertMorseToken(' ')}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                Spasi Huruf
              </button>
              <button
                type="button"
                onClick={() => insertMorseToken('/')}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                / Spasi Kata
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3.5 text-xs text-[var(--ink-muted)]">
            <span className="font-mono tabular-nums">
              {direction === 'text-to-morse'
                ? `${textInput.length} karakter`
                : `${morseParse.tokens.filter((t) => !t.isWordSpace).length} kode huruf`}
            </span>
            <button
              type="button"
              onClick={() => setShowKeyPad((v) => !v)}
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)] hover:underline"
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showKeyPad ? 'Tutup Sakelar Telegraf' : 'Ketuk via Sakelar Telegraf'}</span>
            </button>
          </div>

          {direction === 'text-to-morse' && textParse.unsupportedChars.length > 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--ink-primary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span>
                Karakter di luar standar Morse:{' '}
                <strong className="font-mono">{textParse.unsupportedChars.join(' ')}</strong>
              </span>
            </div>
          )}

          {direction === 'morse-to-text' && morseParse.hasInvalid && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--ink-primary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span>Sebagian urutan titik/garis tidak cocok di kamus (ditandai ?).</span>
            </div>
          )}
        </section>

        {/* Right Pane: Output & Audio Transport */}
        <section className="flex flex-col p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
              {direction === 'text-to-morse' ? '02. Keluaran Kode Morse' : '02. Hasil Terjemahan'}
            </h2>
            <div className="flex items-center gap-3">
              {user && (
                <button
                  type="button"
                  onClick={async () => {
                    const morseStr =
                      direction === 'text-to-morse' ? textParse.morseString : morseInput.trim();
                    const textStr =
                      direction === 'text-to-morse' ? textInput.trim() : morseParse.text.trim();
                    if (!morseStr || !textStr) return;
                    const created = await saveMorseNote({
                      source: 'penerjemah',
                      morse: morseStr,
                      decodedText: textStr,
                    });
                    if (created) {
                      setSavedFlag(true);
                      window.setTimeout(() => setSavedFlag(false), 1600);
                    }
                  }}
                  disabled={!outputDisplay}
                  className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:opacity-40"
                >
                  {savedFlag ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--status-ok-text)]" aria-hidden="true" />
                      <span>Tersimpan</span>
                    </>
                  ) : (
                    <>
                      <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Simpan</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCopy(outputDisplay, 'output')}
                disabled={!outputDisplay}
                className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:opacity-40"
              >
                {copiedField === 'output' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-ok-text)]" aria-hidden="true" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salin Hasil</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div
            className={`mt-4 min-h-[132px] flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[var(--ink-primary)] ${
              direction === 'text-to-morse'
                ? 'font-mono text-lg leading-relaxed tracking-widest'
                : 'text-lg leading-relaxed font-semibold tracking-wide'
            }`}
          >
            {outputDisplay || (
              <span className="font-sans text-sm font-normal tracking-normal text-[var(--ink-muted)]">
                Hasil terjemahan tampil otomatis di sini.
              </span>
            )}
          </div>

          {/* Transport Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePlayToggle}
                disabled={activeTokens.filter((t) => t.supported && !t.isWordSpace).length === 0}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {playbackStatus === 'playing' ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Jeda Suara</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{playbackStatus === 'paused' ? 'Lanjutkan' : 'Putar Suara'}</span>
                  </>
                )}
              </button>

              {playbackStatus !== 'idle' && (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Berhenti</span>
                </button>
              )}
            </div>

            {/* Live Audio Signal Indicator */}
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3 items-center justify-center" aria-hidden="true">
                {isSignalLit && (
                  <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-60 animate-signal-ring" />
                )}
                <span
                  className={`relative inline-block h-2.5 w-2.5 rounded-full transition-colors duration-75 ${
                    isSignalLit ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]/50'
                  }`}
                />
              </span>
              <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ink-secondary)]">
                {playbackStatus === 'playing'
                  ? isSignalLit
                    ? 'Sinyal: Aktif'
                    : 'Sinyal: Jeda'
                  : playbackStatus === 'paused'
                    ? 'Dijeda'
                    : 'Siaga'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Animated Inline Telegraph Key Drawer */}
      <AnimatePresence initial={false}>
        {showKeyPad && (
          <motion.section
            key="keypad-drawer"
            initial={{ opacity: 0, y: -10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="fresh-panel p-6"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Sakelar Telegraf Langsung
              </h3>
              <span className="text-xs text-[var(--ink-muted)]">
                Ketukan otomatis mengisi kolom Kode Morse
              </span>
            </div>
            <TelegraphKeyPad
              compact
              audioSettings={audioSettings}
              autoCommit={autoCommit}
              onToggleAutoCommit={setAutoCommit}
              currentBuffer={keyBuffer}
              onAppendSymbol={handleAppendSymbol}
              onCommitChar={commitKeyBuffer}
              onWordSpace={handleKeyWordSpace}
              onBackspace={handleKeyBackspace}
            />
          </motion.section>
        )}
      </AnimatePresence>

      {/* Visual Rhythm Tape */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Pita Ritme Per Huruf
            </h3>
            <p className="text-xs text-[var(--ink-secondary)]">
              Klik huruf mana saja untuk mendengar suara satuan secara langsung.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[var(--ink-secondary)]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]" />
              Titik (1 unit)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-5 rounded-sm bg-[var(--signal-dah)]" />
              Garis (3 unit)
            </span>
          </div>
        </div>
        <MorseVisualStrip
          tokens={activeTokens}
          cursor={cursor}
          audioSettings={audioSettings}
        />
      </section>

      {/* Calibration Deck */}
      <AudioControlBar settings={audioSettings} onChange={onAudioSettingsChange} />
    </div>
  );
};
