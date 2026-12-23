import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { LogIn, LogOut, Moon, Sun } from 'lucide-react';
import { AudioSettings } from './utils/morseAudio';
import { useAuth } from './contexts/AuthContext';
import { TranslatorView } from './components/TranslatorView';
import { FreeModeView } from './components/FreeModeView';
import { LearningModeView } from './components/LearningModeView';
import { VisualGuideView } from './components/VisualGuideView';
import { MultiplayerView } from './components/MultiplayerView';

type AppTab = 'penerjemah' | 'bebas' | 'belajar' | 'panduan' | 'multiplayer';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'studio-morse-theme';
const AUDIO_STORAGE_KEY = 'studio-morse-audio';

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'penerjemah', label: 'Penerjemah' },
  { id: 'bebas', label: 'Mode Bebas' },
  { id: 'belajar', label: 'Mode Belajar' },
  { id: 'panduan', label: 'Panduan Visual' },
  { id: 'multiplayer', label: 'Multiplayer' },
];

const TAB_META: Record<AppTab, { code: string; title: string; desc: string }> = {
  penerjemah: {
    code: 'CH-01',
    title: 'Penerjemah & Penulis Kode Morse',
    desc: 'Terjemahkan teks dan kode Morse dua arah secara instan dengan visualisasi ritme dan pemutar suara.',
  },
  bebas: {
    code: 'CH-02',
    title: 'Studio Ketuk Telegraf Mode Bebas',
    desc: 'Instrumen ketuk bebas dengan deteksi durasi otomatis untuk melatih presisi titik dan garis.',
  },
  belajar: {
    code: 'CH-03',
    title: 'Belajar Kode Morse Bertahap & Kuis',
    desc: 'Kurikulum terstruktur dari huruf inti hingga angka dengan kuis simbol, kuis audio, dan kuis ketuk.',
  },
  panduan: {
    code: 'CH-04',
    title: 'Panduan Visual & Kamus Morse',
    desc: 'Aturan jeda waktu 1-3-7 unit, penelusuran Pohon Dikotomi, dan kamus audio standar internasional.',
  },
  multiplayer: {
    code: 'CH-05',
    title: 'Multiplayer Online 1v1',
    desc: 'Hubungkan dua perangkat lewat ID Room untuk obrolan telegraf langsung dan duel adu cepat 5 ronde.',
  },
};

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

