import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Volume2, Search, RotateCcw, ArrowRight } from 'lucide-react';
import {
  DICHOTOMY_TREE,
  DichotomyNode,
  getUnitDurationMs,
  MORSE_ENTRIES,
  MorseEntry,
  parseTextToMorseTokens,
} from '../data/morseData';
import { AudioSettings, playQuickMorseString } from '../utils/morseAudio';

interface VisualGuideViewProps {
  audioSettings: AudioSettings;
}

type CategoryFilter = 'semua' | 'huruf' | 'angka' | 'tanda_baca';

function findNodeByPath(path: string): DichotomyNode | null {
  let curr: DichotomyNode | undefined = DICHOTOMY_TREE;
  for (const ch of path) {
    if (!curr) return null;
    curr = ch === '.' ? curr.dit : curr.dah;
  }
  return curr ?? null;
}

export const VisualGuideView: React.FC<VisualGuideViewProps> = ({ audioSettings }) => {
  const [filter, setFilter] = useState<CategoryFilter>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [treePath, setTreePath] = useState('');
  const [activeChar, setActiveChar] = useState<string | null>(null);

  const unitMs = getUnitDurationMs(audioSettings.wpm);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return MORSE_ENTRIES.filter((entry) => {
      if (filter !== 'semua' && entry.category !== filter) return false;
      if (!q) return true;
      return (
        entry.char.toLowerCase().includes(q) ||
        entry.code.includes(q) ||
        entry.phonetic.toLowerCase().includes(q) ||
        entry.tip.toLowerCase().includes(q)
      );
    });
  }, [filter, searchQuery]);

  const currentNode = useMemo(() => findNodeByPath(treePath), [treePath]);

  const playEntry = (entry: MorseEntry) => {
    const parsed = parseTextToMorseTokens(entry.char);
    setActiveChar(entry.char);
    playQuickMorseString(parsed.tokens, audioSettings);
    window.setTimeout(() => {
      setActiveChar((c) => (c === entry.char ? null : c));
    }, 600);
  };

  const handleTreeStep = (sym: '.' | '-') => {
    if (treePath.length >= 4) return;
    const nextPath = treePath + sym;
    const nextNode = findNodeByPath(nextPath);
    if (!nextNode) return;
    setTreePath(nextPath);
    const parsed = parseTextToMorseTokens(nextNode.label);
    if (parsed.tokens.length > 0 && parsed.tokens[0].supported) {
      playQuickMorseString(parsed.tokens, audioSettings);
    }
  };

  const depth1Nodes = [DICHOTOMY_TREE.dit, DICHOTOMY_TREE.dah].filter(Boolean) as DichotomyNode[];
  const depth2Nodes = depth1Nodes.flatMap((n) => [n.dit, n.dah].filter(Boolean)) as DichotomyNode[];
  const depth3Nodes = depth2Nodes.flatMap((n) => [n.dit, n.dah].filter(Boolean)) as DichotomyNode[];

  return (
    <div className="space-y-8">
      {/* 1. Timing Calibration Table (1 · 3 · 7) */}
      <section className="fresh-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              01. Aturan Ritme &amp; Satuan Waktu (1 · 3 · 7)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              Pada kecepatan saat ini ({audioSettings.wpm} WPM), 1 unit waktu bernilai {unitMs} ms.
            </p>
          </div>
          <button
            type="button"
            onClick={() => playQuickMorseString(parseTextToMorseTokens('SOS').tokens, audioSettings)}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Putar Contoh &ldquo;SOS&rdquo;</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]" />
              <span className="text-sm font-semibold text-[var(--ink-primary)]">Titik (Dit)</span>
            </div>
            <div className="mt-3 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--ink-primary)]">1</span>
              <span className="ml-1.5 text-xs text-[var(--ink-muted)]">unit · {unitMs} ms</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-8 rounded-full bg-[var(--signal-dah)]" />
              <span className="text-sm font-semibold text-[var(--ink-primary)]">Garis (Dah)</span>
            </div>
            <div className="mt-3 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--ink-primary)]">3</span>
              <span className="ml-1.5 text-xs text-[var(--ink-muted)]">
                unit · {unitMs * 3} ms
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-[var(--ink-muted)]" />
              <span className="text-sm font-semibold text-[var(--ink-primary)]">Jeda Simbol</span>
            </div>
            <div className="mt-3 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--ink-primary)]">1</span>
              <span className="ml-1.5 text-xs text-[var(--ink-muted)]">unit · {unitMs} ms</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-8 rounded-full border border-dashed border-[var(--ink-muted)]" />
              <span className="text-sm font-semibold text-[var(--ink-primary)]">Jeda Huruf</span>
            </div>
            <div className="mt-3 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--ink-primary)]">3</span>
              <span className="ml-1.5 text-xs text-[var(--ink-muted)]">
                unit · {unitMs * 3} ms
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-14 rounded-full border border-dashed border-[var(--ink-muted)]" />
              <span className="text-sm font-semibold text-[var(--ink-primary)]">Jeda Kata</span>
            </div>
            <div className="mt-3 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--ink-primary)]">7</span>
              <span className="ml-1.5 text-xs text-[var(--ink-muted)]">
                unit · {unitMs * 7} ms
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Interactive Dichotomy Tree Console */}
      <section className="fresh-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              02. Pohon Dikotomi Interaktif
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              Telusuri cabang Titik (.) dan Garis (-) langkah demi langkah untuk menemukan huruf
              dengan cepat.
            </p>
          </div>
          {treePath && (
            <button
              type="button"
              onClick={() => setTreePath('')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mulai Ulang</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Stepper */}
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 lg:col-span-5">
            <div>
              <div className="text-xs font-medium text-[var(--ink-muted)]">
                Posisi Cabang Saat Ini
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={treePath || 'root'}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="text-4xl font-bold text-[var(--ink-primary)]">
                      {currentNode?.label ?? 'Mulai'}
                    </div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[var(--accent)]">
                      {treePath ? `Jalur: ${treePath}` : 'Pilih Titik atau Garis'}
                    </div>
                  </motion.div>
                </AnimatePresence>
                {treePath && currentNode && (
                  <button
                    type="button"
                    onClick={() =>
                      playQuickMorseString(
                        parseTextToMorseTokens(currentNode.label).tokens,
                        audioSettings,
                      )
                    }
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--accent)] shadow-xs transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    title={`Putar suara ${currentNode.label}`}
                  >
                    <Volume2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!currentNode?.dit}
                onClick={() => handleTreeStep('.')}
                className="flex min-h-[60px] flex-col items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2.5 text-center transition-all hover:border-[var(--border-strong)] hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]" />
                  + Titik (.)
                </span>
                <span className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {currentNode?.dit ? `Menuju ${currentNode.dit.label}` : 'Ujung cabang'}
                </span>
              </button>

              <button
                type="button"
                disabled={!currentNode?.dah}
                onClick={() => handleTreeStep('-')}
                className="flex min-h-[60px] flex-col items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2.5 text-center transition-all hover:border-[var(--accent)] hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)]">
                  <span className="inline-block h-2.5 w-5 rounded-full bg-[var(--signal-dah)]" />
                  + Garis (-)
                </span>
                <span className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {currentNode?.dah ? `Menuju ${currentNode.dah.label}` : 'Ujung cabang'}
                </span>
              </button>
            </div>
          </div>

          {/* Right Branch Matrix */}
          <div className="space-y-3 lg:col-span-7">
            <div className="text-xs font-medium text-[var(--ink-secondary)]">
              Peta Cabang Cepat (Klik huruf untuk melompat ke jalurnya)
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                {depth1Nodes.map((n) => (
                  <button
                    key={n.code}
                    type="button"
                    onClick={() => {
                      setTreePath(n.code);
                      playQuickMorseString(parseTextToMorseTokens(n.label).tokens, audioSettings);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm transition-all ${
                      treePath === n.code
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-bold text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <span className="font-semibold">{n.label}</span>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">{n.code}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2">
                {depth2Nodes.map((n) => (
                  <button
                    key={n.code}
                    type="button"
                    onClick={() => {
                      setTreePath(n.code);
                      playQuickMorseString(parseTextToMorseTokens(n.label).tokens, audioSettings);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition-all ${
                      treePath === n.code
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-bold text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <span className="font-semibold">{n.label}</span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)]">{n.code}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                {depth3Nodes.map((n) => (
                  <button
                    key={n.code}
                    type="button"
                    onClick={() => {
                      setTreePath(n.code);
                      playQuickMorseString(parseTextToMorseTokens(n.label).tokens, audioSettings);
                    }}
                    className={`flex flex-col items-center rounded-xl border px-2 py-2 text-xs transition-all ${
                      treePath === n.code
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-bold text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <span className="font-semibold">{n.label}</span>
                    <span className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                      {n.code}
                    </span>
                  </button>
                ))}
              </div>

              <p className="flex items-center gap-1.5 pt-1 text-xs text-[var(--ink-muted)]">
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Lanjutkan dengan tombol + Titik (.) atau + Garis (-) untuk menjangkau huruf
                  tingkat ke-4 (H, V, F, L, P, J, B, X, C, Y, Z, Q).
                </span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Full Searchable Dictionary */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              03. Kamus Visual Kode Morse Lengkap
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              Klik karakter mana saja untuk memutar suaranya secara langsung.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari huruf atau kode..."
                aria-label="Cari huruf, angka, atau kode Morse"
                className="h-9 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] pr-3 pl-9 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'huruf', label: 'Huruf' },
                  { id: 'angka', label: 'Angka' },
                  { id: 'tanda_baca', label: 'Simbol' },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`relative rounded-lg px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="guide-filter-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                        className="absolute inset-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)]/60 bg-[var(--bg-panel)]/50 py-12 text-center text-sm text-[var(--ink-muted)]">
            Tidak ada karakter yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredEntries.map((entry) => {
                const isLit = activeChar === entry.char;
                return (
                  <motion.button
                    layout
                    key={entry.char}
                    type="button"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{
                      opacity: 1,
                      scale: isLit ? 1.04 : 1,
                    }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    whileHover={{ y: -3, transition: { duration: 0.14 } }}
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                    onClick={() => playEntry(entry)}
                    className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                      isLit
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_6px_16px_-8px_rgba(217,70,30,0.45)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-bold text-[var(--ink-primary)]">
                        {entry.char}
                      </span>
                      <Volume2
                        className={`h-3.5 w-3.5 transition-colors ${
                          isLit
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--ink-muted)] group-hover:text-[var(--accent)]'
                        }`}
                        aria-hidden="true"
                      />
                    </div>

                    <div className="my-2.5 flex min-h-[14px] flex-wrap items-center gap-1">
                      {entry.code.split('').map((sym, idx) =>
                        sym === '.' ? (
                          <span
                            key={idx}
                            className="inline-block h-2 w-2 rounded-full bg-[var(--signal-dit)]"
                          />
                        ) : (
                          <span
                            key={idx}
                            className="inline-block h-2 w-4 rounded-sm bg-[var(--signal-dah)]"
                          />
                        ),
                      )}
                    </div>

                    <div className="font-mono text-xs font-medium text-[var(--ink-secondary)]">
                      {entry.code}
                    </div>
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>
    </div>
  );
};
