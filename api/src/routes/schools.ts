import { randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { db, getSetting, getUserByEmail, setSetting } from "../database.js";
import { isValidEmailAddress } from "../lib/validation.js";
import { paymentProvider, type PaystackTransaction } from "../services/payment.js";

const annualDefaultMinor = 7_500_000;
const studentLimit = 50;
const schoolNameSchema = z.object({ schoolName: z.string().trim().min(2).max(100).transform((value) => value.replace(/\s+/g, " ")) });
const studentSchema = z.object({
  name: z.string().trim().min(1).max(40).transform((value) => value.replace(/\s+/g, " ")),
  email: z.string().trim().toLowerCase().refine(isValidEmailAddress, "Enter a valid email address."),
});
const accessSchema = z.object({ action: z.enum(["activate", "deactivate"]) });

function passwordDigest(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

function premiumPlusPriceMinor(): number {
  return Math.max(annualDefaultMinor, Number.parseInt(getSetting("premium_plus_price_minor") || String(annualDefaultMinor), 10) || annualDefaultMinor);
}

function updateExpiredSchoolSubscriptions(): void {
  const now = new Date().toISOString();
  const expired = db.prepare(`SELECT id,workspace_id AS workspaceId FROM school_subscriptions
    WHERE status IN ('active','non-renewing','attention') AND expires_at IS NOT NULL AND expires_at<=?`).all(now) as Array<{ id: string; workspaceId: string }>;
  for (const subscription of expired) {
    db.prepare("UPDATE school_subscriptions SET status='expired',updated_at=? WHERE id=?").run(now, subscription.id);
    db.prepare("UPDATE school_workspaces SET status='suspended',updated_at=? WHERE id=? AND status!='cancelled'").run(now, subscription.workspaceId);
  }
}

function getOwnedWorkspace(userId: string): { id: string; owner_user_id: string; school_name: string; status: string; created_at: string } | undefined {
  return db.prepare("SELECT id,owner_user_id,school_name,status,created_at FROM school_workspaces WHERE owner_user_id=? LIMIT 1")
    .get(userId) as { id: string; owner_user_id: string; school_name: string; status: string; created_at: string } | undefined;
}

function schoolSummary(workspaceId: string) {
  updateExpiredSchoolSubscriptions();
  const workspace = db.prepare("SELECT id,school_name AS schoolName,status,created_at AS createdAt FROM school_workspaces WHERE id=?")
    .get(workspaceId) as { id: string; schoolName: string; status: string; createdAt: string } | undefined;
  if (!workspace) return null;
  const subscription = db.prepare(`SELECT status,amount_minor AS amountMinor,currency,started_at AS startedAt,
    expires_at AS expiresAt,cancel_at_period_end AS cancelAtPeriodEnd FROM school_subscriptions
    WHERE workspace_id=? ORDER BY created_at DESC LIMIT 1`).get(workspaceId) as {
      status: string; amountMinor: number; currency: string; startedAt: string | null; expiresAt: string | null; cancelAtPeriodEnd: number;
    } | undefined;
  const activeStudents = Number((db.prepare("SELECT COUNT(*) AS count FROM school_members WHERE workspace_id=? AND status='active'").get(workspaceId) as { count: number }).count);
  return { ...workspace, subscription: subscription || null, activeStudents, studentLimit, annualPriceNgn: premiumPlusPriceMinor() / 100 };
}

function randomTemporaryPassword(): string {
  return `${randomBytes(9).toString("base64url")}aA1!`;
}

function parseObjectJson(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(typeof value === "string" ? value : "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

function countField(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function activeDayCount(value: unknown): number {
  if (Array.isArray(value)) return new Set(value.filter((day) => typeof day === "string")).size;
  return countField(value);
}

let schoolPlanPromise: Promise<string> | null = null;
async function ensureSchoolPlan(): Promise<string> {
  const configuredCode = process.env.PAYSTACK_PREMIUM_PLUS_PLAN_CODE?.trim() || "";
  const storedCode = getSetting("paystack_premium_plus_plan_code")
    || getSetting("premium_plus_paystack_plan_code")
    || "";
  const storedMode = getSetting("paystack_premium_plus_plan_mode")
    || getSetting("premium_plus_paystack_plan_mode")
    || "";
  if (configuredCode && paymentProvider.configured) return configuredCode;
  if (storedCode && paymentProvider.mode && storedMode === paymentProvider.mode) return storedCode;
  if (!paymentProvider.configured) throw new Error("Paystack is not configured for this environment.");
  if (!schoolPlanPromise) {
    schoolPlanPromise = (async () => {
      const amount = premiumPlusPriceMinor();
      const plan = await paymentProvider.createAnnualSchoolPlan(amount);
      if (!plan.plan_code || Number(plan.amount) !== amount || plan.currency !== "NGN") throw new Error("Paystack returned a plan with a mismatched amount or currency.");
      setSetting("paystack_premium_plus_plan_code", plan.plan_code);
      setSetting("paystack_premium_plus_plan_mode", paymentProvider.mode || "");
      return plan.plan_code;
    })();
  }
  try { return await schoolPlanPromise; }
  finally { schoolPlanPromise = null; }
}

function annualExpiry(subscription: PaystackTransaction["subscription"], startedAt: string): string {
  const candidate = subscription?.next_payment_date || subscription?.expires_at || subscription?.period_end;
  const parsed = candidate ? Date.parse(candidate) : NaN;
  if (Number.isFinite(parsed) && parsed > Date.now()) return new Date(parsed).toISOString();
  const start = Date.parse(startedAt);
  return new Date((Number.isFinite(start) ? start : Date.now()) + 365 * 24 * 60 * 60_000).toISOString();
}

function eventSubscriptionCode(data: Record<string, unknown>): string | null {
  const nested = data.subscription && typeof data.subscription === "object" ? data.subscription as Record<string, unknown> : null;
  const code = nested?.subscription_code || data.subscription_code;
  return typeof code === "string" && code ? code : null;
}

/** Verify each school payment against Paystack before activating the workspace. */
export async function applySchoolChargeSuccess(data: Record<string, unknown>): Promise<boolean> {
  const reference = typeof data.reference === "string" ? data.reference : "";
  if (!reference) return false;
  const payment = db.prepare("SELECT * FROM school_payments WHERE provider_reference=? AND provider='paystack'").get(reference) as {
    id: string; workspace_id: string; subscription_id: string | null; amount_minor: number; currency: string; status: string;
  } | undefined;
  if (payment?.status === "succeeded") return true;
  const hintedCode = eventSubscriptionCode(data);
  const knownSubscription = hintedCode
    ? db.prepare("SELECT * FROM school_subscriptions WHERE provider_subscription_id=?").get(hintedCode) as Record<string, unknown> | undefined
    : undefined;
  if (!payment && !knownSubscription) return false;
  const verified = await paymentProvider.verifyTransaction(reference);
  if (verified.status !== "success" || verified.reference !== reference) throw new Error("Paystack did not confirm the Premium Plus payment.");
  const code = verified.subscription?.subscription_code || hintedCode;
  let subscription = payment?.subscription_id
    ? db.prepare("SELECT * FROM school_subscriptions WHERE id=?").get(payment.subscription_id) as Record<string, unknown> | undefined
    : knownSubscription;
  if (!subscription && code) subscription = db.prepare("SELECT * FROM school_subscriptions WHERE provider_subscription_id=?").get(code) as Record<string, unknown> | undefined;
  if (!payment && !subscription) return false;
  const workspaceId = String(payment?.workspace_id || subscription?.workspace_id || "");
  if (!workspaceId) return false;
  const expectedAmount = Number(payment?.amount_minor || subscription?.amount_minor || premiumPlusPriceMinor());
  if (Number(verified.amount) !== expectedAmount || verified.currency !== "NGN") {
    if (payment) db.prepare("UPDATE school_payments SET status='review_required',verification_status='amount_mismatch',updated_at=? WHERE id=?")
      .run(new Date().toISOString(), payment.id);
    return true;
  }
  if (!code) throw new Error("Paystack subscription details are not ready yet.");
  const now = new Date().toISOString();
  const startedAt = verified.paid_at && Number.isFinite(Date.parse(verified.paid_at)) ? new Date(verified.paid_at).toISOString() : now;
  const expiresAt = annualExpiry(verified.subscription, startedAt);
  const customerCode = verified.customer?.customer_code || null;
  const planCode = verified.plan?.plan_code || String(subscription?.provider_plan_code || getSetting("paystack_premium_plus_plan_code") || getSetting("premium_plus_paystack_plan_code") || "") || null;
  const emailToken = verified.subscription?.email_token || String(subscription?.provider_email_token || "") || null;

  db.exec("BEGIN IMMEDIATE");
  try {
    const currentPayment = payment ? db.prepare("SELECT status FROM school_payments WHERE id=?").get(payment.id) as { status: string } | undefined : undefined;
    if (currentPayment?.status === "succeeded") { db.exec("COMMIT"); return true; }
    if (!subscription) {
      const id = randomUUID();
      db.prepare(`INSERT INTO school_subscriptions(id,workspace_id,provider,provider_subscription_id,provider_customer_id,
        provider_plan_code,provider_email_token,status,amount_minor,currency,started_at,expires_at,created_at,updated_at)
        VALUES(?,?,'paystack',?,?,?,?, 'active',?,'NGN',?,?,?,?)`)
        .run(id, workspaceId, code, customerCode, planCode, emailToken, expectedAmount, startedAt, expiresAt, now, now);
      subscription = db.prepare("SELECT * FROM school_subscriptions WHERE id=?").get(id) as Record<string, unknown>;
    } else {
      db.prepare(`UPDATE school_subscriptions SET provider_subscription_id=COALESCE(?,provider_subscription_id),
        provider_customer_id=COALESCE(?,provider_customer_id),provider_plan_code=COALESCE(?,provider_plan_code),
        provider_email_token=COALESCE(?,provider_email_token),status='active',started_at=COALESCE(started_at,?),expires_at=?,updated_at=?
        WHERE id=?`)
        .run(code, customerCode, planCode, emailToken, startedAt, expiresAt, now, String(subscription.id));
      subscription = db.prepare("SELECT * FROM school_subscriptions WHERE id=?").get(String(subscription.id)) as Record<string, unknown>;
    }
    if (payment) {
      db.prepare(`UPDATE school_payments SET status='succeeded',provider_transaction_id=?,channel=?,paid_at=?,
        verification_status='provider_verified',subscription_id=?,updated_at=? WHERE id=?`)
        .run(String(verified.id || ""), verified.channel || null, startedAt, String(subscription.id), now, payment.id);
    } else {
      db.prepare(`INSERT OR IGNORE INTO school_payments(id,workspace_id,subscription_id,provider,provider_reference,
        provider_transaction_id,amount_minor,currency,status,channel,paid_at,verification_status,created_at,updated_at)
        VALUES(?,?,?,'paystack',?,?,?,'NGN','succeeded',?,?,'provider_verified',?,?)`)
        .run(randomUUID(), workspaceId, String(subscription.id), reference, String(verified.id || ""), expectedAmount,
          verified.channel || null, startedAt, now, now);
    }
    db.prepare("UPDATE school_workspaces SET status='active',updated_at=? WHERE id=?").run(now, workspaceId);
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
    throw error;
  }
  return true;
}

export const schoolRoutes = async (app: FastifyInstance): Promise<void> => {
  app.post("/api/schools/workspace", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in before creating a school workspace." });
    if (user.accountType !== "school_admin") return reply.code(403).send({ error: "Only school administrator accounts can create a workspace." });
    if (!user.emailVerified) return reply.code(403).send({ error: "Verify your email before creating a school workspace." });
    const parsed = schoolNameSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Enter a school or organisation name between 2 and 100 characters." });
    const existing = getOwnedWorkspace(user.id);
    if (existing) return reply.code(409).send({ error: "You already own a school workspace.", workspace: schoolSummary(existing.id) });
    const now = new Date().toISOString();
    const id = randomUUID();
    db.prepare("INSERT INTO school_workspaces(id,owner_user_id,school_name,status,created_at,updated_at) VALUES(?,?,?,'pending',?,?)")
      .run(id, user.id, parsed.data.schoolName, now, now);
    return reply.code(201).send({ workspace: schoolSummary(id) });
  });

  app.get("/api/schools/status", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to view Premium Plus." });
    const workspace = getOwnedWorkspace(user.id);
    if (workspace) return reply.send({ role: "admin", workspace: schoolSummary(workspace.id) });
    const member = db.prepare(`SELECT w.id AS workspaceId,w.school_name AS schoolName,w.status AS workspaceStatus,
      m.status AS memberStatus FROM school_members m JOIN school_workspaces w ON w.id=m.workspace_id
      WHERE m.user_id=? LIMIT 1`).get(user.id) as { workspaceId: string; schoolName: string; workspaceStatus: string; memberStatus: string } | undefined;
    if (member) {
      updateExpiredSchoolSubscriptions();
      const current = db.prepare("SELECT status FROM school_workspaces WHERE id=?").get(member.workspaceId) as { status: string } | undefined;
      return reply.send({ role: "student", school: { ...member, workspaceStatus: current?.status || "suspended" } });
    }
    return reply.send({ role: null, workspace: null });
  });

  app.post("/api/schools/checkout", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in before purchasing Premium Plus." });
    const workspace = getOwnedWorkspace(user.id);
    if (!workspace) return reply.code(404).send({ error: "Create your school workspace before checkout." });
    updateExpiredSchoolSubscriptions();
    const summary = schoolSummary(workspace.id);
    const subscription = summary?.subscription;
    if (workspace.status === "active" && subscription && ["active", "non-renewing", "attention"].includes(subscription.status)
      && subscription.expiresAt && Date.parse(subscription.expiresAt) > Date.now()) {
      return reply.code(409).send({ error: "Premium Plus is already active for this workspace.", workspace: summary });
    }
    if (!paymentProvider.configured) return reply.code(503).send({ error: "Paystack is not configured for this environment." });
    let baseUrl: URL;
    try { baseUrl = new URL(process.env.APP_URL?.trim() || process.env.PUBLIC_APP_URL?.trim() || config.publicAppOrigin); }
    catch { return reply.code(500).send({ error: "Set APP_URL before opening checkout." }); }
    if (baseUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(baseUrl.hostname)) {
      return reply.code(500).send({ error: "Public APP_URL must use HTTPS." });
    }
    let planCode: string;
    try { planCode = await ensureSchoolPlan(); }
    catch { return reply.code(502).send({ error: "Cognify could not prepare the Premium Plus annual plan." }); }
    const now = new Date().toISOString();
    const reference = `cognify_plus_${randomUUID().replaceAll("-", "")}`;
    const amount = premiumPlusPriceMinor();
    const subscriptionId = randomUUID();
    db.exec("BEGIN IMMEDIATE");
    try {
      const pending = db.prepare(`SELECT id FROM school_payments WHERE workspace_id=? AND status='pending' AND created_at>? LIMIT 1`)
        .get(workspace.id, new Date(Date.now() - 30 * 60_000).toISOString());
      if (pending) { db.exec("ROLLBACK"); return reply.code(409).send({ error: "A school checkout is already pending. Finish it or wait 30 minutes." }); }
      db.prepare(`INSERT INTO school_subscriptions(id,workspace_id,provider,provider_plan_code,status,amount_minor,currency,created_at,updated_at)
        VALUES(?,?,'paystack',?,'pending',?,'NGN',?,?)`).run(subscriptionId, workspace.id, planCode, amount, now, now);
      db.prepare(`INSERT INTO school_payments(id,workspace_id,subscription_id,provider,provider_reference,amount_minor,currency,status,created_at,updated_at)
        VALUES(?,?,?,'paystack',?,?,'NGN','pending',?,?)`).run(randomUUID(), workspace.id, subscriptionId, reference, amount, now, now);
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
      throw error;
    }
    const callback = new URL("/payment/success", baseUrl);
    callback.searchParams.set("reference", reference);
    callback.searchParams.set("product", "school");
    try {
      const checkout = await paymentProvider.initializeSchoolSubscription({ email: user.email, planCode, reference, callbackUrl: callback.toString(), adminUserId: user.id, workspaceId: workspace.id });
      if (!checkout.authorization_url || !/^https:\/\/(?:checkout\.)?paystack\.com\//i.test(checkout.authorization_url)) throw new Error("Paystack did not return a valid checkout URL.");
      return reply.send({ authorizationUrl: checkout.authorization_url, reference, amountNgn: amount / 100, interval: "annually" });
    } catch {
      db.prepare("UPDATE school_payments SET status='failed',updated_at=? WHERE provider_reference=? AND status='pending'")
        .run(new Date().toISOString(), reference);
      return reply.code(502).send({ error: "Cognify could not open Premium Plus checkout." });
    }
  });

  app.get("/api/schools/checkout-status", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to verify school payment." });
    const workspace = getOwnedWorkspace(user.id);
    if (!workspace) return reply.code(404).send({ error: "School workspace not found." });
    const reference = (request.query as { reference?: unknown } | undefined)?.reference;
    if (typeof reference !== "string" || !/^[A-Za-z0-9_.=-]{8,100}$/.test(reference)) return reply.code(400).send({ error: "A valid payment reference is required." });
    const payment = db.prepare("SELECT * FROM school_payments WHERE provider_reference=? AND workspace_id=?").get(reference, workspace.id) as { id: string; status: string } | undefined;
    if (!payment) return reply.code(404).send({ error: "That school payment was not found." });
    if (payment.status === "pending" && paymentProvider.configured) {
      try { await applySchoolChargeSuccess({ reference }); }
      catch { /* Paystack may still be processing the charge. */ }
    }
    const current = db.prepare("SELECT status,verification_status AS verificationStatus FROM school_payments WHERE id=?").get(payment.id);
    return reply.header("Cache-Control", "no-store").send({ ...current as object, workspace: schoolSummary(workspace.id) });
  });

  app.get("/api/schools/students", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to manage students." });
    const workspace = getOwnedWorkspace(user.id);
    if (!workspace) return reply.code(404).send({ error: "Create a school workspace first." });
    const rows = db.prepare(`SELECT u.id,u.name,u.email,m.status,m.created_at AS joinedAt,m.updated_at AS updatedAt,
      m.deactivated_at AS deactivatedAt,
      (SELECT COUNT(*) FROM school_activity a WHERE a.student_user_id=u.id AND a.workspace_id=m.workspace_id) AS activityCount,
      (SELECT MAX(created_at) FROM school_activity a WHERE a.student_user_id=u.id AND a.workspace_id=m.workspace_id) AS lastActiveAt,
      sw.progress_json AS progressJson,sw.updated_at AS progressUpdatedAt
      FROM school_members m JOIN users u ON u.id=m.user_id LEFT JOIN study_workspaces sw ON sw.user_id=u.id
      WHERE m.workspace_id=? ORDER BY u.name COLLATE NOCASE`).all(workspace.id) as Array<Record<string, unknown>>;
    const students = rows.map((row) => {
      const progress = parseObjectJson(row.progressJson);
      const quiz = parseObjectJson(progress.quiz);
      return {
        id: row.id, name: row.name, email: row.email, status: row.status, joinedAt: row.joinedAt,
        updatedAt: row.updatedAt, deactivatedAt: row.deactivatedAt, activityCount: countField(row.activityCount),
        lastActiveAt: row.lastActiveAt, progressUpdatedAt: row.progressUpdatedAt,
        progress: {
          activeDays: activeDayCount(progress.activeDays),
          quiz: { answered: countField(quiz.answered), correct: countField(quiz.correct) },
          completedLessons: Array.isArray(progress.completedLessons) ? new Set(progress.completedLessons.filter((item) => typeof item === "string")).size : countField(progress.completedLessons),
        },
      };
    });
    return reply.send({ students, workspace: schoolSummary(workspace.id) });
  });

  app.post("/api/schools/students", async (request, reply) => {
    const admin = request.authUser;
    if (!admin) return reply.code(401).send({ error: "Sign in as the school administrator." });
    const workspace = getOwnedWorkspace(admin.id);
    if (!workspace) return reply.code(404).send({ error: "Create a school workspace first." });
    updateExpiredSchoolSubscriptions();
    if (getOwnedWorkspace(admin.id)?.status !== "active") return reply.code(403).send({ error: "Activate or renew Premium Plus before adding students." });
    const parsed = studentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Enter a student name (1–40 characters) and valid email address." });
    if (getUserByEmail(parsed.data.email)) return reply.code(409).send({ error: "That email already belongs to a Cognify account. Use a different email." });
    const now = new Date().toISOString();
    const userId = randomUUID();
    const salt = randomBytes(16).toString("hex");
    const temporaryPassword = randomTemporaryPassword();
    const hash = await passwordDigest(temporaryPassword, salt);
    const resetAt = new Date(Date.now() + config.freePeriodMs).toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (getOwnedWorkspace(admin.id)?.status !== "active") { db.exec("ROLLBACK"); return reply.code(403).send({ error: "Activate or renew Premium Plus before adding students." }); }
      const activeCount = Number((db.prepare("SELECT COUNT(*) AS count FROM school_members WHERE workspace_id=? AND status='active'").get(workspace.id) as { count: number }).count);
      if (activeCount >= studentLimit) { db.exec("ROLLBACK"); return reply.code(409).send({ error: "Your Premium Plus workspace has reached its 50 active-student limit." }); }
      if (getUserByEmail(parsed.data.email)) { db.exec("ROLLBACK"); return reply.code(409).send({ error: "That email already belongs to a Cognify account. Use a different email." }); }
      db.prepare(`INSERT INTO users(id,name,email,email_verified,level,account_type,account_category,salt,password_hash,created_at,
        usage_period_started_at,usage_reset_at,must_change_password)
        VALUES(?,?,?,1,'simple','school_student','school',?,?,?,?,?,1)`)
        .run(userId, parsed.data.name, parsed.data.email, salt, hash.toString("hex"), now, now, resetAt);
      db.prepare(`INSERT INTO school_members(id,workspace_id,user_id,added_by,status,created_at,updated_at)
        VALUES(?,?,?,?,'active',?,?)`).run(randomUUID(), workspace.id, userId, admin.id, now, now);
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
      if (error instanceof Error && error.message.includes("UNIQUE")) return reply.code(409).send({ error: "That email already belongs to a Cognify account. Use a different email." });
      throw error;
    }
    return reply.code(201).send({
      student: { id: userId, name: parsed.data.name, email: parsed.data.email, status: "active" },
      temporaryPassword,
      message: "Share these credentials securely. The student must change this password when they first sign in.",
    });
  });

  app.post("/api/schools/students/:studentId/access", async (request, reply) => {
    const admin = request.authUser;
    if (!admin) return reply.code(401).send({ error: "Sign in as the school administrator." });
    const workspace = getOwnedWorkspace(admin.id);
    if (!workspace) return reply.code(404).send({ error: "School workspace not found." });
    const studentId = (request.params as { studentId: string }).studentId;
    if (!/^[0-9a-f-]{36}$/i.test(studentId)) return reply.code(404).send({ error: "Student not found in this workspace." });
    const parsed = accessSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose activate or deactivate." });
    const member = db.prepare("SELECT id,status FROM school_members WHERE workspace_id=? AND user_id=?")
      .get(workspace.id, studentId) as { id: string; status: string } | undefined;
    if (!member) return reply.code(404).send({ error: "Student not found in this workspace." });
    updateExpiredSchoolSubscriptions();
    db.exec("BEGIN IMMEDIATE");
    try {
      const currentMember = db.prepare("SELECT id,status FROM school_members WHERE workspace_id=? AND user_id=?")
        .get(workspace.id, studentId) as { id: string; status: string } | undefined;
      if (!currentMember) { db.exec("ROLLBACK"); return reply.code(404).send({ error: "Student not found in this workspace." }); }
      if (parsed.data.action === "activate") {
        if (getOwnedWorkspace(admin.id)?.status !== "active") { db.exec("ROLLBACK"); return reply.code(403).send({ error: "Renew Premium Plus before activating students." }); }
        const activeCount = Number((db.prepare("SELECT COUNT(*) AS count FROM school_members WHERE workspace_id=? AND status='active'").get(workspace.id) as { count: number }).count);
        if (currentMember.status !== "active" && activeCount >= studentLimit) { db.exec("ROLLBACK"); return reply.code(409).send({ error: "The workspace has reached its 50 active-student limit." }); }
      }
      const now = new Date().toISOString();
      db.prepare("UPDATE school_members SET status=?,updated_at=?,deactivated_at=? WHERE id=?")
        .run(parsed.data.action === "activate" ? "active" : "inactive", now, parsed.data.action === "activate" ? null : now, currentMember.id);
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
      throw error;
    }
    const activeStudents = Number((db.prepare("SELECT COUNT(*) AS count FROM school_members WHERE workspace_id=? AND status='active'").get(workspace.id) as { count: number }).count);
    return reply.send({ updated: true, activeStudents });
  });

  app.delete("/api/schools/students/:studentId", async (request, reply) => {
    const admin = request.authUser;
    if (!admin) return reply.code(401).send({ error: "Sign in as the school administrator." });
    const workspace = getOwnedWorkspace(admin.id);
    if (!workspace) return reply.code(404).send({ error: "School workspace not found." });
    const studentId = (request.params as { studentId: string }).studentId;
    if (!/^[0-9a-f-]{36}$/i.test(studentId)) return reply.code(404).send({ error: "Student not found." });
    const removed = db.prepare("DELETE FROM school_members WHERE workspace_id=? AND user_id=?").run(workspace.id, studentId);
    if (!removed.changes) return reply.code(404).send({ error: "Student not found in this workspace." });
    db.prepare("DELETE FROM sessions WHERE user_id=?").run(studentId);
    return reply.send({ removed: true, message: "Student access was removed. Their Cognify account and learning records remain available." });
  });

  app.post("/api/schools/students/:studentId/reset-password", async (request, reply) => {
    const admin = request.authUser;
    if (!admin) return reply.code(401).send({ error: "Sign in as the school administrator." });
    const workspace = getOwnedWorkspace(admin.id);
    if (!workspace) return reply.code(404).send({ error: "School workspace not found." });
    const studentId = (request.params as { studentId: string }).studentId;
    if (!/^[0-9a-f-]{36}$/i.test(studentId)) return reply.code(404).send({ error: "Student not found." });
    const member = db.prepare("SELECT id FROM school_members WHERE workspace_id=? AND user_id=?").get(workspace.id, studentId);
    if (!member) return reply.code(404).send({ error: "Student not found." });
    const temporaryPassword = randomTemporaryPassword();
    const salt = randomBytes(16).toString("hex");
    const hash = await passwordDigest(temporaryPassword, salt);
    db.prepare("UPDATE users SET salt=?,password_hash=?,must_change_password=1 WHERE id=?").run(salt, hash.toString("hex"), studentId);
    db.prepare("DELETE FROM sessions WHERE user_id=?").run(studentId);
    return reply.send({ temporaryPassword, message: "Share this temporary password securely. The student must change it after signing in." });
  });

  app.get("/api/schools/activity", async (request, reply) => {
    const admin = request.authUser;
    if (!admin) return reply.code(401).send({ error: "Sign in as the school administrator." });
    const workspace = getOwnedWorkspace(admin.id);
    if (!workspace) return reply.code(404).send({ error: "School workspace not found." });
    const rows = db.prepare(`SELECT a.id,a.activity_type AS activityType,a.details_json AS detailsJson,a.created_at AS createdAt,
      u.id AS studentId,u.name AS studentName,u.email AS studentEmail FROM school_activity a
      JOIN users u ON u.id=a.student_user_id WHERE a.workspace_id=? ORDER BY a.created_at DESC LIMIT 200`).all(workspace.id) as Array<Record<string, unknown>>;
    const activity = rows.map((row) => ({ ...row, details: parseObjectJson(row.detailsJson), detailsJson: undefined }));
    return reply.send({ activity, workspace: schoolSummary(workspace.id) });
  });
};
