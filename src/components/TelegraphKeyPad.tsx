import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CornerDownLeft, Space, Delete, Check, Flashlight, FlashlightOff } from 'lucide-react';
import { getUnitDurationMs, MorseSymbol, REVERSE_MORSE_MAP } from '../data/morseData';
import { AudioSettings, morseAudio } from '../utils/morseAudio';
import { FlashlightState, morseFlashlight } from '../utils/morseFlashlight';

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
  const [flashlight, setFlashlight] = useState<FlashlightState>(() => morseFlashlight.getState());

  const pressStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const charTimerRef = useRef<number | null>(null);
  const wordTimerRef = useRef<number | null>(null);
  const onCommitCharRef = useRef(onCommitChar);
  const onWordSpaceRef = useRef(onWordSpace);
  onCommitCharRef.current = onCommitChar;
  onWordSpaceRef.current = onWordSpace;

  useEffect(() => {
    return morseFlashlight.subscribe(setFlashlight);
  }, []);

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
      onCommitCharRef.current();
      wordTimerRef.current = window.setTimeout(() => {
        onWordSpaceRef.current();
      }, Math.max(220, wordPauseMs - charPauseMs));
    }, charPauseMs);
  }, [autoCommit, charPauseMs, clearAutoTimers, wordPauseMs]);

  useEffect(() => {
    return () => {
      clearAutoTimers();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      morseAudio.stopLiveTone();
      morseFlashlight.setTorch(false);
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
    morseFlashlight.setTorch(true);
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
    morseFlashlight.setTorch(false);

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
          <div className="relative flex h-3.5 w-3.5 items-center justify-center" aria-hidden="true">
            {isPressed && (
              <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-60 animate-signal-ring" />
            )}
            <span
              className={`relative inline-block h-3 w-3 rounded-full transition-colors duration-100 ${
                isPressed ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]/50'
              }`}
            />
          </div>
          <div>
            <div className="font-mono text-[10px] font-semibold tracking-[0.08em] text-[var(--ink-muted)] uppercase">
              {isPressed
                ? isCurrentDah
                  ? 'Sinyal Aktif · Garis (Dah)'
                  : 'Sinyal Aktif · Titik (Dit)'
                : 'Penyangga Huruf Aktif'}
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-sm font-semibold text-[var(--ink-primary)]">
              <span>{currentBuffer || '—'}</span>
              <AnimatePresence mode="wait">
                {previewChar && (
                  <motion.span
                    key={previewChar}
                    initial={{ opacity: 0, x: -4, scale: 0.9 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                    className="text-[var(--accent)]"
                  >
                    → {previewChar}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-secondary)] tabular-nums">
          {lastDetected && (
            <span className="font-mono text-[11px]">
              Terakhir:{' '}
              <strong className="text-[var(--ink-primary)]">
                {lastDetected.sym === '.' ? 'Titik (.)' : 'Garis (-)'}
              </strong>{' '}
              · {lastDetected.ms} ms
            </span>
          )}
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void morseFlashlight.toggle()}
            title={
              flashlight.enabled
                ? flashlight.mode === 'torch'
                  ? 'Mode aktif: Senter Kamera perangkat'
                  : 'Mode aktif: Kilat Layar (fallback otomatis karena senter kamera tidak tersedia)'
                : 'Aktifkan senter mengikuti irama ketukan Morse'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              flashlight.enabled
                ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {flashlight.enabled ? (
              <Flashlight className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <FlashlightOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {flashlight.enabled
                ? flashlight.mode === 'torch'
                  ? 'Senter: Kamera'
                  : 'Senter: Layar'
                : 'Senter: Mati'}
            </span>
          </motion.button>
          {onToggleAutoCommit && (
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => onToggleAutoCommit(!autoCommit)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                autoCommit
                  ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Jeda Otomatis: {autoCommit ? 'Aktif' : 'Manual'}
            </motion.button>
          )}
        </div>
      </div>

      {/* Screen-flash overlay fallback for devices without camera torch */}
      <AnimatePresence>
        {flashlight.enabled && flashlight.mode === 'screen' && flashlight.isOn && (
          <motion.div
            key="screen-flash-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.92 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.04 }}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-50 bg-[#FFFDF5]"
          />
        )}
      </AnimatePresence>

      {/* Hold Duration Gauge */}
      <div className="space-y-2">
        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
          <span>Batas Dit / Dah: {ditMaxMs} ms</span>
          <span className="font-semibold text-[var(--ink-primary)]">{holdMs} ms</span>
        </div>
        <div className="relative h-2.5 w-full overflow-hidden rounded-sm border border-[var(--border-hairline)] bg-[var(--bg-recessed)]">
          <div
            className={`h-full transition-colors duration-75 ${
              isCurrentDah ? 'bg-[var(--signal-dah)]' : 'bg-[var(--accent)]'
            }`}
            style={{ width: `${gaugePercent}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-[var(--ink-primary)]"
            style={{ left: `${thresholdPercent}%` }}
            title={`Batas Dit / Dah: ${ditMaxMs} ms`}
          />
        </div>
      </div>

      {/* Physical 3D Tactile Keycap */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-2 pb-3">
        <motion.button
          type="button"
          animate={{
            y: isPressed ? 4 : 0,
            scale: isPressed ? 0.992 : 1,
          }}
          transition={{ type: 'spring', stiffness: 700, damping: 32 }}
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
          className={`relative flex w-full touch-none select-none flex-col items-center justify-center overflow-hidden rounded-lg border transition-colors duration-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            compact ? 'min-h-[104px] px-4 py-4' : 'min-h-[148px] px-6 py-8'
          } ${
            isPressed
              ? 'keycap-surface-pressed border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'keycap-surface border-[var(--border-strong)]/60 bg-[var(--bg-panel)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
          }`}
        >
          <AnimatePresence>
            {isPressed && (
              <motion.span
                key="ripple"
                initial={{ opacity: 0.45, scale: 0.35 }}
                animate={{ opacity: 0, scale: 2.8 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-none absolute h-24 w-24 rounded-full border-2 border-[var(--accent)]"
              />
            )}
          </AnimatePresence>

          <span className="relative z-10 text-base font-bold tracking-tight">
            {isPressed ? 'Lepas untuk Mengirim Sinyal' : 'Tekan & Tahan Sakelar Telegraf'}
          </span>
          <span className="relative z-10 mt-1.5 text-xs text-[var(--ink-secondary)]">
            {enableKeyboard
              ? 'Klik, sentuh, atau tahan tombol Spasi · Cepat = Titik, Lama = Garis'
              : 'Ketuk singkat untuk Titik (.) · Tahan lebih lama untuk Garis (-)'}
          </span>
        </motion.button>
      </div>

      {/* Tactile Control Pad */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <motion.button
          whileTap={{ scale: 0.95, y: 1 }}
          type="button"
          onClick={() => {
            clearAutoTimers();
            morseAudio.playTonePulse(unitMs, audioSettings.frequency, audioSettings.volume);
            morseFlashlight.pulse(unitMs);
            onSignalEnd?.('.');
            onAppendSymbol('.');
            scheduleAutoTimers();
          }}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]" />
          <span>Titik (.)</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.95, y: 1 }}
          type="button"
          onClick={() => {
            clearAutoTimers();
            morseAudio.playTonePulse(unitMs * 3, audioSettings.frequency, audioSettings.volume);
            morseFlashlight.pulse(unitMs * 3);
            onSignalEnd?.('-');
            onAppendSymbol('-');
            scheduleAutoTimers();
          }}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]"
        >
          <span className="inline-block h-2.5 w-5 rounded-sm bg-[var(--signal-dah)]" />
          <span>Garis (-)</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.95, y: 1 }}
          type="button"
          onClick={() => {
            clearAutoTimers();
            onCommitChar();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tutup Huruf</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.95, y: 1 }}
          type="button"
          onClick={() => {
            clearAutoTimers();
            onCommitChar();
            onWordSpace();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <Space className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Spasi Kata</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.95, y: 1 }}
          type="button"
          onClick={() => {
            clearAutoTimers();
            onBackspace();
          }}
          className="col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-err-border)] hover:bg-[var(--status-err-bg)] hover:text-[var(--status-err-text)] sm:col-span-1"
        >
          <Delete className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Hapus</span>
        </motion.button>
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
