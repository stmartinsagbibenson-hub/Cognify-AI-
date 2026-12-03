import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { config, projectRoot } from "./config.js";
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

const webDistPath = path.join(projectRoot, "web", "dist");
const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

async function sendWebFile(reply: FastifyReply, relativePath: string): Promise<boolean> {
  const filePath = path.resolve(webDistPath, `.${relativePath}`);
  if (filePath !== webDistPath && !filePath.startsWith(webDistPath + path.sep)) return false;
  try {
    if (!(await stat(filePath)).isFile()) return false;
    const contents = await readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    reply.type(contentTypes[extension] || "application/octet-stream");
    reply.header("Cache-Control", relativePath.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache");
    reply.send(contents);
    return true;
  } catch {
    return false;
  }
}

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

  app.setNotFoundHandler(async (request, reply) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.code(404).send({ error: "Not found." });
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent((request.raw.url || "/").split("?", 1)[0]);
    } catch {
      return reply.code(400).send({ error: "Invalid URL." });
    }
    if (pathname.startsWith("/api/") || pathname.startsWith("/auth/")) {
      return reply.code(404).send({ error: "Not found." });
    }
    if (pathname.startsWith("/")) {
      const found = await sendWebFile(reply, pathname);
      if (found) return reply;
    }
    if (request.headers.accept?.includes("text/html")) {
      const found = await sendWebFile(reply, "/index.html");
      if (found) return reply;
    }
    return reply.code(404).send({ error: "Not found." });
  });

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
