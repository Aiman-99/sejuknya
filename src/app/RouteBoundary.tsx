// Route-level Suspense + error boundary for lazily loaded feature modules.
import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { isChunkLoadError } from './lazy';
import { Button, LoadingState } from './ui';

type State = { error: unknown };

class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[route] render failed', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const chunk = isChunkLoadError(error);
    return (
      <div role="alert" className="mx-auto max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
        <p className="font-medium text-slate-900">{chunk ? 'This page could not be loaded' : 'Something went wrong on this page'}</p>
        <p className="mt-1 text-sm text-slate-500">
          {chunk
            ? 'The app may have been updated, or the connection dropped. Reloading fetches the latest version.'
            : 'Reload the page to try again. Your saved work is kept on the server.'}
        </p>
        <Button className="mt-4" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    );
  }
}

/** Wraps the routed page: spinner while its chunk loads, reload offer if it fails. Resets on navigation. */
export function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
      <Suspense fallback={<LoadingState label="Loading page…" />}>{children}</Suspense>
    </ErrorBoundary>
  );
}
