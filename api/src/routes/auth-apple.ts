import { createPrivateKey, createPublicKey, randomBytes, randomUUID, sign as signData, timingSafeEqual, verify as verifySignature } from "node:crypto";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { config } from "../config.js";
import { db, getUserByEmail, getUserById } from "../database.js";
import { createSession, isSecureRequest } from "../plugins/auth.js";
import { cleanName } from "../lib/validation.js";

type SigningJwk = Record<string, unknown> & { kid?: string; kty?: string };

const APPLE = "https://appleid.apple.com";
const COOKIE = "cognify_apple_oauth";
const transactions = new Map<string, { nonce: string; createdAt: number }>();
let keyCache: { keys: SigningJwk[]; expiresAt: number } = { keys: [], expiresAt: 0 };

function appleConfigured(): boolean {
  return Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

function callbackUrl(): string {
  return new URL("/auth/apple/callback", config.publicAppOrigin).toString();
}

function cookieOptions(request: FastifyRequest, maxAge = 600) {
  const secure = isSecureRequest(request);
  return { path: "/", httpOnly: true, sameSite: secure ? "none" as const : "lax" as const, secure, maxAge };
}

function clientSecret(): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: process.env.APPLE_KEY_ID })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: process.env.APPLE_TEAM_ID, iat: now, exp: now + 300, aud: APPLE, sub: process.env.APPLE_CLIENT_ID })).toString("base64url");
  const key = createPrivateKey((process.env.APPLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"));
  const signature = signData("sha256", Buffer.from(`${header}.${payload}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

async function signingKeys(): Promise<SigningJwk[]> {
  if (keyCache.expiresAt > Date.now() && keyCache.keys.length) return keyCache.keys;
  const response = await fetch(`${APPLE}/auth/keys`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Apple signing keys unavailable");
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("keys" in body) || !Array.isArray(body.keys)) throw new Error("Apple signing keys unavailable");
  keyCache = { keys: body.keys as SigningJwk[], expiresAt: Date.now() + 60 * 60_000 };
  return keyCache.keys;
}

async function verifyIdToken(token: string, expectedNonce: string): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 16_384) throw new Error("Invalid Apple identity token");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as Record<string, unknown>;
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported Apple identity token");
  const jwk = (await signingKeys()).find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Unknown Apple signing key");
  const validSignature = verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk as never, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  const now = Math.floor(Date.now() / 1000);
  const nonce = Buffer.from(typeof claims.nonce === "string" ? claims.nonce : "");
  const expected = Buffer.from(expectedNonce);
  if (!validSignature || claims.iss !== APPLE || claims.aud !== process.env.APPLE_CLIENT_ID
    || typeof claims.exp !== "number" || claims.exp < now
    || typeof claims.iat !== "number" || claims.iat > now + 300
    || nonce.length !== expected.length || !timingSafeEqual(nonce, expected)
    || typeof claims.sub !== "string" || !claims.sub) throw new Error("Apple identity token validation failed");
  return claims;
}

async function exchangeCode(code: string): Promise<string> {
  const response = await fetch(`${APPLE}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: process.env.APPLE_CLIENT_ID || "",
      client_secret: clientSecret(),
      code,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl(),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Apple authorization code exchange failed");
  const tokens: unknown = await response.json();
  if (!tokens || typeof tokens !== "object" || !("id_token" in tokens) || typeof tokens.id_token !== "string") throw new Error("Apple did not return an identity token");
  return tokens.id_token;
}

function findOrCreateAppleUser(claims: Record<string, unknown>, displayName: string) {
  const subject = String(claims.sub);
  const linked = db.prepare("SELECT id FROM users WHERE apple_sub=?").get(subject) as { id: string } | undefined;
  if (linked) return getUserById(linked.id);
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (email && verified) {
    const existing = getUserByEmail(email);
    if (existing) {
      db.prepare("UPDATE users SET apple_sub=?,email_verified=1 WHERE id=? AND apple_sub IS NULL").run(subject, existing.id);
      const user = getUserById(existing.id);
      if (user) return user;
    }
  }
  const safeSubject = subject.replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  const now = new Date();
  const nowIso = now.toISOString();
  const id = randomUUID();
  db.prepare(`INSERT INTO users(id,name,email,email_verified,apple_sub,level,salt,password_hash,
    created_at,usage_period_started_at,usage_reset_at) VALUES(?,?,?,1,?,'simple',?,?,?,?,?)`)
    .run(
      id,
      cleanName(displayName, email ? email.split("@")[0] : "Student"),
      email || `apple-${safeSubject}@apple.cognify.invalid`,
      subject,
      randomBytes(16).toString("hex"),
      randomBytes(64).toString("hex"),
      nowIso,
      nowIso,
      new Date(now.getTime() + config.freePeriodMs).toISOString(),
    );
  return getUserById(id);
}

function parseForm(body: unknown): URLSearchParams | null {
  if (body instanceof URLSearchParams) return body;
  if (typeof body === "string") return new URLSearchParams(body);
  if (body && typeof body === "object") return new URLSearchParams(Object.entries(body).map(([key, value]) => [key, String(value)]));
  return null;
}

export const appleAuthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/auth/apple/start", async (request, reply) => {
    if (!appleConfigured()) return reply.redirect("/?apple_error=not_configured", 303);
    const now = Date.now();
    for (const [state, transaction] of transactions) if (now - transaction.createdAt > 10 * 60_000) transactions.delete(state);
    while (transactions.size >= 128) transactions.delete(transactions.keys().next().value as string);

    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    transactions.set(state, { nonce, createdAt: now });
    const payload = Buffer.from(JSON.stringify({ state, nonce, createdAt: now })).toString("base64url");
    const authorization = new URL(`${APPLE}/auth/authorize`);
    authorization.search = new URLSearchParams({
      client_id: process.env.APPLE_CLIENT_ID || "",
      redirect_uri: callbackUrl(),
      response_type: "code",
      response_mode: "form_post",
      scope: "name email",
      state,
      nonce,
    }).toString().replace(/\+/g, "%20");
    reply.setCookie(COOKIE, payload, cookieOptions(request));
    return reply.redirect(authorization.toString(), 303);
  });

  app.post("/auth/apple/callback", { bodyLimit: 65_536, config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } } }, async (request, reply) => {
    const clearCookie = () => reply.clearCookie(COOKIE, cookieOptions(request, 0));
    const fail = (code = "failed") => {
      clearCookie();
      return reply.redirect(`/?apple_error=${encodeURIComponent(code)}`, 303);
    };
    if (!appleConfigured()) return fail("not_configured");
    const form = parseForm(request.body);
    if (!form) return fail();
    if (form.has("error")) return fail("cancelled");
    const code = form.get("code") || "";
    const state = form.get("state") || "";
    const transaction = transactions.get(state);
    transactions.delete(state);
    const cookie = request.cookies?.[COOKIE] || "";
    let oauth: { state?: string; nonce?: string; createdAt?: number } | undefined;
    try { oauth = JSON.parse(Buffer.from(cookie, "base64url").toString("utf8")) as { state?: string; nonce?: string; createdAt?: number }; }
    catch { /* The server-side one-time transaction also supports localhost HTTP callbacks. */ }
    if (!code || code.length > 4096 || !transaction || Date.now() - transaction.createdAt > 10 * 60_000) return fail();
    if (oauth && (oauth.state !== state || oauth.nonce !== transaction.nonce)) return fail();
    try {
      const claims = await verifyIdToken(await exchangeCode(code), transaction.nonce);
      let displayName = "";
      try {
        const posted: unknown = JSON.parse(form.get("user") || "null");
        if (posted && typeof posted === "object" && "name" in posted) {
          const name = posted.name;
          if (name && typeof name === "object") {
            const firstName = "firstName" in name && typeof name.firstName === "string" ? name.firstName : "";
            const lastName = "lastName" in name && typeof name.lastName === "string" ? name.lastName : "";
            displayName = [firstName, lastName].filter(Boolean).join(" ");
          }
        }
      } catch {
        // Apple only includes the name in the first authorization response.
      }
      const user = findOrCreateAppleUser(claims, displayName);
      if (!user) throw new Error("Could not load Apple account");
      clearCookie();
      createSession(request, reply, user);
      return reply.redirect("/", 303);
    } catch (error) {
      request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Apple sign-in failed");
      return fail();
    }
  });
};
