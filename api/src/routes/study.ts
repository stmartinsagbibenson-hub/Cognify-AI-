import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { db } from "../database.js";
import { recordSchoolActivity, usageAccessError } from "../lib/usage.js";
import { allowedSubjects } from "../lib/validation.js";

const fixedTaskIds = new Set(["algebra", "cells", "read"]);
const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
});
const taskIdSchema = z.string().max(100).refine((id) => fixedTaskIds.has(id) || /^personal-[a-z0-9_-]{1,80}$/i.test(id));
const customTaskSchema = z.object({
  id: z.string().regex(/^personal-[a-z0-9_-]{1,80}$/i),
  title: z.string().trim().min(1).max(55),
  done: z.boolean(),
  minutes: z.number().int().min(0).max(180).optional(),
}).strict();
const doneSchema = z.union([
  z.array(taskIdSchema).max(103),
  z.object({ date: dateKeySchema, tasks: z.array(taskIdSchema).max(103) }).strict(),
]);
const subjectResultSchema = z.object({
  answered: z.number().int().min(0),
  correct: z.number().int().min(0),
}).strict().refine((result) => result.correct <= result.answered);
const quizSchema = z.object({
  answered: z.number().int().min(0),
  correct: z.number().int().min(0),
  bySubject: z.record(z.string(), subjectResultSchema).default({}),
}).strict().superRefine((quiz, context) => {
  if (quiz.correct > quiz.answered) context.addIssue({ code: "custom", path: ["correct"], message: "Correct answers cannot exceed answers." });
  if (Object.keys(quiz.bySubject).length > allowedSubjects.size || Object.entries(quiz.bySubject).some(([subject]) => !allowedSubjects.has(subject) || subject === "All subjects")) {
    context.addIssue({ code: "custom", path: ["bySubject"], message: "Quiz subjects are invalid." });
  }
});
const progressSchema = z.object({
  activeDays: z.array(dateKeySchema).max(5_000),
  dailyTaskMinutes: z.record(z.string(), z.record(z.string(), z.number().int().min(0).max(1_440))).superRefine((days, context) => {
    if (Object.keys(days).length > 1_000) {
      context.addIssue({ code: "custom", message: "Too many study days." });
      return;
    }
    for (const [date, tasks] of Object.entries(days)) {
      if (!dateKeySchema.safeParse(date).success || Object.keys(tasks).length > 103
        || Object.keys(tasks).some((taskId) => !taskIdSchema.safeParse(taskId).success)) {
        context.addIssue({ code: "custom", path: [date], message: "Study minutes are invalid." });
      }
    }
  }),
  quiz: quizSchema,
  completedLessons: z.array(z.string()).max(allowedSubjects.size),
}).strict().superRefine((progress, context) => {
  if (new Set(progress.activeDays).size !== progress.activeDays.length) context.addIssue({ code: "custom", path: ["activeDays"], message: "Study days must be unique." });
  if (progress.completedLessons.some((subject) => !allowedSubjects.has(subject) || subject === "All subjects")) {
    context.addIssue({ code: "custom", path: ["completedLessons"], message: "Completed subjects are invalid." });
  }
});
const workspaceSchema = z.object({
  ownerId: z.string().min(1).max(100).optional(),
  customTasks: z.array(customTaskSchema).max(100),
  done: doneSchema,
  progress: progressSchema,
}).strict().superRefine((workspace, context) => {
  const ids = new Set<string>();
  workspace.customTasks.forEach((task, index) => {
    if (ids.has(task.id)) context.addIssue({ code: "custom", path: ["customTasks", index, "id"], message: "Study task IDs must be unique." });
    ids.add(task.id);
  });
});
const activitySchema = z.object({ ownerId: z.string().min(1).max(100).optional() }).strict();

type Progress = z.infer<typeof progressSchema>;
type Workspace = z.infer<typeof workspaceSchema>;
interface StoredRow { customTasksJson: string; doneJson: string; progressJson: string; updatedAt: string }

