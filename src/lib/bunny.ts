/**
 * Bunny.net client helpers for Flicks India media uploads and playback.
 *
 * Flow:
 *   1. Call `bunny.uploadBunnyVideo(file)` → create a video and obtain a short-lived TUS signature
 *   2. Client uploads video chunks directly to Bunny Stream (50MB cap; API key stays server-side)
 *   3. Call `bunny.uploadImage(file)` → POST /api/upload/image → returns CDN URL
 *   4. All media URLs are stored in DB and rendered from Bunny CDN (with Supabase Storage fallback)
 */

import { apiUrl, apiUrlCandidates } from "@/lib/apiUrl";
import { resolveMediaMimeType } from "@/lib/mediaFile";
import { supabase } from "@/lib/supabaseClient";

export type BunnyVideoResult = {
  videoId: string;
  libraryId: string;
  hlsUrl: string;
  embedUrl: string;
  cdnHostname: string;
  uploadUrl: string;
  authorizationSignature: string;
  authorizationExpire: number;
};

export type BunnyUploadResult = {
  url: string;
};

/** Bunny video-create request timeout, so a dead endpoint surfaces a reason instead of hanging. */
const VIDEO_CREATE_TIMEOUT_MS = 20000;

/** Per-request TUS upload timeout; a stalled mobile connection reports a reason. */
const TUS_REQUEST_TIMEOUT_MS = 120000;

/**
 * Run one TUS request with a timeout and an actionable failure message, so a
 * dropped Android connection does not leave the composer uploading forever.
 */
async function tusFetch(url: string, init: RequestInit, label: string): Promise<Response> {
  if (typeof AbortController === "undefined") return fetch(url, init);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TUS_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error(
        `${label} timed out after ${Math.round(TUS_REQUEST_TIMEOUT_MS / 1000)}s. Please check your connection and try again.`,
      );
    }
    throw new Error(`${label} network error: ${err?.message || "Failed to fetch"}`);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Turn a low-level fetch rejection into an actionable message.
 *
 * A bare "Failed to fetch" hides whether the endpoint was unreachable, the
 * CORS preflight was rejected (e.g. apex → www redirect), or the request timed
 * out, so the endpoint and the real cause are always included.
 */
function describeVideoCreateNetworkError(targetUrl: string, err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  const message =
    (err instanceof Error ? err.message : String(err || "")).trim() ||
    "Network request failed";
  if (name === "AbortError") {
    return `no response within ${Math.round(VIDEO_CREATE_TIMEOUT_MS / 1000)}s (request timed out)`;
  }
  if (/failed to fetch|network ?error|load failed|network request failed|connection/i.test(message)) {
    return `${message} — endpoint unreachable or CORS preflight rejected (${targetUrl})`;
  }
  return message;
}

/**
 * Create a new video in Bunny Stream library.
 * Returns video metadata including playback URLs.
 *
 * Cross-origin callers (the Android WebView, origin https://localhost) send a
 * CORS preflight for this JSON POST. The apex host (`flicksindia.online`)
 * answers with a 307 redirect, which a preflight cannot follow, so the request
 * fails as "Failed to fetch". The canonical host is tried first and the
 * alternate host is used as a fallback before giving up.
 */
export async function createBunnyVideo(title?: string): Promise<BunnyVideoResult> {
  const candidateUrls = apiUrlCandidates("/api/videos/create");
  const failures: string[] = [];

  for (const targetUrl of candidateUrls) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), VIDEO_CREATE_TIMEOUT_MS)
      : null;

    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title }),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (netErr: unknown) {
      failures.push(`${targetUrl} → ${describeVideoCreateNetworkError(targetUrl, netErr)}`);
      continue;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }

    if (response.status === 307 || response.status === 308) {
      failures.push(
        `${targetUrl} → redirected (HTTP ${response.status}); a CORS preflight cannot follow redirects`,
      );
      continue;
    }

    const responseText = await response.text().catch(() => "");
    let data: Partial<BunnyVideoResult> & { message?: string; error?: string } = {};
    if (responseText.trim()) {
      try {
        data = JSON.parse(responseText);
      } catch {
        data = {};
      }
    }

    if (!response.ok) {
      const reason =
        data.message ||
        data.error ||
        responseText.slice(0, 200) ||
        response.statusText ||
        "Server error";
      throw new Error(
        `Video initialization failed [HTTP ${response.status}] at ${targetUrl}: ${reason}`,
      );
    }

    if (!data.videoId) {
      throw new Error(
        `Video initialization failed: ${targetUrl} returned an unexpected response (${responseText.slice(0, 160) || "empty body"})`,
      );
    }

    return data as BunnyVideoResult;
  }

  throw new Error(
    `Video initialization failed: ${failures.join(" | ") || "no API endpoint available"}`,
  );
}

