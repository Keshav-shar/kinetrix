// Shows a readable message instead of a blank page if a screen crashes. Progress already submitted is safe on the server.
import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[kinetrix] screen crashed', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="narrow">
        <h1>Something went wrong</h1>
        <p>Your submitted progress is saved. Reload to continue where you left off.</p>
        <p className="hint small">{this.state.error.message}</p>
        <button className="primary" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
