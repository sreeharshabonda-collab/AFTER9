import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0B0D] px-4 text-center text-[#F5F5F5]">
          <div className="max-w-md rounded-2xl border border-red-500/30 bg-[#19191F] p-6 space-y-3">
            <h1 className="font-display text-lg font-bold text-red-400">
              Something went wrong
            </h1>
            <p className="text-xs text-[#9CA3AF]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#0B0B0D] cursor-pointer"
            >
              Reload Website
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
