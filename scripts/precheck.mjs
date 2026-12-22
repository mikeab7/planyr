#!/usr/bin/env node
/*
 * precheck.mjs — the FAST pre-PR check (2026-12-22). `npm run precheck` runs, on your own machine and in one command, the
 * things that most often turn the required `build` check red AFTER a PR is opened and cost a whole round of CI (about 7 min,
 * and a second round when `main` moved): lint, the cheap repo guards (CLAUDE.md size ceiling, doc pointers, repo weight, ...)
 * and the unit tests this change can affect. Measured 2026-12-22: PR 3334 lost a round to the CLAUDE.md size-ceiling test;
 * PR 3326 lost one to a source-text test (viewCull) and the harness-reference guard; PR 3334's second round was the dead-store
 * scan. All three are unit tests / static guards that a developer can run in about two minutes, not browser gates.
 *
 * WHAT IT RUNS (in parallel):
 *   1. `ci-parity --lane static --skip-install`  — exactly CI's `static` lane (lint + every cheap guard).
 *   2. `vitest run <selected tests>`             — the tests a change can affect, chosen four ways (see selectTests):
 *        a. every changed test file;
 *        b. the import graph (`vitest related`, via --related) of every changed source file;
 *        c. every test whose TEXT names a changed file (source-text tests read files by path: the import graph cannot see them);
 *        d. the repo-wide SCANNERS (tests that walk the tree: dead-store counts, harness-reference guard, size ceilings,
 *           single-source guards...) whenever any non-test file changed, since one new or edited file can trip them.
 *
 * WHAT IT DOES NOT REPLACE: the browser gates (Playwright against the built app) and the full unit suite still run in CI. A green
 * precheck means "none of the usual cheap failures", never "the PR will pass". `--full` runs the whole unit suite here too
 * (about 5 min on 4 cores). Nothing here is a gate CI skips; CI is unchanged.
 *
 * USAGE: npm run precheck [-- --full] [-- --select-only] [-- --base <ref>] [-- --files a,b,c]
 */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(fileURLToPath(import.meta.url), "..", "..");
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8", maxBuffer: 64 << 20 }).trim();

/** Files this branch changes against its base (committed + uncommitted + untracked). */
export function changedFiles({ base = "origin/main", files = null } = {}) {
  if (files) return files;
  let mergeBase = base;
  try { mergeBase = git("merge-base", base, "HEAD"); } catch { /* no remote base: fall back to the ref itself */ }
  const out = new Set();
  for (const cmd of [["diff", "--name-only", mergeBase], ["ls-files", "--others", "--exclude-standard"]]) {
    for (const l of git(...cmd).split("\n")) if (l) out.add(l);
  }
  return [...out].filter((f) => existsSync(join(REPO, f)) || true);
}

const SOURCE_EXT = /\.(js|jsx|mjs|cjs|ts|tsx)$/;
const isTest = (f) => /^test\/.*\.test\.js$/.test(f);

/** Tests that walk the tree or police a repo-wide property: any non-test change can trip them. */
const SCANNER_RE = /from ["']\.\.\/(ui-audit|scripts)\/[^"']*(audit|guard|census|scan)[^"']*["']|recursive: ?true|globSync|ls-files|function walk|const walk|walk\(|readdirSync\(.*(src|ui-audit|scripts|docs)|CLAUDE\.md/;

export function selectTests(changed, { testDir = join(REPO, "test") } = {}) {
  const tests = readdirSync(testDir).filter((f) => f.endsWith(".test.js"));
  const text = new Map(tests.map((f) => [f, readFileSync(join(testDir, f), "utf8")]));
  const picked = new Map(); // test path -> why
  const add = (f, why) => { if (!picked.has(f)) picked.set(f, why); };

  const nonTest = changed.filter((f) => !isTest(f));
  for (const f of changed) if (isTest(f) && existsSync(join(REPO, f))) add(f, "changed");

  // c. tests that name a changed file by repo path, or by its file name when that name is distinctive.
  const COMMON = new Set(["index.js", "index.jsx", "main.jsx", "App.jsx", "package.json", "README.md", "CLAUDE.md"]);
  for (const f of nonTest) {
    const needles = [f];
    const b = basename(f);
    if (!COMMON.has(b) && b.length > 6) needles.push(b);
    for (const [t, body] of text) if (needles.some((n) => body.includes(n))) add(`test/${t}`, `names ${f}`);
  }
  // CLAUDE.md and the docs it points at feed the rulebook/size tests whatever their text says.
  if (nonTest.some((f) => f === "CLAUDE.md" || f.startsWith("docs/decisions/"))) {
    for (const [t, body] of text) if (/CLAUDE\.md|docs\/decisions/.test(body)) add(`test/${t}`, "CLAUDE.md / decisions changed");
  }
  // d. scanners, whenever any code/doc file changed.
  if (nonTest.length) for (const [t, body] of text) if (SCANNER_RE.test(body)) add(`test/${t}`, "repo-wide scanner");

  const sourceChanged = nonTest.filter((f) => SOURCE_EXT.test(f) && existsSync(join(REPO, f)));
  return { tests: [...picked.keys()].sort(), reasons: picked, related: sourceChanged };
}

function run(label, cmd, argv) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(cmd, argv, { cwd: REPO, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FORCE_COLOR: "0" } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ label, code, out, secs: Math.round((Date.now() - t0) / 1000) }));
  });
}

async function main() {
  const files = opt("--files") ? opt("--files").split(",") : null;
  const changed = changedFiles({ base: opt("--base") || "origin/main", files });
  const sel = selectTests(changed);
  console.log(`precheck: ${changed.length} changed file(s) → ${sel.tests.length} unit test file(s) selected (of ${readdirSync(join(REPO, "test")).filter((f) => f.endsWith(".test.js")).length}).`);
  if (flag("--select-only")) { for (const t of sel.tests) console.log(`  ${t}  ← ${sel.reasons.get(t)}`); return; }

  const jobs = [];
  jobs.push(run("static lane (lint + guards)", "node", ["scripts/ci-parity.mjs", "--lane", "static", "--skip-install"]));
  const vitestArgs = flag("--full") ? ["vitest", "run"] : ["vitest", "run", ...sel.tests];
  if (flag("--full") || sel.tests.length) jobs.push(run(flag("--full") ? "full unit suite" : "selected unit tests", "npx", vitestArgs));
  if (!flag("--full") && sel.related.length) jobs.push(run("tests importing changed source", "npx", ["vitest", "related", "--run", ...sel.related]));

  const results = await Promise.all(jobs);
  let bad = 0;
  for (const r of results) {
    console.log(`\n${r.code === 0 ? "PASS" : "FAIL"}  ${r.label}  (${r.secs}s)`);
    if (r.code !== 0) {
      bad++;
      const lines = r.out.replace(/\x1b\[[0-9;]*m/g, "").split("\n");
      const hits = lines.filter((l) => /FAIL|AssertionError|✗|×|Error:|error/.test(l)).slice(0, 25);
      console.log((hits.length ? hits : lines.slice(-25)).join("\n"));
    }
  }
  console.log(bad ? `\nprecheck FAILED (${bad}) — fix before opening the PR; CI would have failed too.` : "\nprecheck passed. (CI still runs the browser gates and the full unit suite.)");
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
