import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify as verifySignature } from "node:crypto";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { config } from "../config.js";
import { db, getUserByEmail, getUserByGoogleSub, getUserById } from "../database.js";
import { createSession, isSecureRequest } from "../plugins/auth.js";
import { isValidEmailAddress } from "../lib/validation.js";

type SigningJwk = Record<string, unknown> & { kid?: string; kty?: string };

const GOOGLE = "https://accounts.google.com";
const COOKIE = "cognify_google_oauth";
const GIS_COOKIE = "cognify_google_gis";
const MAX_AGE_SECONDS = 600;
let keyCache: { keys: SigningJwk[]; expiresAt: number } = { keys: [], expiresAt: 0 };

function googleIdentityConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
}

function googleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function callbackUrl(): string {
  return new URL("/auth/google/callback", config.publicAppOrigin).toString();
}

function validNonce(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{40,60}$/.test(value);
}

function constantTimeStringEqual(leftValue: unknown, rightValue: unknown): boolean {
  if (typeof leftValue !== "string" || typeof rightValue !== "string") return false;
  const left = Buffer.from(leftValue);
  const right = Buffer.from(rightValue);
  return left.length === right.length && timingSafeEqual(left, right);
}

function nonceHash(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

function readGisCookie(value: string | undefined): { nonce: string; createdAt: number } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { nonce?: unknown; createdAt?: unknown };
    return validNonce(parsed.nonce) && typeof parsed.createdAt === "number"
      ? { nonce: parsed.nonce, createdAt: parsed.createdAt }
      : null;
  } catch {
    return null;
  }
}

function authCookie(request: FastifyRequest, maxAge = MAX_AGE_SECONDS) {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureRequest(request),
    maxAge,
  };
}

async function signingKeys(): Promise<SigningJwk[]> {
  if (keyCache.expiresAt > Date.now() && keyCache.keys.length) return keyCache.keys;
  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Google signing keys unavailable");
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("keys" in body) || !Array.isArray(body.keys)) throw new Error("Google signing keys unavailable");
  const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/i)?.[1] || 3600);
  keyCache = { keys: body.keys as SigningJwk[], expiresAt: Date.now() + Math.min(Math.max(maxAge, 60), 86_400) * 1000 };
  return keyCache.keys;
}

async function verifyIdToken(token: string, expectedNonce: string): Promise<Record<string, unknown>> {
  if (token.length > 16_384) throw new Error("Invalid Google identity token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Google identity token");
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as Record<string, unknown>;
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new Error("Invalid Google identity token");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported Google identity token");
  const jwk = (await signingKeys()).find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Unknown Google signing key");
  let validSignature = false;
  try {
    validSignature = verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk as never, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  } catch {
    validSignature = false;
  }
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const nonce = Buffer.from(typeof claims.nonce === "string" ? claims.nonce : "");
  const expected = Buffer.from(expectedNonce);
  const nonceMatches = nonce.length === expected.length && timingSafeEqual(nonce, expected);
  const issuedAt = claims.iat;
  const expiresAt = claims.exp;
  if (!validSignature
    || !["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss))
    || !audiences.includes(clientId)
    || (audiences.length > 1 && claims.azp !== clientId)
    || (claims.azp && claims.azp !== clientId)
    || typeof expiresAt !== "number" || expiresAt < now
    || typeof issuedAt !== "number" || issuedAt > now + 300
    || !nonceMatches
    || typeof claims.sub !== "string" || !claims.sub
    || typeof claims.email !== "string" || claims.email_verified !== true
    || !isValidEmailAddress(claims.email)) {
    throw new Error("Google identity token validation failed");
  }
  return claims;
}

async function exchangeCode(code: string, codeVerifier: string): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID?.trim() || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
      redirect_uri: callbackUrl(),
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Google authorization code exchange failed");
  const tokens: unknown = await response.json();
  if (!tokens || typeof tokens !== "object" || !("id_token" in tokens) || typeof tokens.id_token !== "string") throw new Error("Google did not return an identity token");
  return tokens.id_token;
}