function localDateKey(date: Date): string {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function emptyProgress(): Progress {
  return { activeDays: [], dailyTaskMinutes: {}, quiz: { answered: 0, correct: 0, bySubject: {} }, completedLessons: [] };
}

function parseStoredRow(row: StoredRow): Omit<Workspace, "ownerId"> | null {
  try {
    const parsed = workspaceSchema.safeParse({
      customTasks: JSON.parse(row.customTasksJson),
      done: JSON.parse(row.doneJson),
      progress: JSON.parse(row.progressJson),
    });
    if (!parsed.success) return null;
    return { customTasks: parsed.data.customTasks, done: parsed.data.done, progress: parsed.data.progress };
  } catch {
    return null;
  }
}

function mergeProgress(current: Progress, incoming: Progress): Progress {
  const bySubject = { ...current.quiz.bySubject };
  for (const [subject, result] of Object.entries(incoming.quiz.bySubject)) {
    const saved = bySubject[subject];
    bySubject[subject] = saved
      ? { answered: Math.max(saved.answered, result.answered), correct: Math.max(saved.correct, result.correct) }
      : result;
  }
  for (const result of Object.values(bySubject)) result.correct = Math.min(result.correct, result.answered);

  const dailyTaskMinutes = { ...current.dailyTaskMinutes };
  for (const [date, values] of Object.entries(incoming.dailyTaskMinutes)) dailyTaskMinutes[date] = values;
  return {
    activeDays: [...new Set([...current.activeDays, ...incoming.activeDays])].sort(),
    dailyTaskMinutes,
    quiz: {
      answered: Math.max(current.quiz.answered, incoming.quiz.answered),
      correct: Math.min(Math.max(current.quiz.correct, incoming.quiz.correct), Math.max(current.quiz.answered, incoming.quiz.answered)),
      bySubject,
    },
    completedLessons: [...new Set([...current.completedLessons, ...incoming.completedLessons])],
  };
}

function taskIdsForToday(done: Workspace["done"], today: string): string[] {
  if (Array.isArray(done)) return [...new Set(done)];
  return done.date === today ? [...new Set(done.tasks)] : [];
}

export const studyRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/study/workspace", async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to open your study data." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);

    const row = db.prepare("SELECT custom_tasks_json AS customTasksJson,done_json AS doneJson,progress_json AS progressJson,updated_at AS updatedAt FROM study_workspaces WHERE user_id=?")
      .get(account.id) as StoredRow | undefined;
    if (!row) {
      return reply.send({ stored: false, ownerId: account.id, customTasks: [], done: { date: localDateKey(new Date()), tasks: [] }, progress: emptyProgress(), updatedAt: null });
    }
    const workspace = parseStoredRow(row);
    if (!workspace) {
      request.log.error({ userId: account.id }, "Saved study workspace failed validation");
      return reply.code(500).send({ error: "Your saved study data needs support before it can be edited." });
    }
    return reply.send({ stored: true, ownerId: account.id, ...workspace, updatedAt: row.updatedAt });
  });

  app.put("/api/study/workspace", { bodyLimit: 1_000_000, config: { rateLimit: { max: 60, timeWindow: 60_000 } } }, async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to save your study data." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    const parsed = workspaceSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "The study data is invalid or exceeds supported limits." });
    if (parsed.data.ownerId && parsed.data.ownerId !== account.id) return reply.code(403).send({ error: "This study data belongs to a different account." });

    db.exec("BEGIN IMMEDIATE");
    try {
      const stored = db.prepare("SELECT custom_tasks_json AS customTasksJson,done_json AS doneJson,progress_json AS progressJson,updated_at AS updatedAt FROM study_workspaces WHERE user_id=?")
        .get(account.id) as StoredRow | undefined;
      let progress = parsed.data.progress;
      if (stored) {
        const current = parseStoredRow(stored);
        if (!current) {
          db.exec("ROLLBACK");
          return reply.code(500).send({ error: "Your saved study data needs support before it can be edited." });
        }
        progress = mergeProgress(current.progress, progress);
      }
      const mergedProgress = progressSchema.safeParse(progress);
      if (!mergedProgress.success) {
        db.exec("ROLLBACK");
        return reply.code(409).send({ error: "Your study history has reached its supported size. The saved planner was left unchanged." });
      }
      const customTasks = parsed.data.customTasks;
      const done = parsed.data.done;
      const updatedAt = new Date().toISOString();
      db.prepare(`INSERT INTO study_workspaces(user_id,custom_tasks_json,done_json,progress_json,updated_at) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET custom_tasks_json=excluded.custom_tasks_json,done_json=excluded.done_json,progress_json=excluded.progress_json,updated_at=excluded.updated_at`)
        .run(account.id, JSON.stringify(customTasks), JSON.stringify(done), JSON.stringify(mergedProgress.data), updatedAt);
      db.exec("COMMIT");
      recordSchoolActivity(account.id, "study-progress-updated", {
        activeDayCount: mergedProgress.data.activeDays.length,
        quizAnswered: mergedProgress.data.quiz.answered,
        quizCorrect: mergedProgress.data.quiz.correct,
        completedLessons: mergedProgress.data.completedLessons.length,
      });
      return reply.send({ saved: true, ownerId: account.id, updatedAt, customTaskCount: customTasks.length, completedToday: taskIdsForToday(done, localDateKey(new Date())).length });
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  });

  app.post("/api/study/activity", { config: { rateLimit: { max: 120, timeWindow: 60_000 } } }, async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to record study activity." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    const parsed = activitySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "The study activity request is invalid." });
    if (parsed.data.ownerId && parsed.data.ownerId !== account.id) return reply.code(403).send({ error: "This study activity belongs to a different account." });

    const today = localDateKey(new Date());
    db.exec("BEGIN IMMEDIATE");
    try {
      const stored = db.prepare("SELECT custom_tasks_json AS customTasksJson,done_json AS doneJson,progress_json AS progressJson,updated_at AS updatedAt FROM study_workspaces WHERE user_id=?")
        .get(account.id) as StoredRow | undefined;
      const current = stored ? parseStoredRow(stored) : {
        customTasks: [], done: { date: today, tasks: [] }, progress: emptyProgress(),
      };
      if (!current) {
        db.exec("ROLLBACK");
        return reply.code(500).send({ error: "Your saved study data needs support before it can be updated." });
      }
      if (current.progress.activeDays.includes(today)) {
        db.exec("COMMIT");
        return reply.send({ recorded: false, activeDay: today });
      }
      const progress = progressSchema.safeParse({
        ...current.progress,
        activeDays: [...current.progress.activeDays, today],
      });
      if (!progress.success) {
        db.exec("ROLLBACK");
        return reply.code(409).send({ error: "Your study history has reached its supported size." });
      }
      const updatedAt = new Date().toISOString();
      db.prepare(`INSERT INTO study_workspaces(user_id,custom_tasks_json,done_json,progress_json,updated_at) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET progress_json=excluded.progress_json,updated_at=excluded.updated_at`)
        .run(account.id, JSON.stringify(current.customTasks), JSON.stringify(current.done), JSON.stringify(progress.data), updatedAt);
      db.exec("COMMIT");
      recordSchoolActivity(account.id, "study-activity-recorded", { day: today });
      return reply.send({ recorded: true, activeDay: today });
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  });
};
