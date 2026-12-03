import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useLayoutEffect,
} from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { ReactionBubbles } from "./ReactionBar";
import { ChatMsgActionMenu, ChatReactionPicker } from "./ChatMsgActionMenu";
import { useSoundEffects } from "../hooks/useSoundEffects";
import { useProfileViewer } from "../context/ProfileViewerContext";
import { useActiveHide } from "../context/OnlineUsersContext";
import ActiveStatusAvatar from "./ActiveStatusAvatar";
import GlassBackButton from "./GlassBackButton";
import AutoPlayMutedVideo from "./AutoPlayMutedVideo";
import { motion, AnimatePresence } from "framer-motion";
import AdminDashboard from "./AdminDashboard";
import { isAdminEmail } from "../lib/adminConfig";
import { resolveMediaUrl } from "../lib/mediaUrl";
import { requestShareModal } from "../lib/shareModal";
import {
  canViewPrivateProfile,
  searchVisibleProfiles,
  type SearchableProfile,
} from "../lib/profileSearch";
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Send,
  Paperclip,
  Music,
  Loader2,
  MessageSquare,
  UserPlus,
  UserCheck,
  Clock,
  Check,
  Users,
  Bell,
  BookOpen,
  Settings,
  LogOut,
  Archive,
  MoreVertical,
  ChevronDown,
  Trash2,
  EyeOff,
  Eye,
  Volume2,
  VolumeX,
  UserX,
  MailOpen,
  Ban,
  LayoutGrid,
  Info,
  MapPin,
  GraduationCap,
  ArrowLeft,
  Camera,
  Plus,
  Smile,
  Image,
  Mic,
  Pencil,
  Download,
  Share2,
  VideoIcon,
  Shield,
  Phone,
  Disc3,
  Play,
  Pause,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { subscribeWhileVisible } from "@/lib/realtimeVisibility";
import { usePageVisibility } from "../hooks/usePageVisibility";
import { toast } from "sonner";
import { parseMessage } from "../lib/messageParser";
import { ChatSticker } from "./ChatSticker";
import { StickerPicker } from "./StickerPicker";
import { stickerMediaType, type StickerItem } from "../lib/stickers";

// Sticker types that should be rendered as images in message bubbles
const stickerTypes = [
  "love",
  "morning",
  "afternoon",
  "evening",
  "night",
  "hot_weather",
  "cold_weather",
  "rain",
  "anniversary",
  "father_day",
  "mother_day",
  "diwali",
  "holi",
  "holiday",
  "see_you_tomorrow",
  "waiting",
  "sleep_wake",
  "warning",
];
import {
  hasRiskKeyword,
  hasLoveKeyword,
  incrementRiskScore,
  getRiskProfile,
  checkLoveProtectViolation,
  sendSafetyNotification,
  RISK_THRESHOLD,
} from "../lib/safetyEngine";

// ── Storage bucket (must match the bucket created in Supabase dashboard) ───────
const CHAT_BUCKET = "chat-images";
const revokeObjectUrl = (url: string | null | undefined) => {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
};
const formatMusicTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
};

// ── Messenger-style horizontal swipe action tray for conversation rows ────────
// Six actions at 54px keeps the whole tray reachable on a 360px-wide phone
// while still leaving a slice of the row visible behind it.
const SWIPE_ACTION_WIDTH = 54;

interface SwipeAction {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** Tailwind gradient for the tile — every action gets its own colour. */
  accent: string;
  onClick: () => void;
}

/**
 * Conversation row with a swipe-left action tray.
 *
 * Gestures lock to one axis (|dx| > |dy| → horizontal) so the vertical chat-list
 * scroll is untouched. Only one row is open at a time (`openKey`), a tap outside
 * closes it, and the tap that ends a swipe is swallowed so it never opens a chat.
 */
function SwipeableConversationRow({
  rowKey,
  openKey,
  onOpenChange,
  actions,
  rowClassName = "",
  children,
}: {
  rowKey: string;
  openKey: string | null;
  onOpenChange: (key: string | null) => void;
  actions: SwipeAction[];
  rowClassName?: string;
  children: React.ReactNode;
}) {
  const trayWidth = actions.length * SWIPE_ACTION_WIDTH;
  const isOpen = openKey === rowKey;
  const rootRef = useRef<HTMLDivElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const lastOffsetRef = useRef(0);
  const suppressTapRef = useRef(false);
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startOffset: number;
    lock: "h" | "v" | null;
    moved: boolean;
  }>({ startX: 0, startY: 0, startOffset: 0, lock: null, moved: false });
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const next = isOpen ? -trayWidth : 0;
    lastOffsetRef.current = next;
    setOffset(next);
    setDragging(false);
  }, [isOpen, trayWidth]);

  // Tap-outside-to-close for the open row.
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      onOpenChange(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [isOpen, onOpenChange]);

  const beginGesture = (clientX: number, clientY: number) => {
    suppressTapRef.current = false;
    gestureRef.current = {
      startX: clientX,
      startY: clientY,
      startOffset: lastOffsetRef.current,
      lock: null,
      moved: false,
    };
    if (openKey && openKey !== rowKey) onOpenChange(null);
  };

  const moveGesture = (clientX: number, clientY: number) => {
    const gesture = gestureRef.current;
    const dx = clientX - gesture.startX;
    const dy = clientY - gesture.startY;
    if (!gesture.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      gesture.lock = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    }
    if (gesture.lock !== "h") return;
    gesture.moved = true;
    const next = Math.max(-trayWidth, Math.min(0, gesture.startOffset + dx));
    lastOffsetRef.current = next;
    setDragging(true);
    setOffset(next);
  };

  const endGesture = () => {
    const gesture = gestureRef.current;
    const movedHorizontally = gesture.lock === "h" && gesture.moved;
    const shouldOpen = movedHorizontally && lastOffsetRef.current <= -trayWidth * 0.45;
    if (movedHorizontally) {
      // Swallow the synthetic click that follows a swipe release.
      suppressTapRef.current = true;
      window.setTimeout(() => {
        suppressTapRef.current = false;
      }, 400);
      onOpenChange(shouldOpen ? rowKey : null);
    } else if (gesture.lock === "v" && isOpen) {
      onOpenChange(null);
    }
    lastOffsetRef.current = shouldOpen ? -trayWidth : 0;
    setOffset(lastOffsetRef.current);
    setDragging(false);
    gestureRef.current = { startX: 0, startY: 0, startOffset: 0, lock: null, moved: false };
  };

  const handleTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length !== 1) return;
    beginGesture(event.touches[0].clientX, event.touches[0].clientY);
  };

  const handleTouchMove = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    moveGesture(touch.clientX, touch.clientY);
  };

  // Mouse drag (desktop) so the tray is reachable without touch.
  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    beginGesture(event.clientX, event.clientY);
  };

  const handleMouseMove = (event: React.MouseEvent) => {
    const gesture = gestureRef.current;
    if (!gesture.lock && !gesture.moved && event.buttons !== 1) return;
    moveGesture(event.clientX, event.clientY);
  };

  const handleMouseUp = () => {
    if (gestureRef.current.lock === "h" || gestureRef.current.moved) endGesture();
  };

  const handleClickCapture = (event: React.MouseEvent) => {
    // Tray buttons live inside this row — their clicks must pass straight through.
    const tray = trayRef.current;
    if (tray && event.target instanceof Node && tray.contains(event.target)) return;
    // A swipe release must not open the chat or fire a row action.
    if (suppressTapRef.current) {
      suppressTapRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (isOpen) {
      // Tapping the row while the tray is open just closes the tray.
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(null);
    }
  };

  /* shrink-0 on the row matters: it has overflow-hidden, so as a flex item its
     automatic minimum height is 0. Without it a tall chat list squeezes the
     rows and the clipped row height slices every avatar into an arch. */
  return (
    <div
      ref={rootRef}
      className="relative shrink-0 overflow-hidden"
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={endGesture}
      onTouchCancel={endGesture}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onClickCapture={handleClickCapture}
    >
      <div
        ref={trayRef}
        className="absolute inset-y-0 right-0 flex items-stretch gap-1 overflow-hidden p-1 transition-opacity duration-150"
        style={{
          width: trayWidth,
          // Fully hidden while the row sits closed so no tile edge bleeds out.
          opacity: offset < -1 || dragging ? 1 : 0,
          pointerEvents: offset < -1 || dragging ? "auto" : "none",
        }}
      >
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            tabIndex={isOpen ? 0 : -1}
            aria-hidden={!isOpen}
            aria-label={action.label}
            onClick={() => {
              onOpenChange(null);
              action.onClick();
            }}
            className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl px-0.5 text-center text-[9.5px] font-bold leading-[1.1] text-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] ring-1 ring-white/20 transition-transform duration-150 active:scale-[0.93] ${action.accent}`}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/25 via-transparent to-black/20"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-3 left-1/2 h-8 w-8 -translate-x-1/2 rounded-full bg-white/25 blur-[10px]"
            />
            <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-white/20 ring-1 ring-white/30 backdrop-blur-[1px]">
              {action.icon}
            </span>
            <span className="relative line-clamp-2 w-full">{action.label}</span>
          </button>
        ))}
      </div>
      <div
        className={`relative ${rowClassName}`}
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? "none" : "transform 160ms ease-out",
          boxShadow: isOpen || dragging ? "10px 0 22px rgba(0,0,0,0.35)" : "none",
        }}
      >
        {children}
      </div>
    </div>
  );
}

// ── Portal-anchored popover menu ──────────────────────────────────────────────
interface MenuAnchor {
  trigger: HTMLElement | null;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Menu rendered into document.body with fixed coordinates.
 *
 * Conversation rows sit inside an `overflow-hidden` swipe container that also
 * carries a translate transform, so an in-place absolute menu gets clipped by
 * the row/list and slides underneath neighbouring names. Mounting into the body
 * with a top-layer z-index and viewport clamping keeps every item visible, and
 * the menu is dismissed on outside press, Escape, resize or list scroll.
 */
function AnchoredMenu({
  anchor,
  onClose,
  width = 196,
  panelClassName = "",
  children,
}: {
  anchor: MenuAnchor;
  onClose: () => void;
  width?: number;
  panelClassName?: string;
  children: React.ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const gap = 6;
    const margin = 8;
    // Right-align to the trigger, then clamp inside the viewport.
    const maxLeft = Math.max(margin, vw - rect.width - margin);
    const left = Math.min(Math.max(margin, anchor.right - rect.width), maxLeft);
    // Prefer below the trigger; flip (or clamp) above when the list ends low.
    let top = anchor.bottom + gap;
    if (top + rect.height > vh - margin) {
      const above = anchor.top - gap - rect.height;
      top = above >= margin ? above : Math.max(margin, vh - rect.height - margin);
    }
    setPos({ top, left });
  }, [anchor, width]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      const el = menuRef.current;
      if (!(target instanceof Node)) {
        onClose();
        return;
      }
      if (el && el.contains(target)) return;
      // The trigger toggles the menu itself — don't pre-close and re-open it.
      if (anchor.trigger && anchor.trigger.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onScroll = (event: Event) => {
      const el = menuRef.current;
      if (el && event.target instanceof Node && el.contains(event.target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <motion.div
      ref={menuRef}
      role="menu"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12, ease: "easeOut" }}
      style={{
        position: "fixed",
        top: pos?.top ?? anchor.bottom + 6,
        left: pos?.left ?? Math.max(8, anchor.right - width),
        width,
        visibility: pos ? "visible" : "hidden",
        zIndex: 2147483000,
      }}
      data-floating-menu="true"
      /* Rows start swipe gestures on touch/mouse-down and a document-level
         outside-press handler closes popovers, so a press that starts on a menu
         item must never escape this panel: swallow the non-click gestures here
         and keep the click from bubbling to the row underneath. */
      onPointerDownCapture={(e) => e.stopPropagation()}
      onMouseDownCapture={(e) => e.stopPropagation()}
      onTouchStartCapture={(e) => e.stopPropagation()}
      onTouchEndCapture={(e) => e.stopPropagation()}
      className={`pointer-events-auto touch-manipulation max-h-[min(72dvh,440px)] overflow-y-auto overscroll-contain rounded-2xl border py-1 shadow-2xl ring-1 ring-black/5 ${panelClassName}`}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </motion.div>,
    document.body,
  );
}

// ── Story media URL resolver ────────────────────────────────────────────────────
// Stories are uploaded to path "stories/<filename>" WITHIN the "stories" bucket.
// resolveMediaUrl() strips the "stories/" prefix (thinking it's the bucket name),
// which breaks the URL. This helper preserves the full path instead.
const SUPABASE_STORAGE_BASE = "https://rxwvvhvretostbiknuek.supabase.co/storage/v1/object/public";
const getStoryMediaUrl = (url: string): string => {
  if (!url || !url.trim()) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("data:")) return url;
  const cleanPath = url.startsWith("/") ? url.substring(1) : url;
  return `${SUPABASE_STORAGE_BASE}/stories/${cleanPath}`;
};

// Fired when a story <img> or <video> fails to load.
// Hides the broken element and shows a gradient + emoji on the parent container.
const onStoryMediaError = (e: React.SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => {
  try {
    const el = e.currentTarget;
    if (el) el.style.display = "none";
    const parent = el?.parentElement;
    if (!parent) return;
    parent.style.background = "linear-gradient(135deg,#1e1b4b 0%,#312e81 50%,#1e293b 100%)";
    if (!parent.querySelector(".story-err-fb")) {
      const fb = document.createElement("div");
      fb.className = "story-err-fb";
      fb.style.cssText =
        "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;pointer-events:none";
      fb.innerHTML =
        '<span style="font-size:2rem">📖</span>' +
        '<span style="color:rgba(255,255,255,0.35);font-size:10px;font-weight:800;letter-spacing:2px">STORY</span>';
      parent.appendChild(fb);
    }
  } catch (err) {
    console.warn("[ChatSystem] onStoryMediaError caught gracefully:", err);
  }
};

// ── Types ──────────────────────────────────────────────────────────────────────
type Theme = "dairy-notebook" | "whatsapp" | "maroon" | "comic";
type BottomTab = "chat" | "story" | "alert" | "menu";
type MenuPanel = "main" | "settings" | "archive" | "requests";

interface Profile {
  id: string;
  full_name: string;
  username: string;
  avatar_url: string;
  is_private_mode?: boolean;
  bio?: string;
  school?: string;
  location?: string;
  last_seen?: string;
}
interface ChatContact extends Profile {
  last_message?: string;
  last_message_at?: string;
  last_media_type?: string;
  unread_count?: number;
}
interface FriendshipInfo {
  id: string;
  status: "pending" | "accepted" | "rejected";
  direction: "sent" | "received";
}
interface FriendRequest {
  id: string;
  sender_id: string;
  created_at: string;
  profile: Profile;
}
export interface Message {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  media_url?: string;
  media_type?: string;
  created_at: string;
  seen_at?: string;
  reply_to_id?: string;
  reply_preview?: string;
  reactions?: Record<string, string[]>;
  is_edited?: boolean;
}
interface MessageReactionRow {
  id?: string;
  message_id: string;
  user_id: string;
  emoji: string;
}
interface ChatMusicTrack {
  id: string;
  title: string;
  artist: string;
  audio_url: string;
}
interface ChatMusicSyncPayload {
  audio_url: string | null;
  title: string | null;
  artist: string | null;
  isPlaying: boolean;
  currentTime: number;
  timestamp: number;
}
type MessageRealtimePayload = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: unknown;
  old: unknown;
};
interface Story {
  id: string;
  user_id: string;
  image_url: string;
  caption?: string;
  emoji?: string;
  mood?: string;
  media_type?: string;
  is_help_request?: boolean;
  music_url?: string;
  created_at: string;
  profile?: Profile;
}
interface StoryGroup {
  user_id: string;
  profile: Profile;
  stories: Story[];
}
interface ChatSystemProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userEmail?: string;
  onLogout?: () => void;
  onUnreadCountChange?: (count: number) => void;
  onReady?: () => void;
}

// ── Inject global keyframes once ───────────────────────────────────────────────
const STYLE_ID = "cx-keyframes";
function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    @keyframes petal-fall {
      0%   { transform: translateY(-40px) rotate(0deg) scale(1);   opacity: 0.85; }
      80%  { opacity: 0.6; }
      100% { transform: translateY(110vh) rotate(600deg) scale(0.5); opacity: 0; }
    }
    @keyframes petal-sway {
      0%,100% { margin-left: 0px; }
      33%      { margin-left: 18px; }
      66%      { margin-left: -12px; }
    }
  `;
  document.head.appendChild(s);
}

// ── Theme config ───────────────────────────────────────────────────────────────
const THEME_CFG = {
  whatsapp: {
    wrap: "bg-[#075E54]",
    sidebar: "bg-[#075E54] border-[#054C44]",
    chat: "bg-[#E5DDD5]",
    topbar: "bg-[#075E54] border-[#054C44]",
    input: "bg-[#F0F0F0] border-stone-300",
    nav: "bg-[#075E54] border-[#054C44]",
    bubbleSent: "bg-[#DCF8C6] text-stone-900 shadow-sm",
    bubbleRecv: "bg-white text-stone-900 shadow-sm border border-stone-100",
    text1: "text-white",
    text2: "text-white/75",
    text3: "text-white/55",
    nameText: "text-[#FFD1D1]",
    previewText: "text-white/70",
    previewTextUnread: "text-white",
    stampUnread: "text-red-300",
    dangerText: "text-red-300",
    rowHover: "hover:bg-white/5",
    accent: "bg-[#25D366]",
    accentText: "text-[#25D366]",
    icon: "💬",
    label: "WhatsApp",
    divider: "border-[#054C44]",
    searchBg:
      "bg-white border-stone-200 text-stone-900 placeholder:text-stone-500",
    msgMenuBg: "bg-stone-800 border-stone-700 shadow-2xl",
    pill: "bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/30",
    storyRing: "border-[#25D366]",
    sendBtnText: "text-white",
  },
  maroon: {
    wrap: "bg-[#050505]",
    sidebar: "bg-gradient-to-b from-[#2B0B16] to-[#12070C] border-[#E3FF00]/10",
    chat: "bg-[#050505]",
    topbar: "bg-gradient-to-r from-[#2B0B16] to-[#12070C] backdrop-blur-2xl border-[#ffffff]/8",
    input: "bg-[#141414]/82 backdrop-blur-xl border-[#ffffff]/8",
    nav: "bg-gradient-to-r from-[#2B0B16] to-[#12070C] border-[#E3FF00]/10",
    bubbleSent:
      "bg-gradient-to-br from-[#1E5EFF] to-[#006BFF] text-white shadow-lg shadow-[#1E5EFF]/30 border border-[#1E5EFF]/40",
    bubbleRecv:
      "bg-white/[0.07] backdrop-blur-md border border-white/8 text-white",
    text1: "text-white",
    text2: "text-[#E3FF00]",
    text3: "text-white/40",
    nameText: "text-[#FCA5A5]",
    previewText: "text-white/55",
    previewTextUnread: "text-white",
    stampUnread: "text-red-300",
    dangerText: "text-red-300",
    rowHover: "hover:bg-white/5",
    accent: "bg-[#E3FF00]",
    accentText: "text-[#E3FF00]",
    icon: "⚡",
    label: "Midnight",
    divider: "border-white/8",
    searchBg: "bg-[#050505] border-white/10 text-white placeholder:text-white/25",
    msgMenuBg: "bg-[#1a0418] border-[#E3FF00]/20",
    pill: "bg-[#E3FF00]/15 text-[#E3FF00] border border-[#E3FF00]/30",
    storyRing: "border-[#E3FF00]",
    sendBtnText: "text-[#050505]",
  },
  "dairy-notebook": {
    wrap: "diary-desk",
    sidebar: "bg-[#f2e2c0] border-[#b99b6d]",
    chat: "bg-[#e8d0a0]",
    topbar: "bg-[#eedcb6] border-[#b99b6d]",
    input: "bg-[#fdfbf7] border-[#c3a878]",
    nav: "bg-[#eedcb6] border-[#b99b6d]",
    bubbleSent: "diary-scrap diary-ink-out",
    bubbleRecv: "diary-scrap diary-ink-in",
    text1: "text-[#2c1810]",
    text2: "text-[#7a4a2a]",
    text3: "text-[#8a6d4a]",
    nameText: "text-[#8B1E1E]",
    previewText: "text-[#6d5233]",
    previewTextUnread: "text-[#2c1810]",
    stampUnread: "text-[#B91C1C]",
    dangerText: "text-[#B91C1C]",
    rowHover: "hover:bg-[#0000000d]",
    accent: "bg-[#8b2f39]",
    accentText: "text-[#8b2f39]",
    icon: "📖",
    label: "Dairy Notebook",
    divider: "border-[#b99b6d]",
    searchBg:
      "diary-hand-sm bg-[#fdfbf7] border-[#c3a878] text-[#2c1810] placeholder:text-[#9c8464]",
    msgMenuBg: "bg-[#fdfbf7] border-[#b99b6d] shadow-2xl",
    pill: "bg-[#8b2f39]/12 text-[#8b2f39] border border-[#8b2f39]/30",
    storyRing: "border-[#8b2f39]",
    sendBtnText: "text-[#fdfbf7]",
  },
  comic: {
    wrap: "bg-sky-100",
    sidebar: "bg-white border-blue-200",
    chat: "bg-sky-100",
    topbar: "bg-white/90 backdrop-blur-xl border-black/10",
    input: "bg-white/95 border-black/8",
    nav: "bg-white/90 border-black/10",
    bubbleSent: "bg-gradient-to-b from-[#3399FF] to-[#0066FF] text-white border-2 border-black shadow-[3px_4px_0px_rgba(0,0,0,0.22)]",
    bubbleRecv: "bg-white text-gray-900 border-2 border-black shadow-[3px_4px_0px_rgba(0,0,0,0.12)]",
    text1: "text-gray-900",
    text2: "text-[#0066FF]",
    text3: "text-gray-500",
    nameText: "text-[#991B1B]",
    previewText: "text-gray-600",
    previewTextUnread: "text-gray-900",
    stampUnread: "text-[#B91C1C]",
    dangerText: "text-[#B91C1C]",
    rowHover: "hover:bg-black/5",
    accent: "bg-[#E3FF00]",
    accentText: "text-[#0066FF]",
    icon: "🎨",
    label: "Comic Pop",
    divider: "border-black/10",
    searchBg: "bg-white border-gray-200 text-gray-900 placeholder:text-gray-400",
    msgMenuBg: "bg-white border-gray-200 shadow-xl",
    pill: "bg-[#E3FF00]/30 text-[#0066FF] border border-[#0066FF]/30",
    storyRing: "border-[#E3FF00]",
    sendBtnText: "text-[#050505]",
  },
};

// Spiral binding: one coil ring every 30px down the centre spine.
const DIARY_RINGS = Array.from({ length: 90 }, (_, i) => i);

/** Handwritten day label, e.g. "Thursday, 12 November 2026". */
function diaryDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const DiaryDateDivider = ({ iso }: { iso: string }) => (
  <div className="diary-date-divider">
    <span className="diary-date-label">{diaryDayLabel(iso)}</span>
  </div>
);

// ── Message Status — stable top-level component (only Sending / Delivered ticks)
// Seen indicator is rendered separately BELOW the bubble as per spec.
const MessageStatus = ({
  msg,
  userId,
  ink = false,
}: {
  msg: Message;
  userId: string;
  ink?: boolean;
}) => {
  if (msg.sender_id !== userId || msg.seen_at) return null;
  if (msg.id.startsWith("temp-"))
    return (
      <span
        className={`text-[10px] ml-1 italic ${ink ? "text-[#8a6d4a]" : "text-white/30"}`}
      >
        Sending…
      </span>
    );
  const tick = ink ? "rgba(44,24,16,0.55)" : "rgba(255,255,255,0.45)";
  return (
    <span className="inline-flex items-center gap-0.5 ml-1">
      <svg width="16" height="10" viewBox="0 0 16 10" fill="none">
        <path d="M1 5L4 8L9 2" stroke={tick} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M6 5L9 8L14 2" stroke={tick} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </span>
  );
};

// ── Rose Petals (velvet theme only) ───────────────────────────────────────────
const PETAL_DATA = Array.from({ length: 14 }, (_, i) => ({
  id: i,
  left: `${4 + ((i * 7) % 92)}%`,
  delay: `${(i * 0.7) % 9}s`,
  duration: `${7 + ((i * 1.1) % 7)}s`,
  size: 9 + ((i * 3) % 10),
  color: i % 3 === 0 ? "#f43f5e" : i % 3 === 1 ? "#fb7185" : "#fda4af",
}));

const RosePetals = () => (
  <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
    {PETAL_DATA.map((p) => (
      <div
        key={p.id}
        style={{
          position: "absolute",
          top: -20,
          left: p.left,
          width: p.size,
          height: p.size * 1.3,
          background: p.color,
          borderRadius: "50% 10% 50% 10%",
          opacity: 0.7,
          animation: `petal-fall ${p.duration} ${p.delay} linear infinite, petal-sway ${parseFloat(p.duration) * 0.6}s ${p.delay} ease-in-out infinite`,
          filter: "blur(0.3px)",
        }}
      />
    ))}
  </div>
);

// ── Sound ─────────────────────────────────────────────────────────────────────
const playSound = (type: "send" | "receive" | "delete") => {
  try {
    const ctx = new (window.AudioContext ||
      (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (type === "send") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } else if (type === "receive") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } else {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(350, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }
  } catch (_) {}
};

// ── Avatar ────────────────────────────────────────────────────────────────────
const Avatar = ({
  url,
  name,
  size = "md",
  online,
}: {
  url?: string;
  name?: string;
  size?: "xs" | "sm" | "md" | "lg";
  online?: boolean;
}) => {
  const dim = size === "xs" ? 28 : size === "sm" ? 36 : size === "lg" ? 56 : 44;
  return <ActiveStatusAvatar src={url} name={name} size={dim} online={online === true} />;
};

// ── MediaBubble (memoized to prevent re-renders during scroll) ───────────────
const MediaBubble = React.memo(
  ({ url, type }: { url: string; type: string }) => {
    const [hasError, setHasError] = React.useState(false);

    if (hasError || !url) {
      return (
        <div className="flex items-center gap-2 bg-gray-800/60 p-3 rounded-2xl text-xs text-gray-300 border border-gray-700">
          <span className="text-sm">⚠️</span>
          <span>Media unavailable</span>
        </div>
      );
    }

    if (type.startsWith("image/")) {
      return (
        <img
          src={url}
          alt="Shared media"
          className="max-w-[220px] rounded-2xl object-cover cursor-pointer shadow-lg"
          onClick={() => {
            try {
              window.open(url, "_blank");
            } catch (e) {
              console.warn("Could not open media URL", e);
            }
          }}
          onError={() => setHasError(true)}
          decoding="async"
        />
      );
    }

    if (type.startsWith("video/")) {
      return (
        <video
          src={url}
          controls
          muted
          playsInline
          crossOrigin="anonymous"
          preload="metadata"
          onError={() => setHasError(true)}
          className="max-w-[240px] rounded-2xl shadow-lg bg-black"
          style={{ maxHeight: 200 }}
        >
          {url && <source src={url} type="video/mp4" onError={() => setHasError(true)} />}
        </video>
      );
    }

    if (type.startsWith("audio/")) {
      return (
        <div className="flex items-center gap-2 bg-white/10 px-3 py-2 rounded-2xl min-w-[200px]">
          <Music size={16} className="text-blue-400 shrink-0" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="text-[10px] text-white/50 mb-0.5">
              Audio message
            </span>
            <audio
              src={url}
              controls
              onError={() => setHasError(true)}
              className="w-full h-8"
              style={{ accentColor: "#60a5fa" }}
            />
          </div>
        </div>
      );
    }

    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="text-blue-400 underline text-xs"
      >
        Open file
      </a>
    );
  },
);

