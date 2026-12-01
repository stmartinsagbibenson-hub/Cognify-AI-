import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { config } from "./config.js";

/**
 * Builds and configures the Fastify server instance without binding a port.
 */
export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: true,
  });

  app.get("/healthz", async () => {
    return { status: "ok" };
  });

  app.get("/api/test", async () => {
    return {
      ok: true,
      service: "cognify-api",
      framework: "fastify",
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
    };
  });

  return app;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() ===
    fileURLToPath(import.meta.url).toLowerCase();

if (isDirectRun) {
  const app = buildServer();

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
