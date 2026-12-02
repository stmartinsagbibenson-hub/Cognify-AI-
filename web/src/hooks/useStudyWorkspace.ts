import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { subjectOptions } from "../data/subjects";

const fixedTaskIds = new Set(["algebra", "cells", "read"]);
const taskIdPattern = /^personal-[a-z0-9_-]{1,80}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export interface CustomStudyTask {
  id: string;
  title: string;
  done: boolean;
  minutes?: number;
}
export interface StudyProgress {
  activeDays: string[];
  dailyTaskMinutes: Record<string, Record<string, number>>;
  quiz: { answered: number; correct: number; bySubject: Record<string, { answered: number; correct: number }> };
  completedLessons: string[];
}
export type StudyDone = string[] | { date: string; tasks: string[] };
export interface StudyWorkspace {
  customTasks: CustomStudyTask[];
  done: StudyDone;
  progress: StudyProgress;
}
interface WorkspaceResponse extends StudyWorkspace {
  stored: boolean;
  ownerId: string;
  updatedAt: string | null;
}

const emptyProgress = (): StudyProgress => ({
  activeDays: [],
  dailyTaskMinutes: {},
  quiz: { answered: 0, correct: 0, bySubject: {} },
  completedLessons: [],
});

export function lagosDateKey(date = new Date()): string {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function emptyStudyWorkspace(): StudyWorkspace {
  return { customTasks: [], done: { date: lagosDateKey(), tasks: [] }, progress: emptyProgress() };
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function isTaskId(value: unknown): value is string {
  return typeof value === "string" && (fixedTaskIds.has(value) || taskIdPattern.test(value));
}

function numeric(value: unknown, fallback = 0, max = Number.MAX_SAFE_INTEGER): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(Number(value)))) : fallback;
}

export function normalizeStudyWorkspace(value: unknown): StudyWorkspace {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const customTasks: CustomStudyTask[] = [];
  const seenTaskIds = new Set<string>();
  if (Array.isArray(raw.customTasks)) {
    for (const item of raw.customTasks.slice(0, 100)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const task = item as Record<string, unknown>;
      const id = typeof task.id === "string" ? task.id : "";
      const title = typeof task.title === "string" ? task.title.trim().slice(0, 55) : "";
      if (!taskIdPattern.test(id) || seenTaskIds.has(id) || !title) continue;
      seenTaskIds.add(id);
      customTasks.push({
        id,
        title,
        done: task.done === true,
        ...(Number.isInteger(task.minutes) && Number(task.minutes) >= 0 && Number(task.minutes) <= 180 ? { minutes: Number(task.minutes) } : {}),
      });
    }
  }

  let done: StudyDone = { date: lagosDateKey(), tasks: [] };
  if (Array.isArray(raw.done)) {
    done = [...new Set(raw.done.filter(isTaskId))].slice(0, 103);
  } else if (raw.done && typeof raw.done === "object") {
    const saved = raw.done as Record<string, unknown>;
    if (isDateKey(saved.date) && Array.isArray(saved.tasks)) {
      done = { date: saved.date, tasks: [...new Set(saved.tasks.filter(isTaskId))].slice(0, 103) };
    }
  }

  const rawProgress = raw.progress && typeof raw.progress === "object" && !Array.isArray(raw.progress)
    ? raw.progress as Record<string, unknown> : {};
  const activeDays = Array.isArray(rawProgress.activeDays)
    ? [...new Set(rawProgress.activeDays.filter(isDateKey))].slice(-5_000) : [];
  const dailyTaskMinutes: StudyProgress["dailyTaskMinutes"] = {};
  if (rawProgress.dailyTaskMinutes && typeof rawProgress.dailyTaskMinutes === "object" && !Array.isArray(rawProgress.dailyTaskMinutes)) {
    for (const [date, minutesValue] of Object.entries(rawProgress.dailyTaskMinutes as Record<string, unknown>).slice(-1_000)) {
      if (!isDateKey(date) || !minutesValue || typeof minutesValue !== "object" || Array.isArray(minutesValue)) continue;
      const tasks: Record<string, number> = {};
      for (const [taskId, minutes] of Object.entries(minutesValue as Record<string, unknown>).slice(0, 103)) {
        if (isTaskId(taskId) && Number.isInteger(minutes) && Number(minutes) >= 0 && Number(minutes) <= 1_440) tasks[taskId] = Number(minutes);
      }
      dailyTaskMinutes[date] = tasks;
    }
  }

  const rawQuiz = rawProgress.quiz && typeof rawProgress.quiz === "object" && !Array.isArray(rawProgress.quiz)
    ? rawProgress.quiz as Record<string, unknown> : {};
  const answered = numeric(rawQuiz.answered);
  const correct = Math.min(answered, numeric(rawQuiz.correct));
  const bySubject: StudyProgress["quiz"]["bySubject"] = {};
  if (rawQuiz.bySubject && typeof rawQuiz.bySubject === "object" && !Array.isArray(rawQuiz.bySubject)) {
    for (const [subject, resultValue] of Object.entries(rawQuiz.bySubject as Record<string, unknown>)) {
      if (!subjectOptions.includes(subject as typeof subjectOptions[number]) || !resultValue || typeof resultValue !== "object" || Array.isArray(resultValue)) continue;
      const result = resultValue as Record<string, unknown>;
      const subjectAnswered = numeric(result.answered);
      bySubject[subject] = { answered: subjectAnswered, correct: Math.min(subjectAnswered, numeric(result.correct)) };
    }
  }
  const completedLessons = Array.isArray(rawProgress.completedLessons)
    ? [...new Set(rawProgress.completedLessons.filter((subject): subject is string => typeof subject === "string"
      && subjectOptions.includes(subject as typeof subjectOptions[number])))].slice(0, subjectOptions.length)
    : [];

  return {
    customTasks,
    done,
    progress: {
      activeDays,
      dailyTaskMinutes,
      quiz: { answered, correct, bySubject },
      completedLessons,
    },
  };
}

