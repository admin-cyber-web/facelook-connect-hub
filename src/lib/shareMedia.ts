/**
 * shareMedia.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Resolve a post's media URL into something the share flow can actually
 * attach.
 *
 * Video posts store a Bunny Stream HLS playlist
 * (`https://<pull-zone>.b-cdn.net/<videoId>/playlist.m3u8`). A playlist is not
 * a shareable file: the native Android bridge has to expand it into an MP4
 * rendition. This module tells the share flow that the URL is a video (and an
 * HLS one), or why it cannot be attached at all.
 */

export type ShareMediaKind = "video" | "image";

export interface ResolvedShareMedia {
  /** Downloadable http(s) URL, when the post has one. */
  url?: string;
  kind: ShareMediaKind;
  /** True for HLS playlists / iframe embeds that need MP4 resolution. */
  isHls: boolean;
  /** Human-readable reason the media cannot be attached, if any. */
  error?: string;
}

const VIDEO_EXTENSION = /\.(mp4|m4v|mov|webm|ogv|mkv|m3u8)(?:[?#]|$)/i;

function stripQuery(url: string): string {
  return url.split("?")[0] ?? url;
}

/** True when the URL points at a video file, HLS playlist or player embed. */
export function isVideoShareUrl(url?: string | null): boolean {
  const clean = (url || "").trim();
  if (!clean) return false;
  if (/mediadelivery\.net/i.test(clean)) return true;
  if (/b-cdn\.net\/[^/]+\/(?:playlist\.m3u8|play_\d+p\.mp4|original)(?:$|[?#])/i.test(clean)) {
    return true;
  }
  return VIDEO_EXTENSION.test(stripQuery(clean));
}

/** Classify the media attached to a post for sharing. */
export function resolveShareMedia(
  mediaUrl?: string | null,
  mediaType?: string | null,
): ResolvedShareMedia {
  const raw = (mediaUrl || "").trim();
  const typeSaysVideo = /^(video|reel)/i.test((mediaType || "").trim());
  const kind: ShareMediaKind = typeSaysVideo || isVideoShareUrl(raw) ? "video" : "image";

  if (!raw) {
    return {
      kind,
      isHls: false,
      error: "this post has no media URL",
    };
  }

  if (!/^https?:\/\//i.test(raw)) {
    const scheme = raw.slice(0, raw.indexOf(":") + 1) || "an unsupported scheme";
    return {
      kind,
      isHls: false,
      error: `the media URL is not downloadable from the app (${scheme})`,
    };
  }

  const isHls = /\.m3u8(?:[?#]|$)/i.test(raw) || /mediadelivery\.net/i.test(raw);
  return { url: raw, kind, isHls };
}
