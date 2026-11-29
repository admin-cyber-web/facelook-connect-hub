import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Shield } from "lucide-react";

const SUPPORT_EMAIL = "support@careflicks.in";

const sections = [
  {
    title: "1. Who we are",
    body: `Flicks India ("Flicks", "we", "us") is a social networking app operated in India. This Privacy Policy explains what information we collect, why we collect it, how it is used and shared, and the choices you have. It applies to the Flicks India Android app and the website at flicksindia.online.\n\nBy using Flicks India you agree to this policy. If you do not agree, please do not use the app.`,
  },
  {
    title: "2. Information you give us",
    body: `• Account details: your name, email address and profile photo received when you sign in with Google, plus the username, bio, date of birth, gender and city you add to your profile.\n• Social content: posts, captions, photos, videos, reels, stories, comments, replies, likes, votes, circle posts, hook/task content, polls, marketplace listings and messages you send to other users.\n• Support and reports: the content of reports you file, appeals you send, and messages you send to ${SUPPORT_EMAIL}.`,
  },
  {
    title: "3. Camera and microphone",
    body: `We ask for camera access only when you choose to take a photo or record a video (for example in a post, story, reel, Snapy studio or profile picture). We ask for microphone access only when you record a video with sound, send a voice note, or join an audio/video call.\n\nWe never turn on your camera or microphone in the background, and we never record without you starting the action. Recordings are uploaded only when you tap Post / Send. You can deny or revoke access at any time in Android Settings → Apps → Flicks India → Permissions; the app will keep working, only that feature will be unavailable.`,
  },
  {
    title: "4. Photos, videos and gallery access",
    body: `When you attach media, the app opens your system photo picker and you select the files yourself. We receive only the files you pick, not your whole gallery. Photos and videos you upload are stored on our servers and shown to the audience you choose (public, friends or private).\n\nIf you grant broad media access on older Android versions, we use it only to display your own gallery inside the picker. We do not scan, index or upload other files.`,
  },
  {
    title: "5. Location",
    body: `Location is optional and off by default. If you allow it, we use your approximate and/or precise location to show nearby people, local feeds, weather on the live ticker and location-based interest suggestions. Location is used in the app only; we do not track you in the background and we do not store a continuous location history.\n\nYou can turn location off at any time in the app or in Android Settings. Features that need location will simply show less local content.`,
  },
  {
    title: "6. Notifications and device data",
    body: `If you allow notifications, we store a push subscription identifier so we can send you alerts about likes, comments, friend requests, messages and app updates. You can turn notifications off in the app or in Android settings.\n\nWe also collect basic technical data needed to run the service: device model, app version, operating system, language, crash and error logs, and IP address used for security and abuse prevention.`,
  },
  {
    title: "7. How we use your information",
    body: `• To create and secure your account and sign you in.\n• To show your profile, posts, reels, stories and comments to the audience you selected.\n• To deliver messages, calls, notifications and friend suggestions.\n• To rank the feed, recommend people and content, and show local or interest-based results.\n• To keep the platform safe: detecting spam, abuse, impersonation and illegal content, and reviewing reports.\n• To comply with Indian law and respond to lawful requests.`,
  },
  {
    title: "8. Who we share it with",
    body: `We do not sell your personal data and we do not share your email or phone number with other users.\n\nWe use service providers ("processors") that process data only on our instructions:\n• Supabase — authentication, database and file storage (hosted on AWS).\n• Bunny.net CDN — delivery of images and videos.\n• OneSignal — web push notifications.\n• Agora — real-time audio/video calling.\n• Google Sign-In — account authentication, and Google Gemini for AI-assisted caption and suggestion features.\n\nWe may also disclose data if required by law, court order or a lawful government request, or to protect the rights and safety of our users. If Flicks India is ever merged or acquired, data may transfer to the successor under this same policy.`,
  },
  {
    title: "9. Public content and other users",
    body: `Flicks India is a social app. Anything you post as public — your name, username, photo, posts, reels, comments and likes — can be seen, copied or screenshotted by anyone. Private profiles limit who can see your content, but no platform can guarantee that another user will not screenshot or re-share what you send them.\n\nYou can block or report any user, and report any post, comment, reel or profile. Reports go to our moderation team, and blocked users can no longer see your content or contact you.`,
  },
  {
    title: "10. Storage and retention",
    body: `Your data is stored on Supabase infrastructure with encryption in transit and at rest, and access is restricted by row-level security so users can only reach data they are allowed to see.\n\nWe keep your account data while your account exists. When you delete your account, your profile, posts, media, comments and messages are removed or anonymised. A few records may be kept for a limited period where the law requires it or to resolve abuse and legal disputes — for example moderation and report records, and security logs (usually up to 90 days). Backups are rotated out within 30 days.`,
  },
  {
    title: "11. Your rights and choices",
    body: `You can, at any time:\n• Access and edit your profile information in Settings → Personal Info.\n• Delete individual posts, comments, stories and reels.\n• Control your audience with public/private profile and per-post privacy options.\n• Block users and manage your block list in Settings.\n• Turn off location, notifications and other permissions in Android settings.\n• Delete your whole account from Settings → Personal Info → Delete Account, or follow the steps on our account deletion page.\n\nYou may also email ${SUPPORT_EMAIL} to request a copy, correction or deletion of your data. We respond within 30 days.`,
  },
  {
    title: "12. Children",
    body: `Flicks India is not for children under 13. We do not knowingly collect data from children under 13. If we learn that an account belongs to a child under 13, we delete it and its data. Parents or guardians can contact ${SUPPORT_EMAIL} to request removal.`,
  },
  {
    title: "13. Security",
    body: `We use HTTPS for all traffic, encrypted storage, row-level security policies, scoped access tokens and moderation tooling. No system is perfectly secure, so please use a strong password on your Google account and never share your login with anyone. If you believe your account is compromised, contact ${SUPPORT_EMAIL} immediately.`,
  },
  {
    title: "14. Changes to this policy",
    body: `We may update this policy when features or laws change. The "Last updated" date at the top always shows the current version, and significant changes will be announced in the app. Continuing to use Flicks India after an update means you accept the revised policy.`,
  },
  {
    title: "15. Contact us",
    body: `Questions, complaints or data requests: ${SUPPORT_EMAIL}\nFlicks India · India\nWe aim to reply within 7 days for privacy requests and 30 days for formal data requests.`,
  },
];