MediaBubble.displayName = "MediaBubble";
// ── Smoke Particle ────────────────────────────────────────────────────────────
const SmokeParticle = ({
  x,
  y,
  onDone,
}: {
  x: number;
  y: number;
  onDone: () => void;
}) => {
  const particles = Array.from({ length: 12 }, (_, i) => ({
    id: i,
    angle: (i / 12) * 360,
    dist: 30 + Math.random() * 50,
    size: 6 + Math.random() * 10,
    delay: Math.random() * 0.1,
  }));
  useEffect(() => {
    const t = setTimeout(onDone, 800);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div
      className="fixed pointer-events-none z-[999]"
      style={{ left: x, top: y }}
    >
      {particles.map((p) => (
        <motion.div
          key={p.id}
          initial={{ x: 0, y: 0, opacity: 0.8, scale: 1 }}
          animate={{
            x: Math.cos((p.angle * Math.PI) / 180) * p.dist,
            y: Math.sin((p.angle * Math.PI) / 180) * p.dist,
            opacity: 0,
            scale: 0.2,
          }}
          transition={{ duration: 0.7, delay: p.delay, ease: "easeOut" }}
          className="absolute rounded-full bg-gray-400/60"
          style={{
            width: p.size,
            height: p.size,
            marginLeft: -p.size / 2,
            marginTop: -p.size / 2,
          }}
        />
      ))}
    </div>
  );
};

// ── Emoji Blast ───────────────────────────────────────────────────────────────
const EmojiBlast = ({
  emoji,
  onDone,
}: {
  emoji: string;
  onDone: () => void;
}) => {
  const blasts = Array.from({ length: 18 }, (_, i) => ({
    id: i,
    x: Math.random() * window.innerWidth,
    endY: -120 - Math.random() * 300,
    size: 28 + Math.random() * 32,
    delay: Math.random() * 0.4,
    rotate: (Math.random() - 0.5) * 720,
  }));
  useEffect(() => {
    const t = setTimeout(onDone, 1800);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className="fixed inset-0 pointer-events-none z-[9999]">
      {blasts.map((b) => (
        <motion.div
          key={b.id}
          initial={{
            x: b.x,
            y: window.innerHeight,
            opacity: 1,
            rotate: 0,
            scale: 0.5,
          }}
          animate={{
            y: window.innerHeight + b.endY,
            opacity: 0,
            rotate: b.rotate,
            scale: 1.5,
          }}
          transition={{ duration: 1.4, delay: b.delay, ease: "easeOut" }}
          className="absolute text-4xl select-none"
          style={{ fontSize: b.size }}
        >
          {emoji}
        </motion.div>
      ))}
    </div>
  );
};

// ── Magic Keyword-to-Emoji trigger map ───────────────────────────────────────
// Edit this array to add/remove triggers. Matching is case-insensitive & substring.
const KEYWORD_EMOJI_MAP: { keywords: string[]; emoji: string }[] = [
  // Excitement
  { keywords: ["wow", "amazing", "awesome", "zabardast", "waah", "wah"], emoji: "🤩" },
  // Support
  { keywords: ["i am with you", "i'm with you", "dont worry", "don't worry", "fikar mat", "tension mat"], emoji: "🤗" },
  // Food
  { keywords: ["khana", "khaana", "bhookh", "bhukh", "dinner", "lunch", "breakfast", "khana khao", "kha lo"], emoji: "🍕" },
  // Sleepy
  { keywords: ["good night", "goodnight", "gn ", "sone ja raha", "sone ja rhi", "sone wala", "so jao", "so ja"], emoji: "😴" },
  // Agreement
  { keywords: ["sahi hai", "bilkul", "bilkul sahi", "done", "haan ji", "haan bilkul", "theek hai"], emoji: "✅" },
  // Wishes
  { keywords: ["happy mothers day", "mothers day", "happy fathers day", "fathers day", "anniversary", "happy anniversary", "happy birthday", "birthday", "congratulations", "congrats", "badhaai", "mubarak"], emoji: "🎉" },
  // Emotions — dil ❤️
  { keywords: ["tum mere dil me ho", "tum mere dil mein ho", "aap mere dil me ho", "aap mere dil mein ho"], emoji: "❤️" },
  // Emotions — Love you 😍
  { keywords: ["love you", "love u", "i love u", "luv you", "luv u", "i love you", "pyaar karta", "pyaar karti", "pyaar hai"], emoji: "😍" },
  // Emotions — Miss you 🥺 (expanded)
  { keywords: ["miss you", "miss u", "i miss u", "i miss you", "missing you", "yaad aa raha", "yaad aa rhi", "bahut yaad", "yaad kiya"], emoji: "🥺" },
  // Emotions — Hug 🤗
  { keywords: ["hug u", "hug you", "i hug u", "i hug you"], emoji: "🤗" },
  // Emotions — Kiss 😘
  { keywords: ["kiss u", "kiss you", "i kiss u", "i kiss you"], emoji: "😘" },
  // Emotions — Waiting ⏳ (NEW)
  { keywords: ["waiting u", "waiting you", "i am waiting", "wait kar raha", "wait kar rhi"], emoji: "⏳" },
  // Sleep / Wake 🌙 (NEW)
  { keywords: ["uth jao", "so rhe ho kya", "so rahe ho kya", "kab so kar uthe", "chalo ab so jao", "so gaye kya", "neend aa rhi"], emoji: "🌙" },
  // Emotions — Best friends 👯
  { keywords: ["best friends", "bestfriends", "best friend", "bff", "dost forever", "yaar forever"], emoji: "👯" },
  // Gender-Adaptive: asking a female (aaogi = female conjugation)
  { keywords: ["kab aaogi", "kab aogi", "kab ayogi"], emoji: "🥰" },
  // Gender-Adaptive: asking a male (aaoge = male conjugation)
  { keywords: ["kab aaoge", "kab aoge", "kab ayoge"], emoji: "😊" },
];

/** Returns the first matching emoji for a message text, or null. Case-insensitive. */
const getKeywordEmoji = (text: string): string | null => {
  const lower = text.toLowerCase();
  for (const { keywords, emoji } of KEYWORD_EMOJI_MAP) {
    if (keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return emoji;
    }
  }
  return null;
};

// ── Story mood filter map ─────────────────────────────────────────────────────
const STORY_MOOD_FILTER: Record<string, string> = {
  sad: "grayscale(80%) brightness(0.75)",
  happy: "saturate(1.4) brightness(1.05)",
  angry: "saturate(1.8) hue-rotate(330deg) brightness(0.9)",
  party: "saturate(2) contrast(1.15) brightness(1.1)",
  love: "sepia(0.4) saturate(1.6) brightness(1.05)",
  chill: "saturate(0.8) brightness(0.95) hue-rotate(200deg)",
  "vibrant-gold": "sepia(0.35) saturate(2.2) brightness(1.12) contrast(1.08)",
  cyberpunk: "saturate(2.6) hue-rotate(255deg) contrast(1.25) brightness(0.88)",
  noir: "grayscale(100%) contrast(1.45) brightness(0.88)",
  grid: "",
};

// ── Rain overlay ──────────────────────────────────────────────────────────────
const StoryRainOverlay = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden z-10">
    {Array.from({ length: 20 }).map((_, i) => (
      <div
        key={i}
        className="perf-rain absolute w-px bg-blue-300/40 rounded-full"
        style={{
          left: `${(i / 20) * 100}%`,
          height: `${28 + (i % 5) * 9}px`,
          top: "-10%",
          "--perf-duration": `${0.8 + (i % 4) * 0.15}s`,
          "--perf-delay": `${(i % 6) * 0.2}s`,
        } as React.CSSProperties}
      />
    ))}
  </div>
);

// ── Neon overlay ──────────────────────────────────────────────────────────────
const StoryNeonOverlay = () => (
  <div className="perf-neon absolute inset-0 pointer-events-none z-10" />
);

// ── Audio wave ────────────────────────────────────────────────────────────────
const StoryAudioWave = () => (
  <div className="flex items-center gap-1 justify-center">
    {Array.from({ length: 7 }).map((_, i) => (
      <div
        key={i}
        className="perf-wave w-1.5 h-5 rounded-full bg-white/80"
        style={{ "--perf-delay": `${i * 0.1}s` } as React.CSSProperties}
      />
    ))}
  </div>
);

// ── Help sticker ──────────────────────────────────────────────────────────────
const StoryHelpSticker = () => (
  <div
    className="perf-pulse absolute top-16 left-1/2 -translate-x-1/2 z-30 px-5 py-2 rounded-full select-none"
    style={{ background: "linear-gradient(135deg,#f97316,#ef4444)", "--perf-duration": "1.1s", "--perf-scale": "1.08" } as React.CSSProperties}
  >
    <span className="text-white font-black text-base tracking-widest drop-shadow">
      🆘 MADAD
    </span>
  </div>
);

// ── Progress segments ─────────────────────────────────────────────────────────
const StoryProgressBar = ({
  total,
  current,
  elapsed,
  duration,
}: {
  total: number;
  current: number;
  elapsed: number;
  duration: number;
}) => (
  <div className="flex gap-1 px-3 pt-2 z-40 relative">
    {Array.from({ length: total }).map((_, i) => (
      <div
        key={i}
        className="h-0.5 flex-1 rounded-full bg-white/30 overflow-hidden"
      >
        {i < current ? (
          <div className="h-full w-full bg-white" />
        ) : i === current ? (
          <motion.div
            className="h-full bg-white origin-left"
            style={{ scaleX: Math.min(elapsed / duration, 1) }}
          />
        ) : null}
      </div>
    ))}
  </div>
);

// ── Gradient helper ───────────────────────────────────────────────────────────
const _SGRADS = [
  "#6366f1",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ef4444",
  "#06b6d4",
];
const _sgradFor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h) ^ id.charCodeAt(i);
  return _SGRADS[Math.abs(h) % _SGRADS.length];
};

// ── Story view count (shown to story owner only) ──────────────────────────────
const StoryViewCount = ({ storyId }: { storyId: string }) => {
  const [count, setCount] = React.useState<number | null>(null);
  React.useEffect(() => {
    supabase
      .from("story_views")
      .select("id", { count: "exact", head: true })
      .eq("story_id", storyId)
      .then(({ count: c }) => setCount(c ?? 0));
  }, [storyId]);
  if (count === null) return null;
  return (
    <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1 bg-black/40 backdrop-blur-sm rounded-full px-3 py-1.5 border border-white/15">
      <Eye size={13} className="text-white/80" />
      <span className="text-white text-[11px] font-bold">{count}</span>
    </div>
  );
};

// ── Main Component ─────────────────────────────────────────────────────────────
const ChatSystem: React.FC<ChatSystemProps> = ({
  isOpen,
  onClose,
  userId,
  userEmail = "",
  onLogout,
  onUnreadCountChange,
  onReady,
}) => {
  const isAdmin = isAdminEmail(userEmail);
  const isMobile = useIsMobile();
  const { openProfile } = useProfileViewer();

  // ── Message Reactions ─────────────────────────────────────────────────────
  const fetchMsgReactions = useCallback(
    async (uid: string, otherId: string) => {
      try {
        const { data: msgData } = await supabase
          .from("messages")
          .select("id")
          .or(
            `and(sender_id.eq.${uid},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${uid})`,
          )
          .order("created_at", { ascending: false })
          .limit(200);
        const msgIdsArr = (msgData || []).map((m: any) => m.id as string);
        if (msgIdsArr.length === 0) return;
        const { data } = await supabase
          .from("message_reactions")
          .select("id, message_id, user_id, emoji")
          .in("message_id", msgIdsArr);
        if (!data) return;
        const map: Record<string, Record<string, string[]>> = {};
        const rowsById = new Map<string, MessageReactionRow>();
        for (const row of data) {
          if (row.id) {
            rowsById.set(String(row.id), {
              id: String(row.id),
              message_id: String(row.message_id),
              user_id: String(row.user_id),
              emoji: String(row.emoji),
            });
          }
          if (!map[row.message_id]) map[row.message_id] = {};
          if (!map[row.message_id][row.emoji])
            map[row.message_id][row.emoji] = [];
          map[row.message_id][row.emoji].push(row.user_id);
        }
        messageReactionRowsRef.current = rowsById;
        setMsgReactions(map);
      } catch (error) {
        console.error("[Chat] fetch message reactions error:", error);
      }
    },
    [],
  );

  useEffect(() => {
    injectStyles();
  }, []);

  // ── Persisted state ───────────────────────────────────────────────────────
  const [theme, setTheme] = useState<Theme>(() => {
    // Version migration: v5 = add dairy-notebook as default theme
    if (localStorage.getItem("cx_theme_v") !== "5") {
      localStorage.setItem("cx_theme_v", "5");
      localStorage.setItem("cx_theme", "dairy-notebook");
      return "dairy-notebook";
    }
    const s = localStorage.getItem("cx_theme") as Theme;
    return s === "dairy-notebook" || s === "whatsapp" || s === "maroon" || s === "comic"
      ? s
      : "dairy-notebook";
  });
  const [lastMsgDate, setLastMsgDate] = useState<string | null>(null);
  const [activeStatus, setActiveStatus] = useState(
    () => localStorage.getItem("cx_active_status") !== "false",
  );
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem("cx_sound") !== "false",
  );

  // ── Safety & Integrity Engine ──────────────────────────────────────────────
  const [loveProtectEnabled, setLoveProtectEnabled] = useState(
    () => localStorage.getItem("cx_love_protect") === "true",
  );
  const [loveProtectPartnerId, setLoveProtectPartnerId] = useState("");
  const [loveProtectInput, setLoveProtectInput] = useState("");
  const [savingLoveProtect, setSavingLoveProtect] = useState(false);
  // Search-based partner lookup
  const [lpSearchQuery, setLpSearchQuery] = useState("");
  const [lpSearchResults, setLpSearchResults] = useState<SearchableProfile[]>([]);
  const [lpSearchLoading, setLpSearchLoading] = useState(false);
  const [lpSelectedName, setLpSelectedName] = useState("");
  const lpSearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [suspiciousAlert, setSuspiciousAlert] = useState<{
    senderName: string;
  } | null>(null);
  const [loveProtectAlert, setLoveProtectAlert] = useState(false);
  const loveProtectPartnerRef = useRef("");
  const suspiciousTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loveProtectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mutedChats, setMutedChats] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem("cx_muted") || "[]"));
    } catch {
      return new Set();
    }
  });
  const [archivedChats, setArchivedChats] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem("cx_archived") || "[]"));
    } catch {
      return new Set();
    }
  });
  // Conversations cleared with the swipe "Delete" action: contactId → ISO time.
  // The row stays hidden until the other person sends a newer message.
  const [deletedChats, setDeletedChats] = useState<Record<string, string>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("cx_deleted_chats") || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : {};
    } catch {
      return {};
    }
  });
  // Only one conversation row keeps its swipe tray open at a time.
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);

  // ── Online users via Supabase Presence ────────────────────────────────────
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );

  // ── Navigation ────────────────────────────────────────────────────────────
  const [bottomTab, setBottomTab] = useState<BottomTab>("chat");
  const [menuPanel, setMenuPanel] = useState<MenuPanel>("main");

  // ── Friendship ────────────────────────────────────────────────────────────
  const [friendshipMap, setFriendshipMap] = useState<
    Map<string, FriendshipInfo>
  >(new Map());
  const [pendingRequests, setPendingRequests] = useState<FriendRequest[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [unseenMsgCount, setUnseenMsgCount] = useState(0);
  const [actionLoading, setActionLoading] = useState("");
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [messageRequests, setMessageRequests] = useState<ChatContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  // Mirror of blockedUserIds — read by callbacks without adding the state to
  // their deps (otherwise fetchContacts → setBlockedUserIds → fetchStories
  // identity changes → bootstrap effect re-runs → infinite loop & flicker).
  const blockedUserIdsRef = useRef<Set<string>>(new Set());
  // Set once a chat_preferences query succeeds: until the migration is applied
  // the writes stay local (localStorage cache) instead of spamming errors.
  const chatPrefsAvailableRef = useRef(false);
  const deletedForMeIdsRef = useRef<Set<string>>(new Set());
  const lastContactsFetchAtRef = useRef(0);
  const contactsFetchInFlightRef = useRef(false);
  const contactsRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rememberDeletedMessage = (messageId: string) => {
    const ids = deletedForMeIdsRef.current;
    ids.delete(messageId);
    ids.add(messageId);
    while (ids.size > 500) {
      const oldest = ids.values().next().value;
      if (!oldest) break;
      ids.delete(oldest);
    }
  };

  // ── Search ────────────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchRequestSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);

  // ── Active chat ───────────────────────────────────────────────────────────
  const [selectedUser, setSelectedUser] = useState<ChatContact | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingFilePreview, setPendingFilePreview] = useState<string | null>(
    null,
  );
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [msgMenuId, setMsgMenuId] = useState<string | null>(null);
  const [msgMenuAnchor, setMsgMenuAnchor] = useState<MenuAnchor | null>(null);
  const closeRowMenu = () => {
    setMsgMenuId(null);
    setMsgMenuAnchor(null);
  };
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [showSongLibrary, setShowSongLibrary] = useState(false);
  const [songLibrary] = useState<ChatMusicTrack[]>(() => {
    const baseUrl = "https://flicksindiacdn.b-cdn.net/chat-songs/";
    const songFiles = [
      "Alfaaz Hamza Malik x Zain Zohaib Official Visualiser.mp3",
      "Guzarish.mp3",
      "JUST_A_BOY_DrINsaNE_official.mp3",
    ];
    return songFiles.map((file, index) => {
      const encodedFile = encodeURIComponent(file);
      const audio_url = `${baseUrl}${encodedFile}`;
      // Clean title: remove .mp3 and common suffixes, replace underscores with spaces
      let title = file.replace(/\.mp3$/i, "");
      title = title.replace(/_/g, " ");
      title = title.replace(/\s*Official Visualiser\s*$/i, "");
      title = title.replace(/\s*official\s*$/i, "");
      return {
        id: `song-${index}`,
        title: title.trim(),
        artist: "Chat Songs",
        audio_url,
      };
    });
  });
  const [loadingSongLibrary] = useState(false);
  const [songLibraryError] = useState("");
  const [selectedChatTrack, setSelectedChatTrack] = useState<ChatMusicTrack | null>(null);
  const [chatMusicPlaying, setChatMusicPlaying] = useState(false);
  const [chatMusicTime, setChatMusicTime] = useState(0);
  const [chatMusicDuration, setChatMusicDuration] = useState(0);
  const chatMusicAudioRef = useRef<HTMLAudioElement>(null);
  const chatMusicChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pendingChatMusicSyncRef = useRef<ChatMusicSyncPayload | null>(null);
  const lastMusicSeekBroadcastAtRef = useRef(0);
  const userPausedRef = useRef(false);
  const chatMusicStateRef = useRef({
    track: selectedChatTrack,
    isPlaying: chatMusicPlaying,
  });
  chatMusicStateRef.current = {
    track: selectedChatTrack,
    isPlaying: chatMusicPlaying,
  };
  const chatMusicRoomId = selectedUser
    ? [userId, selectedUser.id].sort().join(":")
    : null;

  const broadcastChatMusic = useCallback((payload: ChatMusicSyncPayload) => {
    const channel = chatMusicChannelRef.current;
    if (!channel) return;
    void channel
      .send({ type: "broadcast", event: "chat_music_sync", payload })
      .then((status) => {
        if (status !== "ok") {
          console.warn("[Chat] music sync broadcast failed:", status);
        }
      });
  }, []);

  const publishChatMusicState = useCallback(
    (isPlaying: boolean, currentTime?: number, track = selectedChatTrack) => {
      broadcastChatMusic({
        audio_url: track?.audio_url ?? null,
        title: track?.title ?? null,
        artist: track?.artist ?? null,
        isPlaying,
        currentTime: currentTime ?? chatMusicAudioRef.current?.currentTime ?? 0,
        timestamp: Date.now(),
      });
    },
    [broadcastChatMusic, selectedChatTrack],
  );

const syncPendingChatMusic = useCallback(() => {
    const pending = pendingChatMusicSyncRef.current;
    const audio = chatMusicAudioRef.current;
    if (!pending || !audio || audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
    // Respect user-initiated pause: don't auto-play if user explicitly paused
    if (userPausedRef.current) {
      pendingChatMusicSyncRef.current = null;
      audio.pause();
      return;
    }
    pendingChatMusicSyncRef.current = null;
    const targetTime =
      pending.currentTime +
      (pending.isPlaying ? Math.max(0, Date.now() - pending.timestamp) / 1000 : 0);
    audio.currentTime = Math.max(
      0,
      Math.min(targetTime, Number.isFinite(audio.duration) ? audio.duration : targetTime),
    );
    if (pending.isPlaying) {
      void audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        console.warn("[Chat] browser could not start synchronized music:", error);
        toast.info("Tap Play to start the synchronized song.");
      });
    } else {
      audio.pause();
    }
  }, []);

const selectChatMusicTrack = useCallback(
    (track: ChatMusicTrack) => {
      const audio = chatMusicAudioRef.current;
      if (!audio) return;
      const sync: ChatMusicSyncPayload = {
        audio_url: track.audio_url,
        title: track.title,
        artist: track.artist,
        isPlaying: true,
        currentTime: 0,
        timestamp: Date.now(),
      };
      setSelectedChatTrack(track);
      setChatMusicTime(0);
      setChatMusicDuration(0);
      setChatMusicPlaying(true);
      // Clear user-paused flag when selecting a new track explicitly
      userPausedRef.current = false;
      pendingChatMusicSyncRef.current = sync;
      if (audio.src !== track.audio_url) {
        audio.src = track.audio_url;
        audio.load();
      } else if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        audio.currentTime = 0;
        pendingChatMusicSyncRef.current = null;
      }
      void audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        console.error("[Chat] selected song could not be played:", error);
        setChatMusicPlaying(false);
        publishChatMusicState(false, 0, track);
        toast.error("This song couldn't be played. Try another track.");
      });
    },
    [publishChatMusicState],
  );

  const toggleChatMusicPlayback = useCallback(() => {
    const audio = chatMusicAudioRef.current;
    if (!selectedChatTrack || !audio) {
      setShowSongLibrary(true);
      return;
    }

    if (chatMusicPlaying) {
      audio.pause();
      userPausedRef.current = true;
      setChatMusicPlaying(false);
      publishChatMusicState(false);
    } else {
      userPausedRef.current = false;
      setChatMusicPlaying(true);
      publishChatMusicState(true);
      void audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        console.error("[Chat] song playback could not resume:", error);
        setChatMusicPlaying(false);
        publishChatMusicState(false);
        toast.error("This song couldn't be resumed. Please try again.");
      });
    }
  }, [chatMusicPlaying, publishChatMusicState, selectedChatTrack]);

  const seekChatMusic = useCallback(
    (currentTime: number) => {
      const audio = chatMusicAudioRef.current;
      if (!audio || !selectedChatTrack || !Number.isFinite(currentTime)) return;
      const nextTime = Math.max(
        0,
        Math.min(currentTime, Number.isFinite(audio.duration) ? audio.duration : currentTime),
      );
      audio.currentTime = nextTime;
      setChatMusicTime(nextTime);
      const now = Date.now();
      if (now - lastMusicSeekBroadcastAtRef.current >= 100) {
        lastMusicSeekBroadcastAtRef.current = now;
        publishChatMusicState(chatMusicPlaying, nextTime);
      }
    },
    [chatMusicPlaying, publishChatMusicState, selectedChatTrack],
  );
  const finishChatMusicSeek = useCallback(() => {
    const audio = chatMusicAudioRef.current;
    if (!audio || !selectedChatTrack) return;
    lastMusicSeekBroadcastAtRef.current = Date.now();
    publishChatMusicState(chatMusicPlaying, audio.currentTime);
  }, [chatMusicPlaying, publishChatMusicState, selectedChatTrack]);

  useEffect(() => {
    setShowSongLibrary(false);
    setSelectedChatTrack(null);
    setChatMusicPlaying(false);
    setChatMusicTime(0);
    setChatMusicDuration(0);
    pendingChatMusicSyncRef.current = null;
    const audio = chatMusicAudioRef.current;
    audio?.pause();
    if (audio) {
      audio.removeAttribute("src");
      audio.load();
    }
  }, [chatMusicRoomId]);

