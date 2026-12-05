import { motion } from "framer-motion";
import { ArrowRight, BookOpen, CalendarCheck2, ChartNoAxesColumnIncreasing, ClipboardCheck, Flame, GraduationCap, History, MessageCircle, RefreshCw, Target, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTutor } from "../context/TutorContext";
import { readExamHistory, type ExamHistoryEntry } from "../data/examHistory";
import type { StudyWorkspace } from "../hooks/useStudyWorkspace";
import "./Overview.css";

interface DayMinutes { date: string; label: string; minutes: number }
interface OverviewResponse {
  stored: boolean;
  stats: {
    minutesThisWeek: number;
    quizAnswered: number;
    quizCorrect: number;
    quizAccuracy: number | null;
    currentStreak: number;
    completedLessons: number;
  };
  weeks: { thisWeek: DayMinutes[]; lastWeek: DayMinutes[] };
}

type WeekChoice = "thisWeek" | "lastWeek";

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function UsageCard() {
  const { profile } = useAuth();
  if (!profile) return null;
  const billing = profile.billing;
  const schoolPlan = billing.plan === "premium_plus";
  const paid = billing.plan === "premium" || schoolPlan;
  const planName = schoolPlan ? "Premium Plus" : paid ? "Premium" : "Free";
  const used = Math.max(0, billing.usageUsed || 0);
  const limit = billing.usageLimit;
  const remaining = billing.usageRemaining;
  const percent = !paid && limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <section className="usage-card glass-surface" aria-labelledby="usage-title">
      <div className="section-card-heading">
        <span className="section-icon"><BookOpen size={17} /></span>
        <span className="eyebrow">Your plan</span>
      </div>
      <div className="plan-name-row"><h2 id="usage-title">{planName}</h2><span className={`plan-pill ${paid ? "paid" : "free"}`}>{schoolPlan ? "School" : paid ? "Active" : "Current"}</span></div>
      {paid ? (
        <>
          <p className="usage-description">Unlimited AI access{schoolPlan ? " · School plan" : ""}</p>
          {billing.subscriptionExpiresAt && <p className="usage-note">Renews or ends {new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(billing.subscriptionExpiresAt))}</p>}
        </>
      ) : (
        <>
          <p className="usage-description">{limit === null ? "AI access included" : `${remaining ?? Math.max(0, limit - used)} uses left this period`}</p>
          <div className="usage-meter" role="progressbar" aria-label="AI usage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div>
          <p className="usage-note">{limit === null ? "" : `${used} of ${limit} AI uses`}</p>
        </>
      )}
      {billing.suspended && <p className="usage-alert">Account access is paused{billing.suspensionReason ? `: ${billing.suspensionReason}` : "."}</p>}
      <NavLink to="/pricing" className="usage-link">{paid ? "Manage plan" : "Explore plans"}<ArrowRight size={15} /></NavLink>
    </section>
  );
}

