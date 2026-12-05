import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { allowedSubjects, defaultSubjects } from "./lib/validation.js";

mkdirSync(path.dirname(config.databasePath), { recursive: true });

export const db = new DatabaseSync(config.databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

export function getSetting(key: string): string | null {
  const row = db.prepare("SELECT value FROM app_settings WHERE key=?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(`INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
    .run(key, value, new Date().toISOString());
}

// These CREATE statements are intentionally additive. Existing tables and rows
// are left in place; the checks below only add columns missing from older DBs.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email_verified INTEGER NOT NULL DEFAULT 1 CHECK (email_verified IN (0,1)),
    google_sub TEXT UNIQUE,
    apple_sub TEXT UNIQUE,
    phone TEXT UNIQUE,
    subjects_json TEXT NOT NULL DEFAULT '["Mathematics","Biology","Physics","English"]',
    email_verification_token_hash TEXT,
    email_verification_expires_at TEXT,
    email_verification_sent_at TEXT,
    level TEXT NOT NULL DEFAULT 'simple',
    account_type TEXT NOT NULL DEFAULT 'individual'
      CHECK (account_type IN ('individual','school_admin','school_student')),
    account_category TEXT NOT NULL DEFAULT 'individual'
      CHECK (account_category IN ('individual','business','school')),
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    current_plan TEXT NOT NULL DEFAULT 'free'
      CHECK (current_plan IN ('free','premium')),
    usage_used INTEGER NOT NULL DEFAULT 0 CHECK (usage_used >= 0),
    usage_period_started_at TEXT NOT NULL,
    usage_reset_at TEXT NOT NULL,
    subscription_status TEXT NOT NULL DEFAULT 'inactive',
    subscription_started_at TEXT,
    subscription_expires_at TEXT,
    provider_customer_id TEXT,
    provider_subscription_id TEXT,
    suspended_at TEXT,
    suspension_reason TEXT,
    must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_gis_nonces (
    nonce_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_subscription_id TEXT NOT NULL UNIQUE,
    provider_customer_id TEXT,
    provider_plan_code TEXT,
    provider_email_token TEXT,
    status TEXT NOT NULL,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    started_at TEXT,
    expires_at TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL,
    provider TEXT NOT NULL,
    provider_reference TEXT NOT NULL UNIQUE,
    provider_transaction_id TEXT,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL,
    channel TEXT,
    paid_at TEXT,
    verification_status TEXT NOT NULL DEFAULT 'unverified',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS usage_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    feature TEXT NOT NULL,
    period_started_at TEXT NOT NULL,
    consumed_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','consumed'))
  );
  CREATE TABLE IF NOT EXISTS flashcard_decks (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    cards_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_workspaces (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    custom_tasks_json TEXT NOT NULL DEFAULT '[]',
    done_json TEXT NOT NULL DEFAULT '[]',
    progress_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS webhook_events (
    event_key TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    received_at TEXT NOT NULL,
    processed_at TEXT,
    error TEXT,
    payload_json TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS organization_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    account_category TEXT NOT NULL CHECK (account_category IN ('business','school')),
    organization_name TEXT NOT NULL,
    organization_email TEXT NOT NULL COLLATE NOCASE,
    organization_type TEXT NOT NULL,
    location TEXT,
    website TEXT,
    contact_phone TEXT NOT NULL,
    size_count INTEGER,
    staff_count INTEGER,
    intended_learners INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_workspaces (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    school_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_members (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES school_workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    added_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deactivated_at TEXT,
    UNIQUE(workspace_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS school_subscriptions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES school_workspaces(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'paystack',
    provider_subscription_id TEXT UNIQUE,
    provider_customer_id TEXT,
    provider_plan_code TEXT,
    provider_email_token TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'NGN',
    started_at TEXT,
    expires_at TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_payments (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES school_workspaces(id) ON DELETE CASCADE,
    subscription_id TEXT REFERENCES school_subscriptions(id) ON DELETE SET NULL,
    provider TEXT NOT NULL DEFAULT 'paystack',
    provider_reference TEXT NOT NULL UNIQUE,
    provider_transaction_id TEXT,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'NGN',
    status TEXT NOT NULL DEFAULT 'pending',
    channel TEXT,
    paid_at TEXT,
    verification_status TEXT NOT NULL DEFAULT 'unverified',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_activity (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES school_workspaces(id) ON DELETE CASCADE,
    student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_type TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS phone_otps (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_password_resets_expiry ON password_resets(expires_at);
  CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status ON subscriptions(user_id,status);
  CREATE INDEX IF NOT EXISTS idx_payments_user_date ON payments(user_id,created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_usage_user_period ON usage_records(user_id,period_started_at,status);
  CREATE INDEX IF NOT EXISTS idx_school_members_workspace_status ON school_members(workspace_id,status);
  CREATE INDEX IF NOT EXISTS idx_school_members_user ON school_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_school_subscriptions_workspace ON school_subscriptions(workspace_id,status);
  CREATE INDEX IF NOT EXISTS idx_school_payments_workspace_date ON school_payments(workspace_id,created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_school_activity_workspace_date ON school_activity(workspace_id,created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_school_activity_student_date ON school_activity(student_user_id,created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_phone_otps_phone ON phone_otps(phone,created_at);
`);

function columns(table: string): Set<string> {
  return new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name));
}

function addColumn(table: string, name: string, sql: string): void {
  if (!columns(table).has(name)) db.exec(sql);
}

// Additive compatibility migrations for databases created by earlier releases.
addColumn("users", "email_verified", "ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1 CHECK (email_verified IN (0,1))");
addColumn("users", "google_sub", "ALTER TABLE users ADD COLUMN google_sub TEXT");
addColumn("users", "apple_sub", "ALTER TABLE users ADD COLUMN apple_sub TEXT");
addColumn("users", "phone", "ALTER TABLE users ADD COLUMN phone TEXT");
addColumn("users", "subjects_json", `ALTER TABLE users ADD COLUMN subjects_json TEXT NOT NULL DEFAULT '["Mathematics","Biology","Physics","English"]'`);
addColumn("users", "email_verification_token_hash", "ALTER TABLE users ADD COLUMN email_verification_token_hash TEXT");
addColumn("users", "email_verification_expires_at", "ALTER TABLE users ADD COLUMN email_verification_expires_at TEXT");
addColumn("users", "email_verification_sent_at", "ALTER TABLE users ADD COLUMN email_verification_sent_at TEXT");
addColumn("users", "usage_period_started_at", "ALTER TABLE users ADD COLUMN usage_period_started_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z'");
addColumn("users", "must_change_password", "ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1))");
addColumn("users", "account_type", "ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'individual' CHECK (account_type IN ('individual','school_admin','school_student'))");
addColumn("users", "account_category", "ALTER TABLE users ADD COLUMN account_category TEXT NOT NULL DEFAULT 'individual' CHECK (account_category IN ('individual','business','school'))");
addColumn("webhook_events", "payload_json", "ALTER TABLE webhook_events ADD COLUMN payload_json TEXT");
addColumn("webhook_events", "attempts", "ALTER TABLE webhook_events ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0");
addColumn("webhook_events", "next_attempt_at", "ALTER TABLE webhook_events ADD COLUMN next_attempt_at TEXT");

db.exec(`
  UPDATE users SET account_category='school' WHERE account_type IN ('school_admin','school_student') AND account_category='individual';
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_sub ON users(apple_sub) WHERE apple_sub IS NOT NULL;
`);

export interface UserRow {
  id: string;
  name: string;
  email: string;
  emailVerified: number;
  googleSub: string | null;
  appleSub: string | null;
  phone: string | null;
  subjectsJson: string;
  emailVerificationTokenHash: string | null;
  emailVerificationExpiresAt: string | null;
  emailVerificationSentAt: string | null;
  level: string;
  accountType: "individual" | "school_admin" | "school_student";
  accountCategory: "individual" | "business" | "school";
  salt: string;
  passwordHash: string;
  createdAt: string;
  currentPlan: string;
  usageUsed: number;
  usagePeriodStartedAt: string;
  usageResetAt: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  providerCustomerId: string | null;
  providerSubscriptionId: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  mustChangePassword: number;
}

const userSelect = `SELECT id,name,email,email_verified AS emailVerified,google_sub AS googleSub,
  apple_sub AS appleSub,phone,subjects_json AS subjectsJson,
  email_verification_token_hash AS emailVerificationTokenHash,
  email_verification_expires_at AS emailVerificationExpiresAt,
  email_verification_sent_at AS emailVerificationSentAt,level,account_type AS accountType,
  account_category AS accountCategory,
  salt,password_hash AS passwordHash,created_at AS createdAt,current_plan AS currentPlan,
  usage_used AS usageUsed,usage_period_started_at AS usagePeriodStartedAt,
  usage_reset_at AS usageResetAt,subscription_status AS subscriptionStatus,
  subscription_started_at AS subscriptionStartedAt,subscription_expires_at AS subscriptionExpiresAt,
  provider_customer_id AS providerCustomerId,provider_subscription_id AS providerSubscriptionId,
  suspended_at AS suspendedAt,suspension_reason AS suspensionReason,
  must_change_password AS mustChangePassword FROM users`;

export function getUserById(id: string): UserRow | null {
  return (db.prepare(`${userSelect} WHERE id=?`).get(id) as UserRow | undefined) ?? null;
}

export function getUserByEmail(email: string): UserRow | null {
  return (db.prepare(`${userSelect} WHERE email=? COLLATE NOCASE`).get(email) as UserRow | undefined) ?? null;
}

export function getUserByGoogleSub(subject: string): UserRow | null {
  return (db.prepare(`${userSelect} WHERE google_sub=?`).get(subject) as UserRow | undefined) ?? null;
}

export function getProfile(user: UserRow) {
  let subjects: string[] = [];
  try {
    const value: unknown = JSON.parse(user.subjectsJson || "[]");
    if (Array.isArray(value)) subjects = value.filter((item): item is string => typeof item === "string" && allowedSubjects.has(item) && item !== "All subjects");
  } catch {
    // Keep malformed legacy preference JSON from breaking sign-in.
  }
  const workspace = db.prepare("SELECT id,school_name AS schoolName FROM school_workspaces WHERE owner_user_id=? LIMIT 1").get(user.id) as { id: string; schoolName: string } | undefined;
  const membership = db.prepare(`SELECT m.workspace_id AS workspaceId,w.school_name AS schoolName
    FROM school_members m JOIN school_workspaces w ON w.id=m.workspace_id
    WHERE m.user_id=? AND m.status='active' LIMIT 1`).get(user.id) as { workspaceId: string; schoolName: string } | undefined;
  const organization = db.prepare(`SELECT account_category AS accountCategory,organization_name AS name,
    organization_email AS email,organization_type AS type,location,website,contact_phone AS contactPhone,
    size_count AS sizeCount,staff_count AS staffCount,intended_learners AS intendedLearners
    FROM organization_profiles WHERE user_id=? LIMIT 1`).get(user.id) as {
      accountCategory: "business" | "school"; name: string; email: string; type: string;
      location: string | null; website: string | null; contactPhone: string;
      sizeCount: number | null; staffCount: number | null; intendedLearners: number | null;
    } | undefined;
  const hasSchoolPlan = Boolean(membership && db.prepare(`SELECT 1 FROM school_subscriptions
    WHERE workspace_id=? AND status IN ('active','non-renewing','attention')
      AND (expires_at IS NULL OR expires_at>?) LIMIT 1`).get(membership.workspaceId, new Date().toISOString()));
  const setting = db.prepare("SELECT value FROM app_settings WHERE key='free_usage_limit'").get() as { value: string } | undefined;
  const usageLimit = Math.max(1, Number.parseInt(setting?.value || "15", 10) || 15);
  const paid = user.currentPlan === "premium" || hasSchoolPlan;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    level: user.level,
    subjects: subjects.length ? [...new Set(subjects)] : [...defaultSubjects],
    mustChangePassword: Boolean(user.mustChangePassword),
    accountType: user.accountType || "individual",
    accountCategory: user.accountCategory || (user.accountType === "school_admin" || user.accountType === "school_student" ? "school" : "individual"),
    organization: organization ?? null,
    school: workspace
      ? { role: "admin", workspaceId: workspace.id, schoolName: workspace.schoolName }
      : membership
        ? { role: "student", workspaceId: membership.workspaceId, schoolName: membership.schoolName }
        : null,
    billing: {
      plan: hasSchoolPlan ? "premium_plus" : user.currentPlan,
      usageUsed: user.usageUsed,
      usageLimit: paid ? null : usageLimit,
      usageRemaining: paid ? null : Math.max(0, usageLimit - user.usageUsed),
      usageResetAt: user.usageResetAt,
      subscriptionStatus: user.subscriptionStatus,
      subscriptionStartedAt: user.subscriptionStartedAt,
      subscriptionExpiresAt: user.subscriptionExpiresAt,
      cancelAtPeriodEnd: false,
      suspended: Boolean(user.suspendedAt),
      suspensionReason: user.suspensionReason,
      isAdmin: Boolean(process.env.ADMIN_EMAIL?.trim() && user.email.trim().toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase()),
    },
  };
}
