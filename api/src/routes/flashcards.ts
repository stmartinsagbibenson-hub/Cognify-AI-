import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { db } from "../database.js";
import { usageAccessError, finishUsage, releaseUsage, reserveUsage } from "../lib/usage.js";
import { allowedSubjects } from "../lib/validation.js";
import { AiServiceError, generateFlashcardText, isAiConfigured } from "../services/ai.js";

const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
});
const cardSchema = z.object({
  id: z.string().min(1).max(100),
  subject: z.string().refine((value) => allowedSubjects.has(value) && value !== "All subjects"),
  front: z.string().trim().min(1).max(240),
  back: z.string().trim().min(1).max(700),
  createdAt: z.number().finite().nonnegative(),
  dueDate: dateKeySchema,
  intervalDays: z.number().int().min(0).max(30),
  reviewCount: z.number().int().min(0).max(1_000_000),
}).strict();
const deckSchema = z.array(cardSchema).max(500).superRefine((cards, context) => {
  const ids = new Set<string>();
  cards.forEach((card, index) => {
    if (ids.has(card.id)) {
      context.addIssue({ code: "custom", path: [index, "id"], message: "Flashcard IDs must be unique." });
    }
    ids.add(card.id);
  });
});
const saveSchema = z.object({ cards: deckSchema }).strict();
const subjectSchema = z.string().refine((value) => allowedSubjects.has(value) && value !== "All subjects");
const generateSchema = z.object({
  subject: subjectSchema,
  topic: z.string().trim().min(1).max(120),
  count: z.union([z.literal(3), z.literal(5), z.literal(8)]),
}).strict();
const cardSetSchema = z.object({
  cards: z.array(z.object({
    front: z.string().trim().min(1).max(240),
    back: z.string().trim().min(1).max(700),
  }).strict()).superRefine((cards, context) => {
    const fronts = new Set<string>();
    cards.forEach((card, index) => {
      const normalizedFront = card.front.toLocaleLowerCase();
      if (fronts.has(normalizedFront)) {
        context.addIssue({ code: "custom", path: [index, "front"], message: "Flashcard prompts must be distinct." });
      }
      fronts.add(normalizedFront);
    });
  }),
}).strict();

const generationRateLimit = { max: 4, timeWindow: 60_000 };

export const flashcardRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/flashcards", async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to open your flashcard deck." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);

    const row = db.prepare("SELECT cards_json AS cardsJson,updated_at AS updatedAt FROM flashcard_decks WHERE user_id=?")
      .get(account.id) as { cardsJson: string; updatedAt: string } | undefined;
    if (!row) return reply.send({ stored: false, cards: [], updatedAt: null });
    let stored: unknown;
    try { stored = JSON.parse(row.cardsJson); }
    catch {
      request.log.error({ userId: account.id }, "Saved flashcard JSON is invalid");
      return reply.code(500).send({ error: "Your saved flashcard deck could not be read. Please contact support." });
    }
    const parsed = deckSchema.safeParse(stored);
    if (!parsed.success) {
      request.log.error({ userId: account.id }, "Saved flashcard deck failed validation");
      return reply.code(500).send({ error: "Your saved flashcard deck needs support before it can be edited." });
    }
    return reply.send({ stored: true, cards: parsed.data, updatedAt: row.updatedAt });
  });

  app.put("/api/flashcards", async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to save your flashcard deck." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    const parsed = saveSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "The flashcard deck is invalid or exceeds 500 cards." });

    const updatedAt = new Date().toISOString();
    db.prepare(`INSERT INTO flashcard_decks(user_id,cards_json,updated_at) VALUES(?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET cards_json=excluded.cards_json,updated_at=excluded.updated_at`)
      .run(account.id, JSON.stringify(parsed.data.cards), updatedAt);
    return reply.send({ saved: true, cardCount: parsed.data.cards.length, updatedAt });
  });

  app.post("/api/flashcards/generate", { config: { rateLimit: generationRateLimit } }, async (request, reply) => {
    const account = request.authUser;
    if (!account) return reply.code(401).send({ error: "Sign in to generate AI flashcards." });
    const accessError = usageAccessError(account.id);
    if (accessError) return reply.code(accessError.status).send(accessError);
    if (!isAiConfigured()) {
      return reply.code(503).send({ code: "ai_not_configured", error: "The AI flashcard generator is not configured yet." });
    }
    const parsed = generateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose a subject, enter a topic up to 120 characters, and select 3, 5, or 8 cards." });

    const reservation = reserveUsage(account.id, "ai-flashcards");
    if ("error" in reservation) return reply.code(reservation.error.status).send(reservation.error);
    try {
      const text = await generateFlashcardText({ ...parsed.data, level: account.level });
      let value: unknown;
      try { value = JSON.parse(text); }
      catch {
        releaseUsage(reservation.id, account.id, reservation.charged);
        return reply.code(502).send({ error: "Groq returned flashcards in an unexpected format. Please try again." });
      }
      const validated = cardSetSchema.safeParse(value);
      if (!validated.success || validated.data.cards.length !== parsed.data.count) {
        releaseUsage(reservation.id, account.id, reservation.charged);
        return reply.code(502).send({ error: "Groq returned an incomplete flashcard set. Please try again." });
      }
      return reply.send({ cards: validated.data.cards, billing: finishUsage(reservation.id, account.id) });
    } catch (error) {
      releaseUsage(reservation.id, account.id, reservation.charged);
      if (error instanceof AiServiceError) {
        request.log.warn({ statusCode: error.status, providerCode: error.code }, "AI flashcard generation failed");
        return reply.code(error.status).send({ error: error.message, ...(error.code ? { code: error.code } : {}) });
      }
      request.log.error({ errorName: error instanceof Error ? error.name : "Error" }, "AI flashcard generation failed");
      return reply.code(502).send({ error: "Flashcards could not be generated. Please try again." });
    }
  });
};
