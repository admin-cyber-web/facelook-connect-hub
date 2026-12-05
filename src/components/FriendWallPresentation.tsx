import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Clock3,
  Heart,
  Image as ImageIcon,
  LockKeyhole,
  MessageCircle,
  PenLine,
  RotateCw,
  Share2,
  Trash2,
  Video,
} from "lucide-react";
import AutoPlayMutedVideo from "@/components/AutoPlayMutedVideo";
import ProfileWallReelsModal from "@/components/ProfileWallReelsModal";
import BunnyCreatorProcessingOverlay from "@/components/BunnyCreatorProcessingOverlay";
import ProfilePostActions from "./ProfilePostActions";
import SavePostButton from "./SavePostButton";
import { getBunnyVideoThumbnailUrl, useBunnyVideoStatus } from "@/hooks/useBunnyVideoStatus";
import { useDismissableReactionPicker } from "./ReactionBar";

// Same reaction set as the main FameFeed post card.
const WALL_REACTIONS = [
  { type: "like", emoji: "👍", label: "Like" },
  { type: "fire", emoji: "🔥", label: "Fire" },
  { type: "haha", emoji: "😂", label: "Haha" },
  { type: "wow", emoji: "😮", label: "Wow" },
  { type: "sad", emoji: "😢", label: "Sad" },
  { type: "angry", emoji: "😠", label: "Angry" },
];

const reactionEmojiFor = (type?: string | null) => {
  if (type === "love") return "❤️";
  return WALL_REACTIONS.find((reaction) => reaction.type === type)?.emoji ?? "👍";
};

const CAPTION_CLAMP_LENGTH = 90;
const SWIPE_DELETE_WIDTH = 88;
const LONG_PRESS_MS = 450;

export type FriendWallCommentView = {
  id: string;
  userId: string;
  authorName: string;
  content: string;
  createdAt: string;
  parentId?: string | null;
  isHidden?: boolean;
  hiddenByName?: string | null;
};

export type FriendWallPostView = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  content: string;
  createdAt: string;
  mediaUrl?: string | null;
  videoUrl?: string | null;
  imageUrl?: string | null;
  imageUrls?: string[] | null;
  mediaType?: string | null;
  type?: string | null;
  coverUrl?: string | null;
  bunnyVideoId?: string | null;
  bunnyReady?: boolean;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  likedByCurrentUser: boolean;
  reactionType?: string | null;
  comments?: FriendWallCommentView[];
};

export type FriendWallPresentationProps = {
  friendName: string;
  canPost: boolean;
  posts: FriendWallPostView[];
  loading: boolean;
  error: string | null;
  likeBusyPostId?: string | null;
  currentUserId: string;
  blockedAuthorIds?: string[];
  friendAuthorIds?: string[];
  onOpenComposer: () => void;
  isOwnProfile?: boolean;
  onCreateHook?: () => void;
  onLike: (postId: string, reactionType?: string) => void;
  onShare: (postId: string) => void;
  onPostEdited: (postId: string, content: string) => void;
  onPostDeleted: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  onAuthorBlockChange?: (authorId: string, blocked: boolean) => void;
  onAuthorUnfriend?: (authorId: string) => void;
  onOpenPostDetail: (postId: string) => void;
  onVideoReady: (postId: string) => void;
  onRetry: () => void;
};

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { label: "Recently", dateTime: undefined };

  return {
    label: new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date),
    dateTime: date.toISOString(),
  };
}

