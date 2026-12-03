import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const smokeScript = path.join(root, "api", "scripts", "smoke-test.mjs");
const result = spawnSync(process.execPath, [smokeScript, ...process.argv.slice(2)], {
  cwd: path.join(root, "api"),
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  console.error("Could not start the API smoke suite.");
  process.exit(1);
}
process.exit(result.status ?? 1);
