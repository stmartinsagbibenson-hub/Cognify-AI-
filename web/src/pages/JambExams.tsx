import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, BookOpenCheck, Check, ChevronLeft, ChevronRight, CircleHelp, Flag, GraduationCap, Lightbulb, LoaderCircle, RotateCcw, Send, Timer, Trophy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getExamQuestions, type JambQuestion } from "../data/jambQuestions";
import "./JambExams.css";

const subjects = [
  "Mathematics", "Physics", "Chemistry", "Biology", "Literature in English", "Government",
  "Economics", "Commerce", "Accounting", "Geography", "Christian Religious Studies",
  "Islamic Religious Studies", "Agricultural Science", "History", "Computer Studies", "French",
];
const presets: Record<string, string[]> = {
  Medicine: ["Biology", "Chemistry", "Physics"],
  Engineering: ["Mathematics", "Physics", "Chemistry"],
  Law: ["Literature in English", "Government", "Economics"],
  Accounting: ["Mathematics", "Economics", "Commerce"],
};
const modes = {
  full: { label: "Full mock", detail: "180 questions · 2 hours", english: 60, other: 40, minutes: 120 },
  quick: { label: "Quick practice", detail: "40 questions · 30 minutes", english: 10, other: 10, minutes: 30 },
};
type ExamMode = keyof typeof modes;
type ExamView = "setup" | "exam" | "result" | "review";

interface ExamSubject { name: string; questions: JambQuestion[] }
interface ActiveExam {
  mode: ExamMode;
  subjects: ExamSubject[];
  answers: Record<string, number>;
  flags: Record<string, boolean>;
  currentSubject: number;
  currentQuestion: number;
  endsAt: number;
}
interface SubjectResult { name: string; total: number; answered: number; correct: number; score: number }
interface ExamResult { mode: ExamMode; score: number; at: number; per: SubjectResult[]; correctTotal: number; answeredTotal: number }
interface ExamHistoryEntry { at: number; mode: ExamMode; score: number; subjects: string[] }

function historyKey(userId: string): string {
  return "cognify-jamb-history:" + userId;
}

function readHistory(userId: string): ExamHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(historyKey(userId)) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is ExamHistoryEntry => Boolean(entry)
      && typeof entry === "object"
      && Number.isFinite((entry as ExamHistoryEntry).at)
      && ((entry as ExamHistoryEntry).mode === "full" || (entry as ExamHistoryEntry).mode === "quick")
      && Number.isInteger((entry as ExamHistoryEntry).score)
      && Array.isArray((entry as ExamHistoryEntry).subjects)).slice(0, 10);
  } catch { return []; }
}

function formatTime(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours ? hours + ":" + pad(minutes) + ":" + pad(seconds) : pad(minutes) + ":" + pad(seconds);
}

function answerKey(subjectIndex: number, questionIndex: number): string {
  return subjectIndex + ":" + questionIndex;
}

function totalQuestions(exam: ActiveExam): number {
  return exam.subjects.reduce((total, section) => total + section.questions.length, 0);
}

function answeredCount(exam: ActiveExam): number {
  return Object.keys(exam.answers).length;
}

function flaggedCount(exam: ActiveExam): number {
  return Object.values(exam.flags).filter(Boolean).length;
}

function examResult(exam: ActiveExam): ExamResult {
  const per = exam.subjects.map((section, subjectIndex) => {
    let correct = 0;
    let answered = 0;
    section.questions.forEach((question, questionIndex) => {
      const selected = exam.answers[answerKey(subjectIndex, questionIndex)];
      if (selected !== undefined) {
        answered += 1;
        if (selected === question.answer) correct += 1;
      }
    });
    return {
      name: section.name,
      total: section.questions.length,
      answered,
      correct,
      score: Math.round((correct / section.questions.length) * 100),
    };
  });
  return {
    mode: exam.mode,
    score: per.reduce((sum, section) => sum + section.score, 0),
    at: Date.now(),
    per,
    correctTotal: per.reduce((sum, section) => sum + section.correct, 0),
    answeredTotal: per.reduce((sum, section) => sum + section.answered, 0),
  };
}

