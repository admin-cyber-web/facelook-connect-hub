import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Ban,
  Check,
  ChevronRight,
  Clock3,
  CornerDownRight,
  Eye,
  EyeOff,
  Flag,
  Heart,
  Loader2,
  Pencil,
  Reply,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { ReactionBar, useDismissableReactionPicker } from "./ReactionBar";
import AutoPlayMutedVideo from "./AutoPlayMutedVideo";
import { getBunnyVideoThumbnailUrl } from "@/hooks/useBunnyVideoStatus";
import type {
  FriendWallCommentView,
  FriendWallPostView,
} from "./FriendWallPresentation";

const POST_REACTIONS = [
  { type: "like", emoji: "👍", label: "Like" },
  { type: "fire", emoji: "🔥", label: "Fire" },
  { type: "haha", emoji: "😂", label: "Haha" },
  { type: "wow", emoji: "😮", label: "Wow" },
  { type: "sad", emoji: "😢", label: "Sad" },
  { type: "angry", emoji: "😠", label: "Angry" },
];

const COMMENT_REPORT_REASONS = [
  "Spam or misleading",
  "Harassment or bullying",
  "Hate speech",
  "False information",
  "Something else",
];

const COMMENT_TILE_WIDTH = 54;
const COMMENT_TILE_GAP = 4;
const SWIPE_SNAP_RATIO = 1 / 3;

const reactionEmoji = (reactionType?: string | null) => {
  if (reactionType === "love") return "❤️";
  return (
    POST_REACTIONS.find((reaction) => reaction.type === reactionType)?.emoji ??
    "👍"
  );
};

function formatDetailDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function isVideo(post: FriendWallPostView) {
  const kind = `${post.mediaType || ""} ${post.type || ""}`.toLowerCase();
  return (
    kind.includes("video") ||
    kind.includes("reel") ||
    Boolean(post.videoUrl) ||
    /\.(mp4|m4v|mov|webm|ogg|m3u8)(?:[?#]|$)/i.test(post.videoUrl || post.mediaUrl || "")
  );
}

type CommentActionTile = {
  key: string;
  label: string;
  icon: ReactNode;
  tileClass: string;
  onSelect: () => void;
};

/**
 * A comment row with a horizontal swipe-to-reveal action tray.
 *
 * Only one row is open at a time (the parent owns the open id), the tray is
 * hidden until the row actually moves, a tap anywhere closes it, and the tap
 * that ends a swipe is swallowed so a gesture never triggers a comment action.
 */
function SwipeableCommentRow({
  commentId,
  actions,
  open,
  onOpenChange,
  children,
}: {
  commentId: string;
  actions: CommentActionTile[];
  open: boolean;
  onOpenChange: (commentId: string | null) => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    locked: null as "h" | "v" | null,
    active: false,
    didSwipe: false,
  });

  const trayWidth =
    actions.length * COMMENT_TILE_WIDTH +
    Math.max(0, actions.length - 1) * COMMENT_TILE_GAP +
    2;

  useEffect(() => {
    setOffset(open ? -trayWidth : 0);
  }, [open, trayWidth]);

  useEffect(() => {
    if (!open) return;
    const closeIfOutside = (event: PointerEvent) => {
      if (rowRef.current?.contains(event.target as Node)) return;
      onOpenChange(null);
    };
    document.addEventListener("pointerdown", closeIfOutside, true);
    return () =>
      document.removeEventListener("pointerdown", closeIfOutside, true);
  }, [onOpenChange, open]);

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  const finishGesture = () => {
    const state = gesture.current;
    if (!state.active) return;
    state.active = false;
    const wasHorizontal = state.locked === "h";
    setDragging(false);
    if (wasHorizontal) {
      const nextOpen = offset < -trayWidth * SWIPE_SNAP_RATIO;
      onOpenChange(nextOpen ? commentId : null);
      setOffset(nextOpen ? -trayWidth : 0);
      // Let the synthetic click that follows the release pass, then re-arm.
      state.didSwipe = true;
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => {
        gesture.current.didSwipe = false;
      }, 320);
    } else {
      state.didSwipe = false;
      setOffset(open ? -trayWidth : 0);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      locked: null,
      active: true,
      didSwipe: false,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state.active || event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      state.locked = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    }
    if (state.locked !== "h") return;
    if (Math.abs(dx) > 8) {
      state.didSwipe = true;
      setDragging(true);
    }
    const base = open ? -trayWidth : 0;
    setOffset(Math.max(-trayWidth, Math.min(0, base + dx)));
  };

  const handleContentClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (gesture.current.didSwipe) {
      gesture.current.didSwipe = false;
      if (settleTimer.current) clearTimeout(settleTimer.current);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!open) return;
    const target = event.target;
    // Controls inside the row handle their own tap (and close the tray
    // themselves); a tap on plain row content just closes the tray.
    if (
      target instanceof Element &&
      target.closest("button, a, input, textarea")
    ) {
      return;
    }
    onOpenChange(null);
    event.stopPropagation();
  };

  return (
    <div
      ref={rowRef}
      className="relative overflow-hidden"
      style={{ touchAction: "pan-y" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishGesture}
      onPointerCancel={finishGesture}
      onPointerLeave={() => {
        // A mouse drag that leaves the row should still settle cleanly.
        if (dragging) finishGesture();
      }}
      data-comment-swipe-row={commentId}
    >
      <div
        className="absolute inset-y-0 right-0 flex items-stretch gap-1 py-2.5 pr-0.5"
        aria-hidden={offset === 0}
        style={{ visibility: offset < 0 ? "visible" : "hidden" }}
      >
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            onClick={() => {
              onOpenChange(null);
              action.onSelect();
            }}
            aria-label={action.label}
            className={`flex w-[54px] flex-col items-center justify-center gap-1 rounded-2xl text-[9px] font-black uppercase leading-none tracking-[0.05em] text-white shadow-lg transition-transform active:scale-95 ${action.tileClass}`}
          >
            {action.icon}
            <span className="leading-none">{action.label}</span>
          </button>
        ))}
      </div>
      <div
        className="relative bg-[#fffdf3]"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging
            ? "none"
            : "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "transform",
        }}
        onClickCapture={handleContentClickCapture}
      >
        {children}
      </div>
    </div>
  );
}

