import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, BookOpenCheck, Check, ChevronRight, CircleHelp, Clock3, LoaderCircle, RefreshCw, Sparkles, Target, Trophy, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth, type BillingSummary } from "../context/AuthContext";
import { getSampleQuestions, type PracticeQuestion } from "../data/samples";
import "./Practice.css";

interface QuestionSetResponse {
  questions: Array<Omit<PracticeQuestion, "subject">>;
  billing: BillingSummary | null;
}
interface QuizSummary { answered: number; correct: number; quizAccuracy: number | null }
interface ScoreResponse { stored: boolean; quiz: { answered: number; correct: number } }
interface OverviewResponse { stats: { quizAnswered: number; quizCorrect: number; quizAccuracy: number | null } }
type QuizPhase = "loading" | "active" | "complete" | "error";

function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.payload || typeof error.payload !== "object" || !("code" in error.payload)) return null;
  return typeof error.payload.code === "string" ? error.payload.code : null;
}

function apiErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "The question set could not be loaded.";
}

export function Practice() {
  const { profile, updateBilling } = useAuth();
  const subjects = useMemo(() => ["All subjects", ...(profile?.subjects || [])], [profile?.subjects]);
  const [subject, setSubject] = useState("All subjects");
  const [summary, setSummary] = useState<QuizSummary>({ answered: 0, correct: 0, quizAccuracy: null });
  const [quizOpen, setQuizOpen] = useState(false);
  const [phase, setPhase] = useState<QuizPhase>("loading");
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [source, setSource] = useState<"ai" | "sample">("sample");
  const [notice, setNotice] = useState("");
  const [index, setIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<OverviewResponse>("/api/overview").then((result) => {
      if (!active) return;
      setSummary({
        answered: result.stats.quizAnswered,
        correct: result.stats.quizCorrect,
        quizAccuracy: result.stats.quizAccuracy,
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const closeQuiz = useCallback(() => setQuizOpen(false), []);

  useEffect(() => {
    if (!quizOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeQuiz();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quizOpen, closeQuiz]);

  const runQuiz = async () => {
    setQuizOpen(true);
    setPhase("loading");
    setQuestions([]);
    setNotice("");
    setIndex(0);
    setSelectedIndex(null);
    setAnswers([]);
    setScore(0);
    setSaveError("");
    try {
      const params = new URLSearchParams({ limit: "5" });
      if (subject !== "All subjects") params.set("category", subject);
      const result = await apiRequest<QuestionSetResponse>("/api/quiz/questions?" + params.toString());
      if (result.questions.length !== 5) throw new Error("Groq returned an incomplete practice set.");
      setQuestions(result.questions.map((question) => ({ ...question, subject })));
      if (result.billing) updateBilling(result.billing);
      setSource("ai");
      setPhase("active");
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === "must_change_password" || code === "account_suspended" || code === "sign_in_required") {
        setNotice(apiErrorMessage(error));
        setPhase("error");
        return;
      }
      const local = getSampleQuestions(subject, 5);
      setQuestions(local.questions);
      setSource("sample");
      const reason = code === "usage_limit_reached"
        ? "Your AI practice limit is reached. Continue with this local sample set."
        : code === "ai_not_configured"
          ? "AI question generation is not connected yet. These saved sample questions are ready to use."
          : "AI questions aren’t available right now. These saved sample questions are ready to use.";
      setNotice(reason + (local.mixedFallback ? " This sample set mixes a few subjects because there is no saved set for " + subject + " yet." : ""));
      setPhase("active");
    }
  };

  const chooseAnswer = (choice: number) => {
    if (selectedIndex !== null || phase !== "active") return;
    const question = questions[index];
    if (!question) return;
    const correct = choice === question.answer;
    setSelectedIndex(choice);
    setAnswers((current) => [...current, choice]);
    if (correct) setScore((current) => current + 1);
    setSaveError("");
    postJson<ScoreResponse>("/api/quiz/score", { subject: question.subject, correct })
      .then((result) => {
        const answered = result.quiz.answered;
        const correctCount = result.quiz.correct;
        setSummary({ answered, correct: correctCount, quizAccuracy: answered ? Math.round((correctCount / answered) * 100) : null });
      })
      .catch(() => setSaveError("This answer is saved for this round, but it couldn’t sync to your account."));
  };

  const advance = () => {
    if (selectedIndex === null) return;
    if (index + 1 >= questions.length) {
      setPhase("complete");
      return;
    }
    setIndex((current) => current + 1);
    setSelectedIndex(null);
  };

  const current = questions[index];

  return (
    <motion.div className="practice-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <header className="practice-heading">
        <div><p className="eyebrow">Build confidence through practice</p><h1>Practice</h1><p>Short rounds help you notice what you know and what to revisit.</p></div>
        <span className="practice-heading-mark"><Target size={19} /><span>One question at a time</span></span>
      </header>

      <section className="practice-hero glass-surface">
        <div className="practice-hero-copy">
          <span className="practice-hero-icon"><BookOpenCheck size={20} /></span>
          <p className="eyebrow">Mini quiz</p>
          <h2>Five questions. A little more clarity.</h2>
          <p>Choose a subject, answer at your own pace, and see an explanation after every choice.</p>
          <div className="practice-quiz-details"><span><CircleHelp size={15} />5 questions</span><span><Clock3 size={15} />About 3–5 minutes</span></div>
        </div>
        <div className="practice-start-card">
          <label htmlFor="practice-subject">Choose your focus</label>
          <select id="practice-subject" value={subject} onChange={(event) => setSubject(event.target.value)}>
            {subjects.map((item) => <option value={item} key={item}>{item}</option>)}
          </select>
          <button type="button" className="button-primary practice-start-button" onClick={() => void runQuiz()}>
            Start a mini quiz <ArrowRight size={16} />
          </button>
          <span>Generated questions use one AI practice session. Sample questions are always free.</span>
        </div>
        <div className="practice-hero-orbit" aria-hidden="true"><span /><span /><Sparkles size={15} /></div>
      </section>

      <section className="practice-lower-grid">
        <article className="practice-progress-card glass-surface">
          <div className="practice-card-icon"><Trophy size={17} /></div>
          <p className="eyebrow">Your learning record</p>
          <h2>{summary.answered ? summary.correct + " correct answers" : "Your first score starts here"}</h2>
          <p>{summary.answered
            ? "You’ve answered " + summary.answered + " practice " + (summary.answered === 1 ? "question" : "questions") + " so far."
            : "Answer a practice question and your progress will be saved to your account."}</p>
          <div className="practice-progress-metrics">
            <div><strong>{summary.answered ? String(summary.quizAccuracy) + "%" : "—"}</strong><span>Accuracy</span></div>
            <div><strong>{summary.answered}</strong><span>Answered</span></div>
            <div><strong>{summary.correct}</strong><span>Correct</span></div>
          </div>
        </article>
        <article className="practice-tip-card glass-surface">
          <span className="practice-tip-icon"><Sparkles size={18} /></span>
          <p className="eyebrow">Make it stick</p>
          <h2>Pause after each explanation.</h2>
          <p>Say the idea in your own words, then try a different example. That small step helps new knowledge last.</p>
          <span className="practice-tip-note"><Check size={14} /> Your answer record updates as you go.</span>
        </article>
      </section>

      <AnimatePresence>
        {quizOpen && (
          <motion.div className="quiz-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onMouseDown={(event) => { if (event.currentTarget === event.target) closeQuiz(); }}>
            <motion.section className="quiz-modal glass-surface" role="dialog" aria-modal="true" aria-labelledby="quiz-title"
              initial={{ opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ duration: 0.2 }}>
              <header className="quiz-modal-header">
                <div><p className="eyebrow">Practice session</p><h2 id="quiz-title">Mini quiz</h2></div>
                <button type="button" className="quiz-close-button" onClick={closeQuiz} aria-label="Close quiz"><X size={19} /></button>
              </header>
              {phase === "loading" ? (
                <div className="quiz-loading"><LoaderCircle size={23} className="quiz-spinner" /><p>Finding five questions for you…</p></div>
              ) : phase === "error" ? (
                <div className="quiz-error-view"><p role="alert">{notice}</p><button type="button" className="button-secondary" onClick={closeQuiz}>Close</button></div>
              ) : phase === "complete" ? (
                <div className="quiz-results">
                  <span className="quiz-result-icon"><Trophy size={24} /></span>
                  <p className="eyebrow">{source === "ai" ? "AI generated" : "Saved sample set"}</p>
                  <h3>{score} out of {questions.length}</h3>
                  <p>{score === questions.length ? "Excellent work. You got every question right." : "Every question you try helps build understanding."}</p>
                  <div className="quiz-review-list">{questions.map((question, questionIndex) => {
                    const answer = answers[questionIndex];
                    const wasCorrect = answer === question.answer;
                    return <article className="quiz-review-item" key={questionIndex}>
                      <div className="quiz-review-heading"><span>Question {questionIndex + 1}</span><strong className={wasCorrect ? "correct" : "incorrect"}>{wasCorrect ? "Correct" : "Review"}</strong></div>
                      <h4>{question.question}</h4>
                      <p>Your answer: {question.options[answer] || "No answer"}</p>
                      {!wasCorrect && <p>Correct answer: {question.options[question.answer]}</p>}
                      <p className="quiz-review-explanation">{question.explanation}</p>
                    </article>;
                  })}</div>
                  <div className="quiz-result-actions"><button type="button" className="button-primary" onClick={() => void runQuiz()}><RefreshCw size={15} />Try another round</button><button type="button" className="button-secondary" onClick={closeQuiz}>Done</button></div>
                </div>
              ) : current ? (
                <div className="quiz-question-view">
                  <div className="quiz-meta-row"><span>Question {index + 1} of {questions.length}</span><strong>{score} correct so far</strong></div>
                  <div className="quiz-progress-track" role="progressbar" aria-label="Quiz progress" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={index + 1}><span style={{ width: String(((index + 1) / questions.length) * 100) + "%" }} /></div>
                  {notice && <div className="quiz-source-note"><Sparkles size={14} />{notice}</div>}
                  {source === "ai" && <div className="quiz-source-note positive"><Sparkles size={14} />Fresh questions generated for {subject === "All subjects" ? "your selected subjects" : subject}.</div>}
                  <p className="quiz-subject-label">{current.subject}</p>
                  <h3 className="quiz-question-title">{current.question}</h3>
                  <div className="quiz-options" role="group" aria-label="Answer choices">
                    {current.options.map((option, optionIndex) => {
                      const answerIsCorrect = optionIndex === current.answer;
                      const chosen = selectedIndex === optionIndex;
                      let optionClass = "quiz-option";
                      if (selectedIndex !== null && answerIsCorrect) optionClass += " correct";
                      else if (chosen) optionClass += " incorrect";
                      return <button type="button" className={optionClass} key={optionIndex} onClick={() => chooseAnswer(optionIndex)} disabled={selectedIndex !== null}>
                        <span className="quiz-option-letter">{String.fromCharCode(65 + optionIndex)}</span><span>{option}</span>
                        {selectedIndex !== null && answerIsCorrect && <Check size={16} />}
                        {chosen && !answerIsCorrect && <X size={16} />}
                      </button>;
                    })}
                  </div>
                  {selectedIndex !== null && (
                    <div className={"quiz-feedback " + (selectedIndex === current.answer ? "correct" : "incorrect")} role="status">
                      <strong>{selectedIndex === current.answer ? "That’s right!" : "Not quite, and that’s okay."}</strong><span>{current.explanation}</span>
                    </div>
                  )}
                  {saveError && <p className="quiz-save-error" role="status">{saveError}</p>}
                  <footer className="quiz-question-footer"><span>{source === "ai" ? "AI question" : "Saved sample question"}</span><button type="button" className="button-primary" onClick={advance} disabled={selectedIndex === null}>{index + 1 === questions.length ? "See your results" : "Next question"}{index + 1 === questions.length ? <Trophy size={15} /> : <ChevronRight size={16} />}</button></footer>
                </div>
              ) : null}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
