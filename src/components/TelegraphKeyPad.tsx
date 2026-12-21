import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Space, Delete, Check } from 'lucide-react';
import { getUnitDurationMs, MorseSymbol, REVERSE_MORSE_MAP } from '../data/morseData';
import { AudioSettings, morseAudio } from '../utils/morseAudio';

interface TelegraphKeyPadProps {
  audioSettings: AudioSettings;
  enableKeyboard?: boolean;
  autoCommit?: boolean;
  onToggleAutoCommit?: (value: boolean) => void;
  currentBuffer: string;
  onAppendSymbol: (sym: MorseSymbol) => void;
  onCommitChar: () => void;
  onWordSpace: () => void;
  onBackspace: () => void;
  onSignalStart?: () => void;
  onSignalEnd?: (sym: MorseSymbol) => void;
  compact?: boolean;
}

export const TelegraphKeyPad: React.FC<TelegraphKeyPadProps> = ({
  audioSettings,
  enableKeyboard = true,
  autoCommit = true,
  onToggleAutoCommit,
  currentBuffer,
  onAppendSymbol,
  onCommitChar,
  onWordSpace,
  onBackspace,
  onSignalStart,
  onSignalEnd,
  compact = false,
}) => {
  const [isPressed, setIsPressed] = useState(false);
  const [holdMs, setHoldMs] = useState(0);
  const [lastDetected, setLastDetected] = useState<{ sym: MorseSymbol; ms: number } | null>(null);

  const pressStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const charTimerRef = useRef<number | null>(null);
  const wordTimerRef = useRef<number | null>(null);

  const unitMs = getUnitDurationMs(audioSettings.wpm);
  const ditMaxMs = Math.round(unitMs * 1.9);
  const charPauseMs = Math.round(unitMs * 3.5);
  const wordPauseMs = Math.round(unitMs * 8.0);

  const clearAutoTimers = useCallback(() => {
    if (charTimerRef.current !== null) {
      window.clearTimeout(charTimerRef.current);
      charTimerRef.current = null;
    }
    if (wordTimerRef.current !== null) {
      window.clearTimeout(wordTimerRef.current);
      wordTimerRef.current = null;
    }
  }, []);

  const scheduleAutoTimers = useCallback(() => {
    clearAutoTimers();
    if (!autoCommit) return;

    charTimerRef.current = window.setTimeout(() => {
      onCommitChar();
      wordTimerRef.current = window.setTimeout(() => {
        onWordSpace();
      }, Math.max(220, wordPauseMs - charPauseMs));
    }, charPauseMs);
  }, [autoCommit, charPauseMs, clearAutoTimers, onCommitChar, onWordSpace, wordPauseMs]);

  useEffect(() => {
    return () => {
      clearAutoTimers();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      morseAudio.stopLiveTone();
    };
  }, [clearAutoTimers]);

  const updateHoldProgress = useCallback(() => {
    if (pressStartRef.current === null) return;
    const elapsed = Math.round(performance.now() - pressStartRef.current);
    setHoldMs(elapsed);
    rafRef.current = requestAnimationFrame(updateHoldProgress);
  }, []);

  const handlePressStart = useCallback(() => {
    if (pressStartRef.current !== null) return;
    clearAutoTimers();
    pressStartRef.current = performance.now();
    setIsPressed(true);
    setHoldMs(0);
    morseAudio.startLiveTone(audioSettings.frequency, audioSettings.volume);
    onSignalStart?.();
    rafRef.current = requestAnimationFrame(updateHoldProgress);
  }, [audioSettings.frequency, audioSettings.volume, clearAutoTimers, onSignalStart, updateHoldProgress]);

  const handlePressEnd = useCallback(() => {
    if (pressStartRef.current === null) return;
    const elapsed = Math.round(performance.now() - pressStartRef.current);
    pressStartRef.current = null;
    setIsPressed(false);
    setHoldMs(0);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    morseAudio.stopLiveTone();

    const sym: MorseSymbol = elapsed < ditMaxMs ? '.' : '-';
    setLastDetected({ sym, ms: elapsed });
    onSignalEnd?.(sym);
    onAppendSymbol(sym);
    scheduleAutoTimers();
  }, [ditMaxMs, onAppendSymbol, onSignalEnd, scheduleAutoTimers]);

  useEffect(() => {
    if (!enableKeyboard) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handlePressStart();
      } else if (e.code === 'Backspace') {
        e.preventDefault();
        clearAutoTimers();
        onBackspace();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handlePressEnd();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [clearAutoTimers, enableKeyboard, handlePressEnd, handlePressStart, onBackspace]);

  const previewChar = currentBuffer ? REVERSE_MORSE_MAP[currentBuffer] ?? '?' : null;
  const maxGaugeMs = Math.max(400, ditMaxMs * 2.2);
  const gaugePercent = Math.min(100, Math.round((holdMs / maxGaugeMs) * 100));
  const thresholdPercent = Math.min(90, Math.round((ditMaxMs / maxGaugeMs) * 100));
  const isCurrentDah = holdMs >= ditMaxMs;

  return (
    <div className="space-y-4">
      {/* Live Buffer Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3.5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`inline-block h-3.5 w-3.5 rounded-full transition-colors duration-100 ${
              isPressed
                ? 'bg-[var(--accent)] ring-4 ring-[var(--accent-soft)]'
                : 'bg-[var(--bg-recessed)]'
            }`}
          />
          <div>
            <div className="text-xs text-[var(--ink-secondary)]">
              {isPressed
                ? isCurrentDah
                  ? 'Sinyal Aktif · Garis (Dah)'
                  : 'Sinyal Aktif · Titik (Dit)'
                : 'Penyangga Huruf Aktif'}
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-sm font-semibold text-[var(--ink-primary)]">
              <span>{currentBuffer || '—'}</span>
              {previewChar && <span className="text-[var(--accent)]">→ {previewChar}</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-secondary)] tabular-nums">
          {lastDetected && (
            <span>
              Terakhir:{' '}
              <strong className="font-mono text-[var(--ink-primary)]">
                {lastDetected.sym === '.' ? 'Titik (.)' : 'Garis (-)'}
              </strong>{' '}
              · {lastDetected.ms} ms
            </span>
          )}
          {onToggleAutoCommit && (
            <button
              type="button"
              onClick={() => onToggleAutoCommit(!autoCommit)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                autoCommit
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Jeda Otomatis: {autoCommit ? 'Aktif' : 'Manual'}
            </button>
          )}
        </div>
      </div>

      {/* Hold Duration Gauge */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)] tabular-nums">
          <span>Ambang Batas Titik / Garis: {ditMaxMs} ms</span>
          <span className="font-mono font-semibold text-[var(--ink-primary)]">{holdMs} ms</span>
        </div>
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-recessed)]">
          <div
            className={`h-full rounded-full transition-colors duration-75 ${
              isCurrentDah ? 'bg-[var(--signal-dah)]' : 'bg-[var(--accent)]'
            }`}
            style={{ width: `${gaugePercent}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-[var(--ink-primary)]/60"
            style={{ left: `${thresholdPercent}%` }}
            title={`Batas Dit / Dah: ${ditMaxMs} ms`}
          />
        </div>
      </div>

      {/* Tactile Rounded Keycap */}
      <div className="rounded-2xl bg-[var(--bg-recessed)]/85 p-1.5">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            handlePressStart();
          }}
          onPointerUp={(e) => {
            e.preventDefault();
            handlePressEnd();
          }}
          onPointerCancel={handlePressEnd}
          className={`flex w-full touch-none select-none flex-col items-center justify-center rounded-xl border transition-all duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            compact ? 'min-h-[100px] px-4 py-4' : 'min-h-[144px] px-6 py-8'
          } ${
            isPressed
              ? 'translate-y-[2px] border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm hover:border-[var(--border-strong)]'
          }`}
        >
          <span className="text-base font-bold tracking-tight">
            {isPressed ? 'Lepas untuk Mengirim Sinyal' : 'Tekan & Tahan Sakelar Telegraf'}
          </span>
          <span className="mt-1.5 text-xs text-[var(--ink-secondary)]">
            {enableKeyboard
              ? 'Klik, sentuh, atau tahan tombol Spasi · Cepat = Titik, Lama = Garis'
              : 'Ketuk singkat untuk Titik (.) · Tahan lebih lama untuk Garis (-)'}
          </span>
        </button>
      </div>

      {/* Airy Control Pad */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            clearAutoTimers();
            morseAudio.playTonePulse(unitMs, audioSettings.frequency, audioSettings.volume);
            onSignalEnd?.('.');
            onAppendSymbol('.');
            scheduleAutoTimers();
          }}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]" />
          <span>Titik (.)</span>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAutoTimers();
            morseAudio.playTonePulse(unitMs * 3, audioSettings.frequency, audioSettings.volume);
            onSignalEnd?.('-');
            onAppendSymbol('-');
            scheduleAutoTimers();
          }}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]"
        >
          <span className="inline-block h-2.5 w-5 rounded-full bg-[var(--signal-dah)]" />
          <span>Garis (-)</span>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAutoTimers();
            onCommitChar();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tutup Huruf</span>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAutoTimers();
            onCommitChar();
            onWordSpace();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <Space className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Spasi Kata</span>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAutoTimers();
            onBackspace();
          }}
          className="col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-err-border)] hover:bg-[var(--status-err-bg)] hover:text-[var(--status-err-text)] sm:col-span-1"
        >
          <Delete className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Hapus</span>
        </button>
      </div>

      {!autoCommit && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
          <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Mode manual aktif: tekan Tutup Huruf setelah mengetuk 1 karakter.</span>
        </p>
      )}
    </div>
  );
};
