import { motion } from "framer-motion";
import { CalendarCheck2, Check, ChevronLeft, ChevronRight, Clock3, Flame, LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { lagosDateKey, useStudyWorkspace, type StudyProgress, type StudyWorkspace } from "../hooks/useStudyWorkspace";
import "./Planner.css";

interface TaskDefinition { id: string; title: string; detail: string; minutes: number; subject: string }
interface WeekDay { date: string; label: string; minutes: number; active: boolean; today: boolean }

const fixedTasks: TaskDefinition[] = [
  { id: "algebra", title: "Practice equations", detail: "Mathematics", minutes: 15, subject: "Mathematics" },
  { id: "cells", title: "Review cell structures", detail: "Biology", minutes: 10, subject: "Biology" },
  { id: "read", title: "Read for 10 minutes", detail: "English", minutes: 10, subject: "English" },
];

function dayKeyOffset(dayKey: string, offset: number): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return date.toISOString().slice(0, 10);
}

function differenceInDays(earlier: string, later: string): number {
  const [ey, em, ed] = earlier.split("-").map(Number);
  const [ly, lm, ld] = later.split("-").map(Number);
  return (Date.UTC(ly, lm - 1, ld) - Date.UTC(ey, em - 1, ed)) / 86_400_000;
}

function currentStreak(activeDays: string[], today: string): number {
  const days = new Set(activeDays);
  let anchor = days.has(today) ? today : dayKeyOffset(today, -1);
  let streak = 0;
  while (days.has(anchor)) {
    streak += 1;
    anchor = dayKeyOffset(anchor, -1);
  }
  return streak;
}

function bestStreak(activeDays: string[]): number {
  let best = 0;
  let running = 0;
  let previous = "";
  for (const day of [...new Set(activeDays)].sort()) {
    running = previous && differenceInDays(previous, day) === 1 ? running + 1 : 1;
    best = Math.max(best, running);
    previous = day;
  }
  return best;
}

function minutesForDay(progress: StudyProgress, date: string): number {
  const values = progress.dailyTaskMinutes[date] || {};
  return Object.values(values).reduce((total, minutes) => total + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0), 0);
}

function weekDays(progress: StudyProgress, offset: number, today: string): WeekDay[] {
  const [year, month, day] = today.split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1, day));
  const mondayOffset = (anchor.getUTCDay() + 6) % 7;
  const mondayKey = dayKeyOffset(today, -mondayOffset + offset * 7);
  const active = new Set(progress.activeDays);
  return Array.from({ length: 7 }, (_, index) => {
    const date = dayKeyOffset(mondayKey, index);
    const [dateYear, dateMonth, dateDay] = date.split("-").map(Number);
    const dateAtUtc = new Date(Date.UTC(dateYear, dateMonth - 1, dateDay));
    return {
      date,
      label: new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(dateAtUtc),
      minutes: minutesForDay(progress, date),
      active: active.has(date),
      today: date === today,
    };
  });
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function taskMinutes(workspace: StudyWorkspace, id: string): number {
  const fixed = fixedTasks.find((task) => task.id === id);
  if (fixed) return fixed.minutes;
  return workspace.customTasks.find((task) => task.id === id)?.minutes || 0;
}

function doneToday(workspace: StudyWorkspace, today: string): Set<string> {
  if (Array.isArray(workspace.done)) return new Set(workspace.done);
  return new Set(workspace.done.date === today ? workspace.done.tasks : []);
}

function taskId(): string {
  return "personal-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
}

