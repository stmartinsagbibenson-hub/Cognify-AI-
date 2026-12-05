import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { db, getProfile, getUserByEmail, getUserById, type UserRow } from "../database.js";
import { createSession, clearSession } from "../plugins/auth.js";
import { emailService, sendPasswordResetEmail, sendVerificationEmail, sendWelcomeEmail } from "../services/email.js";
import { isValidEmailAddress, learningLevels } from "../lib/validation.js";

const scrypt = promisify(scryptCallback);
const credentialsSchema = z.object({ email: z.string(), password: z.string() });
const emailOnlySchema = z.object({ email: z.string() });
const tokenSchema = z.object({ token: z.string() });
const signupSchema = z.object({
  email: z.string(),
  password: z.string(),
  name: z.string(),
  accountCategory: z.enum(["individual", "business", "school"]).optional(),
  // Keep accepting the legacy field while older clients complete their rollout.
  accountType: z.enum(["individual", "school_admin"]).optional(),
  level: z.string().optional(),
  organization: z.object({
    organizationName: z.string().optional(),
    organizationEmail: z.string().optional(),
    organizationType: z.string().optional(),
    location: z.string().optional(),
    website: z.string().optional(),
    contactPhone: z.string().optional(),
    sizeCount: z.number().int().min(0).max(10_000_000).optional(),
    staffCount: z.number().int().min(0).max(10_000_000).optional(),
    intendedLearners: z.number().int().min(0).max(10_000_000).optional(),
  }).optional(),
});
const MAX_BODY_BYTES = 65_536;

function setRateLimit(max = 20) {
  return { max, timeWindow: 15 * 60 * 1000 };
}

function badRequest(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: message });
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function passwordDigest(password: string, salt: string): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}

