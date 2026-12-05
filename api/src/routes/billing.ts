import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { config } from "../config.js";
import { db, getSetting, getUserById, setSetting } from "../database.js";
import { billingSummary, usageAccessError } from "../lib/usage.js";
import { paymentProvider, type PaystackTransaction } from "../services/payment.js";
import { applySchoolChargeSuccess } from "./schools.js";

const FREE_PERIOD_MS = config.freePeriodMs;
const referencePattern = /^[A-Za-z0-9_.=-]{8,100}$/;

function freeUsageLimit(): number {
  return Math.max(1, Number.parseInt(getSetting("free_usage_limit") || "15", 10) || 15);
}

function premiumPriceMinor(): number {
  return Math.max(5_000, Number.parseInt(getSetting("premium_price_minor") || "320000", 10) || 320_000);
}

function pricingInfo() {
  const amount = premiumPriceMinor();
  const limit = freeUsageLimit();
  return {
    freeUsageLimit: limit,
    premiumPriceNgn: amount / 100,
    currency: "NGN",
    interval: "monthly",
    provider: "Paystack",
    paymentConfigured: paymentProvider.configured,
    paymentMethods: ["Cards (Visa, Mastercard, Verve where enabled)", "Nigerian bank debit where eligible"],
    freeFeatures: ["Study dashboard and planner", "Basic lessons and sample quizzes", `${limit} AI tutor, practice, and flashcard uses every 30 days`],
    premiumFeatures: ["Unlimited AI tutoring", "AI-generated practice questions and flashcards", "Monthly subscription with self-service cancellation"],
  };
}

function ensurePaystackPlan(): Promise<string> {
  const configuredCode = process.env.PAYSTACK_PLAN_CODE?.trim() || "";
  const stored = getSetting("paystack_plan_code") || "";
  if (!configuredCode && stored && paymentProvider.mode && getSetting("paystack_plan_mode") === paymentProvider.mode) return Promise.resolve(stored);
  if (!paymentProvider.configured) return Promise.reject(new Error("Paystack is not configured for this environment."));
  if (!planPromise) {
    planPromise = (async () => {
      const amount = premiumPriceMinor();
      if (configuredCode) {
        const plan = await paymentProvider.getPlan(configuredCode);
        if (!plan.plan_code || Number(plan.amount) !== amount || plan.currency !== "NGN") {
          throw new Error("The configured Paystack plan does not match Cognify’s current NGN price.");
        }
        setSetting("paystack_plan_code", plan.plan_code);
        setSetting("paystack_plan_mode", paymentProvider.mode || "");
        return plan.plan_code;
      }
      const plan = await paymentProvider.createMonthlyPlan(amount);
      if (!plan.plan_code || Number(plan.amount) !== amount || plan.currency !== "NGN") throw new Error("Paystack returned a plan that does not match Cognify’s current NGN price.");
      setSetting("paystack_plan_code", plan.plan_code);
      setSetting("paystack_plan_mode", paymentProvider.mode || "");
      return plan.plan_code;
    })();
  }
  return planPromise.finally(() => { planPromise = null; });
}

let planPromise: Promise<string> | null = null;

function nextExpiry(subscription: PaystackTransaction["subscription"], startedAt: string): string {
  const candidate = subscription?.next_payment_date || subscription?.expires_at || subscription?.period_end;
  const parsed = candidate ? Date.parse(candidate) : NaN;
  if (Number.isFinite(parsed) && parsed > Date.now()) return new Date(parsed).toISOString();
  return new Date(Date.parse(startedAt) + FREE_PERIOD_MS).toISOString();
}

function subscriptionCode(data: Record<string, unknown>): string | null {
  const nested = data.subscription && typeof data.subscription === "object" ? data.subscription as Record<string, unknown> : null;
  const code = nested?.subscription_code || data.subscription_code;
  return typeof code === "string" && code ? code : null;
}