/**
 * Create and upload a video file directly to Bunny Stream using signed TUS authorization.
 * Enforces a 50MB maximum file size before creating the Bunny video.
 *
 * @param file - The video File object (max 50MB)
 * @param onProgress - Optional progress callback
 */
export async function uploadBunnyVideo(
  file: File,
  onProgress?: (progress: number) => void
): Promise<BunnyVideoResult> {
  if (file.size === 0) {
    throw new Error(
      "The selected video is empty (0 bytes), so Android could not read it. Please pick the video again from Gallery/Files.",
    );
  }
  if (file.size > 50 * 1024 * 1024) {
    throw new Error(`Video file too large: ${(file.size / 1024 / 1024).toFixed(1)}MB. Max 50MB.`);
  }

  const video = await createBunnyVideo(file.name);
  if (!/^\d+$/.test(video.libraryId)) {
    throw new Error("Bunny Stream returned a missing or invalid library ID.");
  }
  if (!video.videoId || !video.authorizationSignature || !video.authorizationExpire || !video.uploadUrl) {
    throw new Error("Bunny Stream returned incomplete upload authorization details.");
  }

  const authorizationHeaders = {
    "AuthorizationSignature": video.authorizationSignature,
    "AuthorizationExpire": String(video.authorizationExpire),
    "LibraryId": video.libraryId,
    "VideoId": video.videoId,
    "Tus-Resumable": "1.0.0",
  };
  // Android can report an empty or application/octet-stream type for a
  // content:// pick; Bunny needs a real filetype to transcode the upload.
  const fileMimeType = resolveMediaMimeType(file) || "application/octet-stream";
  const metadata = [
    `filetype ${encodeBase64(fileMimeType)}`,
    `title ${encodeBase64(file.name)}`,
  ].join(",");

  const createResponse = await tusFetch(
    video.uploadUrl,
    {
      method: "POST",
      headers: {
        ...authorizationHeaders,
        "Upload-Length": String(file.size),
        "Upload-Metadata": metadata,
      },
    },
    "Bunny Stream upload initialization",
  );

  if (!createResponse.ok) {
    const message = await createResponse.text().catch(() => "");
    throw new Error(`Bunny Stream upload initialization failed [HTTP ${createResponse.status}]: ${message || "Upload rejected"}`);
  }

  const location = createResponse.headers.get("Location");
  if (!location) {
    throw new Error("Bunny Stream did not return an upload location.");
  }
  const uploadUrl = new URL(location, video.uploadUrl).toString();
  const chunkSize = 5 * 1024 * 1024; // 5MB
  let offset = 0;

  while (offset < file.size) {
    const chunkEnd = Math.min(offset + chunkSize, file.size);
    const response = await tusFetch(
      uploadUrl,
      {
        method: "PATCH", // PATCH to append/UPDATE existing video
        headers: {
          ...authorizationHeaders,
          "Upload-Offset": String(offset),
          "Content-Type": "application/offset+octet-stream",
        },
        body: file.slice(offset, chunkEnd),
      },
      `Bunny Stream upload at offset ${offset}`,
    );

    if (!response.ok) {
      const message = await response.text().catch(() => "");
      throw new Error(`Bunny Stream upload failed [HTTP ${response.status}]: ${message || "Chunk rejected"}`);
    }

    const nextOffset = Number(response.headers.get("Upload-Offset"));
    if (!Number.isFinite(nextOffset) || nextOffset !== chunkEnd) {
      throw new Error("Bunny Stream returned an invalid upload offset.");
    }
    offset = nextOffset;
    onProgress?.(Math.round((offset / file.size) * 100));
  }
  return video;
}

function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

/**
 * Upload an image/file to Bunny Storage with automatic Supabase Storage fallback.
 * Returns the permanent CDN or storage URL.
 */
