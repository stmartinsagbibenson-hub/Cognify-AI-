import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config.js";
import { db, getUserById, type UserRow } from "../database.js";

const SESSION_COOKIE = "cognify_session";

declare module "fastify" {
  interface FastifyRequest {
    authUser: UserRow | null;
  }
}

function secureRequest(request: FastifyRequest): boolean {
  if (config.cookieSecure === "true") return true;
  if (config.cookieSecure === "false") return false;
  return request.protocol === "https";
}

export function installAuth(app: FastifyInstance): void {
  app.decorateRequest("authUser", null);
  app.addHook("onRequest", async (request) => {
    const token = request.cookies?.[SESSION_COOKIE] || "";
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
      request.authUser = null;
      return;
    }
    const hash = createHash("sha256").update(token).digest("hex");
    const session = db.prepare("SELECT user_id AS userId FROM sessions WHERE token_hash=? AND expires_at>? LIMIT 1")
      .get(hash, Date.now()) as { userId: string } | undefined;
    request.authUser = session ? getUserById(session.userId) : null;
  });
}

export function createSession(request: FastifyRequest, reply: FastifyReply, user: UserRow): string {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + config.sessionMaxAgeMs;
  db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)")
    .run(createHash("sha256").update(token).digest("hex"), user.id, expiresAt);
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secureRequest(request),
    maxAge: Math.floor(config.sessionMaxAgeMs / 1000),
  });
  return token;
}

export function clearSession(request: FastifyRequest, reply: FastifyReply): void {
  const token = request.cookies?.[SESSION_COOKIE] || "";
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash=?").run(createHash("sha256").update(token).digest("hex"));
  reply.clearCookie(SESSION_COOKIE, { path: "/", sameSite: "lax", secure: secureRequest(request) });
}

export function isSecureRequest(request: FastifyRequest): boolean {
  return secureRequest(request);
}
