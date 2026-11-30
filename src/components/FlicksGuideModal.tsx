// src/components/FlicksGuideModal.tsx
import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Book,
  HelpCircle,
  Info,
  Heart,
  Users,
  Share2,
  Tv,
  MessageSquare,
  MapPin,
  ShoppingBag,
  UserCheck,
  Shield,
  Sparkles,
  Zap,
  ArrowLeft
} from "lucide-react";
import { createPortal } from "react-dom";

interface FlicksGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: "en" | "hi";
}

interface GuideSection {
  id: string;
  title: { en: string; hi: string };
  icon: React.ElementType;
  color: string;
  content: { en: string; hi: string };
}

const guideSections: GuideSection[] = [
  {
    id: "shortcodes",
    title: { en: "Shortcodes & Commands", hi: "शॉर्टकोड और कमांड" },
    icon: Zap,
    color: "from-amber-500 to-orange-600",
    content: {
      en: "• @fame — Tag top creators and boost post reach across the Fame Feed.\n• @flicks — Tag official Flicks features and highlight video content.\n• @circle — Mention Circle community groups directly in posts or comments.\n• @hook — Trigger automated Hooks actions and interactive widgets.\n• @magnet — Activate Magnet Dashboard discovery for location-based vibes.\n• @pin — Pin important posts or memories to the top of your profile.",
      hi: "• @fame — शीर्ष क्रिएटर्स को टैग करें और फेम फ़ीड पर पोस्ट की पहुंच बढ़ाएं।\n• @flicks — आधिकारिक फ्लिक्स फ़ीचर्स को टैग करें और वीडियो सामग्री को हाइलाइट करें।\n• @circle — पोस्ट या टिप्पणियों में सीधे सर्कल कम्युनिटी समूहों का उल्लेख करें।\n• @hook — स्वचालित हुक्स क्रियाओं और इंटरैक्टिव विजेट्स को ट्रिगर करें।\n• @magnet — स्थान-आधारित वाइब्स के लिए मैग्नेट डैशबोर्ड डिस्कवरी को सक्रिय करें।\n• @pin — अपने प्रोफ़ाइल के शीर्ष पर महत्वपूर्ण पोस्ट या यादें पिन करें।"
    }
  },
  {
    id: "feed",
    title: { en: "Feed & Fame Feed", hi: "फ़ीड और फेम फ़ीड" },
    icon: Tv,
    color: "from-pink-500 to-rose-600",
    content: {
      en: "• Home Feed — Discover fresh posts, photos, and updates from connections and circles.\n• Fame Feed — High-energy trending creator content, viral reels, and community highlights.\n• Reels Mode — Vertical full-screen immersive video experience with smooth gesture controls.\n• Engagement — Like, comment, share, send tips, and boost content to expand your audience.",
      hi: "• होम फ़ीड — कनेक्शन और सर्किलों से नई पोस्ट, तस्वीरें और अपडेट खोजें।\n• फेम फ़ीड — उच्च-ऊर्जा ट्रेंडिंग क्रिएटर कंटेंट, वायरल रील्स और कम्युनिटी हाइलाइट्स।\n• रील्स मोड — सुचारू जेस्चर नियंत्रण के साथ वर्टिकल फुल-स्क्रीन इमर्सिव वीडियो अनुभव।\n• जुड़ाव — लाइक, कमेंट, शेयर, टिप्स भेजें और अपने दर्शकों को बढ़ाने के लिए सामग्री को बूस्ट करें।"
    }
  },
  {
    id: "hooks",
    title: { en: "Hooks Hub & Workflows", hi: "हुक हब और वर्कफ़्लो" },
    icon: Heart,
    color: "from-purple-500 to-indigo-600",
    content: {
      en: "• Reusable Actions — Create interactive post buttons, polls, and custom triggers.\n• Automation — Set up automated auto-replies, event signups, and notification alerts.\n• Marketplace Hooks — Sell products or offer services directly through interactive posts.\n• Pro Mode — Advanced scheduling, analytics, and revenue sharing tools for creators.",
      hi: "• रीयूजेबल एक्शन्स — इंटरैक्टिव पोस्ट बटन, पोल और कस्टम ट्रिगर बनाएं।\n• ऑटोमेशन — स्वचालित ऑटो-जवाब, ईवेंट साइनअप और नोटिफिकेशन अलर्ट सेट करें।\n• मार्केटप्लेस हुक्स — इंटरैक्टिव पोस्ट के माध्यम से सीधे उत्पाद बेचें या सेवाएं प्रदान करें।\n• प्रो मोड — क्रिएटर्स के लिए उन्नत शेड्यूलिंग, एनालिटिक्स और राजस्व साझाकरण उपकरण।"
    }
  },
  {
    id: "circle",
    title: { en: "Circle Communities", hi: "सर्कल कम्युनिटीज़" },
    icon: Users,
    color: "from-blue-500 to-cyan-600",
    content: {
      en: "• Niche Groups — Join or launch interest-based circles for sports, gaming, tech, or art.\n• Privacy Control — Create public, private, or invite-only community hubs.\n• Roles & Moderation — Assign admin and moderator badges with tailored permission levels.\n• Circle Shortcodes — Use @circle-name to broadcast updates to all group members instantly.",
      hi: "• नीच ग्रुप्स — खेल, गेमिंग, टेक या कला के लिए रुचि-आधारित सर्किलों में शामिल हों या शुरू करें।\n• गोपनीयता नियंत्रण — सार्वजनिक, निजी या केवल-आमंत्रण कम्युनिटी हब बनाएं।\n• भूमिकाएं और मॉडरेशन — अनुकूलित अनुमति स्तरों के साथ एडमिन और मॉडरेटर बैज असाइन करें।\n• सर्कल शॉर्टकोड — सभी समूह सदस्यों को तुरंत अपडेट प्रसारित करने के लिए @circle-name का उपयोग करें।"
    }
  },
  {
    id: "stories",
    title: { en: "Stories & Snapy Studio", hi: "स्टोरीज़ और स्नैपी स्टूडियो" },
    icon: Sparkles,
    color: "from-emerald-500 to-teal-600",
    content: {
      en: "• 24-Hour Moments — Express daily updates through photo and short video stories.\n• Interactive Stickers — Add location tags, music tracks, quotes, and Q&A stickers.\n• Snapy Studio — Built-in visual editor with filters, text overlays, and AR vibe effects.\n• Viewer Insights — Track story views, reactions, and direct replies in real time.",
      hi: "• 24-घंटे के पल — फोटो और छोटी वीडियो कहानियों के माध्यम से दैनिक अपडेट व्यक्त करें।\n• इंटरैक्टिव स्टिकर्स — स्थान टैग, संगीत ट्रैक, उद्धरण और प्रश्नोत्तर स्टिकर जोड़ें।\n• स्नैपी स्टूडियो — फिल्टर, टेक्स्ट ओवरले और एआर वाइब प्रभाव के साथ अंतर्निहित दृश्य संपादक।\n• दर्शक अंतर्दृष्टि — वास्तविक समय में कहानी दृश्य, प्रतिक्रियाएं और प्रत्यक्ष उत्तर ट्रैक करें।"
    }
  },
  {
    id: "chat",
    title: { en: "Chat19 & Voice/Video Calls", hi: "चैट19 और वॉयस/वीडियो कॉल" },
    icon: MessageSquare,
    color: "from-violet-500 to-fuchsia-600",
    content: {
      en: "• Instant Messaging — Fast 1-on-1 and group messaging powered by Chat19 engine.\n• High Quality Calls — Crystal clear HD audio and video calls with low latency.\n• Media Sharing — Send high-res photos, voice notes, documents, and live locations.\n• Encryption — End-to-end security protecting private conversations and media.",
      hi: "• त्वरित संदेश — Chat19 इंजन द्वारा संचालित तेज़ 1-ऑन-1 और समूह संदेश सेवा।\n• उच्च गुणवत्ता वाली कॉलें — कम विलंबता के साथ क्रिस्टल क्लियर एचडी ऑडियो और वीडियो कॉल।\n• मीडिया शेयरिंग — उच्च-रिज़ॉल्यूशन फ़ोटो, वॉयस नोट्स, दस्तावेज़ और लाइव स्थान भेजें।\n• एन्क्रिप्शन — निजी बातचीत और मीडिया की सुरक्षा करने वाली एंड-टू-एंड सुरक्षा।"
    }
  },
  {
    id: "nearby",
    title: { en: "Nearby & Discovery", hi: "आस-पास और डिस्कवरी" },
    icon: MapPin,
    color: "from-red-500 to-pink-600",
    content: {
      en: "• Proximity Matching — Connect with nearby users based on shared vibes and interests.\n• Local Events — Discover community meetups, local sales, and trending spots.\n• Privacy Shield — Hide or randomize exact location coordinates anytime in Settings.\n• Vibe Radar — See active members nearby ready to network or collaborate.",
      hi: "• निकटता मिलान — साझा वाइब्स और रुचियों के आधार पर आस-पास के उपयोगकर्ताओं से जुड़ें।\n• स्थानीय कार्यक्रम — कम्युनिटी मीटअप, स्थानीय बिक्री और ट्रेंडिंग स्पॉट खोजें।\n• गोपनीयता शील्ड — सेटिंग्स में किसी भी समय सटीक स्थान निर्देशांक छिपाएं या यादृच्छिक करें।\n• वाइब रडार — नेटवर्क या सहयोग के लिए तैयार पास के सक्रिय सदस्यों को देखें।"
    }
  },
  {
    id: "marketplace",
    title: { en: "Marketplace & Business", hi: "मार्केटप्लेस और व्यवसाय" },
    icon: ShoppingBag,
    color: "from-yellow-500 to-amber-600",
    content: {
      en: "• Local Storefronts — List products, digital goods, or services with zero platform barrier.\n• Direct Orders — Receive buyer inquiries, manage order statuses, and process payouts.\n• Shipping Updates — Track shipping, courier dispatches, and delivery confirmations.\n• Creator Shop — Link your marketplace inventory directly to your profile and posts.",
      hi: "• स्थानीय स्टोरफ्रंट — शून्य प्लेटफॉर्म बाधा के साथ उत्पाद, डिजिटल सामान या सेवाएं सूचीबद्ध करें।\n• प्रत्यक्ष आदेश — खरीदार पूछताछ प्राप्त करें, ऑर्डर स्थिति प्रबंधित करें और भुगतान संसाधित करें।\n• शिपिंग अपडेट — शिपिंग, कूरियर प्रेषण और वितरण पुष्टिकरण ट्रैक करें।\n• क्रिएटर शॉप — अपनी मार्केटप्लेस इन्वेंट्री को सीधे अपने प्रोफ़ाइल और पोस्ट से लिंक करें।"
    }
  },
  {
    id: "profile",
    title: { en: "Profile & Personalization", hi: "प्रोफ़ाइल और वैयक्तिकरण" },
    icon: UserCheck,
    color: "from-sky-500 to-blue-600",
    content: {
      en: "• Rich Profile — Customize bio, cover aura, social links, and custom badges.\n• Profile Lock — Lock profile content to connections only for extra privacy.\n• Preference Toggles — Dark/Light theme, notification sounds, language, and auto-play.\n• Activity History — Review your saved posts, liked reels, and recent interactions.",
      hi: "• समृद्ध प्रोफ़ाइल — बायो, कवर आभा, सामाजिक लिंक और कस्टम बैज को अनुकूलित करें।\n• प्रोफ़ाइल लॉक — अतिरिक्त गोपनीयता के लिए केवल कनेक्शनों के लिए प्रोफ़ाइल सामग्री लॉक करें।\n• वरीयता टॉगल — डार्क/लाइट थीम, अधिसूचना ध्वनियां, भाषा और ऑटो-प्ले।\n• गतिविधि इतिहास — अपनी सहेजी गई पोस्ट, पसंद की गई रील्स और हाल की बातचीत की समीक्षा करें।"
    }
  },
  {
    id: "magnet",
    title: { en: "Magnet Dashboard", hi: "मैग्नेट डैशबोर्ड" },
    icon: Share2,
    color: "from-emerald-600 to-green-700",
    content: {
      en: "• Local-First Analytics — Map nearby connections, regional trends, and active circles.\n• Vibe Matcher — Discover top matches based on shared hobbies and active shortcodes.\n• Business Overlay — Showcase local services and promotional banners to nearby users.\n• Export Insights — Generate performance summaries for posts, stories, and sales.",
      hi: "• लोकल-फर्स्ट एनालिटिक्स — पास के कनेक्शन, क्षेत्रीय रुझान और सक्रिय सर्किलों को मैप करें।\n• वाइब मैचर — साझा शौक और सक्रिय शॉर्टकोड के आधार पर शीर्ष मिलान खोजें।\n• बिजनेस ओवरले — आस-पास के उपयोगकर्ताओं को स्थानीय सेवाएं और प्रचार बैनर प्रदर्शित करें।\n• निर्यात अंतर्दृष्टि — पोस्ट, कहानियों और बिक्री के लिए प्रदर्शन सारांश तैयार करें।"
    }
  },
  {
    id: "whyflicks",
    title: { en: "Why Flicks India Is Different", hi: "फ्लिक्स इंडिया क्यों अलग है" },
    icon: Book,
    color: "from-indigo-600 to-purple-700",
    content: {
      en: "• Desi First — Tailored specifically for Indian culture, languages, and regional vibes.\n• Privacy First — Complete ownership over data with zero silent location tracking.\n• Creator Friendly — Direct monetization options via Hooks and Marketplace without middlemen.\n• All-In-One Hub — Feed, short videos, circles, chat, marketplace, and local radar in one app.",
      hi: "• देसी फ़र्स्ट — विशेष रूप से भारतीय संस्कृति, भाषाओं और क्षेत्रीय वाइब्स के लिए तैयार किया गया।\n• गोपनीयता सर्वोपरि — बिना किसी गुप्त स्थान ट्रैकिंग के डेटा पर पूर्ण स्वामित्व।\n• क्रिएटर फ्रेंडली — बिचौलियों के बिना हुक्स और मार्केटप्लेस के माध्यम से सीधे मुद्रीकरण विकल्प।\n• ऑल-इन-वन हब — एक ही ऐप में फ़ीड, छोटे वीडियो, सर्कल, चैट, मार्केटप्लेस और स्थानीय रडार।"
    }
  },
  {
    id: "safety",
    title: { en: "Safety, Privacy & Account Deletion", hi: "सुरक्षा, गोपनीयता और खाता हटाना" },
    icon: Shield,
    color: "from-red-600 to-rose-700",
    content: {
      en: "• Instant Block & Report — Block disruptive accounts or report abusive content instantly.\n• Private Mode — Make your account invisible to discovery search and proximity radar.\n• Data Controls — Download a full archive of your account data anytime.\n• Account Deletion — Permanently purge your profile and data in Settings > Account Security.",
      hi: "• त्वरित ब्लॉक और रिपोर्ट — विघटनकारी खातों को तुरंत ब्लॉक करें या अपमानजनक सामग्री की रिपोर्ट करें।\n• प्राइवेट मोड — अपने खाते को डिस्कवरी खोज और निकटता रडार से अदृश्य बनाएं।\n• डेटा नियंत्रण — किसी भी समय अपने खाता डेटा का पूरा संग्रह डाउनलोड करें।\n• खाता हटाना — सेटिंग्स > खाता सुरक्षा में अपने प्रोफ़ाइल और डेटा को स्थायी रूप से हटा दें।"
    }
  }
];

