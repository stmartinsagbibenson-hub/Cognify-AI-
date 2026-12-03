import type { FastifyInstance, FastifyRequest } from "fastify";
import { config } from "../config.js";

function isSameOrigin(request: FastifyRequest): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== "string" || typeof host !== "string") return false;
  try {
    const parsed = new URL(origin);
    const localDevOrigins = config.isProduction ? [] : ["http://localhost:5173", "http://127.0.0.1:5173"];
    const allowedOrigin = parsed.host.toLowerCase() === host.toLowerCase()
      || parsed.origin === config.publicAppOrigin
      || localDevOrigins.includes(parsed.origin);
    if (!allowedOrigin) return false;
    const fetchSite = request.headers["sec-fetch-site"];
    return fetchSite !== "cross-site";
  } catch {
    return false;
  }
}

export function installCsrfProtection(app: FastifyInstance): void {
  app.addHook("preHandler", async (request, reply) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return;
    // Apple posts its authorization result from appleid.apple.com; the OAuth state,
    // nonce, signed identity token, and short lived cookie protect this callback.
    if (request.url.split("?")[0] === "/auth/apple/callback") return;
    // Paystack cannot send a Cognify origin; the webhook's raw-body HMAC is its authentication.
    if (request.url.split("?")[0] === "/api/paystack/webhook") return;
    if (!request.url.startsWith("/api/")) return;
    if (!isSameOrigin(request)) {
      return reply.code(403).send({ error: "Please submit this request from Cognify." });
    }
  });
}
