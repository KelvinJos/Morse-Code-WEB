import React from 'react';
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
      <div className="flex min-h-[96px] items-center justify-center border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-6 text-center text-sm text-[var(--ink-muted)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)]">
      {tokens.map((token, tIdx) => {
        const isCurrentToken = cursor?.tokenIndex === tIdx;

        if (token.isWordSpace) {
          return (
            <div
              key={token.id}
              aria-label="Pemisah kata"
              className={`flex min-w-[48px] flex-col items-center justify-center px-3 py-2.5 transition-colors ${
                isCurrentToken
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
              }`}
            >
              <span className="font-mono text-xs font-semibold">/</span>
              <span className="mt-1 text-[11px] whitespace-nowrap">Spasi</span>
            </div>
          );
        }

        return (
          <button
            key={token.id}
            type="button"
            onClick={() => playQuickMorseString([token], audioSettings)}
            disabled={!token.supported}
            title={
              token.supported
                ? `Klik untuk memutar suara huruf ${token.char} (${token.code})`
                : `Karakter ${token.char} tidak tersedia di kode Morse standar`
            }
            className={`group relative flex min-w-[56px] flex-col items-center justify-between px-3 py-2.5 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] ${
              !token.supported
                ? 'cursor-not-allowed bg-[var(--status-err-bg)] text-[var(--status-err-text)]'
                : isCurrentToken
                  ? 'bg-[var(--accent-soft)]'
                  : 'bg-[var(--bg-panel)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            {isCurrentToken && (
              <span className="absolute top-0 right-0 left-0 h-[2px] bg-[var(--accent)]" />
            )}

            <span
              className={`text-sm font-semibold tracking-wide ${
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
                      <span
                        key={sIdx}
                        className={`inline-block h-2 w-2 rounded-full transition-transform duration-75 ${
                          isActiveSym
                            ? 'scale-125 bg-[var(--accent)]'
                            : 'bg-[var(--signal-dit)]'
                        }`}
                      />
                    );
                  }
                  return (
                    <span
                      key={sIdx}
                      className={`inline-block h-2 w-5 rounded-[2px] transition-transform duration-75 ${
                        isActiveSym
                          ? 'scale-110 bg-[var(--accent)]'
                          : 'bg-[var(--signal-dah)]'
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
          </button>
        );
      })}
    </div>
  );
};
