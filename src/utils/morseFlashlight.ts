export type FlashlightMode = 'off' | 'torch' | 'screen';

type Listener = (state: FlashlightState) => void;

export interface FlashlightState {
  enabled: boolean;
  mode: FlashlightMode;
  isOn: boolean;
  error: string | null;
}

class MorseFlashlightController {
  private stream: MediaStream | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private pulseTimer: number | null = null;
  private listeners = new Set<Listener>();

  private state: FlashlightState = {
    enabled: false,
    mode: 'off',
    isOn: false,
    error: null,
  };

  getState(): FlashlightState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(partial: Partial<FlashlightState>) {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private clearPulseTimer() {
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
  }

  async enable(): Promise<void> {
    if (this.state.enabled) return;

    // Try hardware camera torch first (supported mainly on mobile Chrome / Android)
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        const track = stream.getVideoTracks()[0];
        if (track) {
          const capabilities = track.getCapabilities?.() as { torch?: boolean } | undefined;
          if (capabilities?.torch) {
            this.stream = stream;
            this.videoTrack = track;
            this.emit({ enabled: true, mode: 'torch', isOn: false, error: null });
            return;
          }
        }
        // Camera opened but torch capability is unavailable -> release camera and use screen flash
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // Permission denied or no rear camera -> fall back smoothly to screen flash
      }
    }

    this.emit({
      enabled: true,
      mode: 'screen',
      isOn: false,
      error: null,
    });
  }

  disable(): void {
    this.clearPulseTimer();
    this.setTorch(false);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.videoTrack = null;
    this.emit({
      enabled: false,
      mode: 'off',
      isOn: false,
      error: null,
    });
  }

  async toggle(): Promise<void> {
    if (this.state.enabled) {
      this.disable();
    } else {
      await this.enable();
    }
  }

  setTorch(on: boolean): void {
    if (!this.state.enabled && on) return;
    if (this.state.isOn === on) return;

    if (this.state.mode === 'torch' && this.videoTrack) {
      try {
        void this.videoTrack.applyConstraints({
          advanced: [{ torch: on } as MediaTrackConstraintSet],
        });
      } catch {
        // Fall back to screen flash if torch constraint fails mid-session
        this.emit({ mode: 'screen' });
      }
    }

    this.emit({ isOn: on });
  }

  pulse(durationMs: number): void {
    if (!this.state.enabled) return;
    this.clearPulseTimer();
    this.setTorch(true);
    this.pulseTimer = window.setTimeout(() => {
      this.setTorch(false);
      this.pulseTimer = null;
    }, Math.max(40, durationMs));
  }
}

export const morseFlashlight = new MorseFlashlightController();
