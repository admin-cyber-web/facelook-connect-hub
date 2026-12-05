/**
 * Curated song library served from the Bunny Storage `chat-songs/` folder
 * (`flicks-india-storage`), played through the pull zone CDN.
 *
 * Every music picker (composer, media editor, reel studio) loads its tracks
 * from here instead of the old Cloudinary-hosted rows, whose URLs now answer
 * 401 and left previews and post playback silent.
 */

import { apiUrlCandidates } from "@/lib/apiUrl";

export type BunnyMusicTrack = {
  id: string;
  title: string;
  artist: string;
  audio_url: string;
  size?: number | null;
  updated_at?: string | null;
};

/** Structured shape shared by all pickers; extra fields are kept as-is. */
export type MusicLibraryItem = {
  id?: string | null;
  title: string;
  artist?: string | null;
  audio_url?: string | null;
  cover_url?: string | null;
};

export const BUNNY_CHAT_SONGS_CDN = "https://flicksindiacdn.b-cdn.net/chat-songs";

/** Files already streamed by the app; keeps the picker usable without network. */
export const FALLBACK_CHAT_SONG_FILES = [
  "Alfaaz Hamza Malik x Zain Zohaib Official Visualiser.mp3",
  "Guzarish.mp3",
  "JUST_A_BOY_DrINsaNE_official.mp3",
];

/** Request timeout for the song catalogue. */
const CATALOGUE_TIMEOUT_MS = 10000;

/**
 * True for hosts known to reject playback (Cloudinary assets now answer 401),
 * so stored rows pointing at them are skipped instead of failing in the player.
 */
export function isBrokenMusicUrl(url: string | null | undefined): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  return /(^|\/\/|\.)cloudinary\.com/i.test(url) || /res\.cloudinary\.com/i.test(url);
}

function encodePath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function cleanSongTitle(fileName: string): string {
  let title = fileName.replace(/\.[a-z0-9]+$/i, "");
  title = title.replace(/_/g, " ");
  title = title.replace(
    /\s*[([][^)\]]*\b(official|visualiser|visualizer|lyric|lyrics|audio|video)\b[^)\]]*[)\]]/gi,
    "",
  );
  title = title.replace(
    /\s*\b(official\s+(music\s+)?(video|audio|visualiser|visualizer|lyric\s+video))\s*$/i,
    "",
  );
  title = title.replace(/\s*\bofficial\b\s*$/i, "");
  return title.replace(/\s{2,}/g, " ").trim() || fileName;
}

/** Build a playable track item for a file inside `chat-songs/`. */
export function bunnyChatSongTrack(fileName: string): BunnyMusicTrack {
  const title = cleanSongTitle(fileName);
  const [maybeArtist, ...rest] = title.split(/\s+-\s+/);
  const hasArtist = rest.length > 0 && maybeArtist.length <= 40;
  return {
    id: `bunny-${encodePath(`chat-songs/${fileName}`)}`,
    title: hasArtist ? rest.join(" - ").trim() : title,
    artist: hasArtist ? maybeArtist.trim() : "Chat Songs",
    audio_url: `${BUNNY_CHAT_SONGS_CDN}/${encodePath(fileName)}`,
  };
}

export function fallbackChatSongs(): BunnyMusicTrack[] {
  return FALLBACK_CHAT_SONG_FILES.map(bunnyChatSongTrack);
}

function normalizeTracks(payload: unknown): BunnyMusicTrack[] {
  const rows = (payload as { tracks?: unknown })?.tracks;
  if (!Array.isArray(rows)) return [];
  const tracks: BunnyMusicTrack[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const audioUrl = typeof item.audio_url === "string" ? item.audio_url.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!audioUrl || !title || isBrokenMusicUrl(audioUrl)) continue;
    tracks.push({
      id: typeof item.id === "string" && item.id ? item.id : audioUrl,
      title,
      artist: typeof item.artist === "string" && item.artist ? item.artist : "Chat Songs",
      audio_url: audioUrl,
      size: typeof item.size === "number" ? item.size : null,
      updated_at: typeof item.updated_at === "string" ? item.updated_at : null,
    });
  }
  return tracks;
}

/**
 * Load the `chat-songs` catalogue from the API. Falls back to the curated file
 * list so the picker always has playable tracks.
 */
export async function fetchBunnyChatSongs(): Promise<BunnyMusicTrack[]> {
  const failures: string[] = [];

  for (const targetUrl of apiUrlCandidates("/api/music/chat-songs")) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), CATALOGUE_TIMEOUT_MS) : null;
    try {
      const response = await fetch(targetUrl, {
        headers: { Accept: "application/json" },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response.ok) {
        failures.push(`${targetUrl} → HTTP ${response.status}`);
        continue;
      }
      const data = await response.json().catch(() => null);
      const tracks = normalizeTracks(data);
      if (tracks.length) return tracks;
      failures.push(`${targetUrl} → empty catalogue`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "network error";
      failures.push(`${targetUrl} → ${message}`);
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  }

  if (failures.length) {
    console.warn("[bunnyMusic] chat-songs catalogue unavailable:", failures.join(" | "));
  }
  return fallbackChatSongs();
}

/**
 * Merge two music lists, dropping unusable URLs (Cloudinary's 401 assets) and
 * duplicates, keeping the first entry for each audio URL.
 */
export function mergeMusicLibrary<T extends MusicLibraryItem>(
  primary: T[],
  secondary: T[] = [],
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...primary, ...secondary]) {
    const url = typeof item.audio_url === "string" ? item.audio_url.trim() : "";
    if (!url || isBrokenMusicUrl(url)) continue;
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}
