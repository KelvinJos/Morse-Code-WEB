import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : 'Terjadi kesalahan aplikasi.';
    let friendly = raw;
    if (raw.startsWith('{') && raw.includes('permission')) {
      friendly = 'Akses database ditolak atau sesi Anda perlu masuk ulang.';
    }
    return { hasError: true, message: friendly };
  }

  public componentDidCatch(error: unknown): void {
    console.error('Application ErrorBoundary caught error:', error);
  }

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4 text-[var(--ink-primary)]">
          <div className="w-full max-w-md space-y-4 border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
            <div className="flex items-center gap-2 text-[var(--status-err-text)]">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h1 className="text-base font-semibold">Terjadi Gangguan Aplikasi</h1>
            </div>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              {this.state.message || 'Silakan muat ulang halaman untuk melanjutkan.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[4px] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat Ulang Halaman</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
