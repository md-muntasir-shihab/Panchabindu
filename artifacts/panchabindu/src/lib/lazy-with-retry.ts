import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_GUARD_KEY = 'panchabindu:dynamic_import_reload_ts';
const RELOAD_COOLDOWN_MS = 10_000;

export function isDynamicImportError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('error loading dynamically imported module') ||
    normalized.includes('loading chunk') ||
    normalized.includes('chunkloaderror')
  );
}

export function trySingleReloadForStaleModule(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
    const prev = raw ? Number(raw) : 0;
    if (Number.isFinite(prev) && now - prev < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Wraps React.lazy with one automatic retry for transient Vite dep optimization
 * stalls and a single loop-guarded reload when a stale module graph hash is detected.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstError) {
      if (!isDynamicImportError(firstError)) {
        throw firstError;
      }
      await wait(250);
      try {
        return await loader();
      } catch (secondError) {
        if (isDynamicImportError(secondError) && trySingleReloadForStaleModule()) {
          return new Promise<{ default: T }>(() => {});
        }
        throw secondError;
      }
    }
  });
}
