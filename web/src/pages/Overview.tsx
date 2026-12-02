import { motion } from "framer-motion";
import { ArrowRight, BookOpen, CalendarCheck2, ChartNoAxesColumnIncreasing, Clock3, Flame, RefreshCw, Sparkles, Target, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTutor } from "../context/TutorContext";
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
        <span className="section-icon"><Sparkles size={17} /></span>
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
  const [loading, setLoading] = useState(true);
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

  const days = data?.weeks[weekChoice] || [];
  const weekMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const maxMinutes = Math.max(0, ...days.map((day) => day.minutes));
  const dateLabel = useMemo(() => new Intl.DateTimeFormat("en-NG", { weekday: "long", month: "long", day: "numeric" }).format(new Date()), []);

  return (
    <motion.div className="overview-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <div className="overview-heading">
        <div><p className="eyebrow">{dateLabel}</p><h1>{greeting()}, {profile?.name.split(/\s+/)[0]}.</h1><p>Take a breath, choose one small step, and build from there.</p></div>
        <div className="overview-heading-mark"><Sparkles size={19} /><span>One step at a time</span></div>
      </div>

      <div className="overview-grid">
        <div className="overview-main-column">
          <section className="overview-hero glass-surface">
            <div className="hero-copy">
              <span className="hero-icon"><BookOpen size={20} /></span>
              <p className="eyebrow">Your learning, your pace</p>
              <h2>Make today a good study day.</h2>
              <p>Start with a topic you care about. A short, focused session is a great place to begin.</p>
              <div className="overview-actions">
                <NavLink className="button-primary overview-primary-action" to="/subjects">Choose a subject <ArrowRight size={16} /></NavLink>
                <button type="button" className="button-secondary overview-tutor-action" onClick={() => openTutor()}>
                  <Sparkles size={15} />Ask the AI tutor
                </button>
              </div>
            </div>
            <div className="hero-illustration" aria-hidden="true"><div className="hero-illustration-ring" /><div className="hero-illustration-book"><BookOpen size={37} /></div><span className="hero-illustration-spark spark-a"><Sparkles size={16} /></span><span className="hero-illustration-spark spark-b"><Sparkles size={13} /></span></div>
          </section>

          <section className="stats-grid" aria-label="Learning progress">
            <article className="stat-tile glass-surface"><div className="stat-tile-top"><span className="stat-icon teal-icon"><Clock3 size={17} /></span><span className="stat-caption">This week</span></div><strong>{loading || !data ? "—" : formatDuration(data.stats.minutesThisWeek)}</strong><p>Focused study time</p></article>
            <article className="stat-tile glass-surface"><div className="stat-tile-top"><span className="stat-icon warm-icon"><Target size={17} /></span><span className="stat-caption">Practice</span></div><strong>{loading || !data ? "—" : data.stats.quizAccuracy === null ? "—" : `${data.stats.quizAccuracy}%`}</strong><p>{data?.stats.quizAnswered ? `${data.stats.quizCorrect} correct of ${data.stats.quizAnswered} answered` : "Your quiz score will show here"}</p></article>
            <article className="stat-tile glass-surface"><div className="stat-tile-top"><span className="stat-icon amber-icon"><Flame size={17} /></span><span className="stat-caption">Current rhythm</span></div><strong>{loading || !data ? "—" : `${data.stats.currentStreak} ${data.stats.currentStreak === 1 ? "day" : "days"}`}</strong><p>{data?.stats.currentStreak ? "Keep your learning habit going" : "Check in today to start a streak"}</p></article>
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
        </div>

        <aside className="overview-side-column">
          <UsageCard />
          <section className="next-step-card glass-surface"><div className="section-card-heading"><span className="section-icon warm-section-icon"><CalendarCheck2 size={17} /></span><span className="eyebrow">A gentle next step</span></div><h2>Plan a little time for yourself.</h2><p>Choose one goal for today, then come back when it feels right.</p><NavLink to="/planner" className="next-step-link">Open your planner <ArrowRight size={15} /></NavLink></section>
          <section className="quick-links-card glass-surface"><div className="section-card-heading"><span className="section-icon"><Trophy size={17} /></span><span className="eyebrow">Jump back in</span></div><NavLink to="/practice"><span><Target size={16} />Practice a few questions</span><ArrowRight size={15} /></NavLink><NavLink to="/exams"><span><BookOpen size={16} />Prepare for JAMB</span><ArrowRight size={15} /></NavLink></section>
        </aside>
      </div>
    </motion.div>
  );
}
