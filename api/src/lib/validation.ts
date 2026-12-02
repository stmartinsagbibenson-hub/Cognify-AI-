export const defaultSubjects = ["Mathematics", "Biology", "Physics", "English"] as const;

export const allowedSubjects = new Set([
  "All subjects", "Mathematics", "Further Mathematics", "Biology", "Chemistry", "Physics", "Computer Science", "Basic Science", "Agricultural Science",
  "English", "Literature", "History", "Geography", "Government & Civics", "French", "Yoruba", "Igbo", "Hausa", "Civic Education", "Religious Studies", "Art & Design",
  "Economics", "Accounting", "Commerce", "Business Studies", "Financial Literacy", "Entrepreneurship", "Office Practice",
]);

export const learningLevels = new Set(["simple", "balanced", "deep"]);

export function isValidEmailAddress(email: unknown): email is string {
  if (typeof email !== "string" || email.length > 254 || /[\s\r\n]/.test(email)) return false;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (!/^[A-Z0-9!#$%&'*+\-/=?^_`{|}~.]+$/i.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => !label || label.length > 63 || !/^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/i.test(label))) return false;
  return /^(?:[A-Z]{2,63}|xn--[A-Z0-9-]{2,59})$/i.test(labels.at(-1) || "");
}

export function cleanName(value: unknown, fallback = "Student"): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  return name || fallback;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] || character);
}
