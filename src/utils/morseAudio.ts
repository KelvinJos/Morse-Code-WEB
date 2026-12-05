import { getUnitDurationMs, TextMorseToken } from '../data/morseData';

export interface AudioSettings {
  wpm: number;
  frequency: number;
  volume: number;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused';

export interface PlaybackCursor {
  tokenIndex: number;
  symbolIndex: number;
  isSignalOn: boolean;
}

class MorseAudioEngine {
  private ctx: AudioContext | null = null;
  private liveOsc: OscillatorNode | null = null;
  private liveGain: GainNode | null = null;
  private remoteOsc: OscillatorNode | null = null;
  private remoteGain: GainNode | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public startLiveTone(frequency: number, volume: number): void {
    const ctx = this.ensureContext();
    this.stopLiveToneImmediate();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, now);

    const targetGain = Math.max(0.01, Math.min(0.6, volume * 0.45));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + 0.006);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);

    this.liveOsc = osc;
    this.liveGain = gain;
  }

  public stopLiveTone(): void {
    if (!this.ctx || !this.liveOsc || !this.liveGain) return;
    const now = this.ctx.currentTime;
    const osc = this.liveOsc;
    const gain = this.liveGain;

    this.liveOsc = null;
    this.liveGain = null;

    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.01);
      osc.stop(now + 0.015);
    } catch {
      // Ignore already stopped oscillator
    }
  }

  private stopLiveToneImmediate(): void {
    if (this.liveOsc) {
      try {
        this.liveOsc.stop();
        this.liveOsc.disconnect();
      } catch {
        // Ignore
      }
      this.liveOsc = null;
    }
    if (this.liveGain) {
      try {
        this.liveGain.disconnect();
      } catch {
        // Ignore
      }
      this.liveGain = null;
    }
  }

  public startRemoteTone(frequency: number, volume: number): void {
    const ctx = this.ensureContext();
    this.stopRemoteToneImmediate();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(frequency, now);

    const targetGain = Math.max(0.01, Math.min(0.5, volume * 0.35));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + 0.006);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);

    this.remoteOsc = osc;
    this.remoteGain = gain;
  }

  public stopRemoteTone(): void {
    if (!this.ctx || !this.remoteOsc || !this.remoteGain) return;
    const now = this.ctx.currentTime;
    const osc = this.remoteOsc;
    const gain = this.remoteGain;

    this.remoteOsc = null;
    this.remoteGain = null;

    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.01);
      osc.stop(now + 0.015);
    } catch {
      // Ignore already stopped oscillator
    }
  }

  private stopRemoteToneImmediate(): void {
    if (this.remoteOsc) {
      try {
        this.remoteOsc.stop();
        this.remoteOsc.disconnect();
      } catch {
        // Ignore
      }
      this.remoteOsc = null;
    }
    if (this.remoteGain) {
      try {
        this.remoteGain.disconnect();
      } catch {
        // Ignore
      }
      this.remoteGain = null;
    }
  }

  public playTonePulse(durationMs: number, frequency: number, volume: number): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const durSec = Math.max(0.02, durationMs / 1000);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, now);

    const peak = Math.max(0.01, Math.min(0.6, volume * 0.45));
    const ramp = Math.min(0.006, durSec / 4);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + ramp);
    gain.gain.setValueAtTime(peak, now + Math.max(ramp, durSec - ramp));
    gain.gain.linearRampToValueAtTime(0.0001, now + durSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durSec + 0.01);
  }
}

export const morseAudio = new MorseAudioEngine();

export interface SequenceRunnerCallbacks {
  onCursor: (cursor: PlaybackCursor | null) => void;
  onStatus: (status: PlaybackStatus) => void;
}

export class MorseSequencePlayer {
  private tokens: TextMorseToken[] = [];
  private settings: AudioSettings = { wpm: 15, frequency: 650, volume: 0.75 };
  private callbacks: SequenceRunnerCallbacks;
  private status: PlaybackStatus = 'idle';
  private timerId: number | null = null;
  private tokenIndex = 0;
  private symbolIndex = 0;
  private sessionToken = 0;

  constructor(callbacks: SequenceRunnerCallbacks) {
    this.callbacks = callbacks;
  }

  public updateSettings(settings: AudioSettings): void {
    this.settings = settings;
  }

