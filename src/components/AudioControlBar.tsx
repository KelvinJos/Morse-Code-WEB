import React from 'react';
import { AudioSettings } from '../utils/morseAudio';
import { getUnitDurationMs } from '../data/morseData';

interface AudioControlBarProps {
  settings: AudioSettings;
  onChange: (next: AudioSettings) => void;
  compact?: boolean;
}

const TickScale: React.FC<{ count?: number }> = ({ count = 9 }) => (
  <div className="mt-2 flex items-center justify-between px-0.5" aria-hidden="true">
    {Array.from({ length: count }).map((_, idx) => (
      <span
        key={idx}
        className={`w-[1px] bg-[var(--border-strong)]/60 ${
          idx === 0 || idx === count - 1 || idx === Math.floor(count / 2) ? 'h-2.5' : 'h-1.5'
        }`}
      />
    ))}
  </div>
);

export const AudioControlBar: React.FC<AudioControlBarProps> = ({
  settings,
  onChange,
  compact = false,
}) => {
  const unitMs = getUnitDurationMs(settings.wpm);

  return (
    <section
      aria-label="Kalibrasi audio dan kecepatan"
      className="fresh-panel overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)]/45 px-6 py-3.5">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-primary)]" aria-hidden="true" />
          <h3 className="font-mono text-[11px] font-semibold tracking-[0.12em] text-[var(--ink-primary)] uppercase">
            Kalibrasi Audio &amp; Kecepatan
          </h3>
        </div>
        <span className="font-mono text-[11px] font-medium text-[var(--ink-secondary)] tabular-nums">
          DIT {unitMs} ms · DAH {unitMs * 3} ms
        </span>
      </div>

      <div
        className={`grid divide-y divide-[var(--border-hairline)] ${
          compact
            ? 'grid-cols-1'
            : 'grid-cols-1 sm:grid-cols-3 sm:divide-x sm:divide-y-0'
        }`}
      >
        {/* WPM Control */}
        <div className="p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-wpm"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Kecepatan Ketuk
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
                {settings.wpm}
              </span>
              <span className="ml-1 text-[11px] font-medium text-[var(--ink-muted)]">WPM</span>
            </div>
          </div>
          <div className="mt-4">
            <input
              id="audio-wpm"
              type="range"
              min={5}
              max={30}
              step={1}
              value={settings.wpm}
              onChange={(e) => onChange({ ...settings, wpm: Number(e.target.value) })}
              className="instrument-slider"
            />
            <TickScale count={11} />
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>5 WPM</span>
            <span>30 WPM</span>
          </div>
        </div>

        {/* Frequency Control */}
        <div className="p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-freq"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Frekuensi Nada
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
                {settings.frequency}
              </span>
              <span className="ml-1 text-[11px] font-medium text-[var(--ink-muted)]">Hz</span>
            </div>
          </div>
          <div className="mt-4">
            <input
              id="audio-freq"
              type="range"
              min={400}
              max={900}
              step={25}
              value={settings.frequency}
              onChange={(e) => onChange({ ...settings, frequency: Number(e.target.value) })}
              className="instrument-slider"
            />
            <TickScale count={11} />
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>400 Hz</span>
            <span>900 Hz</span>
          </div>
        </div>

        {/* Volume Control */}
        <div className="p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-vol"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Volume Sinyal
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
                {Math.round(settings.volume * 100)}
              </span>
              <span className="ml-0.5 text-[11px] font-medium text-[var(--ink-muted)]">%</span>
            </div>
          </div>
          <div className="mt-4">
            <input
              id="audio-vol"
              type="range"
              min={10}
              max={100}
              step={5}
              value={Math.round(settings.volume * 100)}
              onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) / 100 })}
              className="instrument-slider"
            />
            <TickScale count={11} />
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>10%</span>
            <span>100%</span>
          </div>
        </div>
      </div>
    </section>
  );
};
