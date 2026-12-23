import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { TextMorseToken } from '../data/morseData';
import { AudioSettings, PlaybackCursor, playQuickMorseString } from '../utils/morseAudio';

interface MorseVisualStripProps {
  tokens: TextMorseToken[];
  cursor: PlaybackCursor | null;
  audioSettings: AudioSettings;
  emptyMessage?: string;
}

export const MorseVisualStrip: React.FC<MorseVisualStripProps> = ({
  tokens,
  cursor,
  audioSettings,
  emptyMessage = 'Ketik teks atau kode Morse untuk melihat visualisasi ritme titik dan garis.',
}) => {
  if (tokens.length === 0) {
    return (
      <div className="flex min-h-[104px] items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)]/60 bg-[var(--bg-panel)]/65 px-5 py-6 text-center text-sm text-[var(--ink-muted)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <AnimatePresence mode="popLayout" initial={false}>
        {tokens.map((token, tIdx) => {
          const isCurrentToken = cursor?.tokenIndex === tIdx;

          if (token.isWordSpace) {
            return (
              <motion.div
                layout
                key={token.id}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                aria-label="Pemisah kata"
                className={`flex min-w-[50px] flex-col items-center justify-center rounded-lg border px-3 py-2.5 transition-colors ${
                  isCurrentToken
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-transparent bg-[var(--bg-recessed)]/90 text-[var(--ink-muted)]'
                }`}
              >
                <span className="font-mono text-xs font-semibold">/</span>
                <span className="mt-1 font-mono text-[10px] uppercase tracking-wider">Spasi</span>
              </motion.div>
            );
          }

          return (
            <motion.button
              layout
              key={token.id}
              type="button"
              initial={{ opacity: 0, scale: 0.86, y: 8 }}
              animate={{
                opacity: 1,
                scale: isCurrentToken ? 1.05 : 1,
                y: isCurrentToken ? -3 : 0,
              }}
              exit={{ opacity: 0, scale: 0.8, y: -4 }}
              whileHover={token.supported ? { y: -3, transition: { duration: 0.14 } } : undefined}
              whileTap={token.supported ? { scale: 0.94 } : undefined}
              transition={{ type: 'spring', stiffness: 480, damping: 30 }}
              onClick={() => playQuickMorseString([token], audioSettings)}
              disabled={!token.supported}
              title={
                token.supported
                  ? `Klik untuk memutar suara huruf ${token.char} (${token.code})`
                  : `Karakter ${token.char} tidak tersedia di kode Morse standar`
              }
              className={`group relative flex min-w-[62px] flex-col items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                !token.supported
                  ? 'cursor-not-allowed border-[var(--status-err-border)] bg-[var(--status-err-bg)] text-[var(--status-err-text)]'
                  : isCurrentToken
                    ? 'z-10 border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_6px_16px_-8px_rgba(217,70,30,0.45)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`text-sm font-bold tracking-wide ${
                  !token.supported
                    ? 'text-[var(--status-err-text)]'
                    : isCurrentToken
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--ink-primary)]'
                }`}
              >
                {token.char}
              </span>

              <div className="my-2 flex h-3.5 items-center gap-1" aria-hidden="true">
                {token.supported ? (
                  token.code.split('').map((sym, sIdx) => {
                    const isActiveSym =
                      isCurrentToken && cursor?.symbolIndex === sIdx && cursor.isSignalOn;
                    if (sym === '.') {
                      return (
                        <motion.span
                          key={sIdx}
                          animate={{
                            scale: isActiveSym ? 1.4 : 1,
                          }}
                          transition={{ type: 'spring', stiffness: 600, damping: 24 }}
                          className={`inline-block h-2.5 w-2.5 rounded-full transition-colors duration-100 ${
                            isActiveSym ? 'bg-[var(--accent)]' : 'bg-[var(--signal-dit)]'
                          }`}
                        />
                      );
                    }
                    return (
                      <motion.span
                        key={sIdx}
                        animate={{
                          scaleX: isActiveSym ? 1.15 : 1,
                          scaleY: isActiveSym ? 1.3 : 1,
                        }}
                        transition={{ type: 'spring', stiffness: 600, damping: 24 }}
                        className={`inline-block h-2.5 w-5 rounded-sm transition-colors duration-100 ${
                          isActiveSym ? 'bg-[var(--accent)]' : 'bg-[var(--signal-dah)]'
                        }`}
                      />
                    );
                  })
                ) : (
                  <span className="font-mono text-xs">?</span>
                )}
              </div>

              <span className="font-mono text-[11px] font-medium text-[var(--ink-muted)]">
                {token.code}
              </span>
            </motion.button>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
