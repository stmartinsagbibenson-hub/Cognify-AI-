import { motion } from "framer-motion";
import { Brain, Check, ChevronRight, CircleHelp, Clock3, Layers3, LoaderCircle, PenLine, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { NavLink } from "react-router-dom";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth, type BillingSummary } from "../context/AuthContext";
import { subjectOptions } from "../data/subjects";
import "./Flashcards.css";

interface Flashcard {
  id: string;
  subject: string;
  front: string;
  back: string;
  createdAt: number;
  dueDate: string;
  intervalDays: number;
  reviewCount: number;
}
interface DeckResponse { stored: boolean; cards: Flashcard[]; updatedAt: string | null }
interface SaveResponse { saved: boolean; cardCount: number; updatedAt: string }
interface GeneratedCard { front: string; back: string; selected: boolean }
interface GenerateResponse { cards: Array<{ front: string; back: string }>; billing: BillingSummary | null }
type SessionState = { ids: string[]; index: number; reviewed: number; again: number } | null;

function todayKey(): string {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function addLocalDays(dayKey: string, days: number): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function id(): string {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function readableDueDate(date: string): string {
  if (date <= todayKey()) return "Ready to review";
  const [year, month, day] = date.split("-").map(Number);
  return "Due " + new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.payload || typeof error.payload !== "object" || !("code" in error.payload)) return null;
  return typeof error.payload.code === "string" ? error.payload.code : null;
}

export function Flashcards() {
  const { profile, updateBilling } = useAuth();
  const firstSubject = profile?.subjects.find((subject) => subjectOptions.includes(subject as typeof subjectOptions[number])) || subjectOptions[0];
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loadingError, setLoadingError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("All subjects");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [formSubject, setFormSubject] = useState(firstSubject);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [generatorSubject, setGeneratorSubject] = useState(firstSubject);
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState<3 | 5 | 8>(5);
  const [generating, setGenerating] = useState(false);
  const [quotaReached, setQuotaReached] = useState(false);
  const [generated, setGenerated] = useState<GeneratedCard[]>([]);
  const [session, setSession] = useState<SessionState>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadingError("");
    setCards([]);
    apiRequest<DeckResponse>("/api/flashcards").then((result) => {
      if (!active) return;
      setCards(result.cards);
      setUpdatedAt(result.updatedAt);
    }).catch((error) => {
      if (active) setLoadingError(error instanceof Error ? error.message : "Your flashcard deck could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [profile?.id, loadAttempt]);

  const visibleCards = useMemo(() => filter === "All subjects" ? cards : cards.filter((card) => card.subject === filter), [cards, filter]);
  const dueCount = cards.filter((card) => card.dueDate <= todayKey()).length;
  const filteredDue = visibleCards.filter((card) => card.dueDate <= todayKey()).length;
  const currentCard = session ? cards.find((card) => card.id === session.ids[session.index]) : undefined;
  const sessionComplete = Boolean(session && session.index >= session.ids.length);
  const subjectFilters = useMemo(() => ["All subjects", ...new Set([...profile?.subjects || [], ...cards.map((card) => card.subject)].filter((subject) => subjectOptions.includes(subject as typeof subjectOptions[number])))], [profile?.subjects, cards]);

  const saveDeck = async (nextCards: Flashcard[], success: string): Promise<boolean> => {
    setSaving(true);
    setNotice("");
    try {
      const result = await apiRequest<SaveResponse>("/api/flashcards", { method: "PUT", body: JSON.stringify({ cards: nextCards }) });
      setCards(nextCards);
      setUpdatedAt(result.updatedAt);
      setNotice(success);
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Your deck could not be saved. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const submitCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanFront = front.trim();
    const cleanBack = back.trim();
    if (!cleanFront || !cleanBack) return;
    if (!editingId && cards.length >= 500) {
      setNotice("Your deck can hold up to 500 cards. Remove a card before adding another.");
      return;
    }
    const current = editingId ? cards.find((card) => card.id === editingId) : undefined;
    const nextCard: Flashcard = current
      ? { ...current, subject: formSubject, front: cleanFront, back: cleanBack }
      : { id: id(), subject: formSubject, front: cleanFront, back: cleanBack, createdAt: Date.now(), dueDate: todayKey(), intervalDays: 0, reviewCount: 0 };
    const nextCards = current ? cards.map((card) => card.id === editingId ? nextCard : card) : [...cards, nextCard];
    if (await saveDeck(nextCards, current ? "Flashcard updated." : "Flashcard saved to your account.")) {
      setFront("");
      setBack("");
      setEditingId(null);
      setSession(null);
    }
  };

  const startEditing = (card: Flashcard) => {
    setSession(null);
    setEditingId(card.id);
    setFormSubject(card.subject);
    setFront(card.front);
    setBack(card.back);
    setNotice("Editing keeps this card’s review schedule.");
  };

  const cancelEditing = () => {
    setEditingId(null);
    setFront("");
    setBack("");
    setFormSubject(firstSubject);
    setNotice("");
  };

  const deleteCard = async (card: Flashcard) => {
    if (!window.confirm("Delete this flashcard? This cannot be undone.")) return;
    const nextCards = cards.filter((item) => item.id !== card.id);
    if (await saveDeck(nextCards, "Flashcard deleted.")) {
      if (editingId === card.id) cancelEditing();
      setSession(null);
    }
  };

  const generateCards = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (generating || loading || saving) return;
    setGenerating(true);
    setNotice("");
    setQuotaReached(false);
    setGenerated([]);
    try {
      const result = await postJson<GenerateResponse>("/api/flashcards/generate", { subject: generatorSubject, topic: topic.trim(), count });
      if (result.cards.length !== count) throw new Error("The AI returned an incomplete set. Please try again.");
      if (result.billing) updateBilling(result.billing);
      setGenerated(result.cards.map((card) => ({ ...card, selected: true })));
      setTopic("");
      setNotice("Review and edit the AI generated cards before adding them to your deck.");
    } catch (error) {
      if (apiErrorCode(error) === "usage_limit_reached") {
        setQuotaReached(true);
        setNotice("You’ve used all of your free AI sessions for this period. See plans to continue.");
      } else {
        setNotice(error instanceof Error ? error.message : "AI flashcards could not be generated.");
      }
    } finally {
      setGenerating(false);
    }
  };

  const addGenerated = async () => {
    const selected = generated.filter((card) => card.selected && card.front.trim() && card.back.trim());
    if (!selected.length) {
      setNotice("Select at least one card with both a prompt and an answer.");
      return;
    }
    if (cards.length + selected.length > 500) {
      setNotice("Your deck can hold up to 500 cards. Remove a few before adding this set.");
      return;
    }
    const createdAt = Date.now();
    const newCards = selected.map((card, index): Flashcard => ({
      id: id() + "-" + index,
      subject: generatorSubject,
      front: card.front.trim(),
      back: card.back.trim(),
      createdAt: createdAt + index,
      dueDate: todayKey(),
      intervalDays: 0,
      reviewCount: 0,
    }));
    if (await saveDeck([...cards, ...newCards], `Added ${newCards.length} AI generated ${newCards.length === 1 ? "card" : "cards"} to your deck.`)) {
      setFilter(generatorSubject);
      setGenerated([]);
      setSession(null);
    }
  };

  const startSession = (dueOnly: boolean) => {
    const sorted = [...visibleCards]
      .filter((card) => !dueOnly || card.dueDate <= todayKey())
      .sort((left, right) => left.dueDate.localeCompare(right.dueDate) || left.createdAt - right.createdAt);
    if (!sorted.length) return;
    setSession({ ids: sorted.map((card) => card.id), index: 0, reviewed: 0, again: 0 });
    setRevealed(false);
    setNotice("");
  };

  const rateCard = async (remembered: boolean) => {
    if (!session || !revealed || !currentCard || saving) return;
    const intervalDays = remembered ? Math.min(currentCard.intervalDays ? currentCard.intervalDays * 2 : 1, 30) : 0;
    const updatedCard: Flashcard = {
      ...currentCard,
      intervalDays,
      dueDate: remembered ? addLocalDays(todayKey(), intervalDays) : todayKey(),
      reviewCount: currentCard.reviewCount + 1,
    };
    const nextCards = cards.map((card) => card.id === updatedCard.id ? updatedCard : card);
    if (await saveDeck(nextCards, "Review saved.")) {
      setSession({ ...session, index: session.index + 1, reviewed: session.reviewed + 1, again: session.again + (remembered ? 0 : 1) });
      setRevealed(false);
      if (profile?.id) {
        void postJson("/api/study/activity", { ownerId: profile.id }).catch(() => {
          setNotice("Your card review is saved. Study streak sync will retry when the server is available.");
        });
      }
    }
  };

  return (
    <motion.div className="flashcards-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <header className="flashcards-heading">
        <div><p className="eyebrow">Recall builds memory</p><h1>Flashcards</h1><p>Review what you know and make space for what’s next.</p></div>
        <span className="flashcards-heading-mark"><Layers3 size={17} />Your study deck</span>
      </header>

      {notice && <p className="flashcards-notice" role="status">{notice}</p>}
      {quotaReached && <NavLink to="/pricing" className="flashcards-plan-link">Explore plans<ChevronRight size={14} /></NavLink>}
      {loadingError && <section className="flashcards-load-error glass-surface" role="alert"><CircleHelp size={21} /><div><strong>Your deck could not be opened.</strong><p>{loadingError}</p></div><button type="button" className="button-secondary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try again</button></section>}

      <div className="flashcards-stat-row">
        <div className="flashcards-stat glass-surface"><span className="flashcards-stat-icon"><Layers3 size={17} /></span><span className="eyebrow">In your deck</span><strong>{loading ? "—" : cards.length}</strong><small>{cards.length === 1 ? "saved card" : "saved cards"}</small></div>
        <div className="flashcards-stat glass-surface"><span className="flashcards-stat-icon due"><Clock3 size={17} /></span><span className="eyebrow">Ready today</span><strong>{loading ? "—" : dueCount}</strong><small>cards due to review</small></div>
        <div className="flashcards-stat glass-surface"><span className="flashcards-stat-icon warm"><Brain size={17} /></span><span className="eyebrow">Review method</span><strong>Recall</strong><small>short sessions, steady progress</small></div>
      </div>

      <div className="flashcards-main-grid">
        <section className="flashcards-review glass-surface">
          <div className="flashcards-section-heading"><div><p className="eyebrow">Study session</p><h2>Ready when you are</h2></div><span className="flashcards-review-mark"><Brain size={18} /></span></div>
          {loading ? <div className="flashcards-loading"><LoaderCircle size={18} className="loading-spinner" />Loading your deck…</div> : session ? (
            <div className="flashcards-session">
              {!sessionComplete && currentCard ? <>
                <div className="flashcards-session-meta"><span>Card {session.index + 1} of {session.ids.length}</span><strong>{currentCard.subject}</strong></div>
                <div className="flashcards-progress"><span style={{ width: `${Math.round((session.index + 1) / session.ids.length * 100)}%` }} /></div>
                <button type="button" className={`flashcards-flip-card${revealed ? " answer" : ""}`} onClick={() => setRevealed((value) => !value)} aria-expanded={revealed} aria-label={revealed ? "Show question" : "Show answer"}>
                  <span className="flashcards-card-face-label">{revealed ? "ANSWER" : "QUESTION"}</span><span className="flashcards-card-face-text">{revealed ? currentCard.back : currentCard.front}</span><span className="flashcards-card-face-hint">{revealed ? "How well did you remember?" : "Tap the card to reveal the answer"}</span>
                </button>
                {revealed ? <div className="flashcards-rating"><button type="button" className="button-secondary again-button" disabled={saving} onClick={() => void rateCard(false)}><RotateCcw size={15} />Need another look</button><button type="button" className="button-primary" disabled={saving} onClick={() => void rateCard(true)}><Check size={15} />Got it</button></div> : <button type="button" className="button-primary flashcards-reveal" onClick={() => setRevealed(true)}>Reveal answer<ChevronRight size={16} /></button>}
              </> : <div className="flashcards-session-complete"><span className="flashcards-complete-icon"><Check size={23} /></span><p className="eyebrow">Session complete</p><h3>Good work showing up.</h3><p>You reviewed {session.reviewed} {session.reviewed === 1 ? "card" : "cards"}.{session.again ? ` ${session.again} ${session.again === 1 ? "is" : "are"} ready to try again today.` : " Remembered cards are scheduled for another day."}</p><div className="flashcards-complete-actions"><button type="button" className="button-primary" onClick={() => startSession(false)}><RotateCcw size={15} />Review all again</button><button type="button" className="button-secondary" onClick={() => setSession(null)}>Finish</button></div></div>}
            </div>
          ) : loadingError ? <div className="flashcards-review-empty"><CircleHelp size={22} /><strong>Open your deck to start</strong><p>Once your account deck loads, you can review cards here.</p></div> : cards.length ? <div className="flashcards-review-ready"><div className="flashcards-review-copy"><span className="flashcards-ready-icon"><Brain size={19} /></span><h3>{filter === "All subjects" ? "Your deck is ready" : filter + " is ready"}</h3><p>{visibleCards.length} {visibleCards.length === 1 ? "card" : "cards"} in this view. {filteredDue ? `${filteredDue} ready to review today.` : "No cards are due today, but you can still review the full set."}</p></div><div className="flashcards-review-actions"><button type="button" className="button-primary" disabled={!filteredDue || saving} onClick={() => startSession(true)}>Review due ({filteredDue})<ChevronRight size={16} /></button><button type="button" className="button-secondary" disabled={!visibleCards.length || saving} onClick={() => startSession(false)}>Review all ({visibleCards.length})</button></div></div> : <div className="flashcards-review-empty"><span className="flashcards-ready-icon"><Brain size={19} /></span><strong>Your first card is a small step</strong><p>Add a question and answer, then come back here to practise recall.</p></div>}
          {updatedAt && !loading && <p className="flashcards-sync-note">Synced to your account · {new Date(updatedAt).toLocaleString()}</p>}
        </section>

        <section className="flashcards-builder glass-surface">
          <div className="flashcards-section-heading"><div><p className="eyebrow">Build your deck</p><h2>Make a card</h2></div><span className="flashcards-builder-mark"><Plus size={18} /></span></div>
          <form className="flashcards-form" onSubmit={(event) => void submitCard(event)}>
            <label>Subject<select value={formSubject} onChange={(event) => setFormSubject(event.target.value)} disabled={loading || Boolean(loadingError) || saving}>{subjectOptions.map((subject) => <option key={subject}>{subject}</option>)}</select></label>
            <label>Question or prompt<textarea value={front} onChange={(event) => setFront(event.target.value)} maxLength={240} placeholder="What do you want to remember?" required disabled={loading || Boolean(loadingError) || saving} /></label>
            <label>Answer<textarea value={back} onChange={(event) => setBack(event.target.value)} maxLength={700} placeholder="Write a clear answer…" required disabled={loading || Boolean(loadingError) || saving} /></label>
            <div className="flashcards-form-actions"><button type="submit" className="button-primary" disabled={loading || Boolean(loadingError) || saving}>{saving ? <LoaderCircle size={15} className="loading-spinner" /> : editingId ? <Check size={15} /> : <Plus size={15} />}{editingId ? "Save changes" : "Add flashcard"}</button>{editingId && <button type="button" className="button-secondary" disabled={saving} onClick={cancelEditing}>Cancel</button>}</div>
          </form>
        </section>
      </div>

      <section className="flashcards-generator glass-surface">
        <div className="flashcards-generator-intro"><span className="flashcards-generator-icon"><Sparkles size={19} /></span><div><p className="eyebrow">AI card maker</p><h2>Start with a topic</h2><p>Generate a draft set, edit the cards, then choose what to save.</p></div></div>
        <form className="flashcards-generator-form" onSubmit={(event) => void generateCards(event)}>
          <label>Subject<select value={generatorSubject} onChange={(event) => setGeneratorSubject(event.target.value)} disabled={loading || Boolean(loadingError) || generating || generated.length > 0}>{subjectOptions.map((subject) => <option key={subject}>{subject}</option>)}</select></label>
          <label>Topic<input value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={120} placeholder="e.g. Cell division" required disabled={loading || Boolean(loadingError) || generating} /></label>
          <label>Set size<select value={count} onChange={(event) => setCount(Number(event.target.value) as 3 | 5 | 8)} disabled={loading || Boolean(loadingError) || generating}>{[3, 5, 8].map((amount) => <option key={amount} value={amount}>{amount} cards</option>)}</select></label>
          <button type="submit" className="button-primary" disabled={loading || Boolean(loadingError) || generating || !topic.trim()}>{generating ? <LoaderCircle size={15} className="loading-spinner" /> : <Sparkles size={15} />}{generating ? "Creating draft…" : "Generate cards"}</button>
        </form>
        <p className="flashcards-ai-note"><Sparkles size={13} />AI generated cards may need checking. Review and edit them before you add them.</p>
        {generated.length > 0 && <div className="flashcards-generated-preview"><div className="flashcards-preview-heading"><div><span className="flashcards-ai-badge"><Sparkles size={12} />AI generated preview</span><h3>{generated.filter((card) => card.selected).length} of {generated.length} selected · {generatorSubject}</h3></div><div><button type="button" className="button-secondary" disabled={saving} onClick={() => setGenerated([])}>Discard</button><button type="button" className="button-primary" disabled={saving || generated.every((card) => !card.selected)} onClick={() => void addGenerated()}><Plus size={14} />Add selected</button></div></div>
          <div className="flashcards-generated-grid">{generated.map((card, index) => <article className="flashcards-generated-card" key={`${index}-${card.front.slice(0, 20)}`}><label className="flashcards-generated-select"><input type="checkbox" checked={card.selected} onChange={(event) => setGenerated((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} /><span>Card {index + 1}</span></label><label>Question<textarea value={card.front} maxLength={240} onChange={(event) => setGenerated((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, front: event.target.value } : item))} /></label><label>Answer<textarea value={card.back} maxLength={700} onChange={(event) => setGenerated((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, back: event.target.value } : item))} /></label></article>)}</div>
        </div>}
      </section>

      <section className="flashcards-library glass-surface">
        <div className="flashcards-section-heading flashcards-library-heading"><div><p className="eyebrow">Your saved cards</p><h2>Deck library <span>{loading ? "…" : cards.length}</span></h2></div><label className="flashcards-filter-label">Filter by subject<select value={filter} onChange={(event) => { setFilter(event.target.value); setSession(null); }} disabled={loading}>{subjectFilters.map((subject) => <option key={subject}>{subject}</option>)}</select></label></div>
        {loading ? <div className="flashcards-loading"><LoaderCircle size={18} className="loading-spinner" />Loading your cards…</div> : loadingError ? <p className="flashcards-library-empty">Your saved deck stays untouched while it is unavailable.</p> : visibleCards.length ? <div className="flashcards-list">{[...visibleCards].sort((left, right) => right.createdAt - left.createdAt).map((card) => <article className="flashcards-list-card" key={card.id}><div className="flashcards-list-top"><span className="flashcards-subject-pill">{card.subject}</span><span className="flashcards-due-pill">{readableDueDate(card.dueDate)}</span></div><strong>{card.front}</strong><p>{card.back}</p><div className="flashcards-list-footer"><span>{card.reviewCount ? `Reviewed ${card.reviewCount} ${card.reviewCount === 1 ? "time" : "times"}` : "Not reviewed yet"}</span><div><button type="button" className="flashcards-icon-action" aria-label={`Edit ${card.front}`} disabled={saving} onClick={() => startEditing(card)}><PenLine size={14} />Edit</button><button type="button" className="flashcards-icon-action delete" aria-label={`Delete ${card.front}`} disabled={saving} onClick={() => void deleteCard(card)}><Trash2 size={14} />Delete</button></div></div></article>)}</div> : <div className="flashcards-library-empty"><CircleHelp size={20} /><strong>{cards.length ? "No cards for this subject yet" : "Your saved cards will appear here"}</strong><p>{cards.length ? "Choose another subject or add a card for this subject." : "Create a card above or start with an AI draft set."}</p></div>}
      </section>
    </motion.div>
  );
}