function accountKeys(userId: string) {
  const prefix = `cognify-account-${userId}-`;
  return { tasks: prefix + "cognify-plan", done: prefix + "cognify-plan-done", progress: prefix + "cognify-progress", pending: prefix + "cognify-study-pending" };
}

interface LocalWorkspace { workspace: StudyWorkspace; pending: boolean }

function isLocalWorkspaceShapeValid(customTasks: unknown, done: unknown, progress: unknown): boolean {
  if (!Array.isArray(customTasks) || customTasks.length > 100 || customTasks.some((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return true;
    const task = value as Record<string, unknown>;
    return typeof task.id !== "string" || !taskIdPattern.test(task.id)
      || typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 55
      || typeof task.done !== "boolean"
      || (task.minutes !== undefined && (!Number.isInteger(task.minutes) || Number(task.minutes) < 0 || Number(task.minutes) > 180));
  })) return false;
  if (Array.isArray(done)) {
    if (done.length > 103 || done.some((id) => !isTaskId(id))) return false;
  } else if (!done || typeof done !== "object" || Array.isArray(done)
    || !isDateKey((done as Record<string, unknown>).date)
    || !Array.isArray((done as Record<string, unknown>).tasks)
    || ((done as Record<string, unknown>).tasks as unknown[]).length > 103
    || ((done as Record<string, unknown>).tasks as unknown[]).some((id) => !isTaskId(id))) return false;

  if (!progress || typeof progress !== "object" || Array.isArray(progress)) return false;
  const state = progress as Record<string, unknown>;
  if (state.activeDays !== undefined && (!Array.isArray(state.activeDays) || state.activeDays.length > 5_000 || state.activeDays.some((day) => !isDateKey(day)))) return false;
  const dayValue = state.dailyTaskMinutes === undefined ? {} : state.dailyTaskMinutes;
  if (!dayValue || typeof dayValue !== "object" || Array.isArray(dayValue)) return false;
  const days = dayValue as Record<string, unknown>;
  if (Object.keys(days).length > 1_000 || Object.entries(days).some(([date, values]) => {
    if (!isDateKey(date) || !values || typeof values !== "object" || Array.isArray(values)) return true;
    const tasks = values as Record<string, unknown>;
    return Object.keys(tasks).length > 103 || Object.entries(tasks).some(([id, minutes]) => !isTaskId(id)
      || !Number.isInteger(minutes) || Number(minutes) < 0 || Number(minutes) > 1_440);
  })) return false;
  const quizValue = state.quiz === undefined ? { answered: 0, correct: 0, bySubject: {} } : state.quiz;
  if (!quizValue || typeof quizValue !== "object" || Array.isArray(quizValue)) return false;
  const quiz = quizValue as Record<string, unknown>;
  const answered = quiz.answered === undefined ? 0 : quiz.answered;
  const correct = quiz.correct === undefined ? 0 : quiz.correct;
  if (!Number.isInteger(answered) || Number(answered) < 0 || !Number.isInteger(correct)
    || Number(correct) < 0 || Number(correct) > Number(answered)) return false;
  if (quiz.bySubject !== undefined) {
    if (!quiz.bySubject || typeof quiz.bySubject !== "object" || Array.isArray(quiz.bySubject)) return false;
    if (Object.entries(quiz.bySubject as Record<string, unknown>).some(([subject, value]) => {
      if (!subjectOptions.includes(subject as typeof subjectOptions[number]) || !value || typeof value !== "object" || Array.isArray(value)) return true;
      const result = value as Record<string, unknown>;
      return !Number.isInteger(result.answered) || Number(result.answered) < 0 || !Number.isInteger(result.correct)
        || Number(result.correct) < 0 || Number(result.correct) > Number(result.answered);
    })) return false;
  }
  if (state.completedLessons !== undefined && (!Array.isArray(state.completedLessons) || state.completedLessons.length > subjectOptions.length
    || state.completedLessons.some((subject) => typeof subject !== "string" || !subjectOptions.includes(subject as typeof subjectOptions[number])))) return false;
  return true;
}

