import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Volume2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Award,
  Headphones,
  Eye,
  Radio,
  ArrowRight,
  HelpCircle,
} from 'lucide-react';
import {
  ENTRY_BY_CHAR,
  LEARNING_STAGES,
  MorseEntry,
  MorseSymbol,
  parseTextToMorseTokens,
} from '../data/morseData';
import { AudioSettings, playQuickMorseString } from '../utils/morseAudio';
import { useAuth } from '../contexts/AuthContext';
import { TelegraphKeyPad } from './TelegraphKeyPad';

interface LearningModeViewProps {
  audioSettings: AudioSettings;
}

type LearnActivity = 'materi' | 'kuis-audio' | 'kuis-visual' | 'kuis-ketuk';

interface StageProgress {
  bestScore: number;
  completed: boolean;
  tapMastered: number;
}

type ProgressMap = Record<number, StageProgress>;

const PROGRESS_STORAGE_KEY = 'studio-morse-learning-progress';
const QUIZ_LENGTH = 8;

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildQuizQuestion(poolChars: string[], previousChar?: string) {
  const candidates =
    poolChars.length > 1 && previousChar
      ? poolChars.filter((c) => c !== previousChar)
      : poolChars;
  const targetChar = candidates[Math.floor(Math.random() * candidates.length)];
  const distractors = shuffleArray(poolChars.filter((c) => c !== targetChar)).slice(0, 3);
  const options = shuffleArray([targetChar, ...distractors]);
  return { targetChar, options };
}

