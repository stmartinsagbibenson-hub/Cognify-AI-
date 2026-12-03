import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(npm, ["--prefix", path.join(root, "api"), "run", "send-test-email", "--", ...process.argv.slice(2)], {
  cwd: root,
  env: process.env,
  shell: process.platform === "win32",
  stdio: "inherit",
});
if (result.error) {
  console.error("Could not start the API test-email helper.");
  process.exit(1);
}
process.exit(result.status ?? 1);
