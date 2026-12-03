import { AnimatePresence, motion } from "framer-motion";
import { BookOpen } from "lucide-react";
import { useEffect, useState } from "react";
import "./IntroSplash.css";

const INTRO_SESSION_KEY = "cognify-intro-seen";
const SPLASH_DURATION_MS = 2_500;

function shouldShowIntro(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  try { return sessionStorage.getItem(INTRO_SESSION_KEY) !== "1"; }
  catch { return false; }
}

export function IntroSplash() {
  const [visible, setVisible] = useState(shouldShowIntro);

  useEffect(() => {
    if (!visible) return;
    try { sessionStorage.setItem(INTRO_SESSION_KEY, "1"); }
    catch { /* The splash can still be skipped when session storage is unavailable. */ }
    const timeout = window.setTimeout(() => setVisible(false), SPLASH_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [visible]);

  const finish = () => setVisible(false);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="intro-splash"
          role="status"
          aria-label="Welcome to Cognify"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="intro-splash-atmosphere" aria-hidden="true">
            <span className="intro-splash-blob intro-splash-blob-one" />
            <span className="intro-splash-blob intro-splash-blob-two" />
            <span className="intro-splash-blob intro-splash-blob-three" />
          </div>
          <section className="intro-splash-panel glass-surface liquid-glass" aria-label="Cognify learning space">
            <button type="button" className="intro-splash-skip" onClick={finish}>Skip intro</button>
            <motion.span
              className="intro-splash-mark"
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.78, rotate: -8 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              transition={{ delay: 0.08, duration: 0.48, ease: "easeOut" }}
            >
              <BookOpen size={31} strokeWidth={1.75} />
            </motion.span>
            <motion.h1
              className="intro-splash-wordmark"
              initial={{ opacity: 0, y: 9 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.46, duration: 0.4, ease: "easeOut" }}
            >Cognify</motion.h1>
            <motion.p
              className="intro-splash-copy"
              initial={{ opacity: 0, y: 7 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.82, duration: 0.42, ease: "easeOut" }}
            >JAMB is a big goal. We’ll take it one topic at a time.</motion.p>
          </section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