function passwordMatches(user: UserRow | null, supplied: Buffer): boolean {
  const expected = user ? Buffer.from(user.passwordHash, "hex") : Buffer.alloc(64);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function verificationTokenValid(token: string): boolean {
  return /^[a-f0-9]{64}$/i.test(token);
}

async function sendVerification(user: UserRow, token: string, request: FastifyRequest) {
  try {
    const status = await sendVerificationEmail(user, token);
    if (status !== "sent") db.prepare("UPDATE users SET email_verification_sent_at=NULL WHERE id=?").run(user.id);
    return status;
  } catch (error) {
    db.prepare("UPDATE users SET email_verification_sent_at=NULL WHERE id=?").run(user.id);
    request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Email verification delivery failed");
    return "failed";
  }
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/auth/providers", async () => ({
    // Google Identity Services only needs the public client ID. The legacy
    // authorization-code endpoint still checks for a client secret itself.
    google: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
    apple: Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY),
    phone: (() => {
      const provider = (process.env.SMS_PROVIDER || "").toLowerCase();
      return (provider === "termii" && Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID))
        || (provider === "console" && process.env.NODE_ENV !== "production");
    })(),
  }));

  app.get("/api/auth/session", async (request) => ({
    profile: request.authUser ? getProfile(request.authUser) : null,
  }));

  app.post("/api/auth/signup", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = signupSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, "Enter your name, email, and password to create an account.");
    const email = parsed.data.email.trim().toLowerCase();
    const password = parsed.data.password;
    const name = parsed.data.name.trim();
    const accountCategory = parsed.data.accountCategory || (parsed.data.accountType === "school_admin" ? "school" : "individual");
    const accountType = accountCategory === "school" ? "school_admin" : "individual";
    if (!isValidEmailAddress(email) || password.length < 10 || password.length > 128) {
      return badRequest(reply, "Enter a valid email and a password between 10 and 128 characters.");
    }
    if (!name || name.length > 40) return badRequest(reply, "Enter a name that is 1 to 40 characters long.");
    const organization = parsed.data.organization;
    let cleanOrganization: {
      organizationName: string; organizationEmail: string; organizationType: string;
      location: string | null; website: string | null; contactPhone: string;
      sizeCount: number | null; staffCount: number | null; intendedLearners: number | null;
    } | null = null;
    const legacySchoolSignup = !parsed.data.accountCategory && parsed.data.accountType === "school_admin";
    if (accountCategory !== "individual" && !legacySchoolSignup) {
      const organizationName = organization?.organizationName?.trim() || "";
      const organizationEmail = organization?.organizationEmail?.trim().toLowerCase() || "";
      const organizationType = organization?.organizationType?.trim() || "";
      const location = organization?.location?.trim() || "";
      const website = organization?.website?.trim() || "";
      const contactPhone = organization?.contactPhone?.trim() || "";
      const validPhone = /^\+?[0-9\s().-]{7,24}$/.test(contactPhone);
      let validWebsite = true;
      if (website) {
        try {
          const parsedWebsite = new URL(website);
          validWebsite = ["http:", "https:"].includes(parsedWebsite.protocol);
        } catch { validWebsite = false; }
      }
      const countsValid = accountCategory === "business"
        ? Number.isInteger(organization?.sizeCount) && Number(organization?.sizeCount) >= 1
          && Number.isInteger(organization?.intendedLearners) && Number(organization?.intendedLearners) >= 1
        : Number.isInteger(organization?.sizeCount) && Number(organization?.sizeCount) >= 1
          && Number.isInteger(organization?.staffCount) && Number(organization?.staffCount) >= 1
          && Number.isInteger(organization?.intendedLearners) && Number(organization?.intendedLearners) >= 1;
      const schoolTypeValid = accountCategory !== "school"
        || ["Primary", "Secondary", "Tertiary", "Other"].includes(organizationType);
      if (organizationName.length < 2 || organizationName.length > 120
        || !isValidEmailAddress(organizationEmail) || !organizationType || organizationType.length > 80
        || (accountCategory === "school" && (location.length < 2 || location.length > 180))
        || (accountCategory === "business" && location.length > 180)
        || !validPhone || !validWebsite || !countsValid || !schoolTypeValid) {
        return badRequest(reply, accountCategory === "school"
          ? "Enter valid school details, a school administrator contact, and student, staff, and intended-account counts."
          : "Enter valid business details, a contact number, employee count, and intended learner count.");
      }
      cleanOrganization = {
        organizationName, organizationEmail, organizationType,
        location: location || null, website: website || null, contactPhone,
        sizeCount: organization?.sizeCount ?? null,
        staffCount: accountCategory === "school" ? organization?.staffCount ?? null : null,
        intendedLearners: organization?.intendedLearners ?? null,
      };
    }
    if (getUserByEmail(email)) return reply.code(409).send({ error: "That email already has an account. Sign in instead." });
    if (!emailService.configured && !config.logAuthLinks) return reply.code(503).send({ error: "Email verification is not configured yet. Please try again later." });

    const salt = randomBytes(16).toString("hex");
    const hash = await passwordDigest(password, salt);
    const now = new Date();
    const createdAt = now.toISOString();
    const level = learningLevels.has(parsed.data.level || "") ? parsed.data.level || "simple" : "simple";
    const verificationToken = randomBytes(32).toString("hex");
    const userId = randomUUID();
    try {
      db.exec("BEGIN IMMEDIATE");
      db.prepare(`INSERT INTO users(id,name,email,email_verified,email_verification_token_hash,
        email_verification_expires_at,email_verification_sent_at,level,account_type,salt,password_hash,
        created_at,usage_period_started_at,usage_reset_at)
        VALUES(?,?,?,0,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          userId,
          name,
          email,
          tokenHash(verificationToken),
          new Date(now.getTime() + 24 * 60 * 60_000).toISOString(),
          createdAt,
          level,
          accountType,
          salt,
          hash.toString("hex"),
          createdAt,
          createdAt,
          new Date(now.getTime() + config.freePeriodMs).toISOString(),
        );
      db.prepare("UPDATE users SET account_category=? WHERE id=?").run(accountCategory, userId);
      if (cleanOrganization) {
        db.prepare("INSERT INTO organization_profiles(user_id,account_category,organization_name,organization_email,organization_type,location,website,contact_phone,size_count,staff_count,intended_learners,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(userId, accountCategory, cleanOrganization.organizationName, cleanOrganization.organizationEmail,
            cleanOrganization.organizationType, cleanOrganization.location, cleanOrganization.website,
            cleanOrganization.contactPhone, cleanOrganization.sizeCount, cleanOrganization.staffCount,
            cleanOrganization.intendedLearners, createdAt, createdAt);
      }
      db.exec("COMMIT");
    } catch {
      try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
      if (getUserByEmail(email)) return reply.code(409).send({ error: "That email already has an account. Sign in instead." });
      return reply.code(500).send({ error: "Your account couldn't be saved. Please try again." });
    }
    const user = getUserById(userId);
    if (!user) return reply.code(500).send({ error: "Your account couldn't be saved. Please try again." });
    const verificationEmailStatus = await sendVerification(user, verificationToken, request);
    return reply.code(201).send({ verificationRequired: true, verificationEmailStatus, email });
  });

  app.post("/api/auth/login", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = credentialsSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, "Enter your email and password.");
    const email = parsed.data.email.trim().toLowerCase();
    const password = parsed.data.password;
    if (!isValidEmailAddress(email) || password.length > 128) return reply.code(401).send({ error: "That email and password don't match." });
    const user = getUserByEmail(email);
    const salt = user?.salt || "cognify-signin-probe";
    const supplied = await passwordDigest(password, salt);
    if (!passwordMatches(user, supplied)) return reply.code(401).send({ error: "That email and password don't match." });
    if (!user?.emailVerified) return reply.code(403).send({ error: "Verify your email before signing in.", emailVerificationRequired: true });
    createSession(request, reply, user);
    return reply.send({ profile: getProfile(user), created: false });
  });

  app.post("/api/auth/logout", { config: { rateLimit: setRateLimit(60) } }, async (request, reply) => {
    clearSession(request, reply);
    return reply.send({ signedOut: true });
  });

  app.post("/api/auth/verify-email", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = tokenSchema.safeParse(request.body);
    const token = parsed.success ? parsed.data.token : "";
    if (!verificationTokenValid(token)) return badRequest(reply, "This verification link is invalid or expired. Request a new one.");
    const hash = tokenHash(token);
    const now = new Date().toISOString();
    const user = db.prepare(`SELECT id,email FROM users WHERE email_verified=0
      AND email_verification_token_hash=? AND email_verification_expires_at>? LIMIT 1`).get(hash, now) as { id: string; email: string } | undefined;
    if (!user) return badRequest(reply, "This verification link is invalid or expired. Request a new one.");
    const result = db.prepare(`UPDATE users SET email_verified=1,email_verification_token_hash=NULL,
      email_verification_expires_at=NULL,email_verification_sent_at=NULL
      WHERE id=? AND email_verified=0 AND email_verification_token_hash=? AND email_verification_expires_at>?`).run(user.id, hash, now);
    if (!result.changes) return badRequest(reply, "This verification link is invalid or expired. Request a new one.");
    const updated = getUserById(user.id);
    if (updated) {
      try { await sendWelcomeEmail(updated); }
      catch (error) { request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Welcome email delivery failed"); }
    }
    return reply.send({ verified: true, email: user.email });
  });

  app.post("/api/auth/resend-verification", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = emailOnlySchema.safeParse(request.body);
    const email = parsed.success ? parsed.data.email.trim().toLowerCase() : "";
    const generic = { message: "If this profile needs verification, a fresh link has been sent." };
    if (!emailService.configured && !config.logAuthLinks) return reply.code(503).send({ error: "Email verification is not configured yet. Please try again later." });
    if (!isValidEmailAddress(email)) return reply.send(generic);
    const user = db.prepare(`SELECT id,name,email,email_verified AS emailVerified,
      email_verification_sent_at AS sentAt FROM users WHERE email=? COLLATE NOCASE LIMIT 1`).get(email) as (Pick<UserRow, "id" | "name" | "email"> & { emailVerified: number; sentAt: string | null }) | undefined;
    if (!user || user.emailVerified) return reply.send(generic);
    const sentAt = user.sentAt ? Date.parse(user.sentAt) : 0;
    if (Number.isFinite(sentAt) && Date.now() - sentAt < 60_000) return reply.send(generic);
    const token = randomBytes(32).toString("hex");
    const now = new Date();
    const updated = db.prepare(`UPDATE users SET email_verification_token_hash=?,
      email_verification_expires_at=?,email_verification_sent_at=? WHERE id=? AND email_verified=0`)
      .run(tokenHash(token), new Date(now.getTime() + 24 * 60 * 60_000).toISOString(), now.toISOString(), user.id);
    if (updated.changes) {
      const fullUser = getUserById(user.id);
      if (fullUser) await sendVerification(fullUser, token, request);
    }
    return reply.send(generic);
  });

  app.post("/api/auth/request-password-reset", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = emailOnlySchema.safeParse(request.body);
    const email = parsed.success ? parsed.data.email.trim().toLowerCase() : "";
    const generic = { message: "If a verified Cognify profile exists for that address, a password reset link has been sent." };
    if (!emailService.configured && !config.logAuthLinks) return reply.code(503).send({ error: "Password reset email is not configured yet. Please try again later." });
    if (!isValidEmailAddress(email)) return reply.send(generic);
    const user = db.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE AND email_verified=1 LIMIT 1").get(email) as { id: string } | undefined;
    if (!user) return reply.send(generic);
    const existing = db.prepare("SELECT sent_at AS sentAt FROM password_resets WHERE user_id=?").get(user.id) as { sentAt: string } | undefined;
    const sentAt = existing?.sentAt ? Date.parse(existing.sentAt) : 0;
    if (Number.isFinite(sentAt) && Date.now() - sentAt < 60_000) return reply.send(generic);
    const fullUser = getUserById(user.id);
    if (!fullUser) return reply.send(generic);
    const token = randomBytes(32).toString("hex");
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO password_resets(user_id,token_hash,expires_at,sent_at) VALUES(?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,sent_at=excluded.sent_at`)
      .run(user.id, tokenHash(token), new Date(Date.now() + 60 * 60_000).toISOString(), now);
    try {
      const status = await sendPasswordResetEmail(fullUser, token);
      if (status !== "sent" && status !== "logged") db.prepare("DELETE FROM password_resets WHERE user_id=? AND token_hash=?").run(user.id, tokenHash(token));
    } catch (error) {
      if (!config.logAuthLinks) db.prepare("DELETE FROM password_resets WHERE user_id=? AND token_hash=?").run(user.id, tokenHash(token));
      request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "Password reset email delivery failed");
    }
    return reply.send(generic);
  });

  app.post("/api/auth/reset-password", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const parsed = z.object({ token: z.string(), password: z.string() }).safeParse(request.body);
    if (!parsed.success || !verificationTokenValid(parsed.data.token)) return badRequest(reply, "This password reset link is invalid or expired. Request a new one.");
    const { token, password } = parsed.data;
    if (password.length < 10 || password.length > 128) return badRequest(reply, "Choose a password between 10 and 128 characters.");
    const hash = tokenHash(token);
    const now = new Date().toISOString();
    const reset = db.prepare(`SELECT u.id,u.email FROM password_resets r JOIN users u ON u.id=r.user_id
      WHERE r.token_hash=? AND r.expires_at>? AND u.email_verified=1 LIMIT 1`).get(hash, now) as { id: string; email: string } | undefined;
    if (!reset) return badRequest(reply, "This password reset link is invalid or expired. Request a new one.");
    const salt = randomBytes(16).toString("hex");
    const passwordHash = await passwordDigest(password, salt);
    db.exec("BEGIN IMMEDIATE");
    try {
      const current = db.prepare("SELECT user_id FROM password_resets WHERE user_id=? AND token_hash=? AND expires_at>?").get(reset.id, hash, new Date().toISOString());
      if (!current) {
        db.exec("ROLLBACK");
        return badRequest(reply, "This password reset link is invalid or expired. Request a new one.");
      }
      db.prepare("UPDATE users SET salt=?,password_hash=? WHERE id=?").run(salt, passwordHash.toString("hex"), reset.id);
      db.prepare("DELETE FROM password_resets WHERE user_id=?").run(reset.id);
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(reset.id);
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* transaction already closed */ }
      throw error;
    }
    clearSession(request, reply);
    return reply.send({ reset: true, email: reset.email });
  });

  app.post("/api/auth/change-temporary-password", { bodyLimit: MAX_BODY_BYTES, config: { rateLimit: setRateLimit() } }, async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to continue." });
    if (!user.mustChangePassword) return badRequest(reply, "A temporary password change is not required.");
    const parsed = z.object({ newPassword: z.string() }).safeParse(request.body);
    if (!parsed.success) return badRequest(reply, "Your new password must be between 10 and 128 characters.");
    const { newPassword } = parsed.data;
    if (newPassword.length < 10 || newPassword.length > 128) return badRequest(reply, "Your new password must be between 10 and 128 characters.");
    const oldHash = await passwordDigest(newPassword, user.salt);
    if (passwordMatches(user, oldHash)) return badRequest(reply, "Choose a password different from your temporary password.");
    const salt = randomBytes(16).toString("hex");
    const passwordHash = await passwordDigest(newPassword, salt);
    db.prepare("UPDATE users SET salt=?,password_hash=?,must_change_password=0 WHERE id=? AND must_change_password=1")
      .run(salt, passwordHash.toString("hex"), user.id);
    const updated = getUserById(user.id);
    return reply.send({ passwordChanged: true, profile: updated ? getProfile(updated) : null });
  });
};