function findOrCreateGoogleUser(claims: Record<string, unknown>) {
  const subject = String(claims.sub);
  const email = String(claims.email).trim().toLowerCase();
  let user = getUserByGoogleSub(subject);
  if (user) return user;
  user = getUserByEmail(email);
  if (user) {
    if (user.googleSub && user.googleSub !== subject) throw new Error("Google account is linked elsewhere");
    db.prepare(`UPDATE users SET google_sub=?,email_verified=1,email_verification_token_hash=NULL,
      email_verification_expires_at=NULL,email_verification_sent_at=NULL
      WHERE id=? AND (google_sub IS NULL OR google_sub=?)`).run(subject, user.id, subject);
    user = getUserById(user.id);
    if (!user?.googleSub) throw new Error("Google account could not be linked");
    return user;
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim().slice(0, 40) : email.split("@")[0].slice(0, 40) || "Student";
  const id = randomUUID();
  try {
    db.prepare(`INSERT INTO users(id,name,email,email_verified,google_sub,level,salt,password_hash,
      created_at,usage_period_started_at,usage_reset_at) VALUES(?,?,?,1,?,'simple',?,?,?,?,?)`)
      .run(id, name, email, subject, randomBytes(16).toString("hex"), randomBytes(64).toString("hex"), nowIso, nowIso, new Date(now.getTime() + config.freePeriodMs).toISOString());
  } catch (error) {
    user = getUserByGoogleSub(subject) || getUserByEmail(email);
    if (!user || (user.googleSub && user.googleSub !== subject)) throw error;
    db.prepare(`UPDATE users SET google_sub=?,email_verified=1,email_verification_token_hash=NULL,
      email_verification_expires_at=NULL,email_verification_sent_at=NULL WHERE id=? AND google_sub IS NULL`).run(subject, user.id);
    const linked = getUserById(user.id);
    if (!linked?.googleSub) throw new Error("Google account could not be linked");
    return linked;
  }
  return getUserById(id);
}

export const googleAuthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/auth/google/gis-config", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (!googleIdentityConfigured()) return reply.code(503).send({ error: "Google sign-in is not configured." });

    const now = Date.now();
    db.prepare("DELETE FROM google_gis_nonces WHERE expires_at<=?").run(now);
    const current = readGisCookie(request.cookies?.[GIS_COOKIE]);
    if (current && now - current.createdAt <= MAX_AGE_SECONDS * 1000
      && db.prepare("SELECT 1 FROM google_gis_nonces WHERE nonce_hash=? AND expires_at>? LIMIT 1")
        .get(nonceHash(current.nonce), now)) {
      return reply.send({ clientId: process.env.GOOGLE_CLIENT_ID?.trim() || "", nonce: current.nonce });
    }

    const nonce = randomBytes(32).toString("base64url");
    const createdAt = Date.now();
    const payload = Buffer.from(JSON.stringify({ nonce, createdAt })).toString("base64url");
    db.prepare("INSERT INTO google_gis_nonces(nonce_hash,expires_at) VALUES(?,?)")
      .run(nonceHash(nonce), createdAt + MAX_AGE_SECONDS * 1000);
    reply.setCookie(GIS_COOKIE, payload, authCookie(request));
    return reply.send({ clientId: process.env.GOOGLE_CLIENT_ID?.trim() || "", nonce });
  });

  app.post("/api/auth/google/gis-callback", { config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } } }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const clear = () => reply.clearCookie(GIS_COOKIE, authCookie(request, 0));
    const fail = (status = 401) => {
      clear();
      return reply.code(status).send({ error: "That sign-in did not finish. Please try again." });
    };
    if (!googleIdentityConfigured()) return fail(503);

    const body = request.body && typeof request.body === "object" ? request.body as Record<string, unknown> : {};
    const nonce = body.nonce;
    const credential = body.credential;
    const cookie = readGisCookie(request.cookies?.[GIS_COOKIE]);
    const now = Date.now();
    if (!cookie || !validNonce(nonce) || !constantTimeStringEqual(nonce, cookie.nonce)
      || now - cookie.createdAt > MAX_AGE_SECONDS * 1000
      || typeof credential !== "string" || credential.length > 16_384
      || !db.prepare("SELECT 1 FROM google_gis_nonces WHERE nonce_hash=? AND expires_at>? LIMIT 1")
        .get(nonceHash(cookie.nonce), now)) return fail();

    try {
      const claims = await verifyIdToken(credential, cookie.nonce);
      const consumed = db.prepare("DELETE FROM google_gis_nonces WHERE nonce_hash=? AND expires_at>?")
        .run(nonceHash(cookie.nonce), Date.now());
      if (Number(consumed.changes) !== 1) return fail();
      const user = findOrCreateGoogleUser(claims);
      if (!user) throw new Error("Could not load Google account");
      clear();
      createSession(request, reply, user);
      return reply.send({ redirect: "/" });
    } catch (error) {
      request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Google GIS sign-in failed");
      return fail();
    }
  });

  app.get("/auth/google/start", async (request, reply) => {
    if (!googleOAuthConfigured()) return reply.redirect("/?google_error=not_configured", 303);
    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(64).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ state, nonce, codeVerifier, createdAt: Date.now() })).toString("base64url");
    const authorization = new URL(`${GOOGLE}/o/oauth2/v2/auth`);
    authorization.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID?.trim() || "",
      redirect_uri: callbackUrl(),
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    reply.setCookie(COOKIE, payload, authCookie(request));
    return reply.redirect(authorization.toString(), 303);
  });

  app.get("/auth/google/callback", { config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } } }, async (request, reply) => {
    const clear = () => reply.clearCookie(COOKIE, authCookie(request, 0));
    const fail = (code = "failed") => {
      clear();
      return reply.redirect(`/?google_error=${encodeURIComponent(code)}`, 303);
    };
    if (request.query && typeof request.query === "object" && "error" in request.query) return fail("cancelled");
    if (!googleOAuthConfigured()) return fail("not_configured");
    const query = request.query as { code?: string; state?: string };
    const cookie = request.cookies?.[COOKIE] || "";
    if (!query.code || query.code.length > 4096 || !/^[A-Za-z0-9_-]{40,60}$/.test(query.state || "") || !cookie) return fail();
    let oauth: { state?: string; nonce?: string; codeVerifier?: string; createdAt?: number };
    try { oauth = JSON.parse(Buffer.from(cookie, "base64url").toString("utf8")) as typeof oauth; }
    catch { return fail(); }
    const state = Buffer.from(oauth.state || "");
    const returned = Buffer.from(query.state || "");
    if (state.length !== returned.length || !timingSafeEqual(state, returned)
      || typeof oauth.nonce !== "string" || typeof oauth.codeVerifier !== "string"
      || typeof oauth.createdAt !== "number" || Date.now() - oauth.createdAt > 10 * 60_000) return fail();
    try {
      const claims = await verifyIdToken(await exchangeCode(query.code, oauth.codeVerifier), oauth.nonce);
      const user = findOrCreateGoogleUser(claims);
      if (!user) throw new Error("Could not load Google account");
      clear();
      createSession(request, reply, user);
      return reply.redirect("/", 303);
    } catch (error) {
      request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Google sign-in failed");
      return fail();
    }
  });
};
