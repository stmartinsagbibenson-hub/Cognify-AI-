import dotenv from "dotenv";
import { DatabaseSync } from "node:sqlite";
import { access, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ROOT = path.resolve(API_ROOT, "..");
if (process.env.NODE_ENV !== "production" && process.env.COGNIFY_SKIP_DOTENV !== "true") {
  dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });
}

const databasePath = process.env.DATABASE_PATH === ":memory:"
  ? ":memory:"
  : path.resolve(PROJECT_ROOT, process.env.DATABASE_PATH || "data/cognify.sqlite");
if (databasePath === ":memory:") throw new Error("A memory-only SQLite database cannot be backed up.");

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const defaultDestination = path.join(PROJECT_ROOT, "data", "backups", `cognify-${stamp}.sqlite`);
const destinationArg = process.argv[2];
const destination = destinationArg
  ? path.resolve(PROJECT_ROOT, destinationArg)
  : defaultDestination;
if (destination === databasePath) throw new Error("Backup destination must differ from DATABASE_PATH.");
await stat(databasePath);
await mkdir(path.dirname(destination), { recursive: true });
try {
  await access(destination);
  throw new Error("Backup destination already exists; choose a new path.");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const source = new DatabaseSync(databasePath);
try {
  source.exec("PRAGMA busy_timeout=5000;");
  const escaped = destination.replace(/'/g, "''");
  source.exec("VACUUM INTO '" + escaped + "'");
} finally {
  source.close();
}

const backup = new DatabaseSync(destination, { readOnly: true });
try {
  const result = backup.prepare("PRAGMA integrity_check").get();
  if (result.integrity_check !== "ok") throw new Error("Backup integrity check failed.");
} finally {
  backup.close();
}
console.log("SQLite backup created and integrity-checked: " + destination);
