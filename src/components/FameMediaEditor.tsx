import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronLeft,
  Crop as CropIcon,
  FlipHorizontal2,
  Loader2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";
import { getMediaKind } from "@/lib/mediaFile";
import { fetchBunnyChatSongs, mergeMusicLibrary } from "@/lib/bunnyMusic";

export interface EditorMusicSelection {
  id: string | null;
  title: string;
  artist: string | null;
  audio_url: string | null;
}

export interface EditorTextLayer {
  value: string;
  color: string;
  font: string;
  size: number;
  /** Normalised (0–1) centre of the text inside the finished frame. */
  x: number;
  y: number;
}

export interface EditorSticker {
  id: string;
  emoji: string;
  /** Normalised (0–1) centre of the sticker inside the finished frame. */
  x: number;
  y: number;
  /** Sticker height as a percentage of the frame width. */
  size: number;
}

/**
 * A description of the edits. Photos are baked into a fresh JPEG, videos keep
 * their bytes (a WebView cannot re-encode them) and carry this description so
 * the caption screen and the published post can render the same look.
 */
export interface MediaEditorOverlay {
  aspect: number | null;
  filterCss: string;
  text: EditorTextLayer | null;
  stickers: EditorSticker[];
}

export interface MediaEditorResult {
  file: File;
  kind: "image" | "video";
  music: EditorMusicSelection | null;
  /** Non-destructive edit description (required for videos, optional for photos). */
  overlay: MediaEditorOverlay | null;
  /** Edited first frame of a video, used as its thumbnail. */
  poster: File | null;
}

interface FameMediaEditorProps {
  isOpen: boolean;
  file: File | null;
  onClose: () => void;
  onDone: (result: MediaEditorResult) => void;
}

type EditorTab = "crop" | "edit" | "filters" | "text" | "stickers" | "music";
type CropHandle = "nw" | "ne" | "sw" | "se" | "move";

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };

const TABS: { id: EditorTab; label: string; Icon: typeof CropIcon }[] = [
  { id: "crop", label: "Crop", Icon: CropIcon },
  { id: "edit", label: "Edit", Icon: SlidersHorizontal },
  { id: "filters", label: "Filters", Icon: Sparkles },
  { id: "text", label: "Text", Icon: Type },
  { id: "stickers", label: "Stickers", Icon: Smile },
  { id: "music", label: "Music", Icon: Music2 },
];

const ASPECTS: { id: string; label: string; ratio: number | null }[] = [
  { id: "original", label: "Free", ratio: null },
  { id: "square", label: "1:1", ratio: 1 },
  { id: "portrait", label: "4:5", ratio: 4 / 5 },
  { id: "story", label: "9:16", ratio: 9 / 16 },
  { id: "landscape", label: "16:9", ratio: 16 / 9 },
  { id: "classic", label: "3:2", ratio: 3 / 2 },
];

const FILTERS: { id: string; label: string; css: string }[] = [
  { id: "original", label: "Original", css: "" },
  { id: "vivid", label: "Vivid", css: "saturate(1.42) contrast(1.08)" },
  { id: "warm", label: "Warm", css: "sepia(0.24) saturate(1.16)" },
  { id: "soft", label: "Soft", css: "brightness(1.06) contrast(0.94) saturate(0.9)" },
  { id: "cool", label: "Cool", css: "hue-rotate(-8deg) saturate(1.06) brightness(1.02)" },
  { id: "film", label: "Film", css: "sepia(0.35) contrast(1.12) saturate(0.9)" },
  { id: "fade", label: "Fade", css: "saturate(0.82) contrast(0.9) brightness(1.06)" },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.32) brightness(0.95)" },
];

const TEXT_COLORS = ["#ffffff", "#0f172a", "#FF3B4D", "#FFD166", "#7CFFB2", "#B794F6"];

const TEXT_FONTS: { id: string; label: string; weight: number; family: string }[] = [
  { id: "bold", label: "Bold", weight: 800, family: '"Helvetica Neue", system-ui, -apple-system, "Segoe UI", sans-serif' },
  { id: "serif", label: "Serif", weight: 600, family: 'Georgia, "Times New Roman", serif' },
  { id: "hand", label: "Handwriting", weight: 700, family: '"Caveat", cursive' },
  { id: "mono", label: "Mono", weight: 600, family: '"SFMono-Regular", Menlo, Consolas, monospace' },
];

const STICKERS = ["❤️", "🔥", "✨", "😂", "😍", "🙌", "🎉", "💫", "😎", "🥰", "💯", "🌸", "☀️", "🌙", "⭐", "🍀"];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const fontById = (id: string) => TEXT_FONTS.find((entry) => entry.id === id) ?? TEXT_FONTS[0];