/** Applies provider-verified data once, inside a transaction. Called by polling and webhook processing. */
export function applyVerifiedPayment(reference: string, verified: PaystackTransaction, eventData: Record<string, unknown> = {}): void {
  if (verified.status !== "success" || verified.reference !== reference) throw new Error("Paystack did not verify a successful transaction.");
  const payment = db.prepare("SELECT * FROM payments WHERE provider_reference=? AND provider='paystack'").get(reference) as {
    id: string; user_id: string; subscription_id: string | null; amount_minor: number; currency: string; status: string; created_at: string;
  } | undefined;
  let code = subscriptionCode(eventData) || verified.subscription?.subscription_code || null;
  let subscription = code
    ? db.prepare("SELECT * FROM subscriptions WHERE provider_subscription_id=?").get(code) as Record<string, unknown> | undefined
    : undefined;
  if (!payment && !subscription) return;
  if (payment && (Number(verified.amount) !== payment.amount_minor || verified.currency !== payment.currency)) {
    db.prepare("UPDATE payments SET status='review_required',verification_status='amount_mismatch',updated_at=? WHERE id=?")
      .run(new Date().toISOString(), payment.id);
    return;
  }
  if (!code && payment) {
    const pending = db.prepare("SELECT * FROM subscriptions WHERE user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1")
      .get(payment.user_id) as Record<string, unknown> | undefined;
    subscription = pending;
    code = typeof pending?.provider_subscription_id === "string" ? pending.provider_subscription_id : null;
  }
  const userId = payment?.user_id || String(subscription?.user_id || "");
  if (!userId || !code) throw new Error("Paystack subscription details are not ready yet.");
  if (!payment && subscription && (Number(verified.amount) !== Number(subscription.amount_minor) || verified.currency !== subscription.currency)) {
    throw new Error("Recurring charge amount does not match its subscription.");
  }
  const user = getUserById(userId);
  if (!user) return;
  const existingPayment = db.prepare("SELECT status FROM payments WHERE provider_reference=?").get(reference) as { status: string } | undefined;
  if (existingPayment?.status === "succeeded") return;
  const now = new Date().toISOString();
  const startedAt = verified.paid_at && Number.isFinite(Date.parse(verified.paid_at)) ? new Date(verified.paid_at).toISOString() : now;
  const verifiedSubscription = verified.subscription || {};
  const providerStatus = verifiedSubscription.status || (subscription?.status && subscription.status !== "pending" ? String(subscription.status) : "active");
  const expiresAt = nextExpiry(verifiedSubscription, startedAt);
  const customer = verified.customer as { customer_code?: string } | undefined;
  const eventCustomer = eventData.customer && typeof eventData.customer === "object" ? eventData.customer as { customer_code?: string } : undefined;
  const eventPlan = eventData.plan && typeof eventData.plan === "object" ? eventData.plan as { plan_code?: string } : undefined;
  const customerCode = customer?.customer_code || eventCustomer?.customer_code || String(subscription?.provider_customer_id || "") || null;
  const planCode = verified.plan?.plan_code || eventPlan?.plan_code || String(subscription?.provider_plan_code || getSetting("paystack_plan_code") || "") || null;
  const amount = Number(verifiedSubscription.amount || verified.amount || subscription?.amount_minor || payment?.amount_minor || premiumPriceMinor());
  const currency = verified.currency || String(subscription?.currency || "NGN");
  const emailToken = verifiedSubscription.email_token || String(subscription?.provider_email_token || "") || null;

  db.exec("BEGIN IMMEDIATE");
  try {
    if (!subscription && code) {
      const id = randomUUID();
      db.prepare(`INSERT INTO subscriptions(id,user_id,provider,provider_subscription_id,provider_customer_id,provider_plan_code,
        provider_email_token,status,amount_minor,currency,started_at,expires_at,cancel_at_period_end,created_at,updated_at)
        VALUES(?,?,'paystack',?,?,?,?,?,?,?,?,?,0,?,?)`)
        .run(id, userId, code, customerCode, planCode, emailToken, providerStatus, amount, currency, startedAt, expiresAt, now, now);
      subscription = db.prepare("SELECT * FROM subscriptions WHERE provider_subscription_id=?").get(code) as Record<string, unknown>;
    } else if (subscription) {
      db.prepare(`UPDATE subscriptions SET provider_customer_id=COALESCE(?,provider_customer_id),
        provider_plan_code=COALESCE(?,provider_plan_code),provider_email_token=COALESCE(?,provider_email_token),
        status=?,amount_minor=?,currency=?,started_at=COALESCE(started_at,?),expires_at=?,updated_at=?
        WHERE provider_subscription_id=?`)
        .run(customerCode, planCode, emailToken, providerStatus, amount, currency, startedAt, expiresAt, now, code);
      subscription = db.prepare("SELECT * FROM subscriptions WHERE provider_subscription_id=?").get(code) as Record<string, unknown>;
    }
    const subscriptionId = String(subscription?.id || payment?.subscription_id || "") || null;
    if (payment) {
      db.prepare(`UPDATE payments SET status='succeeded',provider_transaction_id=?,channel=?,paid_at=?,
        verification_status='provider_verified',subscription_id=?,updated_at=? WHERE id=?`)
        .run(String(verified.id || ""), verified.channel || null, startedAt, subscriptionId, now, payment.id);
    } else {
      db.prepare(`INSERT OR IGNORE INTO payments(id,user_id,subscription_id,provider,provider_reference,provider_transaction_id,
        amount_minor,currency,status,channel,paid_at,verification_status,created_at,updated_at)
        VALUES(?,?,?,'paystack',?,?,?,?,'succeeded',?,?,'provider_verified',?,?)`)
        .run(randomUUID(), userId, subscriptionId, reference, String(verified.id || ""), Number(verified.amount), currency,
          verified.channel || null, startedAt, now, now);
    }
    const active = ["active", "non-renewing", "attention"].includes(String(providerStatus).toLowerCase()) && Date.parse(expiresAt) > Date.now();
    const currentUser = getUserById(userId);
    if (!currentUser?.providerSubscriptionId || currentUser.providerSubscriptionId === code || currentUser.currentPlan !== "premium") {
      db.prepare(`UPDATE users SET current_plan=?,subscription_status=?,subscription_started_at=COALESCE(subscription_started_at,?),
        subscription_expires_at=?,provider_customer_id=?,provider_subscription_id=?,usage_used=0,
        usage_period_started_at=?,usage_reset_at=? WHERE id=?`)
        .run(active ? "premium" : "free", providerStatus, startedAt, expiresAt, customerCode, code, now,
          new Date(Date.now() + FREE_PERIOD_MS).toISOString(), userId);
    }
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
    throw error;
  }
}

