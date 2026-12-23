// Records which commit this build is, so the release can check that it's really live.
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

let commit = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA;
try {
  commit ??= execSync("git rev-parse HEAD").toString().trim();
} catch {
  commit = "unknown";
}
writeFileSync(join(import.meta.dirname, "..", "public", "version.txt"), commit);