useEffect(() => {
    if (!isOpen || bottomTab !== "chat" || !chatMusicRoomId) return;
    const audio = chatMusicAudioRef.current;
    const channelName = `chat_music_sync_${chatMusicRoomId.replace(/:/g, "_")}`;
    const channel = supabase.channel(channelName, {
      config: { broadcast: { self: false } },
    });
    chatMusicChannelRef.current = channel;
    channel
      .on("broadcast", { event: "chat_music_sync" }, ({ payload }) => {
        const sync = payload as Partial<ChatMusicSyncPayload> | null;
        if (
          !sync ||
          typeof sync.isPlaying !== "boolean" ||
          typeof sync.currentTime !== "number" ||
          !Number.isFinite(sync.currentTime) ||
          typeof sync.timestamp !== "number" ||
          !Number.isFinite(sync.timestamp)
        ) {
          console.warn("[Chat] ignored invalid music sync payload");
          return;
        }
        const audioUrl =
          typeof sync.audio_url === "string" && sync.audio_url.startsWith("https://")
            ? sync.audio_url
            : null;
        if (audioUrl) {
          const track: ChatMusicTrack = {
            id: audioUrl,
            title: typeof sync.title === "string" ? sync.title : "Unknown track",
            artist: typeof sync.artist === "string" ? sync.artist : "Unknown artist",
            audio_url: audioUrl,
          };
          setSelectedChatTrack(track);
        } else {
          setSelectedChatTrack(null);
        }

        const elapsed = sync.isPlaying
          ? Math.max(0, Date.now() - sync.timestamp) / 1000
          : 0;
        const currentTime = Math.max(0, sync.currentTime + elapsed);
        const nextSync: ChatMusicSyncPayload = {
          audio_url: audioUrl,
          title: typeof sync.title === "string" ? sync.title : null,
          artist: typeof sync.artist === "string" ? sync.artist : null,
          isPlaying: sync.isPlaying,
          currentTime: sync.currentTime,
          timestamp: sync.timestamp,
        };
        // Respect user-initiated pause: if user explicitly paused, don't auto-play from sync
        // But if remote user explicitly paused (sync.isPlaying === false), we must pause locally
        const shouldPlay = sync.isPlaying && !userPausedRef.current;
        setChatMusicPlaying(shouldPlay);
        setChatMusicTime(currentTime);

        const audio = chatMusicAudioRef.current;
        if (!audio || !audioUrl) {
          audio?.pause();
          return;
        }
        pendingChatMusicSyncRef.current = nextSync;
        if (audio.src !== audioUrl) {
          audio.src = audioUrl;
          audio.load();
          setChatMusicDuration(0);
        }
        // If sync indicates pause (isPlaying === false), always pause locally - this handles
        // remote pause from the other user. If sync indicates play but user paused locally,
        // respect user's pause and keep audio paused.
        if (sync.isPlaying) {
          if (!userPausedRef.current) {
            syncPendingChatMusic();
          } else if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
            // User explicitly paused locally, keep audio paused
            audio.pause();
          }
        } else {
          // Remote user paused - immediately pause local audio
          audio.pause();
        }
      })
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("[Chat] music sync channel status:", status, chatMusicRoomId);
        }
      });

    return () => {
      if (chatMusicChannelRef.current === channel) {
        chatMusicChannelRef.current = null;
      }
      pendingChatMusicSyncRef.current = null;
      audio?.pause();
      setChatMusicPlaying(false);
      setSelectedChatTrack(null);
      setChatMusicTime(0);
      setChatMusicDuration(0);
      setShowSongLibrary(false);
      const { track } = chatMusicStateRef.current;
      const removeChannel = () => {
        void supabase.removeChannel(channel);
      };
      if (track && audio) {
        void channel
          .send({
            type: "broadcast",
            event: "chat_music_sync",
            payload: {
              audio_url: track.audio_url,
              title: track.title,
              artist: track.artist,
              isPlaying: false,
              currentTime: audio.currentTime,
              timestamp: Date.now(),
            } satisfies ChatMusicSyncPayload,
          })
          .then(removeChannel)
          .catch((error: unknown) => {
            console.warn("[Chat] couldn't broadcast music stop on room exit:", error);
            removeChannel();
          });
      } else {
        removeChannel();
      }
    };
  }, [bottomTab, chatMusicRoomId, isOpen, syncPendingChatMusic]);

  // ── Fun ───────────────────────────────────────────────────────────────────
  const [smokeParticles, setSmokeParticles] = useState<
    { id: number; x: number; y: number }[]
  >([]);
  const [emojiBlast, setEmojiBlast] = useState<{
    id: number;
    emoji: string;
  } | null>(null);
  const [showEmojiGrid, setShowEmojiGrid] = useState(false);
  const [showInputEmoji, setShowInputEmoji] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const smokeIdRef = useRef(0);
  const blastIdRef = useRef(0);

  // ── Profile ───────────────────────────────────────────────────────────────
  const [myProfile, setMyProfile] = useState<Profile | null>(null);
  const [editBio, setEditBio] = useState("");
  const [editSchool, setEditSchool] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // ── Alerts ────────────────────────────────────────────────────────────────
  const [alerts, setAlerts] = useState<
    { id: string; text: string; time: string; read: boolean }[]
  >([]);

  // ── Stories ───────────────────────────────────────────────────────────────
  const [stories, setStories] = useState<Story[]>([]);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [loadingStories, setLoadingStories] = useState(false);
  const [showStoryEditor, setShowStoryEditor] = useState(false);
  const [storyFile, setStoryFile] = useState<File | null>(null);
  const [storyFiles, setStoryFiles] = useState<File[]>([]);
  const [storyPreviews, setStoryPreviews] = useState<string[]>([]);
  const [storyPreviewUrl, setStoryPreviewUrl] = useState("");
  const [storyCaption, setStoryCaption] = useState("");
  const [storyEmoji, setStoryEmoji] = useState("");
  const [storyMood, setStoryMood] = useState("");
  const [storyIsHelp, setStoryIsHelp] = useState(false);
  const [storyUploadProgress, setStoryUploadProgress] = useState(0);
  const [uploadingStory, setUploadingStory] = useState(false);
  const [viewingStory, setViewingStory] = useState<Story | null>(null);
  const [viewerGroupIdx, setViewerGroupIdx] = useState(0);
  const [viewerStoryIdx, setViewerStoryIdx] = useState(0);
  const [storyViewerOpen, setStoryViewerOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<Story | null>(null);
  const [deletingStory, setDeletingStory] = useState(false);
  const storyInputRef = useRef<HTMLInputElement>(null);
  const storyAudioRef = useRef<HTMLAudioElement | null>(null);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);
  const storyTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const storyDeadlineRef = useRef<number | null>(null);
  const storyElapsedRef = useRef(0);
  const [storyElapsed, setStoryElapsed] = useState(0);
  const [storyPaused, setStoryPaused] = useState(false);
  const storyViewedRef = useRef<Set<string>>(new Set());
  const [selectedMusic, setSelectedMusic] = useState<File | null>(null);
  const [selectedMusicName, setSelectedMusicName] = useState<string>("");
  const musicInputRef = useRef<HTMLInputElement>(null);
  const [muteStoryVideo, setMuteStoryVideo] = useState(false);
  const [viewerEditing, setViewerEditing] = useState(false);
  const [viewerEditCaption, setViewerEditCaption] = useState("");
  const [viewerEditMood, setViewerEditMood] = useState("");
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);

  // Blob previews are short-lived browser resources. The effect cleanup runs
  // both when a preview is replaced and when ChatSystem unmounts.
  useEffect(() => {
    return () => {
      revokeObjectUrl(pendingFilePreview);
      storyPreviews.forEach(revokeObjectUrl);
      if (!storyPreviews.includes(storyPreviewUrl)) revokeObjectUrl(storyPreviewUrl);
    };
  }, [pendingFilePreview, storyPreviews, storyPreviewUrl]);

  const clearStoryPreviews = () => {
    const urls = new Set(storyPreviews);
    if (storyPreviewUrl) urls.add(storyPreviewUrl);
    urls.forEach(revokeObjectUrl);
    setStoryPreviews([]);
    setStoryPreviewUrl("");
    setStoryFiles([]);
    setStoryFile(null);
  };

  // ── Advanced features state ────────────────────────────────────────────────
  const [panicMode, setPanicMode] = useState(false);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showCallMenu, setShowCallMenu] = useState(false);
  const [msgReactions, setMsgReactions] = useState<
    Record<string, Record<string, string[]>>
  >({});

  // ── Message interactions (long-press menu, double-tap picker, editing) ────
  const [chatMsgAction, setChatMsgAction] = useState<{
    message: Message;
    x: number;
    y: number;
  } | null>(null);
  const [chatReactionPicker, setChatReactionPicker] = useState<{
    message: Message;
    x: number;
    y: number;
  } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{
    id: string;
    draft: string;
  } | null>(null);

  // ── Refs ──────────────────────────────────────────────────────────────────
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesPaneRef = useRef<HTMLDivElement>(null);
  const messageLoadInFlightRef = useRef(false);
  const olderLoadInFlightRef = useRef(false);
  const oldestMessageCursorRef = useRef<string | null>(null);
  const lastMessageLoadAtRef = useRef(0);
  const conversationKeyRef = useRef("");
  const messagesRef = useRef<Message[]>([]);
  const messageReactionRowsRef = useRef<Map<string, MessageReactionRow>>(
    new Map(),
  );
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevMsgCount = useRef(0);
  const autoScrollRafRef = useRef<number>(0);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panicClickRef = useRef<{
    count: number;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ count: 0, timer: null });
  const pendingFileRef = useRef<File | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const T = THEME_CFG[theme];
  // 3-dot row menu is portal-rendered, so it carries its own readable label
  // colours for light (dairy/comic) and dark (whatsapp/maroon) themes.
  const chatMenuIsLight = theme === "dairy-notebook" || theme === "comic";
  const chatMenuTextCls = chatMenuIsLight ? "text-stone-800" : "text-white";
  const chatMenuItemCls = `flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] font-bold leading-tight transition-colors ${
    chatMenuIsLight
      ? "text-stone-800 hover:bg-stone-900/[0.07] active:bg-stone-900/[0.12]"
      : "text-white/90 hover:bg-white/10 active:bg-white/20"
  }`;
  const chatMenuDangerCls = `flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] font-bold leading-tight transition-colors ${
    chatMenuIsLight
      ? "text-[#B91C1C] hover:bg-red-500/10 active:bg-red-500/15"
      : "text-red-300 hover:bg-red-500/15 active:bg-red-500/25"
  }`;
  const chatMenuDividerCls = `my-1 h-px w-full ${
    chatMenuIsLight ? "bg-stone-900/10" : "bg-white/10"
  }`;
  // Opaque panel background for sub-views (Friends/Chat list, Menu, Settings, Archive).
  // Never transparent — always a solid theme color so nothing bleeds through.
  const panelBg =
    theme === "dairy-notebook"
      ? "bg-[#fbf0d9]"
      : theme === "whatsapp"
      ? "bg-[#075E54]"
      : theme === "maroon"
      ? "bg-[#050505]"
      : "bg-sky-100";
  const { playSwoosh } = useSoundEffects();
  const isActiveHidden = useActiveHide();

  // ── Persist ───────────────────────────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem("cx_theme", theme);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem("cx_active_status", String(activeStatus));
  }, [activeStatus]);
  useEffect(() => {
    localStorage.setItem("cx_sound", String(soundEnabled));
  }, [soundEnabled]);
  useEffect(() => {
    localStorage.setItem("cx_muted", JSON.stringify([...mutedChats]));
  }, [mutedChats]);
  useEffect(() => {
    localStorage.setItem("cx_archived", JSON.stringify([...archivedChats]));
  }, [archivedChats]);
  useEffect(() => {
    localStorage.setItem("cx_deleted_chats", JSON.stringify(deletedChats));
  }, [deletedChats]);
  // The 3-dot popup and the swipe tray are the same action surface — never both.
  useEffect(() => {
    if (openSwipeId) setMsgMenuId(null);
  }, [openSwipeId]);

  // ── Love Protect: sync partner ref + load from DB on mount ────────────────
  useEffect(() => {
    loveProtectPartnerRef.current = loveProtectPartnerId;
  }, [loveProtectPartnerId]);

  useEffect(() => {
    if (!userId) return;
    supabase
      .from("love_protect_links")
      .select("partner_id, is_active")
      .eq("user_id", userId)
      .eq("is_active", true)
      .maybeSingle()
      .then(async ({ data }) => {
        const row = data as { partner_id: string; is_active: boolean } | null;
        if (row?.partner_id) {
          setLoveProtectPartnerId(row.partner_id);
          setLoveProtectInput(row.partner_id);
          setLoveProtectEnabled(true);
          localStorage.setItem("cx_love_protect", "true");
          // Also fetch partner's display name
          const { data: prof } = await supabase
            .from("profiles")
            .select("full_name, username")
            .eq("id", row.partner_id)
            .maybeSingle();
          if (prof) {
            const name = prof.full_name || prof.username || "";
            setLpSelectedName(name);
            setLpSearchQuery(name);
          }
        }
      });
  }, [userId]);

  // ── Auto-scroll ───────────────────────────────────────────────────────────
  // Only trigger when the message COUNT grows (new message), not on seen_at /
  // reaction / content updates — those patch existing rows and must NOT cause
  // a forced-reflow scroll on every update.
  const messageCount = messages.length;
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    const countIncreased = messageCount > prevMsgCount.current;
    if (countIncreased) {
      const last = messages[messages.length - 1];
      if (last?.sender_id !== userId && soundEnabled) playSound("receive");
      // requestAnimationFrame defers the DOM read/write out of the React paint
      // cycle, preventing a Forced Reflow that heats up the GPU on mobile.
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        autoScrollRafRef.current = 0;
      });
    }
    prevMsgCount.current = messageCount;
    return () => cancelAnimationFrame(autoScrollRafRef.current);
  }, [messageCount, lastMessageId, userId, soundEnabled]);

  // ── Fetch my profile ──────────────────────────────────────────────────────
  const fetchMyProfile = useCallback(async () => {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name, username, avatar_url, bio, school, location")
      .eq("id", userId)
      .single();
    if (data) {
      setMyProfile(data as Profile);
      setEditBio(data.bio || "");
      setEditSchool(data.school || "");
      setEditLocation(data.location || "");
    }
  }, [userId]);

  // ── Fetch friendships ─────────────────────────────────────────────────────
  const fetchFriendships = useCallback(async () => {
    const { data } = await supabase
      .from("friendships")
      .select("id, sender_id, receiver_id, status")
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .limit(500);
    if (!data) return;
    const map = new Map<string, FriendshipInfo>();
    for (const row of data) {
      const otherId =
        row.sender_id === userId ? row.receiver_id : row.sender_id;
      map.set(otherId, {
        id: row.id,
        status: row.status,
        direction: row.sender_id === userId ? "sent" : "received",
      });
    }
    setFriendshipMap(map);
  }, [userId]);

  // ── Chat preferences (mute / hidden / cleared) ────────────────────────────
  // These live in `chat_preferences` so they survive reinstalls and follow the
  // user across devices. localStorage stays a cache so the UI is instant.
  const fetchChatPreferences = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from("chat_preferences")
      .select("contact_id, is_muted, is_hidden, cleared_at")
      .eq("user_id", userId)
      .limit(1000);
    if (error) {
      // Table not migrated yet — keep the local cache working.
      chatPrefsAvailableRef.current = false;
      return;
    }
    chatPrefsAvailableRef.current = true;
    const nextMuted = new Set<string>();
    const nextHidden = new Set<string>();
    const nextCleared: Record<string, string> = {};
    for (const row of (data || []) as {
      contact_id: string;
      is_muted: boolean | null;
      is_hidden: boolean | null;
      cleared_at: string | null;
    }[]) {
      if (!row.contact_id) continue;
      if (row.is_muted) nextMuted.add(row.contact_id);
      if (row.is_hidden) nextHidden.add(row.contact_id);
      if (row.cleared_at) nextCleared[row.contact_id] = row.cleared_at;
    }
    // Server rows are the source of truth, so a mute/hide removed on another
    // device disappears here too.
    setMutedChats(nextMuted);
    setArchivedChats(nextHidden);
    setDeletedChats(nextCleared);
  }, [userId]);

  // ── Fetch pending requests ────────────────────────────────────────────────
  const fetchPendingRequests = useCallback(async () => {
    const { data } = await supabase
      .from("friendships")
      .select("id, sender_id, created_at")
      .eq("receiver_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(100);
    if (!data || data.length === 0) {
      setPendingRequests([]);
      setPendingCount(0);
      return;
    }
    const senderIds = data.map((r) => r.sender_id);
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, username, avatar_url")
      .in("id", senderIds)
      .limit(100);
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
    const reqs: FriendRequest[] = data.map((r) => ({
      id: r.id,
      sender_id: r.sender_id,
      created_at: r.created_at,
      profile: profileMap.get(r.sender_id) || {
        id: r.sender_id,
        full_name: "Unknown",
        username: "",
        avatar_url: "",
      },
    }));
    setPendingRequests(reqs);
    setPendingCount(reqs.length);
    if (reqs.length > 0) {
      setAlerts((prev) => {
        const newAlerts = reqs
          .filter((r) => !prev.find((a) => a.id === `req-${r.id}`))
          .map((r) => ({
            id: `req-${r.id}`,
            text: `${r.profile.full_name} sent you a friend request`,
            time: new Date(r.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
            read: false,
          }));
        return [...newAlerts, ...prev].slice(0, 50);
      });
    }
  }, [userId]);

  // ── Fetch contacts ────────────────────────────────────────────────────────
  const fetchContacts = useCallback(async (force = false) => {
    const now = Date.now();
    // A forced refresh skips the debounce so block/unfriend/delete changes land
    // immediately instead of waiting for the next poll tick.
    if (!force && now - lastContactsFetchAtRef.current < 1200) return;
    if (contactsFetchInFlightRef.current) return;
    lastContactsFetchAtRef.current = now;
    contactsFetchInFlightRef.current = true;
    setLoadingContacts(true);
    try {
      // 1. Friends list
      const { data: friendRows } = await supabase
        .from("friendships")
        .select("sender_id, receiver_id")
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .eq("status", "accepted")
        .limit(500);
      const friendIds = (friendRows || []).map((r) =>
        r.sender_id === userId ? r.receiver_id : r.sender_id,
      );
      const friendIdSet = new Set(friendIds);

      // 2. Block lists (both directions — hide blockers and blocked)
      const { data: blockRows } = await supabase
        .from("user_blocks")
        .select("blocker_id, blocked_id")
        .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
        .limit(500);
      const blockedSet = new Set<string>();
      for (const b of blockRows || []) {
        if (b.blocker_id === userId) blockedSet.add(b.blocked_id);
        if (b.blocked_id === userId) blockedSet.add(b.blocker_id);
      }
      blockedUserIdsRef.current = blockedSet;
      // Only push a new state object when the membership actually changed,
      // otherwise React will see a brand new Set and re-render everything.
      setBlockedUserIds((prev) => {
        if (prev.size === blockedSet.size) {
          let same = true;
          for (const id of blockedSet) {
            if (!prev.has(id)) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return blockedSet;
      });

      // 3. Every message conversation (last message per partner)
      const { data: msgs } = await supabase
        .from("messages")
        .select("sender_id, receiver_id, content, media_type, created_at")
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(500);

      const contactMap = new Map<
        string,
        {
          last_message: string;
          last_message_at: string;
          last_media_type?: string;
        }
      >();
      const partnerIds = new Set<string>();
      for (const msg of msgs || []) {
        const otherId =
          msg.sender_id === userId ? msg.receiver_id : msg.sender_id;
        if (!otherId || blockedSet.has(otherId)) continue;
        partnerIds.add(otherId);
        if (!contactMap.has(otherId)) {
          contactMap.set(otherId, {
            last_message: msg.content || "",
            last_message_at: msg.created_at,
            last_media_type: msg.media_type,
          });
        }
      }

      // 4. Per-sender unread count
      const { data: unreadRows } = await supabase
        .from("messages")
        .select("sender_id")
        .eq("receiver_id", userId)
        .is("seen_at", null)
        .limit(500);
      const unreadMap = new Map<string, number>();
      for (const row of unreadRows || []) {
        if (blockedSet.has(row.sender_id)) continue;
        unreadMap.set(row.sender_id, (unreadMap.get(row.sender_id) || 0) + 1);
      }

      // 5. Resolve every profile we need (friends + chat partners)
      const allIds = new Set<string>([...friendIds, ...partnerIds]);
      [...allIds].forEach((id) => {
        if (blockedSet.has(id)) allIds.delete(id);
      });
      let profiles: any[] = [];
      if (allIds.size > 0) {
        const { data } = await supabase
          .from("profiles")
          .select("id, full_name, username, avatar_url, last_seen, is_private_mode")
          .in("id", [...allIds]);
        profiles = data || [];
      }

      const privateNonFriends = profiles.filter(
        (profile) => profile.is_private_mode === true && !friendIdSet.has(profile.id),
      );
      const privateAccessResults = await Promise.all(
        privateNonFriends.map(async (profile) => ({
          id: profile.id,
          allowed: await canViewPrivateProfile(profile.id),
        })),
      );
      const privateAllowedIds = new Set(
        privateAccessResults
          .filter((result) => result.allowed)
          .map((result) => result.id),
      );

      const friendsResult: ChatContact[] = [];
      const requestsResult: ChatContact[] = [];
      for (const p of profiles) {
        if (blockedSet.has(p.id)) continue;
        if (
          p.is_private_mode === true &&
          !friendIdSet.has(p.id) &&
          !privateAllowedIds.has(p.id)
        ) {
          continue;
        }
        const c: ChatContact = {
          id: p.id,
          full_name: p.full_name || p.username || "Unknown",
          username: p.username || "",
          avatar_url: p.avatar_url || "",
          is_private_mode: p.is_private_mode === true,
          ...(contactMap.get(p.id) || {}),
          unread_count: unreadMap.get(p.id) || 0,
        };
        if (friendIdSet.has(p.id)) {
          friendsResult.push(c);
        } else if (partnerIds.has(p.id)) {
          // Non-friend you've exchanged messages with → message request
          requestsResult.push(c);
        }
      }
      const byRecency = (a: ChatContact, b: ChatContact) =>
        (b.last_message_at || "") > (a.last_message_at || "") ? 1 : -1;
      friendsResult.sort(byRecency);
      requestsResult.sort(byRecency);
      setContacts(friendsResult);
      setMessageRequests(requestsResult);
    } finally {
      setLoadingContacts(false);
      contactsFetchInFlightRef.current = false;
    }
  }, [userId]);

  const scheduleContactsRefresh = useCallback(() => {
    if (contactsRefreshTimerRef.current) clearTimeout(contactsRefreshTimerRef.current);
    contactsRefreshTimerRef.current = setTimeout(() => {
      contactsRefreshTimerRef.current = null;
      void fetchContacts();
    }, 250);
  }, [fetchContacts]);

  useEffect(() => () => {
    if (contactsRefreshTimerRef.current) clearTimeout(contactsRefreshTimerRef.current);
  }, []);

  // ── Fetch stories ─────────────────────────────────────────────────────────
  const fetchStories = useCallback(async () => {
    setLoadingStories(true);
    try {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("stories")
        .select(
          "id, user_id, image_url, caption, emoji, mood, media_type, is_help_request, music_url, created_at, profiles(id, full_name, username, avatar_url)",
        )
        .gte("created_at", cutoff)
        .order("created_at", { ascending: true })
        .limit(100);
      if (data) {
        const blocked = blockedUserIdsRef.current;
        const mapped: Story[] = data
          .map((s: any) => ({
            ...s,
            profile: Array.isArray(s.profiles) ? s.profiles[0] : s.profiles,
          }))
          .filter((s: Story) => !blocked.has(s.user_id));
        setStories(mapped);
        // Build groups keyed by user_id
        const map = new Map<string, StoryGroup>();
        for (const s of mapped) {
          if (!map.has(s.user_id)) {
            map.set(s.user_id, {
              user_id: s.user_id,
              profile: s.profile as Profile,
              stories: [],
            });
          }
          map.get(s.user_id)!.stories.push(s);
        }
        setStoryGroups(Array.from(map.values()));
      }
    } catch (_) {
      setStories([]);
      setStoryGroups([]);
    } finally {
      setLoadingStories(false);
    }
  }, []);

  // ── Upload stories (batch multi-file) ────────────────────────────────────
  const uploadStory = async () => {
    const filesToUpload =
      storyFiles.length > 0 ? storyFiles : storyFile ? [storyFile] : [];
    if (filesToUpload.length === 0) return;
    setUploadingStory(true);
    setStoryUploadProgress(0);

    // ── Upload background music first (if selected) ──────────────────────────
    let musicPublicUrl: string | null = null;
    if (selectedMusic) {
      try {
        const mExt = selectedMusic.name.split(".").pop() || "mp3";
        const mName = `stories/music-${userId}-${Date.now()}.${mExt}`;
        const { error: mErr } = await supabase.storage
          .from("avatars")
          .upload(mName, selectedMusic, { upsert: true });
        if (!mErr) {
          const { data: mUrl } = supabase.storage
            .from("avatars")
            .getPublicUrl(mName);
          musicPublicUrl = mUrl.publicUrl;
        }
      } catch (_) {}
    }

    let done = 0;
    for (const file of filesToUpload) {
      try {
        const ext = file.name.split(".").pop() || "jpg";
        const fileName = `stories/${userId}-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("stories")
          .upload(fileName, file, { upsert: true });
        if (upErr) throw upErr;
        const { error: dbErr } = await supabase.from("stories").insert({
          user_id: userId,
          image_url: fileName,
          caption: storyCaption || null,
          emoji: storyEmoji || null,
          mood: storyMood || null,
          is_help_request: storyIsHelp || null,
          media_type: file.type.startsWith("audio/")
            ? "voice"
            : file.type.startsWith("video/")
              ? "video"
              : "image",
          music_url: musicPublicUrl || null,
        });
        if (dbErr) {
          console.error("[ChatSystem upload] DB insert failed:", dbErr.message);
          toast.error("Story save failed: " + dbErr.message);
          setUploadingStory(false);
          return;
        }
      } catch (e: any) {
        const msg = e?.message || "";
        if (msg.includes("does not exist") || msg.includes("relation")) {
          toast.error(
            "Stories table missing. Run the stories SQL setup first.",
          );
        } else if (msg.includes("storage") || msg.includes("bucket")) {
          toast.error(
            "Storage bucket error. Check Supabase storage permissions.",
          );
        } else if (msg.includes("row-level") || msg.includes("policy")) {
          toast.error("Permission denied. Check Supabase RLS policies.");
        } else {
          console.warn("[uploadStory]", msg);
        }
      }
      done++;
      setStoryUploadProgress(Math.round((done / filesToUpload.length) * 100));
    }
    toast.success(
      filesToUpload.length > 1
        ? `${filesToUpload.length} stories posted! 🌟`
        : "Story posted! 🌹",
    );
    setShowStoryEditor(false);
    setStoryFile(null);
    setStoryFiles([]);
    setStoryPreviews([]);
    setStoryPreviewUrl("");
    setStoryCaption("");
    setStoryEmoji("");
    setStoryMood("");
    setStoryIsHelp(false);
    setStoryUploadProgress(0);
    setSelectedMusic(null);
    setSelectedMusicName("");
    setMuteStoryVideo(false);
    fetchStories();
    setUploadingStory(false);
  };

  // ── Delete story ───────────────────────────────────────────────────────────
  const deleteStory = async (story: Story) => {
    setDeletingStory(true);
    try {
      const { error } = await supabase
        .from("stories")
        .delete()
        .eq("id", story.id)
        .eq("user_id", userId);
      if (error) throw error;
      setStories((prev) => prev.filter((s) => s.id !== story.id));
      setViewingStory(null);
      toast.success("Story deleted ✓");
    } catch (e: any) {
      toast.error("Could not delete story: " + (e?.message || "Unknown error"));
    } finally {
      setDeletingStory(false);
    }
  };

  // ── Delete story from viewer ───────────────────────────────────────────────
  const deleteViewerStory = async () => {
    const group = storyGroups[viewerGroupIdx];
    const story = group?.stories[viewerStoryIdx];
    if (!story) return;
    const { error } = await supabase
      .from("stories")
      .delete()
      .eq("id", story.id)
      .eq("user_id", userId);
    if (error) {
      toast.error("Could not delete story");
      return;
    }
    toast.success("Story deleted ✓");
    // Rebuild storyGroups without this story
    const newGroups = storyGroups
      .map((g, gi) =>
        gi === viewerGroupIdx
          ? {
              ...g,
              stories: g.stories.filter((_, si) => si !== viewerStoryIdx),
            }
          : g,
      )
      .filter((g) => g.stories.length > 0);
    setStoryGroups(newGroups);
    if (newGroups.length === 0) {
      setStoryViewerOpen(false);
      setViewingStory(null);
      return;
    }
    const newGroupIdx = Math.min(viewerGroupIdx, newGroups.length - 1);
    const newStoryIdx = Math.min(
      viewerStoryIdx,
      newGroups[newGroupIdx].stories.length - 1,
    );
    setViewerGroupIdx(newGroupIdx);
    setViewerStoryIdx(newStoryIdx);
    setStoryElapsed(0);
  };

  // ── Save caption/mood edit from viewer ────────────────────────────────────
  const saveViewerEdit = async () => {
    const group = storyGroups[viewerGroupIdx];
    const story = group?.stories[viewerStoryIdx];
    if (!story) return;
    const { error } = await supabase
      .from("stories")
      .update({ caption: viewerEditCaption, mood: viewerEditMood || null })
      .eq("id", story.id)
      .eq("user_id", userId);
    if (error) {
      toast.error("Could not save changes");
      return;
    }
    // Update local state
    const newGroups = storyGroups.map((g, gi) =>
      gi === viewerGroupIdx
        ? {
            ...g,
            stories: g.stories.map((s, si) =>
              si === viewerStoryIdx
                ? {
                    ...s,
                    caption: viewerEditCaption,
                    mood: viewerEditMood || null,
                  }
                : s,
            ),
          }
        : g,
    );
    setStoryGroups(newGroups);
    setViewerEditing(false);
    toast.success("Story updated ✨");
  };

  // ── Update story (caption + emoji only) ───────────────────────────────────
  const updateStory = async () => {
    if (!editingStory) return;
    setUploadingStory(true);
    try {
      const { error } = await supabase
        .from("stories")
        .update({ caption: storyCaption, emoji: storyEmoji })
        .eq("id", editingStory.id)
        .eq("user_id", userId);
      if (error) throw error;
      setStories((prev) =>
        prev.map((s) =>
          s.id === editingStory.id
            ? { ...s, caption: storyCaption, emoji: storyEmoji }
            : s,
        ),
      );
      toast.success("Story updated ✨");
      setShowStoryEditor(false);
      setEditingStory(null);
      setStoryCaption("");
      setStoryEmoji("");
      clearStoryPreviews();
      setStoryFile(null);
    } catch (e: any) {
      toast.error("Update failed: " + (e?.message || "Unknown error"));
    } finally {
      setUploadingStory(false);
    }
  };

  // ── Bootstrap ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    fetchFriendships();
    fetchPendingRequests();
    fetchContacts();
    void fetchChatPreferences();
    fetchMyProfile();
    fetchStories();
  }, [
    isOpen,
    fetchFriendships,
    fetchPendingRequests,
    fetchContacts,
    fetchChatPreferences,
    fetchMyProfile,
    fetchStories,
  ]);

  // ── External "Open chat with this user" trigger (from UserProfileModal) ──
  // Bind once per session — read latest state via refs to avoid re-binding
  // (and re-rendering) on every contacts/blocks change, which was causing
  // the contact list to flicker.
  const contactsRef = useRef<ChatContact[]>([]);
  const messageRequestsRef = useRef<ChatContact[]>([]);
  // mutedChatsRef: stable ref so the alerts channel doesn't teardown on every
  // contacts-fetch (removing contacts/mutedChats from the dep array below)
  const mutedChatsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);
  useEffect(() => {
    messageRequestsRef.current = messageRequests;
  }, [messageRequests]);
  useEffect(() => {
    mutedChatsRef.current = mutedChats;
  }, [mutedChats]);

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (
        e as CustomEvent<{
          userId: string;
          full_name?: string;
          avatar_url?: string;
        }>
      ).detail;
      if (!detail?.userId || detail.userId === userId) return;

      // Refresh contacts so block list / requests are current
      await fetchContacts();

      const existing =
        contactsRef.current.find((c) => c.id === detail.userId) ||
        messageRequestsRef.current.find((c) => c.id === detail.userId);
      let target = existing;
      if (!target) {
        const { data: profile, error } = await supabase
          .from("profiles")
          .select("id, full_name, username, avatar_url, is_private_mode")
          .eq("id", detail.userId)
          .maybeSingle();
        if (error || !profile) {
          toast.error("This conversation is unavailable.");
          return;
        }
        target = {
          id: profile.id,
          full_name: profile.full_name || profile.username || detail.full_name || "User",
          username: profile.username || "",
          avatar_url: profile.avatar_url || detail.avatar_url || "",
          is_private_mode: profile.is_private_mode === true,
          unread_count: 0,
        };
      }
      await handleSelectContact(target);
    };
    window.addEventListener("flicks:open-chat", handler as EventListener);
    onReady?.();
    return () =>
      window.removeEventListener("flicks:open-chat", handler as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, fetchContacts, onReady]);

  // ── Story viewer: 15s countdown timer ────────────────────────────────────
  useEffect(() => {
    storyElapsedRef.current = storyElapsed;
  }, [storyElapsed]);

  useEffect(() => {
    if (!storyViewerOpen || storyPaused || storyGroups.length === 0) return;
    const startedAt = Date.now() - storyElapsedRef.current * 1000;
    const deadline = startedAt + 15_000;
    storyDeadlineRef.current = deadline;
    let advanced = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const stopTimer = () => {
      if (intervalId !== null) clearInterval(intervalId);
      intervalId = null;
      storyTimerRef.current = null;
    };
    const tick = () => {
      if (document.hidden) {
        stopTimer();
        return;
      }
      const now = Date.now();
      if (now >= deadline) {
        if (advanced) return;
        advanced = true;
        stopTimer();
        storyDeadlineRef.current = null;
        const group = storyGroups[viewerGroupIdx];
        const totalInGroup = group?.stories.length ?? 0;
        if (viewerStoryIdx + 1 < totalInGroup) {
          setViewerStoryIdx(viewerStoryIdx + 1);
        } else if (viewerGroupIdx + 1 < storyGroups.length) {
          setViewerGroupIdx(viewerGroupIdx + 1);
          setViewerStoryIdx(0);
        } else {
          setStoryViewerOpen(false);
          setViewingStory(null);
        }
        return;
      }
      setStoryElapsed(Math.min(15, Math.max(0, (now - startedAt) / 1000)));
    };
    const startTimer = (resuming = false) => {
      if (intervalId !== null || document.hidden) return;
      intervalId = window.setInterval(tick, 1000);
      storyTimerRef.current = intervalId;
      if (resuming) tick();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) stopTimer();
      else startTimer(true);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    startTimer();
    tick();
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      stopTimer();
    };
  }, [
    storyViewerOpen,
    storyPaused,
    viewerGroupIdx,
    viewerStoryIdx,
    storyGroups,
  ]);

  // ── Story viewer: reset elapsed on story change ───────────────────────────
  useEffect(() => {
    storyElapsedRef.current = 0;
    setStoryElapsed(0);
  }, [viewerGroupIdx, viewerStoryIdx]);

  // ── Story viewer: music autoplay (with full cleanup) ─────────────────────
  useEffect(() => {
    const stopAudio = () => {
      if (storyAudioRef.current) {
        storyAudioRef.current.pause();
        storyAudioRef.current.src = "";
        storyAudioRef.current.load();
        storyAudioRef.current = null;
      }
    };
    if (!storyViewerOpen) {
      stopAudio();
      return;
    }
    const group = storyGroups[viewerGroupIdx];
    const story = group?.stories[viewerStoryIdx];
    stopAudio();
    if (story?.music_url) {
      const audio = new Audio(story.music_url);
      audio.volume = 0.4;
      audio.loop = true;
      audio.play().catch(() => {});
      storyAudioRef.current = audio;
    }
    return stopAudio;
  }, [storyViewerOpen, viewerGroupIdx, viewerStoryIdx, storyGroups]);

  // Story media must stop when the app is backgrounded or the viewer closes.
  useEffect(() => {
    const stopVideo = () => {
      storyVideoRef.current?.pause();
      if (storyVideoRef.current) storyVideoRef.current.currentTime = 0;
    };
    const handleVisibility = () => {
      if (document.hidden) {
        stopVideo();
        storyAudioRef.current?.pause();
      } else if (storyViewerOpen && !storyPaused) {
        storyVideoRef.current?.play().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    if (!storyViewerOpen) {
      stopVideo();
      storyAudioRef.current?.pause();
    }
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [storyViewerOpen, storyPaused]);

  // ── Story viewer: view tracking ───────────────────────────────────────────
  useEffect(() => {
    if (!storyViewerOpen) return;
    const group = storyGroups[viewerGroupIdx];
    const story = group?.stories[viewerStoryIdx];
    if (!story || storyViewedRef.current.has(story.id)) return;
    storyViewedRef.current.add(story.id);
    supabase
      .from("story_views")
      .insert({ story_id: story.id, viewer_id: userId })
      .then(() => {});
  }, [storyViewerOpen, viewerGroupIdx, viewerStoryIdx, storyGroups, userId]);

  // ── Presence: track who's actually online ─────────────────────────────────
  useEffect(() => {
    if (!isOpen || !userId) return;
    const cleanup = subscribeWhileVisible(() => {
      const ch = supabase.channel("cx-presence", {
        config: { presence: { key: userId } },
      });
      ch.on("presence", { event: "sync" }, () => {
        const state = ch.presenceState<{ user_id: string }>();
        const ids = new Set<string>();
        Object.values(state)
          .flat()
          .forEach((p: any) => {
            if (p.user_id) ids.add(p.user_id);
          });
        setOnlineUsers(ids);
      }).subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (activeStatus && !isActiveHidden) {
            void ch.track({ user_id: userId });
          }
          return;
        }
        // Gracefully handle realtime channel errors inside the Android WebView
        // so CHANNEL_ERROR / TIMED_OUT / CLOSED don't spam the console or break
        // feed/video state. Supabase's Phoenix client retries automatically;
        // we only log once and keep the channel alive.
        if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          console.warn("[Presence] Realtime channel status:", status);
          return;
        }
      });
      presenceChannelRef.current = ch;
      return ch;
    }, { onVisible: () => setOnlineUsers(new Set()) });
    return () => {
      cleanup();
      presenceChannelRef.current = null;
    };
  }, [isOpen, userId, activeStatus, isActiveHidden]);

  // ── When activeStatus toggles, update presence tracking ───────────────────
  useEffect(() => {
    const ch = presenceChannelRef.current;
    if (!ch) return;
    if (activeStatus && !isActiveHidden) {
      ch.track({ user_id: userId });
    } else {
      ch.untrack();
    }
  }, [activeStatus, userId, isActiveHidden]);

  // ── Realtime: friendships ─────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const cleanup = subscribeWhileVisible(() =>
      supabase
        .channel(`friendships-rt-${userId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "friendships", filter: `receiver_id=eq.${userId}` },
          (p) => {
            const row = p.new as any;
            if (row.receiver_id === userId || row.sender_id === userId) {
              fetchFriendships();
              if (row.receiver_id === userId && row.status === "pending")
                fetchPendingRequests();
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "friendships", filter: `receiver_id=eq.${userId}` },
          (p) => {
            const row = p.new as any;
            if (row.receiver_id === userId || row.sender_id === userId) {
              fetchFriendships();
              fetchPendingRequests();
              if (row.status === "accepted") fetchContacts();
            }
          },
        )
        .subscribe(),
      { onVisible: () => {
        void fetchFriendships();
        void fetchPendingRequests();
        void fetchContacts();
        void fetchChatPreferences();
      } },
    );
    return () => {
      cleanup();
    };
  }, [
    isOpen,
    userId,
    fetchFriendships,
    fetchPendingRequests,
    fetchContacts,
    fetchChatPreferences,
  ]);

  // ── Realtime: new messages → alert ────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const cleanup = subscribeWhileVisible(() =>
      supabase
        .channel(`alerts-rt-${userId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${userId}` },
          (p) => {
            const msg = p.new as Message;
            if (msg.receiver_id === userId) {
              const sender = contactsRef.current.find(
                (c) => c.id === msg.sender_id,
              );
              if (sender && !mutedChatsRef.current.has(msg.sender_id)) {
                setAlerts((prev) =>
                  [
                    {
                      id: `msg-${msg.id}`,
                      text: `${sender.full_name}: ${msg.content || "📎 Media"}`,
                      time: new Date().toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                      read: false,
                    },
                    ...prev,
                  ].slice(0, 50),
                );
              }
            }
          },
        )
        .subscribe(),
    );
    return () => {
      cleanup();
    };
    // contacts/mutedChats accessed via refs — channel no longer tears down on every fetch
  }, [isOpen, userId]);

  // ── Unseen message count (always-on, drives FAB badge) ────────────────────
  const fetchUnseenCount = useCallback(async () => {
    if (!userId) return;
    const { count } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("receiver_id", userId)
      .is("seen_at", null);
    setUnseenMsgCount(count ?? 0);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    fetchUnseenCount();
    return subscribeWhileVisible(() =>
      supabase
        .channel(`unseen-count-${userId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${userId}` },
          (p) => {
            const msg = p.new as any;
            if (msg.receiver_id === userId && !msg.seen_at) {
              setUnseenMsgCount((prev) => prev + 1);
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "messages", filter: `receiver_id=eq.${userId}` },
          (p) => {
            const msg = p.new as any;
            const old = p.old as any;
            if (msg.receiver_id === userId && msg.seen_at && !old?.seen_at) {
              setUnseenMsgCount((prev) => Math.max(0, prev - 1));
            }
          },
        )
        .subscribe(),
      { onVisible: () => { void fetchUnseenCount(); } },
    );
  }, [userId, fetchUnseenCount]);

  // ── Report total unread count to parent (for FAB badge) ──────────────────
  useEffect(() => {
    onUnreadCountChange?.(pendingCount + unseenMsgCount);
  }, [pendingCount, unseenMsgCount, onUnreadCountChange]);

  // ── Search debounce ───────────────────────────────────────────────────────
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    const requestSeq = ++searchRequestSeqRef.current;
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    searchDebounceRef.current = setTimeout(async () => {
      const q = searchQuery.trim();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const { data, error } = await searchVisibleProfiles(q, 20);
      if (controller.signal.aborted || requestSeq !== searchRequestSeqRef.current) return;
      if (error) {
        setSearchResults([]);
        setIsSearching(false);
        return;
      }
      setSearchResults(
        (data || []).map((p) => ({
          id: p.id,
          full_name: p.full_name || p.username || "Unknown",
          username: p.username || "",
          avatar_url: p.avatar_url || "",
          is_private_mode: p.is_private_mode === true,
        })),
      );
      setIsSearching(false);
    }, 500);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      searchAbortRef.current?.abort();
    };
  }, [searchQuery, userId]);

  // ── Load older messages without discarding the newest window ───────────────
  const loadOlderMessages = useCallback(async () => {
    if (!selectedUser || !userId || !oldestMessageCursorRef.current ||
        !hasOlderMessages || olderLoadInFlightRef.current) return;
    const myId = String(userId).trim();
    const partnerId = String(selectedUser.id || "").trim();
    const cursor = oldestMessageCursorRef.current;
    const pane = messagesPaneRef.current;
    olderLoadInFlightRef.current = true;
    setLoadingOlderMessages(true);
    const previousHeight = pane?.scrollHeight ?? 0;
    try {
      const { data, error } = await supabase
        .from("messages")
        .select("id, sender_id, receiver_id, content, media_url, media_type, created_at, seen_at, reply_to_id")
        .in("sender_id", [myId, partnerId])
        .in("receiver_id", [myId, partnerId])
        .lt("created_at", cursor)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("[Chat] load older messages error:", error.message);
        return;
      }
      const rows: Message[] = (data || []).map((m: any) => ({
        ...m,
        id: String(m.id || "").trim(),
        sender_id: String(m.sender_id || "").trim(),
        receiver_id: String(m.receiver_id || "").trim(),
        content: m.content ?? "",
      })).reverse();
      if (rows.length) {
        oldestMessageCursorRef.current = rows[0].created_at;
        setMessages((prev) => {
          const merged = new Map(prev.map((message) => [message.id, message]));
          rows.forEach((message) => merged.set(message.id, { ...merged.get(message.id), ...message }));
          return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
        });
      }
      setHasOlderMessages(rows.length === 200);
      requestAnimationFrame(() => {
        if (pane) pane.scrollTop += pane.scrollHeight - previousHeight;
      });
    } finally {
      olderLoadInFlightRef.current = false;
      setLoadingOlderMessages(false);
    }
  }, [hasOlderMessages, selectedUser, userId]);

  // ── Messages for selected chat ────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen || !selectedUser || !userId) return;
    const myId = String(userId).trim();
    const partnerId = String(selectedUser.id || "").trim();
    if (!myId || !partnerId) return;

    setIsOtherTyping(false);
    setShowChatMenu(false);
    setPanicMode(false);
    setReplyTo(null);
    setShowInputEmoji(false);

    const conversationKey = `${myId}:${partnerId}`;
    conversationKeyRef.current = conversationKey;
    oldestMessageCursorRef.current = null;
    setHasOlderMessages(false);
    // Clear stale messages immediately so old chat doesn't flash on screen
    setMessages([]);
    setMsgReactions({});
    messageReactionRowsRef.current = new Map();

    const load = async () => {
      if (messageLoadInFlightRef.current) return;
      messageLoadInFlightRef.current = true;
      setLoadingMessages(true);

      // Normalise IDs — trim whitespace to guard against subtle format differences
      // Guard: abort if either ID is missing (can happen on first mount)
      if (!myId || !partnerId) {
        setLoadingMessages(false);
        return;
      }

      // ── Primary fetch: select only columns guaranteed to exist ───────────
      // Using .in() on both columns is equivalent to
      //   (sender_id IN (me,partner) AND receiver_id IN (me,partner))
      // which matches exactly the messages between these two users.
      const { data, error } = await supabase
        .from("messages")
        .select(
          "id, sender_id, receiver_id, content, media_url, media_type, created_at, seen_at, reply_to_id",
        )
        .in("sender_id", [myId, partnerId])
        .in("receiver_id", [myId, partnerId])
        .order("created_at", { ascending: false })
        .limit(200);

      if (error) {
        console.error("[Chat] fetchMessages error:", error.message);
        setLoadingMessages(false);
        messageLoadInFlightRef.current = false;
        return;
      }

      // Normalise every row so comparisons are reliable
      const rows: Message[] = (data || []).map((m: any) => ({
        ...m,
        id: String(m.id || "").trim(),
        sender_id: String(m.sender_id || "").trim(),
        receiver_id: String(m.receiver_id || "").trim(),
        content: m.content ?? "",
      }));
      if (conversationKeyRef.current !== conversationKey) {
        setLoadingMessages(false);
        messageLoadInFlightRef.current = false;
        return;
      }

      const orderedRows = rows.reverse();
      const isInitialWindow = oldestMessageCursorRef.current === null;
      if (isInitialWindow) {
        oldestMessageCursorRef.current = orderedRows[0]?.created_at ?? null;
        setHasOlderMessages(orderedRows.length === 200);
      }
      setMessages((prev) => {
        // Visibility refreshes merge into an already paged conversation rather
        // than replacing older messages with a fresh 200-row window.
        if (conversationKeyRef.current !== conversationKey || prev.length === 0)
          return orderedRows;
        const merged = new Map(prev.map((message) => [message.id, message]));
        orderedRows.forEach((message) => merged.set(message.id, { ...merged.get(message.id), ...message }));
        return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
      setLoadingMessages(false);
      messageLoadInFlightRef.current = false;
      lastMessageLoadAtRef.current = Date.now();

      // Mark all received messages as seen
      await supabase
        .from("messages")
        .update({ seen_at: new Date().toISOString() })
        .eq("receiver_id", myId)
        .eq("sender_id", partnerId)
        .is("seen_at", null);
    };

    load().then(() => fetchMsgReactions(myId, partnerId));

    // ── Chat Realtime: messages and reactions for this conversation ──────────
    const convKey = [myId, partnerId].sort().join("-");
    const isConversationMessage = (row: Partial<Message> | undefined) => {
      if (!row) return false;
      const sid = String(row.sender_id || "").trim();
      const rid = String(row.receiver_id || "").trim();
      if (sid || rid) {
        return (sid === myId && rid === partnerId) ||
          (sid === partnerId && rid === myId);
      }
      return Boolean(row.id && messagesRef.current.some((m) => m.id === row.id));
    };

    const applyReactionChange = (payload: MessageRealtimePayload) => {
      const nextRaw = payload.new as Partial<MessageReactionRow> | undefined;
      const oldRaw = payload.old as Partial<MessageReactionRow> | undefined;
      const oldFromCache = oldRaw?.id
        ? messageReactionRowsRef.current.get(String(oldRaw.id))
        : undefined;
      const oldRow = oldRaw?.message_id
        ? {
            id: oldRaw.id ? String(oldRaw.id) : undefined,
            message_id: String(oldRaw.message_id),
            user_id: String(oldRaw.user_id || ""),
            emoji: String(oldRaw.emoji || ""),
          }
        : oldFromCache;
      const nextRow = nextRaw?.message_id
        ? {
            id: nextRaw.id ? String(nextRaw.id) : undefined,
            message_id: String(nextRaw.message_id),
            user_id: String(nextRaw.user_id || ""),
            emoji: String(nextRaw.emoji || ""),
          }
        : undefined;
      const messageId = nextRow?.message_id || oldRow?.message_id;

      if (
        !messageId ||
        !messagesRef.current.some((message) => message.id === messageId)
      ) {
        return;
      }

      const removeReaction = (
        current: Record<string, string[]>,
        row?: MessageReactionRow,
      ) => {
        if (!row?.emoji || !row.user_id) return;
        const users = current[row.emoji] || [];
        const remaining = users.filter((id) => id !== row.user_id);
        if (remaining.length) current[row.emoji] = remaining;
        else delete current[row.emoji];
      };
      const addReaction = (
        current: Record<string, string[]>,
        row?: MessageReactionRow,
      ) => {
        if (!row?.emoji || !row.user_id) return;
        const users = current[row.emoji] || [];
        if (!users.includes(row.user_id)) {
          current[row.emoji] = [...users, row.user_id];
        }
      };

      if (oldRow?.id) messageReactionRowsRef.current.delete(oldRow.id);
      if (nextRow?.id) messageReactionRowsRef.current.set(nextRow.id, nextRow);

      setMsgReactions((previous) => {
        const current = Object.fromEntries(
          Object.entries(previous[messageId] || {}).map(([emoji, users]) => [
            emoji,
            [...users],
          ]),
        ) as Record<string, string[]>;
        if (payload.eventType === "DELETE" || payload.eventType === "UPDATE") {
          removeReaction(current, oldRow);
        }
        if (payload.eventType !== "DELETE") addReaction(current, nextRow);

        const next = { ...previous };
        if (Object.keys(current).length) next[messageId] = current;
        else delete next[messageId];
        return next;
      });
    };

    const createConversationChannel = () => supabase
      .channel(`conv-${convKey}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (p) => {
          const msg = p.new as Message;
          const sid = String(msg.sender_id || "").trim();
          const rid = String(msg.receiver_id || "").trim();

          if (!isConversationMessage(msg)) return;

          // Skip messages the user deleted for themselves — don't let realtime bounce them back
          if (deletedForMeIdsRef.current.has(msg.id)) return;

          // Safely append — skip if already in list (optimistic duplicate guard)
          setMessages((prev) => {
            if (prev.find((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            return next.sort((a, b) => a.created_at.localeCompare(b.created_at));
          });
          scheduleContactsRefresh();

          // Auto-mark as seen when the message is addressed to us
            if (rid === myId && sid === partnerId) {
            supabase
              .from("messages")
              .update({ seen_at: new Date().toISOString() })
              .eq("id", msg.id)
              .then(() => {});

            // ── Sync effect blast to receiver side ────────────────────────
            if (msg.content) {
              const kwEmoji = getKeywordEmoji(msg.content);
              if (kwEmoji) {
                setEmojiBlast({ id: ++blastIdRef.current, emoji: kwEmoji });
              }
            }

            // ── Safety: check sender's risk profile ───────────────────────
            getRiskProfile(sid).then((profile) => {
              if (profile?.is_flagged) {
                const senderName =
                  contactsRef.current.find((c) => c.id === sid)?.full_name ||
                  "Unknown";
                if (suspiciousTimerRef.current)
                  clearTimeout(suspiciousTimerRef.current);
                setSuspiciousAlert({ senderName });
                suspiciousTimerRef.current = setTimeout(
                  () => setSuspiciousAlert(null),
                  8000,
                );
              }
            });

            // ── Love Protect: check partner activity on every incoming message ──
            // Keyword filter removed — we check on ANY message from partner so
            // the mechanism is testable. checkLoveProtectViolation decides severity.
            if (
              loveProtectPartnerRef.current &&
              sid === loveProtectPartnerRef.current
            ) {
              console.log(
                "[LoveProtect] Incoming message from partner — running violation check.",
                { partnerId: loveProtectPartnerRef.current, msgId: msg.id }
              );
              checkLoveProtectViolation(loveProtectPartnerRef.current).then(
                (violated) => {
                  console.log("[LoveProtect] Violation result:", violated);
                  if (violated) {
                    if (loveProtectTimerRef.current)
                      clearTimeout(loveProtectTimerRef.current);
                    setLoveProtectAlert(true);
                    sendSafetyNotification(
                      myId,
                      "love_protect",
                      "Warning: Your partner's communication pattern shows suspicious inconsistencies.",
                    );
                    loveProtectTimerRef.current = setTimeout(
                      () => setLoveProtectAlert(false),
                      15000,
                    );
                  }
                },
              );
            }
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages" },
        (p) => {
          const msg = p.new as Message;
          if (isConversationMessage(msg)) {
            // Merge ALL updated fields (content, seen_at, any future fields)
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)),
            );
            scheduleContactsRefresh();
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (p) => {
          const deleted = p.old as Partial<Message>;
          const deletedId = String(deleted?.id || "");
          if (deletedId && isConversationMessage(deleted)) {
            setMessages((prev) => prev.filter((m) => m.id !== deletedId));
            setMsgReactions((prev) => {
              if (!(deletedId in prev)) return prev;
              const next = { ...prev };
              delete next[deletedId];
              return next;
            });
            for (const [reactionId, row] of messageReactionRowsRef.current) {
              if (row.message_id === deletedId) {
                messageReactionRowsRef.current.delete(reactionId);
              }
            }
            scheduleContactsRefresh();
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_reactions" },
        applyReactionChange,
      )
      .subscribe();
    const cleanupConversationChannel = subscribeWhileVisible(
      createConversationChannel,
      {
        onVisible: () => {
          // A visibility transition can happen immediately after mount. Avoid
          // downloading the same message window again unless it is stale.
          if (Date.now() - lastMessageLoadAtRef.current > 15_000) void load();
        },
      },
    );

    // Typing presence channel
    const typingKey = [myId, partnerId].sort().join("-");
    const createTypingChannel = () => {
      const typingCh = supabase.channel(`typing-${typingKey}`, {
        config: { presence: { key: myId } },
      });
      typingCh
        .on("presence", { event: "sync" }, () => {
          const state = typingCh.presenceState<{ is_typing?: boolean }>();
          const other = (state[selectedUser.id] || [])[0] as
            | { is_typing?: boolean }
            | undefined;
          setIsOtherTyping(other?.is_typing === true);
        })
        .subscribe();
      typingChannelRef.current = typingCh;
      return typingCh;
    };
    const cleanupTypingChannel = subscribeWhileVisible(createTypingChannel);

    return () => {
      cleanupConversationChannel();
      cleanupTypingChannel();
      typingChannelRef.current = null;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [isOpen, selectedUser, userId, scheduleContactsRefresh, fetchMsgReactions]);

  // ── Friend actions ────────────────────────────────────────────────────────
  const sendFriendRequest = async (targetId: string) => {
    setActionLoading(targetId);
    try {
      // Re-check the same server-side visibility boundary before mutating.
      // This prevents a stale search result or crafted client from sending a
      // request to a private profile that is no longer visible to this user.
      if (!(await canViewPrivateProfile(targetId))) {
        toast.error("This private profile is unavailable.");
        return;
      }
      const { error } = await supabase.from("friendships").insert({
        sender_id: userId,
        receiver_id: targetId,
        status: "pending",
      });
      if (error) {
        toast.error(`Request failed: ${error.message}`);
        return;
      }
      toast.success("Friend request sent!");
      await fetchFriendships();
    } catch (err: any) {
      toast.error(err?.message ?? "Error");
    } finally {
      setActionLoading("");
    }
  };
  const acceptRequest = async (req: FriendRequest) => {
    setActionLoading(req.id);
    try {
      const { error } = await supabase
        .from("friendships")
        .update({ status: "accepted" })
        .eq("id", req.id);
      if (error) {
        toast.error(`Error: ${error.message}`);
        return;
      }
      toast.success("Request accepted!");
      await Promise.all([
        fetchFriendships(),
        fetchPendingRequests(),
        fetchContacts(),
      ]);
    } finally {
      setActionLoading("");
    }
  };
  const rejectRequest = async (req: FriendRequest) => {
    setActionLoading(req.id);
    try {
      await supabase
        .from("friendships")
        .update({ status: "rejected" })
        .eq("id", req.id);
      await Promise.all([fetchFriendships(), fetchPendingRequests()]);
    } finally {
      setActionLoading("");
    }
  };

  // ── Open chat ─────────────────────────────────────────────────────────────
  const handleSelectContact = async (user: ChatContact) => {
    if (blockedUserIds.has(user.id)) {
      toast.error("This conversation is unavailable.");
      return;
    }
    const friendship = friendshipMap.get(user.id);
    if (
      user.is_private_mode === true &&
      friendship?.status !== "accepted" &&
      !(await canViewPrivateProfile(user.id))
    ) {
      toast.error("This private profile is only available to friends or mutual connections.");
      return;
    }
    setSelectedUser(user);
    // Optimistically zero out the unread badge the moment the chat is opened
    setContacts((prev) =>
      prev.map((c) => (c.id === user.id ? { ...c, unread_count: 0 } : c)),
    );
    setMessageRequests((prev) =>
      prev.map((c) => (c.id === user.id ? { ...c, unread_count: 0 } : c)),
    );
    setSearchQuery("");
    setSearchResults([]);
    setShowChatSearch(false);
    setChatSearch("");
    setShowEmojiGrid(false);
    setShowInputEmoji(false);
    setMsgMenuId(null);
    setOpenSwipeId(null);
    setReplyTo(null);
  };
  const handleSelectFromSearch = (user: Profile) => {
    if (blockedUserIds.has(user.id)) {
      toast.error("This conversation is unavailable.");
      return;
    }
    void handleSelectContact({ ...user } as ChatContact);
  };

  // ── Send message ─────────────────────────────────────────────────────────
  const sendMessage = async (overrideText?: string) => {
    // 1. Grab text and any staged file
    const text = (
      typeof overrideText === "string" ? overrideText : newMessage
    ).trim();
    const fileToSend = pendingFileRef.current || pendingFile;

    // 2. Nothing to send
    if (!text && !fileToSend) {
      console.warn("sendMessage: nothing to send — aborting");
      return;
    }
    if (!selectedUser) {
      console.warn("sendMessage: no selectedUser — aborting");
      return;
    }
    if (
      selectedUser.is_private_mode === true &&
      friendshipMap.get(selectedUser.id)?.status !== "accepted" &&
      !(await canViewPrivateProfile(selectedUser.id))
    ) {
      toast.error("You can only message private profiles as a friend or mutual connection.");
      setSelectedUser(null);
      return;
    }
    if (isSending) {
      console.warn("sendMessage: already sending — aborting (isSending=true)");
      return;
    }

    // 3. File upload (runs independently, does not block text send)
    if (fileToSend) {
      pendingFileRef.current = null;
      setPendingFile(null);
      clearPendingFile();
      uploadAndSendFile(fileToSend);
      if (!text) {
        setNewMessage("");
        return;
      }
    }

    // 4. Text message — wrap in try/finally so isSending ALWAYS resets
    setIsSending(true);
    const replyRef = replyTo;
    setReplyTo(null);
    if (soundEnabled) playSound("send");

    // userId is supplied from the authenticated App session.
    const realSenderId = userId;

    const tempId = `temp-${Date.now()}`;
    const tempMsg: Message = {
      id: tempId,
      sender_id: realSenderId,
      receiver_id: selectedUser.id,
      content: text,
      created_at: new Date().toISOString(),
      reply_to_id: replyRef?.id,
    };
         setMessages((prev) => {
           const next = [...prev, tempMsg];
           return next.length > 200 ? next.slice(-200) : next;
         });

    // ── Magic Keyword Emoji Blast ─────────────────────────────────────────
    const kwEmoji = getKeywordEmoji(text);
    if (kwEmoji) {
      setEmojiBlast({ id: ++blastIdRef.current, emoji: kwEmoji });
    }

    // ── Safety & Integrity — risk keyword scan (sender side) ─────────────
    if (hasRiskKeyword(text)) {
      incrementRiskScore(realSenderId);
    }

    const insertPayload: Record<string, unknown> = {
      sender_id: realSenderId,
      receiver_id: selectedUser.id,
      content: text,
    };
    if (replyRef?.id) insertPayload.reply_to_id = replyRef.id;

    try {
      const { data, error } = await supabase
        .from("messages")
        .insert(insertPayload)
        .select("id,sender_id,receiver_id,content,media_url,media_type,created_at,seen_at,reply_to_id,reply_preview,reactions,is_edited")
        .single();

      if (data) {
        setNewMessage("");
        setMessages((prev) => {
          const realMsg = data as Message;
          // Deduplicate: remove both the optimistic temp message and any
          // real message already added by the realtime INSERT listener,
          // then add the real message exactly once.
          const filtered = prev.filter(
            (m) => m.id !== tempId && m.id !== realMsg.id,
          );
          return [...filtered, realMsg]
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
            .slice(-200);
        });
        scheduleContactsRefresh();
      } else if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        console.error("[ChatSystem] sendMessage Supabase error:", error);
        const errMsg = (error.message || "").toLowerCase();
        const errCode = (error.code || "").toLowerCase();
        const isQuota =
          errMsg.includes("read-only") ||
          errMsg.includes("quota") ||
          errMsg.includes("readonly") ||
          errMsg.includes("storage full") ||
          errMsg.includes("disk") ||
          errCode === "25006" ||
          errCode === "53100" ||
          (error as unknown as { status?: number }).status === 503 ||
          (error as unknown as { status?: number }).status === 507;
        if (isQuota) {
          toast.error("Server busy — please try again in a few minutes.", {
            duration: 6000,
          });
        } else {
          const reason =
            error.code === "PGRST301" || error.code?.startsWith("42")
              ? "Permission denied — check Supabase RLS policies"
              : errMsg.includes("network")
                ? "Network error — check your connection"
                : error.message || "Unknown error";
          toast.error(`Message failed: ${reason}`, { duration: 5000 });
        }
      }
    } catch (ex: any) {
      // Uncaught exception — make sure we clean up the optimistic message
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      console.error("[ChatSystem] sendMessage uncaught exception:", ex);
      toast.error(`Unexpected error: ${ex?.message || "Unknown"}`);
    } finally {
      // ALWAYS unlock the button, no matter what happened above
      setIsSending(false);
    }
  };
  // ── Message interactions: long-press, double-tap, reactions, edit, delete ──
  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  }, []);

  useEffect(() => clearLongPressTimer, [clearLongPressTimer]);

  const myReactionFor = (messageId: string): string | null => {
    const map = msgReactions[messageId];
    if (!map || !userId) return null;
    return (
      Object.keys(map).find((emoji) => map[emoji]?.includes(userId)) ?? null
    );
  };

  const toggleMsgReaction = useCallback(
    async (message: Message, emoji: string) => {
      if (!userId || !message?.id || message.id.startsWith("temp-")) return;
      const messageId = message.id;
      const previous = msgReactions[messageId] || {};
      const existing = Object.keys(previous).find((key) =>
        previous[key]?.includes(userId),
      );
      const removing = existing === emoji;

      const next: Record<string, string[]> = {};
      for (const [key, users] of Object.entries(previous)) {
        const remaining = users.filter((id) => id !== userId);
        if (remaining.length) next[key] = remaining;
      }
      if (!removing) next[emoji] = [...(next[emoji] || []), userId];

      const restore = () =>
        setMsgReactions((prev) => {
          const copy = { ...prev };
          if (Object.keys(previous).length) copy[messageId] = previous;
          else delete copy[messageId];
          return copy;
        });

      setMsgReactions((prev) => {
        const copy = { ...prev };
        if (Object.keys(next).length) copy[messageId] = next;
        else delete copy[messageId];
        return copy;
      });

      try {
        const { error: deleteError } = await supabase
          .from("message_reactions")
          .delete()
          .eq("message_id", messageId)
          .eq("user_id", userId);
        if (deleteError) throw deleteError;
        if (!removing) {
          const { error: insertError } = await supabase
            .from("message_reactions")
            .insert({ message_id: messageId, user_id: userId, emoji });
          if (insertError) throw insertError;
        }
      } catch (error) {
        restore();
        console.error("[Chat] message reaction error:", error);
        toast.error("Could not update reaction");
      }
    },
    [msgReactions, userId],
  );

  const startLongPress = (message: Message, event: React.PointerEvent) => {
    if (event.button !== 0) return;
    if (editingMsg?.id === message.id) return;
    clearLongPressTimer();
    longPressFiredRef.current = false;
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    const { clientX, clientY } = event;
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;
      longPressFiredRef.current = true;
      lastTapRef.current = null;
      setChatReactionPicker(null);
      try {
        navigator.vibrate?.(15);
      } catch {
        /* haptics unsupported */
      }
      setChatMsgAction({ message, x: clientX, y: clientY });
    }, 450);
  };

  const moveLongPress = (event: React.PointerEvent) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (
      Math.abs(event.clientX - origin.x) > 10 ||
      Math.abs(event.clientY - origin.y) > 10
    ) {
      clearLongPressTimer();
    }
  };

  const endLongPress = (message: Message, event: React.PointerEvent) => {
    const wasLongPress = longPressFiredRef.current;
    clearLongPressTimer();
    if (wasLongPress) {
      longPressFiredRef.current = false;
      return;
    }

    // Double-tap = compact reaction picker only.
    const now = Date.now();
    const lastTap = lastTapRef.current;
    if (lastTap && lastTap.id === message.id && now - lastTap.at < 300) {
      lastTapRef.current = null;
      setChatMsgAction(null);
      setChatReactionPicker({
        message,
        x: event.clientX,
        y: event.clientY,
      });
      try {
        navigator.vibrate?.(8);
      } catch {
        /* haptics unsupported */
      }
    } else {
      lastTapRef.current = { id: message.id, at: now };
    }
  };

  const deleteMsgForMe = (message: Message) => {
    rememberDeletedMessage(message.id);
    setMessages((prev) => prev.filter((m) => m.id !== message.id));
    setMsgReactions((prev) => {
      if (!(message.id in prev)) return prev;
      const next = { ...prev };
      delete next[message.id];
      return next;
    });
    setChatMsgAction(null);
    toast.success("Deleted for you");
  };

  const deleteMsgForEveryone = async (message: Message) => {
    if (String(message.sender_id) !== String(userId)) return;
    setChatMsgAction(null);
    setMessages((prev) => prev.filter((m) => m.id !== message.id));
    if (soundEnabled) playSound("delete");
    const { error } = await supabase
      .from("messages")
      .delete()
      .eq("id", message.id);
    if (error) {
      setMessages((prev) =>
        [...prev, message].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        ),
      );
      toast.error("Delete failed: " + error.message);
    } else {
      toast.success("Message deleted for everyone 🗑️");
    }
  };

  const saveMsgEdit = async () => {
    if (!editingMsg) return;
    const { id } = editingMsg;
    const content = editingMsg.draft.trim();
    const original = messagesRef.current.find((m) => m.id === id);
    if (!content || !original) {
      setEditingMsg(null);
      return;
    }
    if (content === original.content) {
      setEditingMsg(null);
      return;
    }
    setEditingMsg(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, content, is_edited: true } : m,
      ),
    );
    const { error } = await supabase
      .from("messages")
      .update({ content, is_edited: true })
      .eq("id", id);
    if (error) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, content: original.content, is_edited: original.is_edited }
            : m,
        ),
      );
      toast.error("Edit failed: " + error.message);
    }
  };

  // Close transient message overlays when the messages pane scrolls.
  useEffect(() => {
    const pane = messagesPaneRef.current;
    if (!pane) return;
    const closeOverlays = () => {
      setChatMsgAction(null);
      setChatReactionPicker(null);
      clearLongPressTimer();
    };
    pane.addEventListener("scroll", closeOverlays, { passive: true });
    return () => pane.removeEventListener("scroll", closeOverlays);
  }, [clearLongPressTimer, selectedUser?.id, bottomTab]);

  // ── Delete message (for everyone) ─────────────────────────────────────────
  const deleteMessage = async (msg: Message, e: React.MouseEvent) => {
    if (msg.sender_id !== userId) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // Instant local remove so sender sees it gone immediately
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    setMsgMenuId(null);
    if (soundEnabled) playSound("delete");
    const newId = ++smokeIdRef.current;
    setSmokeParticles((prev) => [
      ...prev,
      {
        id: newId,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      },
    ]);
    const { error } = await supabase.from("messages").delete().eq("id", msg.id);
    if (error) {
      toast.error("Delete failed: " + error.message);
      // Restore the message if DB delete failed
      setMessages((prev) =>
        [...prev, msg].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      );
    } else {
      toast.success("Message deleted for everyone 🗑️");
    }
  };

  // ── Media upload ──────────────────────────────────────────────────────────
  const sendSticker = async (sticker: StickerItem) => {
    if (!selectedUser || !sticker) return;
    const stickerUrl = sticker.url;
    const stickerType = stickerMediaType(stickerUrl);
    setIsSending(true);
    const tempId = `temp-sticker-${Date.now()}`;
    const tempMsg: Message = {
      id: tempId,
      sender_id: userId,
      receiver_id: selectedUser.id,
      content: "",
      media_url: stickerUrl,
      media_type: stickerType,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => {
      const next = [...prev, tempMsg];
      return next.length > 200 ? next.slice(-200) : next;
    });
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 50);
    try {
      const { data, error } = await supabase
        .from("messages")
        .insert({
          sender_id: userId,
          receiver_id: selectedUser.id,
          content: "",
          media_url: stickerUrl,
          media_type: stickerType,
        })
        .select(
          "id,sender_id,receiver_id,content,media_url,media_type,created_at,seen_at,reply_to_id,reply_preview,reactions,is_edited"
        )
        .single();

      if (data) {
        setMessages((prev) => {
          const realMsg = data as Message;
          const filtered = prev.filter(
            (m) => m.id !== tempId && m.id !== realMsg.id,
          );
          return [...filtered, realMsg]
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
            .slice(-200);
        });
        scheduleContactsRefresh();
        if (soundEnabled) playSound("send");
      } else if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        toast.error(`Sticker failed: ${error.message}`);
      }
    } catch (ex: any) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      console.error("[ChatSystem] sendSticker uncaught exception:", ex);
      toast.error(`Unexpected error: ${ex?.message || "Unknown"}`);
    } finally {
      setIsSending(false);
    }
  };

  const handleMediaUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const MAX_BYTES = 100 * 1024 * 1024; // 100 MB
    if (file.size > MAX_BYTES) {
      toast.error("File too large. Maximum allowed size is 100 MB.");
      return;
    }

    setPendingFile(file);
    pendingFileRef.current = file;

    if (file.type.startsWith("image/") || file.type.startsWith("video/")) {
      const objectUrl = URL.createObjectURL(file);
      clearPendingFile();
      setPendingFile(file);
      pendingFileRef.current = file;
      setPendingFilePreview(objectUrl);
    } else {
      clearPendingFile();
      setPendingFile(file);
      pendingFileRef.current = file;
      setPendingFilePreview(null);
    }

    const label = file.type.startsWith("video/")
      ? "🎥 Video"
      : file.type.startsWith("audio/")
        ? "🎵 Audio"
        : "🖼️ Image";
    toast.success(`${label} attached — tap Send or say "Bhej do" to send`);
  };

  const clearPendingFile = () => {
    revokeObjectUrl(pendingFilePreview);
    setPendingFile(null);
    setPendingFilePreview(null);
    pendingFileRef.current = null;
  };

  const uploadAndSendFile = async (file: File): Promise<void> => {
    if (!selectedUser) return;
    setIsUploadingMedia(true);
    try {
      const ext = file.name.split(".").pop();
      const fileName = `${userId}-${Date.now()}.${ext}`;

      // ── Step 1: Upload to storage ────────────────────────────────────────
      const { error: storageError } = await supabase.storage
        .from(CHAT_BUCKET)
        .upload(fileName, file, { contentType: file.type, upsert: false });
      if (storageError) {
        console.error("Supabase Storage Error:", storageError);
        toast.error(
          `Media upload failed: ${storageError.message}. Make sure the "${CHAT_BUCKET}" bucket exists in Supabase Storage.`,
          { duration: 6000 },
        );
        return;
      }

      // ── Step 2: Get public URL ───────────────────────────────────────────
      const { data: urlData } = supabase.storage
        .from(CHAT_BUCKET)
        .getPublicUrl(fileName);
      const publicUrl = urlData.publicUrl;

      // ── Step 3: Insert message row ───────────────────────────────────────
      const insertPayload = {
        sender_id: userId,
        receiver_id: selectedUser.id,
        content: "",
        media_url: publicUrl,
        media_type: file.type,
      };

      const { data, error: dbError } = await supabase
        .from("messages")
        .insert(insertPayload)
        .select("id,sender_id,receiver_id,content,media_url,media_type,created_at,seen_at,reply_to_id,reply_preview,reactions,is_edited")
        .single();

      if (dbError) {
        console.error("Supabase DB Insert Error:", dbError);
        toast.error(`Media message failed: ${dbError.message}`, {
          duration: 5000,
        });
        return;
      }

      if (data) {
          setMessages((prev) => {
            if (prev.find((m) => m.id === (data as Message).id)) return prev;
            const next = [...prev, data as Message];
            return next.length > 200 ? next.slice(-200) : next;
          });
        scheduleContactsRefresh();
        if (soundEnabled) playSound("send");
      }
    } catch (err: any) {
      console.error("Unexpected media upload error:", err);
      toast.error(`Upload failed: ${err?.message || "Unknown error"}`);
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // ── Save profile ──────────────────────────────────────────────────────────
  const saveProfileSettings = async () => {
    setSavingProfile(true);
    const { error } = await supabase
      .from("profiles")
      .update({ bio: editBio, school: editSchool, location: editLocation })
      .eq("id", userId);
    setSavingProfile(false);
    if (error) toast.error("Save failed: " + error.message);
    else {
      toast.success("Profile updated!");
      fetchMyProfile();
    }
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  const formatTime = (iso: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    const now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { month: "short", day: "numeric" });
  };
  const lastMsgPreview = (c: ChatContact) => {
    if (c.last_media_type) {
      if (c.last_media_type.startsWith("image/")) return "📷 Photo";
      if (c.last_media_type.startsWith("video/")) return "🎥 Video";
      if (c.last_media_type.startsWith("audio/")) return "🎵 Audio";
      return "📎 File";
    }
    return c.last_message || "";
  };
  // Upserts the full preference row so a single Supabase write keeps mute,
  // hidden and cleared state consistent (no read-modify-write race).
  const persistChatPreference = async (
    contactId: string,
    patch: {
      is_muted?: boolean;
      is_hidden?: boolean;
      cleared_at?: string | null;
    },
  ) => {
    if (!userId) return;
    const row = {
      user_id: userId,
      contact_id: contactId,
      is_muted: patch.is_muted ?? mutedChats.has(contactId),
      is_hidden: patch.is_hidden ?? archivedChats.has(contactId),
      cleared_at:
        patch.cleared_at !== undefined
          ? patch.cleared_at
          : deletedChats[contactId] ?? null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from("chat_preferences")
      .upsert(row, { onConflict: "user_id,contact_id" });
    if (error) {
      // Local state (and its localStorage cache) still holds the change.
      console.warn("chat_preferences write failed:", error.message);
      return;
    }
    chatPrefsAvailableRef.current = true;
  };

  const toggleMute = async (c: ChatContact) => {
    const next = !mutedChats.has(c.id);
    setMutedChats((prev) => {
      const n = new Set(prev);
      if (next) n.add(c.id);
      else n.delete(c.id);
      return n;
    });
    await persistChatPreference(c.id, { is_muted: next });
    toast.success(next ? `${c.full_name} muted` : `${c.full_name} unmuted`);
  };

  // Hide / Unhide — the Archive section under Menu reads the same state.
  const applyChatHidden = async (c: ChatContact, hidden: boolean) => {
    setArchivedChats((prev) => {
      const n = new Set(prev);
      if (hidden) n.add(c.id);
      else n.delete(c.id);
      return n;
    });
    await persistChatPreference(c.id, { is_hidden: hidden });
    toast.success(
      hidden
        ? "Chat hidden — restore it from Menu → Archive."
        : "Chat restored to your list.",
    );
  };
  const toggleHideChat = (c: ChatContact) =>
    applyChatHidden(c, !archivedChats.has(c.id));

  // ── Conversation swipe-tray actions ────────────────────────────────────────
  // Mark as unread flips the persisted read state (messages.seen_at) on the last
  // received message, so the unread indicator survives refreshes and returns
  // after a re-open only once the chat is opened again (which marks it seen).
  const toggleConversationUnread = async (c: ChatContact) => {
    setOpenSwipeId(null);
    if (!userId) return;
    const wasUnread = (c.unread_count ?? 0) > 0;
    const setUnreadLocally = (count: number) => {
      setContacts((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, unread_count: count } : x)),
      );
      setMessageRequests((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, unread_count: count } : x)),
      );
    };

    if (wasUnread) {
      setUnreadLocally(0);
      const { error } = await supabase
        .from("messages")
        .update({ seen_at: new Date().toISOString() })
        .eq("receiver_id", userId)
        .eq("sender_id", c.id)
        .is("seen_at", null);
      if (error) {
        toast.error("Could not mark as read: " + error.message);
        scheduleContactsRefresh();
        return;
      }
      toast.success("Marked as read");
    } else {
      const { data, error } = await supabase
        .from("messages")
        .select("id")
        .eq("receiver_id", userId)
        .eq("sender_id", c.id)
        .order("created_at", { ascending: false })
        .limit(1);
      const lastIncoming = (data || [])[0] as { id?: string } | undefined;
      if (error) {
        toast.error("Could not mark as unread: " + error.message);
        return;
      }
      if (!lastIncoming?.id) {
        toast.error("No received message to mark unread.");
        return;
      }
      setUnreadLocally(Math.max(1, c.unread_count ?? 0));
      const { error: unreadError } = await supabase
        .from("messages")
        .update({ seen_at: null })
        .eq("id", lastIncoming.id);
      if (unreadError) {
        toast.error("Could not mark as unread: " + unreadError.message);
        scheduleContactsRefresh();
        return;
      }
      toast.success("Marked as unread");
    }
    void fetchUnseenCount();
    scheduleContactsRefresh();
  };

  const deleteConversation = (c: ChatContact) => {
    setOpenSwipeId(null);
    if (!c.last_message_at) {
      toast.error("This chat has no messages to delete.");
      return;
    }
    if (
      !window.confirm(
        `Delete this conversation with ${c.full_name}? It comes back when they message you again.`,
      )
    )
      return;
    const clearedAt = new Date().toISOString();
    setDeletedChats((prev) => ({ ...prev, [c.id]: clearedAt }));
    // Persist the clear marker so the chat stays gone after a reload.
    void persistChatPreference(c.id, { cleared_at: clearedAt });
    // Drop the preview now so an in-flight refresh cannot flash it back.
    setContacts((prev) =>
      prev.map((x) =>
        x.id === c.id
          ? {
              ...x,
              last_message: "",
              last_message_at: clearedAt,
              last_media_type: undefined,
              unread_count: 0,
            }
          : x,
      ),
    );
    if (selectedUser?.id === c.id) setSelectedUser(null);
    toast.success("Conversation deleted.");
  };

  const blockContact = async (c: ChatContact) => {
    setOpenSwipeId(null);
    if (!userId) return;
    if (
      !window.confirm(
        `Block ${c.full_name}? You will no longer see each other's messages or content.`,
      )
    )
      return;
    const { error } = await supabase
      .from("user_blocks")
      .insert({ blocker_id: userId, blocked_id: c.id });
    if (error && error.code !== "23505" && !/duplicate/i.test(error.message || "")) {
      toast.error("Could not block: " + error.message);
      return;
    }
    await supabase
      .from("friendships")
      .delete()
      .or(
        `and(sender_id.eq.${userId},receiver_id.eq.${c.id}),and(sender_id.eq.${c.id},receiver_id.eq.${userId})`,
      );
    // Forget this chat's mute/hide/clear rows so a future unblock starts clean.
    void supabase
      .from("chat_preferences")
      .delete()
      .eq("user_id", userId)
      .eq("contact_id", c.id);
    setMutedChats((prev) => {
      const n = new Set(prev);
      n.delete(c.id);
      return n;
    });
    setArchivedChats((prev) => {
      const n = new Set(prev);
      n.delete(c.id);
      return n;
    });
    setDeletedChats((prev) => {
      const next = { ...prev };
      delete next[c.id];
      return next;
    });
    const nextBlocked = new Set(blockedUserIdsRef.current);
    nextBlocked.add(c.id);
    blockedUserIdsRef.current = nextBlocked;
    setBlockedUserIds(new Set(nextBlocked));
    // Immediate list/UI removal, then reconcile against the server.
    setContacts((prev) => prev.filter((x) => x.id !== c.id));
    setMessageRequests((prev) => prev.filter((x) => x.id !== c.id));
    setFriendshipMap((prev) => {
      const n = new Map(prev);
      n.delete(c.id);
      return n;
    });
    if (selectedUser?.id === c.id) setSelectedUser(null);
    await Promise.all([fetchFriendships(), fetchContacts(true)]);
    toast.success("User blocked.");
  };

  const unfriendContact = async (c: ChatContact) => {
    setOpenSwipeId(null);
    const friendship = friendshipMap.get(c.id);
    if (!friendship) {
      toast.error("You are not friends with this user.");
      return;
    }
    if (!window.confirm(`Unfriend ${c.full_name}?`)) return;
    const { error } = await supabase
      .from("friendships")
      .delete()
      .eq("id", friendship.id);
    if (error) {
      toast.error("Could not unfriend: " + error.message);
      return;
    }
    // Drop the friendship now so the Friends UI updates on the tap, not on the
    // next poll tick (fetchContacts is debounced).
    setFriendshipMap((prev) => {
      const n = new Map(prev);
      n.delete(c.id);
      return n;
    });
    await Promise.all([fetchFriendships(), fetchContacts(true)]);
    toast.success(`Unfriended ${c.full_name}.`);
  };

  // ── Typing tracker ────────────────────────────────────────────────────────
  const handleTyping = () => {
    const ch = typingChannelRef.current;
    if (!ch) return;
    ch.track({ is_typing: true });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      ch.track({ is_typing: false });
    }, 2000);
  };

  // ── Panic mode triple-click handler ───────────────────────────────────────
  const handlePanicUnlock = () => {
    if (!panicMode) return;
    panicClickRef.current.count += 1;
    if (panicClickRef.current.timer) clearTimeout(panicClickRef.current.timer);
    if (panicClickRef.current.count >= 3) {
      panicClickRef.current.count = 0;
      setPanicMode(false);
    } else {
      panicClickRef.current.timer = setTimeout(() => {
        panicClickRef.current.count = 0;
      }, 800);
    }
  };

  // MessageStatus is now a top-level component (see top of file) to keep stable
  // React identity across theme re-renders. No inline definition needed here.

  // ── Emoji list for input picker ────────────────────────────────────────────
  const INPUT_EMOJIS = [
    "❤️",
    "🔥",
    "😂",
    "😍",
    "🥰",
    "😭",
    "🤣",
    "💀",
    "✨",
    "🎉",
    "😊",
    "🥺",
    "😤",
    "💯",
    "🖕",
    "🌹",
    "💕",
    "🤯",
    "😏",
    "🫶",
    "💪",
    "🙏",
    "😈",
    "🤩",
    "👀",
    "🫠",
    "💔",
    "🥹",
  ];

  const isConversationDeleted = (c: ChatContact) => {
    const clearedAt = deletedChats[c.id];
    if (!clearedAt) return false;
    return !c.last_message_at || c.last_message_at <= clearedAt;
  };
  const visibleContacts = contacts.filter(
    (c) => !archivedChats.has(c.id) && !isConversationDeleted(c),
  );
  // The row menu is rendered once, outside the swipe rows, so its taps never
  // travel through a row's touch/click handlers.
  const chatMenuContact = msgMenuId
    ? contacts.find((c) => `contact-${c.id}` === msgMenuId) ?? null
    : null;
  const archivedContactsList = contacts.filter((c) => archivedChats.has(c.id));
  const filteredMessages = chatSearch.trim()
    ? messages.filter((m) =>
        m.content?.toLowerCase().includes(chatSearch.toLowerCase()),
      )
    : messages;
  const unreadAlerts = alerts.filter((a) => !a.read).length;

  // ── Friend Action Button ──────────────────────────────────────────────────
  const FriendActionBtn = ({ user }: { user: Profile }) => {
    const fs = friendshipMap.get(user.id);
    const loading = actionLoading === user.id || actionLoading === fs?.id;
    if (fs?.status === "accepted")
      return (
        <button
          onClick={() => handleSelectFromSearch(user)}
          className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${T.pill}`}
        >
          <MessageSquare size={11} /> Chat
        </button>
      );
    if (fs?.status === "pending" && fs.direction === "sent")
      return (
        <span
          className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black opacity-40 ${T.pill}`}
        >
          <Clock size={11} /> Sent
        </span>
      );
    if (fs?.status === "pending" && fs.direction === "received")
      return (
        <button
          onClick={() => {
            const req = pendingRequests.find((r) => r.sender_id === user.id);
            if (req) acceptRequest(req);
          }}
          disabled={loading}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-green-500/20 text-green-400 border border-green-500/30 text-xs font-black disabled:opacity-40"
        >
          {loading ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <UserCheck size={11} />
          )}{" "}
          Accept
        </button>
      );
    return (
      <button
        onClick={() => sendFriendRequest(user.id)}
        disabled={loading}
        className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition-all disabled:opacity-40 ${T.pill}`}
      >
        {loading ? (
          <Loader2 size={11} className="animate-spin" />
        ) : (
          <UserPlus size={11} />
        )}{" "}
        Add
      </button>
    );
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
          className={`chat-shell fixed inset-0 z-[150] isolate flex h-[100dvh] min-h-0 flex-col overflow-hidden`}
          style={{
            top: "env(safe-area-inset-top, 0px)",
            height: "calc(100dvh - env(safe-area-inset-top, 0px))",
            backgroundColor:
              theme === "dairy-notebook"
                ? "#33271a"
                : theme === "whatsapp"
                ? "#075E54"
                : theme === "maroon"
                ? "#050505"
                : "#e0e7ff",
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* ── PANIC MODE OVERLAY ───────────────────────────────────────── */}
          <AnimatePresence>
            {panicMode && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-[999] bg-white flex flex-col items-center justify-center select-none"
              >
                <motion.div
                  animate={{ rotate: [0, -5, 5, -5, 5, 0] }}
                  transition={{
                    duration: 0.5,
                    repeat: Infinity,
                    repeatDelay: 2,
                  }}
                  className="text-[120px] leading-none mb-8"
                >
                  🖕
                </motion.div>
                <button
                  onClick={handlePanicUnlock}
                  className="w-16 h-16 rounded-full overflow-hidden border-2 border-gray-200 active:scale-95 transition-all shadow-lg"
                >
                  {myProfile?.avatar_url ? (
                    <img
                      src={myProfile.avatar_url}
                      alt=""
                      className="w-full h-full object-cover"
                      decoding="async"
                      onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                    />
                  ) : (
                    <div className="w-full h-full bg-gray-100 flex items-center justify-center text-2xl">
                      👤
                    </div>
                  )}
                </button>
                <div className="mt-6 flex gap-2">
                  {[0, 1, 2].map((i) => (
                    <motion.div
                      key={i}
                      className="w-2 h-2 rounded-full bg-gray-200"
                      animate={{ scale: [1, 1.5, 1] }}
                      transition={{
                        duration: 0.8,
                        delay: i * 0.25,
                        repeat: Infinity,
                      }}
                    />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Rose petals ──────────────────────────────────────────────── */}
          {/* no petal overlay for current themes */}

          {/* ── Smoke particles ──────────────────────────────────────────── */}
          {smokeParticles.map((p) => (
            <SmokeParticle
              key={p.id}
              x={p.x}
              y={p.y}
              onDone={() =>
                setSmokeParticles((prev) => prev.filter((s) => s.id !== p.id))
              }
            />
          ))}

          {/* ── Message action menu (long-press) ─────────────────────────── */}
          <ChatMsgActionMenu
            open={!!chatMsgAction}
            x={chatMsgAction?.x ?? 0}
            y={chatMsgAction?.y ?? 0}
            isMine={
              !!chatMsgAction &&
              String(chatMsgAction.message.sender_id || "").trim() ===
                String(userId || "").trim()
            }
            canEdit={
              !!chatMsgAction &&
              String(chatMsgAction.message.sender_id || "").trim() ===
                String(userId || "").trim() &&
              !chatMsgAction.message.id.startsWith("temp-") &&
              !chatMsgAction.message.media_url
            }
            currentReaction={
              chatMsgAction ? myReactionFor(chatMsgAction.message.id) : null
            }
            onReact={(emoji) => {
              const target = chatMsgAction?.message;
              setChatMsgAction(null);
              if (target) void toggleMsgReaction(target, emoji);
            }}
            onReply={() => {
              const target = chatMsgAction?.message;
              setChatMsgAction(null);
              if (target) setReplyTo(target);
            }}
            onEdit={() => {
              const target = chatMsgAction?.message;
              setChatMsgAction(null);
              if (target && target.id !== editingMsg?.id) {
                setEditingMsg({ id: target.id, draft: target.content || "" });
              }
            }}
            onDeleteForMe={() => {
              const target = chatMsgAction?.message;
              setChatMsgAction(null);
              if (target) deleteMsgForMe(target);
            }}
            onDeleteForEveryone={() => {
              const target = chatMsgAction?.message;
              setChatMsgAction(null);
              if (target) void deleteMsgForEveryone(target);
            }}
            onClose={() => setChatMsgAction(null)}
          />

          {/* ── Reaction picker (double-tap) ─────────────────────────────── */}
          <ChatReactionPicker
            open={!!chatReactionPicker}
            x={chatReactionPicker?.x ?? 0}
            y={chatReactionPicker?.y ?? 0}
            currentReaction={
              chatReactionPicker
                ? myReactionFor(chatReactionPicker.message.id)
                : null
            }
            onReact={(emoji) => {
              const target = chatReactionPicker?.message;
              setChatReactionPicker(null);
              if (target) void toggleMsgReaction(target, emoji);
            }}
            onClose={() => setChatReactionPicker(null)}
          />

          {/* ── Emoji blast ───────────────────────────────────────────────── */}
          {emojiBlast && (
            <EmojiBlast
              key={emojiBlast.id}
              emoji={emojiBlast.emoji}
              onDone={() => setEmojiBlast(null)}
            />
          )}

          {/* ── Safety: Suspicious Activity Alert ────────────────────────── */}
          <AnimatePresence>
            {suspiciousAlert && (
              <motion.div
                key="suspicious-alert"
                initial={{ y: -60, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -60, opacity: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 26 }}
                className="absolute top-16 left-3 right-3 z-[700] pointer-events-none"
              >
                <div
                  className="rounded-2xl px-4 py-3 flex items-start gap-3 shadow-2xl border border-red-500/40"
                  style={{
                    background:
                      "linear-gradient(135deg,rgba(220,38,38,0.95) 0%,rgba(153,27,27,0.97) 100%)",
                  }}
                >
                  <span className="text-2xl shrink-0 mt-0.5">⚠️</span>
                  <div>
                    <p className="text-white font-black text-sm tracking-wide leading-tight">
                      Warning: Suspicious Activity Detected
                    </p>
                    <p className="text-red-200 font-black text-sm tracking-wide leading-tight mt-0.5">
                      चेतावनी: संदिग्ध गतिविधि
                    </p>
                    <p className="text-red-200/80 text-[11px] mt-1">
                      Message from{" "}
                      <span className="font-black text-white">
                        {suspiciousAlert.senderName}
                      </span>{" "}
                      — this user has been flagged by our Safety Engine.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Love Protect Alert ─────────────────────────────────────────── */}
          <AnimatePresence>
            {loveProtectAlert && (
              <motion.div
                key="love-protect-alert"
                initial={{ y: -60, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -60, opacity: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 26 }}
                className="absolute top-16 left-3 right-3 z-[700] pointer-events-auto"
                style={{ display: "block" }}
              >
                <div
                  className="rounded-2xl px-4 py-3 flex items-start gap-3 shadow-2xl border border-pink-500/40"
                  style={{
                    background:
                      "linear-gradient(135deg,rgba(190,24,93,0.96) 0%,rgba(131,24,67,0.97) 100%)",
                  }}
                >
                  <span className="text-2xl shrink-0 mt-0.5">💔</span>
                  <div className="flex-1">
                    <p className="text-white font-black text-sm tracking-wide">
                      Love Protect — System Alert
                    </p>
                    <p className="text-pink-200 text-[11px] mt-1 leading-relaxed">
                      Warning: Your partner's communication pattern shows
                      suspicious inconsistencies. No chat content is visible to
                      protect your privacy.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setLoveProtectAlert(false); }}
                    className="text-pink-300 hover:text-white mt-0.5 shrink-0"
                  >
                    <X size={15} />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Full Instagram-style Story viewer ─────────────────────────── */}
          <AnimatePresence>
            {storyViewerOpen &&
              storyGroups.length > 0 &&
              (() => {
                const group = storyGroups[viewerGroupIdx];
                const story = group?.stories[viewerStoryIdx];
                if (!group || !story) return null;
                const totalInGroup = group.stories.length;
                const isVoice = story.media_type === "voice";
                const moodFilter = STORY_MOOD_FILTER[story.mood ?? ""] ?? "";
                const isSad = story.mood === "sad";
                const isParty = story.mood === "party";
                const pName = group.profile?.full_name || "User";
                const aUrl = group.profile?.avatar_url;
                return (
                  <motion.div
                    key="sv"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-[400] bg-black flex flex-col touch-none"
                    style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
                    onPointerDown={() => setStoryPaused(true)}
                    onPointerUp={() => setStoryPaused(false)}
                    onPointerLeave={() => setStoryPaused(false)}
                  >
                    {/* Progress bar */}
                    <StoryProgressBar
                      total={totalInGroup}
                      current={viewerStoryIdx}
                      elapsed={storyElapsed}
                      duration={15}
                    />
                    {/* Header — back and close stay in the flow so the progress
                        bar or app chrome can never cover them. */}
                    <div className="flex items-center gap-2.5 px-3 py-2 z-20">
                      <GlassBackButton
                        label="Back from story"
                        onClick={() => {
                          setStoryViewerOpen(false);
                          setViewingStory(null);
                          setViewerEditing(false);
                        }}
                      />
                      {aUrl ? (
                        <img
                          src={aUrl}
                          className="w-9 h-9 rounded-full object-cover border-2 border-white/60"
                          decoding="async"
                          onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                        />
                      ) : (
                        <div
                          className="w-9 h-9 rounded-full border-2 border-white/60 flex items-center justify-center text-white font-black text-sm shrink-0"
                          style={{ background: _sgradFor(group.user_id) }}
                        >
                          {pName[0]}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-white font-bold text-[13px] leading-none truncate">
                          {pName}
                        </p>
                        <p className="text-white/60 text-[10px] mt-0.5">
                          {viewerStoryIdx + 1}/{totalInGroup} ·{" "}
                          {Math.max(0, Math.ceil(15 - storyElapsed))}s
                        </p>
                      </div>
                      {story.music_url && (
                        <Music size={14} className="text-white/60 shrink-0" />
                      )}
                      {/* Owner-only: Edit + Delete */}
                      {story.user_id === userId && (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewerEditCaption(story.caption || "");
                              setViewerEditMood(story.mood || "");
                              setViewerEditing((v) => !v);
                              setStoryPaused(true);
                            }}
                            className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center border border-white/20"
                          >
                            <Pencil size={15} className="text-white" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteViewerStory();
                            }}
                            className="w-9 h-9 rounded-full bg-red-500/30 flex items-center justify-center border border-red-400/40"
                          >
                            <Trash2 size={15} className="text-red-300" />
                          </button>
                        </>
                      )}
                      <button
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                        onClick={() => {
                          setStoryViewerOpen(false);
                          setViewingStory(null);
                          setViewerEditing(false);
                        }}
                        className="w-10 h-10 shrink-0 pointer-events-auto touch-manipulation rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center border border-white/30"
                      >
                        <X size={20} className="text-white" />
                      </button>
                    </div>
                    {/* Inline edit panel — only shown to owner */}
                    {viewerEditing && story.user_id === userId && (
                      <motion.div
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="mx-3 mb-2 rounded-2xl overflow-hidden z-40 relative"
                        style={{
                          background: "rgba(0,0,0,0.75)",
                          backdropFilter: "blur(16px)",
                          border: "1px solid rgba(255,255,255,0.12)",
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                      >
                        <div className="p-3 flex flex-col gap-2">
                          <input
                            value={viewerEditCaption}
                            onChange={(e) =>
                              setViewerEditCaption(e.target.value)
                            }
                            placeholder="Edit caption…"
                            className="w-full rounded-xl px-3 py-2 text-sm text-white bg-white/10 border border-white/15 outline-none font-medium"
                          />
                          <div className="flex gap-1.5 flex-wrap">
                            {[
                              { k: "", l: "None" },
                              { k: "happy", l: "😊" },
                              { k: "sad", l: "😢" },
                              { k: "love", l: "❤️" },
                              { k: "angry", l: "😡" },
                              { k: "party", l: "🎉" },
                              { k: "chill", l: "😌" },
                            ].map((m) => (
                              <button
                                key={m.k}
                                onClick={() => setViewerEditMood(m.k)}
                                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-all ${viewerEditMood === m.k ? "bg-white/25 text-white border-white/50" : "bg-white/8 text-white/50 border-white/15"}`}
                              >
                                {m.l}
                              </button>
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                setViewerEditing(false);
                                setStoryPaused(false);
                              }}
                              className="flex-1 py-1.5 rounded-xl text-xs text-white/50 bg-white/5 border border-white/10"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => {
                                saveViewerEdit();
                                setStoryPaused(false);
                              }}
                              className="flex-1 py-1.5 rounded-xl text-xs text-white font-black"
                              style={{
                                background:
                                  "linear-gradient(135deg,#f43f5e,#ef4444)",
                              }}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                    {/* Story content */}
                    <div className="flex-1 relative overflow-hidden">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={story.id}
                          initial={{ opacity: 0, scale: 1.04 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          transition={{ duration: 0.22 }}
                          className="absolute inset-0"
                        >
                          {isVoice ? (
                            <div
                              className="w-full h-full flex flex-col items-center justify-center gap-6"
                              style={{
                                background: `linear-gradient(160deg,${_sgradFor(group.user_id)},#0f172a)`,
                              }}
                            >
                              <motion.div
                                className="w-28 h-28 rounded-full border-4 border-white/40 overflow-hidden shadow-2xl"
                                animate={{
                                  scale: [1, 1.07, 1],
                                  boxShadow: [
                                    "0 0 0 0 rgba(255,255,255,0.2)",
                                    "0 0 0 18px rgba(255,255,255,0)",
                                    "0 0 0 0 rgba(255,255,255,0)",
                                  ],
                                }}
                                transition={{ duration: 1.4, repeat: Infinity }}
                              >
                                {aUrl ? (
                                  <img
                                    src={aUrl}
                                    className="w-full h-full object-cover"
                                    decoding="async"
                                    onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                                  />
                                ) : (
                                  <div
                                    className="w-full h-full flex items-center justify-center text-white font-black text-4xl"
                                    style={{
                                      background: _sgradFor(group.user_id),
                                    }}
                                  >
                                    {pName[0]}
                                  </div>
                                )}
                              </motion.div>
                              <StoryAudioWave />
                              {story.caption && (
                                <p className="text-white/80 text-sm font-medium px-6 text-center">
                                  {story.caption}
                                </p>
                              )}
                              <div className="flex items-center gap-1.5">
                                <Mic size={14} className="text-white/50" />
                                <span className="text-white/50 text-[11px]">
                                  Voice Story
                                </span>
                              </div>
                            </div>
                          ) : story.media_type === "video" ? (
                            story.mood === "grid" ? (
                              <div className="relative w-full h-full">
                                <video
                                  ref={storyVideoRef}
                                  src={getStoryMediaUrl(story.image_url)}
                                  className="w-full h-full object-cover"
                                  autoPlay
                                  muted
                                  playsInline
                                  preload="metadata"
                                  loop
                                  onError={onStoryMediaError}
                                />
                                <div className="absolute inset-0 pointer-events-none grid grid-cols-2 grid-rows-2">
                                  {[0, 1, 2, 3].map(j => <div key={j} className="border border-white/10" />)}
                                </div>
                              </div>
                            ) : (
                              <video
                                ref={storyVideoRef}
                                src={getStoryMediaUrl(story.image_url)}
                                className="w-full h-full object-cover"
                                autoPlay
                                muted
                                playsInline
                                preload="metadata"
                                loop
                                style={{ filter: moodFilter }}
                                onError={onStoryMediaError}
                              />
                            )
                          ) : story.mood === "grid" ? (
                            <div className="w-full h-full grid grid-cols-2 grid-rows-2">
                              {[0, 1, 2, 3].map((j) => (
                                <img
                                  key={j}
                                  src={getStoryMediaUrl(story.image_url)}
                                  className="w-full h-full object-cover"
                                  style={{
                                    transform:
                                      j % 2 === 1 ? "scaleX(-1)" : undefined,
                                  }}
                                  draggable={false}
                                  decoding="async"
                                  onError={onStoryMediaError}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="w-full h-full relative">
                              <img
                                src={getStoryMediaUrl(story.image_url)}
                                className="w-full h-full object-cover"
                                style={{ filter: moodFilter }}
                                draggable={false}
                                decoding="async"
                                onError={onStoryMediaError}
                              />
                              {isSad && <StoryRainOverlay />}
                              {isParty && <StoryNeonOverlay />}
                            </div>
                          )}
                          {story.is_help_request && <StoryHelpSticker />}
                          {(story.caption || story.emoji) && (
                            <div className="absolute bottom-16 left-4 right-4 z-20">
                              <div className="bg-black/40 backdrop-blur-md rounded-2xl px-4 py-3 inline-block max-w-full">
                                {story.emoji && (
                                  <span className="text-2xl mr-2">
                                    {story.emoji}
                                  </span>
                                )}
                                {story.caption && (
                                  <span className="text-white text-sm font-medium leading-snug">
                                    {story.caption}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                          {/* Share & Download */}
                          <div className="absolute bottom-4 left-4 z-20 flex gap-2">
                            <button
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                const url = getStoryMediaUrl(story.image_url);
                                requestShareModal(
                                  {
                                    id: `story-${story.id}`,
                                    title: "Flicks Story",
                                    content: story.caption || "Watch this story on Flicks India.",
                                    media_url: url,
                                    type: "story",
                                    author: story.profile?.full_name || "Flicks India",
                                    share_url: `${window.location.origin}/?story=${encodeURIComponent(story.id)}`,
                                  },
                                  e.currentTarget,
                                );
                              }}
                              className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center border border-white/20"
                            >
                              <Share2 size={15} className="text-white" />
                            </button>
                            <button
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                const a = document.createElement("a");
                                a.href = getStoryMediaUrl(story.image_url);
                                a.download = `flicks-story`;
                                a.target = "_blank";
                                document.body.appendChild(a);
                                a.click();
                                document.body.removeChild(a);
                              }}
                              className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center border border-white/20"
                            >
                              <Download size={15} className="text-white" />
                            </button>
                          </div>
                          {/* View count for owner */}
                          {story.user_id === userId && (
                            <StoryViewCount storyId={story.id} />
                          )}
                        </motion.div>
                      </AnimatePresence>
                      {/* Tap zones */}
                      <button
                        className="absolute left-0 top-0 w-1/3 h-full z-30"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStoryElapsed(0);
                          if (viewerStoryIdx > 0)
                            setViewerStoryIdx((i) => i - 1);
                          else if (viewerGroupIdx > 0) {
                            setViewerGroupIdx((g) => g - 1);
                            setViewerStoryIdx(
                              storyGroups[viewerGroupIdx - 1].stories.length -
                                1,
                            );
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                      />
                      <button
                        className="absolute right-0 top-0 w-1/3 h-full z-30"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStoryElapsed(0);
                          if (viewerStoryIdx + 1 < totalInGroup)
                            setViewerStoryIdx((i) => i + 1);
                          else if (viewerGroupIdx + 1 < storyGroups.length) {
                            setViewerGroupIdx((g) => g + 1);
                            setViewerStoryIdx(0);
                          } else {
                            setStoryViewerOpen(false);
                            setViewingStory(null);
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                      />
                      {(viewerStoryIdx > 0 || viewerGroupIdx > 0) && (
                        <div className="absolute left-2 top-1/2 -translate-y-1/2 z-30 pointer-events-none">
                          <ChevronLeft size={26} className="text-white/50" />
                        </div>
                      )}
                      {(viewerStoryIdx + 1 < totalInGroup ||
                        viewerGroupIdx + 1 < storyGroups.length) && (
                        <div className="absolute right-2 top-1/2 -translate-y-1/2 z-30 pointer-events-none">
                          <ChevronRight size={26} className="text-white/50" />
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              })()}
          </AnimatePresence>

          {/* ── Story editor modal (multi-file, mood, madad) ─────────────── */}
          <AnimatePresence>
            {showStoryEditor &&
              (storyPreviewUrl || storyPreviews.length > 0) && (
                <>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-[280] bg-black/70 backdrop-blur-sm"
                    onClick={() => { clearStoryPreviews(); setShowStoryEditor(false); }}
                  />
                  <motion.div
                    initial={{ y: "100%", opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: "100%", opacity: 0 }}
                    transition={{ type: "spring", stiffness: 300, damping: 28 }}
                    className="fixed bottom-0 left-0 right-0 z-[290] rounded-t-3xl overflow-hidden max-h-[90vh] overflow-y-auto"
                    style={{
                      background: "rgba(15,5,30,0.97)",
                      backdropFilter: "blur(20px)",
                      border: "1px solid rgba(255,255,255,0.1)",
                    }}
                  >
                    <div className="p-5">
                      <div className="flex items-center justify-between mb-4">
                        <p className="text-white font-black text-base">
                          {storyFiles.length > 1
                            ? `Post ${storyFiles.length} Stories ✨`
                            : "Create Story ✨"}
                        </p>
                        <button
                          onClick={() => { clearStoryPreviews(); setShowStoryEditor(false); }}
                          className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60"
                        >
                          <X size={14} />
                        </button>
                      </div>
                      {/* Multi-file preview thumbnails */}
                      {storyPreviews.length > 1 ? (
                        <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar mb-4">
                          {storyPreviews.map((url, i) => (
                            <div
                              key={i}
                              className="flex-shrink-0 w-20 h-28 rounded-xl overflow-hidden bg-white/10 relative"
                            >
                              {storyFiles[i]?.type.startsWith("audio/") ? (
                                <div
                                  className="w-full h-full flex items-center justify-center"
                                  style={{
                                    background:
                                      "linear-gradient(135deg,#6366f1,#ec4899)",
                                  }}
                                >
                                  <Mic size={20} className="text-white" />
                                </div>
                              ) : storyFiles[i]?.type.startsWith("video/") ? (
                                <div className="w-full h-full relative">
                                  <video
                                    src={url}
                                    className="w-full h-full object-cover"
                                    muted
                                    playsInline
                                    crossOrigin="anonymous"
                                    preload="auto"
                                  >
                                    {url && <source src={url} type="video/mp4" />}
                                  </video>
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                    <VideoIcon
                                      size={18}
                                      className="text-white"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <img
                                  src={url}
                                  className="w-full h-full object-cover"
                                  decoding="async"
                                  onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                                />
                              )}
                              <div className="absolute bottom-1 right-1 bg-black/50 rounded-full px-1.5 py-0.5">
                                <span className="text-white text-[9px] font-bold">
                                  {i + 1}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="relative w-full h-52 rounded-2xl overflow-hidden mb-4">
                          {storyMood === "grid" ? (
                            <div className="w-full h-full grid grid-cols-2 grid-rows-2">
                              {[0, 1, 2, 3].map((j) =>
                                storyFile?.type.startsWith("video/") ? (
                                  <div className="relative w-full h-full">
                                    <video
                                      src={storyPreviewUrl}
                                      className="w-full h-full object-cover"
                                      muted
                                      playsInline
                                      crossOrigin="anonymous"
                                      preload="auto"
                                      loop
                                      autoPlay
                                    >
                                      {storyPreviewUrl && (
                                        <source src={storyPreviewUrl} type="video/mp4" />
                                      )}
                                    </video>
                                    <div className="absolute inset-0 pointer-events-none grid grid-cols-2 grid-rows-2">
                                      {[0, 1, 2, 3].map(k => <div key={k} className="border border-white/10" />)}
                                    </div>
                                  </div>
                                ) : (
                                  <img
                                    key={j}
                                    src={storyPreviewUrl}
                                    className="w-full h-full object-cover"
                                    style={{
                                      transform:
                                        j % 2 === 1 ? "scaleX(-1)" : undefined,
                                    }}
                                    decoding="async"
                                  />
                                ),
                              )}
                            </div>
                          ) : storyFile?.type.startsWith("video/") ? (
                            <video
                              src={storyPreviewUrl}
                              className="w-full h-full object-cover"
                              style={{
                                filter: STORY_MOOD_FILTER[storyMood] || "",
                              }}
                              muted
                              playsInline
                              preload="metadata"
                              loop
                              autoPlay
                            />
                          ) : (
                            <img
                              src={storyPreviewUrl}
                              className="w-full h-full object-cover"
                              style={{
                                filter: STORY_MOOD_FILTER[storyMood] || "",
                              }}
                              decoding="async"
                            />
                          )}
                          {storyMood === "sad" && <StoryRainOverlay />}
                          {storyMood === "party" && <StoryNeonOverlay />}
                          {storyIsHelp && <StoryHelpSticker />}
                          {(storyCaption || storyEmoji) && (
                            <div className="absolute bottom-3 left-0 right-0 text-center px-4">
                              <span className="text-white font-black text-base bg-black/40 px-3 py-1 rounded-full backdrop-blur-sm">
                                {storyEmoji} {storyCaption}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                      {/* Caption */}
                      <input
                        value={storyCaption}
                        onChange={(e) => setStoryCaption(e.target.value)}
                        placeholder="Add a caption..."
                        className="w-full rounded-2xl px-4 py-3 text-base font-bold text-white outline-none border border-white/10 mb-3"
                        style={{ background: "rgba(255,255,255,0.08)" }}
                      />
                      {/* Emoji picker */}
                      <div className="flex gap-2 mb-3 flex-wrap">
                        {["🌹", "❤️", "🔥", "✨", "😍", "💫", "🎉", "💕"].map(
                          (em) => (
                            <button
                              key={em}
                              onClick={() =>
                                setStoryEmoji(storyEmoji === em ? "" : em)
                              }
                              className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl transition-all ${storyEmoji === em ? "bg-white/25 scale-110" : "bg-white/8 hover:bg-white/15"}`}
                            >
                              {em}
                            </button>
                          ),
                        )}
                      </div>
                      {/* Mute video toggle — only shown when a video file is selected */}
                      {storyFiles.some((f) => f.type.startsWith("video/")) && (
                        <button
                          type="button"
                          onClick={() => setMuteStoryVideo((v) => !v)}
                          className={`w-full py-2.5 rounded-2xl text-sm font-black border-2 mb-3 transition-all flex items-center justify-center gap-2 ${muteStoryVideo ? "bg-yellow-500/20 text-yellow-300 border-yellow-500/50" : "bg-white/5 text-white/50 border-white/10"}`}
                        >
                          {muteStoryVideo
                            ? "🔇 Video Muted (Music Plays Over)"
                            : "🔊 Mute Video (Play Music Over It)"}
                        </button>
                      )}
                      {/* Mood / Filter selector */}
                      <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1.5">
                        Filter
                      </p>
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 mb-3">
                        {[
                          { k: "", l: "✨ None" },
                          { k: "happy", l: "😊 Happy" },
                          { k: "sad", l: "😢 Sad" },
                          { k: "love", l: "❤️ Love" },
                          { k: "angry", l: "😡 Angry" },
                          { k: "party", l: "🎉 Party" },
                          { k: "chill", l: "😌 Chill" },
                          { k: "vibrant-gold", l: "🌟 Gold" },
                          { k: "cyberpunk", l: "⚡ Cyber" },
                          { k: "noir", l: "🎞 Noir" },
                          { k: "grid", l: "▦ Grid" },
                        ].map((m) => (
                          <button
                            key={m.k}
                            onClick={() => setStoryMood(m.k)}
                            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${storyMood === m.k ? "bg-white/20 text-white border-white/40" : "bg-white/5 text-white/50 border-white/10"}`}
                          >
                            {m.l}
                          </button>
                        ))}
                      </div>
                      {/* Background music upload */}
                      <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1.5">
                        Background Music
                      </p>
                      <input
                        ref={musicInputRef}
                        type="file"
                        accept="audio/*"
                        id="music-upload"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          setSelectedMusic(f);
                          setSelectedMusicName(f.name);
                          e.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => musicInputRef.current?.click()}
                        className={`w-full py-2.5 rounded-2xl text-sm font-black border-2 mb-3 transition-all flex items-center justify-center gap-2 ${selectedMusic ? "bg-purple-500/20 text-purple-300 border-purple-500/50" : "bg-white/5 text-white/50 border-white/10"}`}
                      >
                        <Music size={15} />
                        {selectedMusic
                          ? `🎵 ${selectedMusicName.slice(0, 28)}${selectedMusicName.length > 28 ? "…" : ""}`
                          : "🎵 Add Background Music"}
                      </button>
                      {selectedMusic && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMusic(null);
                            setSelectedMusicName("");
                          }}
                          className="w-full py-1.5 rounded-xl text-xs text-red-400/70 mb-3"
                        >
                          ✕ Remove music
                        </button>
                      )}
                      {/* Madad toggle */}
                      <button
                        onClick={() => setStoryIsHelp((v) => !v)}
                        className={`w-full py-2.5 rounded-2xl text-sm font-black border-2 mb-4 transition-all ${storyIsHelp ? "bg-orange-500/20 text-orange-300 border-orange-500/50" : "bg-white/5 text-white/40 border-white/10"}`}
                      >
                        🆘{" "}
                        {storyIsHelp
                          ? "Madad Request ON"
                          : "Mark as Madad Request"}
                      </button>
                      {/* Upload progress */}
                      {uploadingStory && (
                        <div className="mb-3">
                          <div className="flex justify-between mb-1">
                            <span className="text-xs text-white/60 font-bold">
                              Uploading…
                            </span>
                            <span className="text-xs text-white/40">
                              {storyUploadProgress}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <motion.div
                              className="h-full rounded-full"
                              style={{
                                background:
                                  "linear-gradient(90deg,#f43f5e,#ef4444)",
                                width: `${storyUploadProgress}%`,
                              }}
                              transition={{ duration: 0.3 }}
                            />
                          </div>
                        </div>
                      )}
                      {/* Post button */}
                      <button
                        onClick={uploadStory}
                        disabled={uploadingStory}
                        className="w-full py-3.5 rounded-2xl text-white font-black text-base flex items-center justify-center gap-2 disabled:opacity-60 transition-all"
                        style={{
                          background: "linear-gradient(135deg,#f43f5e,#ef4444)",
                        }}
                      >
                        {uploadingStory ? (
                          <>
                            <Loader2 size={16} className="animate-spin" />{" "}
                            Posting{" "}
                            {storyFiles.length > 1
                              ? `${storyFiles.length} Stories`
                              : ""}
                            ...
                          </>
                        ) : (
                          `Post ${storyFiles.length > 1 ? storyFiles.length + " Stories" : "Story"} 📱`
                        )}
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
          </AnimatePresence>

          {/* ═══════ MAIN CONTENT ═══════════════════════════════════════════ */}
          <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* ════ CHAT LIST ══════════════════════════════════════════════ */}
            {bottomTab === "chat" && !selectedUser && (
              <div className="flex h-full w-full overflow-hidden flex-col">
                {/* Header */}
                <div
                  className={`flex items-center gap-2 px-4 py-3 border-b ${T.divider} shrink-0`}
                >
                  <div className="min-w-0 shrink-0">
                    <p
                      className={`text-lg font-black tracking-tight ${T.text1}`}
                    >
                      Messages
                    </p>
                    <p className={`text-[10px] font-semibold ${T.text3}`}>
                      {visibleContacts.length} conversations
                    </p>
                  </div>
                  <div className="relative min-w-0 flex-1">
                    <Search
                      size={13}
                      className={`absolute left-2.5 top-1/2 -translate-y-1/2 ${T.text3}`}
                    />
                    <input
                      type="text"
                      aria-label="Search friends or messages"
                      placeholder="Search friends or messages..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={`h-9 w-full rounded-xl pl-8 pr-8 text-xs font-semibold outline-none border ${T.searchBg}`}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setSearchQuery("")}
                        className={`absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full ${panelBg} flex items-center justify-center ${T.text3}`}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close messages"
                    className={`w-8 h-8 rounded-xl ${panelBg} border ${T.divider} flex items-center justify-center ${T.text3} shrink-0`}
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* List */}
                <div className="chat-scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto">
                  {searchQuery.trim() ? (
                    <>
                      <p
                        className={`text-[10px] font-black uppercase tracking-widest px-5 pt-3 pb-1 ${T.text3}`}
                      >
                        Search Results
                      </p>
                      {isSearching ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2
                            size={18}
                            className={`animate-spin ${T.text3}`}
                          />
                        </div>
                      ) : searchResults.length === 0 ? (
                        <p className={`text-xs px-5 py-3 ${T.text3}`}>
                          No users found
                        </p>
                      ) : (
                        searchResults.map((user) => (
                          <div
                            key={user.id}
                            className="flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors"
                          >
                            <Avatar
                              url={user.avatar_url}
                              name={user.full_name}
                            />
                            <div className="flex-1 min-w-0">
                              <p
                                className={`truncate text-sm font-black leading-tight ${T.nameText}`}
                              >
                                {user.full_name}
                              </p>
                              <p className={`mt-0.5 truncate text-[10px] ${T.text3}`}>
                                @{user.username}
                              </p>
                            </div>
                            <FriendActionBtn user={user} />
                          </div>
                        ))
                      )}
                    </>
                  ) : (
                    <>
                      {loadingContacts ? (
                        <div className="flex items-center justify-center py-10">
                          <Loader2
                            size={20}
                            className={`animate-spin ${T.text3}`}
                          />
                        </div>
                      ) : visibleContacts.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-16 gap-3 px-6 text-center">
                          <div
                            className={`w-16 h-16 rounded-3xl ${panelBg} border ${T.divider} flex items-center justify-center`}
                          >
                            <MessageSquare size={28} className={T.text3} />
                          </div>
                          <p className={`text-base font-black ${T.text3}`}>
                            No chats yet
                          </p>
                          <p className={`text-xs ${T.text3}`}>
                            Add friends and start chatting
                          </p>
                        </div>
                      ) : (
                        <>
                          <p
                            className={`text-[10px] font-black uppercase tracking-widest px-5 pt-3 pb-1 ${T.text3}`}
                          >
                            Recent Chats
                          </p>
                          {visibleContacts.map((c) => (
                            <SwipeableConversationRow
                              key={c.id}
                              rowKey={c.id}
                              openKey={openSwipeId}
                              onOpenChange={setOpenSwipeId}
                              rowClassName={panelBg}
                              actions={[
                                {
                                  key: "unread",
                                  label:
                                    (c.unread_count ?? 0) > 0
                                      ? "Mark read"
                                      : "Mark unread",
                                  icon:
                                    (c.unread_count ?? 0) > 0 ? (
                                      <MailOpen size={16} />
                                    ) : (
                                      <Bell size={16} />
                                    ),
                                  accent:
                                    "bg-gradient-to-br from-indigo-500 to-violet-600",
                                  onClick: () => void toggleConversationUnread(c),
                                },
                                {
                                  key: "delete",
                                  label: "Delete",
                                  icon: <Trash2 size={16} />,
                                  accent:
                                    "bg-gradient-to-br from-rose-500 to-red-600",
                                  onClick: () => deleteConversation(c),
                                },
                                {
                                  key: "mute",
                                  label: mutedChats.has(c.id) ? "Unmute" : "Mute",
                                  icon: mutedChats.has(c.id) ? (
                                    <Volume2 size={16} />
                                  ) : (
                                    <VolumeX size={16} />
                                  ),
                                  accent:
                                    "bg-gradient-to-br from-amber-400 to-orange-500",
                                  onClick: () => void toggleMute(c),
                                },
                                {
                                  key: "hide",
                                  label: "Hide",
                                  icon: <EyeOff size={16} />,
                                  accent:
                                    "bg-gradient-to-br from-teal-500 to-cyan-600",
                                  onClick: () => void applyChatHidden(c, true),
                                },
                                {
                                  key: "block",
                                  label: "Block",
                                  icon: <Ban size={16} />,
                                  accent:
                                    "bg-gradient-to-br from-slate-500 to-slate-700",
                                  onClick: () => void blockContact(c),
                                },
                                {
                                  key: "unfriend",
                                  label: "Unfriend",
                                  icon: <UserX size={16} />,
                                  accent:
                                    "bg-gradient-to-br from-fuchsia-500 to-purple-600",
                                  onClick: () => void unfriendContact(c),
                                },
                              ]}
                            >
                            <motion.div
                              initial={{ opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              className={`relative flex min-h-[68px] items-center gap-3 px-4 py-2.5 ${T.rowHover} transition-colors cursor-pointer ${panelBg}`}
                              onClick={() => handleSelectContact(c)}
                            >
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-visible">
                                <Avatar
                                  url={c.avatar_url}
                                  name={c.full_name}
                                  online={onlineUsers.has(c.id)}
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline gap-2">
                                  <p
                                    className={`min-w-0 flex-1 truncate text-[15px] font-black leading-tight ${T.nameText}`}
                                  >
                                    {c.full_name}
                                  </p>
                                  {(c.unread_count ?? 0) > 0 || c.last_message_at ? (
                                    <p
                                      className={`shrink-0 whitespace-nowrap text-[10px] font-semibold leading-tight tabular-nums ${(c.unread_count ?? 0) > 0 ? T.stampUnread : T.text3}`}
                                    >
                                      {c.last_message_at
                                        ? formatTime(c.last_message_at)
                                        : ""}
                                    </p>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                                  {mutedChats.has(c.id) && (
                                    <VolumeX
                                      size={11}
                                      className={`shrink-0 ${T.text3}`}
                                    />
                                  )}
                                  <p
                                    className={`min-w-0 flex-1 truncate text-xs leading-snug ${(c.unread_count ?? 0) > 0 ? `font-semibold ${T.previewTextUnread}` : T.previewText}`}
                                  >
                                    {lastMsgPreview(c) ||
                                      "Start a conversation"}
                                  </p>
                                  {(c.unread_count ?? 0) > 0 && (
                                    <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-none text-white ring-1 ring-white/25">
                                      {(c.unread_count ?? 0) > 99
                                        ? "99+"
                                        : c.unread_count}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                aria-label={`Options for ${c.full_name}`}
                                aria-haspopup="menu"
                                aria-expanded={msgMenuId === `contact-${c.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (msgMenuId === `contact-${c.id}`) {
                                    setMsgMenuId(null);
                                    return;
                                  }
                                  const rect =
                                    e.currentTarget.getBoundingClientRect();
                                  setMsgMenuAnchor({
                                    trigger: e.currentTarget,
                                    top: rect.top,
                                    bottom: rect.bottom,
                                    left: rect.left,
                                    right: rect.right,
                                  });
                                  setMsgMenuId(`contact-${c.id}`);
                                }}
                                className={`w-7 h-7 rounded-lg flex items-center justify-center ${T.text3} hover:bg-white/10 shrink-0`}
                              >
                                <MoreVertical size={14} />
                              </button>
                            </motion.div>
                            </SwipeableConversationRow>
                          ))}
                      {chatMenuContact && msgMenuAnchor && (
                          <AnchoredMenu
                            anchor={msgMenuAnchor}
                            onClose={closeRowMenu}
                            panelClassName={`${T.msgMenuBg} ${chatMenuTextCls}`}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu();
                                void toggleConversationUnread(chatMenuContact);
                              }}
                              className={chatMenuItemCls}
                            >
                              {(chatMenuContact.unread_count ?? 0) > 0 ? (
                                <>
                                  <MailOpen size={14} className="shrink-0" />
                                  Mark as read
                                </>
                              ) : (
                                <>
                                  <Bell size={14} className="shrink-0" />
                                  Mark as unread
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                void toggleMute(chatMenuContact);
                                closeRowMenu();
                              }}
                              className={chatMenuItemCls}
                            >
                              {mutedChats.has(chatMenuContact.id) ? (
                                <>
                                  <Volume2 size={14} className="shrink-0" />
                                  Unmute
                                </>
                              ) : (
                                <>
                                  <VolumeX size={14} className="shrink-0" />
                                  Mute
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                void toggleHideChat(chatMenuContact);
                                closeRowMenu();
                              }}
                              className={chatMenuItemCls}
                            >
                              <EyeOff size={14} className="shrink-0" />
                              Hide Chat
                            </button>
                            <div className={chatMenuDividerCls} />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu();
                                deleteConversation(chatMenuContact);
                              }}
                              className={chatMenuDangerCls}
                            >
                              <Trash2 size={14} className="shrink-0" />
                              Delete
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu();
                                void blockContact(chatMenuContact);
                              }}
                              className={chatMenuDangerCls}
                            >
                              <Ban size={14} className="shrink-0" />
                              Block
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu();
                                void unfriendContact(chatMenuContact);
                              }}
                              className={chatMenuDangerCls}
                            >
                              <UserX size={14} className="shrink-0" />
                              Unfriend
                            </button>
                          </AnchoredMenu>
                      )}
                    </>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ════ FULL-SCREEN CHAT ════════════════════════════════════════ */}
            {bottomTab === "chat" && selectedUser && (
              <div className="relative flex h-full w-full overflow-hidden flex-col">
                <audio
                  ref={chatMusicAudioRef}
                  hidden
                  preload="auto"
                  onLoadedMetadata={syncPendingChatMusic}
                  onDurationChange={(event) =>
                    setChatMusicDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)
                  }
                  onTimeUpdate={(event) => setChatMusicTime(event.currentTarget.currentTime)}
                  onEnded={() => {
                    setChatMusicPlaying(false);
                    publishChatMusicState(false);
                  }}
                />
                {/* ── Theme Background Layers ──────────────────────────────── */}
                {theme === "maroon" && (
                  <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                    <div className="absolute inset-0" style={{ backgroundImage:"radial-gradient(circle,rgba(255,255,255,0.04) 1px,transparent 1px)", backgroundSize:"18px 18px" }} />
                    <div className="absolute" style={{ top:"6%", right:"10%", width:130, height:130, borderRadius:"50%", background:"radial-gradient(circle,rgba(255,255,220,0.10) 0%,transparent 70%)", boxShadow:"0 0 80px 35px rgba(255,255,200,0.04)" }} />
                    <div className="absolute top-0 left-0 right-0" style={{ height:"35%", background:"linear-gradient(to bottom,rgba(43,11,22,0.55),transparent)" }} />
                    <div className="absolute bottom-0 left-0 right-0" style={{ height:"30%", background:"linear-gradient(to top,rgba(43,11,22,0.50),transparent)" }} />
                    <div className="absolute" style={{ bottom:"12%", left:"-6%", width:220, height:220, borderRadius:"50%", background:"radial-gradient(circle,rgba(30,94,255,0.09) 0%,transparent 70%)" }} />
                    <div className="absolute" style={{ top:"18%", right:"-6%", width:180, height:180, borderRadius:"50%", background:"radial-gradient(circle,rgba(227,255,0,0.06) 0%,transparent 70%)" }} />
                    <svg className="absolute bottom-0 left-0 w-full" viewBox="0 0 390 70" preserveAspectRatio="xMidYMax meet" fill="white" style={{ opacity:0.07 }}>
                      <path d="M0,70 L0,48 L12,48 L12,38 L22,38 L22,30 L28,30 L28,38 L38,38 L38,48 L50,48 L50,32 L60,32 L60,22 L66,22 L66,16 L72,16 L72,22 L82,22 L82,32 L92,32 L92,42 L104,42 L104,35 L114,35 L114,28 L120,28 L120,35 L130,35 L130,48 L142,48 L142,36 L152,36 L152,24 L158,24 L158,36 L168,36 L168,48 L180,48 L180,38 L192,38 L192,28 L198,28 L198,18 L204,18 L204,28 L210,28 L210,38 L222,38 L222,48 L234,48 L234,40 L244,40 L244,30 L250,30 L250,20 L256,20 L256,30 L262,30 L262,40 L274,40 L274,50 L286,50 L286,42 L296,42 L296,32 L302,32 L302,42 L312,42 L312,50 L324,50 L324,44 L334,44 L334,36 L340,36 L340,26 L346,26 L346,36 L356,36 L356,44 L368,44 L368,50 L380,50 L380,44 L390,44 L390,70 Z" />
                    </svg>
                    <div className="absolute inset-0" style={{ background:"radial-gradient(ellipse at 50% 50%,transparent 42%,rgba(5,5,5,0.45) 100%)" }} />
                  </div>
                )}
                {theme === "comic" && (
                  <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                    {/* Sun glow — top left */}
                    <div className="absolute" style={{ top:"-15%", left:"-10%", width:320, height:320, borderRadius:"50%", background:"radial-gradient(circle,rgba(255,230,50,0.30) 0%,rgba(255,200,30,0.10) 45%,transparent 70%)" }} />
                    {/* Sun rays */}
                    <div className="absolute" style={{ top:"-22%", left:"-18%", width:430, height:430, borderRadius:"50%", background:"conic-gradient(from 0deg,transparent 0deg,rgba(255,220,30,0.06) 12deg,transparent 24deg,rgba(255,220,30,0.06) 36deg,transparent 48deg,rgba(255,220,30,0.06) 60deg,transparent 72deg,rgba(255,220,30,0.06) 84deg,transparent 96deg,rgba(255,220,30,0.06) 108deg,transparent 120deg,rgba(255,220,30,0.06) 132deg,transparent 144deg,rgba(255,220,30,0.06) 156deg,transparent 168deg,rgba(255,220,30,0.06) 180deg,transparent 192deg,rgba(255,220,30,0.06) 204deg,transparent 216deg,rgba(255,220,30,0.06) 228deg,transparent 240deg,rgba(255,220,30,0.06) 252deg,transparent 264deg,rgba(255,220,30,0.06) 276deg,transparent 288deg,rgba(255,220,30,0.06) 300deg,transparent 312deg,rgba(255,220,30,0.06) 324deg,transparent 336deg,rgba(255,220,30,0.06) 348deg,transparent 360deg)" }} />
                    {/* Comic clouds */}
                    <svg className="absolute" style={{ top:"8%", right:"12%", opacity:0.45, width:110 }} viewBox="0 0 110 55" fill="white">
                      <ellipse cx="55" cy="40" rx="44" ry="18" /><ellipse cx="38" cy="30" rx="24" ry="20" /><ellipse cx="72" cy="29" rx="26" ry="18" /><ellipse cx="55" cy="22" rx="20" ry="16" />
                    </svg>
                    <svg className="absolute" style={{ top:"20%", left:"18%", opacity:0.30, width:75 }} viewBox="0 0 75 40" fill="white">
                      <ellipse cx="37" cy="28" rx="30" ry="14" /><ellipse cx="25" cy="22" rx="17" ry="14" /><ellipse cx="50" cy="21" rx="18" ry="12" />
                    </svg>
                    {/* Halftone dots — corners only */}
                    <div className="absolute top-0 left-0 w-36 h-36" style={{ backgroundImage:"radial-gradient(circle,rgba(0,102,255,0.13) 1.5px,transparent 1.5px)", backgroundSize:"13px 13px" }} />
                    <div className="absolute top-0 right-0 w-36 h-36" style={{ backgroundImage:"radial-gradient(circle,rgba(0,102,255,0.13) 1.5px,transparent 1.5px)", backgroundSize:"13px 13px" }} />
                    <div className="absolute bottom-0 left-0 w-36 h-36" style={{ backgroundImage:"radial-gradient(circle,rgba(0,102,255,0.13) 1.5px,transparent 1.5px)", backgroundSize:"13px 13px" }} />
                    <div className="absolute bottom-0 right-0 w-36 h-36" style={{ backgroundImage:"radial-gradient(circle,rgba(0,102,255,0.13) 1.5px,transparent 1.5px)", backgroundSize:"13px 13px" }} />
                    {/* City skyline — dark, 15% opacity */}
                    <svg className="absolute bottom-0 left-0 w-full" viewBox="0 0 390 80" preserveAspectRatio="xMidYMax meet" fill="rgba(25,40,100,0.15)">
                      <path d="M0,80 L0,55 L12,55 L12,44 L22,44 L22,34 L28,34 L28,44 L38,44 L38,55 L50,55 L50,38 L60,38 L60,26 L66,26 L66,18 L72,18 L72,26 L82,26 L82,38 L92,38 L92,50 L104,50 L104,40 L114,40 L114,30 L120,30 L120,40 L130,40 L130,55 L142,55 L142,42 L152,42 L152,28 L158,28 L158,42 L168,42 L168,55 L180,55 L180,44 L192,44 L192,32 L198,32 L198,20 L204,20 L204,32 L210,32 L210,44 L222,44 L222,55 L234,55 L234,46 L244,46 L244,34 L250,34 L250,22 L256,22 L256,34 L262,34 L262,46 L274,46 L274,58 L286,58 L286,48 L296,48 L296,36 L302,36 L302,48 L312,48 L312,58 L324,58 L324,50 L334,50 L334,40 L340,40 L340,28 L346,28 L346,40 L356,40 L356,50 L368,50 L368,58 L380,58 L380,50 L390,50 L390,80 Z" />
                    </svg>
                    {/* Faded BOOM / YEAH comic text */}
                    <div className="absolute select-none pointer-events-none" style={{ top:"28%", left:"4%", opacity:0.09, fontSize:72, fontWeight:900, color:"#0066FF", fontStyle:"italic", transform:"rotate(-12deg)", letterSpacing:-2 }}>BOOM!</div>
                    <div className="absolute select-none pointer-events-none" style={{ bottom:"28%", right:"2%", opacity:0.09, fontSize:56, fontWeight:900, color:"#FF3366", fontStyle:"italic", transform:"rotate(9deg)", letterSpacing:-1 }}>YEAH!</div>
                    {/* Stars / sparkles */}
                    <div className="absolute select-none pointer-events-none" style={{ top:"14%", right:"28%", fontSize:14, opacity:0.55 }}>✦</div>
                    <div className="absolute select-none pointer-events-none" style={{ top:"40%", left:"8%", fontSize:10, opacity:0.40 }}>✦</div>
                    <div className="absolute select-none pointer-events-none" style={{ top:"62%", right:"14%", fontSize:12, opacity:0.40 }}>✦</div>
                    <div className="absolute select-none pointer-events-none" style={{ bottom:"18%", left:"32%", fontSize:9, opacity:0.35 }}>✦</div>
                    {/* Vignette */}
                    <div className="absolute inset-0" style={{ background:"radial-gradient(ellipse at 50% 50%,transparent 50%,rgba(186,230,255,0.25) 100%)" }} />
                  </div>
                )}
                {/* Top Bar */}
                <div
                  className={`relative z-50 flex w-full flex-nowrap items-center justify-between gap-1 px-2 py-1.5 border-b ${T.topbar} ${T.divider} shrink-0 sm:gap-1.5 sm:px-3`}
                >
                  <button
                    onClick={() => {
                      setSelectedUser(null);
                      setMessages([]);
                      setShowChatSearch(false);
                      setChatSearch("");
                      setShowEmojiGrid(false);
                      setShowChatMenu(false);
                      setShowCallMenu(false);
                    }}
                    className={`h-7 w-7 shrink-0 rounded-lg bg-white/10 border ${T.divider} flex items-center justify-center ${T.text1} hover:bg-white/20 active:scale-90 transition-all sm:h-8 sm:w-8 sm:rounded-xl`}
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div
                    className="flex min-w-0 flex-1 items-center gap-1.5 cursor-pointer sm:gap-2"
                    onClick={() => {
                      openProfile?.(selectedUser.id);
                      handlePanicUnlock();
                    }}
                  >
                    <div className="shrink-0">
                      <Avatar
                        url={selectedUser.avatar_url}
                        name={selectedUser.full_name}
                        size="xs"
                        online={onlineUsers.has(selectedUser.id)}
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <p
                        title={selectedUser.full_name}
                        className={`min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[clamp(0.625rem,3.5vw,0.875rem)] font-black leading-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:text-sm ${T.text1}`}
                      >
                        {selectedUser.full_name}
                      </p>
                      {isOtherTyping ? (
                        <span
                          title="Typing"
                          aria-label="Typing"
                          className="flex shrink-0 items-center gap-[3px]"
                        >
                            {[0, 1, 2].map((i) => (
                              <span
                                key={i}
                                className="w-1 h-1 rounded-full bg-emerald-400 inline-block"
                                style={{
                                  animation: `bounce 1s ${i * 0.2}s infinite`,
                                }}
                              />
                            ))}
                        </span>
                      ) : (
                        <span
                          title={onlineUsers.has(selectedUser.id) ? "Online" : "Offline"}
                          aria-label={onlineUsers.has(selectedUser.id) ? "Online" : "Offline"}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${onlineUsers.has(selectedUser.id) ? "bg-green-400" : "bg-white/40"}`}
                        >
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
                    <button
                      onClick={() => {
                        setShowChatSearch(!showChatSearch);
                        setShowCallMenu(false);
                        setShowChatMenu(false);
                      }}
                      className={`h-7 w-7 shrink-0 rounded-lg bg-white/10 border ${T.divider} flex items-center justify-center ${T.text1} hover:bg-white/20 sm:h-8 sm:w-8`}
                      aria-label={showChatSearch ? "Close chat search" : "Search this chat"}
                    >
                      <Search size={14} />
                    </button>
                  {/* Unified audio/video call menu */}
                  <div className="relative z-[60] shrink-0">
                    <button
                      type="button"
                      aria-label="Call options"
                      aria-haspopup="menu"
                      aria-expanded={showCallMenu}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowChatMenu(false);
                        setShowCallMenu((open) => !open);
                      }}
                      className={`flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-lg bg-white/10 border px-1 ${T.divider} ${T.accentText} hover:bg-white/20 active:scale-90 transition-all sm:h-8 sm:min-w-8 sm:gap-1 sm:px-1.5`}
                    >
                      <Phone size={13} />
                      <ChevronDown size={10} />
                    </button>
                    <AnimatePresence>
                      {showCallMenu && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.95, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.95, y: 4 }}
                          role="menu"
                          className={`absolute right-0 top-full z-[9999] mt-2 min-w-[160px] overflow-hidden rounded-xl border shadow-2xl ${T.msgMenuBg} text-white`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setShowCallMenu(false);
                              toast.info("🔊 Voice call — coming soon!");
                            }}
                            className={`flex w-full items-center gap-2 px-4 py-3 text-sm font-bold hover:bg-white/8 ${T.text1}`}
                          >
                            <Phone size={15} /> Audio Call
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setShowCallMenu(false);
                              toast.info("📹 Video call — coming soon!");
                            }}
                            className={`flex w-full items-center gap-2 px-4 py-3 text-sm font-bold hover:bg-white/8 ${T.text1}`}
                          >
                            <VideoIcon size={15} /> Video Call
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowChatSearch(false);
                      setShowCallMenu(false);
                      setShowChatMenu(false);
                      setShowSongLibrary(true);
                    }}
                    aria-label="Open shared song library"
                    aria-haspopup="dialog"
                    className={`h-7 w-7 shrink-0 rounded-lg bg-white/10 border ${T.divider} flex items-center justify-center ${T.text1} hover:bg-white/20 active:scale-90 transition-all sm:h-8 sm:w-8`}
                  >
                    <img
                      src="https://flicksindiacdn.b-cdn.net/icon/record.png"
                      alt="Music"
                      className={`w-5 h-5 ${chatMusicPlaying ? "animate-spin" : ""} drop-shadow-sm`}
                    />
                  </button>
                  {/* Panic toggle */}
                  <button
                    onClick={() => setPanicMode((p) => !p)}
                    title="Panic Mode"
                    aria-label={panicMode ? "Turn off panic mode" : "Panic mode"}
                    className={`h-7 w-7 shrink-0 rounded-lg border flex items-center justify-center text-xs transition-all hover:bg-white/20 sm:h-8 sm:w-8 sm:text-sm ${panicMode ? "bg-red-500/30 border-red-400/40 animate-pulse" : `bg-white/5 ${T.divider}`}`}
                  >
                    🔴
                  </button>
                  {/* 3-dot chat menu */}
                  <div className="relative z-[60] shrink-0">
                    <button
                      type="button"
                      aria-label="Chat options"
                      aria-haspopup="menu"
                      aria-expanded={showChatMenu}
                      onClick={() => {
                        setShowCallMenu(false);
                        setShowChatMenu((open) => !open);
                      }}
                      className={`h-7 w-7 rounded-lg bg-white/10 border ${T.divider} flex items-center justify-center ${T.text1} hover:bg-white/20 sm:h-8 sm:w-8`}
                    >
                      <MoreVertical size={16} />
                    </button>
                    <AnimatePresence>
                      {showChatMenu && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.9, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.9, y: 4 }}
                          role="menu"
                          className={`absolute right-0 top-full z-[9999] mt-2 rounded-2xl border shadow-2xl overflow-hidden min-w-[170px] ${T.msgMenuBg} text-[#2c1810]`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => {
                              // Mark every current message as "deleted for me" so the
                              // 3-second polling fallback never re-adds them from DB
                              messages.forEach((m) => rememberDeletedMessage(m.id));
                              setMessages([]);
                              setShowChatMenu(false);
                              toast.success("Chat wiped locally 🧽");
                            }}
                            className={`flex items-center gap-2 w-full px-4 py-3 text-sm font-bold hover:bg-white/8 ${T.text1}`}
                          >
                            🧽 Wipe Chat
                          </button>
                          <button
                            onClick={() => {
                              if (selectedUser) {
                                void toggleHideChat(selectedUser);
                                setSelectedUser(null);
                                setMessages([]);
                                setShowChatMenu(false);
                              }
                            }}
                            className={`flex items-center gap-2 w-full px-4 py-3 text-sm font-bold hover:bg-white/8 ${T.text1}`}
                          >
                            🙈 Hide Chat
                          </button>
                          {friendshipMap.get(selectedUser.id)?.status === "accepted" && (
                            <button
                              disabled={actionLoading === friendshipMap.get(selectedUser.id)?.id}
                              onClick={async () => {
                                const friendship = friendshipMap.get(selectedUser.id);
                                if (!friendship || friendship.status !== "accepted") return;
                                setActionLoading(friendship.id);
                                try {
                                  const { error } = await supabase
                                    .from("friendships")
                                    .delete()
                                    .eq("id", friendship.id);
                                  if (error) {
                                    toast.error("Could not disconnect this connection.");
                                    return;
                                  }
                                  await Promise.all([fetchFriendships(), fetchContacts(true)]);
                                  void toggleHideChat(selectedUser);
                                  setSelectedUser(null);
                                  setMessages([]);
                                  setShowChatMenu(false);
                                  toast.success("Connection removed.");
                                } finally {
                                  setActionLoading("");
                                }
                              }}
                              className="flex w-full items-center gap-2 px-4 py-3 text-sm font-bold hover:bg-white/8"
                            >
                              <UserX size={15} /> Disconnect
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setPanicMode(true);
                              setShowChatMenu(false);
                            }}
                            className="flex items-center gap-2 w-full px-4 py-3 text-sm font-bold text-stone-700 hover:bg-white/8"
                          >
                            🖕 Panic Mode
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  </div>
                </div>

                <AnimatePresence>
                  {showSongLibrary && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
                      role="presentation"
                      onClick={() => setShowSongLibrary(false)}
                    >
                      <motion.section
                        initial={{ opacity: 0, y: 16, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 12, scale: 0.98 }}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="chat-song-library-title"
                        className="flex max-h-[min(80dvh,680px)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#17131d] text-white shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                          <div>
                            <h2 id="chat-song-library-title" className="text-sm font-black">
                              Shared song library
                            </h2>
                            <p className="mt-0.5 text-[11px] text-white/50">
                              Listen together in this chat
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowSongLibrary(false)}
                            aria-label="Close song library"
                            className="grid h-8 w-8 place-items-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white"
                          >
                            <X size={17} />
                          </button>
                        </div>

                        {selectedChatTrack && (
                          <div className="border-b border-white/10 px-4 py-3">
                            <div className="flex items-center gap-3">
                              <Disc3 className={`shrink-0 text-fuchsia-300 ${chatMusicPlaying ? "animate-spin" : ""}`} size={24} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold">{selectedChatTrack.title}</p>
                                <p className="truncate text-xs text-white/50">{selectedChatTrack.artist}</p>
                              </div>
                              <button
                                type="button"
                                onClick={toggleChatMusicPlayback}
                                aria-label={chatMusicPlaying ? "Pause shared music" : "Play shared music"}
                                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fuchsia-500 text-white hover:bg-fuchsia-400"
                              >
                                {chatMusicPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                              </button>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={chatMusicDuration || 0}
                              step={0.01}
                              value={Math.min(chatMusicTime, chatMusicDuration || chatMusicTime)}
                              disabled={!chatMusicDuration}
                              aria-label="Seek shared music"
                              onChange={(event) => seekChatMusic(Number(event.target.value))}
                              onPointerUp={finishChatMusicSeek}
                              onKeyUp={finishChatMusicSeek}
                              className="mt-3 w-full accent-fuchsia-400 disabled:opacity-40"
                            />
                            <div className="flex justify-between text-[10px] tabular-nums text-white/40">
                              <span>{formatMusicTime(chatMusicTime)}</span>
                              <span>{formatMusicTime(chatMusicDuration)}</span>
                            </div>
                          </div>
                        )}

                        <div className="min-h-0 flex-1 overflow-y-auto p-2">
                          {loadingSongLibrary ? (
                            <div className="flex items-center justify-center gap-2 py-10 text-sm text-white/55">
                              <Loader2 size={16} className="animate-spin" /> Loading songs…
                            </div>
                          ) : songLibraryError ? (
                            <div className="px-4 py-8 text-center text-sm text-rose-200">
                              {songLibraryError}
                            </div>
                          ) : songLibrary.length === 0 ? (
                            <p className="px-4 py-8 text-center text-sm text-white/50">
                              No songs are available yet.
                            </p>
                          ) : (
                            songLibrary.map((track) => (
                              <div
                                key={track.id}
                                className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.06]"
                              >
                                <Music size={17} className="shrink-0 text-fuchsia-300" />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-bold">{track.title}</p>
                                  <p className="truncate text-xs text-white/50">{track.artist}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => selectChatMusicTrack(track)}
                                  className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-fuchsia-500"
                                >
                                  {selectedChatTrack?.id === track.id && chatMusicPlaying ? "Playing" : "Select & Play"}
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.section>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* In-chat search */}

                <AnimatePresence>
                  {showChatSearch && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className={`px-4 py-2 border-b overflow-hidden ${T.divider}`}
                    >
                      <div className="relative">
                        <Search
                          size={13}
                          className={`absolute left-3 top-1/2 -translate-y-1/2 ${T.text3}`}
                        />
                        <input
                          autoFocus
                          type="text"
                          placeholder="Search in conversation..."
                          value={chatSearch}
                          onChange={(e) => setChatSearch(e.target.value)}
                          className={`w-full rounded-2xl pl-9 pr-4 py-2 text-sm font-semibold outline-none border ${T.searchBg}`}
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Messages */}
                {(
                  <div
                    className={`relative flex min-h-0 flex-1 flex-col overflow-hidden ${theme === "dairy-notebook" ? "diary-desk" : ""}`}
                  >
                    {theme === "dairy-notebook" && (
                      <div className="diary-spine hidden md:block" aria-hidden="true">
                        {DIARY_RINGS.map((i) => (
                          <div key={i} className="diary-ring-row" style={{ top: i * 30 }}>
                            <span className="diary-hole diary-hole-l" />
                            <span className="diary-coil" />
                            <span className="diary-hole diary-hole-r" />
                          </div>
                        ))}
                      </div>
                    )}
                    {theme === "dairy-notebook" && (
                      <div className="diary-spine-top flex md:hidden" aria-hidden="true">
                        {DIARY_RINGS.slice(0, 16).map((i) => (
                          <span key={i} className="diary-top-ring" />
                        ))}
                      </div>
                    )}
                    <div
                      ref={messagesPaneRef}
                      className={`chat-scroll-pane flex min-h-0 flex-1 flex-col items-stretch overflow-y-auto ${
                        theme === "dairy-notebook"
                          ? "diary-mobile-page px-2 pt-11 pb-4 md:px-0 md:pt-2"
                          : "w-full pr-2 scroll-smooth"
                      }`}
                    >
                      {hasOlderMessages && (
                        <div className="absolute left-0 right-0 top-2 z-10 flex justify-center pointer-events-none">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void loadOlderMessages();
                            }}
                            disabled={loadingOlderMessages}
                            className={`pointer-events-auto rounded-full px-3 py-1 text-[11px] font-bold border ${T.divider} ${T.text1} bg-black/30 backdrop-blur-sm disabled:opacity-50`}
                          >
                            {loadingOlderMessages ? "Loading older…" : "Load older messages"}
                          </button>
                        </div>
                      )}
                      {loadingMessages ? (
                        <div className="flex items-center justify-center py-10">
                          <Loader2 size={20} className={`animate-spin ${T.text3}`} />
                        </div>
                      ) : filteredMessages.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                          <p className="text-5xl">🫶</p>
                          <p className={`text-base font-black ${T.text1}`}>
                            {chatSearch ? "No messages found" : `Hello ${selectedUser?.full_name?.split(" ")[0] || "there"}. It is good to connect with you.`}
                          </p>
                          <p className={`text-xs ${T.text3}`}>{chatSearch ? "" : "Pehla message bhejo!"}</p>
                        </div>
                      ) : (() => {
                        const renderMsg = (msg: Message) => {
                          const isMine =
                            String(msg.sender_id || "").trim() ===
                            String(userId || "").trim();
                          const quotedMsg = msg.reply_to_id
                            ? messages.find((m) => m.id === msg.reply_to_id)
                            : null;
                          return (
                            <motion.div
                              key={msg.id}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                drag="x"
                                dragConstraints={{ left: 0, right: 64 }}
                                dragElastic={{ left: 0, right: 0.25 }}
                                dragDirectionLock
                                onDragStart={clearLongPressTimer}
                                onDragEnd={(_e, info) => {
                                  if (info.offset.x > 48) {
                                    setReplyTo(msg);
                                    setMsgMenuId(null);
                                  }
                                }}
                                className={`flex w-full ${isMine ? "justify-end" : "justify-start"} group relative select-none`}
                                style={{ cursor: "default" }}
                              >
                                <div className="relative max-w-[78%]">
                                  {quotedMsg && (
                                    <div className={`mb-1 px-3 py-1.5 rounded-xl border-l-4 max-w-full ${theme === "dairy-notebook" ? "border-[#8b2f39] bg-[#f3e7cf]" : "border-blue-400 bg-white/8 backdrop-blur-sm"}`}>
                                      <p className="text-[10px] font-black text-blue-400 mb-0.5">
                                        {quotedMsg.sender_id === userId ? "You" : selectedUser?.full_name?.split(" ")[0]}
                                      </p>
                                      <p className={`text-[11px] font-semibold truncate ${T.text3}`}>
                                        {quotedMsg.content || "📎 Media"}
                                      </p>
                                    </div>
                                  )}
                                  <div className={theme === "comic" ? "relative overflow-visible" : ""}>
                                    {theme === "comic" && isMine && (
                                      <div className="absolute inset-0 rounded-[20px] pointer-events-none overflow-hidden" style={{ backgroundImage:"radial-gradient(circle,rgba(0,0,0,0.06) 1px,transparent 1px)", backgroundSize:"7px 7px", zIndex:1 }} />
                                    )}
                                    <div
                                      className={theme === "dairy-notebook" ? `diary-scrap ${isMine ? "diary-ink-out" : "diary-ink-in"}` : `px-4 py-2.5 ${theme === "comic" ? "rounded-[20px]" : "rounded-2xl"} ${isMine ? `${T.bubbleSent}${theme !== "comic" ? " rounded-tr-sm" : ""}` : `${T.bubbleRecv}${theme !== "comic" ? " rounded-tl-sm" : ""}`}`}
                                      onPointerDown={(e) => startLongPress(msg, e)}
                                      onPointerMove={moveLongPress}
                                      onPointerUp={(e) => endLongPress(msg, e)}
                                      onPointerCancel={clearLongPressTimer}
                                      onPointerLeave={clearLongPressTimer}
                                      onContextMenu={(e) => e.preventDefault()}
                                      style={{ touchAction: "pan-y" }}
                                    >
                                      {editingMsg?.id === msg.id ? (
                                        <div
                                          className="flex min-w-[190px] flex-col gap-2"
                                          onPointerDown={(e) => e.stopPropagation()}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                        >
                                          <textarea
                                            autoFocus
                                            value={editingMsg.draft}
                                            onChange={(e) =>
                                              setEditingMsg((prev) =>
                                                prev ? { ...prev, draft: e.target.value } : prev,
                                              )
                                            }
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                void saveMsgEdit();
                                              } else if (e.key === "Escape") {
                                                e.preventDefault();
                                                setEditingMsg(null);
                                              }
                                            }}
                                            rows={2}
                                            className="w-full resize-none rounded-lg bg-black/20 px-2 py-1.5 text-sm font-medium text-inherit outline-none ring-1 ring-white/20 focus:ring-white/40"
                                          />
                                          <div className="flex justify-end gap-2">
                                            <button
                                              type="button"
                                              onClick={() => setEditingMsg(null)}
                                              className="rounded-full px-3 py-1 text-[11px] font-bold bg-black/20 hover:bg-black/30"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => void saveMsgEdit()}
                                              disabled={!editingMsg.draft.trim()}
                                              className="rounded-full px-3 py-1 text-[11px] font-bold bg-blue-500 text-white disabled:opacity-40"
                                            >
                                              Save
                                            </button>
                                          </div>
                                        </div>
                                      ) : msg.media_url && msg.media_type ? (
                                        stickerTypes.includes(msg.media_type) ? (
                                          <img
                                            src={msg.media_url}
                                            alt={`Sticker: ${msg.media_type}`}
                                            className="max-w-[220px] rounded-2xl object-cover cursor-pointer shadow-lg"
                                          />
                                        ) : (
                                          <MediaBubble url={msg.media_url} type={msg.media_type} />
                                        )
                                      ) : (
                                        <>
                                          {(() => {
                                            const parsed = parseMessage(msg.content || "");
                                            if (parsed.sticker) {
                                              return <ChatSticker type={parsed.sticker} originalText={parsed.originalText} isEdited={msg.is_edited} />;
                                            }
                                            return (
                                              <>
                                                <p className={theme === "dairy-notebook" ? "diary-hand break-words whitespace-pre-wrap" : "text-sm font-medium leading-snug break-words"}>{msg.content}</p>
                                                {msg.is_edited && <p className="text-[10px] opacity-40 italic mt-0.5">(edited)</p>}
                                              </>
                                            );
                                          })()}
                                        </>
                                      )}
                                      <p className={theme === "dairy-notebook" ? "diary-stamp mt-0.5 flex items-center justify-end gap-1 text-right" : `text-[10px] mt-0.5 font-medium ${isMine ? (theme === "comic" ? "text-white/60" : "text-white/50") : T.text3} text-right flex items-center justify-end gap-1`}>
                                        {formatTime(msg.created_at)}
                                        <MessageStatus msg={msg} userId={userId} ink={theme === "dairy-notebook"} />
                                      </p>
                                    </div>
                                  </div>
                                  {isMine && msg.id === (() => {
                                    const lastSeenMsgId = filteredMessages
                                      .filter(m => String(m.sender_id || "").trim() === String(userId || "").trim() && m.seen_at)
                                      .slice(-1)[0]?.id ?? null;
                                    return lastSeenMsgId;
                                  })() && (
                                    <motion.div
                                      initial={{ opacity: 0, y: 6, scale: 0.85 }}
                                      animate={{ opacity: 1, y: 0, scale: 1 }}
                                      transition={{ type: "spring", stiffness: 340, damping: 26 }}
                                      className={`flex flex-col items-end gap-0.5 ${theme === "comic" ? "mt-4" : "mt-1.5"} mr-1`}
                                    >
                                      <span className={`text-[11px] font-semibold tracking-wide ${theme === "comic" ? "text-gray-500" : "text-white/45"}`}>Seen by</span>
                                      <div className="relative">
                                        {selectedUser?.avatar_url ? (
                                          <img src={selectedUser.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover border-[1.5px] border-[#E3FF00]" />
                                        ) : (
                                          <div className="w-8 h-8 rounded-full bg-[#E3FF00]/15 border-[1.5px] border-[#E3FF00] flex items-center justify-center text-[11px] font-black text-[#E3FF00]">
                                            {(selectedUser?.full_name || "?").split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()}
                                          </div>
                                        )}
                                      </div>
                                    </motion.div>
                                  )}
                                  {msgReactions[msg.id] && Object.keys(msgReactions[msg.id]).length > 0 && (
                                    <ReactionBubbles reactions={msgReactions[msg.id]} currentUserId={userId} align={isMine ? "right" : "left"} />
                                  )}
                                </div>
                              </motion.div>
                          );
                        };

                        const diaryDayKey = (iso?: string) =>
                          iso ? new Date(iso).toDateString() : "";

                        const renderDiaryColumn = (list: Message[]) =>
                          list.map((m, i) => (
                            <React.Fragment key={m.id}>
                              {(i === 0 ||
                                diaryDayKey(list[i - 1]?.created_at) !==
                                  diaryDayKey(m.created_at)) && (
                                <DiaryDateDivider iso={m.created_at} />
                              )}
                              {renderMsg(m)}
                            </React.Fragment>
                          ));

                        if (theme === "dairy-notebook") {
                          const myId = String(userId || "").trim();
                          const outgoing = filteredMessages.filter(
                            (m) => String(m.sender_id || "").trim() === myId,
                          );
                          const incoming = filteredMessages.filter(
                            (m) => String(m.sender_id || "").trim() !== myId,
                          );
                          return (
                            <div className="flex w-full flex-1 flex-col">
                              {/* Mobile — single chronological diary page */}
                              <div className="flex w-full flex-1 flex-col gap-2 pl-1 md:hidden">
                                {renderDiaryColumn(filteredMessages)}
                              </div>
                              {/* Desktop — open two-page diary spread */}
                              <div className="hidden w-full flex-1 md:flex md:items-stretch">
                                <div className="diary-page diary-page-left flex flex-1 flex-col gap-2 py-5 pl-11 pr-11">
                                  {renderDiaryColumn(incoming)}
                                </div>
                                <div className="diary-page diary-page-right flex flex-1 flex-col gap-2 py-5 pl-11 pr-11">
                                  {renderDiaryColumn(outgoing)}
                                </div>
                              </div>
                            </div>
                          );
                        }

                        return filteredMessages.map(renderMsg);
                      })()}
                      <div ref={messagesEndRef} />
                    </div>
                  </div>
                )}
                {/* Input */}
                <div className="shrink-0 px-3"
                  style={{
                    background: theme === "dairy-notebook"
                      ? "linear-gradient(to top,rgba(232,208,160,0.98) 0%,rgba(244,228,193,0.86) 100%)"
                      : theme === "comic"
                        ? "linear-gradient(to top,rgba(255,255,255,0.97) 0%,rgba(240,249,255,0.85) 100%)"
                        : "linear-gradient(to top,rgba(5,5,5,0.92) 0%,rgba(5,5,5,0.70) 100%)",
                    backdropFilter: "blur(12px)",
                    WebkitBackdropFilter: "blur(12px)"
                  }}
                >
                  {/* Reply preview bar */}
                  <AnimatePresence>
                    {replyTo && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className={`flex items-center gap-2 px-4 py-2 border-b ${T.divider} ${panelBg}`}
                      >
                        <div className="w-0.5 h-8 rounded-full bg-blue-400 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] font-black text-blue-400">
                            {replyTo.sender_id === userId
                              ? "You"
                              : selectedUser?.full_name?.split(" ")[0]}
                          </p>
                          <p className={`text-[11px] truncate ${T.text3}`}>
                            {replyTo.content || "📎 Media"}
                          </p>
                        </div>
                        <button
                          onClick={() => setReplyTo(null)}
                          className={`w-6 h-6 rounded-full bg-white/10 flex items-center justify-center ${T.text3} hover:bg-white/20`}
                        >
                          <X size={11} />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Emoji grid (input picker) */}
                  <AnimatePresence>
                    {showInputEmoji && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className={`border-b ${T.divider} overflow-hidden`}
                      >
                        <div className="p-3 grid grid-cols-7 gap-1.5">
                          {INPUT_EMOJIS.map((em) => (
                            <button
                              key={em}
                              onClick={() => setNewMessage((prev) => prev + em)}
                              className="w-9 h-9 rounded-xl text-xl flex items-center justify-center hover:bg-white/10 active:scale-90 transition-all"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Pending file preview strip */}
                  <AnimatePresence>
                    {pendingFile && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className={`flex items-center gap-3 px-4 py-2 border-b ${T.divider} ${panelBg}`}
                      >
                        {pendingFile.type.startsWith("image/") &&
                          pendingFilePreview && (
                            <img
                              src={pendingFilePreview}
                              className="w-12 h-12 rounded-xl object-cover shrink-0"
                              decoding="async"
                            />
                          )}
                        {pendingFile.type.startsWith("video/") &&
                          pendingFilePreview && (
                            <video
                              src={pendingFilePreview}
                              className="w-16 h-12 rounded-xl object-cover shrink-0 bg-black"
                              muted
                              playsInline
                              preload="none"
                            />
                          )}
                        {pendingFile.type.startsWith("audio/") && (
                          <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center shrink-0">
                            <Music size={18} className="text-blue-400" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-xs font-bold ${T.text1} truncate`}
                          >
                            {pendingFile.name}
                          </p>
                          <p className={`text-[10px] ${T.text3}`}>
                            {pendingFile.type.startsWith("video/")
                              ? "🎥 Video"
                              : pendingFile.type.startsWith("audio/")
                                ? " 🎵 Audio"
                                : "🖼️ Image"}
                            {" · "}
                            {(pendingFile.size / (1024 * 1024)).toFixed(1)} MB
                          </p>
                        </div>
                        <button
                          onClick={clearPendingFile}
                          className={`w-6 h-6 rounded-full bg-white/10 flex items-center justify-center ${T.text3} hover:bg-red-500/50 transition-colors`}
                        >
                          <X size={11} />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div
                    className="flex items-center gap-2 px-3 rounded-[32px] border border-white/[0.08] mt-2 mb-[max(12px,env(safe-area-inset-bottom))] transition-all duration-300"
                    style={{
                      minHeight: 56,
                      background:
                        theme === "dairy-notebook"
                          ? "rgba(253,251,247,0.97)"
                          : theme === "comic"
                            ? "rgba(255,255,255,0.95)"
                            : "rgba(20,20,20,0.88)",
                      backdropFilter:"blur(20px)",
                      WebkitBackdropFilter:"blur(20px)",
                      boxShadow: inputFocused
                        ? theme === "dairy-notebook"
                          ? "0 6px 24px rgba(90,64,32,0.22), 0 0 0 2px rgba(139,47,57,0.35)"
                          : theme === "comic"
                            ? "0 6px 28px rgba(0,0,0,0.14), 0 0 0 2px rgba(37,211,102,0.35)"
                            : "0 8px 32px rgba(0,0,0,0.6), 0 0 0 1.5px rgba(227,255,0,0.22)"
                        : theme === "dairy-notebook"
                          ? "0 4px 20px rgba(90,64,32,0.16), 0 0 0 1.5px rgba(139,47,57,0.20)"
                          : theme === "comic"
                            ? "0 4px 20px rgba(0,0,0,0.10), 0 0 0 1.5px rgba(0,0,0,0.09)"
                            : "0 8px 32px rgba(0,0,0,0.5), 0 0 0 1px rgba(227,255,0,0.05)"
                    }}
                  >
{/* ── Left buttons — emoji + attach — always visible ── */}
                    <AnimatePresence initial={false}>
                      <motion.div
                        key="left-btns"
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: "auto" }}
                        exit={{ opacity: 0, width: 0 }}
                        transition={{ duration: 0.18, ease: "easeInOut" }}
                        className="flex items-center gap-2 overflow-hidden shrink-0"
                        style={{ willChange: "opacity, width" }}
                      >
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          whileHover={{ scale: 1.05 }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setShowStickerPicker((p) => !p);
                          }}
                          title="Send Sticker"
                          className={`w-9 h-9 rounded-2xl border flex items-center justify-center shrink-0 transition-all relative overflow-hidden ${
                            showStickerPicker
                              ? "bg-gradient-to-br from-pink-500/30 to-purple-500/30 border-pink-400/60 text-pink-300 shadow-md scale-105"
                              : "bg-gradient-to-br from-pink-500/10 to-purple-500/10 border-pink-400/30 text-pink-400 hover:from-pink-500/30 hover:to-purple-500/30 hover:border-pink-400/60 hover:text-pink-300"
                          }`}
                        >
                          {/* Vibrant animated sticker icon with gentle float/pulse */}
<div className="relative z-10">
                            <img
                              src="https://flicksindiacdn.b-cdn.net/icon/thumbs-up.png"
                              alt="Sticker"
                              className="w-5 h-5 drop-shadow-sm gentle-bounce"
                              onError={(e) => {
                                const el = e.currentTarget as HTMLImageElement;
                                el.style.display = "none";
                              }}
                            />


                          </div>
                        </motion.button>
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploadingMedia}
                          className={`w-9 h-9 rounded-2xl border flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors ${pendingFile ? "bg-blue-500 border-blue-400 text-white" : "bg-white/10 border-amber-400/30 text-amber-400 hover:bg-white/20"}`}
                        >
                          {isUploadingMedia ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : (
                            <Paperclip size={15} />
                          )}
                        </button>
                      </motion.div>
                    </AnimatePresence>
                    <input
                      type="file"
                      ref={fileInputRef}
                      className="hidden"
                      onChange={handleMediaUpload}
                      accept="image/*,video/*,audio/*"
                    />
                    {/* ── Textarea — expands on focus ── */}
                    <textarea
                      value={newMessage}
                      onChange={(e) => {
                        setNewMessage(e.target.value);
                        handleTyping();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      placeholder="Type a message..."
                      rows={1}
                      className={`flex-1 rounded-full px-4 py-2.5 text-base font-medium outline-none border resize-none overflow-y-auto transition-all duration-200 ${T.searchBg}`}
                      style={{ maxHeight: inputFocused ? 96 : 52 }}
                    />
                    {/* ── Send button — always visible ── */}
                    <button
                      onClick={() => { sendMessage(); }}
                      disabled={
                        (!newMessage.trim() && !pendingFile) ||
                        isSending ||
                        isUploadingMedia
                      }
                      className={`w-11 h-11 rounded-full flex items-center justify-center ${T.sendBtnText} shrink-0 active:scale-90 disabled:opacity-40 transition-all ${T.accent}`}
                      style={{
                        boxShadow: inputFocused
                          ? theme === "dairy-notebook"
                            ? "0 4px 22px rgba(139,47,57,0.42)"
                            : "0 4px 22px rgba(227,255,0,0.45)"
                          : theme === "dairy-notebook"
                            ? "0 4px 18px rgba(139,47,57,0.28)"
                            : "0 4px 18px rgba(227,255,0,0.30)",
                      }}
                    >
                      {isSending || isUploadingMedia ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Send size={16} />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ════ STORY TAB ══════════════════════════════════════════════ */}
            {bottomTab === "story" && (
              <div className={`flex flex-col flex-1 overflow-hidden`}>
                <div
                  className={`flex items-center justify-between px-5 pt-5 pb-3 border-b ${T.divider} shrink-0`}
                >
                  <div>
                    <p className={`text-xl font-black ${T.text1}`}>Stories</p>
                    <p className={`text-xs font-semibold ${T.text3}`}>
                      24-hour moments
                    </p>
                  </div>
                  <button
                    onClick={onClose}
                    className={`w-8 h-8 rounded-xl ${panelBg} border ${T.divider} flex items-center justify-center ${T.text3}`}
                  >
                    <X size={15} />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-4 py-6">
                  <button
                    onClick={() => storyInputRef.current?.click()}
                    className={`flex items-center gap-4 p-4 rounded-2xl border ${T.divider} bg-white/5 mb-6 w-full hover:bg-white/10 active:scale-98 transition-all`}
                  >
                    <div
                      className={`w-14 h-14 rounded-full border-2 border-dashed ${T.storyRing} flex items-center justify-center text-2xl`}
                    >
                      +
                    </div>
                    <div className="text-left">
                      <p className={`text-base font-black ${T.text1}`}>
                        Add to Your Story
                      </p>
                      <p className={`text-xs ${T.text3}`}>
                        Share a photo with caption & emoji
                      </p>
                    </div>
                  </button>
                  <input
                    ref={storyInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const allFiles = Array.from(e.target.files || []).slice(
                        0,
                        10,
                      );
                      if (allFiles.length === 0) return;
                      const oversized = allFiles.find(
                        (f) =>
                          f.type.startsWith("video/") &&
                          f.size > 30 * 1024 * 1024,
                      );
                      if (oversized) {
                        toast.error("Please shorten your file under 30MB");
                        e.target.value = "";
                        return;
                      }
                      const files = allFiles;
                      clearStoryPreviews();
                      const previews = files.map((f) => URL.createObjectURL(f));
                      setStoryFiles(files);
                      setStoryPreviews(previews);
                      setStoryFile(files[0]);
                      setStoryPreviewUrl(previews[0] || "");
                      setShowStoryEditor(true);
                      e.target.value = "";
                    }}
                  />
                  <p
                    className={`text-[10px] font-black uppercase tracking-widest mb-3 ${T.text3}`}
                  >
                    Recent Stories
                  </p>
                  {loadingStories ? (
                    <div className="flex items-center justify-center py-10">
                      <Loader2
                        size={20}
                        className={`animate-spin ${T.text3}`}
                      />
                    </div>
                  ) : storyGroups.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                      <p className="text-5xl">🔥</p>
                      <p className={`text-base font-black ${T.text3}`}>
                        No stories available. Start the fire! 🔥
                      </p>
                      <p className={`text-xs ${T.text3}`}>
                        Be the first to post a story today
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {storyGroups.map((group, gi) => {
                        const story = group.stories[0];
                        const pName = group.profile?.full_name || "User";
                        const aUrl = group.profile?.avatar_url;
                        return (
                          <motion.button
                            key={group.user_id}
                            onClick={() => {
                              setViewerGroupIdx(gi);
                              setViewerStoryIdx(0);
                              setStoryElapsed(0);
                              storyViewedRef.current.clear();
                              setStoryViewerOpen(true);
                            }}
                            className={`relative h-48 rounded-2xl overflow-hidden border ${T.divider} cursor-pointer`}
                            whileTap={{ scale: 0.97 }}
                          >
                            {story.media_type === "voice" ? (
                              <div
                                className="w-full h-full flex flex-col items-center justify-center gap-2"
                                style={{
                                  background: `linear-gradient(160deg,${_sgradFor(group.user_id)},#0f172a)`,
                                }}
                              >
                                <Mic size={24} className="text-white/80" />
                                <span className="text-white/50 text-xs">
                                  Voice Story
                                </span>
                              </div>
                            ) : story.media_type === "video" ? (
                              <AutoPlayMutedVideo
                                src={getStoryMediaUrl(story.image_url)}
                                className="w-full h-full object-cover"
                                style={{
                                  filter:
                                    STORY_MOOD_FILTER[story.mood ?? ""] ?? "",
                                }}
                                preload="metadata"
                                onError={onStoryMediaError}
                              />
                            ) : (
                              <img
                                src={getStoryMediaUrl(story.image_url)}
                                className="w-full h-full object-cover"
                                style={{
                                  filter:
                                    STORY_MOOD_FILTER[story.mood ?? ""] ?? "",
                                }}
                                decoding="async"
                                onError={onStoryMediaError}
                              />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                            {group.stories.length > 1 && (
                              <div className="absolute top-2 right-2 bg-black/60 rounded-full px-2 py-0.5">
                                <span className="text-white text-[10px] font-black">
                                  {group.stories.length}
                                </span>
                              </div>
                            )}
                            {story.is_help_request && (
                              <div className="absolute top-2 left-2 bg-orange-500 rounded-full px-1.5 py-0.5">
                                <span className="text-white text-[10px] font-black">
                                  🆘
                                </span>
                              </div>
                            )}
                            <div className="absolute top-2 left-2">
                              {aUrl ? (
                                <img
                                  src={aUrl}
                                  className="w-8 h-8 rounded-full object-cover border border-white/60"
                                  decoding="async"
                                  onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                                />
                              ) : (
                                <div
                                  className="w-8 h-8 rounded-full border border-white/60 flex items-center justify-center text-white font-black text-sm"
                                  style={{
                                    background: _sgradFor(group.user_id),
                                  }}
                                >
                                  {pName[0]}
                                </div>
                              )}
                            </div>
                            <div className="absolute bottom-2 left-2 right-2">
                              {story.caption && (
                                <p className="text-white text-xs font-black truncate">
                                  {story.emoji} {story.caption}
                                </p>
                              )}
                              <p className="text-white/60 text-[10px]">
                                {pName.split(" ")[0]}
                              </p>
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ════ ALERT TAB ══════════════════════════════════════════════ */}
            {bottomTab === "alert" && (
              <div className={`flex flex-col flex-1 overflow-hidden`}>
                <div
                  className={`flex items-center justify-between px-5 pt-5 pb-3 border-b ${T.divider} shrink-0`}
                >
                  <div>
                    <p className={`text-xl font-black ${T.text1}`}>Alerts</p>
                    <p className={`text-xs font-semibold ${T.text3}`}>
                      {unreadAlerts} unread
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {alerts.length > 0 && (
                      <button
                        onClick={() =>
                          setAlerts((prev) =>
                            prev.map((a) => ({ ...a, read: true })),
                          )
                        }
                        className={`text-xs font-black px-3 py-1.5 rounded-xl ${T.pill}`}
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      onClick={onClose}
                      className={`w-8 h-8 rounded-xl ${panelBg} border ${T.divider} flex items-center justify-center ${T.text3}`}
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {pendingCount > 0 && (
                    <div
                      className={`mx-4 mt-4 p-4 rounded-2xl border ${T.divider} bg-blue-500/10 cursor-pointer hover:bg-blue-500/20 transition-all`}
                      onClick={() => {
                        setBottomTab("menu");
                        setMenuPanel("requests");
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center">
                          <Users size={18} className="text-blue-400" />
                        </div>
                        <div className="flex-1">
                          <p className={`text-sm font-black ${T.text1}`}>
                            {pendingCount} Friend Request
                            {pendingCount > 1 ? "s" : ""}
                          </p>
                          <p className={`text-xs ${T.text3}`}>Tap to view</p>
                        </div>
                        <span className="w-6 h-6 rounded-full bg-red-500 text-white text-xs font-black flex items-center justify-center">
                          {pendingCount}
                        </span>
                      </div>
                    </div>
                  )}
                  {alerts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-3 text-center px-6">
                      <p className="text-5xl">🔔</p>
                      <p className={`text-base font-black ${T.text3}`}>
                        All clear!
                      </p>
                      <p className={`text-xs ${T.text3}`}>
                        Chat and system notifications appear here
                      </p>
                    </div>
                  ) : (
                    <div className="py-2">
                      {alerts.map((a) => (
                        <div
                          key={a.id}
                          className={`flex items-start gap-3 px-4 py-3.5 hover:bg-white/5 cursor-pointer ${!a.read ? "bg-blue-500/5" : ""}`}
                          onClick={() =>
                            setAlerts((prev) =>
                              prev.map((x) =>
                                x.id === a.id ? { ...x, read: true } : x,
                              ),
                            )
                          }
                        >
                          <div
                            className={`w-2 h-2 rounded-full mt-2 shrink-0 ${a.read ? "bg-transparent" : "bg-blue-400"}`}
                          />
                          <div className="flex-1 min-w-0">
                            <p
                              className={`text-sm font-bold leading-snug ${T.text1}`}
                            >
                              {a.text}
                            </p>
                            <p
                              className={`text-[10px] font-medium mt-0.5 ${T.text3}`}
                            >
                              {a.time}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ════ MENU TAB ════════════════════════════════════════════════ */}
            {bottomTab === "menu" && (
              <div className={`flex flex-col flex-1 overflow-hidden`}>
                <div
                  className={`flex items-center justify-between px-5 pt-5 pb-3 border-b ${T.divider} shrink-0`}
                >
                  <div className="flex items-center gap-2">
                    {menuPanel !== "main" && (
                      <button
                        onClick={() => setMenuPanel("main")}
                        className={`w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center ${T.text1}`}
                      >
                        <ArrowLeft size={16} />
                      </button>
                    )}
                    <div>
                      <p className={`text-xl font-black ${T.text1}`}>
                        {menuPanel === "main"
                          ? "Menu"
                          : menuPanel === "settings"
                            ? "Settings"
                            : menuPanel === "archive"
                              ? "Archive"
                              : "Requests"}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={onClose}
                    className={`w-8 h-8 rounded-xl ${panelBg} border ${T.divider} flex items-center justify-center ${T.text3}`}
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Main menu */}
                {menuPanel === "main" && (
                  <div className="flex-1 overflow-y-auto py-4 px-4 space-y-2">
                    {myProfile && (
                      <div
                        className={`flex items-center gap-4 p-4 rounded-2xl border ${T.divider} ${panelBg} mb-4`}
                      >
                        <Avatar
                          url={myProfile.avatar_url}
                          name={myProfile.full_name}
                          size="lg"
                          online={activeStatus && !isActiveHidden}
                        />
                        <div>
                          <p className={`text-base font-black ${T.text1}`}>
                            {myProfile.full_name}
                          </p>
                          <p className={`text-xs ${T.text3}`}>
                            @{myProfile.username}
                          </p>
                          {myProfile.bio && (
                            <p className={`text-xs mt-0.5 italic ${T.text2}`}>
                              "{myProfile.bio}"
                            </p>
                          )}
                          {myProfile.school && (
                            <p className={`text-xs ${T.text3}`}>
                              🎓 {myProfile.school}
                            </p>
                          )}
                          {myProfile.location && (
                            <p className={`text-xs ${T.text3}`}>
                              📍 {myProfile.location}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                    {[
                      {
                        icon: <Settings size={18} />,
                        label: "Settings",
                        desc: "Bio, school, location, status",
                        action: () => setMenuPanel("settings"),
                      },
                      {
                        icon: <span className="text-base">💕</span>,
                        label: "Love Protect",
                        desc: loveProtectEnabled
                          ? `🔒 Monitoring — ${loveProtectPartnerId ? "Partner linked" : "No partner set"}`
                          : "🔓 Guard your relationship",
                        action: () => setMenuPanel("settings"),
                      },
                      {
                        icon: <Archive size={18} />,
                        label: "Archive",
                        desc: `${archivedContactsList.length} hidden chat${archivedContactsList.length !== 1 ? "s" : ""}`,
                        action: () => setMenuPanel("archive"),
                        badge: 0,
                      },
                      {
                        icon: <Users size={18} />,
                        label: "Message Requests",
                        desc: `${pendingCount} pending`,
                        action: () => setMenuPanel("requests"),
                        badge: pendingCount,
                      },
                      ...(isAdmin
                        ? [
                            {
                              icon: (
                                <Shield size={18} className="text-amber-400" />
                              ),
                              label: "Admin Dashboard",
                              desc: "Moderate users & content",
                              action: () => setShowAdminDashboard(true),
                              badge: 0,
                            },
                          ]
                        : []),
                    ].map((item) => (
                      <button
                        key={item.label}
                        onClick={item.action}
                        className={`flex items-center justify-between w-full p-4 rounded-2xl border ${T.divider} ${panelBg} hover:bg-white/10 transition-all text-left`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center ${T.text2}`}
                          >
                            {item.icon}
                          </div>
                          <div>
                            <p className={`text-sm font-black ${T.text1}`}>
                              {item.label}
                            </p>
                            <p className={`text-[10px] ${T.text3}`}>
                              {item.desc}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {item.badge ? (
                            <span className="w-5 h-5 bg-red-500 rounded-full text-white text-[10px] font-black flex items-center justify-center">
                              {item.badge}
                            </span>
                          ) : null}
                          <ChevronLeft
                            size={14}
                            className={`rotate-180 ${T.text3}`}
                          />
                        </div>
                      </button>
                    ))}
                    <button
                      onClick={onLogout || onClose}
                      className="flex items-center gap-3 w-full p-4 rounded-2xl border border-red-500/20 bg-red-500/5 hover:bg-red-500/10 transition-all text-left mt-4"
                    >
                      <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center text-red-400">
                        <LogOut size={18} />
                      </div>
                      <div>
                        <p className="text-sm font-black text-red-400">
                          Logout
                        </p>
                        <p className={`text-[10px] ${T.text3}`}>
                          Sign out of your account
                        </p>
                      </div>
                    </button>
                  </div>
                )}

                {/* Settings */}
                {menuPanel === "settings" && (
                  <div className="flex-1 overflow-y-auto py-4 px-4 space-y-4">

                    {/* ── Love Protect — FIRST card so it's always visible ──── */}
                    <div
                      className="p-4 rounded-2xl border"
                      style={{
                        borderColor: loveProtectEnabled
                          ? "rgba(244,63,94,0.55)"
                          : "rgba(255,255,255,0.08)",
                        background: loveProtectEnabled
                          ? "linear-gradient(135deg,rgba(244,63,94,0.14) 0%,rgba(131,24,67,0.09) 100%)"
                          : "rgba(255,255,255,0.05)",
                      }}
                    >
                      {/* header row */}
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">💕</span>
                          <div>
                            <p className={`text-sm font-black ${T.text1}`}>
                              Love Protect
                            </p>
                            <p className={`text-[10px] ${T.text3}`}>
                              {loveProtectEnabled
                                ? "🔒 Monitoring active"
                                : "🔓 Protection off"}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            const next = !loveProtectEnabled;
                            setLoveProtectEnabled(next);
                            localStorage.setItem("cx_love_protect", String(next));
                            if (!next) {
                              setLoveProtectPartnerId("");
                              loveProtectPartnerRef.current = "";
                              supabase
                                .from("love_protect_links")
                                .update({ is_active: false })
                                .eq("user_id", userId ?? "")
                                .then(() => {});
                            }
                          }}
                          className={`relative w-12 h-6 rounded-full transition-all border ${loveProtectEnabled ? "bg-pink-500 border-pink-400" : "bg-gray-500 border-gray-400"}`}
                        >
                          <div
                            className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${loveProtectEnabled ? "left-6" : "left-0.5"}`}
                          />
                        </button>
                      </div>

                      {/* Partner search — expands when toggled ON */}
                      <AnimatePresence>
                        {loveProtectEnabled && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <p className={`text-[10px] font-black uppercase tracking-wider mb-1.5 ${T.text3}`}>
                              Search Partner by Name
                            </p>

                            {/* Search input */}
                            <div className="relative mb-2">
                              <input
                                value={lpSearchQuery}
                                onChange={(e) => {
                                  const q = e.target.value;
                                  setLpSearchQuery(q);
                                  // Clear current selection if user edits
                                  if (lpSelectedName && q !== lpSelectedName) {
                                    setLoveProtectPartnerId("");
                                    setLpSelectedName("");
                                    loveProtectPartnerRef.current = "";
                                  }
                                  // Debounced search
                                  if (lpSearchRef.current) clearTimeout(lpSearchRef.current);
                                  if (!q.trim()) { setLpSearchResults([]); return; }
                                  setLpSearchLoading(true);
                                  lpSearchRef.current = setTimeout(async () => {
                                    const { data } = await searchVisibleProfiles(q, 6);
                                    setLpSearchResults(data || []);
                                    setLpSearchLoading(false);
                                  }, 350);
                                }}
                                placeholder="Type your partner's name…"
                                className={`w-full rounded-xl px-3 py-2.5 text-sm font-semibold outline-none border focus:ring-2 focus:ring-pink-500/30 ${T.searchBg}`}
                              />
                              {lpSearchLoading && (
                                <Loader2 size={13} className="absolute right-3 top-3 animate-spin text-pink-400" />
                              )}
                            </div>

                            {/* Search results dropdown */}
                            {lpSearchResults.length > 0 && !loveProtectPartnerId && (
                              <div className={`rounded-xl border ${T.divider} overflow-hidden mb-2`}>
                                {lpSearchResults.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setLoveProtectPartnerId(p.id);
                                      loveProtectPartnerRef.current = p.id;
                                      setLpSelectedName(p.full_name || p.username || "");
                                      setLpSearchQuery(p.full_name || p.username || "");
                                      setLpSearchResults([]);
                                    }}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 hover:bg-pink-500/10 text-left transition-all`}
                                  >
                                    {p.avatar_url ? (
                                      <img src={p.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
                                    ) : (
                                      <div className="w-8 h-8 rounded-full bg-pink-500/20 flex items-center justify-center text-[11px] font-black text-pink-400 shrink-0">
                                        {(p.full_name || p.username || "?")[0].toUpperCase()}
                                      </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                      <p className={`text-sm font-black truncate ${T.text1}`}>{p.full_name || p.username}</p>
                                      <p className={`text-[10px] truncate ${T.text3}`}>@{p.username}</p>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Selected partner chip */}
                            {loveProtectPartnerId && lpSelectedName && (
                              <div className="flex items-center gap-2 mb-2 px-3 py-2 rounded-xl bg-pink-500/10 border border-pink-500/30">
                                <span className="text-pink-400 text-sm">💕</span>
                                <p className={`text-sm font-black flex-1 text-pink-300`}>{lpSelectedName}</p>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLoveProtectPartnerId("");
                                    setLpSelectedName("");
                                    setLpSearchQuery("");
                                    setLpSearchResults([]);
                                    loveProtectPartnerRef.current = "";
                                  }}
                                  className="text-pink-400/60 hover:text-pink-400 transition-colors"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            )}

                            {/* Link button */}
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                const pid = loveProtectPartnerId.trim();
                                if (!pid || !userId) {
                                  toast.error("Please select a partner from the search results first.");
                                  return;
                                }
                                setSavingLoveProtect(true);
                                const { error } = await supabase
                                  .from("love_protect_links")
                                  .upsert(
                                    { user_id: userId, partner_id: pid, is_active: true },
                                    { onConflict: "user_id" },
                                  );
                                setSavingLoveProtect(false);
                                if (error) {
                                  toast.error("Failed to link partner. Please try again.");
                                } else {
                                  setLoveProtectInput(pid);
                                  toast.success("💕 Love Protect linked!");
                                }
                              }}
                              disabled={
                                savingLoveProtect ||
                                !loveProtectPartnerId.trim() ||
                                loveProtectPartnerId.trim() === loveProtectInput
                              }
                              className="w-full py-2.5 rounded-xl text-white font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                              style={{ background: "linear-gradient(135deg,#f43f5e,#be185d)" }}
                            >
                              {savingLoveProtect ? (
                                <><Loader2 size={13} className="animate-spin" /> Linking…</>
                              ) : loveProtectInput && loveProtectPartnerId === loveProtectInput ? (
                                "✅ Linked"
                              ) : (
                                "🔗 Link Partner"
                              )}
                            </button>
                            {/* ── Manual test button ── */}
                            {loveProtectPartnerId && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  console.log("[LoveProtect] Manual test triggered for:", loveProtectPartnerId);
                                  const violated = await checkLoveProtectViolation(loveProtectPartnerId);
                                  console.log("[LoveProtect] Manual test result:", violated);
                                  if (loveProtectTimerRef.current) clearTimeout(loveProtectTimerRef.current);
                                  setLoveProtectAlert(true);
                                  loveProtectTimerRef.current = setTimeout(() => setLoveProtectAlert(false), 15000);
                                  toast.info(violated
                                    ? "💔 Violation detected — alert is now visible!"
                                    : "✅ No violation yet. Alert shown for UI test (check console for DB result)."
                                  );
                                }}
                                className="w-full mt-2 py-2 rounded-xl border border-pink-500/40 text-pink-400 font-black text-xs flex items-center justify-center gap-1.5 hover:bg-pink-500/10 transition-all"
                              >
                                🧪 Test Alert Now
                              </button>
                            )}
                            <p className={`text-[10px] mt-2 leading-relaxed ${T.text3}`}>
                              If your partner sends romantic messages to multiple people within 1 hour, you'll receive a private system alert — no chat content is revealed.
                            </p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div
                      className={`p-4 rounded-2xl border ${T.divider} bg-white/5`}
                    >
                      <p
                        className={`text-xs font-black uppercase tracking-widest mb-3 ${T.text3}`}
                      >
                        Chat Theme
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          ["dairy-notebook", "maroon", "whatsapp", "comic"] as Theme[]
                        ).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setTheme(t); }}
                            className={`py-3 rounded-2xl border-2 transition-all font-black text-xs ${theme === t ? `${theme === "dairy-notebook" ? "border-[#8b2f39] bg-[#8b2f39]/10" : "border-[#E3FF00] bg-[#E3FF00]/10"} ${T.text1}` : `border-transparent ${panelBg} ${T.text3}`}`}
                          >
                            <div className="text-xl mb-1">
                              {THEME_CFG[t].icon}
                            </div>
                            {THEME_CFG[t].label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div
                      className={`p-4 rounded-2xl border ${T.divider} ${panelBg}`}
                    >
                      <p
                        className={`text-xs font-black uppercase tracking-widest mb-3 ${T.text3}`}
                      >
                        Active Status
                      </p>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className={`text-sm font-black ${T.text1}`}>
                            Active Status
                          </p>
                          <p className={`text-xs ${T.text3}`}>
                            {activeStatus && !isActiveHidden
                              ? "You appear Online 🟢"
                              : "You appear Offline 🔴"}
                          </p>
                        </div>
                        <button
                          onClick={() => setActiveStatus(!activeStatus)}
                          className={`relative w-12 h-6 rounded-full transition-all border ${activeStatus && !isActiveHidden ? "bg-green-500 border-green-400" : "bg-gray-500 border-gray-400"}`}
                        >
                          <div
                            className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${activeStatus && !isActiveHidden ? "left-6" : "left-0.5"}`}
                          />
                        </button>
                      </div>
                    </div>

                    <div
                      className={`p-4 rounded-2xl border ${T.divider} ${panelBg}`}
                    >
                      <p
                        className={`text-xs font-black uppercase tracking-widest mb-3 ${T.text3}`}
                      >
                        Notification Sound
                      </p>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className={`text-sm font-black ${T.text1}`}>
                            Message Sounds
                          </p>
                          <p className={`text-xs ${T.text3}`}>
                            {soundEnabled
                              ? "🔊 Sound On — ping on message"
                              : "🔇 Muted — no sound"}
                          </p>
                        </div>
                        <button
                          onClick={() => setSoundEnabled((s) => !s)}
                          className={`relative w-12 h-6 rounded-full transition-all border ${soundEnabled ? "bg-blue-500 border-blue-400" : "bg-gray-500 border-gray-400"}`}
                        >
                          <div
                            className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${soundEnabled ? "left-6" : "left-0.5"}`}
                          />
                        </button>
                      </div>
                    </div>
                    <div
                      className={`p-4 rounded-2xl border ${T.divider} bg-white/5`}
                    >
                      <p
                        className={`text-xs font-black uppercase tracking-widest mb-3 ${T.text3}`}
                      >
                        Personal Info
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            icon: <Info size={14} />,
                            label: "Bio",
                            value: editBio,
                            setter: setEditBio,
                            placeholder: "Write a short bio...",
                          },
                          {
                            icon: <GraduationCap size={14} />,
                            label: "School",
                            value: editSchool,
                            setter: setEditSchool,
                            placeholder: "Your school or college...",
                          },
                          {
                            icon: <MapPin size={14} />,
                            label: "Location",
                            value: editLocation,
                            setter: setEditLocation,
                            placeholder: "City, Country...",
                          },
                        ].map((f) => (
                          <div key={f.label}>
                            <p
                              className={`text-[10px] font-black uppercase tracking-wider mb-1.5 flex items-center gap-1 ${T.text3}`}
                            >
                              {f.icon} {f.label}
                            </p>
                            <input
                              value={f.value}
                              onChange={(e) => f.setter(e.target.value)}
                              placeholder={f.placeholder}
                              className={`w-full rounded-xl px-3 py-2.5 text-sm font-semibold outline-none border focus:ring-2 focus:ring-blue-500/30 ${T.searchBg}`}
                            />
                          </div>
                        ))}
                        <button
                          onClick={saveProfileSettings}
                          disabled={savingProfile}
                          className={`w-full py-3 rounded-2xl text-white font-black text-sm flex items-center justify-center gap-2 disabled:opacity-60 ${T.accent}`}
                        >
                          {savingProfile ? (
                            <>
                              <Loader2 size={14} className="animate-spin" />{" "}
                              Saving...
                            </>
                          ) : (
                            "Save Changes"
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Archive */}
                {menuPanel === "archive" && (
                  <div className="flex-1 overflow-y-auto">
                    {archivedContactsList.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 gap-3 text-center px-6">
                        <p className="text-5xl">📦</p>
                        <p className={`text-base font-black ${T.text3}`}>
                          No hidden chats
                        </p>
                        <p className={`text-xs ${T.text3}`}>
                          Use 3-dot menu on a chat to hide it here
                        </p>
                      </div>
                    ) : (
                      <div className="py-2">
                        <p
                          className={`text-[10px] font-black uppercase tracking-widest px-5 pt-3 pb-1 ${T.text3}`}
                        >
                          Hidden Chats ({archivedContactsList.length})
                        </p>
                        {archivedContactsList.map((c) => (
                          <div
                            key={c.id}
                            className={`flex items-center gap-3 px-4 py-3 ${T.rowHover} cursor-pointer`}
                            onClick={() => {
                              handleSelectContact(c);
                              setBottomTab("chat");
                              setMenuPanel("main");
                            }}
                          >
                            <Avatar url={c.avatar_url} name={c.full_name} />
                            <div className="flex-1 min-w-0">
                              <p
                                className={`truncate text-sm font-black leading-tight ${T.nameText}`}
                              >
                                {c.full_name}
                              </p>
                              <div className="mt-1 flex items-center justify-between gap-1">
                                <p
                                  className={`min-w-0 flex-1 truncate text-xs leading-snug ${(c.unread_count ?? 0) > 0 ? `font-semibold ${T.previewTextUnread}` : T.previewText}`}
                                >
                                  {lastMsgPreview(c) || "No messages"}
                                </p>
                                {(c.unread_count ?? 0) > 0 && (
                                  <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-none text-white ring-1 ring-white/25">
                                    {(c.unread_count ?? 0) > 99
                                      ? "99+"
                                      : c.unread_count}
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void applyChatHidden(c, false);
                              }}
                              className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black ${T.pill}`}
                            >
                              <Eye size={11} /> Unhide
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Requests */}
                {menuPanel === "requests" && (
                  <div className="flex-1 overflow-y-auto">
                    {pendingRequests.length === 0 &&
                    messageRequests.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 gap-3 text-center px-6">
                        <p className="text-5xl">📨</p>
                        <p className={`text-base font-black ${T.text3}`}>
                          No requests
                        </p>
                        <p className={`text-xs ${T.text3}`}>
                          Friend requests and messages from people you don't
                          know appear here
                        </p>
                      </div>
                    ) : (
                      <div className="py-2">
                        {/* Message requests (non-friend chats) */}
                        {messageRequests.length > 0 && (
                          <>
                            <p
                              className={`text-[10px] font-black uppercase tracking-widest px-5 pt-3 pb-1 ${T.text3}`}
                            >
                              Message Requests ({messageRequests.length})
                            </p>
                            {messageRequests.map((c) => (
                              <button
                                key={`mr-${c.id}`}
                                onClick={() => handleSelectContact(c)}
                                className={`w-full flex items-center gap-3 px-4 py-3 ${T.rowHover} text-left`}
                              >
                                <Avatar url={c.avatar_url} name={c.full_name} />
                                <div className="flex-1 min-w-0">
                                  <p
                                    className={`truncate text-sm font-black leading-tight ${T.nameText}`}
                                  >
                                    {c.full_name}
                                  </p>
                                  <p
                                    className={`mt-1 truncate text-[11px] leading-snug ${T.previewText}`}
                                  >
                                    {c.last_message || "Sent you a message"}
                                  </p>
                                </div>
                                {(c.unread_count || 0) > 0 && (
                                  <div
                                    className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center text-white ${T.accent}`}
                                  >
                                    {c.unread_count}
                                  </div>
                                )}
                              </button>
                            ))}
                          </>
                        )}
                        {pendingRequests.length > 0 && (
                          <p
                            className={`text-[10px] font-black uppercase tracking-widest px-5 pt-3 pb-1 ${T.text3}`}
                          >
                            Incoming Friend Requests ({pendingCount})
                          </p>
                        )}
                        {pendingRequests.map((req) => {
                          const busy = actionLoading === req.id;
                          return (
                            <motion.div
                              key={req.id}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              className="flex items-center gap-3 px-4 py-3.5 hover:bg-white/5"
                            >
                              <Avatar
                                url={req.profile.avatar_url}
                                name={req.profile.full_name}
                              />
                              <div className="flex-1 min-w-0">
                                <p
                                  className={`truncate text-sm font-black leading-tight ${T.nameText}`}
                                >
                                  {req.profile.full_name}
                                </p>
                                <p className={`mt-0.5 truncate text-[10px] ${T.text3}`}>
                                  @{req.profile.username}
                                </p>
                              </div>
                              <div className="flex gap-1.5 shrink-0">
                                <button
                                  onClick={() => acceptRequest(req)}
                                  disabled={busy}
                                  className="w-9 h-9 rounded-xl bg-green-500/20 border border-green-500/30 flex items-center justify-center text-green-400 hover:bg-green-500/40 disabled:opacity-40"
                                >
                                  {busy ? (
                                    <Loader2
                                      size={13}
                                      className="animate-spin"
                                    />
                                  ) : (
                                    <Check size={13} />
                                  )}
                                </button>
                                <button
                                  onClick={() => rejectRequest(req)}
                                  disabled={busy}
                                  className="w-9 h-9 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 hover:bg-red-500/20 disabled:opacity-40"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ════ BOTTOM NAV (z-[60] inside fixed context = always on top) ═══ */}
          {!selectedUser && (
            <div
              className={`shrink-0 border-t ${T.nav} ${T.divider}`}
              style={{ zIndex: 60 }}
            >
              <div className="flex items-center px-2 pb-safe">
                {[
                  {
                    tab: "chat" as BottomTab,
                    icon: <MessageSquare size={22} />,
                    label: "Chat",
                    badge: 0,
                  },
                  {
                    tab: "story" as BottomTab,
                    icon: <BookOpen size={22} />,
                    label: "Story",
                    badge: 0,
                  },
                  {
                    tab: "alert" as BottomTab,
                    icon: <Bell size={22} />,
                    label: "Alert",
                    badge: unreadAlerts,
                  },
                  {
                    tab: "menu" as BottomTab,
                    icon: <LayoutGrid size={22} />,
                    label: "Menu",
                    badge: pendingCount,
                  },
                ].map(({ tab, icon, label, badge }) => (
                  <button
                    key={tab}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setBottomTab(tab);
                      if (tab !== "menu") setMenuPanel("main");
                    }}
                    className={`flex-1 flex flex-col items-center gap-1 py-3.5 transition-all relative ${bottomTab === tab ? T.accentText : T.text3}`}
                  >
                    <div
                      className={`relative transition-transform ${bottomTab === tab ? "scale-110" : "scale-100"}`}
                    >
                      {icon}
                      {badge > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 rounded-full text-white text-[9px] font-black flex items-center justify-center">
                          {badge > 9 ? "9+" : badge}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-black uppercase tracking-widest ${bottomTab === tab ? T.accentText : T.text3}`}
                    >
                      {label}
                    </span>
                    {bottomTab === tab && (
                      <motion.div
                        layoutId="nav-indicator"
                        className={`absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full ${T.accent}`}
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* ── Admin Dashboard overlay ───────────────────────────────────── */}
          <AnimatePresence>
            {showAdminDashboard && isAdmin && (
              <AdminDashboard
                onClose={() => setShowAdminDashboard(false)}
                currentUserId={userId}
                currentUserEmail={userEmail}
              />
            )}
          </AnimatePresence>

          {/* Sticker Picker Modal */}
          <StickerPicker
            isOpen={showStickerPicker}
            onClose={() => setShowStickerPicker(false)}
            onStickerSelect={sendSticker}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// React.memo prevents re-renders when parent (Index.tsx) state changes that
// are unrelated to chat — e.g. active tab switches, profile edits, etc.
export default React.memo(ChatSystem);

