/**
 * A tab that stays open across a deploy.
 *
 * Every build writes new chunk names. A tab opened before the build asks the
 * server for a file that no longer exists, the import fails, and React shows
 * an error screen for something a reload fixes in a second. The owner hit
 * exactly this while testing during deploys (22 Dec 2026).
 *
 * So: catch the failed import, reload once, and remember that we did — a
 * second failure in the same tab means a reload will not help, and the page
 * says so instead of looping.
 */

const KEY = 'sahl:chunk-reload-at';
const WINDOW_MS = 30_000;

export function isChunkError(value: unknown): boolean {
  const text =
    value instanceof Error
      ? `${value.name} ${value.message}`
      : typeof value === 'string'
        ? value
        : value && typeof value === 'object' && 'message' in value
          ? String((value as { message: unknown }).message)
          : '';
  return /failed to load dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|outdated optimize dep/i.test(
    text,
  );
}

export function reloadForNewBuild(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? '0');
    if (Number.isFinite(last) && last > 0 && Date.now() - last < WINDOW_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage can be blocked; reloading once is still better than a dead page */
  }
  window.location.reload();
  return true;
}

export function installChunkReload(): void {
  /* Vite's own signal, fired when a dynamic import 404s after a deploy. */
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadForNewBuild();
  });

  window.addEventListener(
    'error',
    (event) => {
      if (isChunkError(event.message) || isChunkError(event.error)) reloadForNewBuild();
    },
    true,
  );

  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkError(event.reason)) reloadForNewBuild();
  });
}
