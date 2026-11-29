import { Capacitor } from "@capacitor/core";
import { toast } from "sonner";

/**
 * Central permission handling for camera / microphone / location /
 * notifications.
 *
* Native shell (Capacitor WebView) receives Android runtime prompts from Capacitor's
 * BridgeWebChromeClient (for camera, mic, and file chooser),
 * so JS only provides friendly messages when permission is denied
 * or device resource isn't available — instead of silent failure.
 */

export const isNativeApp = (): boolean =>
  typeof window !== "undefined" && Boolean(Capacitor.isNativePlatform());

const NOTICE_PREFIX = "flicks:permission-notice:";

/** Show each message only once per session. */
export function notifyPermissionOnce(id: string, message: string): void {
  if (typeof window === "undefined") return;
  const key = `${NOTICE_PREFIX}${id}`;
  try {
    if (sessionStorage.getItem(key) === "1") return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Private mode / storage blocked: toast still shows.
  }
  toast.info(message, { id: `permission-${id}` });
}

type MediaKind = "camera" | "microphone" | "camera+microphone";

const KIND_LABEL: Record<MediaKind, string> = {
  camera: "Camera",
  microphone: "Microphone",
  "camera+microphone": "Camera and microphone",
};

/** Convert browser error to user-friendly message. */
export function describeMediaError(error: unknown, kind: MediaKind = "camera"): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  const label = KIND_LABEL[kind];

  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return `${label} permission denied. Go to Phone/Browser Settings → Flicks → Permissions to allow, then retry.`;
    case "NotFoundError":
    case "DevicesNotFoundError":
      return `No ${label.toLowerCase()} found on this device.`;
    case "NotReadableError":
    case "TrackStartError":
      return `${label} is currently being used by another app. Close other apps and try again.`;
    case "OverconstrainedError":
      return `${label.toLowerCase()} not available on this device with this setting.`;
    case "NotSupportedError":
      return `${label.toLowerCase()} not supported on this device/browser.`;
    default: {
      const message = (error as { message?: string } | null)?.message;
      return message && message.trim()
        ? message
        : `Failed to start ${label}. Check permissions and try again.`;
    }
  }
}

export type UserMediaResult = {
  stream: MediaStream | null;
  /** Failure reason, ready to show inline (denied/not found/busy). */
  message?: string;
};

/**
 * `getUserMedia` wrapper: on missing API, denied permission, or busy device,
 * return `{ stream: null, message }` instead of crashing.
 * `notify: true` (default) also shows a toast.
 */
export async function requestUserMedia(
  constraints: MediaStreamConstraints,
  kind: MediaKind = "camera",
  options: { notify?: boolean } = {},
): Promise<UserMediaResult> {
  const { notify = true } = options;

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    const message = `${KIND_LABEL[kind].toLowerCase()} not supported on this device/browser.`;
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

/** Show a friendly notice once when geolocation is denied/unavailable. */
export function notifyLocationDeniedOnce(error?: GeolocationPositionError): void {
  if (error && error.code !== error.PERMISSION_DENIED) {
    notifyPermissionOnce(
      "location-unavailable",
      "Unable to get location. Enable GPS and try again.",
    );
    return;
  }
  notifyPermissionOnce(
    "location-denied",
    "Location permission denied. Go to Phone Settings → Flicks → Location and allow.",
  );
}

/** Promise version of `getCurrentPosition` with permission awareness. */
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

/** Show a friendly notice once when push notifications are denied. */
export function notifyNotificationsDeniedOnce(): void {
  notifyPermissionOnce(
    "notifications",
    "Notifications disabled. Go to Phone/Browser Settings → Flicks and enable notifications.",
  );
}
