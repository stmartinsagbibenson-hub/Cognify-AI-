import type { FastifyPluginAsync } from "fastify";
import { db } from "../database.js";

interface LearningProgress {
  activeDays: string[];
  dailyTaskMinutes: Record<string, Record<string, number>>;
  quiz: { answered: number; correct: number };
  completedLessons: string[];
}

const emptyProgress: LearningProgress = {
  activeDays: [],
  dailyTaskMinutes: {},
  quiz: { answered: 0, correct: 0 },
  completedLessons: [],
};

function localDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function mondayOf(date: Date): Date {
  const [year, month, day] = localDateKey(date).split("-").map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday;
}

function minutesOnDay(progress: LearningProgress, key: string): number {
  const tasks = progress.dailyTaskMinutes[key];
  if (!tasks || typeof tasks !== "object") return 0;
  return Object.values(tasks).reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0);
}

function week(progress: LearningProgress, offsetWeeks: number) {
  const start = mondayOf(new Date());
  start.setUTCDate(start.getUTCDate() + offsetWeeks * 7);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const dateKey = date.toISOString().slice(0, 10);
    return { date: dateKey, label: new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" }).format(date), minutes: minutesOnDay(progress, dateKey) };
  });
}

function currentStreak(activeDays: string[]): number {
  const days = new Set(activeDays);
  const [year, month, day] = localDateKey(new Date()).split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1, day));
  if (!days.has(anchor.toISOString().slice(0, 10))) anchor.setUTCDate(anchor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(anchor.toISOString().slice(0, 10))) {
    streak += 1;
    anchor.setUTCDate(anchor.getUTCDate() - 1);
  }
  return streak;
}

function normalizeProgress(json: string | undefined): LearningProgress {
  if (!json) return emptyProgress;
  try {
    const value: unknown = JSON.parse(json);
    if (!value || typeof value !== "object" || Array.isArray(value)) return emptyProgress;
    const input = value as Partial<LearningProgress>;
    const quiz = input.quiz && typeof input.quiz === "object" ? input.quiz : { answered: 0, correct: 0 };
    return {
      activeDays: Array.isArray(input.activeDays) ? input.activeDays.filter((day): day is string => typeof day === "string") : [],
      dailyTaskMinutes: input.dailyTaskMinutes && typeof input.dailyTaskMinutes === "object" ? input.dailyTaskMinutes : {},
      quiz: {
        answered: Number.isFinite(quiz.answered) ? Math.max(0, quiz.answered) : 0,
        correct: Number.isFinite(quiz.correct) ? Math.max(0, quiz.correct) : 0,
      },
      completedLessons: Array.isArray(input.completedLessons) ? input.completedLessons.filter((subject): subject is string => typeof subject === "string") : [],
    };
  } catch {
    return emptyProgress;
  }
}

export const overviewRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/overview", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to view your overview." });
    const row = db.prepare("SELECT progress_json AS progressJson FROM study_workspaces WHERE user_id=?")
      .get(user.id) as { progressJson: string } | undefined;
    const progress = normalizeProgress(row?.progressJson);
    const thisWeek = week(progress, 0);
    const lastWeek = week(progress, -1);
    const minutesThisWeek = thisWeek.reduce((sum, day) => sum + day.minutes, 0);
    const answered = progress.quiz.answered;

    return reply.send({
      stored: Boolean(row),
      stats: {
        minutesThisWeek,
        quizAnswered: answered,
        quizCorrect: progress.quiz.correct,
        quizAccuracy: answered ? Math.round((progress.quiz.correct / answered) * 100) : null,
        currentStreak: currentStreak(progress.activeDays),
        completedLessons: progress.completedLessons.length,
      },
      weeks: { thisWeek, lastWeek },
    });
  });
};