export async function processPaystackEvent(event: { event: string; data?: Record<string, unknown> }): Promise<void> {
  const data = event.data || {};
  if (event.event === "charge.success") {
    const reference = data.reference;
    if (typeof reference !== "string") return;
    if (await applySchoolChargeSuccess(data)) return;
    const code = subscriptionCode(data);
    const payment = db.prepare("SELECT id FROM payments WHERE provider_reference=? AND provider='paystack'").get(reference);
    const subscription = code ? db.prepare("SELECT id FROM subscriptions WHERE provider_subscription_id=?").get(code) : null;
    if (!payment && !subscription) return;
    const verified = await paymentProvider.verifyTransaction(reference);
    applyVerifiedPayment(reference, verified, data);
    return;
  }
  const code = subscriptionCode(data);
  if (event.event === "subscription.create") {
    const nested = data.subscription && typeof data.subscription === "object" ? data.subscription as Record<string, unknown> : data;
    const customer = data.customer && typeof data.customer === "object" ? data.customer as Record<string, unknown> : {};
    const plan = data.plan && typeof data.plan === "object" ? data.plan as Record<string, unknown> : {};
    const email = typeof customer.email === "string" ? customer.email : "";
    const customerCode = typeof customer.customer_code === "string" ? customer.customer_code : null;
    const providerPlanCode = typeof plan.plan_code === "string" ? plan.plan_code : null;
    const providerEmailToken = typeof nested.email_token === "string" ? nested.email_token : null;
    const providerCurrency = typeof plan.currency === "string" ? plan.currency : null;
    const workspaceOwner = email ? db.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE").get(email) as { id: string } | undefined : undefined;
    const schoolWorkspace = workspaceOwner ? db.prepare("SELECT id FROM school_workspaces WHERE owner_user_id=? LIMIT 1").get(workspaceOwner.id) as { id: string } | undefined : undefined;
    const schoolSubscription = schoolWorkspace ? db.prepare("SELECT id FROM school_subscriptions WHERE workspace_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1").get(schoolWorkspace.id) as { id: string } | undefined : undefined;
    const subscriptionCodeValue = typeof nested.subscription_code === "string" ? nested.subscription_code : code;
    if (schoolSubscription && subscriptionCodeValue) {
      db.prepare(`UPDATE school_subscriptions SET provider_subscription_id=?,provider_customer_id=COALESCE(?,provider_customer_id),
        provider_plan_code=COALESCE(?,provider_plan_code),provider_email_token=COALESCE(?,provider_email_token),updated_at=? WHERE id=?`)
        .run(subscriptionCodeValue, customerCode, providerPlanCode || getSetting("paystack_premium_plus_plan_code") || getSetting("premium_plus_paystack_plan_code"), providerEmailToken, new Date().toISOString(), schoolSubscription.id);
      return;
    }
    const user = email ? db.prepare("SELECT id,provider_subscription_id AS providerSubscriptionId,current_plan AS currentPlan FROM users WHERE email=? COLLATE NOCASE").get(email) as { id: string; providerSubscriptionId: string | null; currentPlan: string } | undefined : undefined;
    const pendingPayment = user ? db.prepare("SELECT amount_minor AS amountMinor,currency FROM payments WHERE user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1").get(user.id) as { amountMinor: number; currency: string } | undefined : undefined;
    if (!user || !pendingPayment || !subscriptionCodeValue) return;
    const now = new Date().toISOString();
    const existing = db.prepare("SELECT id FROM subscriptions WHERE provider_subscription_id=?").get(subscriptionCodeValue) as { id: string } | undefined;
    if (existing) {
      db.prepare("UPDATE subscriptions SET provider_email_token=COALESCE(?,provider_email_token),provider_customer_id=COALESCE(?,provider_customer_id),provider_plan_code=COALESCE(?,provider_plan_code),updated_at=? WHERE id=?")
        .run(providerEmailToken, customerCode, providerPlanCode || getSetting("paystack_plan_code"), now, existing.id);
    } else {
      db.prepare(`INSERT INTO subscriptions(id,user_id,provider,provider_subscription_id,provider_customer_id,
        provider_plan_code,provider_email_token,status,amount_minor,currency,created_at,updated_at)
        VALUES(?,?,'paystack',?,?,?,?, 'pending',?,?,?,?)`)
        .run(randomUUID(), user.id, subscriptionCodeValue, customerCode,
          providerPlanCode || getSetting("paystack_plan_code"), providerEmailToken, pendingPayment.amountMinor,
          providerCurrency || pendingPayment.currency, now, now);
    }
    return;
  }
  if (event.event === "subscription.not_renew" || event.event === "subscription.disable" || event.event === "invoice.payment_failed") {
    if (!code) return;
    const school = db.prepare(`SELECT id,workspace_id AS workspaceId,status,expires_at AS expiresAt,
      cancel_at_period_end AS cancelAtPeriodEnd FROM school_subscriptions WHERE provider_subscription_id=?`)
      .get(code) as { id: string; workspaceId: string; status: string; expiresAt: string | null; cancelAtPeriodEnd: number } | undefined;
    if (school) {
      const nestedSchool = data.subscription && typeof data.subscription === "object" ? data.subscription as Record<string, unknown> : data;
      const nextSchoolDate = typeof nestedSchool.next_payment_date === "string" && Number.isFinite(Date.parse(nestedSchool.next_payment_date)) ? new Date(nestedSchool.next_payment_date).toISOString() : school.expiresAt;
      const schoolStatus = event.event === "subscription.not_renew" ? "non-renewing" : event.event === "invoice.payment_failed" ? "attention" : (nestedSchool.status === "complete" ? "completed" : "cancelled");
      const schoolCancelAtPeriodEnd = schoolStatus === "non-renewing" ? 1 : school.cancelAtPeriodEnd;
      const now = new Date().toISOString();
      db.prepare("UPDATE school_subscriptions SET status=?,cancel_at_period_end=?,expires_at=COALESCE(?,expires_at),updated_at=? WHERE id=?")
        .run(schoolStatus, schoolCancelAtPeriodEnd, nextSchoolDate, now, school.id);
      if (event.event === "subscription.disable" && (!nextSchoolDate || Date.parse(nextSchoolDate) <= Date.now())) {
        db.prepare("UPDATE school_workspaces SET status='suspended',updated_at=? WHERE id=? AND status!='cancelled'").run(now, school.workspaceId);
      }
      if (event.event === "invoice.payment_failed") {
        const invoice = data.invoice && typeof data.invoice === "object" ? data.invoice as Record<string, unknown> : {};
        const invoiceCode = typeof invoice.invoice_code === "string" ? invoice.invoice_code : typeof data.invoice_code === "string" ? data.invoice_code : "";
        if (invoiceCode) {
          const owner = db.prepare("SELECT owner_user_id AS ownerUserId FROM school_workspaces WHERE id=?").get(school.workspaceId) as { ownerUserId: string } | undefined;
          const payment = owner ? db.prepare("SELECT id FROM school_payments WHERE workspace_id=? AND provider_reference=?").get(school.workspaceId, `inv_${invoiceCode}`) : null;
          if (owner && !payment) db.prepare(`INSERT OR IGNORE INTO school_payments(id,workspace_id,subscription_id,provider,provider_reference,
            amount_minor,currency,status,verification_status,created_at,updated_at)
            VALUES(?,?,?,'paystack',?,?,?,'failed','provider_failed',?,?)`)
            .run(randomUUID(), school.workspaceId, school.id, `inv_${invoiceCode}`, Number(data.amount || 0), String(data.currency || "NGN"), now, now);
        }
      }
      return;
    }
    const row = db.prepare("SELECT id,user_id AS userId,status,expires_at AS expiresAt,cancel_at_period_end AS cancelAtPeriodEnd FROM subscriptions WHERE provider_subscription_id=?")
      .get(code) as { id: string; userId: string; status: string; expiresAt: string | null; cancelAtPeriodEnd: number } | undefined;
    if (!row) return;
    const nested = data.subscription && typeof data.subscription === "object" ? data.subscription as Record<string, unknown> : data;
    const nextDate = typeof nested.next_payment_date === "string" && Number.isFinite(Date.parse(nested.next_payment_date)) ? new Date(nested.next_payment_date).toISOString() : row.expiresAt;
    const status = event.event === "subscription.not_renew" ? "non-renewing" : event.event === "invoice.payment_failed" ? "attention" : (nested.status === "complete" ? "completed" : "cancelled");
    const cancelAtPeriodEnd = status === "non-renewing" ? 1 : row.cancelAtPeriodEnd;
    const now = new Date().toISOString();
    db.prepare("UPDATE subscriptions SET status=?,cancel_at_period_end=?,expires_at=COALESCE(?,expires_at),updated_at=? WHERE id=?")
      .run(status, cancelAtPeriodEnd, nextDate, now, row.id);
    const active = event.event !== "subscription.disable" && ["active", "non-renewing", "attention"].includes(status)
      && Boolean(nextDate && Date.parse(nextDate) > Date.now());
    if (event.event === "invoice.payment_failed") {
      const invoice = data.invoice && typeof data.invoice === "object" ? data.invoice as Record<string, unknown> : {};
      const invoiceCode = typeof invoice.invoice_code === "string" ? invoice.invoice_code : typeof data.invoice_code === "string" ? data.invoice_code : "";
      if (invoiceCode) db.prepare(`INSERT OR IGNORE INTO payments(id,user_id,subscription_id,provider,provider_reference,
        amount_minor,currency,status,verification_status,created_at,updated_at)
        VALUES(?,?,?,'paystack',?,?,?,'failed','provider_failed',?,?)`)
        .run(randomUUID(), row.userId, row.id, `inv_${invoiceCode}`, Number(data.amount || 0), String(data.currency || "NGN"), now, now);
    }
    db.prepare(`UPDATE users SET current_plan=?,subscription_status=?,subscription_expires_at=COALESCE(?,subscription_expires_at),
      usage_used=CASE WHEN ? THEN usage_used ELSE 0 END,usage_period_started_at=CASE WHEN ? THEN usage_period_started_at ELSE ? END,
      usage_reset_at=CASE WHEN ? THEN usage_reset_at ELSE ? END WHERE id=? AND provider_subscription_id=?`)
      .run(active ? "premium" : "free", status, nextDate, active ? 1 : 0, active ? 1 : 0, now,
        active ? 1 : 0, new Date(Date.now() + FREE_PERIOD_MS).toISOString(), row.userId, code);
    return;
  }
  if (["charge.failed", "refund.processed", "refund.pending", "refund.failed"].includes(event.event)) {
    const nestedTransaction = data.transaction && typeof data.transaction === "object" ? data.transaction as Record<string, unknown> : {};
    const reference = typeof nestedTransaction.reference === "string" ? nestedTransaction.reference : typeof data.reference === "string" ? data.reference : "";
    if (!reference) return;
    const now = new Date().toISOString();
    if (event.event === "charge.failed") {
      db.prepare("UPDATE payments SET status='failed',verification_status='provider_failed',updated_at=? WHERE provider_reference=? AND status='pending'").run(now, reference);
      db.prepare("UPDATE school_payments SET status='failed',verification_status='provider_failed',updated_at=? WHERE provider_reference=? AND status='pending'").run(now, reference);
    } else {
      const status = event.event === "refund.processed" ? "refunded" : event.event === "refund.pending" ? "refund_pending" : "succeeded";
      db.prepare("UPDATE payments SET status=?,updated_at=? WHERE provider_reference=?").run(status, now, reference);
      db.prepare("UPDATE school_payments SET status=?,updated_at=? WHERE provider_reference=?").run(status, now, reference);
      if (event.event === "refund.processed") {
        const schoolPayment = db.prepare("SELECT id,workspace_id AS workspaceId,subscription_id AS subscriptionId FROM school_payments WHERE provider_reference=?")
          .get(reference) as { id: string; workspaceId: string; subscriptionId: string | null } | undefined;
        if (schoolPayment?.subscriptionId) {
          db.prepare("UPDATE school_subscriptions SET status='refunded',cancel_at_period_end=1,updated_at=? WHERE id=?").run(now, schoolPayment.subscriptionId);
          db.prepare("UPDATE school_workspaces SET status='suspended',updated_at=? WHERE id=?").run(now, schoolPayment.workspaceId);
        }
        const payment = db.prepare("SELECT subscription_id AS subscriptionId FROM payments WHERE provider_reference=?").get(reference) as { subscriptionId: string | null } | undefined;
        if (payment?.subscriptionId) {
          const row = db.prepare("SELECT provider_subscription_id AS code,user_id AS userId FROM subscriptions WHERE id=?").get(payment.subscriptionId) as { code: string; userId: string } | undefined;
          if (row) {
            db.prepare("UPDATE subscriptions SET status='refunded',cancel_at_period_end=1,updated_at=? WHERE id=?").run(now, payment.subscriptionId);
            db.prepare("UPDATE users SET current_plan='free',subscription_status='refunded',usage_used=0,subscription_expires_at=? WHERE id=? AND provider_subscription_id=?")
              .run(now, row.userId, row.code);
          }
        }
      }
    }
  }
}