  public play(tokens: TextMorseToken[], settings: AudioSettings): void {
    const playable = tokens.filter((t) => t.supported && (t.isWordSpace || t.code.length > 0));
    if (playable.length === 0) return;

    this.clearTimer();
    this.sessionToken += 1;
    this.tokens = tokens;
    this.settings = settings;
    this.tokenIndex = 0;
    this.symbolIndex = 0;
    this.setStatus('playing');
    this.stepNext(this.sessionToken);
  }

  public pause(): void {
    if (this.status !== 'playing') return;
    this.clearTimer();
    this.sessionToken += 1;
    this.setStatus('paused');
    this.callbacks.onCursor(
      this.tokenIndex < this.tokens.length
        ? { tokenIndex: this.tokenIndex, symbolIndex: this.symbolIndex, isSignalOn: false }
        : null,
    );
  }

  public resume(settings: AudioSettings): void {
    if (this.status !== 'paused') return;
    this.settings = settings;
    this.sessionToken += 1;
    this.setStatus('playing');
    this.stepNext(this.sessionToken);
  }

  public stop(): void {
    this.clearTimer();
    this.sessionToken += 1;
    this.tokenIndex = 0;
    this.symbolIndex = 0;
    this.setStatus('idle');
    this.callbacks.onCursor(null);
  }

  public getStatus(): PlaybackStatus {
    return this.status;
  }

  private setStatus(status: PlaybackStatus): void {
    this.status = status;
    this.callbacks.onStatus(status);
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private stepNext(session: number): void {
    if (session !== this.sessionToken || this.status !== 'playing') return;

    while (
      this.tokenIndex < this.tokens.length &&
      (!this.tokens[this.tokenIndex].supported ||
        (!this.tokens[this.tokenIndex].isWordSpace && this.tokens[this.tokenIndex].code.length === 0))
    ) {
      this.tokenIndex += 1;
      this.symbolIndex = 0;
    }

    if (this.tokenIndex >= this.tokens.length) {
      this.stop();
      return;
    }

    const token = this.tokens[this.tokenIndex];
    const unitMs = getUnitDurationMs(this.settings.wpm);

    if (token.isWordSpace) {
      // Word gap: 7 units total (3 already passed or wait 4 extra; wait 5 units cleanly after letter)
      this.callbacks.onCursor({
        tokenIndex: this.tokenIndex,
        symbolIndex: 0,
        isSignalOn: false,
      });
      this.tokenIndex += 1;
      this.symbolIndex = 0;
      this.timerId = window.setTimeout(() => this.stepNext(session), unitMs * 4);
      return;
    }

    const code = token.code;
    if (this.symbolIndex >= code.length) {
      this.tokenIndex += 1;
      this.symbolIndex = 0;
      // Letter gap: 3 units (1 intra-gap already elapsed, so +2 units)
      this.timerId = window.setTimeout(() => this.stepNext(session), unitMs * 2);
      return;
    }

    const sym = code[this.symbolIndex];
    const toneMs = sym === '-' ? unitMs * 3 : unitMs;

    this.callbacks.onCursor({
      tokenIndex: this.tokenIndex,
      symbolIndex: this.symbolIndex,
      isSignalOn: true,
    });

    morseAudio.playTonePulse(toneMs, this.settings.frequency, this.settings.volume);

    const currentSym = this.symbolIndex;
    const currentTok = this.tokenIndex;

    this.timerId = window.setTimeout(() => {
      if (session !== this.sessionToken || this.status !== 'playing') return;
      this.callbacks.onCursor({
        tokenIndex: currentTok,
        symbolIndex: currentSym,
        isSignalOn: false,
      });

      this.symbolIndex += 1;
      const isEndOfChar = this.symbolIndex >= code.length;
      const gapMs = isEndOfChar ? unitMs * 3 : unitMs;

      if (isEndOfChar) {
        this.tokenIndex += 1;
        this.symbolIndex = 0;
      }

      this.timerId = window.setTimeout(() => this.stepNext(session), gapMs);
    }, toneMs);
  }
}

export function playQuickMorseString(
  codeOrTextTokens: TextMorseToken[],
  settings: AudioSettings,
): () => void {
  const player = new MorseSequencePlayer({
    onCursor: () => {},
    onStatus: () => {},
  });
  player.play(codeOrTextTokens, settings);
  return () => player.stop();
}
