import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { db, getProfile, getUserById } from "../database.js";
import { allowedSubjects, learningLevels } from "../lib/validation.js";

const profileSchema = z.object({
  name: z.string().trim().min(1).max(40),
  level: z.string(),
  subjects: z.array(z.string()).min(1).max(allowedSubjects.size - 1).optional(),
});

export const profileRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/profile", {
    bodyLimit: 65_536,
    config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } },
  }, async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to update your profile." });
    const parsed = profileSchema.safeParse(request.body);
    if (!parsed.success || !learningLevels.has(parsed.data?.level || "")) {
      return reply.code(400).send({ error: "Enter a name up to 40 characters and choose a tutor style." });
    }
    const subjects = parsed.data.subjects === undefined
      ? undefined
      : [...new Set(parsed.data.subjects)];
    if (subjects && (subjects.length < 1 || subjects.length > allowedSubjects.size - 1
      || subjects.some((subject) => !allowedSubjects.has(subject) || subject === "All subjects"))) {
      return reply.code(400).send({ error: "Choose at least one valid subject from the list." });
    }
    const currentSubjects = subjects ?? (() => {
      try {
        const value: unknown = JSON.parse(user.subjectsJson || "[]");
        return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && allowedSubjects.has(item) && item !== "All subjects") : [];
      } catch { return []; }
    })();
    const normalizedSubjects = currentSubjects.length ? currentSubjects : ["Mathematics", "Biology", "Physics", "English"];
    db.prepare("UPDATE users SET name=?,level=?,subjects_json=? WHERE id=?")
      .run(parsed.data.name, parsed.data.level, JSON.stringify(normalizedSubjects), user.id);
    const updated = getUserById(user.id);
    return reply.send({ profile: updated ? getProfile(updated) : null });
  });
};
