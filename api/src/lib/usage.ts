import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import { db, getUserById } from "../database.js";

const FREE_PERIOD_MS = config.freePeriodMs;

export interface UsageError {
  status: number;
  code: string;
  error: string;
  billing?: BillingSummary | null;
}

export interface BillingSummary {
  plan: string;
  usageUsed: number;
  usageLimit: number | null;
  usageRemaining: number | null;
  usageResetAt: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  cancelAtPeriodEnd: boolean;
  suspended: boolean;
  suspensionReason: string | null;
  isAdmin: boolean;
}

export type UsageReservation =
  | { id: string; charged: boolean; billing: BillingSummary | null }
  | { error: UsageError };

function freeUsageLimit(): number {
  const row = db.prepare("SELECT value FROM app_settings WHERE key='free_usage_limit'")
    .get() as { value: string } | undefined;
  return Math.max(1, Number.parseInt(row?.value || "15", 10) || 15);
}

function updateExpiredSubscription(userId: string): void {
  const now = new Date().toISOString();
  const row = db.prepare("SELECT provider_subscription_id AS providerSubscriptionId FROM users WHERE id=? AND current_plan='premium' AND subscription_expires_at IS NOT NULL AND subscription_expires_at<=?")
    .get(userId, now) as { providerSubscriptionId: string | null } | undefined;
  if (!row) return;
  const resetAt = new Date(Date.now() + FREE_PERIOD_MS).toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (row.providerSubscriptionId) {
      db.prepare("UPDATE subscriptions SET status='expired',updated_at=? WHERE provider_subscription_id=?")
        .run(now, row.providerSubscriptionId);
    }
    db.prepare("UPDATE users SET current_plan='free',subscription_status='expired',usage_used=0,usage_period_started_at=?,usage_reset_at=? WHERE id=?")
      .run(now, resetAt, userId);
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
    throw error;
  }
}

function updateExpiredSchoolSubscriptions(): void {
  const now = new Date().toISOString();
  const expired = db.prepare("SELECT id,workspace_id AS workspaceId FROM school_subscriptions WHERE status IN ('active','non-renewing','attention') AND expires_at IS NOT NULL AND expires_at<=?")
    .all(now) as Array<{ id: string; workspaceId: string }>;
  for (const subscription of expired) {
    db.prepare("UPDATE school_subscriptions SET status='expired',updated_at=? WHERE id=?")
      .run(now, subscription.id);
    db.prepare("UPDATE school_workspaces SET status='suspended',updated_at=? WHERE id=? AND status!='cancelled'")
      .run(now, subscription.workspaceId);
  }
}

function schoolMemberAccessError(userId: string): UsageError | null {
  updateExpiredSchoolSubscriptions();
  const member = db.prepare("SELECT m.status AS memberStatus,w.status AS workspaceStatus FROM school_members m JOIN school_workspaces w ON w.id=m.workspace_id WHERE m.user_id=? LIMIT 1")
    .get(userId) as { memberStatus: string; workspaceStatus: string } | undefined;
  if (!member) return null;
  if (member.memberStatus !== "active") {
    return { status: 403, code: "school_account_inactive", error: "Your school account is inactive. Contact your school administrator." };
  }
  if (member.workspaceStatus !== "active") {
    return { status: 403, code: "school_subscription_inactive", error: "Your school workspace subscription is not active. Contact your school administrator." };
  }
  return null;
}

function hasActiveSchoolPremium(userId: string): boolean {
  const now = new Date().toISOString();
  return Boolean(db.prepare("SELECT 1 FROM school_members m JOIN school_workspaces w ON w.id=m.workspace_id JOIN school_subscriptions s ON s.workspace_id=w.id WHERE m.user_id=? AND m.status='active' AND w.status='active' AND s.status IN ('active','non-renewing','attention') AND (s.expires_at IS NULL OR s.expires_at>?) LIMIT 1")
    .get(userId, now));
}

