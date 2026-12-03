import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, BookOpen, Check, ChevronDown, LoaderCircle, MessageCircle, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth, type BillingSummary } from "../context/AuthContext";
import { useTutor } from "../context/TutorContext";
import { TutorMarkdown } from "./TutorMarkdown";
// @ts-ignore CSS is loaded by the bundler; TypeScript has no declaration for it.
import "./TutorDrawer.css";

interface TutorMessage {
  role: "user" | "assistant";
  content: string;
  preview?: boolean;
}
interface TutorStatus { configured: boolean; provider: string }
interface TutorResponse { answer: string; billing: BillingSummary | null }

const starterPrompts = [
  "Can you explain a topic I find difficult?",
  "Show me how to solve a maths problem",
  "Help me prepare for my next test",
];

function storageKey(userId: string): string {
  return "cognify-chat:" + userId;
}

function loadHistory(userId: string): TutorMessage[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey(userId)) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is TutorMessage => Boolean(item)
      && typeof item === "object"
      && ((item as TutorMessage).role === "user" || (item as TutorMessage).role === "assistant")
      && typeof (item as TutorMessage).content === "string").slice(-16);
  } catch { return []; }
}

function saveHistory(userId: string, messages: TutorMessage[]): void {
  try { window.localStorage.setItem(storageKey(userId), JSON.stringify(messages.slice(-16))); }
  catch { /* Local history is optional when storage is unavailable. */ }
}

function explainOffline(question: string, subject: string): string {
  const text = question.trim();
  const equation = text.match(/(-?\d*\.?\d*)\s*x\s*([+-]\s*\d+(?:\.\d+)?)?\s*=\s*(-?\d+(?:\.\d+)?)/i);
  if (equation) {
    const rawA = equation[1];
    const a = rawA === "" || rawA === "+" ? 1 : rawA === "-" ? -1 : Number(rawA);
    const b = equation[2] ? Number(equation[2].replace(/\s/g, "")) : 0;
    const c = Number(equation[3]);
    if (a !== 0) {
      const moved = c - b;
      const answer = moved / a;
      const bText = b > 0 ? " + " + b : b < 0 ? " − " + Math.abs(b) : "";
      return "Let's solve it like a balanced scale: whatever we do to one side, we do to the other.\n\n1. Start with: " + a + "x" + bText + " = " + c + "\n2. Move the number beside x by subtracting it from both sides: " + a + "x = " + c + (b < 0 ? " + " + Math.abs(b) : b > 0 ? " − " + b : "") + " = " + moved + ".\n3. Divide both sides by " + a + ": x = " + moved + " ÷ " + a + " = " + Number(answer.toFixed(4)) + ".\n\nCheck: substitute x = " + Number(answer.toFixed(4)) + " back into the original equation.\n\nWant to try one yourself: what would you do first in 3x − 4 = 11?";
    }
  }
  const lower = text.toLowerCase();
  if (lower.includes("photosynthesis") || lower.includes("plant")) {
    return "Think of a leaf as a tiny solar-powered kitchen. It uses light energy to turn water and carbon dioxide into sugar (food) and oxygen.\n\nThe simple equation is: carbon dioxide + water + light → glucose + oxygen.\n\nFor example, a plant on a sunny windowsill takes in CO₂ from the air and water through its roots. The leaf uses sunlight to make sugar, which helps the plant grow.\n\nQuick check: which part supplies the energy for this process?";
  }
  if (lower.includes("fraction")) {
    return "A fraction is a part of a whole. The bottom number (denominator) tells us how many equal parts make the whole; the top number (numerator) tells us how many parts we have.\n\nExample: 3/4 means 3 pieces when a whole is split into 4 equal pieces. To add fractions with matching bottoms, add the tops: 1/4 + 2/4 = 3/4.\n\nQuick check: what does the 4 tell you in 3/4?";
  }
  if (lower.includes("force") || lower.includes("newton") || lower.includes("motion")) {
    return "A force is a push or pull that can change an object's motion. Newton's second law connects three ideas: force, mass, and acceleration.\n\nThe rule is F = m × a. If a 2 kg ball speeds up at 3 m/s², the force is 2 × 3 = 6 newtons. A heavier object needs more force to get the same acceleration.\n\nQuick check: if the mass stays the same but you push harder, what happens to its acceleration?";
  }
  const previewName = subject === "All subjects" ? "this question" : "this " + subject.toLowerCase() + " question";
  return "Let's work through " + previewName + " together.\n\n1. First, identify what the question is asking you to find.\n2. List the facts, ideas, or formulas that might help.\n3. Solve one small step at a time, and check whether your answer makes sense.\n\nThis is a short offline preview with a few sample explanations. Connect an AI tutor to get open-ended, personalized help for any topic.\n\nWhat subject or part would you like to start with?";
}

function readErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.payload || typeof error.payload !== "object" || !("code" in error.payload)) return null;
  return typeof error.payload.code === "string" ? error.payload.code : null;
}

export function TutorDrawer() {
  const { profile, updateBilling } = useAuth();
  const { open, launchId, initialPrompt, initialSubject, closeTutor } = useTutor();
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [subject, setSubject] = useState("All subjects");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<TutorStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!profile) { setMessages([]); return; }
    setMessages(loadHistory(profile.id));
  }, [profile?.id]);

  useEffect(() => {
    setSubject(profile?.subjects.includes(initialSubject) ? initialSubject : "All subjects");
    if (initialPrompt) setDraft(initialPrompt);
  }, [launchId, initialPrompt, initialSubject, profile?.subjects]);

  useEffect(() => {
    if (!profile || !open) return;
    setStatusLoading(true);
    apiRequest<TutorStatus>("/api/status").then(setStatus)
      .catch(() => setStatus({ configured: false, provider: "Groq" }))
      .finally(() => setStatusLoading(false));
  }, [open, profile?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) closeTutor();
    };
    window.addEventListener("keydown", onKeyDown);
    window.setTimeout(() => inputRef.current?.focus(), 100);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sending, closeTutor]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending]);

  const subjects = useMemo(() => ["All subjects", ...(profile?.subjects || [])], [profile?.subjects]);
  const storeMessages = useCallback((next: TutorMessage[]) => {
    setMessages(next);
    if (profile) saveHistory(profile.id, next);
  }, [profile]);

  const ask = useCallback(async (question: string) => {
    const clean = question.trim();
    if (!clean || sending || !profile) return;
    setDraft("");
    setSending(true);
    const previous = messages.slice(-10).map(({ role, content }) => ({ role, content }));
    const next: TutorMessage[] = [...messages, { role: "user" as const, content: clean }].slice(-16);
    storeMessages(next);
    try {
      let currentStatus = status;
      if (!currentStatus) {
        try {
          currentStatus = await apiRequest<TutorStatus>("/api/status");
          setStatus(currentStatus);
        } catch {
          currentStatus = { configured: false, provider: "Groq" };
          setStatus(currentStatus);
        }
      }
      if (currentStatus.configured) {
        try {
          const result = await postJson<TutorResponse>("/api/tutor", { message: clean, history: previous, subject });
          if (result.billing) updateBilling(result.billing);
          storeMessages([...next, { role: "assistant", content: result.answer }]);
        } catch (error) {
          if (readErrorCode(error) !== "ai_not_configured") throw error;
          storeMessages([...next, { role: "assistant", content: explainOffline(clean, subject), preview: true }]);
        }
      } else {
        await new Promise((resolve) => window.setTimeout(resolve, 360));
        storeMessages([...next, { role: "assistant", content: explainOffline(clean, subject), preview: true }]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "I couldn’t reach the tutor. Check your connection and try again.";
      storeMessages([...next, { role: "assistant", content: message }]);
    } finally {
      setSending(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [messages, profile, sending, status, storeMessages, subject, updateBilling]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void ask(draft);
  };

  const clearHistory = () => {
    if (sending) return;
    storeMessages([]);
    setDraft("");
  };

  return (
    <AnimatePresence>
      {open && profile && (
        <>
          <motion.button className="tutor-backdrop" type="button" aria-label="Close AI tutor"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }} onClick={() => !sending && closeTutor()} />
          <motion.aside className="tutor-drawer" role="dialog" aria-modal="true" aria-labelledby="tutor-title"
            initial={{ x: "100%", opacity: 0.85 }} animate={{ x: 0, opacity: 1 }} exit={{ x: "100%", opacity: 0.85 }}
            transition={{ type: "spring", stiffness: 340, damping: 34 }}>
            <header className="tutor-header">
              <div className="tutor-brand-mark"><MessageCircle size={19} /></div>
              <div className="tutor-heading-copy"><p className="eyebrow">Cognify learning companion</p><h2 id="tutor-title">AI tutor</h2></div>
              <div className="tutor-header-actions">
                <button type="button" className="tutor-icon-button" onClick={clearHistory} disabled={sending || messages.length === 0} aria-label="Clear chat history"><Trash2 size={16} /></button>
                <button type="button" className="tutor-icon-button" onClick={closeTutor} aria-label="Close tutor"><X size={19} /></button>
              </div>
            </header>
            <div className="tutor-toolbar">
              <label htmlFor="tutor-subject"><BookOpen size={15} /><span>Learning in</span></label>
              <div className="tutor-select-wrap"><select id="tutor-subject" value={subject} onChange={(event) => setSubject(event.target.value)} aria-label="Tutor subject">
                {subjects.map((item) => <option value={item} key={item}>{item}</option>)}
              </select><ChevronDown size={14} aria-hidden="true" /></div>
              <span className={"tutor-connection" + (status?.configured ? " online" : "")} title={statusLoading ? "Checking AI tutor" : status?.configured ? "AI tutor connected" : "Offline preview mode"}>
                <span />{statusLoading ? "Checking" : status?.configured ? "Connected" : "Preview"}
              </span>
            </div>
            {!statusLoading && status && !status.configured && (
              <div className="tutor-preview-note"><BookOpen size={14} /><span>Offline preview is on. Sample answers are labelled; connect the tutor for personalized help.</span></div>
            )}
            <div className="tutor-messages" ref={scrollRef} aria-live="polite">
              {messages.length === 0 ? (
                <div className="tutor-welcome">
                  <span className="tutor-welcome-icon"><MessageCircle size={21} /></span>
                  <p className="eyebrow">A calm place to start</p>
                  <h3>What are you learning today?</h3>
                  <p>Tell me what topic or question is giving you trouble. We can work through it together.</p>
                  <div className="tutor-starters">{starterPrompts.map((prompt) => <button type="button" key={prompt} onClick={() => setDraft(prompt)}>{prompt}<ArrowUp size={14} /></button>)}</div>
                </div>
              ) : messages.map((message, index) => (
                <article className={"tutor-message " + message.role + (message.preview ? " preview" : "")} key={profile.id + "-" + index}>
                  <span className="tutor-message-avatar">{message.role === "assistant" ? <MessageCircle size={14} /> : profile.name.slice(0, 1).toUpperCase()}</span>
                  <div className="tutor-message-content">
                    {message.preview && <div className="tutor-preview-label"><BookOpen size={12} /> Offline sample</div>}
                    <div className="tutor-markdown"><TutorMarkdown content={message.content} /></div>
                    {message.role === "assistant" && !message.preview && index === messages.length - 1 && <span className="tutor-message-foot"><Check size={12} />Take your time. Ask a follow-up if you need one.</span>}
                  </div>
                </article>
              ))}
              {sending && <div className="tutor-typing"><span className="tutor-message-avatar"><MessageCircle size={14} /></span><span><i /><i /><i /></span><span className="sr-only">Tutor is thinking</span></div>}
            </div>
            <form className="tutor-composer" onSubmit={submit}>
              <label className="sr-only" htmlFor="tutor-input">Ask your tutor a question</label>
              <textarea id="tutor-input" ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(draft); } }}
                placeholder="Ask a question or share what feels tricky…" maxLength={4_000} rows={2} disabled={sending} />
              <div className="tutor-composer-bottom"><span>Enter to send · Shift + Enter for a new line</span><button type="submit" disabled={sending || !draft.trim()} aria-label="Send question">{sending ? <LoaderCircle size={17} className="tutor-spinner" /> : <ArrowUp size={18} />}</button></div>
            </form>
            <footer className="tutor-footer"><span>AI can make mistakes. Use it to support your learning.</span><span>{draft.length}/4000</span></footer>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