export async function processPendingPaystackWebhooks(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;
  try {
    for (let processed = 0; processed < 10; processed += 1) {
      const now = new Date().toISOString();
      const item = db.prepare(`SELECT event_key AS eventKey,payload_json AS payloadJson,attempts FROM webhook_events
        WHERE status='pending' AND payload_json IS NOT NULL AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY received_at LIMIT 1`)
        .get(now) as { eventKey: string; payloadJson: string; attempts: number } | undefined;
      if (!item) break;
      const claimed = db.prepare("UPDATE webhook_events SET status='processing',attempts=attempts+1 WHERE event_key=? AND status='pending'").run(item.eventKey);
      if (!claimed.changes) continue;
      try {
        await processPaystackEvent(JSON.parse(item.payloadJson) as { event: string; data?: Record<string, unknown> });
        db.prepare("UPDATE webhook_events SET status='processed',processed_at=?,error=NULL,next_attempt_at=NULL WHERE event_key=? AND status='processing'")
          .run(new Date().toISOString(), item.eventKey);
      } catch {
        const attempts = Number(item.attempts || 0) + 1;
        const retryAt = new Date(Date.now() + Math.min(300_000, 1_000 * (2 ** Math.min(attempts, 8)))).toISOString();
        db.prepare("UPDATE webhook_events SET status='pending',error='processing_failed',next_attempt_at=? WHERE event_key=? AND status='processing'")
          .run(retryAt, item.eventKey);
      }
    }
  } finally {
    workerRunning = false;
  }
}

