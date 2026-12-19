/**
 * Prints Memoria's version, as the deploy workflow stamps it into the build:
 *
 *   node apps/web/scripts/version.ts   → 1.0.4
 *
 * MAJOR.MINOR come from the root package.json: raise them by hand for a big
 * change. PATCH counts the pushes to main since that line last changed, so
 * every deploy gets the next number with nothing to commit. Needs the whole
 * history (the workflow checks out with fetch-depth: 0).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const { version } = JSON.parse(
  readFileSync(`${root}/package.json`, "utf8"),
) as { version: string };
const [major, minor] = version.split(".");

// The commit that last changed the version line, and the pushes to main
// (first parents: one per merge) since.
const since = git(
  "log",
  "-1",
  "--format=%H",
  '-G"version":',
  "--",
  "package.json",
);
const patch = git("rev-list", "--count", "--first-parent", `${since}..HEAD`);

console.log(`${major}.${minor}.${patch}`);
