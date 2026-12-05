import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactEventHandler,
  type SyntheticEvent,
} from "react";
import { useProfileTimelineAudio } from "@/components/profile-navigation/ProfileTimelineAudio";
import { getVideoMimeType } from "@/lib/videoMimeType";
import { playVideoWithMutedFallback } from "@/lib/videoPlayback";
import { isHlsUrl, useHlsVideo } from "@/hooks/useHlsVideo";

interface Props {
  src: string;
  className?: string;
  poster?: string;
  objectFit?: CSSProperties["objectFit"];
  shimmer?: boolean;
  ariaLabel?: string;
  controls?: boolean;
  preload?: "none" | "metadata" | "auto";
  autoplayWithSound?: boolean;
  onError?: ReactEventHandler<HTMLVideoElement>;
  style?: CSSProperties;
  /** When true, parent's onClick still fires (default).  */
  passThroughClicks?: boolean;
  playbackEnabled?: boolean;
  visibilityThreshold?: number;
  onVisibilityChange?: (visible: boolean) => void;
  onPlaybackError?: (error: string | null) => void;
}

/**
 * Auto-play video tile:
 *   • profile videos attempt audible playback while in viewport
 *   • other feed tiles remain muted
 *   • pauses when scrolled away
 *   • pointer-events: none so the parent card's onClick (which opens the
 *     full Flicks player WITH sound) always wins
 *   • shows blur backdrop / poster until video loads
 *   • shows "Tap to Unmute" overlay when audio is blocked
 */
