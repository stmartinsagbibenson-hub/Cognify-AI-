import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, "..", "..", ".env");

// Load server environment variables from the project root .env without overwriting existing OS env vars.
dotenv.config({ path: rootEnvPath });

function parsePort(rawValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(rawValue ?? "", 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
    return parsed;
  }
  return fallback;
}

export const config = {
  host: process.env.API_HOST?.trim() || "127.0.0.1",
  // Default to 3001 so the new Fastify server can run alongside the old server on port 3000.
  port: parsePort(process.env.API_PORT, 3001),
  nodeEnv: process.env.NODE_ENV || "development",
};