export type ProfilePostDetailProps = {
  post: FriendWallPostView;
  comments?: FriendWallCommentView[];
  commentsLoading: boolean;
  commentsError?: string | null;
  commentDraft: string;
  commentBusy: boolean;
  commentReactions: Record<string, Record<string, string[]>>;
  currentUserId: string;
  onClose: () => void;
  onCommentDraftChange: (value: string) => void;
  onSubmitComment: (parentId: string | null) => Promise<boolean>;
  onPostReact: (reactionType: string) => void;
  onCommentReact: (commentId: string, emoji: string) => void;
  onSaveCommentEdit: (postId: string, commentId: string, content: string) => Promise<boolean>;
  onDeleteComment: (postId: string, commentId: string) => Promise<boolean>;
  onToggleCommentHidden: (commentId: string, hidden: boolean) => Promise<boolean>;
  onReportComment: (comment: FriendWallCommentView, reason: string) => Promise<boolean>;
  onBlockCommentAuthor: (authorId: string, authorName: string) => Promise<boolean>;
};

export default function ProfilePostDetail({
  post,
  comments,
  commentsLoading,
  commentsError,
  commentDraft,
  commentBusy,
  commentReactions,
  currentUserId,
  onClose,
  onCommentDraftChange,
  onSubmitComment,
  onPostReact,
  onCommentReact,
  onSaveCommentEdit,
  onDeleteComment,
  onToggleCommentHidden,
  onReportComment,
  onBlockCommentAuthor,
}: ProfilePostDetailProps) {
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [activeCommentReactionId, setActiveCommentReactionId] = useState<string | null>(null);
  useDismissableReactionPicker(
    reactionPickerOpen,
    () => setReactionPickerOpen(false),
    "profile-post",
  );
  useDismissableReactionPicker(
    activeCommentReactionId !== null,
    () => setActiveCommentReactionId(null),
    "profile-comment",
  );
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{
    id: string;
    authorName: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = useState<FriendWallCommentView | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const postLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const postLongPressFired = useRef(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const postImages = [...new Set([
    ...(post.imageUrls ?? []),
    post.imageUrl,
    post.mediaUrl,
  ].filter((url): url is string => Boolean(url)))];

  const commentList = comments ?? [];
  const knownCommentIds = new Set(commentList.map((comment) => comment.id));
  const repliesByParent = new Map<string, FriendWallCommentView[]>();
  for (const comment of commentList) {
    if (!comment.parentId || !knownCommentIds.has(comment.parentId)) continue;
    const replies = repliesByParent.get(comment.parentId) ?? [];
    replies.push(comment);
    repliesByParent.set(comment.parentId, replies);
  }
  const threadRoots = commentList.filter(
    (comment) => !comment.parentId || !knownCommentIds.has(comment.parentId),
  );

  const enableCommentEdit = (postId: string, commentId: string) => {
    if (postId !== post.id) return;
    const comment = comments?.find((item) => item.id === commentId);
    if (!comment) return;
    setOpenCommentId(null);
    setEditingCommentId(commentId);
    setEditingText(comment.content);
  };

  const saveCommentEdit = async (
    postId: string,
    commentId: string,
    content: string,
  ) => {
    if (postId !== post.id || !content.trim() || editBusy) return false;
    setEditBusy(true);
    try {
      const saved = await onSaveCommentEdit(postId, commentId, content);
      if (saved) {
        setEditingCommentId(null);
      }
      return saved;
    } finally {
      setEditBusy(false);
    }
  };

  const startReply = (comment: FriendWallCommentView) => {
    setOpenCommentId(null);
    setReplyTarget({ id: comment.id, authorName: comment.authorName });
    requestAnimationFrame(() => commentInputRef.current?.focus());
  };

  const submitDraft = async () => {
    if (!commentDraft.trim() || commentBusy) return;
    const parentId = replyTarget?.id ?? null;
    const posted = await onSubmitComment(parentId);
    if (posted) setReplyTarget(null);
  };

  const renderCommentRow = (
    comment: FriendWallCommentView,
    options: { isReply?: boolean; replyToName?: string } = {},
  ) => {
    const { isReply = false, replyToName } = options;
    const isMine = comment.userId === currentUserId;
    const isHidden = comment.isHidden === true;
    const isEditing = editingCommentId === comment.id;
    const date = formatDetailDate(comment.createdAt);
    const reactions = commentReactions[comment.id] ?? {};
    const reactionEntries = Object.entries(reactions).filter(
      ([, users]) => users.length > 0,
    );

    const actions: CommentActionTile[] = [
      {
        key: "reply",
        label: "Reply",
        icon: <Reply size={16} aria-hidden="true" />,
        tileClass: "bg-gradient-to-br from-fuchsia-500 to-violet-600",
        onSelect: () => startReply(comment),
      },
    ];
    if (isMine) {
      actions.push({
        key: "hide",
        label: isHidden ? "Unhide" : "Hide",
        icon: isHidden ? (
          <Eye size={16} aria-hidden="true" />
        ) : (
          <EyeOff size={16} aria-hidden="true" />
        ),
        tileClass: "bg-gradient-to-br from-amber-400 to-orange-500",
        onSelect: () => {
          void onToggleCommentHidden(comment.id, !isHidden);
        },
      });
      actions.push({
        key: "edit",
        label: "Edit",
        icon: <Pencil size={16} aria-hidden="true" />,
        tileClass: "bg-gradient-to-br from-cyan-400 to-sky-600",
        onSelect: () => enableCommentEdit(post.id, comment.id),
      });
      actions.push({
        key: "delete",
        label: "Delete",
        icon: <Trash2 size={16} aria-hidden="true" />,
        tileClass: "bg-gradient-to-br from-rose-500 to-red-600",
        onSelect: () => {
          void onDeleteComment(post.id, comment.id);
        },
      });
    } else {
      actions.push({
        key: "report",
        label: "Report",
        icon: <Flag size={16} aria-hidden="true" />,
        tileClass: "bg-gradient-to-br from-indigo-400 to-blue-600",
        onSelect: () => {
          setOpenCommentId(null);
          setReportTarget(comment);
        },
      });
      actions.push({
        key: "block",
        label: "Block",
        icon: <Ban size={16} aria-hidden="true" />,
        tileClass: "bg-gradient-to-br from-slate-600 to-slate-900",
        onSelect: () => {
          void onBlockCommentAuthor(comment.userId, comment.authorName);
        },
      });
    }

    return (
      <SwipeableCommentRow
        key={comment.id}
        commentId={comment.id}
        actions={actions}
        open={openCommentId === comment.id}
        onOpenChange={setOpenCommentId}
      >
        <div
          className={`flex items-start gap-2.5 py-3 ${
            isReply ? "ml-7 border-l border-[#800020]/15 pl-3" : ""
          }`}
          data-testid={`detail-comment-${comment.id}`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#800020]/10 text-[10px] font-black text-[#800020]">
            {comment.authorName.trim().slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 rounded-2xl bg-[#800020]/[0.045] px-3 py-2">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-black text-[#800020]">
                  {comment.authorName}
                </p>
                {replyToName && (
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-[#756365]">
                    <CornerDownRight size={10} aria-hidden="true" />
                    <span className="truncate">replying to {replyToName}</span>
                  </p>
                )}
              </div>
              <time
                className="shrink-0 text-[10px] text-[#756365]"
                dateTime={comment.createdAt}
              >
                {date}
              </time>
              <button
                type="button"
                onClick={() =>
                  setOpenCommentId((current) =>
                    current === comment.id ? null : comment.id,
                  )
                }
                aria-label={
                  openCommentId === comment.id
                    ? "Close comment actions"
                    : "Open comment actions"
                }
                aria-expanded={openCommentId === comment.id}
                className={`shrink-0 rounded-full p-1 transition-colors ${
                  openCommentId === comment.id
                    ? "bg-[#800020]/15 text-[#800020]"
                    : "bg-[#800020]/[0.06] text-[#800020]/60 hover:text-[#800020]"
                }`}
              >
                <ChevronRight size={13} aria-hidden="true" />
              </button>
            </div>

            {isEditing ? (
              <form
                className="mt-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveCommentEdit(post.id, comment.id, editingText);
                }}
              >
                <textarea
                  value={editingText}
                  onChange={(event) => setEditingText(event.target.value)}
                  rows={3}
                  autoFocus
                  className="w-full resize-y rounded-xl border border-[#800020]/15 bg-white px-3 py-2 text-sm text-[#39272a] outline-none focus:border-[#800020]/40"
                  aria-label="Edit your comment"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCommentId(null)}
                    className="rounded-lg px-3 py-1.5 text-xs font-bold text-[#756365]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void saveCommentEdit(post.id, comment.id, editingText)
                    }
                    disabled={editBusy || !editingText.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#800020] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check size={13} aria-hidden="true" /> Save
                  </button>
                </div>
              </form>
            ) : isHidden ? (
              <p className="mt-1 flex items-center gap-1.5 text-[13px] italic text-[#756365]">
                <EyeOff size={12} aria-hidden="true" />
                Hidden by {comment.hiddenByName || comment.authorName}. Swipe left
                to unhide.
              </p>
            ) : (
              <>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#39272a]">
                  {comment.content}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveCommentReactionId((id) =>
                        id === comment.id ? null : comment.id,
                      )
                    }
                    data-reaction-surface="profile-comment"
                    className="text-[11px] font-bold text-[#756365] hover:text-[#800020]"
                  >
                    React
                  </button>
                  <button
                    type="button"
                    onClick={() => startReply(comment)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#756365] hover:text-[#800020]"
                  >
                    <Reply size={11} aria-hidden="true" />
                    Reply
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenCommentId((current) =>
                        current === comment.id ? null : comment.id,
                      )
                    }
                    className="ml-auto text-[11px] font-bold text-[#800020]/55 hover:text-[#800020]"
                  >
                    Actions
                  </button>
                  {activeCommentReactionId === comment.id && (
                    <div
                      className="relative z-20"
                      data-reaction-surface="profile-comment"
                    >
                      <ReactionBar
                        onReact={(emoji) => onCommentReact(comment.id, emoji)}
                        onClose={() => setActiveCommentReactionId(null)}
                      />
                    </div>
                  )}
                </div>
                {reactionEntries.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {reactionEntries.map(([emoji, users]) => (
                      <span
                        key={emoji}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                          users.includes(currentUserId)
                            ? "border-[#800020]/25 bg-[#800020]/[0.08] text-[#800020]"
                            : "border-[#800020]/10 bg-white text-[#756365]"
                        }`}
                        aria-label={`${users.length} ${emoji} reactions`}
                      >
                        <span>{emoji}</span>
                        <span>{users.length}</span>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </SwipeableCommentRow>
    );
  };

  return createPortal(
    <div
      className="profile-post-detail fixed inset-0 z-[90000] flex h-[100dvh] justify-center bg-black/65 text-[#39272a] backdrop-blur-sm"
      style={{
        paddingTop: "env(safe-area-inset-top, 0px)",
        paddingBottom: 0,
        overscrollBehavior: "none",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Post by ${post.authorName}`}
    >
      <div className="flex h-full min-h-0 w-full max-w-[780px] flex-col overflow-hidden border-x border-[#800020]/10 bg-[#fffdf3] shadow-2xl">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#800020]/10 bg-[#fffdf3] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to profile timeline"
            className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-extrabold text-[#800020] transition-colors hover:bg-[#800020]/[0.07] active:scale-95"
          >
            ← Back
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-black text-[#39272a]">Post</h1>
            <p className="text-[11px] text-[#756365]">
              {post.likesCount} {post.likesCount === 1 ? "reaction" : "reactions"} · {post.commentsCount} {post.commentsCount === 1 ? "comment" : "comments"}
            </p>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <article className="border-b border-[#800020]/10 px-4 py-4 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#800020]/15 bg-[#800020]/10 text-xs font-black text-[#800020]">
                {post.authorAvatarUrl ? (
                  <img src={post.authorAvatarUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  post.authorName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-[#39272a]">{post.authorName}</p>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#756365]">
                  <Clock3 size={11} aria-hidden="true" />
                  {formatDetailDate(post.createdAt)}
                </p>
              </div>
            </div>
            {post.content.trim() && (
              <p className="whitespace-pre-wrap break-words py-4 text-sm leading-relaxed text-[#39272a]">
                {post.content}
              </p>
            )}
            {isVideo(post) ? (
              post.videoUrl || post.mediaUrl ? (
                <AutoPlayMutedVideo
                  src={post.videoUrl || post.mediaUrl!}
                  poster={
                    post.coverUrl ||
                    getBunnyVideoThumbnailUrl(post.videoUrl || post.mediaUrl!)
                  }
                  controls
                  autoplayWithSound
                  preload="auto"
                  passThroughClicks={false}
                  className="max-h-[65vh] w-full rounded-xl object-contain"
                  aria-label={`Video shared by ${post.authorName}`}
                />
              ) : (
                <p className="rounded-xl bg-black/5 px-4 py-8 text-center text-sm text-[#756365]">
                  Video unavailable
                </p>
              )
            ) : postImages.length > 0 ? (
              <div className={`grid gap-1 overflow-hidden rounded-xl bg-black/5 ${postImages.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                {postImages.map((url, index) => (
                  <img
                    key={`${url}-${index}`}
                    src={url}
                    alt={`Photo ${index + 1} shared by ${post.authorName}`}
                    loading="lazy"
                    decoding="async"
                    className="max-h-[60vh] min-h-32 w-full object-contain"
                  />
                ))}
              </div>
            ) : null}

            <div className="mt-4 flex items-center justify-between border-y border-[#800020]/10 py-2 text-xs font-semibold text-[#756365]">
              <span>{post.likesCount} {post.likesCount === 1 ? "reaction" : "reactions"}</span>
              <span>{post.commentsCount} {post.commentsCount === 1 ? "comment" : "comments"}</span>
            </div>
            <div
              className="relative flex justify-center py-2"
              data-reaction-surface="profile-post"
            >
              <button
                type="button"
                onPointerDown={() => {
                  if (postLongPressTimer.current) {
                    clearTimeout(postLongPressTimer.current);
                  }
                  postLongPressFired.current = false;
                  postLongPressTimer.current = setTimeout(() => {
                    postLongPressFired.current = true;
                    setReactionPickerOpen(true);
                  }, 450);
                }}
                onPointerUp={() => {
                  if (postLongPressTimer.current) {
                    clearTimeout(postLongPressTimer.current);
                    postLongPressTimer.current = null;
                  }
                }}
                onPointerLeave={() => {
                  if (postLongPressTimer.current) {
                    clearTimeout(postLongPressTimer.current);
                    postLongPressTimer.current = null;
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setReactionPickerOpen(true);
                }}
                onClick={() => {
                  if (postLongPressFired.current) {
                    postLongPressFired.current = false;
                    return;
                  }
                  if (reactionPickerOpen) {
                    setReactionPickerOpen(false);
                    return;
                  }
                  onPostReact(
                    post.likedByCurrentUser
                      ? post.reactionType || "like"
                      : "like",
                  );
                }}
                aria-pressed={post.likedByCurrentUser}
                aria-label="React to this post. Long press for more reactions."
                aria-expanded={reactionPickerOpen}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-xs font-extrabold transition-colors hover:bg-[#800020]/[0.06] ${post.likedByCurrentUser ? "text-[#800020]" : "text-[#756365]"}`}
              >
                {post.likedByCurrentUser ? reactionEmoji(post.reactionType) : <Heart size={16} />}
                {post.likedByCurrentUser ? "Reacted" : "Like"}
              </button>
              {reactionPickerOpen && (
                <div
                  className="absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2"
                  data-reaction-surface="profile-post"
                >
                  <div className="flex items-center gap-0.5 rounded-full border border-[#800020]/15 bg-white px-2 py-1.5 shadow-2xl">
                    {POST_REACTIONS.map((reaction) => (
                      <button
                        key={reaction.type}
                        type="button"
                        onClick={() => {
                          postLongPressFired.current = false;
                          onPostReact(reaction.type);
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
          </article>

          <section
            aria-label="Comments"
            className="px-4 pb-5 sm:px-6"
          >
            <h2 className="sticky top-0 z-10 -mx-4 border-b border-[#800020]/10 bg-[#fffdf3]/95 px-4 py-3 text-sm font-black text-[#39272a] backdrop-blur sm:-mx-6 sm:px-6">
              Comments <span className="font-semibold text-[#756365]">({post.commentsCount})</span>
            </h2>
            {commentsLoading ? (
              <div className="flex justify-center py-10" role="status" aria-label="Loading comments">
                <Loader2 size={22} className="animate-spin text-[#800020]" />
              </div>
            ) : commentsError ? (
              <p role="alert" className="py-8 text-center text-sm text-[#800020]">{commentsError}</p>
            ) : threadRoots.length ? (
              <div className="divide-y divide-[#800020]/[0.08]">
                {threadRoots.map((root) => (
                  <div key={root.id} className="py-0.5">
                    {renderCommentRow(root)}
                    {(repliesByParent.get(root.id) ?? []).map((reply) =>
                      renderCommentRow(reply, {
                        isReply: true,
                        replyToName: root.authorName,
                      }),
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-[#756365]">Be the first to comment.</p>
            )}

          </section>
        </main>

        <form
          className="shrink-0 border-t border-[#800020]/10 bg-[#fffdf3] px-3 pt-3 sm:px-6"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px), 12px)" }}
          onSubmit={(event) => {
            event.preventDefault();
            void submitDraft();
          }}
        >
          {replyTarget && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-full bg-[#800020]/[0.07] px-3 py-1.5 text-[11px] font-bold text-[#800020]">
              <span className="truncate">
                Replying to {replyTarget.authorName}
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="shrink-0 rounded-full p-0.5 hover:bg-[#800020]/10"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )}
          <label htmlFor={`profile-comment-${post.id}`} className="sr-only">Write a comment</label>
          <div className="flex items-center gap-2">
            <input
              id={`profile-comment-${post.id}`}
              ref={commentInputRef}
              value={commentDraft}
              onChange={(event) => onCommentDraftChange(event.target.value)}
              placeholder={
                replyTarget
                  ? `Reply to ${replyTarget.authorName}…`
                  : "Write a comment…"
              }
              className="min-w-0 flex-1 rounded-full border border-[#800020]/15 bg-white px-4 py-3 text-sm text-[#39272a] outline-none placeholder:text-[#756365]/70 focus:border-[#800020]/45"
              aria-label="Write a comment"
            />
            <button
              type="submit"
              disabled={commentBusy || !commentDraft.trim()}
              aria-label={replyTarget ? "Send reply" : "Send comment"}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#800020] text-white disabled:opacity-45"
            >
              {commentBusy ? <Loader2 size={17} className="animate-spin" /> : <Send size={16} />}
            </button>
          </div>
        </form>
      </div>

      {reportTarget && (
        <div
          className="absolute inset-0 z-[90001] flex items-end justify-center bg-black/45 px-4 pb-6 sm:items-center sm:pb-0"
          role="dialog"
          aria-modal="true"
          aria-label="Report comment"
          onClick={() => {
            if (!reportBusy) setReportTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#fffdf3] p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="text-sm font-black text-[#39272a]">
              Report this comment
            </h3>
            <p className="mt-1 line-clamp-2 text-[11px] text-[#756365]">
              “{reportTarget.content}”
            </p>
            <div className="mt-3 space-y-1.5">
              {COMMENT_REPORT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  disabled={reportBusy}
                  onClick={async () => {
                    setReportBusy(true);
                    const submitted = await onReportComment(reportTarget, reason);
                    setReportBusy(false);
                    if (submitted) setReportTarget(null);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#800020]/15 bg-white px-3 py-2.5 text-left text-xs font-bold text-[#39272a] transition-colors hover:bg-[#800020]/[0.05] disabled:opacity-50"
                >
                  {reason}
                  {reportBusy ? (
                    <Loader2 size={13} className="animate-spin text-[#800020]" />
                  ) : (
                    <ChevronRight size={13} className="text-[#756365]" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setReportTarget(null)}
              disabled={reportBusy}
              className="mt-3 w-full rounded-xl bg-[#800020]/[0.07] py-2.5 text-xs font-black text-[#800020] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
