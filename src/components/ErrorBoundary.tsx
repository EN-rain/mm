import { Component, type ErrorInfo, type ReactNode } from 'react';
import { CONTACT_INFO } from '../config/contacts';
import { tryRecoverFromChunkMismatch } from '../utils/chunkRecovery';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (tryRecoverFromChunkMismatch(error)) {
      return;
    }
    console.error('Portfolio ErrorBoundary caught an error:', error, info.componentStack);
    tryRecoverFromChunkMismatch(error);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#f6d8e2] p-6 text-[#2e1622]">
        <div className="w-full max-w-md rounded-2xl border-[1.5px] border-[#5c283b] bg-[#faf5ed] p-7 shadow-[6px_6px_0_#6e2a3f]">
          <p className="font-mono text-xs font-bold tracking-[0.2em] text-[#a63a50] uppercase">
            3D Scene Recovery
          </p>
          <h1 className="mt-2 font-serif text-2xl font-bold text-[#4a1c2d]">
            Something interrupted the room view.
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#6b4858]">
            Your browser had trouble rendering the interactive 3D bedroom. Reloading usually restores
            WebGL cleanly, or you can view Edrian&apos;s resume directly below.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="cursor-pointer rounded-lg bg-[#8a2e46] px-4 py-2.5 text-sm font-semibold text-[#faf5ed] transition-colors hover:bg-[#a63a50]"
            >
              Reload Portfolio
            </button>
            <a
              href={CONTACT_INFO.resumeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-[#5c283b]/35 bg-white/70 px-4 py-2.5 text-sm font-semibold text-[#4a1c2d] transition-colors hover:bg-white"
            >
              View Resume PDF
            </a>
            <a
              href={`mailto:${CONTACT_INFO.email}`}
              className="text-sm font-medium text-[#8a2e46] underline underline-offset-4 hover:text-[#4a1c2d]"
            >
              Email Edrian
            </a>
          </div>
        </div>
      </div>
    );
  }
}