export default function AutoPlayMutedVideo({
  src,
  className,
  poster,
  objectFit = "cover",
  shimmer = true,
  ariaLabel,
  controls = false,
  preload = "metadata",
  autoplayWithSound = false,
  onError,
  style,
  passThroughClicks = true,
  playbackEnabled = true,
  visibilityThreshold = 0.7,
  onVisibilityChange,
  onPlaybackError,
}: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const profileAudio = useProfileTimelineAudio();
  const profileAudioRef = useRef(profileAudio);
  profileAudioRef.current = profileAudio;
  const [hasError, setHasError] = useState(false);
  // The poster is only a placeholder: as soon as real frames exist it is
  // dropped so a stale thumbnail can never sit on top of a playing video.
  const [showPoster, setShowPoster] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [showUnmuteOverlay, setShowUnmuteOverlay] = useState(false);
  const [isInViewport, setIsInViewport] = useState(false);
  const [isNearViewport, setIsNearViewport] = useState(false);
  // Playback state lives in refs: React state changes must never tear down
  // the observers or re-issue play() while the user is scrolling.
  const isVisibleRef = useRef(false);
  const mutedRef = useRef(true);
  const playbackEnabledRef = useRef(playbackEnabled);
  playbackEnabledRef.current = playbackEnabled;
  const isHls = isHlsUrl(src);
  const hls = useHlsVideo(
    ref,
    src,
    isHls && isInViewport && playbackEnabled,
    undefined,
    isInViewport && playbackEnabled,
  );

  useEffect(() => {
    onPlaybackError?.(hls.error);
  }, [hls.error, onPlaybackError]);

  // Single imperative playback path: every observer callback, visibility
  // change and prop update goes through here, so a tile can never end up
  // playing and paused at the same time while the user scrolls.
  const syncPlayback = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    const shouldPlay =
      isVisibleRef.current && playbackEnabledRef.current && !document.hidden;
    const audio = autoplayWithSound ? profileAudioRef.current : null;
    if (audio) {
      audio.setVideoVisible(video, shouldPlay);
      return;
    }
    if (!shouldPlay) {
      if (!video.paused) video.pause();
      video.muted = true;
      return;
    }
    video.muted = mutedRef.current;
    // Already running: calling play() again restarts the decoder pipeline on
    // some Android WebViews and shows up as stutter during scroll.
    if (!video.paused) return;
    playVideoWithMutedFallback(video, () => {
      if (
        !isVisibleRef.current ||
        !playbackEnabledRef.current ||
        ref.current !== video
      ) {
        return false;
      }
      mutedRef.current = true;
      setIsMuted(true);
      setShowUnmuteOverlay(true);
    });
  }, [autoplayWithSound]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const audio = autoplayWithSound ? profileAudioRef.current : null;
    const unregister = audio?.registerVideo(el);
    if (!audio) {
      el.muted = true;
      mutedRef.current = true;
      setIsMuted(true);
    } else {
      const nextMuted = !audio.soundEnabled;
      el.muted = nextMuted;
      mutedRef.current = nextMuted;
      setIsMuted(nextMuted);
    }
    isVisibleRef.current = false;
    setIsInViewport(false);

    const playThreshold = visibilityThreshold;
    const pauseThreshold = visibilityThreshold * 0.4;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
        // Hysteresis: start once a tile is mostly visible, but keep it
        // running until it is nearly gone. A single threshold made tiles
        // toggle play/pause around the boundary while scrolling.
        const visible =
          ratio >= playThreshold
            ? true
            : ratio < pauseThreshold
              ? false
              : isVisibleRef.current;
        if (visible === isVisibleRef.current) return;
        isVisibleRef.current = visible;
        setIsInViewport(visible);
        onVisibilityChange?.(visible);
        syncPlayback();
      },
      { threshold: [0, pauseThreshold, playThreshold] },
    );
    const preloadObserver = new IntersectionObserver(
      ([entry]) => setIsNearViewport(Boolean(entry?.isIntersecting)),
      { rootMargin: "75% 0px" },
    );
    const handleVisibilityChange = () => syncPlayback();
    io.observe(el);
    preloadObserver.observe(el);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      io.disconnect();
      preloadObserver.disconnect();
      isVisibleRef.current = false;
      onVisibilityChange?.(false);
      if (unregister) {
        unregister();
      } else {
        el.pause();
        el.muted = true;
      }
    };
  }, [
    src,
    autoplayWithSound,
    visibilityThreshold,
    syncPlayback,
    onVisibilityChange,
  ]);

  // Opening the reels viewer pauses timeline playback; closing it resumes.
  // This only syncs playback instead of rebuilding the observers above.
  useEffect(() => {
    syncPlayback();
  }, [playbackEnabled, syncPlayback]);

  const handleError = useCallback(
    (e: SyntheticEvent<HTMLVideoElement>) => {
      setHasError(true);
      onError?.(e);
    },
    [onError],
  );

  const handleLoadedData = useCallback(() => {
    setHasError(false);
    setShowPoster(false);
  }, []);

  const handlePlaying = useCallback(() => {
    setHasError(false);
    setShowPoster(false);
  }, []);

  useEffect(() => {
    setShowPoster(true);
    // A cached/HLS-reused source can already hold decoded frames before the
    // media events are wired up. Without this check the tile kept the stale
    // thumbnail (or the empty black stage) on top of live video.
    const el = ref.current;
    if (el && el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      setShowPoster(false);
    }
  }, [src]);

  return (
    <div
      className={`relative overflow-hidden ${className ?? ""}`}
      style={{
        ...style,
        ...(passThroughClicks ? { pointerEvents: "none" } : {}),
        background: shimmer
          ? "linear-gradient(135deg, #1e1e2e 0%, #2d2d3a 50%, #1e1e2e 100%)"
          : "transparent",
        ...(shimmer ? { backgroundSize: "200% 200%", animation: "shimmer 3s ease-in-out infinite" } : {}),
      }}
    >
      {(showUnmuteOverlay || (autoplayWithSound && isInViewport && profileAudio?.needsGesture)) && (
        <button
          type="button"
          className="absolute bottom-3 right-3 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/55 text-sm text-white shadow-lg backdrop-blur transition hover:bg-black/75"
          onClick={(event) => {
            event.stopPropagation();
            const video = ref.current;
            if (autoplayWithSound && profileAudio) {
              profileAudio.retryWithSound();
              setShowUnmuteOverlay(false);
              return;
            }
            if (video) {
              video.muted = false;
              mutedRef.current = false;
              setIsMuted(false);
              setShowUnmuteOverlay(false);
              playVideoWithMutedFallback(video, () => {
                if (ref.current !== video || !isVisibleRef.current) return false;
                mutedRef.current = true;
                setIsMuted(true);
                setShowUnmuteOverlay(true);
              });
            }
          }}
          aria-label="Tap to enable video sound"
          title="Enable sound"
        >
          <span aria-hidden="true">🔊</span>
        </button>
      )}
      <video
        ref={ref}
        poster={showPoster ? poster : undefined}
        aria-label={ariaLabel}
        controls={controls}
        muted={
          hasError ||
          !autoplayWithSound ||
          !profileAudio ||
          profileAudio.needsGesture ||
          isMuted
        }
        loop
        playsInline
        crossOrigin="anonymous"
        preload={preload === "none" ? "none" : isNearViewport ? "auto" : preload}
        {...{
          "webkit-playsinline": "true",
          "x5-playsinline": "true",
        }}
        onError={handleError}
        onLoadedData={handleLoadedData}
        onCanPlay={handlePlaying}
        onPlaying={handlePlaying}
        onSeeked={handlePlaying}
        style={{
          width: "100%",
          height: "100%",
          objectFit,
          display: hasError ? "none" : "block",
        }}
      >
        {!isHls && src && <source src={src} type={getVideoMimeType(src)} />}
      </video>
      {hasError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white/60 bg-black/20">
          <span className="text-2xl">📼</span>
          <span className="text-xs font-medium mt-1">Video unavailable</span>
        </div>
      )}
      {shimmer && !poster && !hasError && !src.startsWith("blob:") && (
        <div
          className="absolute inset-0 bg-gradient-to-br from-gray-900/50 via-gray-800/30 to-gray-900/50 z-0"
          style={{
            backgroundSize: "200% 200%",
            animation: "shimmer 2s linear infinite",
          }}
        />
      )}
      <style>{`
        @keyframes shimmer {
          0% { background-position: 200% 0%; }
          100% { background-position: -200% 0%; }
        }
      `}</style>
    </div>
  );
}
