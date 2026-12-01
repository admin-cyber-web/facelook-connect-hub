/**
 * Media file helpers for the Android/Capacitor WebView.
 *
 * Picking a video through the Android document picker often hands the WebView a
 * `File` whose `type` is empty or `application/octet-stream` (content:// URIs do
 * not always carry a MIME type) and whose name can be missing its extension.
 * Every composer branched on `file.type.startsWith("video/")`, so such a pick
 * was silently dropped: no preview, no upload, and the post published with only
 * its caption.
 *
 * These helpers resolve the real media kind from the declared MIME type, then
 * the file name, then the file signature, and re-wrap the file with a correct
 * type so previews render and Bunny Stream transcodes it correctly.
 */

export type MediaKind = "video" | "image" | "audio";

const EXTENSION_MIME: Record<string, string> = {
  // video
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  "3g2": "video/3gpp2",
  ogv: "video/ogg",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  ts: "video/mp2t",
  m2ts: "video/mp2t",
  // image
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  // audio
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
};

const KIND_FALLBACK_MIME: Record<MediaKind, string> = {
  video: "video/mp4",
  image: "image/jpeg",
  audio: "audio/mpeg",
};

const normalizeMime = (value?: string | null) =>
  (value || "").split(";")[0].trim().toLowerCase();

export function extensionOfFileName(name?: string | null): string {
  const clean = (name || "").split(/[?#]/, 1)[0].trim();
  const match = /\.([a-z0-9]{2,5})$/i.exec(clean);
  return match ? match[1].toLowerCase() : "";
}

export function mediaMimeFromFileName(name?: string | null): string {
  const extension = extensionOfFileName(name);
  return extension ? EXTENSION_MIME[extension] || "" : "";
}

export function mediaKindOfMime(mime?: string | null): MediaKind | null {
  const normalized = normalizeMime(mime);
  if (!normalized) return null;
  if (normalized.startsWith("video/")) return "video";
  if (normalized.startsWith("image/")) return "image";
  if (normalized.startsWith("audio/")) return "audio";
  if (normalized === "application/ogg") return "audio";
  return null;
}

/** Media kind from the declared MIME type, falling back to the file name. */
export function getMediaKind(file?: File | null): MediaKind | null {
  if (!file) return null;
  return mediaKindOfMime(file.type) ?? mediaKindOfMime(mediaMimeFromFileName(file.name));
}

/** Best MIME type for the file: declared type, then name, then "". */
export function resolveMediaMimeType(file?: File | null): string {
  if (!file) return "";
  const declared = normalizeMime(file.type);
  if (mediaKindOfMime(declared)) return declared;
  return mediaMimeFromFileName(file.name);
}

async function readHead(file: File, length = 64): Promise<Uint8Array> {
  const head = file.slice(0, length);
  if (typeof head.arrayBuffer === "function") {
    return new Uint8Array(await head.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(new Uint8Array((reader.result as ArrayBuffer) || new ArrayBuffer(0)));
    reader.onerror = () =>
      reject(reader.error || new Error("The file could not be read."));
    reader.readAsArrayBuffer(head);
  });
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.slice(start, end));

function kindFromSignature(bytes: Uint8Array): MediaKind | null {
  if (bytes.length < 12) return null;

  if (ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand.startsWith("M4A") || brand.startsWith("M4B")) return "audio";
    if (
      brand.startsWith("heic") ||
      brand.startsWith("heix") ||
      brand.startsWith("mif1") ||
      brand.startsWith("msf1") ||
      brand.startsWith("avif")
    ) {
      return "image";
    }
    // isom, mp42, qt, 3gp4, dash … are all video containers.
    return "video";
  }

  // Matroska / WebM
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "video";
  }

  if (ascii(bytes, 0, 4) === "RIFF") {
    const form = ascii(bytes, 8, 12);
    if (form === "AVI ") return "video";
    if (form === "WEBP") return "image";
    if (form === "WAVE") return "audio";
  }

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image";
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === "PNG") return "image";
  if (ascii(bytes, 0, 4) === "GIF8") return "image";
  if (ascii(bytes, 0, 4) === "OggS") return "audio";
  if (ascii(bytes, 0, 3) === "ID3") return "audio";
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio";
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01) {
    if (bytes[3] === 0xba || bytes[3] === 0xb3) return "video";
  }

  return null;
}

