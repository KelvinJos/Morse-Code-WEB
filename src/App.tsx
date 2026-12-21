import { useCallback, useEffect, useRef, useState } from 'react';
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

  return (
    <div className="min-h-screen text-[var(--ink-primary)] transition-colors duration-150">
      {/* Top Bar Contract: 1-row frosted header, 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('penerjemah');
            }}
            className="text-[17px] font-bold tracking-tight whitespace-nowrap shrink-0 text-[var(--ink-primary)] transition-colors hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
          >
            Studio Morse
          </a>

          {/* Zone 2: 5 clean single-line text nav links */}
          <nav className="hidden items-center gap-7 md:flex" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    isActive
                      ? 'font-semibold text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute right-0 bottom-0 left-0 h-[2.5px] rounded-t-full bg-[var(--accent)]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Account & Theme controls */}
          <div className="flex shrink-0 items-center gap-2">
            {!authLoading &&
              (user ? (
                <button
                  type="button"
                  onClick={() => void signOutAccount()}
                  title={`Masuk sebagai ${user.email || userFirstName} — klik untuk keluar`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <span className="max-w-[96px] truncate">{userFirstName}</span>
                  <LogOut className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Masuk</span>
                </button>
              ))}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">
                {theme === 'dark' ? 'Terang' : 'Gelap'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main id="top" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9">
        {authError && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-4 py-3 text-xs font-medium text-[var(--status-err-text)]">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="shrink-0 font-semibold underline hover:opacity-80"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Compact Single-Row Mobile Segmented Tabs (< md) */}
        <nav
          className="no-scrollbar mb-6 flex items-center gap-1 overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)]/80 p-1.5 md:hidden"
          aria-label="Navigasi seluler"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[40px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-all duration-150 ${
                  isActive
                    ? 'bg-[var(--bg-panel)] text-[var(--accent)] shadow-sm'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Fresh Airy Page Title Band */}
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 pb-2">
          <div className="max-w-2xl">
            <h1 className="text-[1.65rem] leading-tight font-bold tracking-tight text-balance text-[var(--ink-primary)] sm:text-[2.15rem]">
              {activeTab === 'penerjemah' && 'Penerjemah & Penulis Kode Morse'}
              {activeTab === 'bebas' && 'Studio Ketuk Telegraf Mode Bebas'}
              {activeTab === 'belajar' && 'Belajar Kode Morse Bertahap & Kuis'}
              {activeTab === 'panduan' && 'Panduan Visual & Kamus Morse'}
              {activeTab === 'multiplayer' && 'Multiplayer Online 1v1'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-[15px]">
              {activeTab === 'penerjemah' &&
                'Terjemahkan teks dan kode Morse dua arah secara instan dengan visualisasi ritme dan pemutar suara.'}
              {activeTab === 'bebas' &&
                'Instrumen ketuk bebas dengan deteksi durasi otomatis untuk melatih presisi titik dan garis.'}
              {activeTab === 'belajar' &&
                'Kurikulum terstruktur dari huruf inti hingga angka dengan kuis simbol, kuis audio, dan kuis ketuk.'}
              {activeTab === 'panduan' &&
                'Aturan jeda waktu 1-3-7 unit, penelusuran Pohon Dikotomi, dan kamus audio standar internasional.'}
              {activeTab === 'multiplayer' &&
                'Hubungkan dua perangkat lewat ID Room untuk obrolan telegraf langsung dan duel adu cepat 5 ronde.'}
            </p>
          </div>
          <div className="font-mono text-xs font-medium text-[var(--ink-muted)] tabular-nums">
            ITU-R M.1677 · {audioSettings.wpm} WPM · {audioSettings.frequency} Hz
          </div>
        </div>

        {/* Active View */}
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
      </main>

      <footer className="mt-16 border-t border-[var(--border-hairline)] py-7">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-[var(--ink-muted)] sm:px-6">
          <span>Studio Morse · Standar Internasional ITU-R M.1677</span>
          <span>Sintesis Audio Web · Multiplayer 1v1</span>
        </div>
      </footer>
    </div>
  );
}
