import { Capacitor } from "@capacitor/core";
import { toast } from "sonner";

/**
 * Central permission handling for camera / microphone / location /
 * notifications.
 *
 * Native shell (Capacitor WebView) me Android runtime prompts Capacitor ke
 * BridgeWebChromeClient se aate hain (camera, mic aur file chooser ke liye),
 * isliye yahan JS sirf friendly messages deta hai jab permission denied ho
 * ya device resource available na ho — silent failure ke bajaye.
 */

export const isNativeApp = (): boolean =>
  typeof window !== "undefined" && Boolean(Capacitor.isNativePlatform());

const NOTICE_PREFIX = "flicks:permission-notice:";

/** Ek hi message session me sirf ek baar dikhao. */
export function notifyPermissionOnce(id: string, message: string): void {
  if (typeof window === "undefined") return;
  const key = `${NOTICE_PREFIX}${id}`;
  try {
    if (sessionStorage.getItem(key) === "1") return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Private mode / storage blocked: toast phir bhi dikhao.
  }
  toast.info(message, { id: `permission-${id}` });
}

type MediaKind = "camera" | "microphone" | "camera+microphone";

const KIND_LABEL: Record<MediaKind, string> = {
  camera: "Camera",
  microphone: "Microphone",
  "camera+microphone": "Camera aur microphone",
};

/** Browser error ko user-friendly Hinglish message me badlo. */
export function describeMediaError(error: unknown, kind: MediaKind = "camera"): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  const label = KIND_LABEL[kind];

  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return `${label} permission band hai. Phone/Browser Settings → Flicks → Permissions me allow karein, phir retry karein.`;
    case "NotFoundError":
    case "DevicesNotFoundError":
      return `Is device par ${label.toLowerCase()} nahi mila.`;
    case "NotReadableError":
    case "TrackStartError":
      return `${label} abhi kisi aur app ne use kar liya hai. Baaki apps band karke dobara try karein.`;
    case "OverconstrainedError":
      return `Is device par is setting ke saath ${label.toLowerCase()} available nahi hai.`;
    case "NotSupportedError":
      return `Is device/browser me ${label.toLowerCase()} support nahi hai.`;
    default: {
      const message = (error as { message?: string } | null)?.message;
      return message && message.trim()
        ? message
        : `${label} start nahi ho paya. Permissions check karke dobara try karein.`;
    }
  }
}

export type UserMediaResult = {
  stream: MediaStream | null;
  /** Failure reason, ready to show inline (denied/not found/busy). */
  message?: string;
};

/**
 * `getUserMedia` wrapper: missing API, denied permission aur busy device par
 * crash ke bajaye `{ stream: null, message }` return karta hai.
 * `notify: true` (default) par ek toast bhi dikhta hai.
 */
export async function requestUserMedia(
  constraints: MediaStreamConstraints,
  kind: MediaKind = "camera",
  options: { notify?: boolean } = {},
): Promise<UserMediaResult> {
  const { notify = true } = options;

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    const message = `Is device/browser me ${KIND_LABEL[kind].toLowerCase()} support nahi hai.`;
    if (notify) toast.error(message);
    return { stream: null, message };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    return { stream };
  } catch (error) {
    const message = describeMediaError(error, kind);
    if (notify) toast.error(message);
    return { stream: null, message };
  }
}

/** Geolocation denied/unavailable par ek hi baar friendly notice. */
export function notifyLocationDeniedOnce(error?: GeolocationPositionError): void {
  if (error && error.code !== error.PERMISSION_DENIED) {
    notifyPermissionOnce(
      "location-unavailable",
      "Location nahi mil payi. GPS on karke dobara try karein.",
    );
    return;
  }
  notifyPermissionOnce(
    "location-denied",
    "Location permission band hai. Phone Settings → Flicks → Location me allow karein.",
  );
}

/** `getCurrentPosition` ka promise version, permission-aware. */
export function getCurrentPositionSafe(
  options: PositionOptions = {},
  opts: { notifyOnDenied?: boolean } = {},
): Promise<GeolocationPosition | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      resolve,
      (error) => {
        if (opts.notifyOnDenied) notifyLocationDeniedOnce(error);
        resolve(null);
      },
      options,
    );
  });
}

/** Push/notification permission request ka friendly failure. */
export function notifyNotificationsDeniedOnce(): void {
  notifyPermissionOnce(
    "notifications",
    "Notifications band hain. Phone/Browser Settings me Flicks ke notifications allow karein.",
  );
}
