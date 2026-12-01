/**
 * Central API base-URL helper for Flicks India.
 *
 * Uses a relative path for same-origin requests on the web to avoid
 * 307 Temporary Redirects (and CORS header stripping) that occur when the
 * browser is on www.flicksindia.online vs flicksindia.online, or http vs https.
 *
 * The Capacitor Android APK loads bundled assets via Capacitor's local server
 * (`https://localhost`), which serves static `dist/` files — it has no `/api/*`
 * backend. On localhost/Capacitor we fall back to absolute VITE_API_BASE_URL so
 * API calls still reach the deployed backend.
 *
 * IMPORTANT: Vercel serves the production deployment on `www.flicksindia.online`
 * and answers the apex host (`flicksindia.online`) with a 307 redirect. A CORS
 * preflight (OPTIONS) cannot follow a redirect, so the browser rejects the whole
 * request with "Failed to fetch". Because the Android WebView origin
 * (`https://localhost`) is cross-origin, every JSON POST needed a preflight and
 * failed that way — while multipart image uploads (a CORS-safelisted content
 * type that skips preflight) kept working, and the same call worked in a normal
 * browser where it is same-origin. The base URL below is therefore always
 * canonicalised to the non-redirecting host.
 */
const RAW_API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "https://flicksindia.online"
).replace(/\/+$/, "");

/**
 * Hosts that answer with a redirect and must be rewritten to their canonical
 * (direct) counterpart before any cross-origin request is made.
 */
const CANONICAL_HOSTNAMES: Record<string, string> = {
  "flicksindia.online": "www.flicksindia.online",
};

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Rewrite a configured absolute base URL to the canonical, non-redirecting host. */
function canonicalizeApiBase(raw: string): string {
  const trimmed = stripTrailingSlashes(raw);
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const canonicalHostname = CANONICAL_HOSTNAMES[url.hostname.toLowerCase()];
    if (canonicalHostname) url.hostname = canonicalHostname;
    return stripTrailingSlashes(`${url.origin}${url.pathname}`);
  } catch {
    return trimmed;
  }
}

const API_BASE_URL = canonicalizeApiBase(RAW_API_BASE_URL);

/** True when the app is running inside Capacitor / a local dev server. */
function isNativeOrLocalOrigin(origin: string): boolean {
  return (
    origin === "http://localhost:5173" ||
    origin.includes("localhost") ||
    origin.includes("127.0.0.1") ||
    origin.startsWith("capacitor://") ||
    origin.startsWith("file://")
  );
}

/**
 * Build an API URL from a path (e.g. "/api/videos/status").
 *
 * On production web browsers this returns a relative path so the request stays
 * on the current origin — no cross-origin redirect, no CORS header stripping.
 * On Capacitor Android / localhost dev it returns the absolute configured URL.
 */
export function apiUrl(path: string): string {
  const cleanedPath = path.replace(/^\/+/, "");

  if (typeof window !== "undefined" && window.location.origin) {
    const origin = window.location.origin;
    // Capacitor Android / localhost dev: backend is not served from same origin
    if (isNativeOrLocalOrigin(origin)) {
      return `${API_BASE_URL}/${cleanedPath}`;
    }
    // Production web: same-origin relative path — no 307, no CORS stripping
    return `/${cleanedPath}`;
  }

  // SSR fallback
  return `${API_BASE_URL}/${cleanedPath}`;
}

/**
 * Absolute URLs that can answer the same endpoint, primary first.
 *
 * Cross-origin callers (the Android WebView) retry the alternate apex/www host
 * when the first attempt fails because of a redirect the CORS preflight cannot
 * follow. Same-origin web callers get a single relative URL.
 */
export function apiUrlCandidates(path: string): string[] {
  const primary = apiUrl(path);
  const urls = [primary];

  if (/^https?:\/\//i.test(primary)) {
    try {
      const url = new URL(primary);
      const hostname = url.hostname.toLowerCase();
      const isFlicksHost =
        hostname === "flicksindia.online" || hostname === "www.flicksindia.online";
      if (isFlicksHost) {
        const alternate = new URL(primary);
        alternate.hostname = hostname.startsWith("www.")
          ? hostname.slice(4)
          : `www.${hostname}`;
        urls.push(alternate.toString());
      }
    } catch {
      // Keep the primary URL only.
    }
  }

  return [...new Set(urls)];
}
