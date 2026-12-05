import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { db, getSetting, setSetting } from "../database.js";
import { isSecureRequest } from "../plugins/auth.js";
import { paymentProvider } from "../services/payment.js";

const adminCookieName = "cognify_admin";
const adminGrantSeconds = 30 * 60;
const attemptWindowMs = 15 * 60_000;
const failedUnlocksAllowed = 5;
const unlockAttempts = new Map<string, { startedAt: number; count: number }>();

const settingsSchema = z.object({
  freeUsageLimit: z.number().int().min(1).max(1_000),
  premiumPriceNgn: z.number().int().min(50).max(10_000_000),
});
const userAccessSchema = z.object({
  action: z.enum(["suspend", "restore"]),
  reason: z.string().max(180).optional(),
});

function isConfiguredAdmin(request: FastifyRequest): boolean {
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return Boolean(configuredEmail && request.authUser?.email.trim().toLowerCase() === configuredEmail);
}

function hasAdminGrant(request: FastifyRequest): boolean {
  const key = process.env.ADMIN_ACCESS_KEY || "";
  const token = request.cookies?.[adminCookieName] || "";
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined || key.length < 32 || !request.authUser) return false;

  const expected = createHmac("sha256", key).update(payload).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) return false;

  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { userId?: unknown; expiresAt?: unknown };
    return grant.userId === request.authUser.id
      && typeof grant.expiresAt === "number"
      && Number.isFinite(grant.expiresAt)
      && grant.expiresAt > Date.now();
  } catch {
    return false;
  }
}

function adminAuthorized(request: FastifyRequest): boolean {
  return isConfiguredAdmin(request) && hasAdminGrant(request);
}

function freeUsageLimit(): number {
  return Math.max(1, Number.parseInt(getSetting("free_usage_limit") || "15", 10) || 15);
}

function premiumPriceMinor(): number {
  return Math.max(5_000, Number.parseInt(getSetting("premium_price_minor") || "320000", 10) || 320_000);
}

function adminSettings() {
  return {
    freeUsageLimit: freeUsageLimit(),
    premiumPriceNgn: premiumPriceMinor() / 100,
    paymentConfigured: paymentProvider.configured,
  };
}

function attemptsAllowed(request: FastifyRequest): boolean {
  const now = Date.now();
  const address = request.ip || request.socket.remoteAddress || "local";
  const entry = unlockAttempts.get(address);
  if (!entry || now - entry.startedAt >= attemptWindowMs) {
    unlockAttempts.set(address, { startedAt: now, count: 0 });
    return true;
  }
  return entry.count < failedUnlocksAllowed;
}

function recordUnlockFailure(request: FastifyRequest): void {
  const now = Date.now();
  const address = request.ip || request.socket.remoteAddress || "local";
  const entry = unlockAttempts.get(address);
  if (!entry || now - entry.startedAt >= attemptWindowMs) unlockAttempts.set(address, { startedAt: now, count: 1 });
  else entry.count += 1;
  if (unlockAttempts.size > 1_000) {
    for (const [key, attempt] of unlockAttempts) if (now - attempt.startedAt >= attemptWindowMs) unlockAttempts.delete(key);
  }
}

