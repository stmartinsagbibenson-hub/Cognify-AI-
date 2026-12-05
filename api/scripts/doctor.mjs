import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ROOT = path.resolve(API_ROOT, "..");
if (process.env.NODE_ENV !== "production" && process.env.COGNIFY_SKIP_DOTENV !== "true") {
  dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });
}

const production = process.env.NODE_ENV === "production";
const checks = [];
function check(name, ready, readyMessage, missingMessage) {
  checks.push({ name, ready: Boolean(ready), message: ready ? readyMessage : missingMessage });
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,63}$/.test(value || "");
}

function validSender(value) {
  const match = String(value || "").trim().match(/^(?:[^<>\r\n]*<)?([^<>\s]+@[^<>\s]+)(?:>)?$/);
  if (!match || !validEmail(match[1])) return false;
  const domain = match[1].split("@").at(-1)?.toLowerCase() || "";
  return domain !== "example.com" && !domain.endsWith(".example") && !domain.endsWith(".test");
}

function parseAppUrl() {
  try {
    const url = new URL(process.env.APP_URL || process.env.PUBLIC_APP_URL || "");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
const supportedNode = major > 22 || (major === 22 && minor >= 13);
check("Node.js", supportedNode, "supported version", "install Node.js 22.13 or later");

const rawEmailProvider = process.env.EMAIL_PROVIDER?.trim();
const emailProvider = (rawEmailProvider || "resend").toLowerCase();
const providerDisplay = rawEmailProvider ? emailProvider : "unset (API defaults to resend)";
console.log("EMAIL_PROVIDER: " + providerDisplay);
const emailConfigured = emailProvider === "resend"
  && Boolean(process.env.RESEND_API_KEY?.trim() && validSender(process.env.EMAIL_FROM));
const emailReadyMessage = "Resend selected; key and sender are present (no provider request made)";
const emailMissingMessage = emailProvider === "resend"
  ? "Resend selected, but RESEND_API_KEY or a valid EMAIL_FROM is missing; no email will be sent"
  : `"${emailProvider}" is not supported by this API email adapter; no email will be sent`;
check("Email delivery", emailConfigured, emailReadyMessage, emailMissingMessage);

check("Google sign-in", Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
  "Google Identity Services client ID is present", "set GOOGLE_CLIENT_ID; GOOGLE_CLIENT_SECRET is only needed by the legacy code-flow endpoint");
const appleValues = [process.env.APPLE_CLIENT_ID, process.env.APPLE_TEAM_ID, process.env.APPLE_KEY_ID, process.env.APPLE_PRIVATE_KEY];
const appleConfigured = appleValues.every((value) => Boolean(value?.trim()));
const applePartiallyConfigured = appleValues.some((value) => Boolean(value?.trim()));
check("Apple sign-in", !applePartiallyConfigured || appleConfigured,
  appleConfigured ? "OAuth credentials are present" : "optional and not configured",
  "set APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY together");
const smsProvider = (process.env.SMS_PROVIDER || "").trim().toLowerCase();
const smsConfigured = !smsProvider
  || (smsProvider === "console" && !production)
  || (smsProvider === "termii" && Boolean(process.env.TERMII_API_KEY?.trim() && process.env.TERMII_SENDER_ID?.trim()));
const smsReadyMessage = !smsProvider ? "disabled (optional)"
  : smsProvider === "console" && !production ? "development console mode"
    : smsProvider === "termii" ? "Termii credentials are present" : "";
check("SMS sign-in", smsConfigured, smsReadyMessage,
  "use SMS_PROVIDER=termii with TERMII_API_KEY and TERMII_SENDER_ID, or disable it");
check("Groq AI", Boolean(process.env.GROQ_API_KEY?.trim()), "key is present", "set GROQ_API_KEY for live AI tools");
check("Admin access", validEmail(process.env.ADMIN_EMAIL) && (process.env.ADMIN_ACCESS_KEY || "").length >= 32,
  "email and 32+ character key are present", "set ADMIN_EMAIL and a 32+ character ADMIN_ACCESS_KEY");

const host = (process.env.API_HOST || process.env.HOST || (production ? "0.0.0.0" : "127.0.0.1")).trim();
const publicBind = !["127.0.0.1", "localhost", "::1"].includes(host);
check("Host binding", !production || publicBind, "host binding is acceptable", "set API_HOST=0.0.0.0 on the production host");
const rawPort = process.env.API_PORT || process.env.PORT || "3000";
check("Port", /^\d+$/.test(rawPort) && Number(rawPort) >= 1 && Number(rawPort) <= 65535,
  "valid port", "set API_PORT or PORT to an integer from 1 to 65535");
check("Runtime mode", true, production ? "production" : "development/non-production", "");
check("Trusted proxy", !process.env.TRUST_PROXY || ["true", "false"].includes(process.env.TRUST_PROXY),
  process.env.TRUST_PROXY === "true" ? "enabled" : "disabled", "set TRUST_PROXY to true or false");

check("SQLite path", process.env.DATABASE_PATH !== ":memory:",
  "configured path or application default is selected", "use a persistent DATABASE_PATH instead of :memory:");

const appUrl = parseAppUrl();
const localAppUrl = appUrl && ["localhost", "127.0.0.1", "::1"].includes(appUrl.hostname);
const validAppUrl = appUrl && (appUrl.protocol === "https:" || (appUrl.protocol === "http:" && localAppUrl));
const canonicalAppUrlSet = Boolean(process.env.APP_URL?.trim());
const appUrlReady = canonicalAppUrlSet && Boolean(validAppUrl && (!production || appUrl.protocol === "https:"));
check("APP_URL", appUrlReady, "app origin is set", "set APP_URL to the app origin (HTTPS in production)");
if (appUrl && process.env.GOOGLE_REDIRECT_URI) {
  check("Google callback", process.env.GOOGLE_REDIRECT_URI.trim() === new URL("/auth/google/callback", appUrl).toString(),
    "matches APP_URL", "remove GOOGLE_REDIRECT_URI; Cognify derives it from APP_URL");
}
const cookiesNeedSecure = production || appUrl?.protocol === "https:";
check("Secure cookies", !cookiesNeedSecure || process.env.COOKIE_SECURE === "true",
  "enabled or not required for this URL", "set COOKIE_SECURE=true for public HTTPS");

const paymentKey = process.env.PAYSTACK_SECRET_KEY || "";
const keyMode = paymentKey.startsWith("sk_test_") ? "test" : paymentKey.startsWith("sk_live_") ? "live" : "";
const configuredMode = (process.env.PAYSTACK_MODE || "").toLowerCase();
const expectedMode = production ? "live" : "test";
const paymentReady = Boolean(keyMode && configuredMode === keyMode && configuredMode === expectedMode);
check("Paystack mode", paymentReady, `${configuredMode} mode matches the key prefix for this environment`,
  `configure PAYSTACK_MODE=${expectedMode} with a matching ${expectedMode}-key prefix`);

console.log("\nAPI configuration checks (credential values are never printed)");
let missing = 0;
for (const item of checks) {
  console.log((item.ready ? "[OK]   " : "[NEEDS] ") + item.name + ": " + item.message);
  if (!item.ready) missing += 1;
}
console.log("\nThe check does not contact email, AI, OAuth, or Paystack providers.");
if (missing) {
  console.log(missing + " configuration item(s) need attention.");
  process.exitCode = 1;
} else {
  console.log("API configuration checks pass.");
}
