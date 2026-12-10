// Helpers for lazily loaded route modules (see RouteBoundary).
import { lazy, type ComponentType } from 'react';

/** React.lazy for a named export: `lazyNamed(() => import('./x'), 'XPage')`. */
export function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}

/** True for the errors browsers throw when a hashed chunk is gone (e.g. after a new deploy). */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(msg);
}