export async function uploadBunnyImage(file: File): Promise<BunnyUploadResult> {
  const endpoint = apiUrl("/api/upload/image");

  // 1. Primary: Try upload via Bunny Storage API endpoint
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      body: formDataFromFile(file),
    });

    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data?.url) {
        return data as BunnyUploadResult;
      }
    } else {
      const errJson = await response.json().catch(() => ({}));
      console.warn(`[uploadBunnyImage] Primary upload returned HTTP ${response.status}:`, errJson);
    }
  } catch (err: any) {
    console.warn(`[uploadBunnyImage] Primary upload (${endpoint}) failed, attempting Supabase Storage fallback:`, err?.message || err);
  }

  // 2. Fallback: Direct upload via Supabase Storage bucket 'posts'
  try {
    const ext = file.name.split(".").pop() || "jpg";
    const path = `post_${Date.now()}_${Math.random().toString(36).slice(2, 9)}.${ext}`;
    const { error: uploadError } = await supabase.storage.from("posts").upload(path, file, { upsert: true });
    if (uploadError) {
      throw new Error(`Supabase Storage upload error [Code: ${uploadError.name || "STORAGE_ERR"}]: ${uploadError.message}`);
    }
    const { data: { publicUrl } } = supabase.storage.from("posts").getPublicUrl(path);
    if (publicUrl) {
      return { url: publicUrl };
    }
  } catch (fallbackErr: any) {
    console.error("[uploadBunnyImage] Supabase Storage fallback upload failed:", fallbackErr);
    throw new Error(`Media upload failed (Action: Image Upload, Primary: ${endpoint}): ${fallbackErr.message || "Network request failed"}`);
  }

  throw new Error(`Media upload failed (Action: Image Upload, Primary: ${endpoint}): Unable to obtain public image URL`);
}

/**
 * Helper to create a FormData from a File for the upload API.
 */
function formDataFromFile(file: File): FormData {
  const formData = new FormData();
  formData.append("file", file);
  const ext = file.name.split(".").pop() || "bin";
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}.${ext}`;
  formData.append("fileName", fileName);
  return formData;
}

/**
 * Build a Bunny Stream HLS playlist URL.
 */
export function bunnyHlsUrl(videoId: string, cdnHostname?: string): string {
  const host = (cdnHostname || "https://vz-7117c555-c5c.b-cdn.net").replace(/\/+$/, "");
  return `${host}/${videoId}/playlist.m3u8`;
}

/**
 * Build a Bunny Stream iframe embed URL.
 */
export function bunnyEmbedUrl(videoId: string, libraryId?: string): string {
  const id = libraryId || "795734";
  return `https://iframe.mediadelivery.net/embed/${id}/${videoId}`;
}

/**
 * Build a Bunny Storage CDN URL.
 */
export function bunnyStorageUrl(fileName: string): string {
  return `https://flicksindiacdn.b-cdn.net/${fileName}`;
}

/**
 * BunnyCDN pull zone base URL for sticker packs.
 */
export const BUNNY_CDN_BASE = "https://flicksindiacdn.b-cdn.net";

/**
 * Folder on the pull zone that holds every sticker pack.
 */
export const BUNNY_STICKER_ROOT = "Stickers";

/**
 * Explicit sticker pack category folder URLs on the pull zone.
 */
export const BUNNY_STICKER_CATEGORY_URLS: Record<StickerPackCategory, string> = {
  Love: `${BUNNY_CDN_BASE}/${BUNNY_STICKER_ROOT}/Love/`,
  Sad: `${BUNNY_CDN_BASE}/${BUNNY_STICKER_ROOT}/Sad/`,
  emotional: `${BUNNY_CDN_BASE}/${BUNNY_STICKER_ROOT}/emotional/`,
  Angry: `${BUNNY_CDN_BASE}/${BUNNY_STICKER_ROOT}/Angry/`,
};

/**
 * Sticker pack category folders available on the pull zone.
 */
export type StickerPackCategory = "Love" | "Sad" | "emotional" | "Angry";

/**
 * Encode a single path segment so real CDN filenames with spaces work.
 *
 * Storage names such as "love stickers.webp" live on the pull zone with
 * literal spaces, so they must be requested as "love%20stickers.webp".
 * Already-encoded input ("love%20stickers.webp") is not double-encoded.
 */
function encodePathSegment(segment: string): string {
  const clean = String(segment).replace(/^\/+|\/+$/g, "");
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // Malformed percent sequences are encoded as-is below.
  }
  return decoded
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

/**
 * Build a full sticker pack image URL from a category folder and file name.
 *
 * Example:
 *   bunnyStickerUrl("Love", "love stickers.webp")
 *   → "https://flicksindiacdn.b-cdn.net/Stickers/Love/love%20stickers.webp"
 *
 * @param category - One of "Love" | "Sad" | "emotional" | "Angry"
 * @param fileName - Image file name inside the category folder
 */
export function bunnyStickerUrl(category: StickerPackCategory, fileName: string): string {
  return `${BUNNY_CDN_BASE}/${BUNNY_STICKER_ROOT}/${encodePathSegment(category)}/${encodePathSegment(fileName)}`;
}
