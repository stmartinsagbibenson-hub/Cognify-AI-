import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

export function IntroSplash() {
  const [visible, setVisible] = useState(() => {
    try { return !sessionStorage.getItem("cognify-intro-seen"); }
    catch { return false; }
  });

  useEffect(() => {
    if (!visible) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setVisible(false);
      return;
    }
    const timeout = window.setTimeout(() => setVisible(false), 12_000);
    return () => window.clearTimeout(timeout);
  }, [visible]);

  const finish = () => {
    try { sessionStorage.setItem("cognify-intro-seen", "1"); }
    catch { /* Private browsing can disable session storage. */ }
    setVisible(false);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div className="intro-splash" initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
          <video className="intro-video" autoPlay muted playsInline onEnded={finish} onError={finish}>
            <source src="/cognify-intro.mp4" type="video/mp4" />
          </video>
          <div className="intro-mark"><Sparkles size={23} /><span>Cognify</span></div>
          <button type="button" className="intro-skip" onClick={finish}>Skip intro</button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