export default function FlicksGuideModal({ isOpen, onClose, lang }: FlicksGuideModalProps) {
  const t = (en: string, hi: string) => (language === "hi" ? hi : en);
  const [language, setLanguage] = useState<"en" | "hi">(lang);

  if (!isOpen) return null;

  const targetElement = typeof document !== "undefined"
    ? document.getElementById("modal-root") || document.body
    : null;

  if (!targetElement) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="guide-modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md overflow-hidden"
        onClick={onClose}
      >
        <motion.div
          key="guide-modal-card"
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl border border-white/20 bg-slate-950/95 text-white shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/10 bg-white/5 shrink-0">
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
                title="Back / Close"
                aria-label="Back"
              >
                <ArrowLeft size={20} />
              </button>
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-pink-500 flex items-center justify-center shadow-lg">
                <Book size={22} className="text-white" />
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  {t("Flicks Guide", "फ्लिक्स गाइड")}
                </h2>
                <p className="text-xs text-white/60">
                  {t("Complete user guide, shortcodes & features", "संपूर्ण उपयोगकर्ता गाइड, शॉर्टकोड और विशेषताएं")}
                </p>
              </div>
            </div>

            {/* Direct Hindi / English Toggles & Close */}
            <div className="flex items-center gap-2">
              <div className="flex bg-white/10 p-1 rounded-xl border border-white/15">
                <button
                  type="button"
                  onClick={() => setLanguage("en")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    language === "en"
                      ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage("hi")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    language === "hi"
                      ? "bg-gradient-to-r from-pink-600 to-rose-600 text-white shadow-md"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  हिन्दी
                </button>
              </div>

              <button
                onClick={onClose}
                className="p-2.5 rounded-xl hover:bg-white/10 text-white/60 hover:text-white transition-colors"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Body Content - Scrollable */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar">
            {guideSections.map((section) => {
              const IconComp = section.icon;
              return (
                <motion.div
                  key={section.id}
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-white/20 hover:bg-white/[0.07] transition-all"
                >
                  <div className="flex items-start gap-4">
                    <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${section.color} flex items-center justify-center shrink-0 shadow-md mt-0.5`}>
                      <IconComp size={20} className="text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base sm:text-lg font-bold text-white mb-2 flex items-center gap-2">
                        {section.title[language]}
                      </h3>
                        <p className="text-xs sm:text-sm text-white/80 leading-relaxed whitespace-pre-wrap font-sans">
                          {section.content[language]}
                        </p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-white/10 bg-white/5 shrink-0 flex items-center justify-between">
            <p className="text-xs text-white/50">
              {t("Swipe/scroll to explore all sections • Select language anytime", "सभी अनुभागों को देखने के लिए स्क्रॉल करें • किसी भी समय भाषा चुनें")}
            </p>
            <div className="flex items-center gap-2 text-white/40">
              <HelpCircle size={16} />
              <Info size={16} />
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    targetElement
  );
}