/** Media kind that also inspects the file signature when type and name say nothing. */
export async function detectMediaKind(file?: File | null): Promise<MediaKind | null> {
  if (!file) return null;
  const known = getMediaKind(file);
  if (known) return known;
  try {
    return kindFromSignature(await readHead(file));
  } catch (error) {
    console.warn("[mediaFile] Could not read the file signature:", file?.name, error);
    return null;
  }
}

function withExtension(name: string, mime: string): string {
  if (extensionOfFileName(name)) return name;
  const extension = Object.keys(EXTENSION_MIME).find(
    (candidate) => EXTENSION_MIME[candidate] === mime,
  );
  return extension ? `${name}.${extension}` : name;
}

/** Short, human-readable description of a picked file for error messages. */
export function describeMediaFile(file?: File | null): string {
  if (!file) return "the selected file";
  const name = (file.name || "").trim();
  const type = normalizeMime(file.type);
  const size = !file.size
    ? "0 KB"
    : file.size >= 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  const parts = [name ? `"${name}"` : "the selected file", size];
  if (type) parts.push(type);
  return parts.join(", ");
}

/**
 * Read the first bytes of the picked file.
 *
 * Android can hand the WebView a `content://` pick that looks fine (size, name
 * and type are there) but cannot actually be opened, because the permission
 * grant was not persisted. Reading is the only reliable proof that the video
 * bytes are available, so a failure here is reported with its real reason
 * instead of being treated as "unsupported file".
 */
async function readPickedHead(file: File, length = 64): Promise<Uint8Array> {
  try {
    return await readHead(file, length);
  } catch (error) {
    const reason =
      (error instanceof Error && error.message) || String(error || "");
    throw new Error(
      `Android could not open ${describeMediaFile(file)} (${reason || "the app has no read permission for this file"}). Nothing was attached, so pick it again from Gallery/Files; if it keeps failing, copy the video into Downloads and choose it from there.`,
    );
  }
}

/**
 * Validate a picked file and return it with a correct MIME type and extension.
 * Throws a user-readable error when the file cannot be attached.
 */
export async function prepareMediaFile(file: File): Promise<File> {
  if (!file) {
    throw new Error("No media file was selected.");
  }
  if (!file.size) {
    throw new Error(
      `${describeMediaFile(file)} is empty (0 bytes), so Android could not read it. Please pick it again from Gallery/Files.`,
    );
  }

  const head = await readPickedHead(file);
  const kind = getMediaKind(file) ?? kindFromSignature(head);
  if (!kind) {
    throw new Error(
      `${describeMediaFile(file)} is not a photo, video or audio file this app can attach: its type, name and file signature were all unrecognised. Please pick it again from Gallery/Files.`,
    );
  }

  const mime = resolveMediaMimeType(file) || KIND_FALLBACK_MIME[kind];
  const name = withExtension(file.name || `${kind}-${Date.now()}`, mime);

  if (normalizeMime(file.type) === mime && name === file.name) {
    return file;
  }

  try {
    return new File([file], name, {
      type: mime,
      lastModified: file.lastModified || Date.now(),
    });
  } catch (error) {
    // Older WebViews can reject the File constructor; the original file keeps
    // its bytes and is still uploadable.
    console.warn("[mediaFile] Could not re-wrap the selected file:", error);
    return file;
  }
}

/**
 * Validate that a picked file is really a video (a photo picked through the
 * video button must not be uploaded as one), then normalise it for preview and
 * Bunny Stream metadata.
 */
export async function prepareVideoFile(file: File): Promise<File> {
  const prepared = await prepareMediaFile(file);
  const kind = getMediaKind(prepared);
  if (kind !== "video") {
    throw new Error(
      `${describeMediaFile(prepared)} is ${kind === "audio" ? "an audio file" : kind === "image" ? "a photo" : "an unknown file"}, not a video. Choose a video from Gallery/Files.`,
    );
  }
  return prepared;
}

export function mediaAttachmentError(error: unknown, fallback = "the file could not be read."): string {
  const message = error instanceof Error ? error.message : String(error || "");
  return message.trim() || fallback;
}
