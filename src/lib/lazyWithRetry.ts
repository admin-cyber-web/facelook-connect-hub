import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/**
 * Stale-chunk / dynamic-import resilience.
 *
 * Deployment ke baad purane asset hashes 404 hote hain, isliye purane tab me
 * `import()` "error loading dynamically imported module" throw karta hai
 * (Safari: "Importing a module script failed", Chrome: "Failed to fetch
 * dynamically imported module"). Yahan hum ek retry karte hain aur agar phir
 * bhi fail ho to cache-busted reload karte hain, taaki user ErrorBoundary
 * dead-end ki jagah fresh bundle par pahunch jaaye.
 */

const CHUNK_ERROR_PATTERN =
  /error loading dynamically imported module|failed to fetch dynamically imported module|dynamically imported module|importing a module script failed|chunkloaderror|loading (?:css )?chunk [\w.-]+ failed/i;

const RETRY_DELAY_MS = 400;
// Ek hi stale bundle ke liye baar-baar reload na ho (reload loop guard).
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

/** `null` = sessionStorage unavailable, reload attempts band rakho. */
const readReloadStamp = (): number | null => {
  try {
    const raw = sessionStorage.getItem(RELOAD_MARKER);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return null;
  }
};

/**
 * Reload the app with a cache-busting query param so the browser/CDN purana
 * HTML + assets serve na kare. Returns false when a reload is not safe
 * (already tried recently) — caller ko phir error throw karna chahiye.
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
      // Reload in progress: pending promise rakho taaki Suspense fallback
      // dikhta rahe aur ErrorBoundary flash/crash na ho.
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
 * Vite `vite:preloadError` safety net: jab ek chunk ke dependencies
 * (modulepreload) load fail hote hain to default behaviour uncaught error hai.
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