function readRoomFromUrl(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('room');
    if (!raw) return null;
    const cleaned = raw.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 12);
    return cleaned.length >= 4 ? cleaned : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(() => readRoomFromUrl());
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    readRoomFromUrl() ? 'multiplayer' : 'penerjemah',
  );

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => {
    try {
      const saved = localStorage.getItem(AUDIO_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AudioSettings>;
        return {
          wpm: typeof parsed.wpm === 'number' ? parsed.wpm : 15,
          frequency: typeof parsed.frequency === 'number' ? parsed.frequency : 650,
          volume: typeof parsed.volume === 'number' ? parsed.volume : 0.75,
        };
      }
    } catch {
      // Ignore invalid localStorage
    }
    return { wpm: 15, frequency: 650, volume: 0.75 };
  });

  const {
    user,
    authLoading,
    authError,
    profileLoaded,
    remoteAudioSettings,
    signInWithGoogle,
    signOutAccount,
    saveAudioPreferences,
    clearAuthError,
  } = useAuth();
  const appliedRemoteAudioRef = useRef(false);

  useEffect(() => {
    if (!user) {
      appliedRemoteAudioRef.current = false;
      return;
    }
    if (profileLoaded && remoteAudioSettings && !appliedRemoteAudioRef.current) {
      appliedRemoteAudioRef.current = true;
      setAudioSettings(remoteAudioSettings);
    }
  }, [profileLoaded, remoteAudioSettings, user]);

  useEffect(() => {
    if (!user || !profileLoaded) return;
    const timer = window.setTimeout(() => {
      void saveAudioPreferences(audioSettings);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [audioSettings, profileLoaded, saveAudioPreferences, user]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(audioSettings));
    } catch {
      // Ignore
    }
  }, [audioSettings]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleClearInitialRoomCode = useCallback(() => {
    setInitialRoomCode(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    } catch {
      // Ignore
    }
  }, []);

  const userFirstName =
    user?.displayName?.trim().split(/\s+/)[0] ||
    user?.email?.split('@')[0] ||
    'Akun';

  const currentMeta = TAB_META[activeTab];

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen text-[var(--ink-primary)] transition-colors duration-200">
        {/* Top Instrument Header */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/88 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
            {/* Zone 1: Custom Morse Signal Wordmark */}
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('penerjemah');
              }}
              className="group flex shrink-0 items-center gap-2.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
            >
              <span
                className="flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-2 transition-colors group-hover:border-[var(--accent)]"
                aria-hidden="true"
              >
                <span className="h-2 w-2 rounded-full bg-[var(--ink-primary)] transition-transform duration-200 group-hover:scale-110" />
                <span className="h-2 w-4 rounded-full bg-[var(--accent)] transition-transform duration-200 group-hover:scale-x-110" />
              </span>
              <span className="text-[16px] font-bold tracking-tight text-[var(--ink-primary)]">
                Studio Morse
              </span>
            </a>

            {/* Zone 2: Spring-sliding Navigation Rail */}
            <nav
              className="hidden items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)]/75 p-1 md:flex"
              aria-label="Navigasi utama"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative rounded-lg px-3.5 py-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                      isActive
                        ? 'font-semibold text-[var(--ink-primary)]'
                        : 'font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="desktop-nav-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Account & Theme Switch */}
            <div className="flex shrink-0 items-center gap-2">
              {!authLoading &&
                (user ? (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => void signOutAccount()}
                    title={`Masuk sebagai ${user.email || userFirstName} — klik untuk keluar`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    <span className="max-w-[96px] truncate">{userFirstName}</span>
                    <LogOut className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                  </motion.button>
                ) : (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Masuk</span>
                  </motion.button>
                ))}

              <motion.button
                whileTap={{ scale: 0.92 }}
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={theme}
                    initial={{ rotate: -45, opacity: 0, scale: 0.7 }}
                    animate={{ rotate: 0, opacity: 1, scale: 1 }}
                    exit={{ rotate: 45, opacity: 0, scale: 0.7 }}
                    transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                    className="flex items-center"
                  >
                    {theme === 'dark' ? (
                      <Sun className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                    ) : (
                      <Moon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </motion.span>
                </AnimatePresence>
                <span className="hidden lg:inline">
                  {theme === 'dark' ? 'Terang' : 'Gelap'}
                </span>
              </motion.button>
            </div>
          </div>
        </header>

        {/* Main Content Container */}
        <main id="top" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
          <AnimatePresence>
            {authError && (
              <motion.div
                initial={{ opacity: 0, y: -8, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -8, height: 0 }}
                transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                className="mb-6 flex items-center justify-between gap-3 overflow-hidden rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-xs font-medium text-[var(--status-err-text)]"
              >
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="shrink-0 font-semibold underline hover:opacity-80"
                >
                  Tutup
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Compact Single-Row Mobile Segmented Tabs (< md) */}
          <nav
            className="no-scrollbar mb-6 flex items-center gap-1 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)]/85 p-1 md:hidden"
            aria-label="Navigasi seluler"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative min-h-[38px] shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Editorial Masthead Band */}
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                className="max-w-2xl"
              >
                <div className="mb-2 inline-flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.14em] text-[var(--accent)] uppercase">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                  <span>{currentMeta.code}</span>
                </div>
                <h1 className="text-[1.75rem] leading-[1.12] font-bold tracking-[-0.025em] text-balance text-[var(--ink-primary)] sm:text-[2.35rem]">
                  {currentMeta.title}
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-[15px]">
                  {currentMeta.desc}
                </p>
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3.5 py-2 font-mono text-[11px] font-medium text-[var(--ink-secondary)] tabular-nums">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--signal-dah)] opacity-45 animate-signal-ring" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--signal-dah)]" />
              </span>
              <span>ITU-R M.1677</span>
              <span className="text-[var(--border-strong)]">/</span>
              <span className="font-semibold text-[var(--ink-primary)]">{audioSettings.wpm} WPM</span>
              <span className="text-[var(--border-strong)]">/</span>
              <span>{audioSettings.frequency} Hz</span>
            </div>
          </div>

          {/* Animated Active View Switcher */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
            >
              {activeTab === 'penerjemah' && (
                <TranslatorView
                  audioSettings={audioSettings}
                  onAudioSettingsChange={setAudioSettings}
                />
              )}
              {activeTab === 'bebas' && (
                <FreeModeView
                  audioSettings={audioSettings}
                  onAudioSettingsChange={setAudioSettings}
                />
              )}
              {activeTab === 'belajar' && <LearningModeView audioSettings={audioSettings} />}
              {activeTab === 'panduan' && <VisualGuideView audioSettings={audioSettings} />}
              {activeTab === 'multiplayer' && (
                <MultiplayerView
                  audioSettings={audioSettings}
                  initialRoomCode={initialRoomCode}
                  onClearInitialRoomCode={handleClearInitialRoomCode}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="mt-16 border-t border-[var(--border-hairline)] py-7">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 font-mono text-[11px] text-[var(--ink-muted)] sm:px-6">
            <span>STUDIO MORSE // STANDAR INTERNASIONAL ITU-R M.1677</span>
            <span>SINTESIS AUDIO WEB · MULTIPLAYER 1V1</span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