function readLocalWorkspace(userId: string): LocalWorkspace | null {
  try {
    const keys = accountKeys(userId);
    let taskValue = localStorage.getItem(keys.tasks);
    let doneValue = localStorage.getItem(keys.done);
    let progressValue = localStorage.getItem(keys.progress);
    let pending = localStorage.getItem(keys.pending) === "true";
    const hasAccountCache = taskValue !== null || doneValue !== null || progressValue !== null;

    // The old app only claimed unscoped browser data after matching the signed-in profile ID.
    if (!hasAccountCache && localStorage.getItem("cognify-legacy-data-owner") === userId) {
      taskValue = localStorage.getItem("cognify-plan");
      doneValue = localStorage.getItem("cognify-plan-done");
      progressValue = localStorage.getItem("cognify-progress");
      if (taskValue !== null || doneValue !== null || progressValue !== null) {
        if (taskValue !== null) localStorage.setItem(keys.tasks, taskValue);
        if (doneValue !== null) localStorage.setItem(keys.done, doneValue);
        if (progressValue !== null) localStorage.setItem(keys.progress, progressValue);
        localStorage.setItem(keys.pending, "true");
        pending = true;
      }
    }
    if (taskValue === null && doneValue === null && progressValue === null) return null;
    const customTasks = taskValue === null ? [] : JSON.parse(taskValue);
    const done = doneValue === null ? { date: lagosDateKey(), tasks: [] } : JSON.parse(doneValue);
    const progress = progressValue === null ? emptyProgress() : JSON.parse(progressValue);
    if (!isLocalWorkspaceShapeValid(customTasks, done, progress)) return null;
    const workspace = normalizeStudyWorkspace({
      customTasks,
      done,
      progress,
    });
    return { workspace, pending };
  } catch {
    return null;
  }
}

function writeLocalWorkspace(userId: string, workspace: StudyWorkspace, pending: boolean): void {
  try {
    const keys = accountKeys(userId);
    localStorage.setItem(keys.tasks, JSON.stringify(workspace.customTasks));
    localStorage.setItem(keys.done, JSON.stringify(workspace.done));
    localStorage.setItem(keys.progress, JSON.stringify(workspace.progress));
    localStorage.setItem(keys.pending, pending ? "true" : "false");
  } catch { /* Account sync remains available if browser storage is full or disabled. */ }
}

