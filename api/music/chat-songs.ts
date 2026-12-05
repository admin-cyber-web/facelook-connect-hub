export const config = {
  runtime: 'edge',
};

/**
 * List the curated songs inside the `chat-songs/` folder of the Bunny Storage
 * zone (`flicks-india-storage`) and return them as playable tracks.
 *
 * The public pull zone cannot be browsed (directory listings answer 404), so
 * the folder is read through the storage API with the server-side key and every
 * file is then served from the CDN pull zone. Tracks previously referenced from
 * Cloudinary now answer 401, which is why the app reads this folder instead.
 *
 * If the key is missing or Bunny is unreachable, a curated list of the files the
 * app already streams is returned so the picker is never empty.
 */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const jsonResponse = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200
        ? 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400'
        : 'no-store',
      ...corsHeaders,
    },
  });

const STORAGE_API_ROOT = 'https://storage.bunnycdn.com';
const DEFAULT_STORAGE_ZONE = 'flicks-india-storage';
const DEFAULT_PULL_ZONE = 'https://flicksindiacdn.b-cdn.net';
const SONG_FOLDER = 'chat-songs';

const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac'];

/** Files already streamed by the app; used when the folder cannot be listed. */
const FALLBACK_SONG_FILES = [
  'Alfaaz Hamza Malik x Zain Zohaib Official Visualiser.mp3',
  'Guzarish.mp3',
  'JUST_A_BOY_DrINsaNE_official.mp3',
];

type BunnyStorageObject = {
  ObjectName?: string;
  IsDirectory?: boolean;
  Length?: number;
  LastChanged?: string;
};

type ChatSongTrack = {
  id: string;
  title: string;
  artist: string;
  audio_url: string;
  size: number | null;
  updated_at: string | null;
};

/** Encode each path segment, keeping the folder separators. */
function encodePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function isAudioFile(name: string): boolean {
  const extension = name.split('.').pop()?.toLowerCase() || '';
  return AUDIO_EXTENSIONS.includes(extension);
}

/** "Guzarish.mp3" → "Guzarish", without upload/filename noise. */
function cleanSongTitle(fileName: string): string {
  let title = fileName.replace(/\.[a-z0-9]+$/i, '');
  title = title.replace(/_/g, ' ');
  title = title.replace(
    /\s*[([][^)\]]*\b(official|visualiser|visualizer|lyric|lyrics|audio|video)\b[^)\]]*[)\]]/gi,
    '',
  );
  title = title.replace(
    /\s*\b(official\s+(music\s+)?(video|audio|visualiser|visualizer|lyric\s+video))\s*$/i,
    '',
  );
  title = title.replace(/\s*\bofficial\b\s*$/i, '');
  return title.replace(/\s{2,}/g, ' ').trim() || fileName;
}

function toTrack(
  fileName: string,
  pullZone: string,
  meta: { size?: number | null; updatedAt?: string | null } = {},
): ChatSongTrack {
  const title = cleanSongTitle(fileName);
  const [maybeArtist, ...rest] = title.split(/\s+-\s+/);
  const hasArtist = rest.length > 0 && maybeArtist.length <= 40;
  return {
    id: `bunny-${encodePath(`${SONG_FOLDER}/${fileName}`)}`,
    title: hasArtist ? rest.join(' - ').trim() : title,
    artist: hasArtist ? maybeArtist.trim() : 'Chat Songs',
    audio_url: `${pullZone}/${encodePath(`${SONG_FOLDER}/${fileName}`)}`,
    size: typeof meta.size === 'number' ? meta.size : null,
    updated_at: meta.updatedAt || null,
  };
}

export default async function handler(req: Request) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'GET') {
    return jsonResponse({ success: false, message: 'Method not allowed' }, 405);
  }

  const storageZone = process.env.BUNNY_STORAGE_ZONE_NAME || DEFAULT_STORAGE_ZONE;
  const apiKey = process.env.BUNNY_STORAGE_API_KEY?.trim();
  const pullZone = (process.env.BUNNY_STORAGE_PULL_ZONE || DEFAULT_PULL_ZONE).replace(/\/+$/, '');

  let warning: string | null = null;
  let tracks: ChatSongTrack[] = [];

  if (!apiKey) {
    warning = 'Bunny Storage API key is not configured; using the curated chat-songs list.';
  } else {
    try {
      const listingUrl = `${STORAGE_API_ROOT}/${encodeURIComponent(storageZone)}/${encodePath(SONG_FOLDER)}/`;
      const response = await fetch(listingUrl, {
        headers: { AccessKey: apiKey, Accept: 'application/json' },
      });

      if (response.ok) {
        const objects = await response.json().catch(() => []);
        const files = (Array.isArray(objects) ? objects : [])
          .filter((item: BunnyStorageObject) => !item.IsDirectory && typeof item.ObjectName === 'string')
          .filter((item: BunnyStorageObject) => isAudioFile(item.ObjectName as string))
          .map((item: BunnyStorageObject) => ({
            name: item.ObjectName as string,
            size: typeof item.Length === 'number' ? item.Length : null,
            updatedAt: item.LastChanged || null,
          }))
          .sort((left, right) => left.name.localeCompare(right.name));

        tracks = files.map((file) =>
          toTrack(file.name, pullZone, { size: file.size, updatedAt: file.updatedAt }),
        );
      } else {
        warning = `Bunny Storage listing failed (${response.status}); using the curated chat-songs list.`;
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      warning = `Bunny Storage listing error (${message}); using the curated chat-songs list.`;
    }
  }

  if (!tracks.length) {
    tracks = FALLBACK_SONG_FILES.map((fileName) => toTrack(fileName, pullZone));
  }

  return jsonResponse(
    {
      success: true,
      folder: SONG_FOLDER,
      storageZone,
      pullZone,
      count: tracks.length,
      tracks,
      ...(warning ? { warning } : {}),
    },
    200,
  );
}
