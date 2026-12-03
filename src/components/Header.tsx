import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Bell,
  Search,
  X,
  UserPlus,
  Home,
  Settings,
  Loader2,
  Heart,
  Users,
  FileText,
  MessageCircle,
  UserCheck,
  UserX,
  CheckCheck,
  AtSign,
  Check,
  Link2,
  Flame,
  Zap,
  MapPin,
  BookOpen,
  Phone,
  Flag,
  ShieldCheck,
  Trash2,
  Share2,
  Reply,
  Anchor,
  Package,
  Bookmark,
  UserRound,
  Video,
  Image,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { subscribeWhileVisible } from "@/lib/realtimeVisibility";
import { formatRupeePrice } from "@/lib/currency";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useProfileViewer } from "@/context/ProfileViewerContext";
import { useOnlineUsers } from "@/context/OnlineUsersContext";
import { useNavigation } from "@/context/NavigationContext";
import ActiveStatusAvatar from "./ActiveStatusAvatar";
import SavePostButton from "./SavePostButton";
import {
  canViewPrivateProfile,
  searchVisibleProfiles,
} from "@/lib/profileSearch";
import "./power-dashboard.css";

// ── Types ───────────────────────────────────────────────────────────────────────
interface FriendEntry {
  friendshipId: string;
  id: string;
  full_name: string;
  avatar_url: string;
  location: string | null;
}
interface HookData {
  page_id: string;
  hook_pages: {
    id: string;
    name: string;
    avatar_url?: string | null;
    follower_count?: number;
    followers_count?: number;
  }[];
}
interface CircleData {
  id: string;
  name: string;
  cover_url?: string;
  description?: string;
  member_count?: number;
  privacy?: string;
}
type PostData = { id: string; content: string; media_url?: string; image_url?: string; created_at?: string; user_id?: string; full_name?: string; avatar_url?: string; cover_url?: string; likes_count?: number; type?: string; media_type?: string; author_name?: string; author_avatar?: string };

// ── Helpers ────────────────────────────────────────────────────────────────────
// ── Facebook-style relative timestamp: "now", "2m ago", "1h ago", "3d ago", "2w ago" ──
function timeAgo(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 30) return "now";
  const m = Math.floor(s / 60);
  if (m < 1) return "now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

const NOTIF_META: Record<
  string,
  { icon: React.ReactNode; color: string; label: string }
> = {
  like: {
    icon: <Heart size={13} fill="currentColor" />,
    color: "bg-red-500/20 text-red-400",
    label: "liked your post.",
  },
  like_flick: {
    icon: <Heart size={13} fill="currentColor" />,
    color: "bg-red-500/20 text-red-400",
    label: "liked your flick.",
  },
  comment: {
    icon: <MessageCircle size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "commented on your post.",
  },
  follow: {
    icon: <UserPlus size={13} />,
    color: "bg-purple-500/20 text-purple-400",
    label: "started following you.",
  },
  friend_request: {
    icon: <UserPlus size={13} />,
    color: "bg-blue-500/20 text-blue-400",
    label: "sent you a friend request.",
  },
  friend_accepted: {
    icon: <UserCheck size={13} />,
    color: "bg-teal-500/20 text-teal-400",
    label: "accepted your friend request.",
  },
  circle_join: {
    icon: <Users size={13} />,
    color: "bg-yellow-500/20 text-yellow-400",
    label: "joined your circle.",
  },
  circle_invite: {
    icon: <Users size={13} />,
    color: "bg-yellow-500/20 text-yellow-400",
    label: "invited you to a circle.",
  },
  new_post: {
    icon: <FileText size={13} />,
    color: "bg-gray-500/20 text-gray-400",
    label: "shared a new post.",
  },
  wall_post: {
    icon: <FileText size={13} />,
    color: "bg-fuchsia-500/20 text-fuchsia-300",
    label: "posted on your timeline.",
  },
  mention: {
    icon: <AtSign size={13} />,
    color: "bg-orange-500/20 text-orange-400",
    label: "mentioned you in a post.",
  },
  post_mention: {
    icon: <AtSign size={13} />,
    color: "bg-orange-500/20 text-orange-400",
    label: "mentioned you in a post.",
  },
  post_pin: {
    icon: <AtSign size={13} />,
    color: "bg-amber-500/20 text-amber-400",
    label: "pinned you in a priority post.",
  },
  story_view: {
    icon: <FileText size={13} />,
    color: "bg-indigo-500/20 text-indigo-400",
    label: "viewed your story.",
  },
  story_like: {
    icon: <Heart size={13} fill="currentColor" />,
    color: "bg-pink-500/20 text-pink-400",
    label: "liked your story.",
  },
  survey_like: {
    icon: <Heart size={13} fill="currentColor" />,
    color: "bg-pink-500/20 text-pink-400",
    label: "liked your survey.",
  },
  survey_comment: {
    icon: <MessageCircle size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "commented on your survey.",
  },
  debate_challenge: {
    icon: <Zap size={13} />,
    color: "bg-violet-500/20 text-violet-300",
    label: "challenged you to a survey debate.",
  },
  report_submitted: {
    icon: <Flag size={13} />,
    color: "bg-orange-500/20 text-orange-400",
    label: "Your report is under review.",
  },
  report_resolved_safe: {
    icon: <ShieldCheck size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "Your report was reviewed — the post was found safe.",
  },
  report_resolved_removed: {
    icon: <Trash2 size={13} />,
    color: "bg-red-500/20 text-red-400",
    label: "Your report was reviewed — the post was removed.",
  },
  report_post_removed: {
    icon: <Trash2 size={13} />,
    color: "bg-red-500/20 text-red-400",
    label: "Your post was reviewed and removed after a report.",
  },
  report_resolved_cleaned: {
    icon: <ShieldCheck size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "Your report was reviewed — the post was cleaned of violations.",
  },
  report_post_cleaned: {
    icon: <ShieldCheck size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "The reported post was cleaned of violating content.",
  },
  post_reported: {
    icon: <Flag size={13} />,
    color: "bg-orange-500/20 text-orange-400",
    label: "Your post was reported and sent to Flicks Team for review.",
  },
  post_moderation_safe: {
    icon: <ShieldCheck size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "Your post was reviewed and marked safe by the Flicks community.",
  },
  post_moderation_actioned: {
    icon: <Trash2 size={13} />,
    color: "bg-red-500/20 text-red-400",
    label: "Your post was reviewed and found violating community guidelines.",
  },
  circle_post_approved: {
    icon: <CheckCheck size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "Your Circle post was approved and is now live! ✅",
  },
  circle_post_rejected: {
    icon: <UserX size={13} />,
    color: "bg-red-500/20 text-red-400",
    label: "Your Circle post was reviewed and not approved. ❌",
  },
  share: {
    icon: <Share2 size={13} />,
    color: "bg-sky-500/20 text-sky-400",
    label: "shared your post.",
  },
  circle_share: {
    icon: <Share2 size={13} />,
    color: "bg-yellow-500/20 text-yellow-400",
    label: "shared your circle post.",
  },
  hook_share: {
    icon: <Share2 size={13} />,
    color: "bg-orange-500/20 text-orange-400",
    label: "shared your hook post.",
  },
  reply: {
    icon: <Reply size={13} />,
    color: "bg-indigo-500/20 text-indigo-400",
    label: "replied to your comment.",
  },
  comment_reply: {
    icon: <Reply size={13} />,
    color: "bg-fuchsia-500/20 text-fuchsia-300",
    label: "replied to a comment on your post.",
  },
  magnet_link: {
    icon: <Zap size={13} />,
    color: "bg-teal-500/20 text-teal-400",
    label: "sent you a viral Link!",
  },
  magnet_accepted: {
    icon: <Zap size={13} />,
    color: "bg-emerald-500/20 text-emerald-400",
    label: "joined your viral chain.",
  },
  magnet: {
    icon: <Zap size={13} />,
    color: "bg-teal-500/20 text-teal-400",
    label: "sent you a link.",
  },
  hook_invite: {
    icon: <Anchor size={13} />,
    color: "bg-blue-500/20 text-blue-400",
    label: "sent you a hook invitation.",
  },
  hook_follow: {
    icon: <Anchor size={13} />,
    color: "bg-indigo-500/20 text-indigo-400",
    label: "started following your hook page.",
  },
  hook_invite_accepted: {
    icon: <Anchor size={13} />,
    color: "bg-green-500/20 text-green-400",
    label: "accepted your hook invitation — you can now post!",
  },
  marketplace_order: {
    icon: <Package size={13} />,
    color: "bg-blue-500/20 text-blue-400",
    label: "has an order update.",
  },
};

// ── Extract quoted comment text from content (handles both new "comment" and old hindi "ne ... \"text\"") ──
function extractCommentQuote(content?: string | null): string {
  if (!content) return "";
  const m = content.match(/"([^"]+)"/);
  if (m) return m[1].trim();
  // New format stores raw comment text — strip any legacy hindi prefix
  const cleaned = content
    .replace(
      /^.*?(comment kiya|comment kia|react kiya|like ki|like kiya|bheji|accept ki|mention kiya|join hua)[: ]*/i,
      "",
    )
    .trim();
  return cleaned;
}

// ── Reel / post share previews ────────────────────────────────────────────────
// Share notifications point at a row in `posts` (reels live there as type
// "video"). Only real poster images can go in an <img> — an HLS playlist or an
// MP4 stream URL would render as a broken image, so those are filtered out and
// the caller falls back to a placeholder tile.
const REEL_SHARE_TYPES = new Set(["share", "reel_share", "video_share", "post_share"]);

