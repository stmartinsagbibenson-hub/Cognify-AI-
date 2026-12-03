import { createHash } from "node:crypto";
import { config } from "../config.js";
import type { UserRow } from "../database.js";

const endpoint = "https://api.resend.com/emails";
const apiKey = process.env.RESEND_API_KEY?.trim() || "";
const from = process.env.EMAIL_FROM?.trim() || "";

export const emailService = {
  get configured() {
    return (process.env.EMAIL_PROVIDER || "resend").toLowerCase() === "resend" && Boolean(apiKey && from);
  },
  async send(input: { to: string; subject: string; text: string; html: string; idempotencyKey?: string }) {
    if (!this.configured) return { sent: false as const, status: "not_configured" as const };
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.text, html: input.html }),
      signal: AbortSignal.timeout(10_000),
    });
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok || !result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string") {
      throw new Error(`Email provider did not accept the message (HTTP ${response.status}).`);
    }
    return { sent: true as const, status: "sent" as const };
  },
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] || character);
}

function firstName(user: UserRow): string {
  return user.name.trim().split(/\s+/)[0] || "Student";
}

function messageHtml(title: string, name: string, body: string, link: string, label: string): string {
  return `<main style="margin:0;background:#f1eee5;padding:36px 16px;font-family:Arial,sans-serif;color:#18313b"><section style="max-width:560px;margin:auto;background:#fffaf0;border:1px solid #d8e2dc;border-radius:18px;padding:34px"><div style="font-size:14px;font-weight:800;color:#176f69">Cognify</div><h1 style="margin:22px 0 10px;font-size:27px">${escapeHtml(title)}</h1><p style="color:#53636a;line-height:1.65">Hi ${escapeHtml(name)}, ${escapeHtml(body)}</p><p style="margin:26px 0"><a href="${escapeHtml(link)}" style="display:inline-block;border-radius:10px;background:#176f69;color:#fff;padding:13px 18px;text-decoration:none;font-weight:700">${escapeHtml(label)}</a></p><p style="font-size:13px;color:#718087">If you did not request this, you can ignore this message.</p></section></main>`;
}

export async function sendVerificationEmail(user: UserRow, token: string) {
  const name = firstName(user);
  const url = new URL("/", config.publicAppOrigin);
  url.hash = new URLSearchParams({ verifyEmail: token }).toString();
  const link = url.toString();
  if (config.logAuthLinks) {
    console.info(`[dev] Email verification link for ${user.email}: ${link}`);
  }
  if (!emailService.configured) return config.logAuthLinks ? "logged" : "not_configured";
  const result = await emailService.send({
    to: user.email,
    subject: "Verify your Cognify email address",
    idempotencyKey: `cognify-email-verification-${user.id}-${createHash("sha256").update(token).digest("hex")}`,
    text: `Hi ${name},\n\nVerify your email to finish creating your Cognify profile: ${link}\n\nThis link expires in 24 hours.`,
    html: messageHtml("Verify your email", name, "confirm this inbox to finish creating your profile.", link, "Verify email"),
  });
  return result.sent ? "sent" : "not_configured";
}

export async function sendWelcomeEmail(user: UserRow) {
  if (!emailService.configured) return "not_configured";
  const name = firstName(user);
  const link = config.publicAppOrigin;
  await emailService.send({
    to: user.email,
    subject: `Welcome to Cognify, ${name}!`,
    idempotencyKey: `cognify-welcome-${user.id}`,
    text: `Hi ${name},\n\nYour Cognify profile is ready. Open Cognify: ${link}`,
    html: messageHtml("Welcome to Cognify", name, "your profile is ready. Continue with lessons, practice, and your study plan.", link, "Open Cognify"),
  });
  return "sent";
}

export async function sendPasswordResetEmail(user: UserRow, token: string) {
  const name = firstName(user);
  const url = new URL("/", config.publicAppOrigin);
  url.hash = new URLSearchParams({ resetPassword: token }).toString();
  const link = url.toString();
  if (config.logAuthLinks) {
    console.info(`[dev] Password reset link for ${user.email}: ${link}`);
  }
  if (!emailService.configured) return config.logAuthLinks ? "logged" : "not_configured";
  const result = await emailService.send({
    to: user.email,
    subject: "Reset your Cognify password",
    idempotencyKey: `cognify-password-reset-${user.id}-${createHash("sha256").update(token).digest("hex")}`,
    text: `Hi ${name},\n\nChoose a new Cognify password: ${link}\n\nThis link expires in one hour.`,
    html: messageHtml("Reset your password", name, "use the button below to choose a new password.", link, "Choose a new password"),
  });
  return result.sent ? "sent" : "not_configured";
}
