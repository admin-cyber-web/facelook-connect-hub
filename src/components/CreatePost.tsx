import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Image as ImageIcon,
  X,
  ArrowLeft,
  Send,
  Loader2,
  Globe,
  BarChart3,
  Gift,
  ChevronDown,
  MapPin,
  Smile,
  Camera,
  BookmarkPlus,
  Clapperboard,
  Music2,
  PenLine,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { openFilePicker } from "@/lib/nativeFilePicker";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import MentionInput, { MentionCandidate } from "./MentionInput";
import { extractMentionTokens, nameToUsername, Mention } from "@/lib/mentions";
import { sanitizeText } from "@/lib/profanityFilter";
import { generatePostSEO } from "@/lib/geminiClient";
import { uploadBunnyImage, uploadBunnyVideo } from "@/lib/bunny";
import { fetchBunnyChatSongs, mergeMusicLibrary } from "@/lib/bunnyMusic";
import {
  describeMediaFile,
  getMediaKind,
  mediaAttachmentError,
  prepareMediaFile,
  type MediaKind,
} from "@/lib/mediaFile";
import SceneVaultAttachment, { type SceneMood, type SceneVaultDraft } from "./SceneVaultAttachment";
import { getSmartPostAsset } from "@/utils/smartAssets";
import { useOnlineUsers } from "../context/OnlineUsersContext";
import ActiveStatusAvatar from "./ActiveStatusAvatar";
import BunnyCreatorProcessingOverlay from "./BunnyCreatorProcessingOverlay";
import { useBunnyVideoStatus } from "../hooks/useBunnyVideoStatus";
import {
  resolveVibeSelection,
  VIBE_PROFILES,
  type VibeOverride,
} from "@/lib/vibeMatcher";
import FameMediaEditor, {
  editorFontStyle,
  type MediaEditorOverlay,
  type MediaEditorResult,
} from "./FameMediaEditor";

interface CreatePostProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: any;
  initialFile?: File | null;
  /** Music chosen in the media editor, pre-attached so this screen previews it. */
  initialMusic?: {
    id?: string | null;
    title: string;
    artist?: string | null;
    audio_url?: string | null;
  } | null;
  /**
   * The media already went through the Crop/Edit/Filters/Text editor, so a
   * video stays on this caption screen instead of being routed to Reel Studio.
   */
  editorApproved?: boolean;
  /** Non-destructive editor edits for a video that could not be re-encoded. */
  initialVideoEdit?: MediaEditorOverlay | null;
  onReelSelected?: (file: File) => void;
  wallOwnerId?: string;
  wallOwnerName?: string;
  /** Reason a media pick failed outside this composer (e.g. the share composer). */
  mediaError?: string | null;
  onMediaErrorChange?: (message: string | null) => void;
}

interface ComposerMusicTrack {
  id: string;
  title: string;
  artist: string;
  audio_url: string;
}

/**
 * Surface clear diagnostic details (Action/Endpoint, HTTP status, or error code)
 * when a post request throws a network / "Failed to fetch" error instead of a generic message.
 */
function formatPostError(err: any, action = "Post Creation"): string {
  if (!err) return `${action} failed. Please check your network connection and try again.`;

  const rawMsg = String(err.message || err.error_description || err.details || err || "").trim();
  const code = err.code ? ` [Code: ${err.code}]` : "";
  const status = err.status || err.statusCode ? ` [HTTP ${err.status || err.statusCode}]` : "";

  const isNetworkFailure =
    rawMsg.includes("Failed to fetch") ||
    rawMsg.includes("NetworkError") ||
    rawMsg.includes("Network request failed") ||
    err.name === "TypeError";

  if (isNetworkFailure) {
    const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (!isOnline) {
      return `${action} failed: Network offline. Please reconnect to the internet and try again.`;
    }
    const details = rawMsg && !rawMsg.includes("Failed to fetch") ? `: ${rawMsg}` : "";
    return `${action} failed${status}${code}. Details: Network or server endpoint unreachable${details}.`;
  }

  return `${action} failed${status}${code}: ${rawMsg || "Unknown error"}`;
}