let workerRunning = false;

export const billingRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get("/api/billing/pricing", async (_request, reply) => reply.header("Cache-Control", "no-store").send(pricingInfo()));

  app.get("/api/billing/status", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to view your subscription." });
    return reply.send({ billing: billingSummary(user.id) });
  });

  app.get("/api/billing/history", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to view payment history." });
    const payments = db.prepare(`SELECT provider_reference AS reference,amount_minor AS amountMinor,currency,status,
      channel,paid_at AS paidAt,created_at AS createdAt FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 30`).all(user.id);
    return reply.send({ payments });
  });

  app.post("/api/billing/checkout", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in before subscribing." });
    const denied = usageAccessError(user.id);
    if (denied) return reply.code(denied.status).send(denied);
    if (billingSummary(user.id)?.plan === "premium") return reply.code(409).send({ error: "Your Premium subscription is already active." });
    if (!paymentProvider.configured) return reply.code(503).send({ error: "Paystack is not configured for this environment." });

    let baseUrl: URL;
    try { baseUrl = new URL(process.env.APP_URL?.trim() || process.env.PUBLIC_APP_URL?.trim() || config.publicAppOrigin); }
    catch { return reply.code(500).send({ error: "Set APP_URL to the Cognify site URL before opening checkout." }); }
    if (!["https:", "http:"].includes(baseUrl.protocol) || (baseUrl.protocol === "http:" && !["localhost", "127.0.0.1"].includes(baseUrl.hostname))) {
      return reply.code(500).send({ error: "APP_URL must use HTTPS for a public deployment." });
    }
    const pending = db.prepare("SELECT id FROM payments WHERE user_id=? AND status='pending' AND created_at>? LIMIT 1")
      .get(user.id, new Date(Date.now() - 30 * 60_000).toISOString());
    if (pending) return reply.code(409).send({ error: "A checkout is already waiting for payment. Finish it or try again in a few minutes." });

    let planCode: string;
    try { planCode = await ensurePaystackPlan(); }
    catch { return reply.code(502).send({ error: "Cognify couldn't prepare the subscription plan. Please try again later." }); }
    const reference = `cgn_${randomUUID().replaceAll("-", "")}`;
    const amount = premiumPriceMinor();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO payments(id,user_id,provider,provider_reference,amount_minor,currency,status,created_at,updated_at) VALUES(?,?,'paystack',?,?,'NGN','pending',?,?)")
      .run(randomUUID(), user.id, reference, amount, now, now);
    const callback = new URL("/payment/success", baseUrl);
    callback.searchParams.set("reference", reference);
    try {
      const checkout = await paymentProvider.initializeSubscription({ email: user.email, planCode, reference, callbackUrl: callback.toString(), userId: user.id });
      if (!checkout.authorization_url || !/^https:\/\/(?:checkout\.)?paystack\.com\//i.test(checkout.authorization_url)) throw new Error("Paystack did not return a valid checkout URL.");
      return reply.send({ authorizationUrl: checkout.authorization_url, reference });
    } catch {
      db.prepare("UPDATE payments SET status='failed',updated_at=? WHERE provider_reference=? AND status='pending'").run(new Date().toISOString(), reference);
      return reply.code(502).send({ error: "Cognify couldn't open Paystack checkout. Please try again." });
    }
  });

  app.get("/api/billing/checkout-status", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to view this payment." });
    const reference = typeof request.query === "object" && request.query && "reference" in request.query ? (request.query as { reference?: unknown }).reference : undefined;
    if (typeof reference !== "string" || !referencePattern.test(reference)) return reply.code(400).send({ error: "A valid payment reference is required." });
    const payment = db.prepare("SELECT * FROM payments WHERE provider_reference=? AND user_id=?").get(reference, user.id) as {
      id: string; amount_minor: number; currency: string; status: string; created_at: string;
    } | undefined;
    if (!payment) {
      const schoolPayment = db.prepare(`SELECT sp.id,sp.status,sp.verification_status AS verificationStatus
        FROM school_payments sp JOIN school_workspaces w ON w.id=sp.workspace_id
        WHERE sp.provider_reference=? AND w.owner_user_id=? LIMIT 1`).get(reference, user.id) as { id: string; status: string; verificationStatus: string } | undefined;
      if (!schoolPayment) return reply.code(404).send({ error: "That payment was not found." });
      if (schoolPayment.status === "pending" && paymentProvider.configured) {
        try { await applySchoolChargeSuccess({ reference }); }
        catch { /* Paystack may still be processing the charge. */ }
      }
      const currentSchool = db.prepare("SELECT status,verification_status AS verificationStatus FROM school_payments WHERE id=?").get(schoolPayment.id);
      return reply.header("Cache-Control", "no-store").send({ ...currentSchool as object, billing: billingSummary(user.id), product: "school" });
    }
    if (["pending", "provider_success"].includes(payment.status) && paymentProvider.configured) {
      try {
        const verified = await paymentProvider.verifyTransaction(reference);
        const matches = verified.reference === reference && Number(verified.amount) === payment.amount_minor && verified.currency === payment.currency;
        if (verified.status === "success" && matches) {
          let activation = verified;
          if (!verified.subscription?.subscription_code && verified.customer?.id !== undefined) {
            const planCode = getSetting("paystack_plan_code") || process.env.PAYSTACK_PLAN_CODE?.trim() || "";
            if (planCode) {
              const subscriptions = await paymentProvider.listSubscriptions(verified.customer.id);
              const createdAfterPayment = Date.parse(payment.created_at) - 10 * 60_000;
              const subscription = subscriptions
                .filter((item) => item.subscription_code && item.plan?.plan_code === planCode
                  && ["active", "non-renewing", "attention"].includes((item.status || "").toLowerCase())
                  && Date.parse(item.createdAt || "") >= createdAfterPayment)
                .sort((left, right) => Date.parse(right.createdAt || "") - Date.parse(left.createdAt || ""))[0];
              if (subscription) activation = { ...verified, subscription };
            }
          }
          applyVerifiedPayment(reference, activation);
        }
        else if (verified.status === "failed" || verified.status === "abandoned") {
          db.prepare("UPDATE payments SET status='failed',verification_status=?,updated_at=? WHERE id=? AND status='pending'")
            .run(verified.status, new Date().toISOString(), payment.id);
        } else if (verified.status === "success" && !matches) {
          db.prepare("UPDATE payments SET status='review_required',verification_status='amount_mismatch',updated_at=? WHERE id=? AND status='pending'")
            .run(new Date().toISOString(), payment.id);
        }
      } catch { /* Paystack may still be settling the transaction. */ }
    }
    const current = db.prepare("SELECT status,verification_status AS verificationStatus FROM payments WHERE id=?").get(payment.id);
    return reply.header("Cache-Control", "no-store").send({ ...current as object, billing: billingSummary(user.id) });
  });

  app.post("/api/billing/cancel", async (request, reply) => {
    const user = request.authUser;
    if (!user) return reply.code(401).send({ error: "Sign in to manage your subscription." });
    if (!paymentProvider.configured) return reply.code(503).send({ error: "Subscription management is not configured for this environment." });
    const summary = billingSummary(user.id);
    if (!summary || summary.plan !== "premium" || summary.cancelAtPeriodEnd) return reply.code(409).send({ error: "There is no renewable Premium subscription to cancel." });
    const subscription = db.prepare(`SELECT provider_subscription_id AS code,provider_email_token AS emailToken
      FROM subscriptions WHERE provider_subscription_id=? AND user_id=?`).get(user.providerSubscriptionId, user.id) as { code: string; emailToken: string | null } | undefined;
    if (!subscription?.code || !subscription.emailToken) return reply.code(409).send({ error: "This subscription cannot be cancelled from Cognify. Contact support for help." });
    try {
      await paymentProvider.disableSubscription(subscription.code, subscription.emailToken);
      const now = new Date().toISOString();
      db.prepare("UPDATE subscriptions SET status='non-renewing',cancel_at_period_end=1,updated_at=? WHERE provider_subscription_id=?").run(now, subscription.code);
      db.prepare("UPDATE users SET subscription_status='non-renewing' WHERE id=? AND current_plan='premium'").run(user.id);
      return reply.send({ billing: billingSummary(user.id) });
    } catch {
      return reply.code(502).send({ error: "Paystack couldn't cancel this subscription. Please try again." });
    }
  });
};
