import { Component, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';

/** A crash in one component shows this instead of a blank window. Data is safe in the main process. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error) {
    console.error('[ui] crashed:', error);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main role="alert" className="drag flex h-full flex-col items-center justify-center gap-4 bg-bg p-8 text-center text-fg">
        <TriangleAlert size={28} className="text-amber-400" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Something went wrong in this window</h1>
        <p className="max-w-md text-sm text-muted">Your chats and settings are safe. Reloading usually fixes it; if it keeps happening, “Copy diagnostics” in Help → About helps us find it.</p>
        <pre className="no-drag max-h-32 max-w-lg overflow-auto rounded-lg bg-surface-2 p-3 text-left text-xs text-muted">{error.message}</pre>
        <button type="button" onClick={() => location.reload()} className="no-drag z-press flex items-center gap-2 rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">
          <RotateCcw size={14} aria-hidden="true" /> Reload
        </button>
      </main>
    );
  }
}
