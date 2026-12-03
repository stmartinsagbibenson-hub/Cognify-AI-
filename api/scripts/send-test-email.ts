import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ROOT = path.resolve(API_ROOT, "..");
if (process.env.NODE_ENV !== "production" && process.env.COGNIFY_SKIP_DOTENV !== "true") {
  dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });
}

const recipient = process.argv[2]?.trim();
if (!recipient || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,63}$/.test(recipient)) {
  console.error("Usage: npm run email:test -- you@yourdomain.com");
  process.exit(2);
}

if (process.env.NODE_ENV === "production") {
  console.error("Test email sending is disabled in production.");
  process.exit(2);
}

const { emailService } = await import("../src/services/email.js");
if (!emailService.configured) {
  console.error("Email delivery is not configured. Run npm run doctor for a credential-safe status.");
  process.exit(1);
}

try {
  const result = await emailService.send({
    to: recipient,
    subject: "Cognify email delivery check",
    idempotencyKey: "cognify-test-email-" + randomUUID(),
    text: "This is a test message to confirm Cognify can send email through Resend.",
    html: "<p>This is a test message to confirm Cognify can send email through Resend.</p>",
  });
  if (!result.sent) throw new Error("Email provider did not accept the test message.");
  console.log("Resend accepted the test email. Check the chosen inbox and its spam folder.");
} catch (error) {
  console.error("Test email failed (" + (error instanceof Error ? error.name : "provider error") + "). Check the sender and provider settings.");
  process.exitCode = 1;
}
