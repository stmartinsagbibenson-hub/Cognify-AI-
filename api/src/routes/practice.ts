import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { db } from "../database.js";
import { allowedSubjects } from "../lib/validation.js";
import { finishUsage, releaseUsage, reserveUsage, usageAccessError } from "../lib/usage.js";
import { AiServiceError, generatePracticeQuestionText, isAiConfigured } from "../services/ai.js";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(10).optional(),
  category: z.string().max(60).optional(),
});
const questionSchema = z.object({
  question: z.string().trim().min(1).max(1_200),
  options: z.array(z.string().trim().min(1).max(500)).length(4),
  answer: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(1).max(1_800),
});
const questionSetSchema = z.object({ questions: z.array(questionSchema) });
const scoreSchema = z.object({
  subject: z.string().refine((value) => allowedSubjects.has(value)),
  correct: z.boolean(),
});

interface ProgressState {
  activeDays: string[];
  dailyTaskMinutes: Record<string, unknown>;
  quiz: { answered: number; correct: number; bySubject: Record<string, { answered: number; correct: number }> };
  completedLessons: string[];
}

function localDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return String(values.year) + "-" + String(values.month) + "-" + String(values.day);
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function normalizeProgress(json: string | undefined): ProgressState {
  let parsed: Record<string, unknown> = {};
  try { parsed = objectValue(JSON.parse(json || "{}")); } catch { /* Ignore malformed legacy progress. */ }
  const quiz = objectValue(parsed.quiz);
  const rawBySubject = objectValue(quiz.bySubject);
  const bySubject: ProgressState["quiz"]["bySubject"] = {};
  for (const [subject, entry] of Object.entries(rawBySubject)) {
    if (!allowedSubjects.has(subject) || subject === "All subjects") continue;
    const value = objectValue(entry);
    bySubject[subject] = {
      answered: Number.isFinite(value.answered) ? Math.max(0, Number(value.answered)) : 0,
      correct: Number.isFinite(value.correct) ? Math.max(0, Number(value.correct)) : 0,
    };
  }
  return {
    activeDays: Array.isArray(parsed.activeDays) ? parsed.activeDays.filter((day): day is string => typeof day === "string") : [],
    dailyTaskMinutes: objectValue(parsed.dailyTaskMinutes),
    quiz: {
      answered: Number.isFinite(quiz.answered) ? Math.max(0, Number(quiz.answered)) : 0,
      correct: Number.isFinite(quiz.correct) ? Math.max(0, Number(quiz.correct)) : 0,
      bySubject,
    },
    completedLessons: Array.isArray(parsed.completedLessons)
      ? parsed.completedLessons.filter((item): item is string => typeof item === "string")
      : [],
  };
}

function accountSubjects(subjectsJson: string): string {
  try {
    const value: unknown = JSON.parse(subjectsJson || "[]");
    if (!Array.isArray(value)) return "your chosen subjects";
    const subjects = [...new Set(value.filter((subject): subject is string => typeof subject === "string"
      && allowedSubjects.has(subject) && subject !== "All subjects"))];
    return subjects.length ? subjects.join(", ") : "your chosen subjects";
  } catch { return "your chosen subjects"; }
}

export const practiceRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/quiz/questions", async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to open practice questions." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    if (!isAiConfigured()) {
      return reply.code(503).send({ code: "ai_not_configured", error: "The AI question generator is not configured yet." });
    }
    const parsedQuery = querySchema.safeParse(request.query);
    if (!parsedQuery.success) return reply.code(400).send({ error: "Choose between 1 and 10 practice questions." });
    const limit = parsedQuery.data.limit ?? 5;
    const requestedSubject = parsedQuery.data.category;
    const subject = requestedSubject && requestedSubject !== "All subjects" && allowedSubjects.has(requestedSubject)
      ? requestedSubject
      : accountSubjects(account.subjectsJson);

    const reservation = reserveUsage(account.id, "ai-practice");
    if ("error" in reservation) return reply.code(reservation.error.status).send(reservation.error);
    try {
      const text = await generatePracticeQuestionText({ subject, level: account.level, limit });
      let value: unknown;
      try { value = JSON.parse(text); }
      catch {
        releaseUsage(reservation.id, account.id, reservation.charged);
        return reply.code(502).send({ error: "Groq returned questions in an unexpected format. Please try again." });
      }
      const questionSet = questionSetSchema.safeParse(value);
      if (!questionSet.success || questionSet.data.questions.length !== limit) {
        releaseUsage(reservation.id, account.id, reservation.charged);
        return reply.code(502).send({ error: "Groq returned an incomplete practice set. Please try again." });
      }
      return reply.send({ questions: questionSet.data.questions, billing: finishUsage(reservation.id, account.id) });
    } catch (error) {
      releaseUsage(reservation.id, account.id, reservation.charged);
      if (error instanceof AiServiceError) {
        request.log.warn({ statusCode: error.status, providerCode: error.code }, "Practice question generation failed");
        return reply.code(error.status).send({ error: error.message, ...(error.code ? { code: error.code } : {}) });
      }
      request.log.error({ errorName: error instanceof Error ? error.name : "Error" }, "Practice question generation failed");
      return reply.code(502).send({ error: "Practice questions could not be generated. Please try again." });
    }
  });

  app.post("/api/quiz/score", async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to save quiz progress." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    const parsed = scoreSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose a valid subject and answer result." });

    const now = new Date();
    const day = localDateKey(now);
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db.prepare("SELECT progress_json AS progressJson FROM study_workspaces WHERE user_id=?")
        .get(account.id) as { progressJson: string } | undefined;
      const progress = normalizeProgress(row?.progressJson);
      progress.quiz.answered += 1;
      if (parsed.data.correct) progress.quiz.correct += 1;
      if (parsed.data.subject !== "All subjects") {
        const bySubject = progress.quiz.bySubject[parsed.data.subject] || { answered: 0, correct: 0 };
        bySubject.answered += 1;
        if (parsed.data.correct) bySubject.correct += 1;
        progress.quiz.bySubject[parsed.data.subject] = bySubject;
      }
      if (!progress.activeDays.includes(day)) progress.activeDays.push(day);
      const updatedAt = now.toISOString();
      db.prepare("INSERT INTO study_workspaces(user_id,custom_tasks_json,done_json,progress_json,updated_at) VALUES(?,'[]','[]',?,?) ON CONFLICT(user_id) DO UPDATE SET progress_json=excluded.progress_json,updated_at=excluded.updated_at")
        .run(account.id, JSON.stringify(progress), updatedAt);
      db.exec("COMMIT");
      return reply.send({ stored: true, quiz: progress.quiz });
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  });
};