export const LearningModeView: React.FC<LearningModeViewProps> = ({ audioSettings }) => {
  const { user, remoteProgress, saveStageProgress } = useAuth();
  const [selectedStageId, setSelectedStageId] = useState<1 | 2 | 3>(1);
  const [activity, setActivity] = useState<LearnActivity>('materi');
  const [activeCardChar, setActiveCardChar] = useState<string | null>(null);

  const [progress, setProgress] = useState<ProgressMap>(() => {
    try {
      const saved = localStorage.getItem(PROGRESS_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as ProgressMap) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Ignore
    }
  }, [progress]);

  const mergedProgress = useMemo(() => {
    if (!user) return progress;
    const next: ProgressMap = { ...progress };
    for (const [idStr, remote] of Object.entries(remoteProgress)) {
      const id = Number(idStr);
      const local = next[id];
      next[id] = {
        bestScore: Math.max(local?.bestScore ?? 0, remote.bestScore),
        completed: Boolean(local?.completed) || remote.completed,
        tapMastered: Math.max(local?.tapMastered ?? 0, remote.tapMastered),
      };
    }
    return next;
  }, [progress, remoteProgress, user]);

  const stage = useMemo(
    () => LEARNING_STAGES.find((s) => s.id === selectedStageId) ?? LEARNING_STAGES[0],
    [selectedStageId],
  );

  const quizPool = useMemo(() => stage.chars, [stage.chars]);

  const stageEntries: MorseEntry[] = useMemo(
    () => stage.chars.map((ch) => ENTRY_BY_CHAR[ch]).filter(Boolean),
    [stage.chars],
  );

  const [quizIndex, setQuizIndex] = useState(0);
  const [quizCorrectCount, setQuizCorrectCount] = useState(0);
  const [quizQuestion, setQuizQuestion] = useState(() => buildQuizQuestion(stage.chars));
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [quizFinished, setQuizFinished] = useState(false);

  const [tapTargetChar, setTapTargetChar] = useState<string>(() => stage.chars[0]);
  const [tapBuffer, setTapBuffer] = useState('');
  const [tapResult, setTapResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [tapHintVisible, setTapHintVisible] = useState(true);
  const [tapStreak, setTapStreak] = useState(0);

  const playCharSound = useCallback(
    (char: string) => {
      const parsed = parseTextToMorseTokens(char);
      setActiveCardChar(char);
      playQuickMorseString(parsed.tokens, audioSettings);
      window.setTimeout(() => {
        setActiveCardChar((curr) => (curr === char ? null : curr));
      }, 650);
    },
    [audioSettings],
  );

  const resetQuizForStage = useCallback(
    (chars: string[], mode: LearnActivity) => {
      const first = buildQuizQuestion(chars);
      setQuizIndex(0);
      setQuizCorrectCount(0);
      setQuizQuestion(first);
      setSelectedOption(null);
      setQuizFinished(false);

      setTapTargetChar(chars[0]);
      setTapBuffer('');
      setTapResult('idle');

      if (mode === 'kuis-audio') {
        const parsed = parseTextToMorseTokens(first.targetChar);
        playQuickMorseString(parsed.tokens, audioSettings);
      }
    },
    [audioSettings],
  );

  const handleStageSelect = (id: 1 | 2 | 3) => {
    setSelectedStageId(id);
    const nextStage = LEARNING_STAGES.find((s) => s.id === id) ?? LEARNING_STAGES[0];
    resetQuizForStage(nextStage.chars, activity);
  };

  const handleActivityChange = (next: LearnActivity) => {
    setActivity(next);
    if (next === 'kuis-audio' || next === 'kuis-visual' || next === 'kuis-ketuk') {
      resetQuizForStage(quizPool, next);
    }
  };

  const handleAnswerOption = (option: string) => {
    if (selectedOption !== null) return;
    setSelectedOption(option);
    const isCorrect = option === quizQuestion.targetChar;
    const nextCorrect = isCorrect ? quizCorrectCount + 1 : quizCorrectCount;
    if (isCorrect) {
      setQuizCorrectCount(nextCorrect);
    }
    playCharSound(quizQuestion.targetChar);

    if (quizIndex + 1 >= QUIZ_LENGTH) {
      const pct = Math.round((nextCorrect / QUIZ_LENGTH) * 100);
      setProgress((prev) => {
        const existing = prev[selectedStageId] ?? {
          bestScore: 0,
          completed: false,
          tapMastered: 0,
        };
        return {
          ...prev,
          [selectedStageId]: {
            ...existing,
            bestScore: Math.max(existing.bestScore, pct),
            completed: existing.completed || pct >= 75,
          },
        };
      });
      if (user) {
        void saveStageProgress(selectedStageId, { quizScorePct: pct });
      }
    }
  };

  const handleNextQuizQuestion = () => {
    if (quizIndex + 1 >= QUIZ_LENGTH) {
      setQuizFinished(true);
      return;
    }
    const nextQ = buildQuizQuestion(quizPool, quizQuestion.targetChar);
    setQuizIndex((i) => i + 1);
    setQuizQuestion(nextQ);
    setSelectedOption(null);
    if (activity === 'kuis-audio') {
      const parsed = parseTextToMorseTokens(nextQ.targetChar);
      playQuickMorseString(parsed.tokens, audioSettings);
    }
  };

  const evaluateTapBuffer = useCallback(
    (codeToEvaluate: string) => {
      if (!codeToEvaluate) return;
      const expected = ENTRY_BY_CHAR[tapTargetChar]?.code ?? '';
      if (codeToEvaluate === expected) {
        setTapResult('correct');
        setTapStreak((s) => s + 1);
        setProgress((prev) => {
          const existing = prev[selectedStageId] ?? {
            bestScore: 0,
            completed: false,
            tapMastered: 0,
          };
          return {
            ...prev,
            [selectedStageId]: {
              ...existing,
              tapMastered: existing.tapMastered + 1,
            },
          };
        });
        if (user) {
          void saveStageProgress(selectedStageId, { tapIncrement: 1 });
        }
      } else {
        setTapResult('wrong');
        setTapStreak(0);
      }
    },
    [saveStageProgress, selectedStageId, tapTargetChar, user],
  );

  const handleTapSymbol = useCallback(
    (sym: MorseSymbol) => {
      if (tapResult !== 'idle') {
        setTapResult('idle');
        setTapBuffer(sym);
        return;
      }
      setTapBuffer((prev) => prev + sym);
    },
    [tapResult],
  );

  const handleTapCommit = useCallback(() => {
    if (tapBuffer && tapResult === 'idle') {
      evaluateTapBuffer(tapBuffer);
    }
  }, [evaluateTapBuffer, tapBuffer, tapResult]);

  const handleNextTapChallenge = () => {
    const candidates = quizPool.filter((c) => c !== tapTargetChar);
    const nextChar =
      candidates[Math.floor(Math.random() * candidates.length)] ?? quizPool[0];
    setTapTargetChar(nextChar);
    setTapBuffer('');
    setTapResult('idle');
  };

  const targetEntry = ENTRY_BY_CHAR[quizQuestion.targetChar];
  const tapTargetEntry = ENTRY_BY_CHAR[tapTargetChar];

  return (
    <div className="space-y-8">
      {/* Stage Selector Cards */}
      <section
        aria-label="Pilih tahap belajar"
        className="grid grid-cols-1 gap-3 md:grid-cols-3"
      >
        {LEARNING_STAGES.map((item) => {
          const isSelected = item.id === selectedStageId;
          const stProgress = mergedProgress[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleStageSelect(item.id)}
              className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--bg-panel)] shadow-sm ring-1 ring-[var(--accent)]/25'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-panel)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-panel)]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-mono font-semibold ${
                      isSelected ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    0{item.id} · Tahap {item.id}
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      stProgress?.completed
                        ? 'font-semibold text-[var(--status-ok-text)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {stProgress?.completed
                      ? `Lulus · ${stProgress.bestScore}%`
                      : stProgress?.bestScore
                        ? `Terbaik ${stProgress.bestScore}%`
                        : 'Belum diuji'}
                  </span>
                </div>
                <h2 className="mt-2.5 text-base font-semibold text-[var(--ink-primary)]">
                  {item.title.replace(/^Tahap \d+:\s*/, '')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {item.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Stage Header & Activity Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-lg font-semibold text-[var(--ink-primary)]">{stage.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {stage.description}
          </p>
        </div>

        <div
          className="no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1"
          role="tablist"
          aria-label="Aktivitas belajar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activity === 'materi'}
            onClick={() => handleActivityChange('materi')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              activity === 'materi'
                ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Materi &amp; Suara</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activity === 'kuis-visual'}
            onClick={() => handleActivityChange('kuis-visual')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              activity === 'kuis-visual'
                ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kuis Simbol</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activity === 'kuis-audio'}
            onClick={() => handleActivityChange('kuis-audio')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              activity === 'kuis-audio'
                ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kuis Audio</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activity === 'kuis-ketuk'}
            onClick={() => handleActivityChange('kuis-ketuk')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              activity === 'kuis-ketuk'
                ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kuis Ketuk</span>
          </button>
        </div>
      </div>

      {/* Activity 1: Character Sheet + Practice Words */}
      {activity === 'materi' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {stageEntries.map((entry) => {
              const isPlayingCard = activeCardChar === entry.char;
              return (
                <button
                  key={entry.char}
                  type="button"
                  onClick={() => playCharSound(entry.char)}
                  className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    isPlayingCard
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-sm'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-sm'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-2xl font-bold text-[var(--ink-primary)]">
                      {entry.char}
                    </span>
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                        isPlayingCard
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)] group-hover:text-[var(--accent)]'
                      }`}
                    >
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="my-3.5 flex min-h-[14px] flex-wrap items-center gap-1.5">
                    {entry.code.split('').map((sym, idx) =>
                      sym === '.' ? (
                        <span
                          key={idx}
                          className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-dit)]"
                        />
                      ) : (
                        <span
                          key={idx}
                          className="inline-block h-2.5 w-6 rounded-full bg-[var(--signal-dah)]"
                        />
                      ),
                    )}
                  </div>

                  <div>
                    <div className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
                      {entry.code} · {entry.phonetic}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                      {entry.tip}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <section className="fresh-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div>
                <h4 className="text-base font-semibold text-[var(--ink-primary)]">
                  Latihan Kata Tahap {stage.id}
                </h4>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Klik kata mana saja untuk mendengar gabungan ritme antar-huruf.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleActivityChange('kuis-audio')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)]"
              >
                <span>Lanjut ke Kuis Audio</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {stage.practiceWords.map((word) => {
                const parsed = parseTextToMorseTokens(word);
                return (
                  <button
                    key={word}
                    type="button"
                    onClick={() => playQuickMorseString(parsed.tokens, audioSettings)}
                    className="flex flex-col items-start rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50"
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                      <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      {word}
                    </span>
                    <span className="mt-1 font-mono text-xs text-[var(--ink-muted)]">
                      {parsed.morseString}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Activity 2 & 3: Visual & Audio Quiz */}
      {(activity === 'kuis-visual' || activity === 'kuis-audio') && (
        <section className="fresh-panel mx-auto max-w-2xl overflow-hidden">
          {quizFinished ? (
            <div className="p-8 text-center sm:p-10">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Award className="h-7 w-7" aria-hidden="true" />
              </div>
              <h4 className="mt-4 text-xl font-bold text-[var(--ink-primary)]">
                Latihan Tahap {stage.id} Selesai
              </h4>
              <p className="mt-1.5 font-mono text-sm text-[var(--ink-secondary)] tabular-nums">
                Skor Anda: {quizCorrectCount} / {QUIZ_LENGTH} benar (
                {Math.round((quizCorrectCount / QUIZ_LENGTH) * 100)}%)
              </p>

              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => resetQuizForStage(quizPool, activity)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Ulangi Kuis</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleActivityChange('kuis-ketuk')}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <Radio className="h-4 w-4" aria-hidden="true" />
                  <span>Coba Kuis Ketuk</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-5 sm:p-6">
              <div className="flex items-center justify-between font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                <span>
                  {activity === 'kuis-audio' ? 'Kuis Audio' : 'Kuis Simbol'} · Soal{' '}
                  {quizIndex + 1} / {QUIZ_LENGTH}
                </span>
                <span className="font-semibold text-[var(--ink-primary)]">
                  Benar: {quizCorrectCount}
                </span>
              </div>

              <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-10 text-center">
                {activity === 'kuis-audio' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => playCharSound(quizQuestion.targetChar)}
                      className="inline-flex min-h-[50px] items-center gap-2.5 rounded-xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--accent-ink)] shadow-sm transition-colors hover:bg-[var(--accent-hover)]"
                    >
                      <Volume2 className="h-5 w-5" aria-hidden="true" />
                      <span>Putar Suara Kode Morse</span>
                    </button>
                    <p className="mt-3 text-xs text-[var(--ink-secondary)]">
                      Dengarkan ritme Dit dan Dah lalu pilih karakter yang tepat.
                    </p>
                  </>
                ) : (
                  <>
                    <div
                      className="flex items-center gap-2.5"
                      aria-label={`Kode ${targetEntry?.code}`}
                    >
                      {targetEntry?.code.split('').map((sym, idx) =>
                        sym === '.' ? (
                          <span
                            key={idx}
                            className="inline-block h-4 w-4 rounded-full bg-[var(--signal-dit)]"
                          />
                        ) : (
                          <span
                            key={idx}
                            className="inline-block h-4 w-11 rounded-full bg-[var(--signal-dah)]"
                          />
                        ),
                      )}
                    </div>
                    <div className="mt-4 font-mono text-2xl font-bold tracking-widest text-[var(--ink-primary)]">
                      {targetEntry?.code}
                    </div>
                    <button
                      type="button"
                      onClick={() => playCharSound(quizQuestion.targetChar)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] shadow-xs transition-colors hover:bg-[var(--accent-soft)]"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Dengar bunyinya</span>
                    </button>
                  </>
                )}
              </div>

              {/* 4 Choice Tiles */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {quizQuestion.options.map((opt) => {
                  const isChosen = selectedOption === opt;
                  const isAnswer = opt === quizQuestion.targetChar;
                  let btnStyle =
                    'border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--ink-primary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50';

                  if (selectedOption !== null) {
                    if (isAnswer) {
                      btnStyle =
                        'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]';
                    } else if (isChosen) {
                      btnStyle =
                        'border-[var(--status-err-border)] bg-[var(--status-err-bg)] text-[var(--status-err-text)]';
                    } else {
                      btnStyle =
                        'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-muted)] opacity-55';
                    }
                  }

                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleAnswerOption(opt)}
                      disabled={selectedOption !== null}
                      className={`flex min-h-[68px] items-center justify-center rounded-xl border text-2xl font-bold transition-all ${btnStyle}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div
                  className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                    selectedOption === quizQuestion.targetChar
                      ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)]'
                      : 'border-[var(--status-err-border)] bg-[var(--status-err-bg)]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm">
                    {selectedOption === quizQuestion.targetChar ? (
                      <>
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[var(--status-ok-text)]"
                          aria-hidden="true"
                        />
                        <span className="font-medium text-[var(--status-ok-text)]">
                          Benar · {quizQuestion.targetChar} ={' '}
                          <span className="font-mono font-bold">{targetEntry?.code}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle
                          className="h-4 w-4 shrink-0 text-[var(--status-err-text)]"
                          aria-hidden="true"
                        />
                        <span className="font-medium text-[var(--status-err-text)]">
                          Salah · Jawaban benar {quizQuestion.targetChar} (
                          <span className="font-mono font-bold">{targetEntry?.code}</span>)
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleNextQuizQuestion}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                  >
                    <span>{quizIndex + 1 >= QUIZ_LENGTH ? 'Lihat Hasil' : 'Soal Berikutnya'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Activity 4: Tap Quiz */}
      {activity === 'kuis-ketuk' && (
        <section className="fresh-panel mx-auto max-w-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h4 className="text-base font-semibold text-[var(--ink-primary)]">
                Tantangan Ketuk Telegraf
              </h4>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                Ketuk kode titik dan garis sesuai karakter target di bawah.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                Beruntun: <strong className="text-[var(--ink-primary)]">{tapStreak}</strong>
              </span>
              <button
                type="button"
                onClick={() => setTapHintVisible((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tapHintVisible ? 'Sembunyikan Petunjuk' : 'Tampilkan Petunjuk'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-8 text-center">
            <span className="text-xs font-medium text-[var(--ink-secondary)]">Karakter Target</span>
            <div className="mt-1 text-5xl font-bold text-[var(--ink-primary)]">
              {tapTargetChar}
            </div>
            {tapHintVisible && tapTargetEntry && (
              <div className="mt-2 font-mono text-sm font-semibold text-[var(--accent)]">
                {tapTargetEntry.code} ({tapTargetEntry.phonetic})
              </div>
            )}
            <button
              type="button"
              onClick={() => playCharSound(tapTargetChar)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--accent)]"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dengar contoh suara</span>
            </button>
          </div>

          {tapResult !== 'idle' && (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                tapResult === 'correct'
                  ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]'
                  : 'border-[var(--status-err-border)] bg-[var(--status-err-bg)] text-[var(--status-err-text)]'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-medium">
                {tapResult === 'correct' ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Tepat! Ketukan Anda ({tapBuffer}) cocok untuk {tapTargetChar}.
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Ketukan <span className="font-mono font-bold">{tapBuffer}</span> belum cocok
                      (seharusnya{' '}
                      <span className="font-mono font-bold">{tapTargetEntry?.code}</span>).
                    </span>
                  </>
                )}
              </div>

              {tapResult === 'correct' ? (
                <button
                  type="button"
                  onClick={handleNextTapChallenge}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                >
                  <span>Huruf Berikutnya</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTapBuffer('');
                    setTapResult('idle');
                  }}
                  className="rounded-xl border border-[var(--status-err-border)] bg-[var(--bg-panel)] px-3.5 py-1.5 text-xs font-semibold text-[var(--status-err-text)]"
                >
                  Ulangi Huruf Ini
                </button>
              )}
            </div>
          )}

          <div className="mt-5">
            <TelegraphKeyPad
              compact
              audioSettings={audioSettings}
              autoCommit={true}
              currentBuffer={tapBuffer}
              onAppendSymbol={handleTapSymbol}
              onCommitChar={handleTapCommit}
              onWordSpace={() => {}}
              onBackspace={() => {
                setTapResult('idle');
                setTapBuffer((prev) => prev.slice(0, -1));
              }}
            />

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={handleNextTapChallenge}
                className="text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--accent)]"
              >
                Lewati huruf ini →
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