const CreatePost = ({
  isOpen,
  onClose,
  userProfile,
  initialFile,
  initialMusic,
  editorApproved,
  initialVideoEdit,
  onReelSelected,
  wallOwnerId,
  wallOwnerName,
  mediaError,
  onMediaErrorChange,
}: CreatePostProps) => {
  const onlineUserIds = useOnlineUsers();
  const [content, setContent] = useState("");
  const [captionFocused, setCaptionFocused] = useState(false);
  const [penPosition, setPenPosition] = useState({ left: 0, top: 0 });
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const captionInputWrapRef = useRef<HTMLDivElement>(null);
  const [vibeOverride, setVibeOverride] = useState<VibeOverride>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const previewUrlsRef = useRef<string[]>([]);
  // A media pick that failed here or in the share composer blocks publishing, so
  // a chosen video can never fall through to a caption-only post.
  const [localMediaError, setLocalMediaError] = useState<string | null>(null);
  const activeMediaError = localMediaError || mediaError || null;
  const reportMediaError = (message: string | null) => {
    setLocalMediaError(message);
    if (!message) onMediaErrorChange?.(null);
  };
  const clearMediaBlock = () => {
    setLocalMediaError(null);
    onMediaErrorChange?.(null);
  };
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("Post Vibe");
  const [videoUploadProgress, setVideoUploadProgress] = useState<number | null>(null);
  const [uploadingBunnyVideoId, setUploadingBunnyVideoId] = useState<string | null>(null);
  const bunnyUploadStatus = useBunnyVideoStatus(
    uploadingBunnyVideoId,
    loading && Boolean(uploadingBunnyVideoId),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);
  // Media picks open the fullscreen editor before anything touches the post.
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const editorQueueRef = useRef<File[]>([]);
  // Videos cannot be re-encoded in a WebView, so the editor returns a look that
  // the preview and the post metadata render on top of the original bytes.
  const [videoEdit, setVideoEdit] = useState<MediaEditorOverlay | null>(null);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [visibility, setVisibility] = useState<"public" | "friends_only">("public");
  const [mood, setMood] = useState("");
  const [location, setLocation] = useState<string>("");
  const [showLocationInput, setShowLocationInput] = useState(false);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [surpriseEnabled, setSurpriseEnabled] = useState(false);
  const [surpriseTargetId, setSurpriseTargetId] = useState("");
  const [surpriseCustomMessage, setSurpriseCustomMessage] = useState("");
  const [surpriseGifUrl, setSurpriseGifUrl] = useState("");
  const [sceneVaultOpen, setSceneVaultOpen] = useState(false);
  const [sceneVaultDraft, setSceneVaultDraft] = useState<SceneVaultDraft>({
    mood: "love",
    photos: [null, null],
    companionId: "",
  });
  const [musicTracks, setMusicTracks] = useState<ComposerMusicTrack[]>([]);
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<ComposerMusicTrack | null>(null);
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const captionPlaceholder = wallOwnerName
    ? `Write something on ${wallOwnerName}'s timeline...`
    : "Write something worth sharing...";

  const updatePenPosition = () => {
    const wrapper = captionInputWrapRef.current;
    const textarea = wrapper?.querySelector("textarea");
    if (!textarea || !wrapper) return;

    const textareaRect = textarea.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();
    const computed = window.getComputedStyle(textarea);
    const mirror = document.createElement("div");
    const copiedStyles = [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "letterSpacing",
      "lineHeight",
      "textIndent",
      "textTransform",
      "wordSpacing",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopWidth",
      "borderRightWidth",
      "borderBottomWidth",
      "borderLeftWidth",
      "boxSizing",
    ] as const;

    mirror.style.position = "fixed";
    mirror.style.left = `${textareaRect.left}px`;
    mirror.style.top = `${textareaRect.top}px`;
    mirror.style.width = `${textarea.clientWidth}px`;
    mirror.style.visibility = "hidden";
    mirror.style.whiteSpace = "pre-wrap";
    mirror.style.overflowWrap = "break-word";
    for (const property of copiedStyles) {
      mirror.style[property] = computed[property];
    }

    mirror.append(document.createTextNode(textarea.value.slice(0, textarea.selectionStart)));
    const marker = document.createElement("span");
    marker.textContent = "\u200b";
    marker.style.display = "inline-block";
    marker.style.width = "1px";
    marker.style.height = "1em";
    mirror.append(marker);
    document.body.append(mirror);
    const markerRect = marker.getBoundingClientRect();
    setPenPosition({
      left: Math.min(
        wrapper.clientWidth - 20,
        Math.max(4, markerRect.left - wrapperRect.left),
      ),
      top: Math.max(2, markerRect.top - wrapperRect.top - textarea.scrollTop),
    });
    mirror.remove();
  };

  useEffect(() => {
    const fontLinkId = "create-post-handwriting-font";
    if (!document.getElementById(fontLinkId)) {
      const fontLink = document.createElement("link");
      fontLink.id = fontLinkId;
      fontLink.rel = "stylesheet";
      fontLink.href = "https://fonts.googleapis.com/css2?family=Caveat:wght@400;500;600;700&display=swap";
      document.head.append(fontLink);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || content) {
      setPlaceholderIndex(0);
      return;
    }
    const timeout = window.setTimeout(
      () => setPlaceholderIndex((index) =>
        index >= captionPlaceholder.length ? 0 : index + 1,
      ),
      placeholderIndex >= captionPlaceholder.length ? 1300 : 65,
    );
    return () => window.clearTimeout(timeout);
  }, [captionPlaceholder, content, isOpen, placeholderIndex]);

  const replaceMediaSelection = (nextFiles: File[]) => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    const nextPreviews = nextFiles.map((selectedFile) =>
      URL.createObjectURL(selectedFile),
    );
    previewUrlsRef.current = nextPreviews;
    setFiles(nextFiles);
    setPreviews(nextPreviews);
  };

  const clearMediaSelection = () => replaceMediaSelection([]);

  // Load friends + first circle members for mention candidates (memoized fetch).
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const uid = user?.id;
      if (!uid) return;
      const friendCands: MentionCandidate[] = [];
      try {
        const { data: friendships } = await supabase
          .from("friendships")
          .select("sender_id, receiver_id, status")
          .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
          .eq("status", "accepted");
        const friendIds = (friendships || [])
          .map((f: any) => (f.sender_id === uid ? f.receiver_id : f.sender_id))
          .filter(Boolean);
        if (friendIds.length > 0) {
          const { data: profs } = await supabase
            .from("profiles")
            .select("id, full_name, avatar_url")
            .in("id", friendIds);
          (profs || []).forEach((p: any) => {
            const uname = nameToUsername(p.full_name) || `user_${(p.id || "").slice(0, 6)}`;
            friendCands.push({
              kind: "friend",
              id: p.id,
              username: uname,
              name: p.full_name || "User",
              avatar_url: p.avatar_url,
            });
          });
        }
      } catch (e) {
        console.warn("[CreatePost] friends fetch warning:", e);
      }

      const teamCands: MentionCandidate[] = [];
      try {
        const { data: myCircles } = await supabase
          .from("circle_members")
          .select("circle_id, circles(id, name)")
          .eq("user_id", uid)
          .limit(1);
        const firstCircle = (myCircles || [])[0] as any;
        if (firstCircle?.circle_id) {
          const circleId: string = firstCircle.circle_id;
          const circleName: string = firstCircle.circles?.name || "Circle";
          const { data: members } = await supabase
            .from("circle_members")
            .select("user_id")
            .eq("circle_id", circleId);
          const memberIds = (members || [])
            .map((m: any) => m.user_id)
            .filter((id: string) => id && id !== uid);
          if (memberIds.length > 0) {
            teamCands.push({
              kind: "team",
              id: `__team_${circleId}`,
              username: "team",
              name: circleName,
              circle_id: circleId,
              circle_name: circleName,
            });
          }
        }
      } catch (e) {
        console.warn("[CreatePost] circle members fetch warning:", e);
      }

      if (!cancelled) setCandidates([...friendCands, ...teamCands]);
    })();
    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      // Curated songs live in the Bunny Storage `chat-songs/` folder; the old
      // Cloudinary-hosted rows answer 401, so Bunny tracks come first and rows
      // with unusable URLs are dropped by the merge.
      const bunnyTracks: ComposerMusicTrack[] = (await fetchBunnyChatSongs()).map((track) => ({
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
      setMusicTracks(mergeMusicLibrary(bunnyTracks, (data || []) as ComposerMusicTrack[]));
    })();
    return () => { cancelled = true; };
  }, [isOpen]);

  const teamMarker = useMemo(
    () => candidates.find(c => c.kind === "team"),
    [candidates],
  );
  const friendCandidates = useMemo(
    () => candidates.filter(c => c.kind === "friend"),
    [candidates],
  );

  useEffect(() => {
    if (!initialFile) return;
    let cancelled = false;
    void (async () => {
      try {
        const prepared = await prepareMediaFile(initialFile);
        if (cancelled) return;
        if (getMediaKind(prepared) === "video" && onReelSelected && !editorApproved) {
          clearMediaBlock();
          onReelSelected(prepared);
          onClose();
          return;
        }
        setVideoEdit(getMediaKind(prepared) === "video" ? initialVideoEdit ?? null : null);
        replaceMediaSelection([prepared]);
        clearMediaBlock();
      } catch (err: any) {
        console.error("[CreatePost] Shared media could not be attached:", err);
        if (!cancelled) {
          const message = mediaAttachmentError(err);
          reportMediaError(message);
          toast.error(`Media not attached: ${message}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialFile, editorApproved, initialVideoEdit]);

  // Music picked in the media editor arrives with the edited photo so the
  // caption screen shows it attached before publishing.
  useEffect(() => {
    if (!isOpen || !initialMusic?.audio_url) return;
    setSelectedMusicTrack({
      id: initialMusic.id || `editor-${initialMusic.title}`,
      title: initialMusic.title,
      artist: initialMusic.artist || "Editor pick",
      audio_url: initialMusic.audio_url,
    });
    setMusicFile(null);
  }, [initialMusic, isOpen]);

  useEffect(() => {
    return () => previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setContent("");
      setVibeOverride(null);
      clearMediaSelection();
      setVisibility("public");
      setMood("");
      setSceneVaultOpen(false);
      setSceneVaultDraft({ mood: "love", photos: [null, null], companionId: "" });
      setSelectedMusicTrack(null);
      setMusicFile(null);
      setMusicPickerOpen(false);
      setLocalMediaError(null);
      setVideoEdit(null);
      setEditorFile(null);
      editorQueueRef.current = [];
      setPollEnabled(false);
      setPollQuestion("");
      setPollOptions(["", ""]);
      setLoadingMsg("Post Vibe");
       setSurpriseEnabled(false);
       setSurpriseTargetId("");
       setSurpriseCustomMessage("");
       setSurpriseGifUrl("");
    }
  }, [isOpen]);

  const ADMIN_EMAIL = "tiwarijhumki@gmail.com";

  const getMediaInfoFromUrl = (text: string) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const url = text.match(urlRegex)?.[0];
    if (!url) return { finalUrl: "", type: "text", isYoutube: false };

    const ytRegExp =
      /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=|\/shorts\/)([^#\&\?]*).*/;
    const ytMatch = url.match(ytRegExp);
    if (ytMatch && ytMatch[2].length === 11) {
      return {
        finalUrl: `https://www.youtube.com/embed/${ytMatch[2]}`,
        type: "video",
        isYoutube: true,
      };
    }

    const isDirectVideo =
      /\.(mp4|webm|ogg|mov|m4v)/i.test(url.split("?")[0]) ||
      url.includes("rapidcdn.app") ||
      url.includes("raw=1");

    if (isDirectVideo) return { finalUrl: url, type: "video", isYoutube: false };
    return { finalUrl: "", type: "text", isYoutube: false };
  };

  /**
   * Android hands the WebView files whose `type` can be empty (content:// URIs),
   * so the media kind is detected from the type, the file name and the file
   * signature before anything is routed, previewed or uploaded. A file that
   * cannot be read is reported instead of silently publishing a caption-only post.
   */
  const attachSelectedFiles = async (selectedFiles: File[]) => {
    try {
      const preparedEntries: { file: File; kind: MediaKind }[] = [];
      const problems: string[] = [];

      for (const selectedFile of selectedFiles) {
        try {
          const prepared = await prepareMediaFile(selectedFile);
          const kind = getMediaKind(prepared);
          if (!kind) {
            throw new Error(
              `${describeMediaFile(prepared)} is not a photo, video or audio file this app can attach.`,
            );
          }
          preparedEntries.push({ file: prepared, kind });
        } catch (err: any) {
          console.error("[CreatePost] Selected file could not be attached:", err);
          problems.push(mediaAttachmentError(err));
        }
      }

      // Nothing is attached yet: the fullscreen editor opens first, and only
      // its "Done" hands the edited file (or video) to the post.
      const firstMedia = preparedEntries.find(
        (entry) => entry.kind === "image" || entry.kind === "video",
      );
      if (firstMedia) {
        editorQueueRef.current = preparedEntries
          .filter((entry) => entry !== firstMedia && entry.kind === "image")
          .map((entry) => entry.file)
          .slice(0, 4);
        setEditorFile(firstMedia.file);
        if (problems.length) {
          const message = Array.from(new Set(problems)).join(" ");
          reportMediaError(message);
          toast.error(`Media not attached: ${message}`);
        }
        return;
      }

      preparedEntries.forEach((entry) =>
        problems.push(
          `${describeMediaFile(entry.file)} is an audio file, not a photo. Choose it from the song picker instead.`,
        ),
      );

      if (problems.length) {
        const message = Array.from(new Set(problems)).join(" ");
        reportMediaError(message);
        toast.error(`Media not attached: ${message}`);
      }
    } catch (err: any) {
      console.error("[CreatePost] Media picker failed:", err);
      const message = mediaAttachmentError(err);
      reportMediaError(message);
      toast.error(`Media not attached: ${message}`);
    }
  };

  /**
   * The editor's "Done": the edited file becomes the post media, photos picked
   * together with it are appended, and the chosen track is pre-attached so the
   * dairy-notebook caption screen previews everything before publishing.
   */
  const handleEditorDone = (result: MediaEditorResult) => {
    const queued = editorQueueRef.current;
    editorQueueRef.current = [];
    setEditorFile(null);

    if (result.kind === "video") {
      setVideoEdit(result.overlay);
      replaceMediaSelection([result.file]);
    } else {
      setVideoEdit(null);
      if (files.length + 1 + queued.length > 5) {
        toast.info("You can add up to 5 images per post.");
      }
      replaceMediaSelection([...files, result.file, ...queued].slice(0, 5));
    }

    if (result.music?.audio_url) {
      setSelectedMusicTrack({
        id: result.music.id || `editor-${result.music.title}`,
        title: result.music.title,
        artist: result.music.artist || "Editor pick",
        audio_url: result.music.audio_url,
      });
      setMusicFile(null);
    }
    clearMediaBlock();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (!selectedFiles.length) return;
    void attachSelectedFiles(selectedFiles);
  };

  useEffect(() => {
    if (!isOpen) {
      setLocation("");
      setShowLocationInput(false);
    }
  }, [isOpen]);

  const handleSaveDraft = () => {
    if (!content.trim() && !files.length) return;
    toast.success("Draft saved!", { duration: 2000 });
    onClose();
  };

  const handleCreateSurvey = async () => {
    if (loading) return;
    const question = pollQuestion.trim();
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (!question) {
      toast.error("Add a question for your poll.");
      return;
    }
    if (options.length < 2) {
      toast.error("Add at least two poll choices.");
      return;
    }

    setLoading(true);
    setLoadingMsg("Publishing poll…");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.id) throw new Error("Sign in to publish a poll.");

      const { data: survey, error: surveyError } = await supabase
        .from("surveys")
        .insert({
          question,
          image_url: null,
          user_id: user.id,
        })
        .select("id, question, user_id, created_at")
        .single();
      if (surveyError || !survey) {
        throw surveyError || new Error("The poll could not be created.");
      }

      const { error: optionsError } = await supabase
        .from("survey_options")
        .insert(options.map((text) => ({ survey_id: survey.id, text })));
      if (optionsError) {
        const { error: cleanupError } = await supabase
          .from("surveys")
          .delete()
          .eq("id", survey.id)
          .eq("user_id", user.id);
        if (cleanupError) {
          console.error("[CreatePost] Could not clean up incomplete survey:", cleanupError);
        }
        throw optionsError;
      }

      window.dispatchEvent(new CustomEvent("flicks:survey-created", {
        detail: { ...survey, options },
      }));
      toast.success("Poll published!");
      setPollQuestion("");
      setPollOptions(["", ""]);
      setPollEnabled(false);
      onClose();
    } catch (err: any) {
      console.error("[CreatePost] Poll publish failed:", err);
      toast.error(formatPostError(err, "Poll Publish"));
    } finally {
      setLoading(false);
      setLoadingMsg("Post Vibe");
    }
  };

  const handlePost = async (options?: { publishScene?: boolean }) => {
    const publishScene = options?.publishScene === true;
    if (loading) return;
    // Never publish a caption-only post after a video/photo pick failed.
    if (activeMediaError && !files.length) {
      toast.error(
        `Media not attached: ${activeMediaError} The post was not published. Attach the video again, or dismiss the error to post without it.`,
      );
      return;
    }
    if (pollEnabled && !publishScene) {
      await handleCreateSurvey();
      return;
    }
    if (publishScene && !sceneVaultDraft.photos.every((photo) =>
      photo && photo.type.startsWith("image/") && photo.size <= 12 * 1024 * 1024,
    )) {
      toast.error("Choose two valid image files, each 12 MB or smaller.");
      return;
    }
    if (publishScene && files.some((file) => getMediaKind(file) === "video")) {
      toast.error("Remove the video to publish a Scene Vault photo post.");
      return;
    }
    if (publishScene && (pollEnabled || surpriseEnabled)) {
      toast.error("Turn off Poll & Survey and Surprise before publishing a Scene Vault post.");
      return;
    }
    if (!content.trim() && !files.length && !publishScene) return;
    setLoading(true);
    setLoadingMsg("Posting…");

    try {
      const { data: { user } } = await supabase.auth.getUser();
      const surpriseTarget = surpriseEnabled
        ? friendCandidates.find((candidate) => candidate.id === surpriseTargetId)
        : null;
      const sceneCompanion = publishScene
        ? friendCandidates.find((candidate) => candidate.id === sceneVaultDraft.companionId)
        : null;

      if (surpriseEnabled) {
        if (!user?.id || !surpriseTarget) {
          toast.error("Select a friend for the Surprise Tag.");
          setLoading(false);
          return;
        }
        if (!surpriseCustomMessage.trim()) {
          toast.error("Enter a message for your Surprise Tag.");
          setLoading(false);
          return;
        }

        // Re-check the relationship at publish time. The composer list may be
        // stale if the friendship changed while this modal was open.
        const { data: friendshipRows, error: friendshipError } = await supabase
          .from("friendships")
          .select("id")
          .eq("status", "accepted")
          .or(
            `and(sender_id.eq.${user.id},receiver_id.eq.${surpriseTarget.id}),and(sender_id.eq.${surpriseTarget.id},receiver_id.eq.${user.id})`,
          )
          .limit(1);
        if (friendshipError || !friendshipRows?.length) {
          toast.error("Surprise Tags are available only for connected friends.");
          setLoading(false);
          return;
        }
      }

      if (publishScene && sceneVaultDraft.companionId) {
        if (!user?.id || !sceneCompanion) {
          throw new Error("Choose a connected friend for the scene tag.");
        }
        const { data: friendshipRows, error: friendshipError } = await supabase
          .from("friendships")
          .select("id")
          .eq("status", "accepted")
          .or(
            `and(sender_id.eq.${user.id},receiver_id.eq.${sceneCompanion.id}),and(sender_id.eq.${sceneCompanion.id},receiver_id.eq.${user.id})`,
          )
          .limit(1);
        if (friendshipError || !friendshipRows?.length) {
          throw new Error("Scene tags are available only for connected friends.");
        }
      }

      let savedName = userProfile?.full_name;
      if (!savedName && user?.id) {
        const { data: freshProfile } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle();
        savedName = freshProfile?.full_name;
      }
      const authorName =
        savedName ||
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Vibe User";

      let finalMediaUrl = "";
      let mediaType = "text";
      let isYoutube = false;
      let smartAssetSource: "keyword" | "fallback" | null = null;
      let smartAssetKey: string | null = null;
      let imageUrls: string[] = [];
      let scenePhotoUrls: string[] = [];
      let bunnyVideo: { videoId: string; libraryId: string } | null = null;

      if (!files.length) {
        const detection = getMediaInfoFromUrl(content);
        finalMediaUrl = detection.finalUrl;
        mediaType = detection.type;
        isYoutube = detection.isYoutube;
      }

      if (files.length) {
        if (getMediaKind(files[0]) === "video") {
          mediaType = "video";
          setVideoUploadProgress(0);
          const videoResult = await uploadBunnyVideo(files[0], setVideoUploadProgress);
          setUploadingBunnyVideoId(videoResult.videoId);
          setVideoUploadProgress(null);
          bunnyVideo = { videoId: videoResult.videoId, libraryId: videoResult.libraryId };
          finalMediaUrl = videoResult.hlsUrl;
        } else {
          mediaType = "image";
          setLoadingMsg(`Uploading ${files.length} image${files.length === 1 ? "" : "s"}…`);
          const uploadedImages = await Promise.all(
            files.map((selectedFile) => uploadBunnyImage(selectedFile)),
          );
          imageUrls = uploadedImages.map((uploadedImage) => uploadedImage.url);
          finalMediaUrl = imageUrls[0] || "";
        }
        isYoutube = false;
      }

      if (publishScene) {
        setLoadingMsg("Uploading scene photos…");
        const uploadedPhotos = await Promise.all(
          sceneVaultDraft.photos.map((selectedFile) => uploadBunnyImage(selectedFile as File)),
        );
        scenePhotoUrls = uploadedPhotos.map((uploadedPhoto) => uploadedPhoto.url);
        if (!files.length) {
          mediaType = "image";
          finalMediaUrl = scenePhotoUrls[0] || "";
          imageUrls = scenePhotoUrls;
        }
      }

      // A song picked in the composer (or the media editor) belongs to the
      // post regardless of whether the post media is a photo or a video.
      // Restricting this to photos silently dropped video background tracks.
      const canAttachComposerAudio = Boolean(
        publishScene || files.length > 0 || selectedMusicTrack?.audio_url || musicFile,
      );
      let selectedAudioUrl = canAttachComposerAudio ? selectedMusicTrack?.audio_url || null : null;
      if (canAttachComposerAudio && musicFile) {
        setLoadingMsg("Uploading background audio…");
        selectedAudioUrl = (await uploadBunnyImage(musicFile)).url;
      }

      const tokens = extractMentionTokens(content);
      const friendByUsername = new Map<string, MentionCandidate>();
      candidates.forEach(c => {
        if (c.kind === "friend") friendByUsername.set(c.username.toLowerCase(), c);
      });
      const resolvedMentions: Mention[] = [];
      let hasPin = false;
      let hasTeam = false;
      for (const tok of tokens) {
        if (tok === "pin") {
          hasPin = true;
          resolvedMentions.push({ kind: "pin", username: "pin" });
          continue;
        }
        if (tok === "team" && teamMarker?.circle_id) {
          hasTeam = true;
          resolvedMentions.push({
            kind: "team",
            username: "team",
            circle_id: teamMarker.circle_id,
            name: teamMarker.circle_name,
          });
          continue;
        }
        const f = friendByUsername.get(tok);
        if (f) {
          resolvedMentions.push({
            kind: "friend",
            username: f.username,
            name: f.name,
            user_id: f.id,
          });
        }
      }

      const { cleaned: cleanContent, hadProfanity } = sanitizeText(content);
      if (hadProfanity) {
        toast.warning("Offensive words detected and masked automatically.");
      }
      const sceneVibeTag: Record<SceneMood, VibeOverride> = {
        love: "love_romance",
        angry: "hype_mode",
        travel: "wanderlust",
        sad: "moody_sad",
        missing: "miss_you",
      };
      const postVibe = resolveVibeSelection(
        cleanContent,
        publishScene ? sceneVibeTag[sceneVaultDraft.mood] : vibeOverride,
      );

      // User-selected media always wins. Only text-only posts without an
      // existing direct/YouTube media URL receive an automatic image.
      if (!files.length && !finalMediaUrl) {
        const smartAsset = getSmartPostAsset(cleanContent);
        finalMediaUrl = smartAsset.url;
        mediaType = smartAsset.type;
        smartAssetSource = smartAsset.source;
        smartAssetKey = smartAsset.key;
      }

      // Never publish a post whose selected media failed to attach.
      if (files.length && !finalMediaUrl) {
        throw new Error(
          `Media not attached: the selected ${mediaType === "video" ? "video" : "image"} did not return an upload URL, so the post was not published. Please try again.`,
        );
      }
      if (mediaType === "video" && (!bunnyVideo?.videoId || !finalMediaUrl)) {
        throw new Error(
          "Media not attached: the video upload finished without a Bunny video ID, so the post was not published. Please try again.",
        );
      }

      setLoadingMsg("Optimizing SEO & Posting…");
      const seo = await generatePostSEO(cleanContent);

      const postPayload = {
        author_id: user?.id || userProfile?.id,
        ...(wallOwnerId ? { wall_owner_id: wallOwnerId } : {}),
        content: cleanContent,
        media_url: finalMediaUrl,
        ...(selectedAudioUrl ? { audio_url: selectedAudioUrl } : {}),
        image_urls: imageUrls.length ? imageUrls : null,
        author: authorName,
        type: mediaType,
        post_type: "fame",
        visibility: wallOwnerId ? "public" : visibility,
        is_admin_post: user?.email === ADMIN_EMAIL,
        meta_title: seo.meta_title,
        meta_description: seo.meta_description,
        seo_keywords: seo.seo_keywords,
        metadata: {
          is_youtube: isYoutube,
          ...(bunnyVideo
            ? {
                bunny_video_id: bunnyVideo.videoId,
                bunny_library_id: bunnyVideo.libraryId,
              }
            : {}),
          vibe_tag: postVibe.primary?.tag ?? null,
          vibe_matches: postVibe.matches.map((profile) => profile.tag),
          vibe_manual: postVibe.manual,
          vibe_audio_url: selectedAudioUrl || postVibe.primary?.audioUrl || null,
          vibe_audio_title: musicFile?.name || selectedMusicTrack?.title || postVibe.primary?.audioTitle || null,
          ...(selectedAudioUrl ? { audio_url: selectedAudioUrl, vibe_audio_loop: true } : {}),
          mentions: resolvedMentions,
          has_pin: hasPin,
          has_team: hasTeam,
          mood: publishScene ? sceneVaultDraft.mood : mood || null,
          location: location.trim() || null,
          smart_asset_source: smartAssetSource,
          smart_asset_key: smartAssetKey,
          ...(videoEdit
            ? {
                media_edit: {
                  ...videoEdit,
                  audio_url: selectedMusicTrack?.audio_url ?? null,
                  audio_title: selectedMusicTrack?.title ?? null,
                },
              }
            : {}),
          ...(imageUrls.length ? { image_urls: imageUrls } : {}),
          ...(publishScene
            ? {
                scene_vault: {
                  version: 1,
                  mood: sceneVaultDraft.mood,
                  photos: scenePhotoUrls,
                  companion: sceneCompanion
                    ? { id: sceneCompanion.id, name: sceneCompanion.name, username: sceneCompanion.username }
                    : null,
                  animation_state: {
                    preset: sceneVaultDraft.mood,
                    trigger: "feed-entry",
                    started_at: new Date().toISOString(),
                  },
                },
              }
            : {}),
          // SEO also stored inside metadata as fallback in case columns aren't migrated yet
          meta_title: seo.meta_title,
          meta_description: seo.meta_description,
          seo_keywords: seo.seo_keywords,
          author_avatar:
            userProfile?.avatar_url ||
            (user as any)?.user_metadata?.picture ||
            (user as any)?.user_metadata?.avatar_url ||
            "",
          ...(surpriseTarget
            ? {
                surpriseMsg: {
                  targetUserId: surpriseTarget.id,
                  targetUserName: surpriseTarget.name,
                  customMessage: surpriseCustomMessage.trim(),
                  gifUrl: surpriseGifUrl.trim(),
                  isSeen: false,
                },
              }
            : {}),
        },
      };

      // Try full payload first; if schema cache rejects extra columns, fall back
      // to the safe minimal payload so the post always goes through.
      let inserted: any = null;
      let insertError: any = null;

      ({ data: inserted, error: insertError } = await supabase
        .from("posts")
        .insert([postPayload])
        .select("*")
        .maybeSingle());

      if (insertError) {
        const isColumnMismatch =
          insertError.code === "PGRST204" ||
          insertError.code === "42703" ||
          insertError.message?.toLowerCase().includes("column") ||
          insertError.message?.toLowerCase().includes("schema cache");

        if (isColumnMismatch) {
          if (wallOwnerId) {
            throw new Error(
              "Timeline posting is not ready yet. Apply the friend-wall database migration, then try again.",
            );
          }
          console.warn(
            "[CreatePost] Column mismatch — retrying with safe payload. Error:",
            insertError.message,
            "Full payload was:",
            postPayload,
          );
          // Minimal safe payload — only columns guaranteed to exist
          const safePayload = {
            author_id: postPayload.author_id,
            ...(wallOwnerId ? { wall_owner_id: wallOwnerId } : {}),
            content:   postPayload.content,
            media_url: postPayload.media_url,
            author:    postPayload.author,
            type:      postPayload.type,
            visibility: postPayload.visibility,
            is_admin_post: postPayload.is_admin_post,
            metadata:  postPayload.metadata,
          };
          ({ data: inserted, error: insertError } = await supabase
            .from("posts")
            .insert([safePayload])
            .select("*")
            .maybeSingle());
        } else {
          console.error("[CreatePost] posts insert failed — payload:", postPayload, "error:", insertError);
        }
      }

      if (insertError) throw insertError;

      // Update the mounted feed immediately after Supabase accepts the post.
      // The feed listener also writes this object into its cache, so the new
      // post remains visible when the composer closes without a manual refresh.
      const createdAt = new Date().toISOString();
      window.dispatchEvent(new CustomEvent("flicks:post-created", {
        detail: {
          ...(inserted || {}),
          id: inserted?.id ?? `local-${Date.now()}`,
          author_id: inserted?.author_id ?? postPayload.author_id,
           wall_owner_id: inserted?.wall_owner_id ?? wallOwnerId ?? null,
          author: inserted?.author ?? authorName,
          author_profile: {
            full_name: authorName,
            avatar_url: postPayload.metadata.author_avatar || null,
          },
          content: inserted?.content ?? postPayload.content,
          media_url: inserted?.media_url ?? postPayload.media_url,
          image_url: inserted?.image_url ?? postPayload.media_url,
           image_urls:
             inserted?.image_urls ??
             postPayload.image_urls ??
             postPayload.metadata.image_urls ??
             null,
          type: inserted?.type ?? postPayload.type,
          visibility: inserted?.visibility ?? postPayload.visibility,
          metadata: inserted?.metadata ?? postPayload.metadata,
           surpriseMsg:
             inserted?.metadata?.surpriseMsg ??
             postPayload.metadata.surpriseMsg ??
             null,
          created_at: inserted?.created_at ?? createdAt,
          likes_count: inserted?.likes_count ?? 0,
          comments_count: inserted?.comments_count ?? 0,
          shares_count: inserted?.shares_count ?? 0,
          views_count: inserted?.views_count ?? 0,
        },
      }));

      try {
        const notifierIds = new Set<string>();
        resolvedMentions.forEach(m => {
          if (m.kind === "friend" && m.user_id && m.user_id !== user?.id)
            notifierIds.add(m.user_id);
        });
        if (hasPin) {
          candidates
            .filter(c => c.kind === "friend" && c.id && c.id !== user?.id)
            .forEach(c => notifierIds.add(c.id));
        }
        if (sceneCompanion?.id && sceneCompanion.id !== user?.id) {
          notifierIds.add(sceneCompanion.id);
        }
        if (hasTeam && teamMarker?.circle_id) {
          const { data: members } = await supabase
            .from("circle_members")
            .select("user_id")
            .eq("circle_id", teamMarker.circle_id);
          (members || []).forEach((m: any) => {
            if (m.user_id && m.user_id !== user?.id) notifierIds.add(m.user_id);
          });
        }
        if (notifierIds.size > 0 && user?.id) {
          const isPriority = hasPin || hasTeam;
          const notifText = isPriority
            ? "pinned you in a priority post"
            : sceneCompanion && nid === sceneCompanion.id
              ? `tagged you in a ${sceneVaultDraft.mood} scene`
            : "mentioned you in a post";
          const rows = Array.from(notifierIds).map(nid => ({
            notifier_id: nid,
            actor_id: user.id,
            type: isPriority ? "post_pin" : "post_mention",
            entity_id: inserted?.id ?? null,
            content: notifText,
            is_read: false,
          }));
          await supabase.from("notifications").insert(rows);
        }
      } catch (notifyErr) {
        console.warn("[CreatePost] notification batch warning:", notifyErr);
      }

      setContent("");
      clearMediaSelection();
      setSceneVaultOpen(false);
      setSceneVaultDraft({ mood: "love", photos: [null, null], companionId: "" });
      setSelectedMusicTrack(null);
      setMusicFile(null);
      setMusicPickerOpen(false);
      onClose();
    } catch (err: any) {
      console.error("[CreatePost] Post publish failed:", err);
      toast.error(formatPostError(err, "Post Creation"));
    } finally {
      setLoading(false);
      setLoadingMsg("Post Vibe");
      setVideoUploadProgress(null);
      setUploadingBunnyVideoId(null);
    }
  };

  const validPollOptionCount = pollOptions.filter((option) => option.trim()).length;
  const canPost = !loading && (pollEnabled
    ? Boolean(pollQuestion.trim()) && validPollOptionCount >= 2
    : Boolean(content.trim()) || files.length > 0);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className={`fixed inset-0 ${wallOwnerId ? "z-[9900]" : "z-[998]"} bg-slate-950/55 backdrop-blur-[6px]`}
            onClick={onClose}
          />

          <div className={`fixed inset-0 ${wallOwnerId ? "z-[9901]" : "z-[999]"} flex items-start justify-center pointer-events-none sm:items-center`}>
            <motion.div
              initial={{ y: -12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -12, opacity: 0 }}
              transition={{ type: "spring", damping: 28, stiffness: 220 }}
              className="pointer-events-auto relative flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none border border-transparent bg-white shadow-[0_24px_80px_rgba(23,37,84,0.14)] sm:h-[92dvh] sm:max-h-[92dvh] sm:max-w-2xl sm:rounded-[2rem]"
              style={{
                border: "1px solid transparent",
                background: "linear-gradient(#fff,#fff) padding-box, linear-gradient(135deg,#e879f9,#60a5fa,#22d3ee) border-box",
                boxShadow: "0 24px 80px rgba(23,37,84,.18), 0 0 32px rgba(139,92,246,.16)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                <span className="absolute -right-24 -top-20 h-56 w-56 rounded-full bg-[#E9FBEF]/80 blur-[72px]" />
                <span className="absolute -bottom-28 -left-24 h-60 w-60 rounded-full bg-[#FFE8EC]/65 blur-[72px]" />
                <span className="absolute -left-16 top-28 h-28 w-28 rounded-full bg-[#FFE8EC]/35 blur-[54px]" />
              </div>

              <header
                className="relative z-10 flex flex-none items-center gap-1 border-b border-slate-200/80 bg-white/90 pl-1 pr-2 backdrop-blur-md sm:gap-2 sm:px-4"
                style={{
                  // Android WebViews can report 0 for the safe-area inset while
                  // still drawing under the status bar, so keep a real minimum
                  // top padding instead of trusting the inset alone.
                  paddingTop:
                    "max(1.75rem, calc(env(safe-area-inset-top, 0px) + 0.25rem))",
                  paddingBottom: "0.375rem",
                }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Back"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#172554] transition hover:bg-[#FFF0F2] active:scale-90 touch-manipulation"
                >
                  <ArrowLeft size={22} strokeWidth={2.25} />
                </button>
                <h1
                  className="min-w-0 flex-1 truncate px-1 text-center text-[15px] font-black leading-tight tracking-[-0.02em] text-[#172554] sm:text-[20px]"
                  title={
                    wallOwnerName
                      ? `Post on ${wallOwnerName}'s Timeline`
                      : "Create a Post"
                  }
                >
                  {wallOwnerName ? `Post on ${wallOwnerName}'s Timeline` : "Create a Post"}
                </h1>
                <div className="flex h-11 w-10 shrink-0 items-center justify-center">
                  {Boolean(content || files.length) ? (
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      aria-label="Save draft"
                      data-testid="button-save-draft"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 active:scale-95"
                    >
                      <BookmarkPlus size={19} />
                    </button>
                  ) : null}
                </div>
              </header>

              <div className="relative z-10 flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-4 sm:px-7">
                  <div className="flex items-center gap-3 sm:gap-4">
                    <ActiveStatusAvatar
                      src={userProfile?.avatar_url}
                      name={userProfile?.full_name || "Your"}
                      size={48}
                      online={onlineUserIds.has(userProfile?.id || "")}
                      className="shrink-0"
                      imageTestId="img-avatar-create-post"
                    />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-black text-[#172554]">
                        {userProfile?.full_name || "Your post"}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-slate-500">
                        {wallOwnerName
                          ? `Write something on ${wallOwnerName}'s timeline...`
                          : "Write something worth sharing"}
                      </p>
                    </div>

                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => openFilePicker(fileInputRef.current)}
                        data-testid="button-add-media"
                        className="flex h-[3.35rem] min-w-[6.25rem] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 via-violet-600 to-sky-500 px-3 text-[12px] font-extrabold leading-tight text-white shadow-[0_8px_22px_rgba(124,58,237,.32)] transition hover:brightness-105 active:scale-95 sm:min-w-[7.5rem] sm:px-4 sm:text-sm"
                      >
                        <Camera size={20} strokeWidth={2.4} />
                        <span>Media /<br className="sm:hidden" /> Photo</span>
                      </button>
                      <input
                        id="gallery-picker"
                        type="file"
                        multiple
                        className="sr-only"
                        accept="image/*,video/*,.mp4,.mov,.m4v,.3gp,.webm,.mkv,.avi,.jpg,.jpeg,.png,.webp,.gif,.heic"
                        onChange={handleFileChange}
                        ref={fileInputRef}
                      />
                      <button
                        type="button"
                        onClick={() => openFilePicker(cameraInputRef.current)}
                        aria-label="Open camera"
                        data-testid="button-open-camera"
                        className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white shadow-md"
                      >
                        <Camera size={12} />
                      </button>
                    </div>
                    <input
                      id="camera-picker"
                      ref={cameraInputRef}
                      type="file"
                      className="sr-only"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileChange}
                    />
                  </div>

                  <section className="overflow-hidden rounded-[1.5rem] border border-slate-200 bg-[#fffefa] shadow-[0_8px_24px_rgba(15,23,42,0.08)] transition focus-within:border-sky-300 focus-within:ring-4 focus-within:ring-sky-100">
                    <style>{`@keyframes create-post-pen-writing { 0%,100% { transform: translateY(0) rotate(-8deg); } 50% { transform: translateY(-2px) rotate(2deg); } }`}</style>
                    <div className="flex items-center justify-between px-4 pb-1 pt-3">
                      <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-600">
                        Caption
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        Your story, in your words
                      </span>
                    </div>
                    <div
                      ref={captionInputWrapRef}
                      className="relative border-t border-slate-200/70"
                      style={{
                        fontFamily: "'Caveat', cursive",
                        backgroundImage:
                          "linear-gradient(to right, transparent 0, transparent 38px, rgba(239,68,68,0.22) 39px, transparent 40px), repeating-linear-gradient(to bottom, #fffefa 0px, #fffefa 31px, rgba(148,163,184,0.25) 32px, #fffefa 33px)",
                      }}
                      onFocusCapture={() => {
                        setCaptionFocused(true);
                        requestAnimationFrame(updatePenPosition);
                      }}
                      onBlurCapture={() => setCaptionFocused(false)}
                      onKeyUpCapture={() => requestAnimationFrame(updatePenPosition)}
                      onClickCapture={() => requestAnimationFrame(updatePenPosition)}
                      onScrollCapture={() => requestAnimationFrame(updatePenPosition)}
                    >
                      <MentionInput
                        autoFocus
                        value={content}
                        onChange={(nextContent) => {
                          setContent(nextContent);
                          requestAnimationFrame(updatePenPosition);
                        }}
                        candidates={candidates}
                        placeholder={captionPlaceholder.slice(0, placeholderIndex)}
                        className="relative z-[1] box-border h-[min(38dvh,24rem)] min-h-[12rem] max-h-[42dvh] w-full resize-none overflow-y-auto border-0 bg-transparent py-2 pl-12 pr-4 text-[25px] font-medium leading-8 text-[#26351d] caret-[#55742e] placeholder:text-[#899276] outline-none pointer-events-auto"
                        testId="input-post-content"
                      />
                      {captionFocused && (
                        <PenLine
                          aria-hidden="true"
                          className="pointer-events-none absolute z-[2] h-4 w-4 text-[#55742e] drop-shadow-sm"
                          style={{
                            left: penPosition.left,
                            top: penPosition.top,
                            animation: "create-post-pen-writing 800ms ease-in-out infinite",
                          }}
                        />
                      )}
                    </div>
                    <div className="flex justify-end px-4 py-2 text-[10px] font-semibold text-slate-400">
                      {content.length} characters
                    </div>
                  </section>

                  <div className="flex justify-end">
                    <label className="flex items-center gap-1.5 text-[10px] font-bold text-violet-700">
                      <span>Vibe</span>
                      <select
                        aria-label="Choose post vibe"
                        value={vibeOverride ?? "auto"}
                        onChange={(event) => {
                          const value = event.target.value;
                          setVibeOverride(value === "auto" ? null : value as VibeOverride);
                        }}
                        className="max-w-[10rem] rounded-full border border-violet-200 bg-white/80 px-2.5 py-1.5 text-[11px] font-bold text-violet-800 outline-none focus:ring-2 focus:ring-violet-300"
                      >
                        <option value="auto">Automatic</option>
                        <option value="none">No vibe</option>
                        {VIBE_PROFILES.map((profile) => (
                          <option key={profile.tag} value={profile.tag}>
                            {profile.icon} {profile.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {!wallOwnerId && <div className="flex gap-2.5 sm:gap-3">
                    <label className="relative flex min-w-0 flex-1 items-center gap-2 rounded-full border border-fuchsia-200 bg-gradient-to-r from-fuchsia-50 to-violet-50 px-3 py-2.5 shadow-[0_5px_16px_rgba(168,85,247,.09)] focus-within:ring-4 focus-within:ring-fuchsia-100">
                      <Smile size={21} className="shrink-0 text-violet-600" />
                      <select
                        aria-label="Post mood"
                        data-testid="select-post-mood"
                        value={mood}
                        onChange={(e) => setMood(e.target.value)}
                        className="min-w-0 flex-1 appearance-none bg-transparent text-[14px] font-bold text-violet-800 outline-none"
                      >
                        <option value="">Mood</option>
                        <option value="happy">Happy 😄</option>
                        <option value="excited">Excited 🤩</option>
                        <option value="grateful">Grateful 🙏</option>
                        <option value="chill">Chill 😌</option>
                        <option value="thoughtful">Thoughtful 🤔</option>
                        <option value="inspired">Inspired ✨</option>
                      </select>
                      <ChevronDown size={16} className="pointer-events-none shrink-0 text-violet-600" />
                    </label>

                    <label className="relative flex min-w-0 flex-1 items-center gap-2 rounded-full border border-sky-200 bg-gradient-to-r from-sky-50 to-blue-50 px-3 py-2.5 shadow-[0_5px_16px_rgba(59,130,246,.08)] focus-within:ring-4 focus-within:ring-sky-100">
                      <Globe size={20} className="shrink-0 text-blue-600" />
                      <select
                        aria-label="Post audience"
                        data-testid="select-post-audience"
                        value={visibility}
                        onChange={(e) => setVisibility(e.target.value as "public" | "friends_only")}
                        className="min-w-0 flex-1 appearance-none bg-transparent text-[14px] font-bold text-blue-900 outline-none"
                      >
                        <option value="public">Public &amp; Friends</option>
                        <option value="friends_only">Friends only</option>
                      </select>
                      <ChevronDown size={16} className="pointer-events-none shrink-0 text-blue-700" />
                    </label>
                  </div>}

                  <AnimatePresence initial={false}>
                    {pollEnabled && (
                      <motion.section
                        initial={{ opacity: 0, height: 0, y: -6 }}
                        animate={{ opacity: 1, height: "auto", y: 0 }}
                        exit={{ opacity: 0, height: 0, y: -6 }}
                        className="overflow-hidden rounded-[1.35rem] border border-fuchsia-200/90 bg-gradient-to-br from-white via-fuchsia-50/70 to-sky-50/80 p-4 shadow-[0_10px_28px_rgba(139,92,246,.12)]"
                        aria-label="Create a poll"
                      >
                        <div className="mb-3 flex items-center gap-2 text-violet-800">
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-600 to-violet-600 text-white shadow-[0_5px_16px_rgba(139,92,246,.28)]">
                            <BarChart3 size={18} />
                          </span>
                          <div>
                            <h2 className="text-sm font-black">Poll &amp; Survey</h2>
                            <p className="text-[11px] font-medium text-slate-500">Add a question and at least two choices.</p>
                          </div>
                        </div>
                        <label className="block text-xs font-bold text-slate-600">
                          Question
                          <textarea
                            value={pollQuestion}
                            onChange={(e) => setPollQuestion(e.target.value)}
                            maxLength={240}
                            rows={2}
                            placeholder="What would you like to ask?"
                            data-testid="input-poll-question"
                            className="mt-1.5 w-full resize-none rounded-xl border border-violet-200 bg-white/90 px-3 py-2.5 text-sm font-semibold text-[#172554] outline-none transition focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                          />
                        </label>
                        <div className="mt-3 space-y-2">
                          {pollOptions.map((option, index) => (
                            <div key={index} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={option}
                                onChange={(e) => setPollOptions((current) =>
                                  current.map((value, optionIndex) =>
                                    optionIndex === index ? e.target.value : value,
                                  ),
                                )}
                                maxLength={120}
                                placeholder={`Choice ${index + 1}`}
                                aria-label={`Poll choice ${index + 1}`}
                                data-testid={`input-poll-option-${index + 1}`}
                                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white/90 px-3 py-2.5 text-sm font-medium text-[#172554] outline-none transition focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                              />
                              {pollOptions.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => setPollOptions((current) => current.filter((_, optionIndex) => optionIndex !== index))}
                                  aria-label={`Remove choice ${index + 1}`}
                                  data-testid={`button-remove-poll-option-${index + 1}`}
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <X size={16} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPollOptions((current) => current.length < 6 ? [...current, ""] : current)}
                          disabled={pollOptions.length >= 6}
                          data-testid="button-add-poll-option"
                          className="mt-3 rounded-full border border-violet-200 bg-white/80 px-3.5 py-2 text-xs font-extrabold text-violet-700 transition hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          + Add choice
                        </button>
                      </motion.section>
                    )}
                  </AnimatePresence>

                  <AnimatePresence>
                    {showLocationInput && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                      >
                        <div className="relative">
                          <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#FF3B4D]" />
                          <input
                            type="text"
                            value={location}
                            onChange={(e) => setLocation(e.target.value)}
                            placeholder="e.g. Delhi, Mumbai, Goa..."
                            data-testid="input-post-location"
                            className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm font-medium text-[#172554] outline-none transition-all focus:border-[#FF6B7A] focus:ring-2 focus:ring-[#FFE8EC]"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <SceneVaultAttachment
                    isOpen={sceneVaultOpen}
                    draft={sceneVaultDraft}
                    companions={friendCandidates.map(({ id, name, username }) => ({ id, name, username }))}
                    isPublishing={loading}
                    onDraftChange={setSceneVaultDraft}
                    onClose={() => setSceneVaultOpen(false)}
                    onPublish={() => { void handlePost({ publishScene: true }); }}
                  />

                  {activeMediaError && (
                    <div
                      role="alert"
                      data-testid="media-attach-error"
                      className="rounded-2xl border border-rose-300 bg-rose-50 p-3 text-rose-900"
                    >
                      <p className="text-[12px] font-black">Media not attached</p>
                      <p className="mt-1 text-[11px] font-semibold leading-snug">{activeMediaError}</p>
                      <p className="mt-1 text-[10px] font-bold text-rose-700">
                        Publishing is blocked while this error is shown, so nothing is posted without your video.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openFilePicker(fileInputRef.current)}
                          className="rounded-full bg-rose-600 px-3 py-1.5 text-[11px] font-black text-white"
                        >
                          Choose video again
                        </button>
                        <button
                          type="button"
                          onClick={clearMediaBlock}
                          className="rounded-full border border-rose-300 px-3 py-1.5 text-[11px] font-black text-rose-700"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  <AnimatePresence>
                    {previews.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        className="relative overflow-hidden rounded-[1.25rem] border border-lime-300 bg-lime-100 shadow-[0_10px_30px_rgba(132,204,22,0.12)]"
                      >
                        <div className={`grid gap-1.5 p-1.5 ${previews.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                          {previews.map((previewUrl, index) => (
                            <div
                              key={previewUrl}
                              className={`relative overflow-hidden rounded-xl bg-lime-100 ${previews.length === 1 ? "aspect-[16/10]" : "aspect-square"}`}
                            >
                              {getMediaKind(files[index]) === "video" ? (
                                <div className="relative h-full w-full">
                                  <video
                                    src={previewUrl}
                                    className="h-full w-full object-contain"
                                    controls
                                    preload="none"
                                    style={
                                      index === 0 && videoEdit?.filterCss
                                        ? { filter: videoEdit.filterCss }
                                        : undefined
                                    }
                                  />
                                  {index === 0 && videoEdit ? (
                                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                                      {videoEdit.text && (
                                        <span
                                          className="absolute whitespace-pre-wrap"
                                          style={{
                                            left: `${videoEdit.text.x * 100}%`,
                                            top: `${videoEdit.text.y * 100}%`,
                                            transform: "translate(-50%, -50%)",
                                            color: videoEdit.text.color,
                                            ...editorFontStyle(videoEdit.text.font),
                                            fontSize: Math.max(11, videoEdit.text.size * 0.5),
                                            maxWidth: "88%",
                                            textAlign: "center",
                                            lineHeight: 1.14,
                                            textShadow: "0 2px 8px rgba(0,0,0,0.55)",
                                          }}
                                        >
                                          {videoEdit.text.value}
                                        </span>
                                      )}
                                      {videoEdit.stickers.map((sticker) => (
                                        <span
                                          key={sticker.id}
                                          className="absolute"
                                          style={{
                                            left: `${sticker.x * 100}%`,
                                            top: `${sticker.y * 100}%`,
                                            transform: "translate(-50%, -50%)",
                                            fontSize: Math.max(12, sticker.size * 0.9),
                                            lineHeight: 1,
                                          }}
                                        >
                                          {sticker.emoji}
                                        </span>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              ) : (
                                <img src={previewUrl} className="h-full w-full object-cover" alt={`Selected image ${index + 1}`} decoding="async" />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (getMediaKind(files[index]) === "video") setVideoEdit(null);
                                  const nextFiles = files.filter((_, fileIndex) => fileIndex !== index);
                                  const removedPreview = previews[index];
                                  if (removedPreview) URL.revokeObjectURL(removedPreview);
                                  const nextPreviews = previews.filter((_, previewIndex) => previewIndex !== index);
                                  previewUrlsRef.current = nextPreviews;
                                  setFiles(nextFiles);
                                  setPreviews(nextPreviews);
                                }}
                                className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#84cc16] text-slate-950 transition-colors hover:bg-lime-300 active:scale-90"
                                aria-label={`Remove image ${index + 1}`}
                                data-testid={`button-remove-media-${index + 1}`}
                              >
                                <X size={14} strokeWidth={2.5} />
                              </button>
                            </div>
                          ))}
                        </div>
                        {files.length > 1 && (
                          <p className="px-3 pb-1 text-[11px] font-bold text-lime-900">
                            {files.length}/5 media files selected
                          </p>
                        )}
                        <div
                          className="absolute bottom-2 right-2"
                        >
                          <button
                            type="button"
                            onClick={() => openFilePicker(addMoreInputRef.current)}
                            data-testid="label-add-more-media"
                            className="flex items-center gap-1 rounded-full bg-[#84cc16] px-3 py-1.5 text-[11px] font-bold text-slate-950 transition-colors hover:bg-lime-300"
                          >
                            <ImageIcon size={11} /> Add More
                          </button>
                          <input
                            ref={addMoreInputRef}
                            id="add-more-picker"
                            type="file"
                            multiple
                            className="sr-only"
                            accept="image/*"
                            onChange={handleFileChange}
                            data-testid="input-add-more-media"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {(files.some((file) => getMediaKind(file) === "image") || sceneVaultDraft.photos.some(Boolean)) && (
                    <section className="rounded-2xl border border-pink-200 bg-gradient-to-r from-white to-rose-50/70 p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 to-violet-600 text-white"><Music2 size={17} /></span>
                          <span className="min-w-0">
                            <span className="block text-xs font-black text-slate-800">{musicFile?.name || selectedMusicTrack?.title || "Add Song / Audio"}</span>
                            <span className="mt-0.5 block truncate text-[10px] text-slate-500">{musicFile ? "Your uploaded track" : selectedMusicTrack ? selectedMusicTrack.artist : "Background music for this photo post"}</span>
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {(musicFile || selectedMusicTrack) && (
                            <button type="button" onClick={() => { setMusicFile(null); setSelectedMusicTrack(null); }} className="text-[10px] font-bold text-slate-500 hover:text-rose-600">Clear</button>
                          )}
                          <button
                            type="button"
                            onClick={() => setMusicPickerOpen((open) => !open)}
                            aria-expanded={musicPickerOpen}
                            aria-label="Add Song / Audio"
                            data-testid="button-toggle-post-audio"
                            className="rounded-full bg-gradient-to-r from-pink-600 to-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-sm"
                          >
                            {musicPickerOpen ? "Close" : "🎵 Add Song / Audio"}
                          </button>
                        </div>
                      </div>
                      <AnimatePresence initial={false}>
                        {musicPickerOpen && (
                          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                              <label className="sr-only" htmlFor="post-music-track">Choose a background track</label>
                              <select
                                id="post-music-track"
                                value={selectedMusicTrack?.id || ""}
                                onChange={(event) => {
                                  const track = musicTracks.find(({ id }) => id === event.target.value) || null;
                                  setSelectedMusicTrack(track);
                                  if (track) setMusicFile(null);
                                }}
                                data-testid="select-post-music-track"
                                className="h-10 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-pink-400"
                              >
                                <option value="">{musicTracks.length ? "Choose from music library" : "No curated tracks available"}</option>
                                {musicTracks.map((track) => <option key={track.id} value={track.id}>{track.title} · {track.artist}</option>)}
                              </select>
                              <button type="button" onClick={() => openFilePicker(audioFileInputRef.current)} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-dashed border-pink-300 bg-white px-3 text-xs font-bold text-pink-700 hover:bg-pink-50">
                                <Music2 size={14} /> 📱 Phone Upload
                              </button>
                              <input
                                ref={audioFileInputRef}
                                type="file"
                                accept=".mp3,audio/mpeg,audio/mp3"
                                className="sr-only"
                                data-testid="input-post-music-file"
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  if (file) {
                                    if (!(file.type === "audio/mpeg" || file.type === "audio/mp3" || file.name.toLowerCase().endsWith(".mp3"))) {
                                      toast.error("Choose an MP3 audio file.");
                                    } else if (file.size > 25 * 1024 * 1024) {
                                      toast.error("Audio files must be 25 MB or smaller.");
                                    } else {
                                      setMusicFile(file);
                                      setSelectedMusicTrack(null);
                                    }
                                  }
                                  event.target.value = "";
                                }}
                              />
                            </div>
                            <p className="mt-2 text-[10px] text-slate-400">A selected song replaces the video’s recorded audio when attached to a video post.</p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </section>
                  )}

                  {/* The bottom-row Surprise action reveals these friend-tag fields. */}
                  {surpriseEnabled && (
                  <div className="rounded-[1.35rem] border border-[#FF3B4D]/20 bg-gradient-to-br from-white via-[#FFF8FA] to-[#FFE8EC]/70 p-1 shadow-[0_12px_30px_rgba(255,59,77,0.08)]">
                    <button
                      type="button"
                      onClick={() => setSurpriseEnabled((enabled) => !enabled)}
                      data-testid="button-expand-surprise-details"
                      className="flex min-h-[6.4rem] w-full items-center justify-between gap-3 rounded-[1.1rem] border-l-4 border-[#FF3B4D] px-4 py-3 text-left transition-colors hover:bg-white/70"
                      aria-pressed={surpriseEnabled}
                    >
                      <span className="flex min-w-0 items-center gap-4">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FFE8EC] text-[#FF3B4D] shadow-[0_6px_16px_rgba(255,59,77,0.12)]">
                          <Gift size={27} strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[19px] font-black tracking-[-0.02em] text-[#172554]">
                            Add Surprise Tag
                          </span>
                          <span className="mt-0.5 block text-[14px] font-medium text-slate-500">
                            Tag someone for a surprise
                          </span>
                        </span>
                      </span>
                      <ChevronDown
                        size={23}
                        className={`shrink-0 text-[#172554] transition-transform ${surpriseEnabled ? "rotate-180" : ""}`}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {surpriseEnabled && (
                        <motion.div
                          initial={{ opacity: 0, height: 0, y: -4 }}
                          animate={{ opacity: 1, height: "auto", y: 0 }}
                          exit={{ opacity: 0, height: 0, y: -4 }}
                          className="space-y-2 overflow-hidden px-4 pb-4 pt-2"
                        >
                          <label className="block text-[11px] font-black uppercase tracking-wide text-[#D92B3D]">
                            Choose a friend
                            <select
                              value={surpriseTargetId}
                              onChange={(e) => setSurpriseTargetId(e.target.value)}
                              data-testid="select-surprise-friend"
                              className="mt-1.5 w-full rounded-xl border border-[#FF3B4D]/15 bg-white px-3 py-2.5 text-sm font-bold text-[#172554] outline-none focus:border-[#FF6B7A] focus:ring-2 focus:ring-[#FFE8EC]"
                            >
                              <option value="">
                                {friendCandidates.length ? "Select a connected friend" : "No connected friends found"}
                              </option>
                              {friendCandidates.map((friend) => (
                                <option key={friend.id} value={friend.id}>
                                  {friend.name} · @{friend.username}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[11px] font-black uppercase tracking-wide text-[#D92B3D]">
                            Custom message
                            <textarea
                              value={surpriseCustomMessage}
                              onChange={(e) => setSurpriseCustomMessage(e.target.value)}
                              rows={2}
                              maxLength={240}
                              placeholder="Write something special..."
                              data-testid="input-surprise-message"
                              className="mt-1.5 w-full resize-none rounded-xl border border-[#FF3B4D]/15 bg-white px-3 py-2.5 text-sm font-medium text-[#172554] outline-none focus:border-[#FF6B7A] focus:ring-2 focus:ring-[#FFE8EC]"
                            />
                          </label>
                          <label className="block text-[11px] font-black uppercase tracking-wide text-[#D92B3D]">
                            GIF URL <span className="font-medium normal-case text-slate-400">(optional)</span>
                            <input
                              type="url"
                              value={surpriseGifUrl}
                              onChange={(e) => setSurpriseGifUrl(e.target.value)}
                              placeholder="https://media.giphy.com/..."
                              data-testid="input-surprise-gif"
                              className="mt-1.5 w-full rounded-xl border border-[#FF3B4D]/15 bg-white px-3 py-2.5 text-sm font-medium text-[#172554] outline-none focus:border-[#FF6B7A] focus:ring-2 focus:ring-[#FFE8EC]"
                            />
                          </label>
                          <p className="text-[10px] font-semibold text-[#D92B3D]/70">
                            Only accepted friends appear here, and the relationship is checked again when you post.
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  )}

                </div>

                <div className="sticky bottom-0 z-20 flex-none border-t border-slate-200/80 bg-white/95 px-3 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] shadow-[0_-10px_28px_rgba(23,37,84,0.09)] backdrop-blur-xl sm:px-5 sm:pt-3">
                  <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_minmax(6rem,1.35fr)] items-center gap-1 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setPollEnabled((enabled) => !enabled)}
                      aria-pressed={pollEnabled}
                      data-testid="button-toggle-poll"
                      className={`flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-center transition active:scale-95 touch-manipulation ${
                        pollEnabled ? "bg-fuchsia-50 text-fuchsia-700" : "text-violet-700 hover:bg-violet-50"
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-600 to-violet-600 text-white shadow-[0_4px_12px_rgba(139,92,246,.24)]">
                        <BarChart3 size={17} strokeWidth={2.3} />
                      </span>
                      <span className="text-[10px] font-extrabold leading-[1.05] sm:text-[11px]">Poll &amp; Survey</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowLocationInput((open) => !open)}
                      aria-pressed={showLocationInput}
                      data-testid="button-toggle-location"
                      className={`flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-center transition active:scale-95 touch-manipulation ${
                        showLocationInput ? "bg-sky-50 text-sky-700" : "text-sky-700 hover:bg-sky-50"
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_4px_12px_rgba(59,130,246,.24)]">
                        <MapPin size={17} strokeWidth={2.3} />
                      </span>
                      <span className="text-[10px] font-extrabold leading-[1.05] sm:text-[11px]">Location</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSurpriseEnabled((enabled) => !enabled)}
                      aria-pressed={surpriseEnabled}
                      data-testid="button-toggle-surprise"
                      className={`flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-center transition active:scale-95 touch-manipulation ${
                        surpriseEnabled ? "bg-rose-50 text-rose-700" : "text-rose-600 hover:bg-rose-50"
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-500 text-white shadow-[0_4px_12px_rgba(244,63,94,.22)]">
                        <Gift size={17} strokeWidth={2.3} />
                      </span>
                      <span className="text-[10px] font-extrabold leading-[1.05] sm:text-[11px]">Surprise</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSceneVaultOpen((open) => !open)}
                      aria-pressed={sceneVaultOpen}
                      aria-expanded={sceneVaultOpen}
                      data-testid="button-toggle-scene-vault"
                      className={`flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-center transition active:scale-95 touch-manipulation ${
                        sceneVaultOpen ? "bg-cyan-50 text-cyan-800" : "text-cyan-800 hover:bg-cyan-50"
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-cyan-700 text-white shadow-[0_4px_12px_rgba(8,145,178,.2)]">
                        <Clapperboard size={17} strokeWidth={2.2} />
                      </span>
                      <span className="text-[9px] font-extrabold leading-[1.05] sm:text-[11px]">Scene Vault</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { void handlePost(); }}
                      disabled={!canPost}
                      data-testid="button-submit-post"
                      className="flex min-h-[3.75rem] min-w-0 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 via-violet-600 to-blue-500 px-3 text-[14px] font-black text-white shadow-[0_8px_22px_rgba(124,58,237,.32)] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 touch-manipulation sm:px-5 sm:text-[15px]"
                    >
                      {loading ? (
                        <>
                          <Loader2 size={17} className="shrink-0 animate-spin" />
                          <span className="truncate">{loadingMsg}</span>
                        </>
                      ) : (
                        <>
                          <Send size={18} strokeWidth={2.3} />
                          <span className="truncate">
                            {pollEnabled ? "Publish Poll" : wallOwnerId ? "Post to Wall" : "Post"}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
          {createPortal(
            <FameMediaEditor
              isOpen={Boolean(editorFile)}
              file={editorFile}
              onClose={() => {
                editorQueueRef.current = [];
                setEditorFile(null);
              }}
              onDone={handleEditorDone}
            />,
            document.body,
          )}
          {loading && (videoUploadProgress !== null ||
            bunnyUploadStatus.phase === "checking" ||
            bunnyUploadStatus.phase === "processing") && (
            <div className="fixed inset-0 z-[10000]">
              <BunnyCreatorProcessingOverlay
                state={bunnyUploadStatus}
                uploadProgress={videoUploadProgress}
              />
            </div>
          )}
        </>
      )}
    </AnimatePresence>
  );
};

export default CreatePost;