export function billingSummary(userId: string): BillingSummary | null {
  updateExpiredSubscription(userId);
  updateExpiredSchoolSubscriptions();
  const user = getUserById(userId);
  if (!user) return null;
  const schoolPremium = hasActiveSchoolPremium(userId);
  const premiumAccess = user.currentPlan === "premium" || schoolPremium;
  const usageUsed = premiumAccess
    ? Number(db.prepare("SELECT COUNT(*) AS count FROM usage_records WHERE user_id=? AND status='consumed' AND consumed_at>=?")
        .get(userId, user.usagePeriodStartedAt)?.count || 0)
    : user.usageUsed;
  const limit = freeUsageLimit();
  const subscription = user.providerSubscriptionId
    ? db.prepare("SELECT cancel_at_period_end AS cancelAtPeriodEnd FROM subscriptions WHERE provider_subscription_id=?")
      .get(user.providerSubscriptionId) as { cancelAtPeriodEnd: number } | undefined
    : undefined;
  const schoolSubscription = schoolPremium
    ? db.prepare("SELECT status,started_at AS startedAt,expires_at AS expiresAt,cancel_at_period_end AS cancelAtPeriodEnd FROM school_subscriptions WHERE workspace_id=(SELECT workspace_id FROM school_members WHERE user_id=? AND status='active' LIMIT 1) ORDER BY CASE WHEN status IN ('active','non-renewing','attention') THEN 0 ELSE 1 END,created_at DESC LIMIT 1")
      .get(userId) as { status: string; startedAt: string | null; expiresAt: string | null; cancelAtPeriodEnd: number } | undefined
    : undefined;
  return {
    plan: schoolPremium ? "premium_plus" : user.currentPlan,
    usageUsed,
    usageLimit: premiumAccess ? null : limit,
    usageRemaining: premiumAccess ? null : Math.max(0, limit - user.usageUsed),
    usageResetAt: user.usageResetAt,
    subscriptionStatus: schoolSubscription?.status || user.subscriptionStatus,
    subscriptionStartedAt: schoolSubscription?.startedAt || user.subscriptionStartedAt,
    subscriptionExpiresAt: schoolSubscription?.expiresAt || user.subscriptionExpiresAt,
    cancelAtPeriodEnd: Boolean(schoolSubscription?.cancelAtPeriodEnd || subscription?.cancelAtPeriodEnd),
    suspended: Boolean(user.suspendedAt),
    suspensionReason: user.suspensionReason || null,
    isAdmin: Boolean(process.env.ADMIN_EMAIL && user.email.toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase()),
  };
}

export function usageAccessError(userId: string): UsageError | null {
  updateExpiredSubscription(userId);
  const user = getUserById(userId);
  if (!user) return { status: 401, code: "sign_in_required", error: "Sign in to continue." };
  if (user.suspendedAt) {
    return { status: 403, code: "account_suspended", error: user.suspensionReason || "This account is currently paused. Contact Cognify support." };
  }
  if (user.mustChangePassword) {
    return { status: 403, code: "must_change_password", error: "Change your temporary password before continuing." };
  }
  return schoolMemberAccessError(userId);
}

