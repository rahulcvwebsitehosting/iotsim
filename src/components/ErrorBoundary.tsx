import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches a render error so a single broken part cannot leave the user with a
 * blank page.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[iotsim] the bench crashed', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleReset = (): void => {
    try {
      localStorage.removeItem('iotsim.project.v1');
    } catch {
      // Storage may be unavailable; the reload below still helps.
    }
    window.location.reload();
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="fatal-error" role="alert">
        <div className="fatal-error-card">
          <span className="fatal-error-stamp">BENCH HALTED</span>
          <h1>Something went wrong on the bench</h1>
          <p>
            The simulator hit an error it could not recover from. Your last autosaved project is
            still in this browser.
          </p>
          <pre>{error.message}</pre>
          <div className="fatal-error-actions">
            <button type="button" className="button button-run" onClick={this.handleReload}>
              Reload the bench
            </button>
            <button type="button" className="button" onClick={this.handleReset}>
              Reload with a clean slate
            </button>
          </div>
        </div>
      </div>
    );
  }
}
