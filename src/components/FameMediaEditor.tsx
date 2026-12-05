import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Crop as CropIcon,
  FlipHorizontal2,
  Loader2,
  Music2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";

export interface EditorMusicSelection {
  id: string | null;
  title: string;
  artist: string | null;
  audio_url: string | null;
}

export interface MediaEditorResult {
  file: File;
  music: EditorMusicSelection | null;
}

interface FameMediaEditorProps {
  isOpen: boolean;
  file: File | null;
  onClose: () => void;
  onDone: (result: MediaEditorResult) => void;
}

type EditorTab = "crop" | "edit" | "filters" | "text" | "music";
type TextPosition = "top" | "center" | "bottom";

const TABS: { id: EditorTab; label: string; Icon: typeof CropIcon }[] = [
  { id: "crop", label: "Crop", Icon: CropIcon },
  { id: "edit", label: "Edit", Icon: SlidersHorizontal },
  { id: "filters", label: "Filters", Icon: Sparkles },
  { id: "text", label: "Text", Icon: Type },
  { id: "music", label: "Music", Icon: Music2 },
];

const ASPECTS: { id: string; label: string; ratio: number | null }[] = [
  { id: "original", label: "Original", ratio: null },
  { id: "square", label: "1:1", ratio: 1 },
  { id: "portrait", label: "4:5", ratio: 4 / 5 },
  { id: "story", label: "9:16", ratio: 9 / 16 },
  { id: "landscape", label: "16:9", ratio: 16 / 9 },
  { id: "classic", label: "3:2", ratio: 3 / 2 },
];

const FILTERS: { id: string; label: string; css: string }[] = [
  { id: "original", label: "Original", css: "" },
  { id: "warm", label: "Warm", css: "sepia(0.22) saturate(1.16)" },
  { id: "cool", label: "Cool", css: "hue-rotate(-8deg) saturate(1.06) brightness(1.02)" },
  { id: "vivid", label: "Vivid", css: "saturate(1.45) contrast(1.08)" },
  { id: "film", label: "Film", css: "sepia(0.35) contrast(1.12) saturate(0.9)" },
  { id: "fade", label: "Fade", css: "saturate(0.82) contrast(0.9) brightness(1.06)" },
  { id: "mono", label: "Mono", css: "grayscale(1) contrast(1.05)" },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.35) brightness(0.94)" },
];