export function reserveUsage(userId: string, feature: string): UsageReservation {
  updateExpiredSubscription(userId);
  updateExpiredSchoolSubscriptions();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    let user = getUserById(userId);
    if (!user) {
      db.exec("ROLLBACK");
      return { error: { status: 401, code: "sign_in_required", error: "Sign in to continue." } };
    }
    if (user.suspendedAt) {
      db.exec("ROLLBACK");
      return { error: { status: 403, code: "account_suspended", error: user.suspensionReason || "This account is currently paused. Contact Cognify support." } };
    }
    if (user.mustChangePassword) {
      db.exec("ROLLBACK");
      return { error: { status: 403, code: "must_change_password", error: "Change your temporary password before continuing." } };
    }
    const schoolError = schoolMemberAccessError(userId);
    if (schoolError) {
      db.exec("ROLLBACK");
      return { error: schoolError };
    }

    let schoolPremium = hasActiveSchoolPremium(userId);
    if (Date.parse(user.usageResetAt) <= nowMs) {
      const nextReset = new Date(nowMs + FREE_PERIOD_MS).toISOString();
      db.prepare("UPDATE users SET usage_used=0,usage_period_started_at=?,usage_reset_at=? WHERE id=?")
        .run(now, nextReset, userId);
      user = getUserById(userId);
      if (!user) throw new Error("The account disappeared while reserving usage.");
      schoolPremium = hasActiveSchoolPremium(userId);
    }

    const staleCutoff = new Date(nowMs - 5 * 60_000).toISOString();
    const stale = Number(db.prepare("SELECT COUNT(*) AS count FROM usage_records WHERE user_id=? AND status='reserved' AND period_started_at=? AND consumed_at<?")
      .get(userId, user.usagePeriodStartedAt, staleCutoff)?.count || 0);
    if (stale) {
      db.prepare("DELETE FROM usage_records WHERE user_id=? AND status='reserved' AND period_started_at=? AND consumed_at<?")
        .run(userId, user.usagePeriodStartedAt, staleCutoff);
      if (user.currentPlan === "free" && !schoolPremium) {
        db.prepare("UPDATE users SET usage_used=MAX(0,usage_used-?) WHERE id=?").run(stale, userId);
      }
      user = getUserById(userId);
      if (!user) throw new Error("The account disappeared while clearing usage reservations.");
    }

    const charged = user.currentPlan === "free" && !schoolPremium;
    const limit = freeUsageLimit();
    if (charged && user.usageUsed >= limit) {
      db.exec("ROLLBACK");
      return {
        error: {
          status: 429,
          code: "usage_limit_reached",
          error: "You’ve used all of your free AI sessions for this period. Upgrade to Premium for full access.",
          billing: billingSummary(userId),
        },
      };
    }
    const id = randomUUID();
    db.prepare("INSERT INTO usage_records(id,user_id,feature,period_started_at,consumed_at,status) VALUES(?,?,?,?,?,'reserved')")
      .run(id, userId, feature, user.usagePeriodStartedAt, now);
    if (charged) db.prepare("UPDATE users SET usage_used=usage_used+1 WHERE id=?").run(userId);
    db.exec("COMMIT");
    return { id, charged, billing: billingSummary(userId) };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
    throw error;
  }
}

export function releaseUsage(id: string, userId: string, charged: boolean): void {
  if (!charged) {
    db.prepare("DELETE FROM usage_records WHERE id=? AND user_id=? AND status='reserved'").run(id, userId);
    return;
  }
  const record = db.prepare("SELECT period_started_at AS periodStartedAt FROM usage_records WHERE id=? AND user_id=? AND status='reserved'")
    .get(id, userId) as { periodStartedAt: string } | undefined;
  if (!record) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM usage_records WHERE id=? AND user_id=? AND status='reserved'").run(id, userId);
    db.prepare("UPDATE users SET usage_used=MAX(0,usage_used-1) WHERE id=? AND current_plan='free' AND usage_period_started_at=?")
      .run(userId, record.periodStartedAt);
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
    throw error;
  }
}

export function finishUsage(id: string, userId: string): BillingSummary | null {
  const record = db.prepare("SELECT feature FROM usage_records WHERE id=? AND user_id=? AND status='reserved'")
    .get(id, userId) as { feature: string } | undefined;
  const result = db.prepare("UPDATE usage_records SET status='consumed' WHERE id=? AND user_id=? AND status='reserved'")
    .run(id, userId);
  if (record?.feature && Number(result.changes) > 0) recordSchoolActivity(userId, record.feature);
  return billingSummary(userId);
}

export function recordSchoolActivity(userId: string, activityType: string, details: Record<string, unknown> = {}): void {
  const membership = db.prepare("SELECT m.workspace_id AS workspaceId,w.status AS workspaceStatus FROM school_members m JOIN school_workspaces w ON w.id=m.workspace_id WHERE m.user_id=? AND m.status='active' LIMIT 1")
    .get(userId) as { workspaceId: string; workspaceStatus: string } | undefined;
  if (!membership || membership.workspaceStatus !== "active") return;
  db.prepare("INSERT INTO school_activity(id,workspace_id,student_user_id,activity_type,details_json,created_at) VALUES(?,?,?,?,?,?)")
    .run(randomUUID(), membership.workspaceId, userId, activityType.slice(0, 60), JSON.stringify(details), new Date().toISOString());
}