export function JambExams() {
  const { profile } = useAuth();
  const [view, setView] = useState<ExamView>("setup");
  const [mode, setMode] = useState<ExamMode>("full");
  const [picked, setPicked] = useState<string[]>([]);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [exam, setExam] = useState<ActiveExam | null>(null);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [reviewSubject, setReviewSubject] = useState(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [history, setHistory] = useState<ExamHistoryEntry[]>([]);
  const submitRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (profile) setHistory(readHistory(profile.id));
    else setHistory([]);
  }, [profile?.id]);

  const finishExam = useCallback(() => {
    if (!exam || view !== "exam") return;
    const finished = examResult(exam);
    setResult(finished);
    setConfirmSubmit(false);
    setView("result");
    if (profile) {
      const entry: ExamHistoryEntry = { at: finished.at, mode: finished.mode, score: finished.score, subjects: finished.per.map((section) => section.name) };
      const nextHistory = [entry, ...readHistory(profile.id)].slice(0, 10);
      try { window.localStorage.setItem(historyKey(profile.id), JSON.stringify(nextHistory)); } catch { /* History is optional when storage is disabled. */ }
      setHistory(nextHistory);
    }
  }, [exam, profile, view]);

  submitRef.current = finishExam;

  useEffect(() => {
    if (view !== "exam" || !exam) return;
    const tick = () => {
      const left = Math.max(0, exam.endsAt - Date.now());
      setRemaining(left);
      if (left <= 0) submitRef.current();
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [view, exam?.endsAt]);

  useEffect(() => {
    if (view !== "exam") return;
    const warnOnExit = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnOnExit);
    return () => window.removeEventListener("beforeunload", warnOnExit);
  }, [view]);

  const selectedTotal = mode === "full" ? modes.full.english + 3 * modes.full.other : modes.quick.english + 3 * modes.quick.other;
  const currentSection = exam?.subjects[exam.currentSubject];
  const currentQuestion = currentSection?.questions[exam?.currentQuestion || 0];
  const currentKey = exam ? answerKey(exam.currentSubject, exam.currentQuestion) : "";
  const selectedAnswer = exam ? exam.answers[currentKey] : undefined;

  const startExam = async () => {
    if (picked.length !== 3 || loading) return;
    setLoading(true);
    setSetupError("");
    const settings = modes[mode];
    const names = ["Use of English", ...picked];
    try {
      const examSubjects = await Promise.all(names.map(async (name, index) => ({
        name,
        questions: await getExamQuestions(name, index === 0 ? settings.english : settings.other),
      })));
      const emptySection = examSubjects.find((section) => section.questions.length === 0);
      if (emptySection) throw new Error("There are no saved sample questions for " + emptySection.name + " yet.");
      const active: ActiveExam = {
        mode,
        subjects: examSubjects,
        answers: {},
        flags: {},
        currentSubject: 0,
        currentQuestion: 0,
        endsAt: Date.now() + settings.minutes * 60_000,
      };
      setExam(active);
      setResult(null);
      setRemaining(settings.minutes * 60_000);
      setConfirmSubmit(false);
      setView("exam");
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : "The sample question set could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const choosePreset = (name: string) => {
    setSelectedPreset(name);
    setPicked([...presets[name]]);
    setSetupError("");
  };

  const toggleSubject = (name: string) => {
    setSetupError("");
    setSelectedPreset("");
    setPicked((current) => current.includes(name)
      ? current.filter((subject) => subject !== name)
      : current.length < 3 ? [...current, name] : current);
  };

  const updateExam = (callback: (current: ActiveExam) => ActiveExam) => {
    setExam((current) => current ? callback(current) : current);
  };

  const goTo = (subjectIndex: number, questionIndex: number) => {
    updateExam((current) => ({
      ...current,
      currentSubject: subjectIndex,
      currentQuestion: questionIndex,
    }));
  };

  const selectAnswer = (answer: number) => {
    if (!exam) return;
    updateExam((current) => ({
      ...current,
      answers: { ...current.answers, [answerKey(current.currentSubject, current.currentQuestion)]: answer },
    }));
  };

  const toggleFlag = () => {
    if (!exam) return;
    updateExam((current) => {
      const key = answerKey(current.currentSubject, current.currentQuestion);
      const flags = { ...current.flags };
      if (flags[key]) delete flags[key];
      else flags[key] = true;
      return { ...current, flags };
    });
  };

  const goPrevious = () => {
    if (!exam) return;
    if (exam.currentQuestion > 0) goTo(exam.currentSubject, exam.currentQuestion - 1);
    else if (exam.currentSubject > 0) {
      const previous = exam.currentSubject - 1;
      goTo(previous, exam.subjects[previous].questions.length - 1);
    }
  };

  const goNext = () => {
    if (!exam) return;
    const section = exam.subjects[exam.currentSubject];
    if (exam.currentQuestion < section.questions.length - 1) goTo(exam.currentSubject, exam.currentQuestion + 1);
    else if (exam.currentSubject < exam.subjects.length - 1) goTo(exam.currentSubject + 1, 0);
    else setConfirmSubmit(true);
  };

  const beginNewExam = () => {
    setView("setup");
    setExam(null);
    setResult(null);
    setSetupError("");
    setConfirmSubmit(false);
  };

  const review = () => {
    setReviewSubject(0);
    setView("review");
  };

  const modeSummary = mode === "full" ? modes.full : modes.quick;
  const answered = exam ? answeredCount(exam) : 0;
  const flagged = exam ? flaggedCount(exam) : 0;
  const examTotal = exam ? totalQuestions(exam) : 0;

  return (
    <motion.div className="jamb-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      {view === "setup" && (
        <>
          <header className="jamb-heading">
            <div><p className="eyebrow">UTME practice</p><h1>JAMB exams</h1><p>Build confidence with a timed mock and review every answer afterwards.</p></div>
            <span className="jamb-heading-mark"><GraduationCap size={20} /><span>Learn from every attempt</span></span>
          </header>
          <section className="jamb-setup-hero glass-surface">
            <div className="jamb-setup-copy">
              <span className="jamb-hero-icon"><BookOpenCheck size={20} /></span>
              <p className="eyebrow">Set up your mock</p>
              <h2>Practise the way you’ll sit the exam.</h2>
              <p>Use of English is included in every mock. Choose three more subjects, then work through the question palette at your pace.</p>
            </div>
            <div className="jamb-mode-grid" role="group" aria-label="Exam length">
              {(Object.keys(modes) as ExamMode[]).map((key) => (
                <button type="button" key={key} className={"jamb-mode-card" + (mode === key ? " selected" : "")} onClick={() => setMode(key)} aria-pressed={mode === key}>
                  <span className="jamb-mode-check">{mode === key ? <Check size={13} /> : null}</span>
                  <strong>{modes[key].label}</strong><span>{modes[key].detail}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="jamb-pick-card glass-surface">
            <div className="jamb-pick-heading"><div><p className="eyebrow">Your subject combination</p><h2>Pick three subjects</h2></div><span>{picked.length} of 3 selected</span></div>
            <div className="jamb-required-subject"><span className="jamb-required-mark"><Check size={14} /></span><span><strong>Use of English</strong><small>Included in every JAMB mock</small></span><span className="jamb-required-label">Required</span></div>
            <div className="jamb-preset-row"><span>Quick picks</span>{Object.keys(presets).map((preset) => <button key={preset} type="button" className={"jamb-preset-chip" + (selectedPreset === preset ? " selected" : "")} onClick={() => choosePreset(preset)}>{preset}</button>)}</div>
            <div className="jamb-subject-grid">
              {subjects.map((name) => {
                const isPicked = picked.includes(name);
                const disabled = !isPicked && picked.length >= 3;
                return <button type="button" key={name} className={"jamb-subject-chip" + (isPicked ? " selected" : "")} onClick={() => toggleSubject(name)} disabled={disabled} aria-pressed={isPicked}>
                  <span className="jamb-chip-check">{isPicked ? <Check size={12} /> : null}</span>{name}
                </button>;
              })}
            </div>
            <p className="jamb-note">Quick picks are suggestions. Confirm the subjects required for your course in the official JAMB brochure.</p>
            {setupError && <p className="jamb-setup-error" role="alert"><AlertTriangle size={15} />{setupError}</p>}
            <div className="jamb-start-row">
              <div><strong>{modeSummary.label} · {selectedTotal} questions · {modeSummary.minutes} minutes</strong><span>{picked.length === 3 ? "Use of English, " + picked.join(", ") : "Select " + (3 - picked.length) + " more subject" + (3 - picked.length === 1 ? "" : "s")}</span></div>
              <button type="button" className="button-primary jamb-start-button" onClick={() => void startExam()} disabled={picked.length !== 3 || loading}>
                {loading ? <LoaderCircle size={16} className="jamb-spinner" /> : <ArrowRight size={16} />}Start mock
              </button>
            </div>
          </section>

          <section className="jamb-bank-note glass-surface">
            <span><BookOpen size={16} /></span><p><strong>Local sample question bank</strong> — questions are original Cognify practice items and may repeat on a full mock while the bank grows. These are not official past questions.</p>
          </section>

          {history.length > 0 && (
            <section className="jamb-history-card glass-surface">
              <div className="jamb-pick-heading"><div><p className="eyebrow">Keep your momentum</p><h2>Recent attempts</h2></div><span>Saved on this device</span></div>
              <div className="jamb-history-list">{history.slice(0, 5).map((entry, index) => (
                <article className="jamb-history-row" key={String(entry.at) + "-" + index}>
                  <span className="jamb-history-icon"><Trophy size={15} /></span>
                  <span className="jamb-history-copy"><strong>{modes[entry.mode].label}</strong><small>{new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(entry.at))} · {entry.subjects.slice(1).join(", ")}</small></span>
                  <strong className="jamb-history-score">{entry.score}<small> / 400</small></strong>
                </article>
              ))}</div>
            </section>
          )}
        </>
      )}

      {view === "exam" && exam && currentSection && currentQuestion && (
        <section className="jamb-active-exam">
          <header className="jamb-exam-header glass-surface">
            <div className="jamb-exam-brand"><span><GraduationCap size={18} /></span><div><p className="eyebrow">{modes[exam.mode].label}</p><strong>JAMB mock exam</strong></div></div>
            <div className={"jamb-timer liquid-glass" + (remaining < 5 * 60_000 ? " low" : "")} aria-live="polite"><Timer size={17} /><span>{formatTime(remaining)}</span></div>
            <div className="jamb-exam-stats"><span><Check size={14} />{answered}/{examTotal} answered</span><span><Flag size={14} />{flagged} flagged</span></div>
            <button type="button" className="jamb-submit-top" onClick={() => setConfirmSubmit(true)}><Send size={14} />Submit</button>
          </header>

          <div className="jamb-section-tabs glass-surface" role="tablist" aria-label="Exam subjects">
            {exam.subjects.map((section, subjectIndex) => {
              const sectionAnswered = section.questions.filter((_question, questionIndex) => exam.answers[answerKey(subjectIndex, questionIndex)] !== undefined).length;
              return <button type="button" role="tab" aria-selected={subjectIndex === exam.currentSubject} className={subjectIndex === exam.currentSubject ? "selected" : ""} key={section.name} onClick={() => goTo(subjectIndex, 0)}>
                <span>{section.name}</span><small>{sectionAnswered}/{section.questions.length}</small>
              </button>;
            })}
          </div>

          <div className="jamb-exam-grid">
            <article className="jamb-question-card glass-surface">
              <div className="jamb-question-top"><div><p className="eyebrow">{currentSection.name} · {currentQuestion.topic}</p><span>Question {exam.currentQuestion + 1} of {currentSection.questions.length}</span></div>
                <button type="button" className={"jamb-flag-button" + (exam.flags[currentKey] ? " flagged" : "")} onClick={toggleFlag} aria-pressed={Boolean(exam.flags[currentKey])}><Flag size={15} />{exam.flags[currentKey] ? "Flagged" : "Flag for review"}</button>
              </div>
              <div className="jamb-question-progress" role="progressbar" aria-label="Overall exam progress" aria-valuemin={0} aria-valuemax={examTotal} aria-valuenow={answered}><span style={{ width: String((answered / examTotal) * 100) + "%" }} /></div>
              <div className="jamb-question-body">
                <span className="jamb-sample-tag">Cognify sample question</span>
                <h2>{currentQuestion.question}</h2>
                <div className="jamb-answer-options" role="radiogroup" aria-label="Answer choices">
                  {currentQuestion.options.map((option, optionIndex) => (
                    <button type="button" role="radio" aria-checked={selectedAnswer === optionIndex} className={"jamb-answer-option" + (selectedAnswer === optionIndex ? " selected" : "")} key={optionIndex} onClick={() => selectAnswer(optionIndex)}>
                      <span>{String.fromCharCode(65 + optionIndex)}</span><strong>{option}</strong>{selectedAnswer === optionIndex && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>
              <footer className="jamb-question-footer">
                <button type="button" className="button-secondary" onClick={goPrevious} disabled={exam.currentSubject === 0 && exam.currentQuestion === 0}><ChevronLeft size={16} />Previous</button>
                <span>Your choice is kept for this mock</span>
                <button type="button" className="button-primary" onClick={goNext}>{exam.currentSubject === exam.subjects.length - 1 && exam.currentQuestion === currentSection.questions.length - 1 ? "Review & submit" : "Next question"}<ChevronRight size={16} /></button>
              </footer>
            </article>

            <aside className="jamb-palette-card glass-surface">
              <div className="jamb-palette-heading"><div><p className="eyebrow">Question palette</p><h3>{currentSection.name}</h3></div><span>{currentSection.questions.length} questions</span></div>
              <div className="jamb-palette-grid">
                {currentSection.questions.map((_question, questionIndex) => {
                  const key = answerKey(exam.currentSubject, questionIndex);
                  const isAnswered = exam.answers[key] !== undefined;
                  const isCurrent = questionIndex === exam.currentQuestion;
                  const isFlagged = Boolean(exam.flags[key]);
                  return <button type="button" key={questionIndex} className={"jamb-palette-number" + (isAnswered ? " answered" : "") + (isFlagged ? " flagged" : "") + (isCurrent ? " current" : "")} onClick={() => goTo(exam.currentSubject, questionIndex)} aria-label={"Question " + (questionIndex + 1) + (isAnswered ? ", answered" : ", unanswered") + (isFlagged ? ", flagged" : "")} aria-current={isCurrent ? "step" : undefined}>{questionIndex + 1}</button>;
                })}
              </div>
              <div className="jamb-palette-legend"><span><i className="answered" />Answered</span><span><i className="flagged" />Flagged</span><span><i className="current" />Current</span></div>
              <button type="button" className="jamb-review-flagged" onClick={() => {
                const flaggedKey = Object.keys(exam.flags).find((key) => exam.flags[key]);
                if (!flaggedKey) return;
                const [subjectIndex, questionIndex] = flaggedKey.split(":").map(Number);
                goTo(subjectIndex, questionIndex);
              }} disabled={!flagged}><Flag size={14} />Jump to flagged question</button>
              <p className="jamb-palette-hint">Use the question numbers to move around. Your choices stay saved until you submit.</p>
            </aside>
          </div>

          {confirmSubmit && (
            <div className="jamb-confirm-overlay" role="presentation">
              <section className="jamb-confirm-card glass-surface" role="dialog" aria-modal="true" aria-labelledby="jamb-confirm-title">
                <span className="jamb-confirm-icon"><AlertTriangle size={20} /></span>
                <h2 id="jamb-confirm-title">Submit this mock?</h2>
                <p>You have answered {answered} of {examTotal} questions{examTotal > answered ? " (" + (examTotal - answered) + " unanswered)" : ""}. You won’t be able to change answers after submitting.</p>
                <div><button type="button" className="button-secondary" onClick={() => setConfirmSubmit(false)}>Keep going</button><button type="button" className="button-primary" onClick={() => finishExam()}>Submit now<Send size={14} /></button></div>
              </section>
            </div>
          )}
        </section>
      )}

      {view === "result" && exam && result && (
        <section className="jamb-result-page">
          <header className="jamb-heading"><div><p className="eyebrow">Exam complete</p><h1>Your result</h1><p>{modes[result.mode].label} · {new Intl.DateTimeFormat("en-NG", { dateStyle: "full", timeStyle: "short" }).format(new Date(result.at))}</p></div><span className="jamb-heading-mark"><Trophy size={19} /><span>Review and learn</span></span></header>
          <article className="jamb-score-card glass-surface">
            <span className="jamb-score-icon"><Trophy size={23} /></span><p className="eyebrow">Estimated total score</p>
            <strong>{result.score}<small> / 400</small></strong>
            <span className="jamb-score-meter"><i style={{ width: String((result.score / 400) * 100) + "%" }} /></span>
            <p>{result.score >= 300 ? "A strong result. Keep sharpening your understanding." : result.score >= 200 ? "Good progress. Review the questions that felt less certain." : "Every mock is a chance to improve. Review each explanation and try again."}</p>
            <div className="jamb-score-stats"><span><Check size={14} />{result.correctTotal} correct</span><span><CircleHelp size={14} />{result.answeredTotal} answered</span><span><Flag size={14} />{flagged} flagged for review</span></div>
          </article>
          <div className="jamb-subject-results">{result.per.map((section) => (
            <article className="jamb-subject-result glass-surface" key={section.name}>
              <div><span className="eyebrow">{section.name}</span><strong>{section.score}<small> / 100</small></strong></div>
              <span className="jamb-subject-meter"><i style={{ width: String(section.score) + "%" }} /></span>
              <p>{section.correct} correct · {section.answered - section.correct} wrong · {section.total - section.answered} skipped</p>
            </article>
          ))}</div>
          <p className="jamb-scoring-note">This score is estimated from correct answers. JAMB’s official scoring can differ. The local sample bank may repeat questions on a full mock.</p>
          <div className="jamb-result-actions"><button type="button" className="button-primary" onClick={review}><BookOpenCheck size={15} />Review answers</button><button type="button" className="button-secondary" onClick={beginNewExam}><RotateCcw size={15} />Set up another mock</button></div>
        </section>
      )}

      {view === "review" && exam && result && (
        <section className="jamb-review-page">
          <header className="jamb-heading"><div><p className="eyebrow">Review answers</p><h1>Learn from each question</h1><p>Correct answers are highlighted. Your choice and the explanation are shown below.</p></div><button type="button" className="button-secondary jamb-back-result" onClick={() => setView("result")}><ArrowLeft size={15} />Back to result</button></header>
          <div className="jamb-review-tabs" role="tablist" aria-label="Review subject">
            {exam.subjects.map((section, subjectIndex) => <button type="button" role="tab" aria-selected={reviewSubject === subjectIndex} className={reviewSubject === subjectIndex ? "selected" : ""} key={section.name} onClick={() => setReviewSubject(subjectIndex)}>{section.name}<small>{result.per[subjectIndex].score}/100</small></button>)}
          </div>
          <div className="jamb-review-list">{exam.subjects[reviewSubject].questions.map((question, questionIndex) => {
            const selected = exam.answers[answerKey(reviewSubject, questionIndex)];
            const status = selected === undefined ? "Skipped" : selected === question.answer ? "Correct" : "Review";
            return <article className="jamb-review-question glass-surface" key={questionIndex}>
              <div className="jamb-review-qhead"><span>Question {questionIndex + 1} · {question.topic}</span><strong className={status.toLowerCase()}>{status}</strong></div>
              <h2>{question.question}</h2>
              <div className="jamb-review-options">{question.options.map((option, optionIndex) => {
                const isCorrect = optionIndex === question.answer;
                const isChosen = optionIndex === selected;
                return <div key={optionIndex} className={"jamb-review-option" + (isCorrect ? " correct" : "") + (isChosen && !isCorrect ? " incorrect" : "")}>
                  <span>{String.fromCharCode(65 + optionIndex)}</span><p>{option}</p>
                  {isCorrect && <strong>Correct answer</strong>}
                  {isChosen && !isCorrect && <strong>Your answer</strong>}
                </div>;
              })}</div>
              <p className="jamb-explanation"><Lightbulb size={14} /><span>{question.explanation}</span></p>
            </article>;
          })}</div>
          <div className="jamb-result-actions"><button type="button" className="button-secondary" onClick={() => setView("result")}><ArrowLeft size={15} />Back to result</button><button type="button" className="button-primary" onClick={beginNewExam}><RotateCcw size={15} />New mock exam</button></div>
        </section>
      )}
    </motion.div>
  );
}
