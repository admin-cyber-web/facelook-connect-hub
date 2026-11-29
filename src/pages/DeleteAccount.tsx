import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Mail, ShieldAlert, Trash2 } from "lucide-react";

const SUPPORT_EMAIL = "support@careflicks.in";

const sections = [
  {
    title: "Option 1 — Delete from inside the app (fastest)",
    body: `1. Open the Flicks India app and sign in.\n2. Open the menu and tap Settings.\n3. Go to Personal Info and scroll down to the Danger Zone.\n4. Tap "Delete Account".\n5. Confirm with "Yes, Delete".\n\nYour deletion request is submitted immediately and our admin team processes it. You are signed out of the app while the request is under review.`,
  },
  {
    title: "Option 2 — Request deletion by email",
    body: `If you cannot open the app, email us from your registered Google account:\n\nTo: ${SUPPORT_EMAIL}\nSubject: Account Deletion Request\nBody: your full name, the email address linked to your Flicks India account, and your username.\n\nWe verify ownership of the account and process the request. You will receive a confirmation email once deletion is complete.`,
  },
  {
    title: "What gets deleted",
    body: `• Your profile: name, username, bio, photo, cover image and contact details.\n• All your posts, reels, stories, circle posts, hooks, polls, marketplace listings and uploaded photos/videos.\n• Your comments, replies, likes, votes and saved items.\n• Your messages and chat attachments.\n• Friend connections, follow relationships, block list and notification history.\n• Your push notification subscription and active session data.`,
  },
  {
    title: "What may be kept, and for how long",
    body: `We delete your data within 30 days of an approved request. A limited set of records may be retained where the law requires it or to keep the platform safe:\n\n• Moderation and report records, and records of banned or suspended accounts, for up to 12 months to prevent re-registration after abuse.\n• Security and server logs, for up to 90 days.\n• Records we must keep for tax, fraud-prevention or legal claims.\n\nThese records are not used for advertising or profiling and are deleted when the retention period ends.`,
  },
  {
    title: "Important notes",
    body: `• Deleting the app from your phone does NOT delete your account — you must use one of the two options above.\n• If you sign in within 30 days of submitting an in-app request, the request is cancelled and your account is restored.\n• Deleting your account does not delete messages other users already received or screenshots they took.\n• Deletion is permanent. Posts, followers and chats cannot be recovered afterwards.`,
  },
];

const DeleteAccount = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#020617] text-white">
      <div className="sticky top-0 z-50 bg-[#020617]/80 backdrop-blur-2xl border-b border-white/10 px-4 py-4 flex items-center gap-4">
        <button
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="p-2 bg-white/5 border border-white/10 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-all"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-2">
          <Trash2 size={18} className="text-red-400" />
          <h1 className="font-black text-base tracking-tight">Delete Your Account</h1>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-3 pb-8 border-b border-white/10"
        >
          <div className="w-16 h-16 mx-auto rounded-[1.4rem] bg-gradient-to-br from-red-500 via-rose-600 to-red-800 flex items-center justify-center shadow-xl shadow-red-500/30 border border-white/10">
            <Trash2 size={28} className="text-white" />
          </div>
          <h2 className="text-2xl font-black tracking-tight">Flicks India</h2>
          <p className="text-sm text-white/40 font-medium">Account Deletion · Updated November 2026</p>
          <p className="text-xs text-white/50 font-medium max-w-md mx-auto leading-relaxed">
            You can request deletion of your Flicks India account and all associated data at any
            time. Choose whichever option is easier for you.
          </p>
        </motion.div>

        <div className="space-y-4">
          {sections.map((s, i) => (
            <motion.div
              key={s.title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-2"
            >
              <h3 className="font-black text-sm text-red-300">{s.title}</h3>
              <p className="text-xs text-white/60 leading-relaxed font-medium whitespace-pre-line">{s.body}</p>
            </motion.div>
          ))}
        </div>

        <div className="rounded-2xl p-5 border border-amber-500/25 bg-amber-500/10 flex items-start gap-3">
          <ShieldAlert size={18} className="text-amber-400 mt-0.5 shrink-0" />
          <p className="text-[12.5px] text-amber-200/90 font-semibold leading-relaxed">
            Need help with a deletion request? Email{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline font-black">
              {SUPPORT_EMAIL}
            </a>{" "}
            and we will respond within 7 days.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=Account%20Deletion%20Request`}
            className="rounded-2xl px-4 py-3 bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-black text-center hover:bg-red-500/20 transition-all inline-flex items-center justify-center gap-2"
          >
            <Mail size={14} /> Email deletion request
          </a>
          <Link
            to="/privacy"
            className="rounded-2xl px-4 py-3 bg-white/5 border border-white/10 text-white/70 text-xs font-black text-center hover:bg-white/10 transition-all"
          >
            Read Privacy Policy →
          </Link>
        </div>

        <div className="text-center pt-8 border-t border-white/10">
          <p className="text-[10px] text-white/25 font-medium">© 2026 Flicks India. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
};

export default DeleteAccount;