const TEXT_COLORS = ["#ffffff", "#0f172a", "#FF3B4D", "#FFD166", "#7CFFB2", "#B794F6"];
const TEXT_POSITIONS: { id: TextPosition; label: string }[] = [
  { id: "top", label: "Top" },
  { id: "center", label: "Center" },
  { id: "bottom", label: "Bottom" },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * FameFeed media editor: Crop → Edit → Filters → Text → Music.
 *
 * The edits are baked into a fresh JPEG on "Done" so the dairy-notebook caption
 * screen previews exactly what the editor showed, with no extra step between
 * the editor and the caption composer.
 */
const FameMediaEditor = ({ isOpen, file, onClose, onDone }: FameMediaEditorProps) => {
  const [tab, setTab] = useState<EditorTab>("crop");
  const [aspectId, setAspectId] = useState("original");
  const [rotate, setRotate] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [filterId, setFilterId] = useState("original");
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [warmth, setWarmth] = useState(0);
  const [textValue, setTextValue] = useState("");
  const [textColor, setTextColor] = useState(TEXT_COLORS[0]);
  const [textSize, setTextSize] = useState(46);
  const [textPosition, setTextPosition] = useState<TextPosition>("bottom");
  const [music, setMusic] = useState<EditorMusicSelection | null>(null);
  const [musicTracks, setMusicTracks] = useState<EditorMusicSelection[]>([]);
  const [musicLoading, setMusicLoading] = useState(false);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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

  // Reset the whole editor for every newly handed file.
  useEffect(() => {
    if (!isOpen || !file) return;
    let cancelled = false;
    setTab("crop");
    setAspectId("original");
    setRotate(0);
    setFlipH(false);
    setFilterId("original");
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setWarmth(0);
    setTextValue("");
    setTextColor(TEXT_COLORS[0]);
    setTextSize(46);
    setTextPosition("bottom");
    setMusic(null);
    setImage(null);
    setLoadError(null);
    setSaving(false);

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      if (!img.naturalWidth || !img.naturalHeight) {
        setLoadError("This photo could not be opened for editing.");
        return;
      }
      setImage(img);
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError("This photo could not be opened for editing.");
    };
    img.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [file, isOpen]);

  // Music library: same track table the caption composer uses.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setMusicLoading(true);
    supabase
      .from("reel_music_tracks")
      .select("id, title, artist, audio_url")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(24)
      .then(({ data }) => {
        if (cancelled) return;
        setMusicTracks((data || []) as EditorMusicSelection[]);
        setMusicLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const drawTextOverlay = useCallback(
    (ctx: CanvasRenderingContext2D, label: string, width: number, height: number) => {
      const maxWidth = width * 0.88;
      let fontPx = Math.max(14, Math.round(width * (textSize / 100) * 0.16));
      const fontFor = (size: number) =>
        `700 ${size}px "Helvetica Neue", system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.font = fontFor(fontPx);
      while (fontPx > 14 && ctx.measureText(label).width > maxWidth) {
        fontPx -= 2;
        ctx.font = fontFor(fontPx);
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      ctx.shadowBlur = Math.max(4, fontPx * 0.28);
      ctx.shadowOffsetY = Math.max(1, fontPx * 0.04);
      ctx.fillStyle = textColor;
      const y =
        textPosition === "top"
          ? height * 0.14
          : textPosition === "center"
            ? height * 0.5
            : height * 0.86;
      ctx.fillText(label, width / 2, y, maxWidth);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    },
    [textColor, textPosition, textSize],
  );

  /**
   * Renders rotation, flip, crop, filter and text into one canvas. The preview
   * and the exported file share this path, so what the editor shows is what the
   * caption screen receives.
   */
  const renderToCanvas = useCallback(
    (canvas: HTMLCanvasElement, maxSize: number) => {
      if (!image) return false;
      const angle = ((rotate % 360) + 360) % 360;
      const swap = angle === 90 || angle === 270;
      const srcW = image.naturalWidth;
      const srcH = image.naturalHeight;
      if (!srcW || !srcH) return false;

      const buffer = document.createElement("canvas");
      buffer.width = Math.max(1, Math.round(swap ? srcH : srcW));
      buffer.height = Math.max(1, Math.round(swap ? srcW : srcH));
      const bufferCtx = buffer.getContext("2d");
      if (!bufferCtx) return false;
      bufferCtx.translate(buffer.width / 2, buffer.height / 2);
      bufferCtx.rotate((angle * Math.PI) / 180);
      bufferCtx.scale(flipH ? -1 : 1, 1);
      bufferCtx.drawImage(image, -srcW / 2, -srcH / 2);

      const ratio = activeAspect.ratio;
      let cropW = buffer.width;
      let cropH = buffer.height;
      let cropX = 0;
      let cropY = 0;
      if (ratio) {
        if (buffer.width / buffer.height > ratio) {
          cropW = Math.max(1, Math.round(buffer.height * ratio));
          cropX = Math.max(0, Math.round((buffer.width - cropW) / 2));
        } else {
          cropH = Math.max(1, Math.round(buffer.width / ratio));
          cropY = Math.max(0, Math.round((buffer.height - cropH) / 2));
        }
      }

      const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
      canvas.width = Math.max(1, Math.round(cropW * scale));
      canvas.height = Math.max(1, Math.round(cropH * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.filter = cssFilter;
      ctx.drawImage(buffer, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";

      const label = textValue.trim();
      if (label) drawTextOverlay(ctx, label, canvas.width, canvas.height);
      return true;
    },
    [activeAspect, cssFilter, drawTextOverlay, flipH, image, rotate, textValue],
  );

  // Live preview.
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    renderToCanvas(canvas, 1080);
  }, [image, isOpen, renderToCanvas]);

  const handleDone = async () => {
    if (!file || saving) return;
    setSaving(true);
    try {
      let output = file;
      if (image) {
        const canvas = document.createElement("canvas");
        if (renderToCanvas(canvas, 1800)) {
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.92),
          );
          if (blob) {
            const baseName = file.name.replace(/\.[^.]+$/, "") || "flicks-media";
            output = new File([blob], `${baseName}-edited.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            });
          }
        }
      }
      onDone({ file: output, music });
    } catch (err) {
      console.error("[FameMediaEditor] Could not bake the edit:", err);
      toast.error("The edit could not be saved. Your original photo was kept.");
      onDone({ file, music });
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const resetAdjustments = () => {
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setWarmth(0);
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex flex-col bg-[#0b0b10] text-white"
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
          aria-label="Close editor"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/10 active:scale-90"
        >
          <X size={22} strokeWidth={2.25} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[15px] font-black leading-tight">Edit media</p>
          <p className="truncate text-[10px] font-medium text-white/45">
            Crop · Edit · Filters · Text · Music
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDone()}
          disabled={saving || !image}
          data-testid="button-editor-done"
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-pink-600 px-4 text-[13px] font-black text-white shadow-[0_8px_20px_rgba(244,63,94,0.35)] transition active:scale-95 disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} strokeWidth={3} />}
          Done
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 items-center justify-center px-3 py-3">
          {image ? (
            <canvas
              ref={canvasRef}
              data-testid="editor-preview-canvas"
              className="max-h-full max-w-full rounded-xl shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
            />
          ) : loadError ? (
            <p className="max-w-[18rem] text-center text-sm font-semibold text-rose-300">{loadError}</p>
          ) : (
            <Loader2 size={26} className="animate-spin text-white/60" />
          )}
        </div>

        <div className="flex-none border-t border-white/10 bg-[#121219] pb-[max(0.4rem,env(safe-area-inset-bottom))]">
          <div className="max-h-[38dvh] min-h-[8.5rem] overflow-y-auto px-4 pt-3">
            {tab === "crop" && (
              <div className="space-y-3">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/45">Aspect ratio</p>
                <div className="flex flex-wrap gap-2">
                  {ASPECTS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setAspectId(entry.id)}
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
                </div>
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
                  onClick={resetAdjustments}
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
                  placeholder="Type text to place on the photo…"
                  className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-sm font-semibold text-white outline-none placeholder:text-white/35 focus:border-rose-400"
                  data-testid="input-editor-text"
                />
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-white/45">Colour</span>
                  <div className="flex gap-1.5">
                    {TEXT_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setTextColor(color)}
                        aria-label={`Text colour ${color}`}
                        className={`h-7 w-7 rounded-full border-2 transition ${
                          textColor === color ? "border-rose-400 scale-105" : "border-white/25"
                        }`}
                        style={{ background: color }}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-white/45">Place</span>
                  {TEXT_POSITIONS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setTextPosition(entry.id)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                        textPosition === entry.id ? "bg-rose-500 text-white" : "bg-white/10 text-white/70"
                      }`}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-3">
                  <span className="w-14 shrink-0 text-[11px] font-bold text-white/60">Size</span>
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
              </div>
            )}

            {tab === "music" && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setMusic(null)}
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
                    return (
                      <button
                        key={track.audio_url || track.title}
                        type="button"
                        onClick={() =>
                          setMusic({
                            id: track.id ?? null,
                            title: track.title,
                            artist: track.artist ?? null,
                            audio_url: track.audio_url ?? null,
                          })
                        }
                        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition ${
                          selected ? "bg-rose-500/20 ring-1 ring-rose-400" : "bg-white/[0.06]"
                        }`}
                      >
                        <Music2 size={15} className="shrink-0 text-white/50" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-bold text-white">{track.title}</span>
                          <span className="block truncate text-[10px] font-medium text-white/45">
                            {track.artist || "Flicks India"}
                          </span>
                        </span>
                        {selected && <Check size={15} className="shrink-0 text-rose-400" />}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="mt-1 grid grid-cols-5 gap-1 border-t border-white/10 px-2 pt-2">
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
                <span className="text-[9.5px] font-bold">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FameMediaEditor;