/** Font styling for an editor text layer, reused by the caption screen preview. */
export const editorFontStyle = (id: string) => {
  const font = fontById(id);
  return { fontFamily: font.family, fontWeight: font.weight };
};

const wrapLines = (ctx: CanvasRenderingContext2D, label: string, maxWidth: number) => {
  const words = label.split(/\s+/).filter(Boolean);
  if (!words.length) return [label];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
};

/**
 * FameFeed media editor: Crop → Edit → Filters → Text → Stickers → Music.
 *
 * Photos are baked into a fresh JPEG on "Done" so the dairy-notebook caption
 * screen previews exactly what the editor showed. Videos keep their bytes and
 * return an overlay description, because a WebView cannot re-encode them.
 */
const FameMediaEditor = ({ isOpen, file, onClose, onDone }: FameMediaEditorProps) => {
  const [kind, setKind] = useState<"image" | "video">("image");
  const [tab, setTab] = useState<EditorTab>("crop");
  const [aspectId, setAspectId] = useState("original");
  const [crop, setCrop] = useState<CropRect>(FULL_CROP);
  const [rotate, setRotate] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [filterId, setFilterId] = useState("original");
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [warmth, setWarmth] = useState(0);
  const [textValue, setTextValue] = useState("");
  const [textColor, setTextColor] = useState(TEXT_COLORS[0]);
  const [textFontId, setTextFontId] = useState(TEXT_FONTS[0].id);
  const [textSize, setTextSize] = useState(42);
  const [textPos, setTextPos] = useState({ x: 0.5, y: 0.82 });
  const [stickers, setStickers] = useState<EditorSticker[]>([]);
  const [activeStickerId, setActiveStickerId] = useState<string | null>(null);
  const [music, setMusic] = useState<EditorMusicSelection | null>(null);
  const [musicTracks, setMusicTracks] = useState<EditorMusicSelection[]>([]);
  const [musicLoading, setMusicLoading] = useState(false);
  const [previewTrackUrl, setPreviewTrackUrl] = useState<string | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [container, setContainer] = useState({ w: 0, h: 0 });

  const imageRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cropDragRef = useRef<{
    handle: CropHandle;
    startX: number;
    startY: number;
    rect: CropRect;
    stageW: number;
    stageH: number;
  } | null>(null);
  const layerDragRef = useRef<{
    target: { type: "text" } | { type: "sticker"; id: string };
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const activeFilter = useMemo(
    () => FILTERS.find((entry) => entry.id === filterId) ?? FILTERS[0],
    [filterId],
  );
  const activeAspect = useMemo(
    () => ASPECTS.find((entry) => entry.id === aspectId) ?? ASPECTS[0],
    [aspectId],
  );

  const cssFilter = useMemo(() => {
    const parts: string[] = [];
    if (activeFilter.css) parts.push(activeFilter.css);
    if (brightness) parts.push(`brightness(${(1 + brightness / 100).toFixed(3)})`);
    if (contrast) parts.push(`contrast(${(1 + contrast / 100).toFixed(3)})`);
    if (saturation) parts.push(`saturate(${(1 + saturation / 100).toFixed(3)})`);
    if (warmth) parts.push(`sepia(${(warmth / 220).toFixed(3)})`);
    return parts.length ? parts.join(" ") : "none";
  }, [activeFilter, brightness, contrast, saturation, warmth]);

  const textLayer = useMemo<EditorTextLayer | null>(() => {
    const value = textValue.trim();
    if (!value) return null;
    return { value, color: textColor, font: textFontId, size: textSize, x: textPos.x, y: textPos.y };
  }, [textColor, textFontId, textPos.x, textPos.y, textSize, textValue]);

  const activeTextFont = fontById(textFontId);

  // Reset the whole editor for every newly handed file.
  useEffect(() => {
    if (!isOpen || !file) return;
    setTab("crop");
    setAspectId("original");
    setCrop(FULL_CROP);
    setRotate(0);
    setFlipH(false);
    setFilterId("original");
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setWarmth(0);
    setTextValue("");
    setTextColor(TEXT_COLORS[0]);
    setTextFontId(TEXT_FONTS[0].id);
    setTextSize(42);
    setTextPos({ x: 0.5, y: 0.82 });
    setStickers([]);
    setActiveStickerId(null);
    setMusic(null);
    setPreviewTrackUrl(null);
    setVideoReady(false);
    setLoadError(null);
    setSaving(false);
    setMediaSize(null);

    const nextKind = getMediaKind(file) === "video" ? "video" : "image";
    setKind(nextKind);

    const url = URL.createObjectURL(file);
    setMediaUrl(url);

    if (nextKind === "image") {
      imageRef.current = null;
      const img = new Image();
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) {
          setLoadError("This photo could not be opened for editing.");
          return;
        }
        imageRef.current = img;
        setMediaSize({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => setLoadError("This photo could not be opened for editing.");
      img.src = url;
    }

    return () => {
      imageRef.current = null;
      URL.revokeObjectURL(url);
    };
  }, [file, isOpen]);

  // Caveat is the app's handwriting font; load it once for text layers.
  useEffect(() => {
    if (!isOpen) return;
    const id = "create-post-handwriting-font";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Caveat:wght@400;500;600;700&display=swap";
    document.head.append(link);
  }, [isOpen]);

  // Music library: the Bunny Storage `chat-songs/` folder, then any extra
  // curated rows. Cloudinary URLs answer 401, so the merge skips them.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setMusicLoading(true);
    void (async () => {
      const bunnyTracks: EditorMusicSelection[] = (await fetchBunnyChatSongs()).map((track) => ({
        id: track.id,
        title: track.title,
        artist: track.artist,
        audio_url: track.audio_url,
      }));
      if (cancelled) return;
      const { data } = await supabase
        .from("reel_music_tracks")
        .select("id, title, artist, audio_url")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(24);
      if (cancelled) return;
      setMusicTracks(mergeMusicLibrary(bunnyTracks, (data || []) as EditorMusicSelection[]));
      setMusicLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Track the stage box so the preview, the crop overlay and the draggable
  // layers all use the same pixel geometry.
  useEffect(() => {
    if (!isOpen) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      // clientWidth includes the padding, so subtract it to keep the stage
      // exactly inside the free area.
      const style = window.getComputedStyle(el);
      const paddingX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const paddingY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      setContainer({
        w: Math.max(0, el.clientWidth - paddingX),
        h: Math.max(0, el.clientHeight - paddingY),
      });
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) return;
    const audio = audioRef.current;
    if (audio) audio.pause();
    setPreviewTrackUrl(null);
  }, [isOpen]);

  const stoppingAudio = () => {
    const audio = audioRef.current;
    if (audio) audio.pause();
    setPreviewTrackUrl(null);
  };

  const rotatedSwap = kind === "image" && Math.abs(rotate % 180) === 90;
  const baseW = mediaSize ? (rotatedSwap ? mediaSize.height : mediaSize.width) : 16;
  const baseH = mediaSize ? (rotatedSwap ? mediaSize.width : mediaSize.height) : 9;
  const baseAspect = baseW / baseH;

  // While the crop tab is open the stage shows the whole frame and the handles
  // cut it; everywhere else it shows the result of the crop.
  const effectiveCrop = tab === "crop" ? FULL_CROP : crop;
  const frameAspect = clamp((effectiveCrop.w * baseW) / (effectiveCrop.h * baseH), 0.2, 5);

  const availableW = container.w || 320;
  const availableH = container.h || 320;
  const stageW = Math.max(40, Math.min(availableW, availableH * frameAspect));
  const stageH = Math.max(40, stageW / frameAspect);

  const snapCropToAspect = useCallback(
    (ratio: number | null, dimsW: number, dimsH: number) => {
      if (!ratio || !dimsW || !dimsH) {
        setCrop(FULL_CROP);
        return;
      }
      const aspect = dimsW / dimsH;
      if (aspect > ratio) {
        const w = (ratio / aspect) * 1;
        setCrop({ x: (1 - w) / 2, y: 0, w, h: 1 });
      } else {
        const h = aspect / ratio;
        setCrop({ x: 0, y: (1 - h) / 2, w: 1, h });
      }
    },
    [],
  );

  const setAspect = (nextAspectId: string) => {
    setAspectId(nextAspectId);
    const entry = ASPECTS.find((candidate) => candidate.id === nextAspectId);
    snapCropToAspect(entry?.ratio ?? null, baseW, baseH);
  };

  const renderToCanvas = useCallback(
    (target: HTMLCanvasElement, maxSize: number, options: { crop: boolean; bake: boolean }) => {
      const source: CanvasImageSource | null = kind === "video" ? videoRef.current : imageRef.current;
      if (!source || !mediaSize || !mediaSize.width || !mediaSize.height) return false;

      const swap = kind === "image" && Math.abs(rotate % 180) === 90;
      const bufferW = Math.max(1, Math.round(swap ? mediaSize.height : mediaSize.width));
      const bufferH = Math.max(1, Math.round(swap ? mediaSize.width : mediaSize.height));

      const buffer = document.createElement("canvas");
      buffer.width = bufferW;
      buffer.height = bufferH;
      const bufferCtx = buffer.getContext("2d");
      if (!bufferCtx) return false;
      bufferCtx.translate(bufferW / 2, bufferH / 2);
      bufferCtx.rotate(((rotate % 360) * Math.PI) / 180);
      bufferCtx.scale(flipH ? -1 : 1, 1);
      bufferCtx.drawImage(source, -mediaSize.width / 2, -mediaSize.height / 2, mediaSize.width, mediaSize.height);

      const rect = options.crop ? crop : FULL_CROP;
      const cropX = clamp(Math.round(rect.x * bufferW), 0, bufferW - 1);
      const cropY = clamp(Math.round(rect.y * bufferH), 0, bufferH - 1);
      const cropW = clamp(Math.round(rect.w * bufferW), 1, bufferW);
      const cropH = clamp(Math.round(rect.h * bufferH), 1, bufferH);

      const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
      const outW = Math.max(1, Math.round(cropW * scale));
      const outH = Math.max(1, Math.round(cropH * scale));
      target.width = outW;
      target.height = outH;
      const ctx = target.getContext("2d");
      if (!ctx) return false;

      ctx.clearRect(0, 0, outW, outH);
      if ("filter" in ctx) ctx.filter = cssFilter;
      ctx.drawImage(buffer, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      if ("filter" in ctx) ctx.filter = "none";

      if (options.bake) {
        stickers.forEach((sticker) => {
          const px = Math.max(10, (outW * sticker.size) / 100);
          ctx.font = `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(sticker.emoji, sticker.x * outW, sticker.y * outH);
        });

        if (textValue.trim()) {
          const font = fontById(textFontId);
          const maxWidth = outW * 0.88;
          let px = clamp((outW * (textSize / 100) * 0.16), 11, outW * 0.4);
          const fontFor = (size: number) => `${font.weight} ${size}px ${font.family}`;
          ctx.font = fontFor(px);
          const words = textValue.trim().split(/\s+/).filter(Boolean);
          for (const word of words) {
            while (px > 10 && ctx.measureText(word).width > maxWidth) {
              px -= 2;
              ctx.font = fontFor(px);
            }
          }
          const lines = wrapLines(ctx, textValue.trim(), maxWidth);
          const lineHeight = px * 1.14;
          const blockTop = textPos.y * outH - (lines.length * lineHeight) / 2;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = textColor;
          ctx.shadowColor = "rgba(0,0,0,0.5)";
          ctx.shadowBlur = Math.max(4, px * 0.3);
          ctx.shadowOffsetY = Math.max(1, px * 0.05);
          lines.forEach((line, index) => {
            ctx.fillText(line, textPos.x * outW, blockTop + lineHeight * (index + 0.5), maxWidth);
          });
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
        }
      }
      return true;
    },
    [
      crop,
      cssFilter,
      flipH,
      kind,
      mediaSize,
      rotate,
      stickers,
      textColor,
      textFontId,
      textPos.x,
      textPos.y,
      textSize,
      textValue,
    ],
  );

  // Live canvas preview for photos (full frame on the crop tab, result elsewhere).
  useEffect(() => {
    if (!isOpen || kind !== "image") return;
    const canvas = canvasRef.current;
    if (!canvas || !mediaSize) return;
    renderToCanvas(canvas, 1080, { crop: tab !== "crop", bake: tab !== "crop" });
  }, [isOpen, kind, mediaSize, renderToCanvas, tab]);

  const startCropDrag = (event: React.PointerEvent<HTMLElement>, handle: CropHandle) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    cropDragRef.current = {
      handle,
      startX: event.clientX,
      startY: event.clientY,
      rect: { ...crop },
      stageW: rect.width || 1,
      stageH: rect.height || 1,
    };
  };

  const moveCropDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    event.preventDefault();
    const dx = (event.clientX - drag.startX) / drag.stageW;
    const dy = (event.clientY - drag.startY) / drag.stageH;
    const start = drag.rect;
    const MIN = 0.12;

    if (drag.handle === "move") {
      setCrop({
        ...start,
        x: clamp(start.x + dx, 0, 1 - start.w),
        y: clamp(start.y + dy, 0, 1 - start.h),
      });
      return;
    }

    const anchorX = drag.handle.includes("w") ? start.x + start.w : start.x;
    const anchorY = drag.handle.includes("n") ? start.y + start.h : start.y;
    const pointerX = clamp(
      (drag.handle.includes("w") ? start.x : start.x + start.w) + dx,
      0,
      1,
    );
    const pointerY = clamp(
      (drag.handle.includes("n") ? start.y : start.y + start.h) + dy,
      0,
      1,
    );

    let width = Math.abs(pointerX - anchorX);
    let height = Math.abs(pointerY - anchorY);
    const maxW = drag.handle.includes("w") ? anchorX : 1 - anchorX;
    const maxH = drag.handle.includes("n") ? anchorY : 1 - anchorY;
    width = clamp(width, MIN, Math.max(MIN, maxW));
    height = clamp(height, MIN, Math.max(MIN, maxH));

    if (activeAspect.ratio) {
      const k = baseAspect / activeAspect.ratio;
      if (width * k > height) {
        height = clamp(width * k, MIN, maxH);
        width = height / k;
      } else {
        width = clamp(height / k, MIN, maxW);
        height = width * k;
      }
    }

    setCrop({
      x: drag.handle.includes("w") ? anchorX - width : anchorX,
      y: drag.handle.includes("n") ? anchorY - height : anchorY,
      w: clamp(width, MIN, 1),
      h: clamp(height, MIN, 1),
    });
  };

  const endCropDrag = () => {
    cropDragRef.current = null;
  };

  const startLayerDrag = (
    event: React.PointerEvent<HTMLElement>,
    target: { type: "text" } | { type: "sticker"; id: string },
    origin: { x: number; y: number },
  ) => {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    layerDragRef.current = {
      target,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
    };
    if (target.type === "sticker") setActiveStickerId(target.id);
  };

  const moveLayerDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = layerDragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    const x = clamp(drag.originX + (event.clientX - drag.startX) / (rect.width || 1), 0.04, 0.96);
    const y = clamp(drag.originY + (event.clientY - drag.startY) / (rect.height || 1), 0.05, 0.95);
    if (drag.target.type === "text") {
      setTextPos({ x, y });
    } else {
      setStickers((items) =>
        items.map((item) => (item.id === drag.target.id ? { ...item, x, y } : item)),
      );
    }
  };

  const endLayerDrag = () => {
    layerDragRef.current = null;
  };

  const buildOverlay = (): MediaEditorOverlay => ({
    aspect: activeAspect.ratio,
    filterCss: cssFilter,
    text: textLayer,
    stickers,
  });

  const handleDone = async () => {
    if (!file || saving) return;
    setSaving(true);
    const overlay = buildOverlay();
    try {
      if (kind === "image") {
        const canvas = document.createElement("canvas");
        if (renderToCanvas(canvas, 1800, { crop: true, bake: true })) {
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.92),
          );
          if (blob) {
            const baseName = file.name.replace(/\.[^.]+$/, "") || "flicks-media";
            const edited = new File([blob], `${baseName}-edited.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            });
            onDone({ file: edited, kind: "image", music, overlay, poster: null });
            return;
          }
        }
        onDone({ file, kind: "image", music, overlay, poster: null });
        return;
      }

      // Video: capture an edited poster frame; the video itself stays untouched.
      let poster: File | null = null;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        const canvas = document.createElement("canvas");
        if (renderToCanvas(canvas, 1080, { crop: true, bake: true })) {
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.9),
          );
          if (blob) {
            const baseName = file.name.replace(/\.[^.]+$/, "") || "flicks-video";
            poster = new File([blob], `${baseName}-poster.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            });
          }
        }
      }
      onDone({ file, kind: "video", music, overlay, poster });
    } catch (err) {
      console.error("[FameMediaEditor] Could not bake the edit:", err);
      toast.error("The edit could not be saved. Your original media was kept.");
      onDone({ file, kind, music, overlay, poster: null });
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  const ready = Boolean(mediaSize) && (kind === "image" || videoReady);
  const textFontPx = (stageW * (textSize / 100) * 0.16) || 16;

  const overlayLayers =
    tab !== "crop" && ready ? (
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {textLayer && (
          <span
            role="button"
            tabIndex={0}
            aria-label="Drag caption text"
            data-testid="editor-text-layer"
            onPointerDown={(event) => startLayerDrag(event, { type: "text" }, textPos)}
            onPointerMove={moveLayerDrag}
            onPointerUp={endLayerDrag}
            onPointerCancel={endLayerDrag}
            className="pointer-events-auto absolute cursor-grab select-none active:cursor-grabbing"
            style={{
              left: `${textPos.x * 100}%`,
              top: `${textPos.y * 100}%`,
              transform: "translate(-50%, -50%)",
              color: textColor,
              fontFamily: activeTextFont.family,
              fontWeight: activeTextFont.weight,
              fontSize: textFontPx,
              lineHeight: 1.14,
              maxWidth: "88%",
              textAlign: "center",
              whiteSpace: "pre-wrap",
              textShadow: "0 2px 10px rgba(0,0,0,0.55)",
              touchAction: "none",
            }}
          >
            {textValue.trim()}
          </span>
        )}
        {stickers.map((sticker) => (
          <span
            key={sticker.id}
            role="button"
            tabIndex={0}
            aria-label={`Drag sticker ${sticker.emoji}`}
            onPointerDown={(event) => startLayerDrag(event, { type: "sticker", id: sticker.id }, sticker)}
            onPointerMove={moveLayerDrag}
            onPointerUp={endLayerDrag}
            onPointerCancel={endLayerDrag}
            className={`pointer-events-auto absolute cursor-grab select-none active:cursor-grabbing ${
              activeStickerId === sticker.id ? "rounded-xl ring-2 ring-white/80" : ""
            }`}
            style={{
              left: `${sticker.x * 100}%`,
              top: `${sticker.y * 100}%`,
              transform: "translate(-50%, -50%)",
              fontSize: (stageW * sticker.size) / 100,
              lineHeight: 1,
              touchAction: "none",
            }}
          >
            {sticker.emoji}
          </span>
        ))}
      </div>
    ) : null;

  const cropOverlay =
    tab === "crop" && ready ? (
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          role="presentation"
          onPointerDown={(event) => startCropDrag(event, "move")}
          onPointerMove={moveCropDrag}
          onPointerUp={endCropDrag}
          onPointerCancel={endCropDrag}
          className="pointer-events-auto absolute border border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
            touchAction: "none",
            cursor: "move",
          }}
          data-testid="editor-crop-box"
        >
          {(["nw", "ne", "sw", "se"] as CropHandle[]).map((handle) => (
            <span
              key={handle}
              role="presentation"
              onPointerDown={(event) => startCropDrag(event, handle)}
              onPointerMove={moveCropDrag}
              onPointerUp={endCropDrag}
              onPointerCancel={endCropDrag}
              data-testid={`editor-crop-handle-${handle}`}
              className="absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#9f1239] bg-white shadow-md"
              style={{
                left: handle.includes("w") ? 0 : "100%",
                top: handle.includes("n") ? 0 : "100%",
                touchAction: "none",
                cursor: `${handle}-resize`,
              }}
            />
          ))}
        </div>
      </div>
    ) : null;

  const stage =
    loadError && kind === "image" ? (
      <p className="max-w-[18rem] text-center text-sm font-semibold text-rose-300">{loadError}</p>
    ) : (
      <div
        ref={stageRef}
        className="relative overflow-hidden rounded-2xl bg-black shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
        style={{ width: stageW, height: stageH }}
        data-testid="editor-stage"
      >
        {kind === "video" ? (
          <video
            ref={videoRef}
            src={mediaUrl ?? undefined}
            className="absolute"
            style={{
              left: `${(-effectiveCrop.x * stageW) / effectiveCrop.w}px`,
              top: `${(-effectiveCrop.y * stageH) / effectiveCrop.h}px`,
              width: stageW / effectiveCrop.w,
              height: stageH / effectiveCrop.h,
              objectFit: "cover",
              filter: cssFilter,
            }}
            muted
            loop
            playsInline
            autoPlay
            onLoadedMetadata={() => {
              const video = videoRef.current;
              if (!video || !video.videoWidth || !video.videoHeight) {
                setLoadError("This video could not be opened for editing.");
                return;
              }
              setMediaSize({ width: video.videoWidth, height: video.videoHeight });
              setVideoReady(true);
              void video.play().catch(() => undefined);
            }}
            onError={() => setLoadError("This video could not be opened for editing.")}
            data-testid="editor-preview-video"
          />
        ) : (
          <canvas
            ref={canvasRef}
            data-testid="editor-preview-canvas"
            className="block h-full w-full"
          />
        )}

        {!ready && (
          <div className="absolute inset-0 grid place-items-center bg-black/40">
            <Loader2 size={26} className="animate-spin text-white/70" />
          </div>
        )}

        {overlayLayers}
        {cropOverlay}

        {kind === "video" && ready && (
          <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-white/80">
            Video
          </span>
        )}
      </div>
    );

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex flex-col bg-[#08080c] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Edit media"
      data-testid="fame-media-editor"
    >
      <header
        className="flex flex-none items-center gap-2 border-b border-white/10 px-2 pb-2"
        style={{ paddingTop: "max(1.5rem, calc(env(safe-area-inset-top, 0px) + 0.35rem))" }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel and go back"
          data-testid="button-editor-back"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition hover:bg-white/10 active:scale-90"
        >
          <ChevronLeft size={24} strokeWidth={2.4} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[15px] font-black leading-tight">
            {kind === "video" ? "Edit video" : "Edit photo"}
          </p>
          <p className="truncate text-[10px] font-medium text-white/45">
            Crop · Edit · Filters · Text · Stickers · Music
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDone()}
          disabled={saving || !ready}
          data-testid="button-editor-done"
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#9f1239] px-4 text-[13px] font-black text-white shadow-[0_8px_20px_rgba(159,18,57,0.45)] transition active:scale-95 disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} strokeWidth={3} />}
          Done
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <div
          ref={containerRef}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 py-2"
        >
          {stage}
        </div>

        <div className="flex-none border-t border-white/10 bg-[#121219] pb-[max(0.4rem,env(safe-area-inset-bottom))]">
          <div className="max-h-[40dvh] min-h-[8.5rem] overflow-y-auto overscroll-contain px-4 pt-3">
            {tab === "crop" && (
              <div className="space-y-3">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/45">
                  Aspect ratio
                </p>
                <div className="flex flex-wrap gap-2">
                  {ASPECTS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setAspect(entry.id)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                        aspectId === entry.id
                          ? "bg-rose-500 text-white"
                          : "bg-white/10 text-white/70 hover:bg-white/15"
                      }`}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] font-medium text-white/40">
                  Drag the corners to cut the frame, drag inside to move it.
                </p>
                {kind === "image" && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setRotate((value) => (value + 270) % 360)}
                      className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-[11px] font-bold text-white/80 active:scale-95"
                    >
                      <RotateCcw size={14} /> Left
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotate((value) => (value + 90) % 360)}
                      className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-[11px] font-bold text-white/80 active:scale-95"
                    >
                      <RotateCw size={14} /> Right
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipH((value) => !value)}
                      aria-pressed={flipH}
                      className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-bold active:scale-95 ${
                        flipH ? "bg-rose-500 text-white" : "bg-white/10 text-white/80"
                      }`}
                    >
                      <FlipHorizontal2 size={14} /> Flip
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAspectId("original");
                        setCrop(FULL_CROP);
                        setRotate(0);
                        setFlipH(false);
                      }}
                      className="ml-auto rounded-full bg-white/10 px-3 py-2 text-[11px] font-bold text-white/70 active:scale-95"
                    >
                      Reset
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === "edit" && (
              <div className="space-y-3">
                {[
                  { label: "Brightness", value: brightness, set: setBrightness },
                  { label: "Contrast", value: contrast, set: setContrast },
                  { label: "Saturation", value: saturation, set: setSaturation },
                  { label: "Warmth", value: warmth, set: setWarmth },
                ].map(({ label, value, set }) => (
                  <label key={label} className="flex items-center gap-3">
                    <span className="w-20 shrink-0 text-[11px] font-bold text-white/60">{label}</span>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      value={value}
                      onChange={(event) => set(Number(event.target.value))}
                      className="h-1.5 min-w-0 flex-1 accent-rose-500"
                      aria-label={label}
                    />
                    <span className="w-8 shrink-0 text-right text-[10px] font-bold tabular-nums text-white/45">
                      {value}
                    </span>
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setBrightness(0);
                    setContrast(0);
                    setSaturation(0);
                    setWarmth(0);
                  }}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/70"
                >
                  Reset adjustments
                </button>
              </div>
            )}

            {tab === "filters" && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {FILTERS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setFilterId(entry.id)}
                    className={`flex w-[4.25rem] shrink-0 flex-col items-center gap-1.5 rounded-xl p-1.5 transition ${
                      filterId === entry.id ? "bg-white/15 ring-1 ring-rose-400" : "bg-white/[0.06]"
                    }`}
                  >
                    <span
                      className="block h-14 w-full overflow-hidden rounded-lg bg-white/10"
                      style={{
                        backgroundImage: "linear-gradient(135deg,#f97316,#db2777 45%,#4f46e5 100%)",
                        filter: entry.css || undefined,
                      }}
                    />
                    <span className="text-[10px] font-bold text-white/75">{entry.label}</span>
                  </button>
                ))}
              </div>
            )}

            {tab === "text" && (
              <div className="space-y-3">
                <input
                  type="text"
                  value={textValue}
                  onChange={(event) => setTextValue(event.target.value.slice(0, 80))}
                  placeholder="Type text on the photo, then drag it…"
                  className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-sm font-semibold text-white outline-none placeholder:text-white/35 focus:border-rose-400"
                  data-testid="input-editor-text"
                />
                <div className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-[10px] font-bold uppercase tracking-wide text-white/45">Font</span>
                  <div className="flex flex-wrap gap-1.5">
                    {TEXT_FONTS.map((font) => (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => setTextFontId(font.id)}
                        className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                          textFontId === font.id ? "bg-rose-500 text-white" : "bg-white/10 text-white/70"
                        }`}
                        style={{ fontFamily: font.family }}
                      >
                        {font.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-[10px] font-bold uppercase tracking-wide text-white/45">Colour</span>
                  <div className="flex gap-1.5">
                    {TEXT_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setTextColor(color)}
                        aria-label={`Text colour ${color}`}
                        className={`h-7 w-7 rounded-full border-2 transition ${
                          textColor === color ? "scale-105 border-rose-400" : "border-white/25"
                        }`}
                        style={{ background: color }}
                      />
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-[10px] font-bold uppercase tracking-wide text-white/45">Size</span>
                  <input
                    type="range"
                    min={14}
                    max={100}
                    value={textSize}
                    onChange={(event) => setTextSize(clamp(Number(event.target.value), 14, 100))}
                    className="h-1.5 min-w-0 flex-1 accent-rose-500"
                    aria-label="Text size"
                  />
                </label>
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-medium text-white/40">
                    Drag the text on the photo to place it.
                  </p>
                  {textValue.trim() && (
                    <button
                      type="button"
                      onClick={() => setTextValue("")}
                      className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/70"
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>
              </div>
            )}

            {tab === "stickers" && (
              <div className="space-y-3">
                <div className="grid grid-cols-8 gap-1.5">
                  {STICKERS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        const id = `sticker-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                        setStickers((items) => [
                          ...items,
                          { id, emoji, x: 0.5, y: 0.45, size: 24 },
                        ]);
                        setActiveStickerId(id);
                      }}
                      aria-label={`Add sticker ${emoji}`}
                      className="grid aspect-square place-items-center rounded-xl bg-white/[0.07] text-xl transition active:scale-90"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-medium text-white/40">
                    {stickers.length ? "Drag a sticker on the photo to move it." : "Tap a sticker to place it."}
                  </p>
                  {stickers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStickers([]);
                        setActiveStickerId(null);
                      }}
                      className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/70"
                    >
                      <Trash2 size={12} /> Clear all
                    </button>
                  )}
                </div>
              </div>
            )}

            {tab === "music" && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setMusic(null);
                    stoppingAudio();
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                    music ? "bg-white/[0.06]" : "bg-rose-500/20 ring-1 ring-rose-400"
                  }`}
                >
                  <span className="text-[12px] font-bold text-white/80">No music</span>
                  {!music && <Check size={15} className="text-rose-400" />}
                </button>
                {musicLoading ? (
                  <p className="flex items-center gap-2 px-1 py-2 text-[11px] font-semibold text-white/45">
                    <Loader2 size={13} className="animate-spin" /> Loading tracks…
                  </p>
                ) : musicTracks.length === 0 ? (
                  <p className="px-1 py-2 text-[11px] font-semibold text-white/45">
                    No tracks available right now. You can still add music on the caption screen.
                  </p>
                ) : (
                  musicTracks.map((track) => {
                    const selected = Boolean(music && music.audio_url === track.audio_url);
                    const previewing = Boolean(
                      previewTrackUrl && track.audio_url && previewTrackUrl === track.audio_url,
                    );
                    return (
                      <div
                        key={track.audio_url || track.title}
                        className={`flex w-full items-center gap-2 rounded-xl px-2 py-2 transition ${
                          selected ? "bg-rose-500/20 ring-1 ring-rose-400" : "bg-white/[0.06]"
                        }`}
                      >
                        {track.audio_url && (
                          <button
                            type="button"
                            aria-label={previewing ? `Pause ${track.title}` : `Preview ${track.title}`}
                            onClick={() => {
                              if (previewing) {
                                stoppingAudio();
                                return;
                              }
                              setPreviewTrackUrl(track.audio_url);
                            }}
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 active:scale-90"
                          >
                            {previewing ? <Pause size={13} /> : <Play size={13} />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setMusic({
                              id: track.id ?? null,
                              title: track.title,
                              artist: track.artist ?? null,
                              audio_url: track.audio_url ?? null,
                            });
                            stoppingAudio();
                          }}
                          className="min-w-0 flex-1 rounded-lg px-1 py-1 text-left"
                        >
                          <span className="block truncate text-[12px] font-bold text-white">{track.title}</span>
                          <span className="block truncate text-[10px] font-medium text-white/45">
                            {track.artist || "Flicks India"}
                          </span>
                        </button>
                        {selected && <Check size={15} className="shrink-0 text-rose-400" />}
                      </div>
                    );
                  })
                )}
                {previewTrackUrl && (
                  <audio
                    ref={audioRef}
                    src={previewTrackUrl}
                    autoPlay
                    onEnded={() => setPreviewTrackUrl(null)}
                    className="hidden"
                  />
                )}
              </div>
            )}
          </div>

          <div className="mt-1 grid grid-cols-6 gap-1 border-t border-white/10 px-2 pt-2">
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-pressed={tab === id}
                data-testid={`button-editor-tab-${id}`}
                className={`flex flex-col items-center gap-1 rounded-xl py-1.5 transition ${
                  tab === id ? "bg-white/10 text-rose-400" : "text-white/55 active:scale-95"
                }`}
              >
                <Icon size={19} />
                <span className="text-[9px] font-bold">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default FameMediaEditor;
