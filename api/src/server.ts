import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { config } from "./config.js";
import { db } from "./database.js";
import { installAuth } from "./plugins/auth.js";
import { installCsrfProtection } from "./plugins/csrf.js";
import { appleAuthRoutes } from "./routes/auth-apple.js";
import { authRoutes } from "./routes/auth.js";
import { googleAuthRoutes } from "./routes/auth-google.js";
import { overviewRoutes } from "./routes/overview.js";
import { practiceRoutes } from "./routes/practice.js";
import { flashcardRoutes } from "./routes/flashcards.js";
import { phoneAuthRoutes } from "./routes/auth-phone.js";
import { profileRoutes } from "./routes/profile.js";
import { studyRoutes } from "./routes/study.js";
import { tutorRoutes } from "./routes/tutor.js";
import { billingRoutes } from "./routes/billing.js";
import { paystackWebhookRoutes } from "./routes/webhooks.js";
import { schoolRoutes } from "./routes/schools.js";
import { adminRoutes } from "./routes/admin.js";

/** Builds and configures the API without binding a port. */
export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: true,
    trustProxy: config.trustProxy,
    bodyLimit: 65_536,
  });

  app.register(cookie);
  app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });
  app.register(cors, {
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    origin(origin, callback) {
      const allowed = new Set([
        config.publicAppOrigin,
        "http://localhost:5173",
        "http://127.0.0.1:5173",
      ]);
      if (!origin || allowed.has(origin)) callback(null, true);
      else callback(null, false);
    },
  });
  app.register(rateLimit);

  // Apple uses response_mode=form_post. This parser is limited by Fastify's bodyLimit.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => {
    done(null, new URLSearchParams(body.toString()));
  });

  installCsrfProtection(app);
  installAuth(app);

  app.setErrorHandler((error, request, reply) => {
    const errorName = error instanceof Error ? error.name : "Error";
    const errorMessage = error instanceof Error ? error.message : "Request failed.";
    const statusCode = typeof error === "object" && error && "statusCode" in error ? error.statusCode : undefined;
    const status = typeof statusCode === "number" && statusCode >= 400 && statusCode < 600 ? statusCode : 500;
    request.log.error({ errorName, statusCode: status }, "Request failed");
    return reply.code(status).send({ error: status >= 500 ? "Something went wrong. Please try again." : errorMessage });
  });

  app.get("/healthz", async (_request, reply) => {
    try {
      const result = db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
      if (result?.ok !== 1) throw new Error("Health check failed");
      return reply.send({ status: "ok" });
    } catch {
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  app.register(authRoutes);
  app.register(profileRoutes);
  app.register(overviewRoutes);
  app.register(practiceRoutes);
  app.register(flashcardRoutes);
  app.register(studyRoutes);
  app.register(tutorRoutes);
  app.register(billingRoutes);
  app.register(schoolRoutes);
  app.register(adminRoutes);
  app.register(paystackWebhookRoutes);
  app.register(googleAuthRoutes);
  app.register(appleAuthRoutes);
  app.register(phoneAuthRoutes);

  return app;
}

const isDirectRun = Boolean(process.argv[1])
  && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();

if (isDirectRun) {
  const app = buildServer();
  const shutdown = async () => {
    await app.close();
    db.close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    app.log.error(error);
    db.close();
    process.exit(1);
  }
}