export function Planner() {
  const { profile } = useAuth();
  const { workspace, loading, saving, status, loadError, saveWorkspace, retry } = useStudyWorkspace(profile?.id);
  const [weekOffset, setWeekOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskMinutesEstimate, setTaskMinutesEstimate] = useState(15);
  const today = lagosDateKey();
  const checkedIds = useMemo(() => doneToday(workspace, today), [workspace.done, today]);
  const visibleTasks = useMemo(() => [
    ...fixedTasks,
    ...workspace.customTasks.map((task) => ({
      id: task.id,
      title: task.title,
      detail: "Personal goal",
      minutes: task.minutes || 0,
      subject: "Personal",
    })),
  ], [workspace.customTasks]);
  const completedCount = visibleTasks.filter((task) => checkedIds.has(task.id)).length;
  const completionPercent = visibleTasks.length ? Math.round(completedCount / visibleTasks.length * 100) : 0;
  const streak = currentStreak(workspace.progress.activeDays, today);
  const highestStreak = bestStreak(workspace.progress.activeDays);
  const displayedWeek = weekDays(workspace.progress, weekOffset, today);
  const weekTotal = displayedWeek.reduce((sum, day) => sum + day.minutes, 0);
  const chartMaximum = Math.max(30, ...displayedWeek.map((day) => day.minutes));
  const [weekStart] = displayedWeek;
  const weekEnd = displayedWeek[6];
  const weekCaption = weekOffset === 0 ? "This week" : "Last week";
  const correct = workspace.progress.quiz.correct;
  const answered = workspace.progress.quiz.answered;

  const toggleTask = (id: string, checked: boolean) => {
    const nextIds = doneToday(workspace, today);
    if (checked) nextIds.add(id);
    else nextIds.delete(id);
    const currentMinutes = { ...(workspace.progress.dailyTaskMinutes[today] || {}) };
    if (checked) currentMinutes[id] = taskMinutes(workspace, id);
    else delete currentMinutes[id];
    const nextProgress: StudyProgress = {
      ...workspace.progress,
      activeDays: checked ? [...new Set([...workspace.progress.activeDays, today])] : workspace.progress.activeDays,
      dailyTaskMinutes: { ...workspace.progress.dailyTaskMinutes, [today]: currentMinutes },
    };
    const nextCustomTasks = workspace.customTasks.map((task) => ({ ...task, done: nextIds.has(task.id) }));
    saveWorkspace({ ...workspace, customTasks: nextCustomTasks, done: { date: today, tasks: [...nextIds] }, progress: nextProgress });
  };

  const addTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = taskTitle.trim();
    if (!title || workspace.customTasks.length >= 100) return;
    const next = {
      ...workspace,
      customTasks: [...workspace.customTasks, { id: taskId(), title, done: false, minutes: taskMinutesEstimate }],
    };
    saveWorkspace(next);
    setTaskTitle("");
    setTaskMinutesEstimate(15);
    setAdding(false);
  };

  const removeTask = (id: string, title: string) => {
    if (!window.confirm(`Remove “${title}” from your planner?`)) return;
    const nextIds = doneToday(workspace, today);
    nextIds.delete(id);
    const currentMinutes = { ...(workspace.progress.dailyTaskMinutes[today] || {}) };
    delete currentMinutes[id];
    const nextProgress: StudyProgress = { ...workspace.progress, dailyTaskMinutes: { ...workspace.progress.dailyTaskMinutes, [today]: currentMinutes } };
    saveWorkspace({
      ...workspace,
      customTasks: workspace.customTasks.filter((task) => task.id !== id),
      done: { date: today, tasks: [...nextIds] },
      progress: nextProgress,
    });
  };

  return (
    <motion.div className="planner-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <header className="planner-heading">
        <div><p className="eyebrow">A little progress adds up</p><h1>Study planner</h1><p>Choose a few focused goals for today, then keep your rhythm going.</p></div>
        <span className="planner-heading-mark"><CalendarCheck2 size={17} />Your week, at a glance</span>
      </header>

      {loadError && <div className="planner-sync-alert" role="status"><span>{status}</span><button type="button" className="button-secondary" disabled={loading} onClick={retry}>Retry sync</button></div>}

      <div className="planner-top-grid">
        <section className="planner-today-card glass-surface">
          <div className="planner-card-heading"><div><p className="eyebrow">{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "Africa/Lagos" }).format(new Date())}</p><h2>Today’s plan</h2></div><span className="planner-task-icon"><Clock3 size={18} /></span></div>
          <div className="planner-plan-progress"><div><span><strong>{completedCount}</strong> of {visibleTasks.length} complete</span><strong>{completionPercent}%</strong></div><span className="planner-progress-track"><i style={{ width: `${completionPercent}%` }} /></span></div>
          <div className="planner-task-list" aria-label="Today's study tasks">
            {visibleTasks.map((task) => {
              const isDone = checkedIds.has(task.id);
              const custom = task.id.startsWith("personal-");
              return <div className={`planner-task-row${isDone ? " is-complete" : ""}`} key={task.id}>
                <label className="planner-task-main"><input type="checkbox" checked={isDone} disabled={loading || saving} onChange={(event) => toggleTask(task.id, event.target.checked)} /><span className="planner-checkbox"><Check size={13} /></span><span className="planner-task-copy"><strong>{task.title}</strong><small>{task.detail}{task.minutes ? ` · ${task.minutes} min` : " · no time estimate"}</small></span></label>
                {custom && <button type="button" className="planner-remove-task" aria-label={`Remove ${task.title}`} disabled={loading || saving} onClick={() => removeTask(task.id, task.title)}><Trash2 size={15} /></button>}
              </div>;
            })}
          </div>
          {adding ? <form className="planner-add-form" onSubmit={addTask}><label>Personal goal<input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} maxLength={55} placeholder="A small goal to work on…" autoFocus required disabled={loading || saving} /></label><label>Planned minutes<input type="number" min={0} max={180} step={5} value={taskMinutesEstimate} onChange={(event) => setTaskMinutesEstimate(Number(event.target.value))} disabled={loading || saving} /></label><div><button className="button-primary" type="submit" disabled={loading || saving || !taskTitle.trim() || workspace.customTasks.length >= 100}>{saving ? <LoaderCircle size={14} className="loading-spinner" /> : <Plus size={14} />}Add goal</button><button type="button" className="button-secondary" disabled={saving} onClick={() => { setAdding(false); setTaskTitle(""); }}>Cancel</button></div></form> : <button type="button" className="planner-add-button" disabled={loading || saving || workspace.customTasks.length >= 100} onClick={() => setAdding(true)}><Plus size={15} />Add a personal goal</button>}
          {workspace.customTasks.length >= 100 && <p className="planner-limit-note">Your planner has reached its 100 personal goal limit.</p>}
          <p className="planner-sync-status" role="status"><span className={saving ? "is-saving" : ""} />{status}</p>
          <p className="planner-time-note">Planned minutes are added to your weekly chart when you mark a task complete.</p>
        </section>

        <section className="planner-streak-card glass-surface">
          <div className="planner-card-heading"><div><p className="eyebrow">Your learning rhythm</p><h2>Keep the streak alive</h2></div><span className="planner-streak-icon"><Flame size={18} /></span></div>
          <div className="planner-streak-number"><strong>{streak}</strong><span>day streak</span></div>
          <p className="planner-streak-copy">{streak ? "You’re showing up for your learning. Keep going at your own pace." : "Your next study activity can start a fresh streak."}</p>
          <div className="planner-week-dots" aria-label="This week's activity">
            {weekDays(workspace.progress, 0, today).map((day) => <span className={`${day.active ? "active" : ""}${day.today ? " today" : ""}`} key={day.date} title={`${day.label}: ${day.active ? "activity recorded" : "no activity yet"}`}><i />{day.label.slice(0, 1)}</span>)}
          </div>
          <p className="planner-best-streak"><Sparkles size={14} />Best streak: <strong>{highestStreak} {highestStreak === 1 ? "day" : "days"}</strong></p>
          <div className="planner-quiz-stat"><span>Practice answers correct</span><strong>{correct} <small>/ {answered}</small></strong></div>
          <p className="planner-streak-footnote">Quiz results and completed study tasks both count toward your active days.</p>
        </section>
      </div>

      <section className="planner-week-card glass-surface">
        <div className="planner-week-heading"><div><p className="eyebrow">Study time</p><h2>Weekly minutes</h2><p>Based on completed tasks and the time you planned for them.</p></div><div className="planner-week-controls"><button type="button" className="planner-week-nav" aria-label="Show last week" disabled={loading || weekOffset === -1} onClick={() => setWeekOffset(-1)}><ChevronLeft size={16} /></button><span>{weekCaption}</span><button type="button" className="planner-week-nav" aria-label="Show this week" disabled={loading || weekOffset === 0} onClick={() => setWeekOffset(0)}><ChevronRight size={16} /></button></div></div>
        <div className="planner-chart" role="img" aria-label={`${weekCaption}: ${displayedWeek.map((day) => `${day.label} ${day.minutes} minutes`).join(", ")}`}>
          <div className="planner-chart-y-labels"><span>{Math.ceil(chartMaximum / 30) * 30}m</span><span>{Math.round(chartMaximum * 2 / 3)}m</span><span>{Math.round(chartMaximum / 3)}m</span><span>0</span></div>
          <div className="planner-chart-main"><div className="planner-chart-grid"><i /><i /><i /><i /></div><div className="planner-chart-bars">{displayedWeek.map((day) => <div className={`planner-chart-day${day.today ? " today" : ""}${day.active ? " active" : ""}`} key={day.date} title={`${day.label}, ${day.minutes} minutes`}><span className="planner-chart-bar" style={{ height: day.minutes ? `${Math.max(5, day.minutes / chartMaximum * 100)}%` : "0%" }} /><small>{day.label.slice(0, 1)}</small></div>)}</div></div>
        </div>
        <div className="planner-week-footer"><span><i />Completed task estimates</span><strong>{formatMinutes(weekTotal)} <small>total</small></strong><span className="planner-week-range">{weekStart?.date} – {weekEnd?.date}</span></div>
      </section>
    </motion.div>
  );
}