function createAdminGrant(request: FastifyRequest): string {
  const payload = Buffer.from(JSON.stringify({
    userId: request.authUser!.id,
    expiresAt: Date.now() + adminGrantSeconds * 1000,
  })).toString("base64url");
  const signature = createHmac("sha256", process.env.ADMIN_ACCESS_KEY || "").update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function noStore(reply: { header: (name: string, value: string) => unknown }): void {
  reply.header("Cache-Control", "no-store");
}

function sendDenied(reply: { code: (status: number) => { send: (payload: unknown) => unknown } }): unknown {
  return reply.code(403).send({ error: "Sign in with the configured admin account and enter the correct access key." });
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: { key?: unknown } }>("/api/admin/unlock", async (request, reply) => {
    noStore(reply);
    if (!attemptsAllowed(request)) return reply.code(429).send({ error: "Too many admin unlock attempts. Wait 15 minutes before trying again." });

    const expected = process.env.ADMIN_ACCESS_KEY || "";
    const provided = typeof request.body?.key === "string" && request.body.key.length <= 512 ? request.body.key : "";
    const expectedDigest = createHash("sha256").update(expected).digest();
    const providedDigest = createHash("sha256").update(provided).digest();
    const keyMatches = timingSafeEqual(expectedDigest, providedDigest);
    if (!isConfiguredAdmin(request) || expected.length < 32 || !keyMatches) {
      recordUnlockFailure(request);
      return sendDenied(reply);
    }

    unlockAttempts.delete(request.ip || request.socket.remoteAddress || "local");
    reply.setCookie(adminCookieName, createAdminGrant(request), {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: isSecureRequest(request),
      maxAge: adminGrantSeconds,
    });
    return reply.send({ unlocked: true });
  });

  app.get("/api/admin/overview", async (request, reply) => {
    noStore(reply);
    if (!adminAuthorized(request)) return sendDenied(reply);

    const users = db.prepare(`SELECT u.id,u.name,u.email,
      CASE WHEN u.account_category='school' AND u.account_type='school_student' THEN 'school_student'
        ELSE u.account_category END AS accountType,u.current_plan AS plan,
      CASE WHEN u.current_plan='premium' THEN (
        SELECT COUNT(*) FROM usage_records r
        WHERE r.user_id=u.id AND r.status='consumed' AND r.consumed_at>=u.usage_period_started_at
      ) ELSE u.usage_used END AS usageUsed,
      u.usage_reset_at AS usageResetAt,u.subscription_status AS subscriptionStatus,
      u.subscription_started_at AS subscriptionStartedAt,u.subscription_expires_at AS subscriptionExpiresAt,
      u.suspended_at AS suspendedAt,u.suspension_reason AS suspensionReason,u.created_at AS createdAt
      FROM users u ORDER BY u.created_at DESC`).all();

    const payments = db.prepare(`SELECT * FROM (
      SELECT p.provider_reference AS reference,u.name,u.email,p.amount_minor AS amountMinor,p.currency,p.status,
        p.channel,p.paid_at AS paidAt,p.created_at AS createdAt,'individual' AS product
      FROM payments p JOIN users u ON u.id=p.user_id
      UNION ALL
      SELECT p.provider_reference AS reference,w.school_name AS name,u.email,p.amount_minor AS amountMinor,p.currency,p.status,
        p.channel,p.paid_at AS paidAt,p.created_at AS createdAt,'school' AS product
      FROM school_payments p JOIN school_workspaces w ON w.id=p.workspace_id JOIN users u ON u.id=w.owner_user_id
    ) ORDER BY createdAt DESC LIMIT 100`).all();

    const activeSubscriptions = db.prepare(`SELECT * FROM (
      SELECT s.provider_subscription_id AS id,u.name,u.email,s.status,s.amount_minor AS amountMinor,s.currency,
        s.started_at AS startedAt,s.expires_at AS expiresAt,s.cancel_at_period_end AS cancelAtPeriodEnd,'individual' AS product
      FROM subscriptions s JOIN users u ON u.id=s.user_id
      WHERE s.status IN ('active','non-renewing','attention') AND s.expires_at>?
      UNION ALL
      SELECT COALESCE(s.provider_subscription_id,s.id) AS id,w.school_name AS name,u.email,s.status,s.amount_minor AS amountMinor,s.currency,
        s.started_at AS startedAt,s.expires_at AS expiresAt,s.cancel_at_period_end AS cancelAtPeriodEnd,'school' AS product
      FROM school_subscriptions s JOIN school_workspaces w ON w.id=s.workspace_id JOIN users u ON u.id=w.owner_user_id
      WHERE s.status IN ('active','non-renewing','attention') AND s.expires_at>?
    ) ORDER BY expiresAt`).all(new Date().toISOString(), new Date().toISOString());

    return reply.send({ settings: adminSettings(), users, payments, activeSubscriptions });
  });

  app.post<{ Body: unknown }>("/api/admin/settings", async (request, reply) => {
    noStore(reply);
    if (!adminAuthorized(request)) return sendDenied(reply);
    const parsed = settingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Set the free limit between 1 and 1,000 and the monthly price between ₦50 and ₦10,000,000." });

    const newMinor = parsed.data.premiumPriceNgn * 100;
    const changedPrice = newMinor !== premiumPriceMinor();
    setSetting("free_usage_limit", String(parsed.data.freeUsageLimit));
    setSetting("premium_price_minor", String(newMinor));
    if (changedPrice) setSetting("paystack_plan_code", "");
    return reply.send({ settings: adminSettings() });
  });

  app.post<{ Params: { userId: string }; Body: unknown }>("/api/admin/users/:userId/access", async (request, reply) => {
    noStore(reply);
    if (!adminAuthorized(request)) return sendDenied(reply);
    const userId = z.string().uuid().safeParse(request.params.userId);
    const body = userAccessSchema.safeParse(request.body);
    if (!userId.success || !body.success || !db.prepare("SELECT 1 FROM users WHERE id=?").get(userId.data)) {
      return reply.code(400).send({ error: "Choose a valid user and an access action." });
    }
    if (userId.data === request.authUser!.id && body.data.action === "suspend") {
      return reply.code(400).send({ error: "You can't suspend your own admin account." });
    }

    const suspended = body.data.action === "suspend";
    const reason = (body.data.reason || "").trim().slice(0, 180) || "Manually paused by an administrator.";
    db.prepare("UPDATE users SET suspended_at=?,suspension_reason=? WHERE id=?")
      .run(suspended ? new Date().toISOString() : null, suspended ? reason : null, userId.data);
    return reply.send({ updated: true });
  });
}
