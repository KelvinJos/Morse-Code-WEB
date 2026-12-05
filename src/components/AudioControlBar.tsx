import React from 'react';
import { AudioSettings } from '../utils/morseAudio';
import { getUnitDurationMs } from '../data/morseData';

interface AudioControlBarProps {
  settings: AudioSettings;
  onChange: (next: AudioSettings) => void;
  compact?: boolean;
}

export const AudioControlBar: React.FC<AudioControlBarProps> = ({
  settings,
  onChange,
  compact = false,
}) => {
  const unitMs = getUnitDurationMs(settings.wpm);

  return (
    <section
      aria-label="Kalibrasi audio dan kecepatan"
      className="border border-[var(--border-hairline)] bg-[var(--bg-panel)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3">
        <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
          Kalibrasi Audio &amp; Kecepatan
        </h3>
        <span className="font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
          1 Dit = {unitMs} ms · 1 Dah = {unitMs * 3} ms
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
        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-wpm"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Kecepatan Ketuk
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-xl font-semibold text-[var(--ink-primary)]">
                {settings.wpm}
              </span>
              <span className="ml-1 text-xs text-[var(--ink-muted)]">WPM</span>
            </div>
          </div>
          <div className="mt-3">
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
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>5 WPM</span>
            <span>30 WPM</span>
          </div>
        </div>

        {/* Frequency Control */}
        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-freq"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Frekuensi Nada
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-xl font-semibold text-[var(--ink-primary)]">
                {settings.frequency}
              </span>
              <span className="ml-1 text-xs text-[var(--ink-muted)]">Hz</span>
            </div>
          </div>
          <div className="mt-3">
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
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>400 Hz</span>
            <span>900 Hz</span>
          </div>
        </div>

        {/* Volume Control */}
        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="audio-vol"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Volume Sinyal
            </label>
            <div className="font-mono tabular-nums">
              <span className="text-xl font-semibold text-[var(--ink-primary)]">
                {Math.round(settings.volume * 100)}
              </span>
              <span className="ml-0.5 text-xs text-[var(--ink-muted)]">%</span>
            </div>
          </div>
          <div className="mt-3">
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
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>10%</span>
            <span>100%</span>
          </div>
        </div>
      </div>
    </section>
  );
};