export function useStudyWorkspace(userId: string | undefined) {
  const [workspace, setWorkspace] = useState<StudyWorkspace>(emptyStudyWorkspace);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("Loading your planner and progress…");
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const workspaceRef = useRef(workspace);
  const userIdRef = useRef(userId);
  const revisionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  workspaceRef.current = workspace;
  userIdRef.current = userId;

  const syncLatestRef = useRef<() => Promise<void>>(async () => undefined);
  syncLatestRef.current = async () => {
    const activeUserId = userIdRef.current;
    if (!activeUserId) return;
    if (inFlightRef.current) { queuedRef.current = true; return; }
    inFlightRef.current = true;
    const revision = revisionRef.current;
    const snapshot = workspaceRef.current;
    setSaving(true);
    setStatus("Saving your planner and progress to your account…");
    try {
      await apiRequest("/api/study/workspace", {
        method: "PUT",
        body: JSON.stringify({ ...snapshot, ownerId: activeUserId }),
      });
      if (userIdRef.current !== activeUserId) return;
      if (revisionRef.current === revision) {
        writeLocalWorkspace(activeUserId, snapshot, false);
        setStatus("Planner and progress synced to your account.");
        setLoadError("");
      } else queuedRef.current = true;
    } catch (error) {
      if (userIdRef.current === activeUserId && revisionRef.current === revision) {
        setStatus("Saved in this browser. Account sync will retry when you reopen the planner or reconnect.");
        setLoadError(error instanceof Error ? error.message : "Your planner could not sync right now.");
      } else queuedRef.current = true;
    } finally {
      inFlightRef.current = false;
      if (userIdRef.current === activeUserId) setSaving(false);
      if (userIdRef.current === activeUserId && (queuedRef.current || revisionRef.current !== revision)) {
        queuedRef.current = false;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => { void syncLatestRef.current(); }, 100);
      }
    }
  };

  const scheduleSync = useCallback((delay: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void syncLatestRef.current(); }, delay);
  }, []);

  useEffect(() => {
    let active = true;
    const initialWorkspace = emptyStudyWorkspace();
    workspaceRef.current = initialWorkspace;
    setWorkspace(initialWorkspace);
    setLoading(true);
    setLoadError("");
    setStatus("Loading your planner and progress…");
    setSaving(false);
    inFlightRef.current = false;
    queuedRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    const cached = userId ? readLocalWorkspace(userId) : null;

    const accept = (next: StudyWorkspace) => {
      workspaceRef.current = next;
      setWorkspace(next);
    };

    const syncCached = async (id: string, snapshot: StudyWorkspace) => {
      try {
        await apiRequest("/api/study/workspace", { method: "PUT", body: JSON.stringify({ ...snapshot, ownerId: id }) });
        if (!active || userIdRef.current !== id) return;
        writeLocalWorkspace(id, snapshot, false);
        setStatus("Planner and progress synced to your account.");
        setSaving(false);
      } catch (error) {
        if (active && userIdRef.current === id) {
          setStatus("Saved in this browser. Account sync will retry when you reopen the planner or reconnect.");
          setLoadError(error instanceof Error ? error.message : "Your planner could not sync right now.");
          setSaving(false);
        }
      }
    };

    if (!userId) {
      const empty = emptyStudyWorkspace();
      accept(empty);
      setStatus("Sign in to sync your planner and progress.");
      setLoading(false);
      return () => { active = false; };
    }

    apiRequest<WorkspaceResponse>("/api/study/workspace").then((result) => {
      if (!active) return;
      if (result.ownerId !== userId) throw new Error("Your account changed while the planner was loading. Please reload it.");
      const remote = normalizeStudyWorkspace(result);
      const preferCache = Boolean(cached && (cached.pending || !result.stored));
      const next = preferCache ? cached!.workspace : remote;
      accept(next);
      writeLocalWorkspace(userId, next, preferCache);
      setStatus(preferCache ? "Syncing your browser-saved planner to your account…" : "Planner and progress synced to your account.");
      setLoading(false);
      if (preferCache) {
        setSaving(true);
        void syncCached(userId, next);
      }
    }).catch((error) => {
      if (!active) return;
      const next = cached?.workspace || emptyStudyWorkspace();
      accept(next);
      setStatus(cached ? "Showing your browser-saved planner." : "Planner is ready to use on this device.");
      setLoadError(error instanceof Error ? error.message : "Your account study data could not be loaded.");
      setLoading(false);
    });

    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [userId, loadAttempt]);

  const saveWorkspace = useCallback((nextValue: StudyWorkspace) => {
    const next = normalizeStudyWorkspace(nextValue);
    workspaceRef.current = next;
    setWorkspace(next);
    setLoadError("");
    const activeUserId = userIdRef.current;
    if (!activeUserId) {
      setStatus("Saved on this device. Sign in to sync across devices.");
      return;
    }
    revisionRef.current += 1;
    writeLocalWorkspace(activeUserId, next, true);
    setStatus("Saved here. Syncing your account copy…");
    scheduleSync(450);
  }, [scheduleSync]);

  const retry = useCallback(() => setLoadAttempt((attempt) => attempt + 1), []);
  return { workspace, loading, saving, status, loadError, saveWorkspace, retry };
}
