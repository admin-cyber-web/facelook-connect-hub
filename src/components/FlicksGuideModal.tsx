// src/components/FlicksGuideModal.tsx
import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Globe, Book, HelpCircle, Info, Heart, Users, Share2 } from "lucide-react";
import { createPortal } from "react-dom";

interface FlicksGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: "en" | "hi";
}

const guideSections = [
  {
    id: "shortcodes",
    title: { en: "Shortcodes & Commands", hi: "शॉर्टकोड और कमांड" },
    icon: Book,
    content: {
      en: "Use @fame to tag friends in posts\n@flicks to tag Flicks features\n@circle to mention Circle groups\n@hook to trigger Hooks functionality\n@magnet to activate Magnet Dashboard",
      hi: "@fame का उपयोग दोस्तों को पोस्ट में टैग करने के लिए करें\n@flicks का उपयोग Flicks फीचर्स को टैग करने के लिए करें\n@circle का उपयोग सर्कल ग्रुप्स को मेंशन करने के लिए करें\n@hook का उपयोग हुक फंक्शनलिटी को ट्रिगर करने के लिए करें\n@magnet का उपयोग मैग्नेट डैशबोर्ड को एक्टिवेट करने के लिए करें"
    }
  },
  {
    id: "hooks",
    title: { en: "Hooks Hub", hi: "हुक हब" },
    icon: Heart,
    content: {
      en: "Create reusable actions for posts\nAutomate content processing\nSet up notification triggers\nManage user interactions\nCustom business workflows",
      hi: "पोस्ट के लिए रीयूजेबल एक्शन बनाएं\nकंटेंट प्रोसेसिंग को ऑटोमेट करें\nनोटिफिकेशन ट्रिगर सेट करें\nयूजर इंटरैक्शन को मैनेज करें\nकस्टम बिजनेस वर्कफ्लो बनाएं"
    }
  },
  {
    id: "circle",
    title: { en: "Circle Groups", hi: "सर्कल ग्रुप्स" },
    icon: Users,
    content: {
      en: "Private communities for interests\nAdmin controls and moderation\nEvent management\nChat and review workflows\nMember roles and permissions",
      hi: "रुचियों के लिए प्राइवेट कम्युनिटीज\nएडमिन कंट्रोल और मॉडरेशन\nइवेंट मैनेजमेंट\nचैट और रिव्यू वर्कफ्लो\nमेम्बर रोल्स और परमिशन्स"
    }
  },
  {
    id: "magnet",
    title: { en: "Magnet Dashboard", hi: "मैग्नेट डैशबोर्ड" },
    icon: Share2,
    content: {
      en: "Track post performance\nAnalytics and insights\nContent discovery\nTrending topics\nExport reports",
      hi: "पोस्ट परफॉर्मेंस को ट्रैक करें\nएनालिटिक्स और इनसाइट्स\nकंटेंट डिस्कवरी\nट्रेंडिंग टॉपिक्स\nएक्सपोर्ट रिपोर्ट्स"
    }
  }
];

export default function FlicksGuideModal({ isOpen, onClose, lang }: FlicksGuideModalProps) {
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  const [language, setLanguage] = useState<"en" | "hi">(lang);

  const handleLanguageToggle = () => {
    const nextLang = language === "en" ? "hi" : "en";
    setLanguage(nextLang);
  };

  if (!isOpen) return null;

  const modalRoot = typeof document !== "undefined" ? document.getElementById("modal-root") : null;

  if (!modalRoot) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="guide-modal"
        initial={{ opacity: 0, scale: 0.9, y: 50 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 50 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
        className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl border border-white/20 bg-white/5 backdrop-blur-xl p-6 shadow-2xl"
          style={{ background: "rgba(15,23,42,0.95)" }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
                <Book size={20} className="text-white" />
              </div>
              <h2 className="text-2xl font-black text-white">{t("Flicks Guide", "फ्लिक्स गाइड")}</h2>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleLanguageToggle}
                className="px-3 py-1 rounded-lg text-[11px] font-semibold border transition-colors bg-white/10 hover:bg-white/20 text-white"
              >
                {language === "en" ? "हिंदी" : "English"}
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition-colors"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Language selector tabs */}
          <div className="flex gap-2 mb-6">
            <button
              onClick={() => setLanguage("en")}
              className={`px-4 py-1 rounded-full text-sm font-medium transition-all ${language === "en" ? "bg-white text-slate-900" : "text-white/60 hover:text-white"}`}
            >
              English
            </button>
            <button
              onClick={() => setLanguage("hi")}
              className={`px-4 py-1 rounded-full text-sm font-medium transition-all ${language === "hi" ? "bg-white text-slate-900" : "text-white/60 hover:text-white"}`}
            >
              हिंदी
            </button>
          </div>

          {/* Guide content */}
          <div className="space-y-4">
            {guideSections.map((section) => (
              <motion.div
                key={section.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="p-4 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-400 to-purple-500 flex items-center justify-center mt-1 shrink-0">
                    {React.createElement(section.icon, { size: 16, className: "text-white" })}
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-bold text-white mb-1">{section.title[language]}</h3>
                    <p className="text-sm text-white/70 leading-relaxed whitespace-pre-wrap">
                      {section.content[language]}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>

          {/* Footer */}
          <div className="mt-6 pt-4 border-t border-white/20">
            <div className="flex items-center justify-between">
              <p className="text-xs text-white/50">{t("Swipe to scroll, tap language to switch", "स्क्रॉल करने के लिए स्वाइप करें, भाषा बदलने के लिए टैप करें")}</p>
              <div className="flex gap-2">
                <HelpCircle size={16} className="text-white/40" />
                <Info size={16} className="text-white/40" />
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    modalRoot
  );
}