export function Overview() {
  const { profile } = useAuth();
  const { openTutor } = useTutor();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [studyWorkspace, setStudyWorkspace] = useState<StudyWorkspace | null>(null);
  const [examHistory, setExamHistory] = useState<ExamHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [studyLoading, setStudyLoading] = useState(true);
  const [error, setError] = useState("");
  const [weekChoice, setWeekChoice] = useState<WeekChoice>("thisWeek");

  const load = async () => {
    setLoading(true);
    setError("");
    try { setData(await apiRequest<OverviewResponse>("/api/overview")); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Could not load your progress."); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setStudyLoading(true);
    setStudyWorkspace(null);
    apiRequest<StudyWorkspace>("/api/study/workspace").then((workspace) => {
      if (active) setStudyWorkspace(workspace);
    }).catch(() => {
      if (active) setStudyWorkspace(null);
    }).finally(() => {
      if (active) setStudyLoading(false);
    });
    return () => { active = false; };
  }, [profile?.id]);

  useEffect(() => {
    setExamHistory(profile ? readExamHistory(profile.id) : []);
  }, [profile?.id]);

  const days = data?.weeks[weekChoice] || [];
  const weekMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const maxMinutes = Math.max(0, ...days.map((day) => day.minutes));
  const subjectPerformance = useMemo(() => Object.entries(studyWorkspace?.progress.quiz.bySubject || {})
    .filter(([, result]) => result.answered > 0)
    .sort((a, b) => b[1].answered - a[1].answered)
    .slice(0, 4), [studyWorkspace]);
  const dateLabel = useMemo(() => new Intl.DateTimeFormat("en-NG", { weekday: "long", month: "long", day: "numeric" }).format(new Date()), []);

  return (
    <motion.div className="overview-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <div className="overview-heading">
        <div><p className="eyebrow">{dateLabel}</p><h1>{greeting()}, {profile?.name.split(/\s+/)[0]}.</h1><p>JAMB prep takes patience. Choose a topic and we’ll work through it together.</p></div>
        <div className="overview-heading-mark"><GraduationCap size={19} /><span>Steady JAMB prep</span></div>
      </div>

      <div className="overview-grid">
        <div className="overview-main-column">
          <section className="overview-hero glass-surface liquid-glass">
            <div className="hero-copy">
              <span className="hero-icon"><BookOpen size={20} /></span>
              <p className="eyebrow">Your learning, your pace</p>
              <h2>Study with Confidence. Succeed with Cognify.</h2>
              <p>Pick a subject and practice one question at a time. You can come back to any topic whenever you need.</p>
              <div className="overview-actions">
                <NavLink className="button-primary overview-primary-action" to="/subjects">Choose a subject <ArrowRight size={16} /></NavLink>
                <button type="button" className="button-secondary overview-tutor-action" onClick={() => openTutor()}>
                  <MessageCircle size={15} />Ask your tutor
                </button>
              </div>
            </div>
            <div className="hero-illustration" aria-hidden="true"><div className="hero-illustration-ring" /><div className="hero-illustration-book"><BookOpen size={37} /></div></div>
          </section>

          <section className="stats-grid" aria-label="Learning progress">
            <article className="stat-tile glass-surface liquid-glass"><div className="stat-tile-top"><span className="stat-icon"><ClipboardCheck size={17} /></span><span className="stat-caption">Your practice</span></div><strong>{loading || !data ? "—" : data.stats.quizAnswered}</strong><p>Questions answered so far</p></article>
            <article className="stat-tile glass-surface liquid-glass"><div className="stat-tile-top"><span className="stat-icon"><Target size={17} /></span><span className="stat-caption">Practice</span></div><strong>{loading || !data ? "—" : data.stats.quizAccuracy === null ? "—" : `${data.stats.quizAccuracy}%`}</strong><p>{data?.stats.quizAnswered ? `${data.stats.quizCorrect} correct of ${data.stats.quizAnswered} answered` : "Your quiz score will show here"}</p></article>
            <article className="stat-tile glass-surface liquid-glass"><div className="stat-tile-top"><span className="stat-icon"><Flame size={17} /></span><span className="stat-caption">Current rhythm</span></div><strong>{loading || !data ? "—" : `${data.stats.currentStreak} ${data.stats.currentStreak === 1 ? "day" : "days"}`}</strong><p>{data?.stats.currentStreak ? "Keep your learning habit going" : "Check in today to start a streak"}</p></article>
          </section>

          <section className="weekly-card glass-surface">
            <div className="weekly-heading"><div><span className="section-icon"><ChartNoAxesColumnIncreasing size={17} /></span><div><p className="eyebrow">Your consistency</p><h2>Study time</h2></div></div><div className="week-switch" role="group" aria-label="Study time range"><button type="button" className={weekChoice === "thisWeek" ? "selected" : ""} onClick={() => setWeekChoice("thisWeek")}>This week</button><button type="button" className={weekChoice === "lastWeek" ? "selected" : ""} onClick={() => setWeekChoice("lastWeek")}>Last week</button></div></div>
            {error ? <div className="overview-error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}><RefreshCw size={15} />Retry</button></div> : (
              <>
                <div className="weekly-summary"><strong>{loading ? "—" : formatDuration(weekMinutes)}</strong><span>{weekChoice === "thisWeek" ? "logged this week" : "logged last week"}</span></div>
                <div className={`weekly-chart${loading ? " is-loading" : ""}`} role="img" aria-label={`${weekChoice === "thisWeek" ? "This week" : "Last week"}: ${formatDuration(weekMinutes)} of study time`}>
                  {days.map((day) => {
                    const height = maxMinutes ? Math.max(10, Math.round((day.minutes / maxMinutes) * 100)) : 8;
                    return <div className="chart-day" key={day.date}><div className="chart-track"><span className="chart-bar" style={{ height: `${height}%` }} title={`${day.minutes} minutes`} /></div><span className="chart-label">{day.label}</span></div>;
                  })}
                </div>
                {!loading && weekMinutes === 0 && <p className="chart-empty-note">Your study time will grow here as you use the planner.</p>}
              </>
            )}
          </section>

          <div className="overview-details-grid">
            <section className="overview-detail-card glass-surface" aria-labelledby="subject-performance-title">
              <div className="weekly-heading"><div><span className="section-icon"><Target size={17} /></span><div><p className="eyebrow">Practice record</p><h2 id="subject-performance-title">Subject performance</h2></div></div><NavLink to="/practice" className="overview-card-link">Practice <ArrowRight size={14} /></NavLink></div>
              {studyLoading ? <p className="overview-empty-note">Loading your subject scores…</p> : subjectPerformance.length ? (
                <div className="subject-performance-list">
                  {subjectPerformance.map(([subject, result]) => {
                    const accuracy = Math.round((result.correct / result.answered) * 100);
                    return <div className="subject-performance-row" key={subject}>
                      <div className="subject-performance-heading"><strong>{subject}</strong><span>{accuracy}% · {result.answered} answered</span></div>
                      <div className="subject-performance-track" role="progressbar" aria-label={`${subject} accuracy`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={accuracy}><span style={{ width: `${accuracy}%` }} /></div>
                    </div>;
                  })}
                </div>
              ) : <p className="overview-empty-note">Subject scores will appear after you answer practice questions by subject.</p>}
            </section>

            <section className="overview-detail-card glass-surface" aria-labelledby="recent-exams-title">
              <div className="weekly-heading"><div><span className="section-icon"><History size={17} /></span><div><p className="eyebrow">Saved on this device</p><h2 id="recent-exams-title">Recent mock exams</h2></div></div><NavLink to="/exams" className="overview-card-link">Open JAMB <ArrowRight size={14} /></NavLink></div>
              {examHistory.length ? <div className="overview-exam-list">
                {examHistory.slice(0, 3).map((entry) => <article className="overview-exam-row" key={`${entry.at}-${entry.mode}`}>
                  <span className="overview-exam-icon"><GraduationCap size={16} /></span>
                  <span className="overview-exam-copy"><strong>{entry.mode === "full" ? "Full mock" : "Quick practice"}</strong><small>{new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(entry.at))}{entry.subjects.length ? ` · ${entry.subjects.slice(0, 3).join(", ")}` : ""}</small></span>
                  <strong className="overview-exam-score">{entry.score}<small>/400</small></strong>
                </article>)}
              </div> : <div className="overview-empty-state"><p>No mock exam attempts saved on this device yet.</p><NavLink to="/exams">Start a JAMB mock <ArrowRight size={14} /></NavLink></div>}
            </section>
          </div>
        </div>

        <aside className="overview-side-column">
          <UsageCard />
          <section className="overview-goals-card glass-surface" aria-labelledby="overview-goals-title">
            <div className="section-card-heading"><span className="section-icon"><CalendarCheck2 size={17} /></span><span className="eyebrow">From your planner</span></div>
            <h2 id="overview-goals-title">Your study goals</h2>
            {studyLoading ? <p className="overview-goals-empty">Loading your goals…</p> : studyWorkspace?.customTasks.length ? (
              <ul className="overview-goal-list">{studyWorkspace.customTasks.slice(0, 3).map((task) => <li className={task.done ? "is-done" : ""} key={task.id}><span aria-hidden="true" />{task.title}</li>)}</ul>
            ) : <p className="overview-goals-empty">Add a personal goal to keep today’s revision focused.</p>}
            <NavLink to="/planner" className="usage-link">Open your planner <ArrowRight size={15} /></NavLink>
          </section>
          <section className="next-step-card glass-surface"><div className="section-card-heading"><span className="section-icon warm-section-icon"><CalendarCheck2 size={17} /></span><span className="eyebrow">A good time to revise</span></div><h2>Make a little room for revision today.</h2><p>Choose one topic to revisit, then call it a win for today.</p><NavLink to="/planner" className="next-step-link">Open your planner <ArrowRight size={15} /></NavLink></section>
          <section className="quick-links-card glass-surface"><div className="section-card-heading"><span className="section-icon"><Trophy size={17} /></span><span className="eyebrow">Jump back in</span></div><NavLink to="/practice"><span><Target size={16} />Practice a few questions</span><ArrowRight size={15} /></NavLink><NavLink to="/exams"><span><BookOpen size={16} />Prepare for JAMB</span><ArrowRight size={15} /></NavLink></section>
        </aside>
      </div>
    </motion.div>
  );
}
