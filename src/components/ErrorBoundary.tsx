import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[hsl(var(--background))] p-6">
          <div className="max-w-md w-full gradient-border shadow-elevated">
            <div className="rounded-[calc(1.5rem-2px)] bg-[hsl(var(--card))] p-6 space-y-4">
              <h1 className="font-display text-lg font-semibold text-[hsl(var(--card-foreground))]">
                Studio Interface Recovered
              </h1>
              <p className="text-sm text-[hsl(var(--muted-foreground))]">
                {this.state.message}
              </p>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="btn-primary px-5 py-2.5 text-sm"
              >
                Reload Studio View
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