function isVideoPost(post: FriendWallPostView) {
  const kind = `${post.mediaType ?? ""} ${post.type ?? ""}`.toLowerCase();
  const url = (post.videoUrl || post.mediaUrl || "").split(/[?#]/, 1)[0];
  return (
    Boolean(post.videoUrl) ||
    kind.includes("video") ||
    kind.includes("reel") ||
    kind.includes("hook") ||
    /\.m3u8$/i.test(url) ||
    /\.(mp4|webm|ogg|mov|m4v)$/i.test(url) ||
    post.videoUrl?.startsWith("data:video/") === true
  );
}

function countLabel(count: number, singular: string) {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

function Avatar({
  name,
  src,
  size = "regular",
}: {
  name: string;
  src?: string | null;
  size?: "regular" | "small";
}) {
  const sizeClass = size === "small" ? "h-8 w-8 text-[10px]" : "h-10 w-10 text-xs";

  return (
    <div
      className={`profile-nav-wall-avatar flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-full border border-fuchsia-200/20 bg-gradient-to-br from-fuchsia-300/25 via-violet-300/20 to-cyan-200/20 font-extrabold text-fuchsia-50`}
    >
      {src ? (
        <img
          src={src}
          alt={`${name}'s profile`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </div>
  );
}

function PostSkeleton({ index }: { index: number }) {
  return (
    <div
      className="animate-pulse rounded-[1.35rem] border border-white/[0.08] bg-white/[0.035] p-4"
      aria-hidden="true"
      data-testid={`skeleton-wall-post-${index}`}
    >
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-full bg-white/10" />
        <div className="space-y-2">
          <div className="h-3 w-28 rounded-full bg-white/10" />
          <div className="h-2.5 w-20 rounded-full bg-white/[0.07]" />
        </div>
      </div>
      <div className="mt-5 space-y-2">
        <div className="h-3 w-full rounded-full bg-white/[0.08]" />
        <div className="h-3 w-4/5 rounded-full bg-white/[0.08]" />
      </div>
      <div className="mt-5 h-40 rounded-2xl bg-white/[0.06]" />
      <div className="mt-4 h-8 w-2/3 rounded-full bg-white/[0.06]" />
    </div>
  );
}

function WallPostCaption({
  postId,
  content,
}: {
  postId: string;
  content: string;
}) {
  const [expanded, setExpanded] = useState(false);
  // The opening line reads like a headline; the rest of the caption keeps its
  // normal weight. Both live in the same paragraph so the 2-line clamp, the
  // preserved line breaks and the More/Less toggle behave exactly as before.
  const firstBreak = content.indexOf("\n");
  const headline = firstBreak === -1 ? content : content.slice(0, firstBreak);
  const remainder = firstBreak === -1 ? "" : content.slice(firstBreak);
  const isLong =
    content.length > CAPTION_CLAMP_LENGTH || content.split("\n").length > 2;

  return (
    <div className="px-4 pb-4 sm:px-5">
      <p
        className={`whitespace-pre-wrap break-words text-[13px] leading-[1.7] text-violet-50/80 sm:text-sm ${
          !expanded && isLong ? "line-clamp-2" : ""
        }`}
        data-testid={`text-post-content-${postId}`}
      >
        <span className="font-bold" data-testid={`text-post-headline-${postId}`}>
          {headline}
        </span>
        {remainder}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          className="mt-0.5 min-h-6 text-[11px] font-extrabold uppercase tracking-[0.08em] text-cyan-200/80 transition-colors hover:text-cyan-100"
          data-testid={`button-caption-toggle-${postId}`}
        >
          {expanded ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

function SwipeableWallPost({
  canDelete,
  bleed = false,
  onDelete,
  children,
}: {
  canDelete: boolean;
  /** Full-bleed video cards must not be clipped by the swipe container. */
  bleed?: boolean;
  onDelete: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  // Dragging only turns on once the gesture is clearly horizontal. Doing it on
  // touchstart promoted a transform layer on every card a finger touched and
  // made the timeline stutter while scrolling vertically.
  const [dragging, setDragging] = useState(false);
  // Keeps the transform alive while the card animates back, then drops the
  // layer so idle cards are never promoted.
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The delete tray must only exist while the card is actually swiped open.
  // Rendering it permanently left a tall crimson strip showing through the
  // transparent video cards, behind the 3-dots button.
  const trayVisible = offset < 0;
  const gesture = useRef({
    startX: 0,
    startY: 0,
    locked: null as "h" | "v" | null,
    active: false,
    didSwipe: false,
  });

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  if (!canDelete) return <>{children}</>;

  const reset = () => {
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    setDragging(false);
    setSettling(false);
    setOffset(0);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return;
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    gesture.current = {
      startX: event.touches[0].clientX,
      startY: event.touches[0].clientY,
      locked: null,
      active: true,
      didSwipe: false,
    };
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!gesture.current.active || event.touches.length !== 1) return;
    const dx = event.touches[0].clientX - gesture.current.startX;
    const dy = event.touches[0].clientY - gesture.current.startY;
    if (!gesture.current.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      gesture.current.locked = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
      if (gesture.current.locked === "h") setDragging(true);
    }
    if (gesture.current.locked !== "h") return;
    if (Math.abs(dx) > 10) gesture.current.didSwipe = true;
    setOffset(Math.max(-SWIPE_DELETE_WIDTH, Math.min(0, dx)));
  };

  const handleTouchEnd = () => {
    if (!gesture.current.active) return;
    const wasHorizontal = gesture.current.locked === "h";
    gesture.current.active = false;
    setDragging(false);
    if (!wasHorizontal) return;
    setOffset((current) =>
      current < -SWIPE_DELETE_WIDTH / 2 ? -SWIPE_DELETE_WIDTH : 0,
    );
    setSettling(true);
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      setSettling(false);
    }, 190);
  };

  return (
    <div
      className={bleed ? "relative" : "relative overflow-hidden rounded-[1.4rem]"}
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {trayVisible && (
        <button
          type="button"
          onClick={() => {
            reset();
            onDelete();
          }}
          aria-label="Delete post"
          data-testid="button-swipe-delete-post"
          className="absolute inset-y-0 right-0 flex h-full w-[88px] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-[1.4rem] bg-rose-600 text-white transition-colors active:bg-rose-700"
        >
          <Trash2 size={20} aria-hidden="true" />
          <span className="text-[10px] font-black uppercase tracking-[0.1em]">Delete</span>
        </button>
      )}
      <div
        className="relative"
        style={
          // Only transform while the card is actually moving (or snapping
          // back). A permanent transform layer made Android WebView paint
          // bleeding wall videos as a black rectangle while their audio kept
          // playing, and it also made vertical scrolling stutter.
          offset !== 0 || dragging || settling
            ? {
                transform: `translateX(${offset}px)`,
                transition: dragging ? "none" : "transform 170ms ease-out",
              }
            : undefined
        }
        onClickCapture={(event) => {
          // A swipe must not also open the post; the next tap just closes it.
          if (!gesture.current.didSwipe) return;
          gesture.current.didSwipe = false;
          event.stopPropagation();
          event.preventDefault();
          reset();
        }}
      >
        {children}
      </div>
    </div>
  );
}

function WallPost({
  post,
  likeBusy,
  currentUserId,
  blockedAuthorIds = [],
  friendAuthorIds = [],
  onLike,
  onShare,
  onPostEdited,
  onPostDeleted,
  onOpenPostDetail,
  onOpenReel,
  playbackEnabled,
  onVideoReady,
  onAuthorBlockChange,
  onAuthorUnfriend,
}: {
  post: FriendWallPostView;
  likeBusy: boolean;
  currentUserId: string;
  blockedAuthorIds?: string[];
  friendAuthorIds?: string[];
  onLike: (postId: string, reactionType?: string) => void;
  onShare: (postId: string) => void;
  onPostEdited: (postId: string, content: string) => void;
  onPostDeleted: (postId: string) => void;
  onOpenPostDetail: (postId: string) => void;
  onOpenReel: (postId: string) => void;
  playbackEnabled: boolean;
  onVideoReady: (postId: string) => void;
  onAuthorBlockChange?: (authorId: string, blocked: boolean) => void;
  onAuthorUnfriend?: (authorId: string) => void;
}) {
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);
  useDismissableReactionPicker(
    reactionPickerOpen,
    () => setReactionPickerOpen(false),
    "friend-wall-post",
  );

  const clearLongPress = () => {
    if (!longPressTimer.current) return;
    clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  };

  const startLongPress = () => {
    clearLongPress();
    longPressFired.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      setReactionPickerOpen(true);
    }, LONG_PRESS_MS);
  };

  useEffect(() => clearLongPress, []);
  const created = formatDate(post.createdAt);
  const video = isVideoPost(post);
  const videoUrl = post.videoUrl || post.mediaUrl;
  const isOwnBunnyVideo = Boolean(post.bunnyVideoId && post.authorId === currentUserId);
  const bunnyStatus = useBunnyVideoStatus(
    post.bunnyVideoId || null,
    isOwnBunnyVideo && playbackEnabled,
  );
  const isBunnyReady =
    !post.bunnyVideoId || post.bunnyReady === true || bunnyStatus.phase === "ready";
  const isWaitingForBunny = isOwnBunnyVideo && !isBunnyReady;
  const images = (post.imageUrls ?? []).filter(Boolean);
  if (!video && images.length === 0 && post.mediaUrl) images.push(post.mediaUrl);
  const hasMedia = video ? Boolean(videoUrl) : images.length > 0;

  useEffect(() => {
    if (post.bunnyVideoId && bunnyStatus.phase === "ready" && post.bunnyReady !== true) {
      onVideoReady(post.id);
    }
  }, [bunnyStatus.phase, onVideoReady, post.bunnyReady, post.bunnyVideoId, post.id]);

  return (
    <article
      onClick={(event) => {
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest("button, a, input, textarea, select, video, [role='button'], [data-no-post-open]")
        ) {
          return;
        }
        onOpenPostDetail(post.id);
      }}
      className={`profile-nav-post ${
        video
          ? "overflow-visible border-0 bg-transparent shadow-none"
          : "overflow-hidden rounded-[1.4rem] border border-white/[0.09] bg-[linear-gradient(145deg,rgba(255,255,255,0.065),rgba(255,255,255,0.025)_55%,rgba(124,58,237,0.045))] shadow-[0_14px_35px_rgba(8,4,18,0.12)]"
      }`}
      data-video-post={video ? "true" : undefined}
      data-testid={`card-wall-post-${post.id}`}
    >
      <div className="flex items-center gap-3 px-4 pb-3 pt-4 sm:px-5">
        <Avatar name={post.authorName} src={post.authorAvatarUrl} />
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[13px] font-extrabold tracking-[-0.01em] text-white/90"
            data-testid={`text-post-author-${post.id}`}
          >
            {post.authorName}
          </p>
          <time
            dateTime={created.dateTime}
            className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-violet-100/45"
            data-testid={`text-post-date-${post.id}`}
          >
            <Clock3 size={11} aria-hidden="true" />
            {created.label}
          </time>
        </div>
        <ProfilePostActions
          postId={post.id}
          authorId={post.authorId}
          authorName={post.authorName}
          content={post.content}
          currentUserId={currentUserId}
          authorIsBlocked={blockedAuthorIds.includes(post.authorId)}
          authorIsFriend={friendAuthorIds.includes(post.authorId)}
          onEdited={onPostEdited}
          onDeleted={onPostDeleted}
          onShare={onShare}
          onBlockChange={onAuthorBlockChange}
          onUnfriend={onAuthorUnfriend}
        />
      </div>

      {post.content.trim() && (
        <WallPostCaption postId={post.id} content={post.content} />
      )}

      {hasMedia && (
        <div
          className={`profile-nav-post-media relative ${
            video ? "" : "px-3 pb-3 sm:px-4"
          }`}
          style={
            video
              ? {
                  // Pull out of the section gutter by exactly that gutter on
                  // both sides, so the video is flush with the card edges with
                  // no left or right gap. The gutter is a variable because the
                  // themed profile CSS clamps it (and uses 15px on phones), so
                  // hard-coded negative margins could never match it. No
                  // transform is used: Android WebView painted transformed
                  // videos as a black stage.
                  marginLeft: "calc(var(--wall-gutter, 1rem) * -1)",
                  marginRight: "calc(var(--wall-gutter, 1rem) * -1)",
                  width: "calc(100% + var(--wall-gutter, 1rem) * 2)",
                  maxWidth: "none",
                }
              : undefined
          }
        >
          {video ? (
            isWaitingForBunny ? (
              <div
                className="relative flex aspect-[9/16] max-h-[85dvh] w-full items-center justify-center overflow-hidden"
                data-testid={`status-wall-video-processing-${post.id}`}
              >
                {bunnyStatus.phase === "checking" || bunnyStatus.phase === "processing" ? (
                  <BunnyCreatorProcessingOverlay
                    state={bunnyStatus}
                    message="आपका वीडियो अपलोड हो गया है! गुणवत्ता जाँच के बाद यह फ़ीड पर दिखाई देगा।"
                  />
                ) : bunnyStatus.phase === "failed" ? (
                  <div className="flex flex-col items-center gap-3 px-6 text-center text-white">
                    <p className="text-sm font-bold">वीडियो की गुणवत्ता जाँच पूरी नहीं हो सकी।</p>
                    <button
                      type="button"
                      onClick={bunnyStatus.retry}
                      className="rounded-full bg-white/15 px-4 py-2 text-xs font-bold"
                    >
                      फिर से जाँचें
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4 px-6 text-center text-white">
                    <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <p className="text-sm font-bold">
                      आपका वीडियो अपलोड हो गया है! गुणवत्ता जाँच के बाद यह फ़ीड पर दिखाई देगा।
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenReel(post.id);
                }}
                aria-label={`Open ${post.authorName}'s video in reels`}
                data-testid={`button-open-wall-reel-${post.id}`}
                className="relative block aspect-[9/16] max-h-[85dvh] w-full overflow-hidden bg-black text-left"
              >
                {videoUrl && (
                  <AutoPlayMutedVideo
                    src={videoUrl}
                    poster={post.coverUrl || getBunnyVideoThumbnailUrl(videoUrl)}
                    objectFit="contain"
                    shimmer={false}
                    passThroughClicks
                    ariaLabel={`Video shared by ${post.authorName}`}
                    className="h-full w-full object-contain"
                    preload="metadata"
                    autoplayWithSound
                    playbackEnabled={playbackEnabled}
                  />
                )}
              </button>
            )
          ) : (
            <div
              className={`grid gap-1.5 overflow-hidden rounded-[1rem] border border-white/10 bg-black/20 ${
                images.length === 1 ? "grid-cols-1" : "grid-cols-2"
              }`}
              data-testid={`gallery-post-media-${post.id}`}
            >
              {images.slice(0, 4).map((url, index) => (
                <img
                  key={`${url}-${index}`}
                  src={url}
                  alt={`Photo ${index + 1} shared by ${post.authorName}`}
                  loading="lazy"
                  decoding="async"
                  className={`max-h-[24rem] min-h-32 w-full object-cover ${
                    images.length === 3 && index === 0 ? "row-span-2 h-full" : ""
                  } ${images.length === 1 ? "max-h-[30rem]" : ""}`}
                />
              ))}
              {images.length > 4 && (
                <div className="flex min-h-32 items-center justify-center bg-[#170f23] text-sm font-bold text-white/75">
                  +{images.length - 4} more photos
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="profile-nav-post-stats mx-4 flex items-center justify-between border-b border-white/[0.07] py-2 text-[10px] font-medium text-violet-100/45 sm:mx-5">
        <span data-testid={`text-post-likes-${post.id}`}>
          {countLabel(post.likesCount, "reaction")}
          {post.likedByCurrentUser && (
            <span className="ml-1" aria-label="Your reaction">
              {reactionEmojiFor(post.reactionType)}
            </span>
          )}
        </span>
        <span className="flex items-center">
          <button
            type="button"
            onClick={() => onOpenPostDetail(post.id)}
            aria-label={`Open ${post.commentsCount} comments`}
            data-testid={`text-post-comments-${post.id}`}
            className="rounded px-1 py-0.5 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            {countLabel(post.commentsCount, "comment")}
          </button>
        </span>
      </div>

      <div className="profile-nav-post-actions grid grid-cols-4 gap-1 px-2 py-2 sm:px-3">
        <div
          className="relative flex min-w-0 items-stretch"
          data-reaction-surface="friend-wall-post"
        >
          <button
            type="button"
            onPointerDown={startLongPress}
            onPointerUp={clearLongPress}
            onPointerLeave={clearLongPress}
            onPointerCancel={clearLongPress}
            onContextMenu={(event) => {
              event.preventDefault();
              setReactionPickerOpen(true);
            }}
            onClick={() => {
              clearLongPress();
              if (longPressFired.current) {
                longPressFired.current = false;
                return;
              }
              if (reactionPickerOpen) {
                setReactionPickerOpen(false);
                return;
              }
              onLike(
                post.id,
                post.likedByCurrentUser ? post.reactionType || "like" : "like",
              );
            }}
            disabled={likeBusy}
            aria-label={`${post.likedByCurrentUser ? "Remove your reaction from" : "Like"} ${post.authorName}'s post. Long press for more reactions.`}
            aria-pressed={post.likedByCurrentUser}
            aria-busy={likeBusy}
            aria-expanded={reactionPickerOpen}
            data-testid={`button-like-post-${post.id}`}
            className={`flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-1 text-[11px] font-bold transition-colors hover:bg-white/[0.07] active:scale-[0.98] ${
              post.likedByCurrentUser ? "text-pink-300" : "text-violet-100/65"
            }`}
          >
            <span aria-hidden="true">
              {post.likedByCurrentUser
                ? reactionEmojiFor(post.reactionType)
                : <Heart size={15} strokeWidth={2.2} />}
            </span>
            {post.likedByCurrentUser ? "Reacted" : "Like"}
          </button>
          {reactionPickerOpen && (
            <div
              className="absolute bottom-full left-0 z-50 mb-2"
              data-reaction-surface="friend-wall-post"
            >
              <div className="flex items-center gap-0.5 rounded-full border border-white/15 bg-[#140a1f]/95 px-2 py-1.5 shadow-2xl backdrop-blur-xl">
                {WALL_REACTIONS.map((reaction) => (
                  <button
                    key={reaction.type}
                    type="button"
                    onClick={() => {
                      longPressFired.current = false;
                      onLike(post.id, reaction.type);
                      setReactionPickerOpen(false);
                    }}
                    title={reaction.label}
                    aria-label={reaction.label}
                    className="px-1 text-[22px] leading-none transition-transform hover:-translate-y-1 hover:scale-125 active:scale-95"
                  >
                    {reaction.emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onOpenPostDetail(post.id)}
          aria-label={`Open comments for ${post.authorName}'s post`}
          data-testid={`button-comments-post-${post.id}`}
          className="flex min-h-10 items-center justify-center gap-2 rounded-xl text-[11px] font-bold text-violet-100/65 transition-colors hover:bg-white/[0.07] active:scale-[0.98]"
        >
          <MessageCircle size={15} strokeWidth={2.1} aria-hidden="true" />
          Comment
        </button>
        <button
          type="button"
          onClick={() => onShare(post.id)}
          aria-label={`Share ${post.authorName}'s post`}
          data-testid={`button-share-post-${post.id}`}
          className="flex min-h-10 items-center justify-center gap-2 rounded-xl text-[11px] font-bold text-violet-100/65 transition-colors hover:bg-white/[0.07] active:scale-[0.98]"
        >
          <Share2 size={15} strokeWidth={2.1} aria-hidden="true" />
          Share
        </button>
        <SavePostButton postId={post.id} className="profile-nav-save-button" />
      </div>
    </article>
  );
}

export default function FriendWallPresentation({
  friendName,
  canPost,
  posts,
  loading,
  error,
  likeBusyPostId,
  currentUserId,
  blockedAuthorIds = [],
  friendAuthorIds = [],
  onOpenComposer,
  isOwnProfile = false,
  onCreateHook,
  onLike,
  onShare,
  onPostEdited,
  onPostDeleted,
  onDeletePost,
  onAuthorBlockChange,
  onAuthorUnfriend,
  onOpenPostDetail,
  onVideoReady,
  onRetry,
}: FriendWallPresentationProps) {
  const [reelsPostId, setReelsPostId] = useState<string | null>(null);
  const wallVideos = useMemo(
    () =>
      posts.filter(
        (post) =>
          isVideoPost(post) &&
          Boolean(post.videoUrl || post.mediaUrl) &&
          (!post.bunnyVideoId || post.bunnyReady === true),
      ),
    [posts],
  );
  const initialReelIndex = wallVideos.findIndex((post) => post.id === reelsPostId);
  return (
    <section
      aria-label={`${friendName}'s wall`}
      className="profile-nav-wall-section px-4 pb-7 pt-6 [--wall-gutter:1rem] sm:px-5 sm:[--wall-gutter:1.25rem]"
      data-testid="section-friend-wall"
    >
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[9px] font-extrabold uppercase tracking-[0.22em] text-cyan-200/55">
            A little more personal
          </p>
          <h3 className="mt-1 text-lg font-black tracking-[-0.035em] text-white">
            {friendName}&apos;s wall
          </h3>
        </div>
        <span className="mb-0.5 hidden items-center gap-1.5 text-[10px] font-semibold text-violet-100/40 sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-300/80" aria-hidden="true" />
          Friends, in their own words
        </span>
      </div>

      {canPost ? (
        <div className={`mb-4 grid gap-2 sm:mb-5 ${isOwnProfile && onCreateHook ? "grid-cols-[minmax(0,1fr)_auto]" : ""}`}>
          <button
            type="button"
            onClick={onOpenComposer}
            data-testid="button-open-wall-composer"
            className="group flex min-h-14 w-full items-center gap-3 rounded-[1.25rem] border border-fuchsia-200/15 bg-gradient-to-r from-fuchsia-300/[0.085] via-violet-300/[0.06] to-cyan-200/[0.06] p-3 text-left transition-colors hover:border-fuchsia-200/25 hover:bg-white/[0.07] active:scale-[0.995] sm:p-3.5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.07] text-fuchsia-100/80 transition-colors group-hover:bg-fuchsia-300/15">
              <PenLine size={17} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-bold text-white/85">
                {isOwnProfile ? "What's on your mind?" : `Write something on ${friendName}'s timeline...`}
              </span>
              <span className="mt-0.5 block truncate text-[10px] font-medium text-violet-100/42">
                A thought, a photo, or a quick hello
              </span>
            </span>
            {!isOwnProfile && (
              <span className="pr-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-fuchsia-200/70">
                Write
              </span>
            )}
          </button>
          {isOwnProfile && onCreateHook && (
            <button
              type="button"
              onClick={onCreateHook}
              data-testid="button-create-hook"
              aria-label="Create a Movement short video"
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-[1.25rem] border border-lime-200/25 bg-lime-300/10 px-3 text-xs font-extrabold text-lime-100 transition-colors hover:bg-lime-300/20 active:scale-[0.98]"
            >
              <Video size={16} aria-hidden="true" />
              <span>Create Movement</span>
            </button>
          )}
        </div>
      ) : (
        <div
          className="mb-4 flex items-center gap-3 rounded-[1.25rem] border border-white/[0.07] bg-white/[0.03] px-3 py-3 sm:mb-5"
          data-testid="status-wall-posting-unavailable"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.04] text-violet-100/35">
            <LockKeyhole size={16} aria-hidden="true" />
          </span>
          <span>
            <span className="block text-[12px] font-bold text-violet-50/60">Posting is for friends</span>
            <span className="mt-0.5 block text-[10px] font-medium text-violet-100/35">
              You can still read and react to {friendName}&apos;s posts.
            </span>
          </span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3.5" aria-busy="true" aria-label="Loading wall posts">
          <PostSkeleton index={1} />
          <PostSkeleton index={2} />
        </div>
      ) : error ? (
        <div
          className="rounded-[1.35rem] border border-rose-200/15 bg-rose-300/[0.055] px-5 py-7 text-center"
          role="alert"
          data-testid="status-wall-error"
        >
          <p className="text-sm font-bold text-rose-100/85">The wall didn&apos;t load.</p>
          <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-rose-100/50">
            {error || "Please try again in a moment."}
          </p>
          <button
            type="button"
            onClick={onRetry}
            data-testid="button-retry-wall"
            className="mx-auto mt-4 inline-flex min-h-10 items-center gap-2 rounded-full border border-rose-100/15 bg-white/[0.05] px-4 text-xs font-bold text-rose-50/85 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/40"
          >
            <RotateCw size={14} aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div
          className="relative overflow-hidden rounded-[1.4rem] border border-white/[0.08] bg-[linear-gradient(145deg,rgba(255,255,255,0.045),rgba(255,255,255,0.018))] px-5 py-8 text-center sm:py-10"
          data-testid="status-wall-empty"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-100/10 bg-cyan-200/[0.06] text-cyan-100/65">
            {canPost ? <ImageIcon size={20} aria-hidden="true" /> : <Video size={20} aria-hidden="true" />}
          </span>
          <p className="mt-4 text-sm font-bold text-white/85">A fresh page, for now.</p>
          <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-violet-100/45">
            {canPost
              ? `Be the first to leave something kind on ${friendName}'s wall.`
              : `${friendName} hasn't shared anything on their wall yet.`}
          </p>
          {canPost && (
            <button
              type="button"
              onClick={onOpenComposer}
              data-testid="button-write-first-wall-post"
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-fuchsia-300/15 px-4 text-xs font-bold text-white transition-colors hover:bg-fuchsia-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-200/40"
            >
              <PenLine size={14} aria-hidden="true" />
              Write the first note
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5 sm:space-y-4" data-testid="list-friend-wall-posts">
          {posts.map((post) => (
            <SwipeableWallPost
              key={post.id}
              canDelete={Boolean(currentUserId) && post.authorId === currentUserId}
              bleed={isVideoPost(post)}
              onDelete={() => onDeletePost(post.id)}
            >
              <WallPost
                post={post}
                likeBusy={likeBusyPostId === post.id}
                currentUserId={currentUserId}
                blockedAuthorIds={blockedAuthorIds}
                friendAuthorIds={friendAuthorIds}
                onLike={onLike}
                onShare={onShare}
                onPostEdited={onPostEdited}
                onPostDeleted={onPostDeleted}
                onOpenPostDetail={onOpenPostDetail}
                onOpenReel={setReelsPostId}
                playbackEnabled={reelsPostId === null}
                onVideoReady={onVideoReady}
                onAuthorBlockChange={onAuthorBlockChange}
                onAuthorUnfriend={onAuthorUnfriend}
              />
            </SwipeableWallPost>
          ))}
        </div>
      )}
      {initialReelIndex >= 0 && (
        <ProfileWallReelsModal
          posts={wallVideos}
          initialIndex={initialReelIndex}
          onClose={() => setReelsPostId(null)}
          onLike={onLike}
          onComments={(postId) => onOpenPostDetail(postId)}
          onShare={onShare}
        />
      )}
    </section>
  );
}
