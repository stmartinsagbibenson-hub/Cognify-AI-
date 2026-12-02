import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { db, getProfile, getUserById } from "../database.js";
import { createSession } from "../plugins/auth.js";
import { cleanName } from "../lib/validation.js";
import { isPhoneSignInConfigured, normalizePhone, sendSms } from "../services/sms.js";

const OTP_MINUTES = 10;
const dailyLimit = Number.parseInt(process.env.SMS_DAILY_LIMIT || "300", 10) || 300;

function otpHash(phone: string, code: string): string {
  const key = process.env.OTP_SECRET || process.env.ADMIN_ACCESS_KEY || "cognify-otp-dev";
  return createHmac("sha256", key).update(`${phone}:${code}`).digest("hex");
}

function newPhoneUser(name: string, phone: string) {
  const now = new Date();
  const nowIso = now.toISOString();
  const id = randomUUID();
  db.prepare(`INSERT INTO users(id,name,email,email_verified,phone,level,salt,password_hash,created_at,
    usage_period_started_at,usage_reset_at) VALUES(?,?,?,1,?,'simple',?,?,?,?,?)`)
    .run(
      id,
      name,
      `phone-${phone.slice(1)}@phone.cognify.invalid`,
      phone,
      randomBytes(16).toString("hex"),
      randomBytes(64).toString("hex"),
      nowIso,
      nowIso,
      new Date(now.getTime() + config.freePeriodMs).toISOString(),
    );
  return getUserById(id);
}

export const phoneAuthRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/auth/phone/send", { bodyLimit: 65_536, config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } } }, async (request, reply) => {
    if (!isPhoneSignInConfigured()) return reply.code(503).send({ error: "Phone sign-in isn't set up yet. Please use another method." });
    const parsed = z.object({ phone: z.string() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Enter a valid phone number, for example 0801 234 5678 or +234 801 234 5678." });
    const phone = normalizePhone(parsed.data.phone);
    if (!phone) return reply.code(400).send({ error: "Enter a valid phone number, for example 0801 234 5678 or +234 801 234 5678." });
    const now = Date.now();
    db.prepare("DELETE FROM phone_otps WHERE created_at<?").run(now - 2 * 86_400_000);
    const sentToday = db.prepare("SELECT COUNT(*) AS n FROM phone_otps WHERE created_at>?").get(now - 86_400_000) as { n: number };
    if (sentToday.n >= dailyLimit) return reply.code(503).send({ error: "Phone sign-in is busy right now. Please try again later or use another method." });
    const last = db.prepare("SELECT created_at AS createdAt FROM phone_otps WHERE phone=? ORDER BY created_at DESC LIMIT 1").get(phone) as { createdAt: number } | undefined;
    if (last && now - last.createdAt < 60_000) return reply.code(429).send({ error: "Please wait a minute before asking for another code." });
    const sentThisHour = db.prepare("SELECT COUNT(*) AS n FROM phone_otps WHERE phone=? AND created_at>?").get(phone, now - 3_600_000) as { n: number };
    if (sentThisHour.n >= 3) return reply.code(429).send({ error: "Too many codes for this number. Please try again in an hour." });

    const code = String(randomInt(100_000, 1_000_000));
    const id = randomUUID();
    db.prepare("INSERT INTO phone_otps(id,phone,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)")
      .run(id, phone, otpHash(phone, code), now + OTP_MINUTES * 60_000, now);
    try {
      await sendSms(phone, `Your Cognify code is ${code}. It expires in ${OTP_MINUTES} minutes. Don't share it with anyone.`);
    } catch (error) {
      db.prepare("DELETE FROM phone_otps WHERE id=?").run(id);
      request.log.warn({ errorName: error instanceof Error ? error.name : "provider error" }, "SMS delivery failed");
      return reply.code(502).send({ error: "We couldn't send the code. Please try again." });
    }
    return reply.send({ sent: true, phone });
  });

  app.post("/api/auth/phone/verify", { bodyLimit: 65_536, config: { rateLimit: { max: 20, timeWindow: 15 * 60 * 1000 } } }, async (request, reply) => {
    const parsed = z.object({ phone: z.string(), code: z.string(), name: z.string().optional() }).safeParse(request.body);
    const phone = parsed.success ? normalizePhone(parsed.data.phone) : null;
    const code = parsed.success ? parsed.data.code.trim() : "";
    const name = parsed.success ? parsed.data.name : undefined;
    if (!phone || !/^\d{6}$/.test(code)) return reply.code(400).send({ error: "That code is invalid or expired. Request a new one." });
    const row = db.prepare(`SELECT id,code_hash AS codeHash,attempts FROM phone_otps
      WHERE phone=? AND used=0 AND expires_at>? ORDER BY created_at DESC LIMIT 1`).get(phone, Date.now()) as { id: string; codeHash: string; attempts: number } | undefined;
    if (!row || row.attempts >= 5) return reply.code(400).send({ error: "That code is invalid or expired. Request a new one." });
    db.prepare("UPDATE phone_otps SET attempts=attempts+1 WHERE id=?").run(row.id);
    const expected = Buffer.from(row.codeHash);
    const supplied = Buffer.from(otpHash(phone, code));
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      return reply.code(400).send({ error: "That code is invalid or expired. Request a new one." });
    }
    db.prepare("UPDATE phone_otps SET used=1 WHERE id=?").run(row.id);
    const existing = db.prepare("SELECT id FROM users WHERE phone=?").get(phone) as { id: string } | undefined;
    const user = existing ? getUserById(existing.id) : newPhoneUser(cleanName(name), phone);
    if (!user) return reply.code(500).send({ error: "Your phone profile couldn't be saved. Please try again." });
    createSession(request, reply, user);
    return reply.send({ profile: getProfile(user), created: !existing });
  });
};
