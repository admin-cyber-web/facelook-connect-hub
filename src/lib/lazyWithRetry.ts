import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/**
 * Stale-chunk / dynamic-import resilience.
 *
 * After deployment, old asset hashes return 404, so in old tabs
 * `import()` throws "error loading dynamically imported module"
 * (Safari: "Importing a module script failed", Chrome: "Failed to fetch
 * dynamically imported module"). Here we retry once and if it still
 * fails, we do a cache-busted reload so the user reaches a fresh bundle
 * instead of an ErrorBoundary dead-end.
 */

const CHUNK_ERROR_PATTERN =
  /error loading dynamically imported module|failed to fetch dynamically imported module|dynamically imported module|importing a module script failed|chunkloaderror|loading (?:css )?chunk [\w.-]+ failed/i;

const RETRY_DELAY_MS = 400;
// Prevent repeated reloads for the same stale bundle (reload loop guard).
const RELOAD_GUARD_MS = 15_000;
const RELOAD_MARKER = "flicks:chunk-reload-at";
const RELOAD_PARAM = "chunk-reload";

const errorMessage = (error: unknown): string => {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const { name, message } = error as { name?: unknown; message?: unknown };
    return [name, message]
      .filter((part): part is string => typeof part === "string")
      .join(": ");
  }
  return "";
};

export const isDynamicImportError = (error: unknown): boolean =>
  CHUNK_ERROR_PATTERN.test(errorMessage(error));

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** `null` = sessionStorage unavailable, disable reload attempts. */
const readReloadStamp = (): number | null => {
  try {
    const raw = sessionStorage.getItem(RELOAD_MARKER);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return null;
  }
};

/**
 * Reload the app with a cache-busting query param so the browser/CDN don't serve
 * stale HTML + assets. Returns false when a reload is not safe
 * (already tried recently) — caller should then throw error.
 */
const reloadWithCacheBust = (): boolean => {
  const lastReloadAt = readReloadStamp();
  if (lastReloadAt === null) return false;

  const now = Date.now();
  if (now - lastReloadAt < RELOAD_GUARD_MS) return false;

  try {
    sessionStorage.setItem(RELOAD_MARKER, String(now));
  } catch {
    return false;
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set(RELOAD_PARAM, String(now));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
  return true;
};

/**
 * Import with one retry for transient failures, then a controlled
 * cache-busted reload for a stale bundle.
 */
export async function loadWithRetry<T>(
  loader: () => Promise<T>,
  label = "module",
): Promise<T> {
  try {
    return await loader();
  } catch (error) {
    if (!isDynamicImportError(error)) throw error;
    console.warn(`[lazyWithRetry] "${label}" load failed, retrying once…`, error);
  }

  await sleep(RETRY_DELAY_MS);

  try {
    return await loader();
  } catch (retryError) {
    if (isDynamicImportError(retryError) && reloadWithCacheBust()) {
      console.warn(
        `[lazyWithRetry] "${label}" still failing — cache-busted reload started.`,
      );
// Reload in progress: keep pending promise so Suspense fallback
      // stays visible and ErrorBoundary doesn't flash/crash.
      return new Promise<T>(() => {
        /* resolved by the reload */
      });
    }
    throw retryError;
  }
}

/** Drop-in replacement for `React.lazy` for route/feature chunks. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors React.lazy's own constraint
export function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  label = "lazy component",
): LazyExoticComponent<T> {
  return lazy(() => loadWithRetry(loader, label));
}

/**
 * Vite `vite:preloadError` safety net: when a chunk's dependencies
 * (modulepreload) fail to load, the default behaviour is an uncaught error.
 */
export function installChunkReloadHandler(): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ error?: unknown }>).detail;
    console.warn("[lazyWithRetry] vite:preloadError", detail?.error);
    if (reloadWithCacheBust()) event.preventDefault();
  };

  window.addEventListener("vite:preloadError", handler);
  return () => window.removeEventListener("vite:preloadError", handler);
}
