import { createHmac, createPrivateKey, createPublicKey, randomBytes, randomInt, randomUUID, sign as signData, timingSafeEqual, verify as verifySignature } from "node:crypto";
import { db } from "./database.mjs";

/* ---------- database changes (safe to run on every start) ---------- */
const userColumns = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
if (!userColumns.includes("phone")) db.exec("ALTER TABLE users ADD COLUMN phone TEXT");
if (!userColumns.includes("apple_sub")) db.exec("ALTER TABLE users ADD COLUMN apple_sub TEXT");
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_sub ON users(apple_sub) WHERE apple_sub IS NOT NULL;
  CREATE TABLE IF NOT EXISTS phone_otps (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_phone_otps_phone ON phone_otps(phone, created_at);
`);

/* ---------- shared helpers ---------- */
const cleanName = (value, fallback = "Student") => {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  return name || fallback;
};

function newUserRow(h, { name, email, phone = null, appleSub = null }) {
  const now = new Date();
  const nowIso = now.toISOString();
  const resetAt = new Date(now.getTime() + h.FREE_PERIOD_MS).toISOString();
  const id = randomUUID();
  db.prepare("INSERT INTO users(id,name,email,email_verified,phone,apple_sub,level,salt,password_hash,created_at,usage_period_started_at,usage_reset_at) VALUES(?,?,?,1,?,?,'simple',?,?,?,?,?)")
    .run(id, name, email, phone, appleSub, randomBytes(16).toString("hex"), randomBytes(64).toString("hex"), nowIso, nowIso, resetAt);
  return h.getUserById(id);
}

async function readForm(request, max = 65_536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/* ================= PHONE (SMS code) ================= */
const OTP_MINUTES = 10;
const DAILY_LIMIT = Number.parseInt(process.env.SMS_DAILY_LIMIT || "300", 10) || 300;

function phoneConfigured() {
  const provider = (process.env.SMS_PROVIDER || "").toLowerCase();
  if (provider === "termii") return Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID);
  if (provider === "console") return process.env.NODE_ENV !== "production";
  return false;
}

function normalizePhone(input) {
  if (typeof input !== "string") return null;
  let s = input.replace(/[\s\-().]/g, "");
  if (/^0\d{10}$/.test(s)) s = "+234" + s.slice(1);              // 08012345678
  else if (/^234\d{10}$/.test(s)) s = "+" + s;                     // 2348012345678
  else if (/^[789]\d{9}$/.test(s)) s = "+234" + s;                 // 8012345678
  return /^\+[1-9]\d{9,14}$/.test(s) ? s : null;
}

const hashCode = (phone, code) =>
  createHmac("sha256", process.env.OTP_SECRET || process.env.ADMIN_ACCESS_KEY || "cognify-otp-dev").update(phone + ":" + code).digest("hex");

async function sendSms(to, text) {
  const provider = (process.env.SMS_PROVIDER || "").toLowerCase();
  if (provider === "termii") {
    // Check these field names against Termii's current API docs when you set it up.
    const response = await fetch((process.env.TERMII_BASE_URL || "https://api.ng.termii.com") + "/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: to.replace("+", ""),
        from: process.env.TERMII_SENDER_ID,
        sms: text,
        type: "plain",
        channel: process.env.TERMII_CHANNEL || "generic",
        api_key: process.env.TERMII_API_KEY
      }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error("SMS provider rejected the message (HTTP " + response.status + ")");
    return;
  }
  if (provider === "console" && process.env.NODE_ENV !== "production") {
    console.log("[TEST SMS] To " + to + ": " + text);
    return;
  }
  throw new Error("SMS provider not configured");
}

async function phoneSend(h) {
  const { request, response, send } = h;
  if (!phoneConfigured()) { send(response, 503, { error: "Phone sign-in isn't set up yet. Please use another method." }); return; }
  if (!h.sameOrigin(request)) { send(response, 403, { error: "Please sign in from Cognify." }); return; }
  if (!h.authRateAllowed(request)) { send(response, 429, { error: "Too many attempts. Please wait a few minutes and try again." }); return; }
  const body = await h.readJson(request, response);
  if (!body || response.writableEnded) return;
  const phone = normalizePhone(body.phone);
  if (!phone) { send(response, 400, { error: "Enter a valid phone number, for example 0801 234 5678 or +234 801 234 5678." }); return; }

  const now = Date.now();
  db.prepare("DELETE FROM phone_otps WHERE created_at<?").run(now - 2 * 86_400_000);
  if (db.prepare("SELECT COUNT(*) AS n FROM phone_otps WHERE created_at>?").get(now - 86_400_000).n >= DAILY_LIMIT) {
    send(response, 503, { error: "Phone sign-in is busy right now. Please try again later or use another method." }); return;
  }
  const last = db.prepare("SELECT created_at FROM phone_otps WHERE phone=? ORDER BY created_at DESC LIMIT 1").get(phone);
  if (last && now - last.created_at < 60_000) { send(response, 429, { error: "Please wait a minute before asking for another code." }); return; }
  if (db.prepare("SELECT COUNT(*) AS n FROM phone_otps WHERE phone=? AND created_at>?").get(phone, now - 3_600_000).n >= 3) {
    send(response, 429, { error: "Too many codes for this number. Please try again in an hour." }); return;
  }

  const code = String(randomInt(100000, 1000000));
  const id = randomUUID();
  db.prepare("INSERT INTO phone_otps(id,phone,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)").run(id, phone, hashCode(phone, code), now + OTP_MINUTES * 60_000, now);
  try {
    await sendSms(phone, "Your Cognify code is " + code + ". It expires in " + OTP_MINUTES + " minutes. Don't share it with anyone.");
  } catch (error) {
    db.prepare("DELETE FROM phone_otps WHERE id=?").run(id);
    console.warn("Cognify SMS delivery failed (" + (error.message || "provider error") + ").");
    send(response, 502, { error: "We couldn't send the code. Please try again." });
    return;
  }
  send(response, 200, { sent: true, phone });
}

async function phoneVerify(h) {
  const { request, response, send } = h;
  if (!h.sameOrigin(request)) { send(response, 403, { error: "Please sign in from Cognify." }); return; }
  if (!h.authRateAllowed(request)) { send(response, 429, { error: "Too many attempts. Please wait a few minutes and try again." }); return; }
  const body = await h.readJson(request, response);
  if (!body || response.writableEnded) return;
  const phone = normalizePhone(body.phone);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const invalid = () => send(response, 400, { error: "That code is invalid or expired. Request a new one." });
  if (!phone || !/^\d{6}$/.test(code)) { invalid(); return; }

  const row = db.prepare("SELECT id,code_hash,attempts FROM phone_otps WHERE phone=? AND used=0 AND expires_at>? ORDER BY created_at DESC LIMIT 1").get(phone, Date.now());
  if (!row || row.attempts >= 5) { invalid(); return; }
  db.prepare("UPDATE phone_otps SET attempts=attempts+1 WHERE id=?").run(row.id);
  const expected = Buffer.from(row.code_hash);
  const supplied = Buffer.from(hashCode(phone, code));
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) { invalid(); return; }
  db.prepare("UPDATE phone_otps SET used=1 WHERE id=?").run(row.id);

  let user;
  const existing = db.prepare("SELECT id FROM users WHERE phone=?").get(phone);
  if (existing) user = h.getUserById(existing.id);
  else user = newUserRow(h, { name: cleanName(body.name), email: "phone-" + phone.slice(1) + "@phone.cognify.invalid", phone });
  send(response, 200, { profile: h.cleanProfile(user), created: !existing }, { "Set-Cookie": h.createSession(request, user) });
}

/* ================= APPLE ================= */
const APPLE = "https://appleid.apple.com";
const APPLE_COOKIE = "cognify_apple_oauth";
const appleCookie = (value, age = 600) => APPLE_COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=None; Secure; Max-Age=" + age;

function appleConfigured() {
  return Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

function appleClientSecret() {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: process.env.APPLE_KEY_ID })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: process.env.APPLE_TEAM_ID, iat: now, exp: now + 300, aud: APPLE, sub: process.env.APPLE_CLIENT_ID })).toString("base64url");
  const key = createPrivateKey(process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, "\n"));
  const signature = signData("sha256", Buffer.from(header + "." + payload), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return header + "." + payload + "." + signature;
}

let appleKeys = { keys: [], expiresAt: 0 };
async function appleSigningKeys() {
  if (appleKeys.expiresAt > Date.now() && appleKeys.keys.length) return appleKeys.keys;
  const response = await fetch(APPLE + "/auth/keys", { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Apple signing keys unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("Apple signing keys unavailable");
  appleKeys = { keys: body.keys, expiresAt: Date.now() + 3_600_000 };
  return appleKeys.keys;
}

async function verifyAppleIdToken(token, expectedNonce) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw new Error("Invalid Apple identity token");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (header.alg !== "RS256") throw new Error("Unsupported Apple identity token");
  const jwk = (await appleSigningKeys()).find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!jwk) throw new Error("Unknown Apple signing key");
  const validSignature = verifySignature("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  const now = Math.floor(Date.now() / 1000);
  const nonceA = Buffer.from(typeof claims.nonce === "string" ? claims.nonce : "");
  const nonceB = Buffer.from(expectedNonce);
  const nonceOk = nonceA.length === nonceB.length && timingSafeEqual(nonceA, nonceB);
  if (!validSignature || claims.iss !== APPLE || claims.aud !== process.env.APPLE_CLIENT_ID || !Number.isFinite(claims.exp) || claims.exp < now || !nonceOk || typeof claims.sub !== "string" || !claims.sub) {
    throw new Error("Apple identity token validation failed");
  }
  return claims;
}

async function exchangeAppleCode(h, code) {
  const response = await fetch(APPLE + "/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: process.env.APPLE_CLIENT_ID,
      client_secret: appleClientSecret(),
      code,
      grant_type: "authorization_code",
      redirect_uri: new URL("/auth/apple/callback", h.publicAppOrigin()).toString()
    }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error("Apple code exchange failed");
  const tokens = await response.json();
  if (typeof tokens.id_token !== "string") throw new Error("Apple did not return an identity token");
  return tokens.id_token;
}

function findOrCreateAppleUser(h, claims, displayName) {
  const linked = db.prepare("SELECT id FROM users WHERE apple_sub=?").get(claims.sub);
  if (linked) return h.getUserById(linked.id);
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (email && verified) {
    const existing = h.getUserByEmail(email);
    if (existing) {
      db.prepare("UPDATE users SET apple_sub=?,email_verified=1 WHERE id=? AND apple_sub IS NULL").run(claims.sub, existing.id);
      const user = h.getUserById(existing.id);
      if (user) return user;
    }
  }
  const safeSub = claims.sub.replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  return newUserRow(h, {
    name: cleanName(displayName, email ? email.split("@")[0] : "Student"),
    email: email || "apple-" + safeSub + "@apple.cognify.invalid",
    appleSub: claims.sub
  });
}

function appleStart(h) {
  const { request, response } = h;
  if (!appleConfigured()) { h.redirect(response, "/?apple_error=not_configured"); return; }
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const cookie = Buffer.from(JSON.stringify({ state, nonce, createdAt: Date.now() })).toString("base64url");
  const url = new URL(APPLE + "/auth/authorize");
  url.search = new URLSearchParams({
    client_id: process.env.APPLE_CLIENT_ID,
    redirect_uri: new URL("/auth/apple/callback", h.publicAppOrigin()).toString(),
    response_type: "code",
    response_mode: "form_post",
    scope: "name email",
    state,
    nonce
  }).toString().replace(/\+/g, "%20");
  h.redirect(response, url.toString(), [appleCookie(cookie)]);
}

async function appleCallback(h) {
  const { request, response } = h;
  const clear = appleCookie("", 0);
  const fail = (code = "failed") => h.redirect(response, "/?apple_error=" + code, [clear]);
  if (!appleConfigured()) { fail("not_configured"); return; }
  if (!h.authRateAllowed(request)) { fail(); return; }
  const form = await readForm(request);
  if (!form) { fail(); return; }
  if (form.get("error")) { fail("cancelled"); return; }
  const code = form.get("code") || "";
  const state = form.get("state") || "";
  let oauth;
  try { oauth = JSON.parse(Buffer.from(h.requestCookie(request, APPLE_COOKIE), "base64url").toString("utf8")); } catch { fail(); return; }
  const a = Buffer.from(typeof oauth?.state === "string" ? oauth.state : "");
  const b = Buffer.from(state);
  if (!code || a.length !== b.length || !timingSafeEqual(a, b) || typeof oauth.nonce !== "string" || !Number.isFinite(oauth.createdAt) || Date.now() - oauth.createdAt > 10 * 60_000) { fail(); return; }
  try {
    const claims = await verifyAppleIdToken(await exchangeAppleCode(h, code), oauth.nonce);
    let displayName = "";
    try {
      const posted = JSON.parse(form.get("user") || "null");
      displayName = [posted?.name?.firstName, posted?.name?.lastName].filter(Boolean).join(" ");
    } catch { /* Apple only sends the name the first time */ }
    const user = findOrCreateAppleUser(h, claims, displayName);
    h.redirect(response, "/", [clear, h.createSession(request, user)]);
  } catch (error) {
    console.warn("Apple sign-in failed (" + (error.name || "error") + ").");
    fail();
  }
}

/* ================= exports used by server.mjs ================= */
export function extraAuthStatus() {
  return { apple: appleConfigured(), phone: phoneConfigured() };
}

export async function handleExtraAuth(h) {
  const { pathname, request } = h;
  if (pathname === "/api/auth/phone/send" && request.method === "POST") { await phoneSend(h); return true; }
  if (pathname === "/api/auth/phone/verify" && request.method === "POST") { await phoneVerify(h); return true; }
  if (pathname === "/auth/apple/start" && request.method === "GET") { appleStart(h); return true; }
  if (pathname === "/auth/apple/callback" && request.method === "POST") { await appleCallback(h); return true; }
  return false;
}