function isImagePreviewUrl(url?: string | null): url is string {
  return (
    typeof url === "string" &&
    /^https?:\/\//i.test(url) &&
    !/\.(m3u8|mp4|m4v|webm|mov|mpd)(\?|#|$)/i.test(url)
  );
}

function firstImagePreviewUrl(...urls: Array<string | null | undefined>): string | null {
  return urls.find(isImagePreviewUrl) ?? null;
}

function isReelPostKind(kind?: string | null): boolean {
  return ["reel", "reels", "video", "flick", "flicks"].includes(
    String(kind || "").toLowerCase(),
  );
}

// ── Parse rich share payload from JSON-encoded notification content ──
function parseRichShare(
  content?: string | null,
): {
  thumbnail_url?: string;
  share_title?: string;
  share_description?: string;
  text?: string;
} | null {
  if (!content || !content.trim().startsWith("{")) return null;
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function parseNotificationPayload(content?: string | null): Record<string, unknown> {
  if (!content?.trim().startsWith("{")) return {};
  try {
    const parsed: unknown = JSON.parse(content);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function firstNotificationId(...values: unknown[]): string | null {
  return values.find(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  )?.trim() ?? null;
}

type MarketplaceOrderNotification = {
  kind: "marketplace_order";
  event: "created" | "status" | "location";
  item_title?: string;
  item_price?: string | number | null;
  status?: string;
  tracking_code?: string;
  current_location?: string | null;
  thumbnail_url?: string | null;
};

function parseMarketplaceOrderNotification(
  content?: string | null,
): MarketplaceOrderNotification | null {
  if (!content?.trim().startsWith("{")) return null;
  try {
    const value = JSON.parse(content);
    if (value?.kind !== "marketplace_order") return null;
    return value as MarketplaceOrderNotification;
  } catch {
    return null;
  }
}

// ── Format the action text shown after the actor's bold name ──
function formatNotifAction(
  type: string,
  content?: string | null,
): { text: string; quote?: string } {
  const meta = NOTIF_META[type];
  if (type === "marketplace_order") {
    const order = parseMarketplaceOrderNotification(content);
    if (order?.event === "location") {
      return { text: `Shipment location: ${order.current_location || order.status || "updated"}.` };
    }
    if (order?.event === "created") {
      return { text: `Order received for ${order.item_title || "your product"}. Status: ${order.status || "Pending"}.` };
    }
    return { text: `${order?.item_title || "Your order"} status updated to ${order?.status || "new status"}.` };
  }
  if (type === "comment" || type === "reply") {
    const q = extractCommentQuote(content);
    const base =
      type === "reply"
        ? "replied to your comment on a post"
        : "commented on your post";
    return { text: q ? `${base}:` : `${base}.`, quote: q };
  }
  if (type === "comment_reply") {
    // Post-owner alert: the stored text names whose comment was replied to.
    const target = (content || "")
      .match(/replied to (.+?)'s comment/i)?.[1]
      ?.trim();
    return {
      text: target
        ? `replied to ${target}'s comment on your post.`
        : "replied to a comment on your post.",
    };
  }
  if (["share", "circle_share", "hook_share"].includes(type)) {
    const rich = parseRichShare(content);
    return { text: rich?.text ?? meta?.label ?? "shared your content." };
  }
  // Hook page follow — show the page name dynamically
  if (type === "hook_follow") {
    return { text: content ? `started following your "${content}" page.` : "started following your hook page." };
  }
  // Hook invite — show which page they were invited to
  if (type === "hook_invite") {
    return { text: content ? `invited you to join "${content}".` : "sent you a hook invitation." };
  }
  if (meta) return { text: meta.label };
  // Fallback: try to clean any legacy hindi content
  return {
    text: content?.replace(/^ne\s+/i, "").trim() || "sent you a notification.",
  };
}

// ── Group consecutive notifications of same (type + entity_id) → "A, B and N others ..." ──
type Notif = {
  id: string;
  type: string;
  entity_id?: string;
  content?: string;
  is_read?: boolean;
  actor?: { full_name?: string; avatar_url?: string };
  _group?: Notif[];
  actor_id?: string;
  entity_type?: string;
  target_id?: string;
  reference_id?: string;
  order_item_price?: string | null;
  created_at?: string;
  sender?: { full_name?: string; avatar_url?: string; id?: string };
  sender_id?: string;
  notifier_id?: string;
};
function groupNotifications(
  list: Notif[],
): Array<Notif & { _group?: Notif[] }> {
  const groupable = new Set([
    "like",
    "like_flick",
    "story_view",
    "story_like",
    "follow",
  ]);
  const out: Array<Notif & { _group?: Notif[] }> = [];
  let i = 0;
  while (i < list.length) {
    const cur = list[i];
    if (!groupable.has(cur.type) || !cur.entity_id) {
      out.push(cur);
      i++;
      continue;
    }
    const bucket: Notif[] = [cur];
    let j = i + 1;
    while (
      j < list.length &&
      list[j].type === cur.type &&
      list[j].entity_id === cur.entity_id
    ) {
      bucket.push(list[j]);
      j++;
    }
    if (bucket.length === 1) {
      out.push(cur);
    } else {
      out.push({ ...cur, _group: bucket });
    }
    i = j;
  }
  return out;
}

// ── Scramble config ────────────────────────────────────────────────────────────
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#@!%&$";
const WORD = ["F", "l", "i", "c", "k", "s"] as const;
const SCRAMBLE_STEPS = 10;
const STEP_MS = 50;
const STAGGER_MS = 75;

const FlicksLogo = () => {
  const [letters, setLetters] = useState<string[]>(() =>
    WORD.map(() => CHARS[Math.floor(Math.random() * CHARS.length)]),
  );
  const [showBullet, setShowBullet] = useState(false);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const schedule = (callback: () => void, delay: number) => {
      const timer = setTimeout(callback, delay);
      timers.push(timer);
      return timer;
    };
    WORD.forEach((finalChar, idx) => {
      const start = idx * STAGGER_MS;
      for (let step = 0; step <= SCRAMBLE_STEPS; step++) {
        const t = setTimeout(
          () => {
            setLetters((prev) => {
              const next = [...prev];
              next[idx] =
                step === SCRAMBLE_STEPS
                  ? finalChar
                  : CHARS[Math.floor(Math.random() * CHARS.length)];
              return next;
            });
            if (idx === WORD.length - 1 && step === SCRAMBLE_STEPS) {
              schedule(() => {
                setShowBullet(true);
                schedule(() => setShowBullet(false), 700);
              }, 40);
            }
          },
          start + step * STEP_MS,
        );
        timers.push(t);
      }
    });
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div
      aria-label="Flicks"
      role="img"
      className="relative flex min-w-0 items-center overflow-hidden select-none leading-none"
    >
      <div className="relative flex items-baseline gap-0">
        {WORD.map((_, i) => (
          <span
            key={i}
            className="text-[16px] sm:text-[18px] font-black tracking-tight tabular-nums"
            style={{
              color: i < 4 ? "#ffffff" : "#60a5fa",
              textShadow:
                i < 4
                  ? "0 0 10px rgba(255,255,255,0.18)"
                  : "0 0 10px rgba(96,165,250,0.45)",
              minWidth: "0.55em",
              display: "inline-block",
              textAlign: "center",
            }}
          >
            {letters[i]}
          </span>
        ))}
        <AnimatePresence>
          {showBullet && (
            <motion.div
              key="bullet"
              initial={{ scaleX: 0, opacity: 1 }}
              animate={{ scaleX: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.38, ease: [0.4, 0, 0.2, 1] }}
              className="absolute left-0 right-0 pointer-events-none"
              style={{
                top: "50%",
                height: "2px",
                transformOrigin: "left center",
                background:
                  "linear-gradient(90deg, transparent 0%, #60a5fa 30%, #ffffff 50%, #60a5fa 70%, transparent 100%)",
                boxShadow: "0 0 8px 2px rgba(96,165,250,0.7)",
              }}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

const TirangaFlag = () => (
  <span
    className="perf-flag select-none"
    style={{
      display: "inline-block",
      transformOrigin: "50% 100%",
      fontSize: "13px",
      lineHeight: 1,
    }}
  >
    🇮🇳
  </span>
);

const CIRCLE_GRADS = [
  "#6366f1",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
];
function circleGrad(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h) ^ id.charCodeAt(i);
  return CIRCLE_GRADS[Math.abs(h) % CIRCLE_GRADS.length];
}

// ── Relevance scorer: exact=3, starts-with=2, contains=1, no-match=0 ──────────
function scoreRelevance(name: string, q: string): number {
  const n = (name || "").toLowerCase();
  const s = q.toLowerCase();
  if (n === s) return 3;
  if (n.startsWith(s)) return 2;
  if (n.includes(s)) return 1;
  return 0;
}
function sortByRelevance<T extends { full_name?: string; name?: string }>(
  items: T[],
  q: string,
): T[] {
  return [...items].sort((a, b) => {
    const nameA = a.full_name || a.name || "";
    const nameB = b.full_name || b.name || "";
    return scoreRelevance(nameB, q) - scoreRelevance(nameA, q);
  });
}

// ── Search Modal ───────────────────────────────────────────────────────────────
const SearchModal = ({
  onClose,
  userId,
  onAddFriend,
  onNavigateToFeature,
}: {
  onClose: () => void;
  userId?: string;
  onAddFriend?: (targetId: string) => void;
  onNavigateToFeature?: (feature: string) => void;
}) => {
  const { openProfile } = useProfileViewer();
  const onlineUserIds = useOnlineUsers();
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  type SearchPerson = { id: string; full_name: string; avatar_url?: string; username?: string; is_verified?: boolean; fame_points?: number };
  type SearchCircle = { id: string; name: string; cover_url?: string; member_count?: number; privacy?: string };
  type SearchHook = { id: string; name: string; cover_url?: string; member_count?: number; hook_count?: number; category?: string };
  type SearchPost = { id: string; content: string; media_url?: string; image_url?: string; created_at?: string; author?: string; likes_count?: number };
  type PostLike = { post_id: string };
  type SearchPostData = { id: string; content: string; media_url?: string; image_url?: string; created_at?: string; user_id?: string; full_name?: string; avatar_url?: string };
  type PersonData = { id: string; full_name: string; avatar_url?: string; username?: string; is_verified?: boolean; bio?: string; location?: string | null; gender?: string | null; is_online?: boolean; contact?: string; school?: string; interests?: string };
  
  const [people, setPeople] = useState<SearchPerson[]>([]);
  const [circles, setCircles] = useState<SearchCircle[]>([]);
  const [hooks, setHooks] = useState<SearchHook[]>([]);
  const [posts, setPosts] = useState<SearchPost[]>([]);
  const [sugPeople, setSugPeople] = useState<SearchPerson[]>([]);
  const [sugCircles, setSugCircles] = useState<SearchCircle[]>([]);
  const [sugHooks, setSugHooks] = useState<SearchHook[]>([]);
  const [sentRequests, setSentRequests] = useState<Set<string>>(new Set());

  const [personPosts, setPersonPosts] = useState<Record<string, PostData>>({});
  const [likedPosts, setLikedPosts] = useState<Set<string>>(new Set());
  const [viewingPost, setViewingPost] = useState<PostData | null>(null);
  const [viewingPerson, setViewingPerson] = useState<PersonData | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 80);
    (async () => {
      const queries: Promise<{ data: SearchPerson[] | SearchCircle[] | SearchHook[] | { receiver_id: string }[] }>[] = [
        searchVisibleProfiles("", 8),
        Promise.resolve(supabase
          .from("groups")
          .select("id,name,cover_url,member_count")
          .order("member_count", { ascending: false })
          .limit(8)),
        Promise.resolve(supabase
          .from("hook_pages")
          .select("id,name,cover_url,hook_count,category")
          .order("hook_count", { ascending: false })
          .limit(8)),
      ];
      if (userId)
          queries.push(
          Promise.resolve(supabase
            .from("friend_requests")
            .select("receiver_id")
            .eq("sender_id", userId)),
        );
      const [{ data: p }, { data: c }, { data: hp }, reqRes] =
        await Promise.all(queries);
      setSugPeople(
        ((p || []) as SearchPerson[])
          .filter((x: SearchPerson) => x.id !== userId)
          .map((x: SearchPerson) => ({ ...x, fame_points: x.fame_points ?? 0 })),
      );
      setSugCircles((c || []) as SearchCircle[]);
      setSugHooks((hp || []) as SearchHook[]);
      if (reqRes?.data)
        setSentRequests(new Set((reqRes.data as { receiver_id: string }[]).map((r) => r.receiver_id)));
    })();
  }, [userId]);

  const handleAddFriend = async (e: React.MouseEvent, personId: string) => {
    e.stopPropagation();
    if (!userId || sentRequests.has(personId)) return;
    if (!(await canViewPrivateProfile(personId))) {
      toast.error("This private profile is unavailable.");
      return;
    }
    setSentRequests((prev) => new Set([...prev, personId]));
    const { error } = await supabase
      .from("friendships")
      .insert({ sender_id: userId, receiver_id: personId, status: "pending" });
    if (error) {
      if (
        !error.message?.includes("duplicate") &&
        !error.message?.includes("unique")
      ) {
        setSentRequests((prev) => {
          const n = new Set(prev);
          n.delete(personId);
          return n;
        });
        toast.error("Friend request nahi bheji ja saki.");
      }
      return;
    }
    await supabase
      .from("notifications")
      .insert({
        notifier_id: personId,
        actor_id: userId,
        type: "friend_request",
        entity_id: personId,
        content: "sent you a friend request",
        is_read: false,
      });
  };

  const doSearch = useCallback(
    async (q: string) => {
      if (!q.trim()) {
        setIsSearching(false);
        setPeople([]);
        setCircles([]);
        setHooks([]);
        setPosts([]);
        setPersonPosts({});
        return;
      }
      setIsSearching(true);
      setLoading(true);
      try {
        const like = `%${q.trim()}%`;
        const [
          { data: p, error: peopleError },
          { data: c },
          { data: hp },
          { data: ps },
        ] = await Promise.all([
          searchVisibleProfiles(q, 20),
          supabase
            .from("groups")
            .select("id,name,cover_url,member_count,privacy")
            .ilike("name", like)
            .limit(8),
          supabase
            .from("hook_pages")
            .select("id,name,cover_url,hook_count,category")
            .ilike("name", like)
            .limit(8),
          supabase
            .from("posts")
            .select("id,content,author,media_url,media_type,likes_count")
            .ilike("content", like)
            .limit(6),
        ]);
        if (peopleError) {
          console.warn("[Header] profile search RPC failed:", peopleError);
        }

        const foundPeople = sortByRelevance(
          (p || []).filter((x: SearchPerson) => x.id !== userId),
          q,
        );
        setPeople(foundPeople);
        setCircles(sortByRelevance(c || [], q));
        setHooks(sortByRelevance(hp || [], q));
        setPosts(ps || []);

        // fetch latest post for each found person
        if (foundPeople.length > 0) {
          const postMap: Record<string, PostData> = {};
          await Promise.all(
            foundPeople.map(async (person: SearchPerson) => {
              const { data: post } = await supabase
                .from("posts")
                .select("id,content,media_url,media_type,likes_count,created_at")
                .eq("author_id", person.id)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();
              if (post) postMap[person.id] = post;
            }),
          );
          setPersonPosts(postMap);

          // pre-fetch which posts current user has liked
          if (userId) {
            const postIds = Object.values(postMap).map((pt: PostData) => pt.id);
            if (postIds.length > 0) {
              const { data: liked } = await supabase
                .from("post_likes")
                .select("post_id")
                .eq("user_id", userId)
                .in("post_id", postIds);
              if (liked) setLikedPosts(new Set(liked.map((l: PostLike) => l.post_id)));
            }
          }
        }
      } catch (error) {
        console.error("[Header] search failed:", error);
        setPeople([]);
        setCircles([]);
        setHooks([]);
        setPosts([]);
        setPersonPosts({});
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  const handleLikePost = async (e: React.MouseEvent, post: PostData) => {
    e.stopPropagation();
    if (!userId) return;
    const postId = post.id;
    const isLiked = likedPosts.has(postId);
    // optimistic toggle
    setLikedPosts((prev) => {
      const n = new Set(prev);
      if (isLiked) n.delete(postId);
      else n.add(postId);
      return n;
    });
    setPersonPosts((prev) => {
      const updated = { ...prev };
      Object.keys(updated).forEach((uid) => {
        if (updated[uid]?.id === postId)
          updated[uid] = {
            ...updated[uid],
            likes_count: (updated[uid].likes_count || 0) + (isLiked ? -1 : 1),
          };
      });
      return updated;
    });
    if (isLiked) {
      await supabase
        .from("post_likes")
        .delete()
        .eq("post_id", postId)
        .eq("user_id", userId);
    } else {
      await supabase
        .from("post_likes")
        .insert({ post_id: postId, user_id: userId });
    }
  };

  useEffect(() => {
    const t = setTimeout(() => doSearch(query), 500);
    return () => clearTimeout(t);
  }, [query, doSearch]);

  const noResults =
    isSearching &&
    !loading &&
    people.length + circles.length + hooks.length + posts.length === 0;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const AddBtn = ({ id }: { id: string }) => (
    <button
      onClick={(e) => handleAddFriend(e, id)}
      disabled={sentRequests.has(id)}
      className={`px-4 py-2.5 rounded-xl text-sm font-extrabold active:scale-95 transition-all shrink-0 ${sentRequests.has(id) ? "bg-white/10 text-white/40" : "text-white shadow-lg"}`}
      style={
        sentRequests.has(id)
          ? {}
          : {
              background: "linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)",
              boxShadow: "0 4px 14px rgba(79,70,229,0.5)",
            }
      }
    >
      {sentRequests.has(id) ? "Requested" : "+ Add Friend"}
    </button>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="fixed inset-0 z-[200] flex flex-col"
      style={{
        background: "rgba(10,14,28,0.97)",
        backdropFilter: "blur(24px)",
      }}
    >
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 bg-white/5">
        <Search size={18} className="text-blue-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          placeholder="Search people, circles, posts…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 bg-transparent text-white text-[15px] font-semibold outline-none placeholder:text-white/25"
        />
        {loading && (
          <Loader2 size={16} className="text-blue-400 animate-spin shrink-0" />
        )}
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-white/10 rounded-xl text-white/50 hover:text-white transition-all shrink-0"
        >
          <X size={20} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto pb-10">
        {noResults && (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-white/20">
            <Search size={40} strokeWidth={1.5} />
            <p className="text-[11px] font-black uppercase tracking-widest">
              No results for "{query}"
            </p>
          </div>
        )}
        {isSearching && !noResults && (
          <>
            {people.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <Users size={12} className="text-blue-400" />
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    People
                  </p>
                </div>
                {(people || []).map((person) => {
                  const latestPost = personPosts[person.id];
                  const isImg =
                    latestPost?.media_url &&
                    !/\.(mp4|webm|ogg|mov)/i.test(
                      latestPost.media_url.split("?")[0],
                    );
                  const isVid =
                    latestPost?.media_url &&
                    /\.(mp4|webm|ogg|mov)/i.test(
                      latestPost.media_url.split("?")[0],
                    );
                  const postLiked = latestPost && likedPosts.has(latestPost.id);
                  return (
                    <div key={person.id} className="border-b border-white/5">
                      {/* ── Person row ── */}
                      <div
                        className="flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors cursor-pointer"
                        onClick={() => {
                          openProfile(person.id);
                          onClose();
                        }}
                      >
                        <ActiveStatusAvatar
                          src={person.avatar_url ?? undefined}
                          name={person.full_name || "?"}
                          size={44}
                          online={onlineUserIds.has(person.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-white font-bold text-[13px] truncate">
                            {person.full_name || "?"}
                          </p>
                          {(person.fame_points || 0) > 0 && (
                            <p className="text-yellow-400/60 text-[10px]">
                              ⭐ {person.fame_points} fame
                            </p>
                          )}
                        </div>
                        <AddBtn id={person.id} />
                      </div>
                      {/* ── Latest post preview ── */}
                      {latestPost && (
                        <div
                          className="mx-4 mb-3 rounded-2xl overflow-hidden border border-white/10 cursor-pointer active:opacity-80 transition-opacity"
                          style={{ background: "rgba(255,255,255,0.04)" }}
                          onClick={() =>
                            setViewingPost({
                              ...latestPost,
                              author_name: person.full_name,
                              author_avatar: person.avatar_url,
                            })
                          }
                        >
                          {/* media */}
                          {isImg && (
                            <img
                              src={latestPost.media_url}
                              className="w-full max-h-44 object-cover"
                              loading="lazy"
                              alt=""
                              decoding="async"
                            />
                          )}
                          {isVid && (
                            <video
                              src={latestPost.media_url}
                              className="w-full max-h-44 object-cover"
                              muted
                              playsInline
                              preload="metadata"
                            />
                          )}
                          <div className="px-3 py-2 flex items-center gap-2">
                            {latestPost.content && (
                              <p className="flex-1 text-white/70 text-[12px] leading-snug line-clamp-2">
                                {latestPost.content}
                              </p>
                            )}
                            {!latestPost.content && <div className="flex-1" />}
                            {/* Like button */}
                            <button
                              onClick={(e) => handleLikePost(e, latestPost)}
                              className="flex items-center gap-1 shrink-0 px-2.5 py-1.5 rounded-xl transition-all active:scale-90"
                              style={{
                                background: postLiked
                                  ? "rgba(239,68,68,0.15)"
                                  : "rgba(255,255,255,0.06)",
                              }}
                            >
                              <Heart
                                size={13}
                                fill={postLiked ? "#ef4444" : "none"}
                                className={
                                  postLiked ? "text-red-400" : "text-white/40"
                                }
                              />
                              <span
                                className={`text-[11px] font-bold ${postLiked ? "text-red-400" : "text-white/40"}`}
                              >
                                {latestPost.likes_count || 0}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {circles.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <Users size={12} className="text-purple-400" />
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Circles
                  </p>
                </div>
                {(circles || []).map((circle) => (
                  <div
                    key={circle.id}
                    className="flex items-center gap-3 px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                  >
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10"
                      style={{ background: circleGrad(circle.id) }}
                    >
                      {circle.cover_url && (
                        <img
                          src={circle.cover_url}
                          className="w-full h-full object-cover"
                          alt=""
                          decoding="async"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-[13px] truncate">
                        {circle.name}
                      </p>
                      <p className="text-white/40 text-[10px]">
                        {circle.member_count ?? 0} members ·{" "}
                        {circle.privacy || "public"}
                      </p>
                    </div>
                    <button className="px-3 py-1.5 bg-purple-600 rounded-xl text-[10px] font-black text-white active:scale-95 transition-transform shrink-0">
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
            {hooks.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <span className="text-[12px]">🪝</span>
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Hooks
                  </p>
                </div>
                {(hooks || []).map((hook) => (
                  <div
                    key={hook.id}
                    className="flex items-center gap-3 px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                  >
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10"
                      style={{
                        background: "linear-gradient(135deg,#f59e0b,#ef4444)",
                      }}
                    >
                      {hook.cover_url && (
                        <img
                          src={hook.cover_url}
                          className="w-full h-full object-cover"
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-[13px] truncate">
                        {hook.name}
                      </p>
                      <p className="text-white/40 text-[10px]">
                        {hook.hook_count ?? 0} hooks
                        {hook.category ? ` · ${hook.category}` : ""}
                      </p>
                    </div>
                    <span className="text-[10px] font-black text-amber-400/70 bg-amber-500/10 border border-amber-500/20 px-2 py-1 rounded-lg">
                      View
                    </span>
                  </div>
                ))}
              </div>
            )}
            {posts.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <FileText size={12} className="text-green-400" />
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Posts
                  </p>
                </div>
                {(posts || []).map((post) => (
                  <div
                    key={post.id}
                    className="px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                  >
                    <p className="text-white/40 text-[10px] mb-1 font-semibold">
                      @{post.author}
                    </p>
                    <p className="text-white/80 text-[13px] leading-snug line-clamp-2">
                      {post.content}
                    </p>
                    {post.media_url && (
                      <div className="mt-2 w-16 h-12 rounded-lg overflow-hidden bg-white/5">
                        <img
                          src={post.media_url}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          alt=""
                          decoding="async"
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-1 mt-1.5">
                      <Heart size={10} className="text-red-400" />
                      <span className="text-white/30 text-[10px] font-semibold">
                        {post.likes_count || 0}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {!isSearching && query.trim().length > 0 && (
          <>
            {sugPeople.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <span className="text-[12px]">🔥</span>
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Suggested People
                  </p>
                </div>
                {(sugPeople || []).map((person) => (
                  <div
                    key={person.id}
                    className="flex items-center gap-3 px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                    onClick={() => setViewingPerson({ id: person.id, full_name: person.full_name, avatar_url: person.avatar_url, username: person.username, is_verified: person.is_verified })}
                  >
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10 cursor-pointer"
                      style={{ background: "rgba(255,255,255,0.08)", borderColor: "rgba(255,255,255,0.1)" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewingPerson({ id: person.id, full_name: person.full_name, avatar_url: person.avatar_url, username: person.username, is_verified: person.is_verified });
                      }}
                    >
                      {person.avatar_url ? (
                        <img
                          src={person.avatar_url}
                          className="w-full h-full object-cover"
                          alt=""
                          decoding="async"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white font-black text-sm">
                          {person.full_name?.[0] || "?"}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-white font-bold text-[13px] truncate cursor-pointer"
                        onClick={() => setViewingPerson({ id: person.id, full_name: person.full_name, avatar_url: person.avatar_url, username: person.username, is_verified: person.is_verified })}
                      >
                        {person.full_name}
                      </p>
                      {(person.fame_points || 0) > 0 && (
                        <p className="text-yellow-400/60 text-[10px]">
                          ⭐ {person.fame_points} fame
                        </p>
                      )}
                    </div>
                    <button
                      className="px-4 py-2.5 rounded-xl text-sm font-extrabold active:scale-95 transition-all shrink-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddFriend(person.id);
                      }}
                      disabled={sentRequests.has(person.id)}
                      style={
                        sentRequests.has(person.id)
                          ? {
                              background: "rgba(255,255,255,0.1)",
                              color: "rgba(255,255,255,0.4)",
                            }
                          : { boxShadow: "0 0 0 3px rgba(255,255,255,0.15)" }
                      }
                    >
                      {sentRequests.has(person.id) ? "Requested" : "Follow"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {sugCircles.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <span className="text-[12px]">👥</span>
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Popular Circles
                  </p>
                </div>
                {(sugCircles || []).map((circle) => (
                  <div
                    key={circle.id}
                    className="flex items-center gap-3 px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                  >
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10"
                      style={{ background: circleGrad(circle.id) }}
                    >
                      {circle.cover_url && (
                        <img
                          src={circle.cover_url}
                          className="w-full h-full object-cover"
                          alt=""
                          decoding="async"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-[13px] truncate">
                        {circle.name}
                      </p>
                      <p className="text-white/40 text-[10px]">
                        {circle.member_count ?? 0} members
                      </p>
                    </div>
                    <button className="px-3 py-1.5 bg-white/10 border border-white/15 rounded-xl text-[10px] font-black text-white/70 active:scale-95 transition-transform shrink-0">
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
            {sugHooks.length > 0 && (
              <div className="pt-5">
                <div className="flex items-center gap-2 px-4 mb-3">
                  <span className="text-[12px]">🪝</span>
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">
                    Trending Hooks
                  </p>
                </div>
                {(sugHooks || []).map((hook) => (
                  <div
                    key={hook.id}
                    className="flex items-center gap-3 px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors"
                  >
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10"
                      style={{
                        background: "linear-gradient(135deg,#f59e0b,#ef4444)",
                      }}
                    >
                      {hook.cover_url && (
                        <img
                          src={hook.cover_url}
                          className="w-full h-full object-cover"
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-[13px] truncate">
                        {hook.name}
                      </p>
                      <p className="text-white/40 text-[10px]">
                        {hook.hook_count ?? 0} hooks
                        {hook.category ? ` · ${hook.category}` : ""}
                      </p>
                    </div>
                    <span className="text-[10px] font-black text-amber-400/70 bg-amber-500/10 border border-amber-500/20 px-2 py-1 rounded-lg shrink-0">
      {/* ── Profile Preview Modal ─────────────────────────────────────────────── */}
      <AnimatePresence>
        {viewingPerson && (
          <>
            <motion.div
              className="absolute inset-0 z-10 bg-black/80"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setViewingPerson(null)}
            />
            <motion.div
              className="absolute inset-x-4 top-1/2 z-20 rounded-3xl overflow-hidden shadow-2xl"
              style={{ transform: "translateY(-50%)", background: "rgba(15,18,32,0.98)", border: "1px solid rgba(255,255,255,0.1)" }}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ type: "spring", stiffness: 300, damping: 28 }}
            >
              <div className="flex items-center gap-4 px-4 py-4 border-b border-white/8">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-blue-600 border border-white/10 shrink-0">
                  {viewingPerson?.avatar_url ? (
                    <img src={viewingPerson.avatar_url} className="w-full h-full object-cover" alt="" decoding="async" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white font-black text-sm">
                      {viewingPerson?.[0] || "?"}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-black text-[14px] truncate">
                    {viewingPerson?.full_name}
                  </p>
                  <p className="text-white/30 text-[11px]">
                    {viewingPerson?.bio || "No bio available"}
                  </p>
                </div>
                <button
                  onClick={() => setViewingPerson(null)}
                  className="p-1.5 rounded-xl hover:bg-white/10 text-white/40 hover:text-white transition-all"
                >
                  <X size={16} />
                </button>
              </div>
              {/* Profile info */}
              <div className="px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 text-[10px] font-black uppercase">
                    {viewingPerson?.location || "Unknown Location"}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-black uppercase">
                    {viewingPerson?.gender || "Not Specified"}
                  </span>
                  {viewingPerson?.is_online && (
                    <span className="px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 text-[10px] font-black uppercase">
                      Online
                    </span>
                  )}
                </div>
                {viewingPerson?.bio && (
                  <p className="text-white/70 text-[12px] mt-2 leading-relaxed">
                    {viewingPerson.bio}
                  </p>
                )}
                {viewingPerson?.contact && (
                  <p className="text-white/40 text-[12px] mt-2">
                    📱 {viewingPerson.contact}
                  </p>
                )}
                {viewingPerson?.school && (
                  <p className="text-white/40 text-[12px] mt-2">
                    🎓 {viewingPerson.school}
                  </p>
                )}
                {viewingPerson?.interests && (
                  <p className="text-white/40 text-[12px] mt-2">
                    💕 {viewingPerson.interests}
                  </p>
                )}
              </div>
              {/* Actions */}
              <div className="px-4 py-3 border-t border-white/8 flex gap-3">
                <button
                  className="flex-1 py-2.5 rounded-xl text-white font-black text-[13px] active:scale-[0.98] transition-all"
                  onClick={() => {
                    // Trigger profile navigation
                    onNavigateToFeature?.("Profile");
                    setViewingPerson(null);
                  }}
                >
                  View Profile
                </button>
                <button
                  className="px-4 py-2.5 rounded-xl text-white font-black text-[12px] active:scale-[0.98] transition-all border border-white/10 hover:bg-white/5"
                  onClick={() => setViewingPerson(null)}
                >
                  Close
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
                      Trending
                    </span>
                  </div>
                ))}
              </div>
            )}
            {sugPeople.length === 0 &&
              sugCircles.length === 0 &&
              sugHooks.length === 0 && (
                <div className="flex flex-col items-center justify-center py-24 gap-3 text-white/20">
                  <Search size={40} strokeWidth={1.5} />
                  <p className="text-[11px] font-black uppercase tracking-widest">
                    Start typing to search
                  </p>
                </div>
              )}
          </>
        )}
      </div>

      {/* ── Inline Post Viewer ─────────────────────────────────────────── */}
      <AnimatePresence>
        {viewingPost && (
          <>
            <motion.div
              className="absolute inset-0 z-10 bg-black/70"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setViewingPost(null)}
            />
            <motion.div
              className="absolute inset-x-4 top-1/2 z-20 rounded-3xl overflow-hidden shadow-2xl"
              style={{
                transform: "translateY(-50%)",
                background: "rgba(15,18,32,0.98)",
                border: "1px solid rgba(255,255,255,0.1)",
              }}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ type: "spring", stiffness: 300, damping: 28 }}
            >
              {/* header row */}
              <div className="flex items-center gap-3 px-4 py-3 border-b border-white/8">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-blue-600 border border-white/10 shrink-0">
                  {viewingPost.author_avatar ? (
                    <img
                      src={viewingPost.author_avatar}
                      className="w-full h-full object-cover"
                      alt=""
                      decoding="async"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white font-black text-sm">
                      {viewingPost.author_name?.[0]}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-black text-[13px] truncate">
                    {viewingPost.author_name}
                  </p>
                  <p className="text-white/30 text-[10px]">
                    {viewingPost.created_at
                      ? timeAgo(viewingPost.created_at)
                      : ""}
                  </p>
                </div>
                <button
                  onClick={() => setViewingPost(null)}
                  className="p-1.5 rounded-xl hover:bg-white/10 text-white/40 hover:text-white transition-all"
                >
                  <X size={16} />
                </button>
              </div>
              {/* media */}
              {viewingPost.media_url &&
                !/\.(mp4|webm|ogg|mov)/i.test(
                  viewingPost.media_url.split("?")[0],
                ) && (
                  <img
                    src={viewingPost.media_url}
                    className="w-full max-h-72 object-cover"
                    loading="lazy"
                    alt=""
                    decoding="async"
                  />
                )}
              {viewingPost.media_url &&
                /\.(mp4|webm|ogg|mov)/i.test(
                  viewingPost.media_url.split("?")[0],
                ) && (
                  <video
                    src={viewingPost.media_url}
                    className="w-full max-h-72 object-cover"
                    controls
                    playsInline
                    preload="none"
                  />
                )}
              {/* content */}
              {viewingPost.content && (
                <p className="text-white/80 text-[13px] leading-relaxed px-4 py-3">
                  {viewingPost.content}
                </p>
              )}
              {/* like row */}
              <div className="flex items-center gap-3 px-4 pb-4">
                <button
                  onClick={(e) => handleLikePost(e, viewingPost)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl transition-all active:scale-90"
                  style={{
                    background: likedPosts.has(viewingPost.id)
                      ? "rgba(239,68,68,0.15)"
                      : "rgba(255,255,255,0.06)",
                  }}
                >
                  <Heart
                    size={16}
                    fill={likedPosts.has(viewingPost.id) ? "#ef4444" : "none"}
                    className={
                      likedPosts.has(viewingPost.id)
                        ? "text-red-400"
                        : "text-white/40"
                    }
                  />
                  <span
                    className={`text-[12px] font-bold ${likedPosts.has(viewingPost.id) ? "text-red-400" : "text-white/40"}`}
                  >
                    {viewingPost.likes_count || 0} Likes
                  </span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// ── Actor Avatar ────────────────────────────────────────────────────────────────
const ActorAvatar = ({
  name,
  avatarUrl,
  size = 36,
}: {
  name: string;
  avatarUrl?: string;
  size?: number;
}) => (
  <div
    className="rounded-full overflow-hidden bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-black shrink-0 border-2 border-white/10"
    style={{ width: size, height: size, fontSize: size * 0.38 }}
  >
    {avatarUrl ? (
      <img
        src={avatarUrl}
        className="w-full h-full object-cover"
        alt=""
        decoding="async"
      />
    ) : (
      (name?.[0] || "?").toUpperCase()
    )}
  </div>
);

// ── Stat Pill ───────────────────────────────────────────────────────────────────
type DashTab = "posts" | "hooks" | "circles" | "likes" | "friends" | "magnet";
const DASH_TABS: {
  key: DashTab;
  label: string;
  icon: React.ReactNode;
  value: number;
}[] = [
  {
    key: "posts",
    label: "Posts",
    icon: <FileText size={15} />,
    value: 15,
  },
  {
    key: "hooks",
    label: "Hooks",
    icon: <Link2 size={15} />,
    value: 4,
  },
  {
    key: "circles",
    label: "Circles",
    icon: <Users size={14} />,
    value: 5,
  },
  {
    key: "likes",
    label: "Likes",
    icon: <Heart size={15} />,
    value: 48,
  },
  {
    key: "friends",
    label: "Friends",
    icon: <Users size={15} />,
    value: 12,
  },
  {
    key: "magnet",
    label: "Links",
    icon: <Zap size={15} />,
    value: 9,
  },
];

// ── Main Header ────────────────────────────────────────────────────────────────
const Header = ({
  onProfileClick,
  onHomeClick,
  onSettingsClick,
  onNavigateToFeature,
  onChatClick,
  chatBadge,
  userId,
  onAddFriend,
}: {
  onProfileClick?: () => void;
  onHomeClick?: () => void;
  onSettingsClick?: () => void;
  onNavigateToFeature?: (feature: string) => void;
  onChatClick?: (e: React.MouseEvent) => void;
  chatBadge?: number;
  userId?: string;
  onAddFriend?: (targetId: string) => void;
}) => {
  const navigate = useNavigate();
  // ── Profile viewer (for routing follow notifications) ──────────────────────
  const { openProfile } = useProfileViewer();
  // ── Global navigation context ──────────────────────────────────────────────
  const { navigateToPost } = useNavigation();
  // ── Navigation context for feature switching ───────────────────────────────────
  const { setActiveFeature } = useNavigation();
  // ── Existing state ─────────────────────────────────────────────────────────
  const [notifications, setNotifications] = useState<Notif[]>([]);
  const [friendRequests, setFriendRequests] = useState<Notif[]>([]);
  const [showNotif, setShowNotif] = useState(false);
  // ── Real-time bell state ───────────────────────────────────────────────────
  const [hasNewNotif, setHasNewNotif] = useState(false);
  const [newNotifPreview, setNewNotifPreview] = useState<Notif | null>(null);
  const newNotifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (newNotifTimerRef.current) clearTimeout(newNotifTimerRef.current);
  }, []);
  const notifAudioRef    = useRef<HTMLAudioElement | null>(null);
  // ── Post thumbnail cache (entity_id → post media) ──────────────────────────
  const [postPreviewMap, setPostPreviewMap] = useState<Record<string, { media_url?: string; image_url?: string; cover_url?: string; type?: string; content?: string | null }>>({});
  const [showSearch, setShowSearch] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [userData, setUserData] = useState({
    full_name: "...",
    avatar_url: "",
    id: userId || "",
    bio: "",
    school: "",
    mobile: "",
    location: "",
  });

  // ── Power Dashboard state ──────────────────────────────────────────────────
  const [showDash, setShowDash] = useState(false);
  const [dashTab, setDashTab] = useState<DashTab>("friends");
  const [dashStats, setDashStats] = useState({
    posts: 0,
    hooks: 0,
    circles: 0,
    likes: 0,
    friends: 0,
    magnet: 0,
  });
  const [dashMagnetSent, setDashMagnetSent] = useState(0);
  const [dashMagnetReceived, setDashMagnetReceived] = useState(0);
  const [dashMagnetFetched, setDashMagnetFetched] = useState(false);
  const [dashFriends, setDashFriends] = useState<FriendEntry[]>([]);
  const [dashFriendsLoading, setDashFriendsLoading] = useState(false);
  const [dashPosts, setDashPosts] = useState<PostData[]>([]);
  const [dashHooks, setDashHooks] = useState<HookData[]>([]);
  const [dashHookPosts, setDashHookPosts] = useState<PostData[]>([]);
  const [dashCircles, setDashCircles] = useState<CircleData[]>([]);
  const [dashPostsFetched, setDashPostsFetched] = useState(false);
  const [dashHooksFetched, setDashHooksFetched] = useState(false);
  const [dashHookPostsFetched, setDashHookPostsFetched] = useState(false);
  const [dashHookPostsLoading, setDashHookPostsLoading] = useState(false);
  const [dashCirclesFetched, setDashCirclesFetched] = useState(false);

  // ── Friend removal state ───────────────────────────────────────────────────
  const [unfriendTarget, setUnfriendTarget] = useState<FriendEntry | null>(null);
  const [unfriendingId, setUnfriendingId] = useState<string | null>(null);

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const fetchProfile = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase
      .from("profiles")
      .select("full_name, avatar_url, bio, school, mobile, location")
      .eq("id", userId)
      .single();
    if (data) setUserData((prev) => ({ ...prev, ...data }));
  }, [userId]);

  // Post-type notifications whose entity_id refers to a row in the `posts` table
  const fetchNotifications = useCallback(async () => {
    const POST_MEDIA_TYPES = new Set([
      "like", "like_flick", "comment", "reply", "comment_reply", "mention",
      "post_mention", "post_pin", "new_post", "wall_post", "share", "hook_share",
      "reel_share", "video_share", "post_share",
    ]);
    if (!userId) return;
    const { data, error } = await supabase
      .from("notifications")
      .select("id, notifier_id, actor_id, type, entity_id, entity_type, content, is_read, created_at")
      .eq("notifier_id", userId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (data && data.length > 0) {
      // 1. Batch-fetch actor profiles
      const actorIds = [
        ...new Set(data.filter((n) => n.actor_id).map((n) => n.actor_id)),
      ];
      let profileMap: Record<string, { id: string; full_name: string; avatar_url?: string }> = {};
      if (actorIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name, avatar_url")
          .in("id", actorIds);
        profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
      }

      const marketplaceOrderIds = [
        ...new Set(
          data
            .filter((n) => n.type === "marketplace_order" && n.entity_id)
            .map((n) => n.entity_id as string),
        ),
      ];
      let orderPriceMap: Record<string, string | null> = {};
      if (marketplaceOrderIds.length > 0) {
        const { data: orderRows } = await supabase
          .from("marketplace_orders")
          .select("id,item_price")
          .eq("user_id", userId)
          .in("id", marketplaceOrderIds);
        orderPriceMap = Object.fromEntries(
          (orderRows || []).map((order) => [order.id, order.item_price]),
        );
      }

      setNotifications(
        data.map((n) => ({
          ...n,
          actor: profileMap[n.actor_id] || null,
          order_item_price: orderPriceMap[n.entity_id] ?? null,
        })),
      );

      // 2. Batch-fetch post media AND caption/content for post-type notifications (thumbnails + snippets)
      const postEntityIds = [
        ...new Set(
          data
            .filter((n) => POST_MEDIA_TYPES.has(n.type) && n.entity_id)
            .map((n) => n.entity_id as string),
        ),
      ];
      if (postEntityIds.length > 0) {
        const { data: postPreviews } = await supabase
          .from("posts")
          .select("id, media_url, image_url, cover_url, type, content")
          .in("id", postEntityIds);
        setPostPreviewMap(
          Object.fromEntries((postPreviews || []).map((p) => [p.id, p])),
        );
      } else {
        setPostPreviewMap({});
      }
    } else {
      setNotifications([]);
      setPostPreviewMap({});
    }
  }, [userId]);

  const fetchFriendRequests = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase
      .from("friendships")
      .select("id, sender_id, receiver_id, status, created_at")
      .eq("receiver_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(20);
    if (data && data.length > 0) {
      const senderIds = [...new Set(data.map((r) => r.sender_id))];
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url")
        .in("id", senderIds);
      const profileMap = Object.fromEntries(
        (profiles || []).map((p) => [p.id, p]),
      );
      setFriendRequests(
        data.map((r) => ({ ...r, type: "friend_request", sender: profileMap[r.sender_id] || null })),
      );
    } else {
      setFriendRequests([]);
    }
  }, [userId]);

  // ── Dashboard Fetchers ─────────────────────────────────────────────────────
  const fetchDashStats = useCallback(async () => {
    if (!userId) return;
    const [postsRes, hooksRes, circlesRes, friendsRes, postsLikesRes, magnetSentRes] =
      await Promise.all([
        supabase
          .from("posts")
          .select("id", { count: "exact", head: true })
          .eq("author_id", userId),
        supabase
          .from("posts")
          .select("id", { count: "exact", head: true })
          .eq("author_id", userId)
          .or("type.eq.video,type.eq.reel,type.eq.hook,media_type.eq.video"),
        supabase
          .from("circle_members")
          .select("circle_id", { count: "exact", head: true })
          .eq("user_id", userId),
        supabase
          .from("friendships")
          .select("id", { count: "exact", head: true })
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .eq("status", "accepted"),
        supabase.from("posts").select("likes_count").eq("author_id", userId),
        supabase
          .from("magnet_chains")
          .select("id", { count: "exact", head: true })
          .eq("invited_by", userId),
      ]);
    const totalLikes = (postsLikesRes.data || []).reduce(
      (sum: number, p: { likes_count?: number }) => sum + (p.likes_count || 0),
      0,
    );
    setDashStats({
      posts: postsRes.count ?? 0,
      hooks: hooksRes.count ?? 0,
      circles: circlesRes.count ?? 0,
      likes: totalLikes,
      friends: friendsRes.count ?? 0,
      magnet: magnetSentRes.count ?? 0,
    });
  }, [userId]);

  const fetchDashFriends = useCallback(async () => {
    if (!userId) return;
    setDashFriendsLoading(true);
    console.log("[PowerDash] fetchDashFriends — userId:", userId);

    // Step 1: get accepted friendship rows
    const { data: rows, error } = await supabase
      .from("friendships")
      .select("id, sender_id, receiver_id")
      .eq("status", "accepted")
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .limit(50);

    console.log(
      "[PowerDash] friendships rows:",
      rows?.length ?? 0,
      "| error:",
      error ?? "none",
    );

    if (!rows || rows.length === 0) {
      setDashFriends([]);
      setDashFriendsLoading(false);
      return;
    }

    // Step 2: collect the friend's profile ids (the "other" person)
    const friendIds = rows.map((r: { sender_id: string; receiver_id: string }) =>
      r.sender_id === userId ? r.receiver_id : r.sender_id,
    );
    console.log("[PowerDash] friendIds to fetch profiles for:", friendIds);

    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, avatar_url, location")
      .in("id", friendIds);

    console.log("[PowerDash] profiles fetched:", profiles?.length ?? 0);

    const profileMap: Record<string, { id: string; full_name: string; avatar_url?: string; location?: string | null }> = Object.fromEntries(
      (profiles || []).map((p) => [p.id, p]),
    );

    const parsed: FriendEntry[] = rows
      .map((r: { id: string; sender_id: string; receiver_id: string }) => {
        const friendId = r.sender_id === userId ? r.receiver_id : r.sender_id;
        const p = profileMap[friendId];
        return p
          ? {
              friendshipId: r.id,
              id: p.id,
              full_name: p.full_name,
              avatar_url: p.avatar_url || "",
              location: p.location ?? null,
            }
          : null;
      })
      .filter((f): f is FriendEntry => !!f && !!f.id && !!f.avatar_url);

    console.log("[PowerDash] parsed friends:", parsed.length);
    setDashFriends(parsed);
    setDashFriendsLoading(false);
  }, [userId]);

  const fetchDashPosts = useCallback(async () => {
    if (!userId || dashPostsFetched) return;
    const { data } = await supabase
      .from("posts")
      .select("id,content,media_url,likes_count,created_at")
      .eq("author_id", userId)
      .order("created_at", { ascending: false })
      .limit(10);
    setDashPosts(data || []);
    setDashPostsFetched(true);
  }, [userId, dashPostsFetched]);

  const fetchDashHooks = useCallback(async () => {
    if (!userId || dashHooksFetched) return;
    const { data } = await supabase
      .from("page_followers")
      .select(
        "page_id, hook_pages(id,name,avatar_url,follower_count,followers_count)",
      )
      .eq("user_id", userId)
      .limit(20);
    setDashHooks((data as HookData[]) || []);
    setDashHooksFetched(true);
  }, [userId, dashHooksFetched]);

  const fetchDashHookPosts = useCallback(async () => {
    if (!userId || dashHookPostsFetched) return;
    setDashHookPostsLoading(true);
    const { data, error } = await supabase
      .from("posts")
      .select(
        "id,content,media_url,image_url,cover_url,type,media_type,created_at,likes_count",
      )
      .eq("author_id", userId)
      .or("type.eq.video,type.eq.reel,type.eq.hook,media_type.eq.video")
      .order("created_at", { ascending: false })
      .limit(12);
    if (error) {
      console.error("[PowerDash] hook videos failed:", error);
    }
    setDashHookPosts(data ?? []);
    setDashHookPostsFetched(true);
    setDashHookPostsLoading(false);
  }, [userId, dashHookPostsFetched]);

  const fetchDashCircles = useCallback(async () => {
    if (!userId || dashCirclesFetched) return;
    const { data } = await supabase
      .from("circle_members")
      .select(
        "circle_id, circles(id, name, cover_url, description, member_count, privacy)",
      )
      .eq("user_id", userId)
      .limit(20);
    const circles: CircleData[] = (data || []).map(item => {
      const c = item.circles?.[0];
      return c ? {
        id: c.id,
        name: c.name,
        cover_url: c.cover_url,
        description: c.description,
        member_count: c.member_count,
        privacy: c.privacy,
      } : null;
    }).filter(Boolean) as CircleData[];
    setDashCircles(circles);
    setDashCirclesFetched(true);
  }, [userId, dashCirclesFetched]);

  const fetchDashMagnets = useCallback(async () => {
    if (!userId || dashMagnetFetched) return;
    const [sentRes, receivedRes] = await Promise.all([
      supabase
        .from("magnet_chains")
        .select("id", { count: "exact", head: true })
        .eq("invited_by", userId),
      supabase
        .from("magnet_chains")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .not("invited_by", "is", null),
    ]);
    setDashMagnetSent(sentRes.count ?? 0);
    setDashMagnetReceived(receivedRes.count ?? 0);
    setDashMagnetFetched(true);
  }, [userId, dashMagnetFetched]);

  // ── Unfriend action ────────────────────────────────────────────────────────
  const confirmUnfriend = async () => {
    if (!unfriendTarget || unfriendingId) return;
    const target = unfriendTarget;
    setUnfriendTarget(null);
    setUnfriendingId(target.id);

    await supabase.from("friendships").delete().eq("id", target.friendshipId);

    setTimeout(() => {
      setDashFriends((prev) => prev.filter((f) => f.id !== target.id));
      setDashStats((prev) => ({
        ...prev,
        friends: Math.max(0, prev.friends - 1),
      }));
      setUnfriendingId(null);
    }, 220);

    toast.success("Friend removed.");
  };

  // ── Actions ───────────────────────────────────────────────────────────────
  const acceptRequest = async (reqId: string, senderId: string) => {
    setActionLoading(reqId);
    const { error } = await supabase
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", reqId);
    if (error) {
      toast.error("Request accept nahi ho saki: " + error.message);
      setActionLoading(null);
      return;
    }
    // Supabase trigger `notify_friend_accepted` fires automatically — no manual insert to avoid duplicates
    toast.success("Friend request accept ho gayi!");
    setFriendRequests((prev) => prev.filter((r) => r.id !== reqId));
    setActionLoading(null);
    // Refresh both parties' chat contact lists immediately
    window.dispatchEvent(new CustomEvent("flicks:contacts-refresh"));
  };

  const rejectRequest = async (reqId: string) => {
    setActionLoading(reqId + "_reject");
    await supabase
      .from("friendships")
      .update({ status: "rejected" })
      .eq("id", reqId);
    setFriendRequests((prev) => prev.filter((r) => r.id !== reqId));
    setActionLoading(null);
  };

  const markAllRead = async () => {
    if (!userId) return;
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("notifier_id", userId)
      .eq("is_read", false);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const markOneRead = async (id: string) => {
    // Mark the leader
    await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
    );
  };

  const markGroupRead = async (groupIds: string[]) => {
    if (groupIds.length === 0) return;
    await supabase.from("notifications").update({ is_read: true }).in("id", groupIds);
    setNotifications((prev) =>
      prev.map((n) => (groupIds.includes(n.id) ? { ...n, is_read: true } : n)),
    );
  };

  const playNotifSound = () => {
    try {
      // Reuse a single pre-loaded Audio instance so the browser doesn't
      // block playback due to creating a new element outside a user gesture.
      if (!notifAudioRef.current) {
        notifAudioRef.current = new Audio("/notif.wav");
        notifAudioRef.current.volume = 1.0;
      }
      notifAudioRef.current.currentTime = 0;
      notifAudioRef.current.play().catch(() => {
        // ignore autoplay errors
      });
    } catch {
      // ignore audio errors
    }
  };

  const handleNotifClick = (n: Notif) => {
    // Mark as read (handle grouped notifications)
    if (n._group && Array.isArray(n._group)) {
      const unreadInGroup = n._group.filter((g: Notif) => !g.is_read);
      if (unreadInGroup.length > 0) {
        markGroupRead(unreadInGroup.map((g: Notif) => g.id));
      }
    } else if (!n.is_read) {
      markOneRead(n.id);
    }

const payload = parseNotificationPayload(n.content);
    // Infer entity_type from notification type when not set in DB (legacy notifications)
    const postLikeNotificationTypes = new Set([
      "like", "like_flick", "comment", "reply", "comment_reply", "mention",
      "post_mention", "post_pin", "new_post", "wall_post", "share", "hook_share",
      "magnet_link", "magnet_accepted", "magnet", "post_reaction", "post_share",
      "post_comment", "post_like",
    ]);
    const inferredEntityType = postLikeNotificationTypes.has(n.type) ? "post" : "";
    const entityType = String(n.entity_type || payload.entity_type || payload.entityType || inferredEntityType || "")
      .toLowerCase()
      .replace(/-/g, "_");
    const entityId = firstNotificationId(
      n.entity_id,
      n.target_id,
      n.reference_id,
      payload.entity_id,
      payload.entityId,
      payload.target_id,
      payload.targetId,
    );

    if (n.type === "marketplace_order") {
      const orderId = firstNotificationId(
        entityId,
        payload.order_id,
        payload.orderId,
        payload.marketplace_order_id,
      );
      if (!orderId) {
        setShowNotif(false);
        toast.info("This order notification does not include an order link.");
        return;
      }
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-marketplace-order", {
        detail: { orderId },
      }));
      return;
    }

    // Product notifications use the marketplace item ID, not the order ID.
    let marketplaceItemId: string | null = null;
    const productNotificationTypes = new Set([
      "marketplace_item",
      "marketplace_product",
      "product_share",
    ]);
    const productPayloadId = firstNotificationId(
      payload.product_id,
      payload.productId,
      payload.item_id,
      payload.itemId,
      payload.marketplace_item_id,
      payload.marketplaceItemId,
    );
    if (
      productNotificationTypes.has(n.type) ||
      ["marketplace_item", "product"].includes(entityType) ||
      Boolean(productPayloadId)
    ) {
      marketplaceItemId = entityId || productPayloadId;
    }
    if (marketplaceItemId) {
      setShowNotif(false);
      onHomeClick?.();
      navigate(`/?marketplace_item=${encodeURIComponent(marketplaceItemId)}`);
      return;
    }

    // Story notifications → open story viewer
    const storyId = firstNotificationId(
      entityId,
      payload.story_id,
      payload.storyId,
    );
    if (
      (["story_view", "story_like", "story_comment"].includes(n.type) ||
        ["story", "stories"].includes(entityType)) &&
      storyId
    ) {
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-story", { detail: { storyId } }));
      return;
    }

    const surveyNotificationTypes = [
      "survey_like",
      "survey_comment",
      "survey_vote",
      "survey_response",
      "debate_challenge",
    ];
    const surveyId = firstNotificationId(
      entityType.startsWith("survey") || surveyNotificationTypes.includes(n.type)
        ? entityId
        : null,
      payload.survey_id,
      payload.surveyId,
    );
    if (
      surveyId &&
      (entityType.startsWith("survey") ||
        surveyNotificationTypes.includes(n.type))
    ) {
      setShowNotif(false);
      navigate(`/survey/${encodeURIComponent(surveyId)}`);
      return;
    }

    // Follow → open follower's profile; friend_accepted → open DM
    if (["follow", "friend_request"].includes(n.type) && n.actor_id) {
      setShowNotif(false);
      openProfile(n.actor_id);
      return;
    }
    if (n.type === "friend_accepted" && n.actor_id) {
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-chat", {
        detail: {
          userId: n.actor_id,
          full_name: n.actor?.full_name || "User",
          avatar_url: n.actor?.avatar_url || "",
        },
      }));
      return;
    }

    // Circle shares and moderation alerts point to a circle post; invites and
    // membership alerts point to the circle itself.
    const circlePostId = firstNotificationId(
      ["circle_share", "circle_post_like", "circle_post_comment", "circle_post_approved", "circle_post_rejected"].includes(n.type)
        ? entityId
        : null,
      entityType === "circle_post" ? entityId : null,
      payload.circle_post_id,
      payload.circlePostId,
    );
    if (circlePostId && (
      ["circle_share", "circle_post_like", "circle_post_comment", "circle_post_approved", "circle_post_rejected"].includes(n.type) ||
      entityType === "circle_post"
    )) {
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-circle", {
        detail: { postId: circlePostId },
      }));
      return;
    }
    const circleId = firstNotificationId(
      entityId,
      payload.circle_id,
      payload.circleId,
    );
    if (
      (["circle_join", "circle_invite"].includes(n.type) ||
        ["circle", "group"].includes(entityType)) &&
      circleId
    ) {
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-circle", {
        detail: { circleId },
      }));
      return;
    }

    // Hook / page notifications → navigate to that hook page
    const hookId = firstNotificationId(
      entityId,
      payload.hook_id,
      payload.hookId,
      payload.hook_page_id,
      payload.hookPageId,
    );
    if (["hook_post_like", "hook_post_comment", "hook_share",
         "hook_invite", "hook_follow", "hook_invite_accepted"].includes(n.type) && hookId) {
      setShowNotif(false);
      window.dispatchEvent(new CustomEvent("flicks:open-hook", {
        detail: { hookId },
      }));
      return;
    }

    // Post alerts deep-link to the post route so the target does not need to
    // already be loaded in the current feed.
    const postId = firstNotificationId(
      entityType === "post" || entityType === "posts" || entityType === "reel" || entityType === "flick"
        ? entityId
        : null,
      payload.post_id,
      payload.postId,
      payload.reel_id,
      payload.reelId,
    );
    const postTypes = [
      "like", "like_flick", "comment", "mention", "new_post", "wall_post",
      "magnet_link", "magnet_accepted", "magnet",
      "share", "reply", "comment_reply", "post_mention", "post_pin",
      "comment_report",
      "report_resolved_safe", "report_resolved_removed", "report_post_removed",
      "report_resolved_cleaned", "report_post_cleaned",
      "post_reported", "post_moderation_safe", "post_moderation_actioned",
    ];
    // Reel / video shares open the full-screen Reels overlay at that exact reel
    // (same Facebook-style hand-off the feed uses) instead of the post route.
    const sharedPostPreview = postId ? postPreviewMap[postId] : undefined;
    const isReelShare =
      REEL_SHARE_TYPES.has(n.type) &&
      Boolean(postId) &&
      (isReelPostKind(entityType) ||
        isReelPostKind(sharedPostPreview?.type) ||
        Boolean(firstNotificationId(payload.reel_id, payload.reelId)));
    if (isReelShare && postId) {
      setShowNotif(false);
      window.dispatchEvent(
        new CustomEvent("flicks:open-reels", { detail: { postId } }),
      );
      return;
    }

    if (postId && postTypes.includes(n.type) && entityType !== "report") {
      setShowNotif(false);
      // Use global navigation context to navigate to the post
      // This avoids opening a separate modal/detail box and keeps user in feed
      navigateToPost(postId, true);
      return;
    }

    // Some legacy report notifications store the report row ID. Resolve its
    // related post before opening the post detail route.
    const reportId = firstNotificationId(entityId, payload.report_id, payload.reportId);
    if (n.type === "report_submitted" && entityType === "report" && reportId) {
      setShowNotif(false);
      void supabase
        .from("reports")
        .select("post_id")
        .eq("id", reportId)
        .maybeSingle()
        .then(({ data }) => {
          const reportedPostId = firstNotificationId(data?.post_id, payload.post_id, payload.postId);
          if (reportedPostId) {
            // Use global navigation context to navigate to the post
            navigateToPost(reportedPostId, true);
          } else {
            toast.error("The reported post is no longer available.");
          }
        });
      return;
    }

    // A report-submitted notification created by the client stores a post ID.
    if (n.type === "report_submitted" && postId && entityType !== "report") {
      setShowNotif(false);
      // Use global navigation context to navigate to the post
      navigateToPost(postId, true);
      return;
    }

    // Moderation resolution notifications where entity_type is "report" —
    // resolve the report's post_id and deep-link to the post.
    if (entityType === "report" && [
      "report_resolved_safe",
      "report_resolved_removed",
      "report_resolved_cleaned",
    ].includes(n.type) && reportId) {
      setShowNotif(false);
      void supabase
        .from("reports")
        .select("post_id")
        .eq("id", reportId)
        .maybeSingle()
        .then(({ data }) => {
          const reportedPostId = firstNotificationId(data?.post_id, payload.post_id, payload.postId);
          if (reportedPostId) {
            // Use global navigation context to navigate to the post
            navigateToPost(reportedPostId, true);
          } else {
            toast.error("The reported post is no longer available.");
          }
        });
      return;
    }

    // Use entity_type as a fallback for newer or legacy notification types
    // that are not in the explicit type map above.
    if (entityId || postId || storyId || circlePostId || circleId || hookId || marketplaceItemId || surveyId) {
      if (["post", "posts", "reel", "flick"].includes(entityType)) {
        setShowNotif(false);
        // Use global navigation context to navigate to the post
        navigateToPost(postId || entityId!, true);
        return;
      }
      if (entityType === "circle_post") {
        setShowNotif(false);
        window.dispatchEvent(new CustomEvent("flicks:open-circle", {
          detail: { postId: circlePostId || entityId },
        }));
        return;
      }
      if (["hook", "hook_page", "page"].includes(entityType)) {
        setShowNotif(false);
        window.dispatchEvent(new CustomEvent("flicks:open-hook", {
          detail: { hookId: hookId || entityId },
        }));
        return;
      }
      if (["marketplace_item", "product"].includes(entityType)) {
        setShowNotif(false);
        onHomeClick?.();
        navigate(`/?marketplace_item=${encodeURIComponent(entityId)}`);
        return;
      }
      if (["order", "marketplace_order"].includes(entityType)) {
        setShowNotif(false);
        window.dispatchEvent(new CustomEvent("flicks:open-marketplace-order", {
          detail: { orderId: entityId },
        }));
        return;
      }
      if (["survey", "survey_response"].includes(entityType)) {
        setShowNotif(false);
        navigate(`/survey/${encodeURIComponent(surveyId || entityId)}`);
        return;
      }
    }

    // If an older/general alert has no target ID, at least open its actor's
    // profile; for genuinely targetless system alerts, explain why no page opens.
    if (n.actor_id) {
      setShowNotif(false);
      openProfile(n.actor_id);
      return;
    }
    setShowNotif(false);
    toast.info("This notification does not have a linked detail page.");
  };

  // ── Real-time setup ────────────────────────────────────────────────────────
  const fetchNotifsRef = useRef(fetchNotifications);
  const fetchFriendReqsRef = useRef(fetchFriendRequests);
  useEffect(() => {
    fetchNotifsRef.current = fetchNotifications;
  }, [fetchNotifications]);
  useEffect(() => {
    fetchFriendReqsRef.current = fetchFriendRequests;
  }, [fetchFriendRequests]);

  useEffect(() => {
    if (!userId) return;
    fetchProfile();
    fetchNotifsRef.current();
    fetchFriendReqsRef.current();

    const cleanupChannels = [
      subscribeWhileVisible(() =>
        supabase
          .channel(`notif-live-v2-${userId}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "notifications", filter: `notifier_id=eq.${userId}` },
            (payload) => {
              const row = (payload.new || payload.old) as Notif;
              if (row?.notifier_id !== userId) return;
              if (payload.eventType === "INSERT") {
                playNotifSound();
                setHasNewNotif(true);
                setNewNotifPreview(row);
                if (newNotifTimerRef.current) clearTimeout(newNotifTimerRef.current);
                newNotifTimerRef.current = setTimeout(() => {
                  setNewNotifPreview(null);
                }, 4500);
              }
              fetchNotifsRef.current();
            },
          )
          .subscribe(),
        { onVisible: () => { void fetchNotifsRef.current(); } },
      ),
      subscribeWhileVisible(() =>
        supabase
          .channel(`friend-live-v2-${userId}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "friendships", filter: `receiver_id=eq.${userId}` },
            (payload) => {
              const row = (payload.new || payload.old) as Record<string, unknown>;
              if (row?.receiver_id !== userId) return;
              fetchFriendReqsRef.current();
            },
          )
          .subscribe(),
        { onVisible: () => { void fetchFriendReqsRef.current(); } },
      ),
    ];
    return () => {
      cleanupChannels.forEach((cleanup) => cleanup());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // ── Fetch dashboard stats when it opens ────────────────────────────────────
  useEffect(() => {
    if (showDash) {
      fetchDashStats();
      fetchDashFriends();
    }
  }, [showDash, fetchDashStats, fetchDashFriends]);


  // ── Live DP update from Settings > Personal Info ───────────────────────────
  useEffect(() => {
    const avatarHandler = (e: Event) => {
      const url = (e as CustomEvent<{ url: string }>).detail?.url;
      if (url) setUserData((prev) => ({ ...prev, avatar_url: url }));
    };
    const profileHandler = () => {
      fetchProfile();
    };
    window.addEventListener("flicks-avatar-updated", avatarHandler);
    window.addEventListener("flicks-profile-updated", profileHandler);
    return () => {
      window.removeEventListener("flicks-avatar-updated", avatarHandler);
      window.removeEventListener("flicks-profile-updated", profileHandler);
    };
  }, [fetchProfile]);

  // ── Fetch tab-specific data on tab change ──────────────────────────────────
  useEffect(() => {
    if (!showDash) return;
    if (dashTab === "friends") fetchDashFriends();
    if (dashTab === "posts") fetchDashPosts();
    if (dashTab === "hooks") {
      fetchDashHooks();
      fetchDashHookPosts();
    }
    if (dashTab === "circles") fetchDashCircles();
    if (dashTab === "magnet") fetchDashMagnets();
  }, [
    dashTab,
    showDash,
    fetchDashFriends,
    fetchDashPosts,
    fetchDashHooks,
    fetchDashHookPosts,
    fetchDashCircles,
    fetchDashMagnets,
  ]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const totalBadge = unreadCount + friendRequests.length;
  const hasAnything = notifications.length > 0 || friendRequests.length > 0;
  // Grouping walks the whole list — keep it out of the render path so unrelated
  // Header re-renders (badges, audio, realtime) never rebuild it.
  const groupedNotifications = useMemo(
    () => groupNotifications(notifications),
    [notifications],
  );

  const openOwnTimeline = useCallback(() => {
    if (!userId) return;
    setShowDash(false);
    navigate(`/profile/${encodeURIComponent(userId)}`);
  }, [navigate, userId]);

  const openSavedItems = useCallback(() => {
    setShowDash(false);
    navigate("/saved");
  }, [navigate]);

  return (
    <>
      {/* ── GLASS HEADER ─────────────────────────────────────────────────── */}
      <header
        aria-label="Primary navigation"
        data-testid="primary-navigation"
        className="sticky top-0 z-[100] m-0 flex h-[50px] min-h-[50px] max-h-[50px] w-full items-center justify-between gap-1 border-b border-white/10 px-2 pt-0 pb-0 backdrop-blur-xl transition-colors sm:px-5"
        style={{
          background: "rgba(10, 14, 28, 0.85)",
          WebkitBackdropFilter: "blur(24px)",
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
          <div
            className="perf-flag flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 shadow-lg shadow-blue-500/30"
          >
            <span className="text-white font-black text-[12px] italic">F</span>
          </div>
          <FlicksLogo />
          <div className="inline-flex flex-shrink-0 items-center gap-1 rounded-full max-[479px]:hidden border border-white/10 bg-white/5 px-1.5 py-1 text-[8px] font-semibold tracking-wide text-white/55">
            <span>Made in India</span>
            <TirangaFlag />
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-0.5 sm:gap-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => setActiveFeature("Fame")}
            aria-label="Home"
            title="Home"
            data-testid="button-home"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-all duration-150 hover:bg-white/10 hover:shadow-[0_0_12px_rgba(163,230,53,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 min-[360px]:h-10 min-[360px]:w-10 sm:h-10 sm:w-10"
          >
            <Home size={22} strokeWidth={2} className="text-lime-300" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => setShowSearch(true)}
            aria-label="Search"
            title="Search"
            data-testid="button-search"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-all duration-150 hover:bg-white/10 hover:shadow-[0_0_12px_rgba(96,165,250,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 min-[360px]:h-10 min-[360px]:w-10 sm:h-10 sm:w-10"
          >
            <Search size={22} strokeWidth={2} className="text-blue-300" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => {
              setShowNotif((v) => !v);
              if (!showNotif) {
                fetchFriendRequests();
                setHasNewNotif(false);
                setNewNotifPreview(null);
                if (newNotifTimerRef.current) clearTimeout(newNotifTimerRef.current);
              }
            }}
            aria-label={totalBadge > 0 ? `Notifications, ${totalBadge} unread` : "Notifications"}
            title="Notifications"
            data-testid="button-notifications"
            className="relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-all duration-150 hover:bg-white/10 hover:shadow-[0_0_12px_rgba(96,165,250,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 min-[360px]:h-10 min-[360px]:w-10 sm:h-10 sm:w-10"
            style={{
              background: hasNewNotif ? "rgba(239,68,68,0.12)" : undefined,
              borderColor: hasNewNotif ? "rgba(239,68,68,0.5)" : undefined,
            }}
          >
            {/* Pulse glow ring — only when new notification */}
            <AnimatePresence>
              {hasNewNotif && (
                <span
                  key="notif-pulse"
                  className="perf-notif-pulse absolute inset-0 rounded-2xl pointer-events-none"
                  style={{ background: "rgba(239,68,68,0.35)", border: "1.5px solid rgba(239,68,68,0.55)" }}
                />
              )}
            </AnimatePresence>
            {/* Bell icon — rings on new notif */}
            <div className={hasNewNotif ? "perf-bell" : undefined}>
              <Bell
                size={22}
                strokeWidth={2}
                className={hasNewNotif ? "text-red-400 drop-shadow-md" : "text-blue-300 drop-shadow-md"}
              />
            </div>
            {totalBadge > 0 && (
              <motion.span
                key={totalBadge}
                initial={{ scale: 0.5 }}
                animate={{ scale: 1 }}
                className="pointer-events-none absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#0a0e1c] bg-red-500 px-0.5 text-[10px] font-semibold leading-none text-white"
              >
                {totalBadge > 99 ? "99+" : totalBadge}
              </motion.span>
            )}
          </motion.button>
          {/* Chat — opens full-screen messenger */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onChatClick?.(e);
            }}
            aria-label={chatBadge && chatBadge > 0 ? `Chat, ${chatBadge} unread` : "Chat"}
            title="Chat"
            data-testid="button-chat"
            className="relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-all duration-150 hover:bg-white/10 hover:shadow-[0_0_12px_rgba(96,165,250,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 min-[360px]:h-10 min-[360px]:w-10 sm:h-10 sm:w-10"
          >
            <MessageCircle size={22} strokeWidth={2} className="text-blue-300" />
            {chatBadge && chatBadge > 0 && (
              <span className="pointer-events-none absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#0a0e1c] bg-red-500 px-0.5 text-[10px] font-semibold leading-none text-white">
                {chatBadge > 99 ? "99+" : chatBadge}
              </span>
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={onSettingsClick}
            aria-label="Settings"
            title="Settings"
            data-testid="button-settings"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-all duration-150 hover:bg-white/10 hover:shadow-[0_0_12px_rgba(163,230,53,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 min-[360px]:h-10 min-[360px]:w-10 sm:h-10 sm:w-10"
          >
            <Settings size={22} strokeWidth={2} className="text-lime-300" />
          </motion.button>

          {/* Avatar → opens Power Dashboard */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => {
              setDashMagnetFetched(false); // always re-fetch counts on open
              setDashMagnetSent(0);
              setDashMagnetReceived(0);
              setShowDash(true);
              setDashFriends([]);
            }}
            aria-label="Open profile dashboard"
            title="Profile"
            data-testid="button-profile"
            className="relative flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full min-[360px]:h-9 min-[360px]:w-9 sm:h-10 sm:w-10 border-2 border-yellow-300/80 bg-white/5 p-0 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            style={{
              boxShadow:
                "0 0 0 1px rgba(96,165,250,0.75), 0 0 12px rgba(96,165,250,0.22), 0 0 10px rgba(250,204,21,0.3)",
            }}
          >
            {userData.avatar_url ? (
              <img
                src={userData.avatar_url}
                loading="lazy"
                className="w-full h-full object-cover"
                alt="Profile"
                decoding="async"
              />
            ) : (
              <div className="w-full h-full bg-blue-600 flex items-center justify-center text-white font-black text-xs">
                {userData?.full_name?.[0]?.toUpperCase() || "U"}
              </div>
            )}
          </motion.button>
        </div>
      </header>

      {/* ── REAL-TIME NOTIFICATION PREVIEW TOAST ─────────────────────────── */}
      <AnimatePresence>
        {newNotifPreview && !showNotif && (
          <motion.div
            key="notif-preview-toast"
            initial={{ opacity: 0, y: -12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ type: "spring", damping: 22, stiffness: 260 }}
            className="fixed right-3 z-[120] w-[calc(100vw-24px)] max-w-[340px] rounded-2xl overflow-hidden cursor-pointer"
            style={{ top: "calc(env(safe-area-inset-top, 0px) + 16px)", background: "#FFFFFF", border: "1px solid #E6DEC8", boxShadow: "0 14px 40px rgba(74,52,32,0.18)", backdropFilter: "blur(20px)" }}
            onClick={() => {
              setShowNotif(true);
              setHasNewNotif(false);
              setNewNotifPreview(null);
              if (newNotifTimerRef.current) clearTimeout(newNotifTimerRef.current);
              fetchFriendRequests();
            }}
          >
            {/* Red accent bar at top */}
            <div className="h-0.5 w-full" style={{ background: "linear-gradient(90deg, #8B1E1E, #B4322A, #8B1E1E)" }} />
            <div className="flex items-center gap-3 px-4 py-3">
              {/* Notification icon chip */}
              <div className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: "#FBE9E6", border: "1px solid #E8CFC7" }}>
                {(() => {
                  const meta = NOTIF_META[newNotifPreview.type];
                  return meta
                    ? <span className="text-base text-[#8B1E1E]">{meta.icon}</span>
                    : <Bell size={16} className="text-[#8B1E1E]" />;
                })()}
              </div>
              {/* Text content */}
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-black text-[#8B1E1E] uppercase tracking-widest mb-0.5">
                  New notification
                </p>
                <p className="text-[#3A2C22] text-[13px] font-semibold leading-snug line-clamp-2">
                  {(() => {
                    const actorName = newNotifPreview.actor?.full_name;
                    const action = formatNotifAction(newNotifPreview.type, newNotifPreview.content);
                    if (actorName) return `${actorName} ${action.text}`;
                    return action.text || "New activity";
                  })()}
                </p>
              </div>
              {/* Dismiss */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setNewNotifPreview(null);
                  if (newNotifTimerRef.current) clearTimeout(newNotifTimerRef.current);
                }}
                className="shrink-0 p-1.5 rounded-full text-[#A08D78] hover:text-[#8B1E1E] hover:bg-[#F1E7D7] transition-all"
              >
                <X size={14} />
              </button>
            </div>
            {/* Progress bar — empties over 4.5s to signal auto-dismiss */}
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 4.5, ease: "linear" }}
              className="h-0.5 origin-left"
              style={{ background: "linear-gradient(90deg, #8B1E1E, #B4322A)" }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── SEARCH MODAL ─────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showSearch && (
          <SearchModal
            onClose={() => setShowSearch(false)}
            userId={userId}
            onAddFriend={onAddFriend}
            onNavigateToFeature={onNavigateToFeature}
          />
        )}
      </AnimatePresence>

      {/* ── NOTIFICATIONS DRAWER ─────────────────────────────────────────── */}
      <AnimatePresence>
        {showNotif && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(e) => { e.stopPropagation(); setShowNotif(false); }}
              className="fixed inset-0 z-[105]"
              style={{ background: "rgba(42, 27, 18, 0.45)" }}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="fixed top-0 right-0 h-full w-full max-w-sm z-[110] flex flex-col overflow-hidden overflow-x-hidden transform-gpu"
              style={{
                maxWidth: "min(100vw, 384px)",
                background: "#FAF6EE",
                borderLeft: "1px solid #E6DEC8",
                boxShadow: "-18px 0 48px rgba(74, 52, 32, 0.18)",
              }}
            >
              {/* Header Section */}
              <div
                className="px-4 pb-3 flex items-center justify-between shrink-0 relative overflow-hidden"
                style={{
                  paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)",
                  background: "linear-gradient(135deg, #FFFDF8 0%, #F7F1E5 100%)",
                  borderBottom: "1px solid #E6DEC8",
                }}
              >
                {/* Soft warm wash behind the title */}
                <div className="absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(90deg, rgba(139,30,30,0.05), transparent 45%, rgba(16,185,129,0.05))" }} />
                <div className="relative flex items-center gap-2">
                  <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ background: "#FBE9E6", border: "1px solid #E8CFC7" }}>
                    <Bell size={15} className="text-[#8B1E1E]" />
                  </div>
                  <div>
                    <h2 className="font-black tracking-wide text-[13px]" style={{ color: "#8B1E1E" }}>
                      Notifications
                    </h2>
                    <p className="text-[10px] font-medium" style={{ color: "#8A7763" }}>{notifications.length} notification{notifications.length !== 1 ? "s" : ""}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {unreadCount > 0 && (
                    <motion.button
                      onClick={markAllRead}
                      whileTap={{ scale: 0.95 }}
                      className="text-[10px] font-black transition-all px-2.5 py-1 rounded-xl hover:brightness-[0.98]"
                      style={{ color: "#8B1E1E", background: "#F6E8E4", border: "1px solid #E6CFC7" }}
                    >
                      Mark all read
                    </motion.button>
                  )}
                  <motion.button
                    onClick={() => setShowNotif(false)}
                    whileTap={{ scale: 0.9, rotate: -12 }}
                    className="p-2 rounded-xl text-[#9C8B78] hover:text-[#8B1E1E] hover:bg-[#F1E7D7] transition-all"
                  >
                    <X size={18} />
                  </motion.button>
                </div>
              </div>

              {/* Content Section */}
              <div className="flex-1 overflow-y-auto overscroll-contain">
                {!hasAnything ? (
                  <div className="h-full flex flex-col items-center justify-center gap-3 py-16" style={{ color: "#B6A48F" }}>
                    <Bell size={44} strokeWidth={1} />
                    <p className="text-[11px] font-black uppercase tracking-widest">
                      No notifications yet
                    </p>
                  </div>
                ) : (
                  <div className="pb-3">
                    {/* ── Friend Request Cards (large, prominent) ── */}
                    {friendRequests.length > 0 && (
                      <div className="px-3 pt-3 space-y-3">
                        <p className="text-[10px] font-black uppercase tracking-widest px-1" style={{ color: "#8A7763" }}>
                          Friend Requests ({friendRequests.length})
                        </p>
                        {friendRequests.map((req: Notif) => (
                          <motion.div
                            key={req.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="rounded-2xl p-4"
                            style={{ background: "#FFFFFF", border: "1px solid #E6DEC8", boxShadow: "0 2px 10px rgba(74,52,32,0.06)" }}
                          >
                            <div className="flex items-center gap-3 mb-3">
                              <div className="w-14 h-14 rounded-2xl overflow-hidden border-2 shrink-0" style={{ borderColor: "#E6DEC8" }}>
                                {req.sender?.avatar_url ? (
                                  <img src={req.sender.avatar_url} className="w-full h-full object-cover" loading="lazy" decoding="async" alt="" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-white font-black text-xl" style={{ background: "#8B1E1E" }}>
                                    {req.sender?.full_name?.[0]?.toUpperCase() || "?"}
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-black text-[15px] truncate" style={{ color: "#8B1E1E" }}>{req.sender?.full_name || "Unknown"}</p>
                                <p className="text-[12px] mt-0.5" style={{ color: "#7A6A58" }}>wants to be your friend</p>
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={() => acceptRequest(req.id, req.sender_id)}
                                disabled={actionLoading === req.id + "_accept"}
                                className="flex-1 py-2.5 rounded-xl text-white font-black text-[13px] active:scale-95 transition-all disabled:opacity-60"
                                style={{ background: "#8B1E1E" }}
                              >
                                {actionLoading === req.id + "_accept" ? "..." : "✓ Accept"}
                              </button>
                              <button
                                onClick={() => rejectRequest(req.id)}
                                disabled={actionLoading === req.id + "_reject"}
                                className="flex-1 py-2.5 rounded-xl font-black text-[13px] active:scale-95 transition-all disabled:opacity-60"
                                style={{ background: "#F4ECDD", color: "#5C4A3A", border: "1px solid #E6DEC8" }}
                              >
                                {actionLoading === req.id + "_reject" ? "..." : "✕ Decline"}
                              </button>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    )}

                    {/* ── Notifications List ── */}
                    {notifications.length > 0 && (
                      <div className="p-3 space-y-2">
                        {groupedNotifications.map((n: Notif & { _group?: Notif[] }) => {
                          const meta = NOTIF_META[n.type] || NOTIF_META["new_post"];
                          const action = formatNotifAction(n.type, n.content);
                          const marketplaceOrder = n.type === "marketplace_order"
                            ? parseMarketplaceOrderNotification(n.content) : null;
                          const richShare = ["share", "circle_share", "hook_share", "reel_share", "video_share", "post_share"].includes(n.type)
                            ? parseRichShare(n.content) : null;
                          const isMarketplaceOrder = n.type === "marketplace_order";
                          const isUnread = !n.is_read || (n._group && n._group.some((g: Notif) => !g.is_read));
                          const actorName = isMarketplaceOrder ? "Order update" : n._group
                            ? (n._group[0]?.actor?.full_name || "Someone")
                            : (n.actor?.full_name || "Someone");
                          const actorAvatar = isMarketplaceOrder ? null : n._group ? n._group[0]?.actor?.avatar_url : n.actor?.avatar_url;
                          const groupExtra = n._group && n._group.length > 1 ? n._group.length - 1 : 0;

                          // Referenced reel/post — used for the preview and for
                          // deciding whether a tap should open the Reels viewer.
                          const entityPreview = n.entity_id ? postPreviewMap[n.entity_id] : undefined;
                          const shareIsReel =
                            REEL_SHARE_TYPES.has(n.type) &&
                            (isReelPostKind(n.entity_type) || isReelPostKind(entityPreview?.type));
                          // Poster for the share card: notification thumbnail first,
                          // then the referenced reel's own cover/poster. Only real
                          // images qualify, so a stream URL can never break the tile.
                          const sharePreviewSrc = firstImagePreviewUrl(
                            richShare?.thumbnail_url,
                            entityPreview?.cover_url,
                            entityPreview?.image_url,
                            entityPreview?.media_url,
                          );
                          // Legacy share rows store plain text with no JSON payload;
                          // still show the poster card for a shared reel so the row
                          // never collapses to a bare line of text.
                          const showShareCard = Boolean(richShare) || shareIsReel;
                          const shareTitle =
                            richShare?.share_title ||
                            (entityPreview?.content || "").trim().slice(0, 70) ||
                            (shareIsReel ? "Shared reel" : "Shared post");
                          const shareDescription = richShare?.share_description || "";

                          // Post thumbnail for like/comment/reply notifications
                          const postThumb = (() => {
                            if (richShare || isMarketplaceOrder || showShareCard) return null; // share cards render their own preview
                            return firstImagePreviewUrl(
                              entityPreview?.cover_url,
                              entityPreview?.image_url,
                              entityPreview?.media_url,
                            );
                          })();

                          return (
                            <div
                              key={n.id}
                              onClick={() => handleNotifClick(n)}
                              className={`flex items-start gap-3 p-3.5 rounded-2xl cursor-pointer transition-colors duration-150 relative overflow-hidden active:scale-[0.99] border ${isUnread ? "border-[#CFE9DC]" : "border-[#E6DEC8] hover:border-[#D8CBB0]"}`}
                              style={{
                                background: isUnread ? "#FFFDF7" : "#FFFFFF",
                                boxShadow: isUnread
                                  ? "0 2px 14px rgba(139,30,30,0.06), inset 3px 0 0 #10B981"
                                  : "0 1px 6px rgba(74,52,32,0.05)",
                              }}
                            >
                              {/* Unread accent bar */}
                              {isUnread && (
                                <div className="absolute left-0 top-0 bottom-0 w-1" style={{ background: "linear-gradient(180deg, #10B981, #059669)" }} />
                              )}

                              {/* Actor avatar / type icon */}
                              <div className="relative shrink-0 z-10">
                                <div
                                  className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center border-2 transition-all duration-200"
                                  style={{
                                    borderColor: "#EDE3D0",
                                    background: actorAvatar ? "#F4ECDD" : "#FBE9E6",
                                    color: "#8B1E1E",
                                    boxShadow: "0 1px 3px rgba(74,52,32,0.10)",
                                  }}
                                >
                                  {actorAvatar ? (
                                    <img src={actorAvatar} className="w-full h-full object-cover" loading="lazy" decoding="async" alt="" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center rounded-full">
                                      {meta.icon}
                                    </div>
                                  )}
                                </div>
                                {/* Type badge chip on avatar */}
                                {actorAvatar && (
                                  <div
                                    className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center border-2 border-white text-[9px] text-white shadow-sm"
                                    style={{ background: "#8B1E1E" }}
                                  >
                                    {meta.icon}
                                  </div>
                                )}
                              </div>

                              <div className="flex-1 min-w-0 z-10">
                                {/* Actor name + action */}
                                {isMarketplaceOrder ? (
                                  <p className="text-[13px] leading-snug" style={{ color: "#3A2C22" }}>
                                    <span className="font-black" style={{ color: "#8B1E1E" }}>{actorName}</span>
                                    <span style={{ color: "#7A6A58" }}> · {marketplaceOrder?.event === "location" ? "shipment location updated" : marketplaceOrder?.event === "created" ? "new order received" : "status updated"}</span>
                                  </p>
                                ) : (
                                  <p className="text-[13px] leading-snug" style={{ color: "#3A2C22" }}>
                                    <span className="font-black" style={{ color: "#8B1E1E" }}>{actorName}</span>
                                    {groupExtra > 0 && (
                                      <span style={{ color: "#8A7763" }}> and {groupExtra} other{groupExtra > 1 ? "s" : ""}</span>
                                    )}
                                    {" "}<span className="font-medium" style={{ color: "#4B3A2C" }}>{action.text}</span>
                                  </p>
                                )}
                                {/* Comment quote */}
                                {action.quote && (
                                  <p className="text-[11px] mt-1 italic truncate leading-relaxed" style={{ color: "#7A6A58" }}>
                                    "{action.quote}"
                                  </p>
                                )}
                                {/* Reel / post share preview — poster from the
                                    referenced reel, placeholder if unavailable */}
                                {showShareCard && (
                                  <div className="mt-2 flex items-center gap-2.5 rounded-xl p-2 overflow-hidden" style={{ background: "#FAF6EE", border: "1px solid #E6DEC8" }}>
                                    <div className="relative w-12 h-12 shrink-0 rounded-lg overflow-hidden" style={{ border: "1px solid #E6DEC8", background: "linear-gradient(135deg, rgba(139,30,30,0.22), rgba(180,50,42,0.12))" }}>
                                      <div className="absolute inset-0 flex items-center justify-center">
                                        <Video size={16} style={{ color: "#8B1E1E", opacity: 0.7 }} />
                                      </div>
                                      {sharePreviewSrc && (
                                        <img
                                          src={sharePreviewSrc}
                                          alt=""
                                          loading="lazy"
                                          decoding="async"
                                          className="absolute inset-0 w-full h-full object-cover"
                                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                                        />
                                      )}
                                      {shareIsReel && (
                                        <div className="absolute inset-0 flex items-center justify-center" style={{ background: "linear-gradient(135deg, rgba(58,44,34,0.35), rgba(58,44,34,0.08))" }}>
                                          <div className="w-5 h-5 rounded-full flex items-center justify-center shadow" style={{ background: "#8B1E1E" }}>
                                            <div className="w-0 h-0 border-t-[5px] border-b-[5px] border-l-[7px] border-transparent border-l-white ml-0.5" />
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0 py-0.5">
                                      <p className="text-[11px] font-bold truncate" style={{ color: "#3A2C22" }}>{shareTitle}</p>
                                      <p className="text-[10px] truncate" style={{ color: "#8A7763" }}>
                                        {shareDescription || (shareIsReel ? "Tap to open this reel" : "Tap to view this post")}
                                      </p>
                                    </div>
                                  </div>
                                )}
                                {/* Post caption snippet for regular post notifications (like, comment, reply, etc.) */}
                                {postThumb && !richShare && !isMarketplaceOrder && entityPreview?.content && (
                                  <p className="text-[11px] mt-1 line-clamp-2 leading-relaxed" style={{ color: "#7A6A58" }}>
                                    {entityPreview.content}
                                  </p>
                                )}
                                {isMarketplaceOrder && (
                                  <div className="mt-2 flex gap-2.5 overflow-hidden rounded-xl p-2.5" style={{ background: "#FAF6EE", border: "1px solid #E6DEC8" }}>
                                    {marketplaceOrder?.thumbnail_url ? (
                                      <img src={marketplaceOrder.thumbnail_url} alt="" className="h-13 w-13 shrink-0 rounded-lg object-cover" style={{ border: "1px solid #E6DEC8" }} decoding="async" />
                                    ) : (
                                      <div className="grid h-13 w-13 shrink-0 place-items-center rounded-lg" style={{ background: "#FBE9E6", color: "#8B1E1E", border: "1px solid #E8CFC7" }}><Package size={18} /></div>
                                    )}
                                    <div className="min-w-0 flex-1 py-0.5">
                                      <p className="truncate text-[11px] font-bold" style={{ color: "#3A2C22" }}>{marketplaceOrder?.item_title || "Marketplace order"}</p>
                                      {(marketplaceOrder?.item_price ?? n.order_item_price) != null && (
                                        <p className="mt-0.5 truncate text-[10px] font-extrabold" style={{ color: "#0F9D6A" }}>
                                          {formatRupeePrice(marketplaceOrder?.item_price ?? n.order_item_price)}
                                        </p>
                                      )}
                                      <p className="mt-0.5 truncate text-[10px] font-semibold" style={{ color: "#8B1E1E" }}>Status: {marketplaceOrder?.status || "Updated"}</p>
                                      {marketplaceOrder?.event === "location" && marketplaceOrder.current_location && (
                                        <p className="truncate text-[10px]" style={{ color: "#7A6A58" }}>Current location: {marketplaceOrder.current_location}</p>
                                      )}
                                      {marketplaceOrder?.tracking_code && <p className="truncate text-[9px]" style={{ color: "#9C8B78" }}>{marketplaceOrder.tracking_code}</p>}
                                    </div>
                                  </div>
                                )}
                                {/* Timestamp + tap-to-view hint */}
                                <div className="flex items-center gap-1.5 mt-1.5">
                                  <p className="text-[10px] font-medium" style={{ color: "#9C8B78" }}>{timeAgo(n.created_at)}</p>
                                  {(postThumb || sharePreviewSrc) && (
                                    <span className="text-[9px] font-semibold flex items-center gap-0.5" style={{ color: "#8B1E1E", opacity: 0.85 }}>
                                      <span>·</span>{" "}
                                      {shareIsReel || isReelPostKind(entityPreview?.type)
                                        ? "Tap to open reel"
                                        : "Tap to view post"}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Post thumbnail — right side */}
                              {postThumb && (
                                <div className="shrink-0 w-14 h-14 rounded-xl overflow-hidden relative flex-shrink-0 z-10" style={{ border: "1px solid #E6DEC8", background: "#F4ECDD" }}>
                                  <img
                                    src={postThumb}
                                    alt=""
                                    className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                                    loading="lazy"
                                    decoding="async"
                                    onError={(e) => { (e.target as HTMLImageElement).parentElement!.style.display = "none"; }}
                                  />
                                  {/* Video indicator */}
                                  {(isReelPostKind(entityPreview?.type) ||
                                    /\.(mp4|webm|mov)/i.test(postThumb)) && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-black/40 via-black/20 to-transparent">
                                      <div className="w-5 h-5 rounded-full bg-white/90 flex items-center justify-center shadow-lg">
                                        <div className="w-0 h-0 border-t-[5px] border-b-[5px] border-l-[7px] border-transparent border-l-black ml-1" />
                                      </div>
                                    </div>
                                  )}
                                  {/* Photo indicator for images */}
                                  {entityPreview?.type === "image" && (
                                    <div className="absolute bottom-1.5 right-1.5 w-4.5 h-4.5 rounded-full bg-white/90 flex items-center justify-center shadow-lg">
                                      <Image size={9} className="text-slate-800" strokeWidth={2.5} />
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Unread dot */}
                              {isUnread && (
                                <div className="shrink-0 mt-2">
                                  <div className="w-2.5 h-2.5 rounded-full animate-pulse" style={{ background: "#10B981", boxShadow: "0 0 8px rgba(16,185,129,0.55)" }} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
      {/* ── POWER DASHBOARD DRAWER ────────────────────────────────────────── */}
      <AnimatePresence>
        {showDash && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowDash(false);
                setUnfriendTarget(null);
                setDashFriends([]);
              }}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[115]"
            />

            {/* Sidebar */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 26, stiffness: 210 }}
              className="power-dashboard-lemon fixed top-0 right-0 h-full w-full max-w-sm z-[120] flex flex-col overflow-hidden overflow-x-hidden"
              style={{
                maxWidth: "min(100vw, 384px)",
                background: "linear-gradient(160deg, #fffde8 0%, #fbfbe9 52%, #f4f6dc 100%)",
                borderLeft: "1px solid #e6e9c8",
              }}
            >
              {/* ── Dashboard Header ─────────────────────────────────────── */}
              <div
                className="power-dashboard-lemon-header relative px-5 pb-4 shrink-0"
                style={{
                  paddingTop: "calc(env(safe-area-inset-top, 0px) + 20px)",
                  background: "linear-gradient(135deg, #fff8c8 0%, #fffef4 72%, #f7f8e6 100%)",
                  borderBottom: "1px solid #e6e9c8",
                }}
              >
                {/* Close */}
                <button
                  onClick={() => {
                    setShowDash(false);
                    setUnfriendTarget(null);
                    setDashFriends([]);
                  }}
                  className="absolute right-4 p-1.5 hover:bg-white/10 rounded-full text-white/40 hover:text-white transition-all"
                  style={{ top: "calc(env(safe-area-inset-top, 0px) + 16px)" }}
                >
                  <X size={18} />
                </button>

                {/* Profile card */}
                <div className="flex gap-3 mb-4">
                  {/* Avatar */}
                  <button
                    type="button"
                    onClick={openOwnTimeline}
                    aria-label="Open your profile timeline"
                    className="w-16 h-16 rounded-2xl overflow-hidden border-2 shrink-0 self-start outline-none focus-visible:ring-2 focus-visible:ring-[#a2a953] focus-visible:ring-offset-2"
                    style={{
                      borderColor: "rgba(250,204,21,0.5)",
                      boxShadow: "0 0 18px rgba(250,204,21,0.3)",
                    }}
                  >
                    {userData.avatar_url ? (
                      <img
                        src={userData.avatar_url}
                        className="w-full h-full object-cover"
                        alt=""
                        decoding="async"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-black text-xl">
                        {userData?.full_name?.[0]?.toUpperCase() || "U"}
                      </div>
                    )}
                  </button>

                  {/* Name + bio + meta */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <button
                      type="button"
                      onClick={openOwnTimeline}
                      className="block max-w-full truncate text-left text-[16px] font-black leading-tight text-white outline-none focus-visible:underline"
                    >
                      {userData.full_name}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <Zap size={10} className="text-yellow-400" />
                      <span
                        className="text-red-600 text-[15px] font-black tracking-tight"
                      >
                        Power Dashboard
                      </span>
                    </div>

                    {/* Bio */}
                    {userData.bio ? (
                      <p className="text-[11px] text-white/55 leading-snug italic line-clamp-2 pt-0.5">
                        "{userData.bio}"
                      </p>
                    ) : null}

                    {/* School / Location / Mobile pills */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {userData.school ? (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-white/50 bg-white/5 border border-white/10 rounded-full px-2 py-0.5">
                          <BookOpen size={9} className="text-blue-400" />
                          <span className="truncate max-w-[100px]">
                            {userData.school}
                          </span>
                        </span>
                      ) : null}
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-white/50 bg-white/5 border border-white/10 rounded-full px-2 py-0.5">
                        <MapPin size={9} className="text-rose-400" />
                        <span className="truncate max-w-[110px]">
                          {userData.location || "Location not set"}
                        </span>
                      </span>
                      {userData.mobile ? (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-white/50 bg-white/5 border border-white/10 rounded-full px-2 py-0.5">
                          <Phone size={9} className="text-green-400" />
                          <span className="truncate max-w-[90px]">
                            {userData.mobile}
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="mb-3 grid grid-cols-2 gap-2" data-testid="power-dashboard-quick-actions">
                  <button
                    type="button"
                    onClick={openOwnTimeline}
                    data-testid="button-power-dashboard-profile"
                    className="power-dashboard-quick-action power-dashboard-profile-action col-span-2 inline-flex min-h-14 items-center justify-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a2a953] focus-visible:ring-offset-2"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#a6b548] text-[#303910]">
                      <UserRound size={18} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[13px] font-black">My Profile</span>
                      <span className="text-[10px] font-semibold opacity-75">
                        Open your full timeline
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={openSavedItems}
                    data-testid="button-power-dashboard-saved-items"
                    className="power-dashboard-quick-action col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 text-[11px] font-extrabold transition-colors hover:bg-[#f6f7e4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a2a953] focus-visible:ring-offset-2"
                  >
                    <Bookmark size={14} aria-hidden="true" />
                    Saved Items
                  </button>
                </div>

                {/* ── Six live statistic pills ──────────────────────────── */}
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {DASH_TABS.map((tab) => (
                    <motion.button
                      key={tab.key}
                      whileTap={{ scale: 0.92 }}
                      onClick={() => setDashTab(tab.key)}
                      type="button"
                      aria-pressed={dashTab === tab.key}
                      aria-label={`${tab.value} ${tab.label}`}
                      data-active={dashTab === tab.key ? "true" : "false"}
                      className="power-dashboard-stat-pill flex flex-col items-center gap-1 rounded-2xl border px-0.5 py-2 transition-all"
                    >
                      <span className="flex items-center justify-center">
                        {tab.icon}
                      </span>
                      <span className="font-black text-[13px] leading-none">
                        {tab.value}
                      </span>
                      <span className="text-[9px] font-black uppercase tracking-wide">
                        {tab.label}
                      </span>
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* ── Tab Content ──────────────────────────────────────────── */}
              <div className="flex-1 overflow-y-auto relative">
                {/* ── UNFRIEND CONFIRMATION ───────────────────────────── */}
                <AnimatePresence>
                  {unfriendTarget && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="power-dashboard-confirm-overlay absolute inset-0 z-10 flex items-center justify-center px-5"
                      style={{
                        background: "rgba(10,10,26,0.88)",
                        backdropFilter: "blur(12px)",
                      }}
                    >
                      <motion.div
                        initial={{ scale: 0.85, y: 20 }}
                        animate={{ scale: 1, y: 0 }}
                        exit={{ scale: 0.85, y: 20 }}
                        transition={{
                          type: "spring",
                          stiffness: 300,
                          damping: 22,
                        }}
                        className="power-dashboard-confirm-card w-full rounded-3xl p-6 text-center"
                        style={{
                          background:
                            "linear-gradient(145deg, #1a1a35, #12122a)",
                          border: "1.5px solid rgba(239,68,68,0.4)",
                          boxShadow: "0 20px 60px rgba(239,68,68,0.25)",
                        }}
                      >
                        <p className="text-white font-black text-[15px] leading-snug mb-2">
                          Unfriend{" "}
                          <span className="text-yellow-400">
                            {unfriendTarget.full_name}
                          </span>
                          ?
                        </p>
                        <p className="text-white font-black text-[15px] leading-snug mb-5">
                          They will be removed from your friends list.
                        </p>

                        <div className="flex gap-3">
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={confirmUnfriend}
                            data-power-dashboard-contrast="true"
                            className="flex-1 py-3 rounded-2xl font-black text-[13px] text-white transition-all"
                            style={{
                              background:
                                "linear-gradient(135deg, #dc2626, #b91c1c)",
                              boxShadow: "0 6px 20px rgba(220,38,38,0.45)",
                            }}
                          >
                            Unfriend
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={() => setUnfriendTarget(null)}
                            className="flex-1 py-3 rounded-2xl font-black text-[13px] text-white/70 border border-white/15 hover:bg-white/10 transition-all"
                          >
                            Cancel
                          </motion.button>
                        </div>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* ── FRIENDS TAB ──────────────────────────────────────── */}
                {dashTab === "friends" && (
                  <div className="p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <Users size={13} className="text-emerald-400" />
                      <p className="text-[11px] font-black uppercase tracking-widest">
                        Friends List
                      </p>
                    </div>

                    {/* ── Skeleton loader ── */}
                    {dashFriendsLoading && (
                      <div className="grid grid-cols-2 gap-3">
                        {[1, 2, 3, 4].map((i) => (
                          <div
                            key={i}
                            className="flex min-w-0 flex-col items-center rounded-2xl border px-3 py-4 text-center animate-pulse"
                            style={{
                              background: "#ffffff",
                              borderColor: "#e4e7c8",
                            }}
                          >
                            <div className="h-14 w-14 rounded-full bg-[#edf0d8]" />
                            <div className="mt-3 h-3 w-3/4 rounded-full bg-[#edf0d8]" />
                            <div className="mt-2 h-2 w-1/2 rounded-full bg-[#edf0d8]" />
                            <div className="mt-4 h-8 w-full rounded-xl bg-[#edf0d8]" />
                          </div>
                        ))}
                      </div>
                    )}
                    {dashFriendsLoading && (
                      <p className="text-center text-[11px] font-bold mt-2">
                        Loading friends...
                      </p>
                    )}

                    {/* ── Empty state ── */}
                    {!dashFriendsLoading && dashFriends.length === 0 && (
                      <div className="flex flex-col items-center justify-center py-16 gap-3">
                        <Users size={36} strokeWidth={1} />
                        <p className="text-[11px] font-black uppercase tracking-widest">
                          No friends yet.
                        </p>
                      </div>
                    )}

                    {/* ── Friends list ── */}
                    {!dashFriendsLoading && dashFriends.length > 0 && (
                      <div className="grid grid-cols-2 gap-3">
                        <AnimatePresence>
                          {dashFriends.map((f) => (
                            <motion.div
                              key={f.id}
                              layout
                              initial={{ opacity: 1, y: 0, scale: 1 }}
                              animate={
                                unfriendingId === f.id
                                  ? { opacity: 0, y: -4, scale: 0.97 }
                                  : { opacity: 1, y: 0, scale: 1 }
                              }
                              exit={{ opacity: 0, y: -4, scale: 0.97 }}
                              transition={{ duration: 0.2 }}
                              className="flex min-w-0 flex-col items-center rounded-2xl border p-3 text-center"
                              style={{
                                background: "#ffffff",
                                borderColor: "#e4e7c8",
                                boxShadow: "0 3px 12px rgba(75, 84, 31, 0.06)",
                              }}
                            >
                              {/* Avatar → opens this friend's full timeline */}
                              <button
                                type="button"
                                onClick={() => navigate(`/profile/${encodeURIComponent(f.id)}`)}
                                className="h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-[#e3e9b6] bg-[#edf0d8] outline-none focus-visible:ring-2 focus-visible:ring-[#a2a953] focus-visible:ring-offset-2"
                                aria-label={`Open ${f.full_name}'s timeline`}
                              >
                                {f.avatar_url ? (
                                  <img
                                    src={f.avatar_url}
                                    className="h-full w-full object-cover"
                                    alt={f.full_name}
                                    decoding="async"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-lg font-black text-[#48522a]">
                                    {(f.full_name || "?")[0].toUpperCase()}
                                  </div>
                                )}
                              </button>

                              {/* Name → opens this friend's full timeline */}
                              <button
                                type="button"
                                onClick={() => navigate(`/profile/${encodeURIComponent(f.id)}`)}
                                className="mt-2 w-full min-w-0 text-center outline-none focus-visible:underline"
                                aria-label={`Open ${f.full_name}'s timeline`}
                              >
                                <span className="block truncate text-[13px] font-bold">
                                  {f.full_name}
                                </span>
                              </button>
                              <span className="mt-1 block w-full truncate text-[10px] font-medium">
                                {f.location || "Location not set"}
                              </span>
                              <span className="mt-1 text-[10px] font-bold text-[#69752a]">
                                Friend
                              </span>

                              {/* ── UNFRIEND ACTION ── */}
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.97 }}
                                whileHover={{ scale: 1.02 }}
                                onClick={() => setUnfriendTarget(f)}
                                disabled={!!unfriendingId}
                                className="power-dashboard-unfriend mt-3 flex min-h-9 w-full items-center justify-center rounded-xl border px-2 py-2 text-[11px] font-bold transition-colors disabled:opacity-40"
                              >
                                Unfriend
                              </motion.button>
                            </motion.div>
                          ))}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                )}

                {/* ── POSTS TAB ────────────────────────────────────────── */}
                {dashTab === "posts" && (
                  <div className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <FileText size={13} className="text-indigo-400" />
                      <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                        Your Posts · {dashStats.posts}
                      </p>
                    </div>
                    {dashPosts.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-16 gap-3 text-white/20">
                        <FileText size={36} strokeWidth={1} />
                        <p className="text-[11px] font-black uppercase tracking-widest">
                          Koi post nahi abhi
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {dashPosts.map((post) => (
                          <div
                            key={post.id}
                            className="rounded-2xl p-3"
                            style={{
                              background: "rgba(255,255,255,0.04)",
                              border: "1px solid rgba(255,255,255,0.07)",
                            }}
                          >
                            {post.media_url && (
                              <div className="w-full h-24 rounded-xl overflow-hidden mb-2 bg-white/5">
                                <img
                                  src={post.media_url}
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                  alt=""
                                  decoding="async"
                                />
                              </div>
                            )}
                            {post.content && (
                              <p className="text-white/80 text-[13px] leading-snug line-clamp-3 mb-2">
                                {post.content}
                              </p>
                            )}
                            <div className="flex items-center gap-3">
                              <div className="flex items-center gap-1">
                                <Heart size={11} className="text-red-400" />
                                <span className="text-white/40 text-[10px] font-bold">
                                  {post.likes_count || 0}
                                </span>
                              </div>
                              <span className="text-white/25 text-[10px]">
                                {post.created_at
                                  ? timeAgo(post.created_at)
                                  : ""}
                              </span>
                              <SavePostButton
                                postId={String(post.id)}
                                onToggled={() => openSavedItems()}
                                className="ml-auto !text-[#64712b] hover:!bg-[#edf2be]"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ── HOOKS TAB ────────────────────────────────────────── */}
                {dashTab === "hooks" && (
                  <div className="space-y-5 p-4">
                    <section aria-label="Your Hooks">
                      <div className="mb-3 flex items-center gap-2">
                        <Video size={14} className="text-lime-600" />
                        <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                          Your Hooks · {dashStats.hooks}
                        </p>
                      </div>
                      {dashHookPostsLoading ? (
                        <div className="grid grid-cols-2 gap-2" role="status" aria-label="Loading Hooks">
                          {[0, 1].map((key) => (
                            <div key={key} className="aspect-[9/12] animate-pulse rounded-2xl bg-white/60" />
                          ))}
                        </div>
                      ) : dashHookPosts.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/60 py-8 text-center">
                          <Video size={28} strokeWidth={1.4} className="text-lime-700/60" />
                          <p className="text-[11px] font-bold text-white/55">No Hooks yet</p>
                          <p className="max-w-[220px] text-[10px] leading-relaxed text-white/40">
                            Short videos you create will appear here and on your timeline.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {dashHookPosts.map((post: PostData) => {
                            const videoUrl = String(post.media_url || "");
                            const canPlayVideo =
                              /\.(mp4|m4v|mov|webm)(?:[?#]|$)/i.test(videoUrl) ||
                              videoUrl.startsWith("data:video/");
                            const imageUrl = post.cover_url || post.image_url;
                            return (
                              <article
                                key={post.id}
                                className="overflow-hidden rounded-2xl border border-white/10 bg-white/80"
                                data-testid={`card-dashboard-hook-${post.id}`}
                              >
                                {canPlayVideo ? (
                                  <video
                                    src={videoUrl}
                                    poster={imageUrl || undefined}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    aria-label="Your Hook video"
                                    className="aspect-[9/12] w-full bg-black object-cover"
                                  />
                                ) : imageUrl ? (
                                  <img
                                    src={imageUrl}
                                    alt="Hook video cover"
                                    loading="lazy"
                                    decoding="async"
                                    className="aspect-[9/12] w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex aspect-[9/12] items-center justify-center bg-[#f0f3cf] text-[#697737]">
                                    <Video size={28} strokeWidth={1.5} />
                                  </div>
                                )}
                                <div className="p-2.5">
                                  {post.content ? (
                                    <p className="line-clamp-2 text-[11px] font-semibold text-white/80">
                                      {post.content}
                                    </p>
                                  ) : (
                                    <p className="text-[10px] font-medium text-white/50">Hook</p>
                                  )}
                                  <div className="mt-2 flex items-center justify-between text-[9px] font-semibold text-white/40">
                                    <span>{post.likes_count || 0} likes</span>
                                    <span>{post.created_at ? timeAgo(post.created_at) : ""}</span>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    <section className="border-t border-white/15 pt-4" aria-label="Pages you follow">
                    <div className="flex items-center gap-2 mb-3">
                      <Link2 size={13} className="text-purple-400" />
                      <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                        Pages You Follow
                      </p>
                    </div>
                    {dashHooks.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-16 gap-3 text-white/20">
                        <Link2 size={36} strokeWidth={1} />
                        <p className="text-[11px] font-black uppercase tracking-widest">
                          Koi page follow nahi kiya
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {dashHooks.map((item: HookData, i: number) => {
                          const page = item.hook_pages?.[0] as { id: string; name: string; avatar_url?: string | null; follower_count?: number; followers_count?: number } | undefined;
                          return (
                            <motion.div
                              key={item.page_id || i}
                              whileTap={{ scale: 0.97 }}
                              onClick={() => {
                                if (onNavigateToFeature) {
                                  setShowDash(false);
                                  onNavigateToFeature("Hooks");
                                }
                              }}
                              className="flex items-center gap-3 rounded-2xl px-3 py-2.5 cursor-pointer active:opacity-80"
                              style={{
                                background: "rgba(255,255,255,0.04)",
                                border: "1px solid rgba(255,255,255,0.07)",
                              }}
                            >
                              <div
                                className="w-10 h-10 rounded-xl overflow-hidden shrink-0"
                                style={{
                                  background:
                                    "linear-gradient(135deg, #7c3aed, #a855f7)",
                                }}
                              >
                                {page.avatar_url ? (
                                  <img
                                    src={page.avatar_url}
                                    className="w-full h-full object-cover"
                                    alt=""
                                    decoding="async"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-white font-black text-sm">
                                    {(page.name || "P")[0]}
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-white font-bold text-[13px] truncate">
                                  {page.name || "Hook Page"}
                                </p>
                                <p className="text-white/30 text-[10px]">
                                  {page.followers_count ||
                                    page.follower_count ||
                                    0}{" "}
                                  followers
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Link2
                                  size={12}
                                  className="text-purple-400/50"
                                />
                                <span className="text-[9px] text-purple-400/60 font-black uppercase">
                                  Open
                                </span>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    )}
                    </section>
                  </div>
                )}

                {/* ── CIRCLES TAB ──────────────────────────────────────── */}
                {dashTab === "circles" && (
                  <div className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Users size={13} className="text-orange-400" />
                      <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                        Circles You've Joined · {dashStats.circles}
                      </p>
                    </div>
                    {dashCircles.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-16 gap-3 text-white/20">
                        <Users size={36} strokeWidth={1} />
                        <p className="text-[11px] font-black uppercase tracking-widest">
                          Koi circle join nahi kiya
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {dashCircles.map((circle: CircleData, i: number) => {
                          return (
                            <motion.div
                              key={circle.id || i}
                              whileTap={{ scale: 0.97 }}
                              onClick={() => {
                                if (onNavigateToFeature) {
                                  setShowDash(false);
                                  onNavigateToFeature("Circle");
                                }
                              }}
                              className="flex items-center gap-3 rounded-2xl px-3 py-2.5 cursor-pointer active:opacity-80"
                              style={{
                                background: "rgba(255,255,255,0.04)",
                                border: "1px solid rgba(249,115,22,0.18)",
                              }}
                            >
                              <div
                                className="w-10 h-10 rounded-xl overflow-hidden shrink-0"
                                style={{
                                  background:
                                    "linear-gradient(135deg, #f97316, #ea580c)",
                                }}
                              >
                                {circle.cover_url ? (
                                  <img
                                    src={circle.cover_url}
                                    className="w-full h-full object-cover"
                                    alt=""
                                    decoding="async"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-white font-black text-sm">
                                    {(circle.name || "C")[0]}
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-white font-bold text-[13px] truncate">
                                  {circle.name || "Circle"}
                                </p>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <p className="text-white/30 text-[10px]">
                                    {circle.member_count || 0} members
                                  </p>
                                  {circle.privacy && (
                                    <span className="text-[9px] text-orange-400/60 bg-orange-400/10 px-1.5 py-0.5 rounded-full font-bold uppercase">
                                      {circle.privacy}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Users
                                  size={12}
                                  className="text-orange-400/50"
                                />
                                <span className="text-[9px] text-orange-400/60 font-black uppercase">
                                  Open
                                </span>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ── LIKES TAB ────────────────────────────────────────── */}
                {dashTab === "likes" && (
                  <div className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Heart size={13} className="text-rose-400" />
                      <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                        Total Likes Received
                      </p>
                    </div>
                    <div className="flex flex-col items-center justify-center py-8 mb-4">
                      <div
                        className="perf-pulse text-6xl mb-3"
                        style={{ "--perf-duration": "2s", "--perf-scale": "1.08" } as React.CSSProperties}
                      >
                        ❤️
                      </div>
                      <p
                        className="text-white font-black text-[48px] leading-none"
                        style={{ textShadow: "0 0 30px rgba(244,63,94,0.6)" }}
                      >
                        {dashStats.likes}
                      </p>
                      <p className="text-white/40 text-[12px] font-bold mt-2">
                        total likes on your posts
                      </p>
                    </div>
                    {dashPosts.length === 0 && (
                      <div className="text-center text-white/20 text-[11px] font-black uppercase tracking-widest py-4">
                        Koi post nahi abhi
                      </div>
                    )}
                    {dashPosts.length > 0 && (
                      <>
                        <p className="text-[9px] font-black text-white/30 uppercase tracking-widest mb-2">
                          Top Liked Posts
                        </p>
                        <div className="flex flex-col gap-2">
                          {[...dashPosts]
                            .sort(
                              (a, b) =>
                                (b.likes_count || 0) - (a.likes_count || 0),
                            )
                            .slice(0, 5)
                            .map((post) => (
                              <div
                                key={post.id}
                                className="flex items-center gap-3 rounded-2xl px-3 py-2.5"
                                style={{
                                  background: "rgba(255,255,255,0.04)",
                                  border: "1px solid rgba(255,255,255,0.07)",
                                }}
                              >
                                <div className="flex items-center gap-1 shrink-0">
                                  <Heart
                                    size={12}
                                    className="text-rose-400"
                                    fill="currentColor"
                                  />
                                  <span className="text-rose-300 font-black text-[13px]">
                                    {post.likes_count || 0}
                                  </span>
                                </div>
                                <p className="text-white/70 text-[12px] line-clamp-1 flex-1 min-w-0">
                                  {post.content || "(image post)"}
                                </p>
                              </div>
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* ── MAGNET / LINKS TAB ────────────────────────────────── */}
                {dashTab === "magnet" && (
                  <div className="p-4 space-y-4">
                    <div className="flex items-center gap-2 mb-1">
                      <Zap size={13} className="text-teal-400" />
                      <p className="text-[11px] font-black text-white/50 uppercase tracking-widest">
                        Viral Link Stats
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl p-4 border border-teal-500/20" style={{ background: "rgba(20,184,166,0.10)" }}>
                        <p
                            className="perf-pulse text-teal-300 font-black text-[36px] leading-none"
                            style={{ "--perf-duration": "2.5s", "--perf-scale": "1.06", textShadow: "0 0 24px rgba(20,184,166,0.5)" } as React.CSSProperties}
                        >
                          {dashMagnetSent}
                        </p>
                        <p className="text-white/45 text-[11px] font-bold uppercase tracking-wide mt-2">Links Sent</p>
                        <p className="text-white/25 text-[10px] mt-0.5">people you linked to a post</p>
                      </div>
                      <div className="rounded-2xl p-4 border border-purple-500/20" style={{ background: "rgba(124,58,237,0.10)" }}>
                        <p
                          className="perf-pulse text-purple-300 font-black text-[36px] leading-none"
                          style={{ "--perf-duration": "2.5s", "--perf-scale": "1.06", "--perf-delay": "0.4s", textShadow: "0 0 24px rgba(124,58,237,0.5)" } as React.CSSProperties}
                        >
                          {dashMagnetReceived}
                        </p>
                        <p className="text-white/45 text-[11px] font-bold uppercase tracking-wide mt-2">Links Received</p>
                        <p className="text-white/25 text-[10px] mt-0.5">times you were linked in</p>
                      </div>
                    </div>
                    {!dashMagnetFetched && (
                      <div className="flex justify-center py-6">
                        <div className="w-5 h-5 border-2 border-teal-400/30 border-t-teal-400 rounded-full animate-spin" />
                      </div>
                    )}
                    {dashMagnetFetched && dashMagnetSent === 0 && dashMagnetReceived === 0 && (
                      <div className="text-center py-6">
                        <p className="text-4xl mb-2">🧲</p>
                        <p className="text-white/30 text-[12px] font-bold">No viral links yet</p>
                        <p className="text-white/20 text-[11px] mt-1">Use the Link button on any post to start a chain</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
};

export default Header;