const Privacy = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#020617] text-white">
      {/* Header */}
      <div className="sticky top-0 z-50 bg-[#020617]/80 backdrop-blur-2xl border-b border-white/10 px-4 py-4 flex items-center gap-4">
        <button
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="p-2 bg-white/5 border border-white/10 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-all"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-2">
          <Shield size={18} className="text-blue-400" />
          <h1 className="font-black text-base tracking-tight">Privacy Policy</h1>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        {/* Hero */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-3 pb-8 border-b border-white/10"
        >
          <div className="w-16 h-16 mx-auto rounded-[1.4rem] bg-gradient-to-br from-blue-500 via-blue-600 to-purple-700 flex items-center justify-center shadow-xl shadow-blue-500/30 border border-white/10">
            <span className="text-3xl font-black text-white">F</span>
          </div>
          <h2 className="text-2xl font-black tracking-tight">Flicks India</h2>
          <p className="text-sm text-white/40 font-medium">Privacy Policy · Last updated November 2026</p>
          <p className="text-xs text-white/45 font-medium max-w-md mx-auto leading-relaxed">
            This policy covers our Android app and website, including how we handle your camera,
            microphone, photos and videos, location, notifications and the content you post.
          </p>
        </motion.div>

        {/* Quick links */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            to="/delete-account"
            className="rounded-2xl px-4 py-3 bg-red-500/10 border border-red-500/25 text-red-300 text-xs font-black text-center hover:bg-red-500/15 transition-all"
          >
            Delete your account →
          </Link>
          <Link
            to="/terms"
            className="rounded-2xl px-4 py-3 bg-white/5 border border-white/10 text-white/70 text-xs font-black text-center hover:bg-white/10 transition-all"
          >
            Terms &amp; Conditions →
          </Link>
        </div>

        {/* Sections */}
        <div className="space-y-4">
          {sections.map((s, i) => (
            <motion.div
              key={s.title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 8) * 0.04 }}
              className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-2"
            >
              <h3 className="font-black text-sm text-blue-300">{s.title}</h3>
              <p className="text-xs text-white/60 leading-relaxed font-medium whitespace-pre-line">{s.body}</p>
            </motion.div>
          ))}
        </div>

        {/* Footer */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          className="text-center pt-8 border-t border-white/10 space-y-2"
        >
          <div className="inline-flex items-center gap-3 bg-white/5 border border-white/10 rounded-2xl px-6 py-3">
            <span className="text-xs font-black text-white/70 uppercase tracking-widest">Flicks</span>
            <span className="w-px h-4 bg-white/20" />
            <span className="text-xs font-black text-white/70 uppercase tracking-widest">Powered by VKT</span>
          </div>
          <p className="text-[10px] text-white/25 font-medium">© 2026 Flicks India. All rights reserved.</p>
        </motion.div>
      </div>
    </div>
  );
};

export default Privacy;
