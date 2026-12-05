import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(currentDir, "..", "..");
const isProduction = process.env.NODE_ENV === "production";

// Development uses the shared root environment file; isolated scripts can opt out without opening it.
if (!isProduction && process.env.COGNIFY_SKIP_DOTENV !== "true") {
  dotenv.config({ path: path.join(projectRoot, ".env") });
}

function parsePort(rawValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(rawValue ?? "", 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : fallback;
}

const apiPort = parsePort(process.env.API_PORT ?? process.env.PORT, 3000);
const appUrl = process.env.APP_URL?.trim() || process.env.PUBLIC_APP_URL?.trim();

export const config = {
  host: process.env.API_HOST?.trim() || process.env.HOST?.trim() || (isProduction ? "0.0.0.0" : "127.0.0.1"),
  port: apiPort,
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  // Auth links contain single-use credentials. Only explicit local development can log them.
  logAuthLinks: !isProduction && (process.env.NODE_ENV || "development") === "development"
    && process.env.DEV_LOG_AUTH_LINKS === "true",
  trustProxy: process.env.TRUST_PROXY === "true",
  cookieSecure: process.env.COOKIE_SECURE,
  publicAppOrigin: (() => {
    try {
      const parsed = new URL(appUrl || (isProduction ? `http://localhost:${apiPort}` : "http://localhost:5173"));
      return parsed.origin;
    } catch {
      return `http://localhost:${apiPort}`;
    }
  })(),
  databasePath: process.env.DATABASE_PATH === ":memory:"
    ? ":memory:"
    : path.resolve(projectRoot, process.env.DATABASE_PATH || "data/cognify.sqlite"),
  freePeriodMs: 30 * 24 * 60 * 60 * 1000,
  sessionMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
};

function validEmail(value: string | undefined): boolean {
  return Boolean(value && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,63}$/.test(value));
}

function validSender(value: string | undefined): boolean {
  const match = String(value || "").trim().match(/^(?:[^<>\r\n]*<)?([^<>\s]+@[^<>\s]+)(?:>)?$/);
  if (!match || !validEmail(match[1])) return false;
  const domain = match[1].split("@").at(-1)?.toLowerCase() || "";
  return domain !== "example.com" && !domain.endsWith(".example") && !domain.endsWith(".test");
}

function validateStartupConfig(): void {
  const issues: string[] = [];
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) issues.push("Install Node.js 22.13 or later.");
  const rawPort = process.env.API_PORT ?? process.env.PORT;
  if (rawPort && (!Number.isInteger(Number(rawPort)) || Number(rawPort) < 1 || Number(rawPort) > 65535)) {
    issues.push("Set API_PORT or PORT to an integer from 1 to 65535.");
  }
  if (process.env.TRUST_PROXY && !["true", "false"].includes(process.env.TRUST_PROXY)) {
    issues.push("Set TRUST_PROXY to true or false.");
  }
  if (config.isProduction) {
    const configuredUrl = process.env.APP_URL?.trim() || process.env.PUBLIC_APP_URL?.trim();
    let publicUrl: URL | null = null;
    try { publicUrl = configuredUrl ? new URL(configuredUrl) : null; }
    catch { publicUrl = null; }
    if (!publicUrl || publicUrl.protocol !== "https:" || publicUrl.username || publicUrl.password
      || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash) {
      issues.push("Set APP_URL to the HTTPS origin of the production site.");
    }
    if (!["0.0.0.0", "::"].includes(config.host)) issues.push("Set API_HOST=0.0.0.0 so the production host can reach Cognify.");
    if (config.cookieSecure !== "true") issues.push("Set COOKIE_SECURE=true for production HTTPS cookies.");
    if ((process.env.EMAIL_PROVIDER || "resend").toLowerCase() !== "resend"
      || !process.env.RESEND_API_KEY?.trim() || !validSender(process.env.EMAIL_FROM)) {
      issues.push("Configure EMAIL_PROVIDER=resend, RESEND_API_KEY, and EMAIL_FROM on your verified sending domain.");
    }
    if (!validEmail(process.env.ADMIN_EMAIL?.trim()) || (process.env.ADMIN_ACCESS_KEY || "").length < 32) {
      issues.push("Set a valid ADMIN_EMAIL and an ADMIN_ACCESS_KEY of at least 32 characters.");
    }
    if (!process.env.GOOGLE_CLIENT_ID?.trim() || !process.env.GOOGLE_CLIENT_SECRET?.trim()) {
      issues.push("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for production sign-in.");
    }
    if (!process.env.GROQ_API_KEY?.trim()) issues.push("Set GROQ_API_KEY before using the production learning tools.");
  }
  if (issues.length) throw new Error(`Cognify API startup configuration is invalid:\n- ${issues.join("\n- ")}`);
}

validateStartupConfig();
