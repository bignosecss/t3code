#!/usr/bin/env node
// Local upstream sync for the fork: fast-forwards the release mirror, builds a gated
// candidate branch in the build checkout, and accepts it with an explicit --accept.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const acceptIndex = args.indexOf("--accept");
const acceptTag = acceptIndex === -1 ? undefined : args[acceptIndex + 1];
const helpRequested = args.includes("--help") || args.includes("-h");

if (helpRequested) {
  process.stdout.write(
    [
      "Usage: node scripts/fork/sync-upstream.mjs [--dry-run] [--accept <tag>]",
      "",
      "  (default)       Fetch the latest stable upstream tag, update main, and build a gated",
      "                  candidate branch in the build checkout.",
      "  --dry-run       Report the latest tag and what would happen without changing git state.",
      "  --accept <tag>  Fast-forward build to a recorded passing candidate and push origin build.",
      "",
      "Environment: T3CODE_MAIN_DIR, T3CODE_BUILD_DIR, T3CODE_STATE_DIR,",
      "  T3CODE_UPSTREAM_REMOTE, T3CODE_ORIGIN_REMOTE, T3CODE_MAIN_BRANCH, T3CODE_BUILD_BRANCH,",
      "  T3CODE_GATE_CMD, T3CODE_PNPM_BIN, T3CODE_CHECK_CHANGED_TIMEOUT",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

if (dryRun && (acceptTag !== undefined || args.includes("--accept"))) {
  process.stderr.write("--dry-run cannot be combined with --accept.\n");
  process.exit(2);
}

const expandHome = (value) =>
  value === "~"
    ? NodeOS.homedir()
    : value.startsWith("~/")
      ? NodePath.join(NodeOS.homedir(), value.slice(2))
      : value;
const envOrDefault = (name, fallback) => {
  const value = process.env[name]?.trim();
  return value ? value : fallback;
};
const resolvePath = (value) => NodePath.resolve(expandHome(value));
const config = {
  mainDir: resolvePath(envOrDefault("T3CODE_MAIN_DIR", "/home/petro/dev/own/t3code")),
  buildDir: resolvePath(envOrDefault("T3CODE_BUILD_DIR", "/home/petro/dev/own/t3code-bdesign")),
  stateDir: resolvePath(envOrDefault("T3CODE_STATE_DIR", "~/.local/state/t3code-fork-sync")),
  upstreamRemote: envOrDefault("T3CODE_UPSTREAM_REMOTE", "upstream"),
  originRemote: envOrDefault("T3CODE_ORIGIN_REMOTE", "origin"),
  mainBranch: envOrDefault("T3CODE_MAIN_BRANCH", "main"),
  buildBranch: envOrDefault("T3CODE_BUILD_BRANCH", "build"),
  gateCmd: process.env.T3CODE_GATE_CMD?.trim() || undefined,
  pnpmBin: envOrDefault("T3CODE_PNPM_BIN", "pnpm"),
  checkChangedTimeout: envOrDefault("T3CODE_CHECK_CHANGED_TIMEOUT", "1800"),
};

const latestReportPath = NodePath.join(config.stateDir, "latest.md");
const latestJsonPath = NodePath.join(config.stateDir, "latest.json");
const historyPath = NodePath.join(config.stateDir, "history.log");
const candidatesDir = NodePath.join(config.stateDir, "candidates");
const logsDir = NodePath.join(config.stateDir, "logs");
const STABLE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

function canonicalPath(path) {
  const queue = NodePath.resolve(path).split(NodePath.sep).filter(Boolean);
  let resolved = NodePath.sep;
  let steps = 0;
  while (queue.length > 0) {
    if (++steps > 4096) return NodePath.resolve(path);
    const segment = queue.shift();
    const next = NodePath.join(resolved, segment);
    let stat;
    try {
      stat = NodeFS.lstatSync(next);
    } catch {
      return NodePath.join(next, ...queue);
    }
    if (!stat.isSymbolicLink()) {
      resolved = next;
      continue;
    }
    let target;
    try {
      target = NodeFS.readlinkSync(next);
    } catch {
      return NodePath.join(next, ...queue);
    }
    const targetSegments = NodePath.resolve(NodePath.dirname(next), target)
      .split(NodePath.sep)
      .filter(Boolean);
    queue.unshift(...targetSegments);
    resolved = NodePath.sep;
  }
  return resolved;
}

function isPathInside(parent, child) {
  const relative = NodePath.relative(canonicalPath(parent), canonicalPath(child));
  return relative === "" || (!relative.startsWith("..") && !NodePath.isAbsolute(relative));
}

for (const [label, checkout] of [
  ["main", config.mainDir],
  ["build", config.buildDir],
]) {
  if (isPathInside(checkout, config.stateDir)) {
    process.stderr.write(
      `refusing state directory inside the ${label} checkout: ${config.stateDir}\n`,
    );
    process.exit(2);
  }
}

function ensureStateDirs() {
  NodeFS.mkdirSync(config.stateDir, { recursive: true });
  NodeFS.mkdirSync(candidatesDir, { recursive: true });
  NodeFS.mkdirSync(logsDir, { recursive: true });
}

function atomicWrite(path, content) {
  ensureStateDirs();
  const temp = `${path}.${process.pid}.${NodeCrypto.randomBytes(4).toString("hex")}.tmp`;
  NodeFS.writeFileSync(temp, content);
  NodeFS.renameSync(temp, path);
}

function safeTag(tag) {
  return tag.replace(/[^A-Za-z0-9._-]/g, "_");
}

function candidateBranch(tag) {
  return `sync/upstream-${tag}`;
}

function candidatePath(tag) {
  return NodePath.join(candidatesDir, `${safeTag(tag)}.json`);
}

function readCandidate(tag) {
  try {
    return JSON.parse(NodeFS.readFileSync(candidatePath(tag), "utf8"));
  } catch {
    return null;
  }
}

function writeCandidate(tag, metadata) {
  atomicWrite(candidatePath(tag), `${JSON.stringify(metadata, null, 2)}\n`);
}

function git(dir, gitArgs, options = {}) {
  const result = NodeChildProcess.spawnSync("git", ["-C", dir, ...gitArgs], {
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
      LC_ALL: "C",
    },
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  return result;
}

function gitOut(dir, gitArgs) {
  const result = git(dir, gitArgs);
  if (result.status !== 0) {
    throw new Error(
      `git ${gitArgs.join(" ")} failed in ${dir}: ${(result.stderr ?? result.stdout ?? "").trim()}`,
    );
  }
  return result.stdout.trim();
}

function localTagCommit(dir, tag) {
  const result = git(dir, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`]);
  return result.status === 0 ? result.stdout.trim() : null;
}

function branchCommit(dir, branch) {
  const result = git(dir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
  return result.status === 0 ? result.stdout.trim() : null;
}

function isAncestor(dir, ancestor, descendant) {
  return git(dir, ["merge-base", "--is-ancestor", ancestor, descendant]).status === 0;
}

function isGitWorktree(dir) {
  if (!NodeFS.existsSync(dir)) return false;
  const result = git(dir, ["rev-parse", "--is-inside-work-tree"]);
  return result.status === 0 && result.stdout.trim() === "true";
}

function inspectCheckout(dir, expectedBranch, label) {
  if (!NodeFS.existsSync(dir)) {
    return { ok: false, reason: `${label} checkout is missing: ${dir}` };
  }
  if (!isGitWorktree(dir)) {
    return { ok: false, reason: `${label} checkout is not a git worktree: ${dir}` };
  }
  const markers = [
    "MERGE_HEAD",
    "REBASE_HEAD",
    "rebase-merge",
    "rebase-apply",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "BISECT_LOG",
  ];
  for (const marker of markers) {
    const gitPath = git(dir, ["rev-parse", "--git-path", marker]);
    if (gitPath.status !== 0) continue;
    const path = NodePath.resolve(dir, gitPath.stdout.trim());
    if (NodeFS.existsSync(path)) {
      return { ok: false, reason: `${label} checkout has an in-progress operation (${marker})` };
    }
  }
  const branchResult = git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (branchResult.status !== 0) {
    return {
      ok: false,
      reason: `${label} checkout is on a detached HEAD, expected ${expectedBranch}`,
    };
  }
  const branch = branchResult.stdout.trim();
  if (branch !== expectedBranch) {
    return { ok: false, reason: `${label} checkout is on ${branch}, expected ${expectedBranch}` };
  }
  const status = git(dir, ["status", "--porcelain"]);
  if (status.status !== 0) {
    return { ok: false, reason: `${label} checkout status failed: ${status.stderr.trim()}` };
  }
  if (status.stdout.trim() !== "") {
    const lines = status.stdout.trim().split(/\r?\n/).slice(0, 8);
    return {
      ok: false,
      reason: `${label} checkout is dirty (${lines.join("; ")})`,
      dirty: lines,
    };
  }
  return { ok: true, branch, head: gitOut(dir, ["rev-parse", "HEAD"]) };
}

function selectLatestStableTag(dir, remote) {
  const result = git(dir, ["ls-remote", "--tags", remote, "v*"]);
  if (result.status !== 0) {
    return { error: `git ls-remote ${remote} failed: ${(result.stderr ?? "").trim()}` };
  }
  const byTag = new Map();
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [sha, ref] = line.split(/\s+/);
    if (!sha || !ref?.startsWith("refs/tags/")) continue;
    const peeled = ref.endsWith("^{}");
    const tag = ref.slice("refs/tags/".length).replace(/\^\{\}$/, "");
    const match = STABLE_TAG.exec(tag);
    if (!match) continue;
    const entry = byTag.get(tag) ?? {
      tag,
      version: match.slice(1).map(Number),
      remoteSha: null,
      remoteCommit: null,
    };
    if (peeled) entry.remoteCommit = sha;
    else entry.remoteSha = sha;
    byTag.set(tag, entry);
  }
  const tags = [...byTag.values()].map((entry) => ({
    ...entry,
    remoteCommit: entry.remoteCommit ?? entry.remoteSha,
  }));
  if (tags.length === 0) return { error: `no stable vMAJOR.MINOR.PATCH tags found on ${remote}` };
  if (tags.some((entry) => !entry.remoteSha || !entry.remoteCommit)) {
    return { error: `could not resolve stable tag refs on ${remote}` };
  }
  tags.sort((a, b) => {
    for (let index = 0; index < 3; index += 1) {
      const diff = a.version[index] - b.version[index];
      if (diff !== 0) return diff;
    }
    return a.tag.localeCompare(b.tag);
  });
  const selected = tags[tags.length - 1];
  return { tag: selected.tag, remoteSha: selected.remoteSha, remoteCommit: selected.remoteCommit };
}

function conflictPreview(tagCommit) {
  // Keep --dry-run strictly read-only: merge-tree writes tree objects, so give it a temp object store.
  const objectsDir = NodePath.resolve(
    config.buildDir,
    gitOut(config.buildDir, ["rev-parse", "--git-path", "objects"]),
  );
  const tempObjects = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3code-merge-tree-"));
  try {
    const result = git(
      config.buildDir,
      ["merge-tree", "--write-tree", "--name-only", "--no-messages", config.buildBranch, tagCommit],
      {
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OBJECT_DIRECTORY: tempObjects,
          GIT_ALTERNATE_OBJECT_DIRECTORIES: objectsDir,
          GIT_OPTIONAL_LOCKS: "0",
          LC_ALL: "C",
        },
      },
    );
    if (result.status === 0) return { conflicts: [] };
    if (result.status === 1) {
      const lines = result.stdout.split(/\r?\n/).filter(Boolean);
      const conflicts = lines.slice(1);
      return { conflicts };
    }
    return { conflicts: null, error: (result.stderr ?? "").trim() };
  } finally {
    NodeFS.rmSync(tempObjects, { recursive: true, force: true });
  }
}

function makeReport(fields) {
  const timestamp = fields.timestamp ?? new Date().toISOString();
  return {
    timestamp,
    mode: fields.mode,
    status: fields.status,
    tag: fields.tag ?? null,
    tagCommit: fields.tagCommit ?? null,
    mainSha: fields.mainSha ?? null,
    candidateBranch: fields.candidateBranch ?? null,
    candidateSha: fields.candidateSha ?? null,
    conflicts: fields.conflicts ?? [],
    statusShort: fields.statusShort ?? null,
    gates: fields.gates ?? [],
    steps: fields.steps ?? [],
    reasons: fields.reasons ?? [],
    summary: fields.summary ?? "",
    next: fields.next ?? "",
    logDir: fields.logDir ?? null,
  };
}

function renderReport(report) {
  const lines = ["# T3 Code fork upstream sync", ""];
  lines.push(`- Time: ${report.timestamp}`);
  lines.push(`- Mode: ${report.mode}`);
  lines.push(`- Status: ${report.status}`);
  if (report.tag) lines.push(`- Tag: ${report.tag}`);
  if (report.tagCommit) lines.push(`- Tag commit: ${report.tagCommit}`);
  if (report.mainSha) lines.push(`- Main: ${config.mainBranch} @ ${report.mainSha}`);
  if (report.candidateBranch) {
    lines.push(
      `- Candidate: ${report.candidateBranch}${report.candidateSha ? ` @ ${report.candidateSha}` : ""}`,
    );
  }
  if (report.summary) lines.push(`- Summary: ${report.summary}`);
  if (report.reasons.length > 0) {
    lines.push("", "## Reasons", "", ...report.reasons.map((reason) => `- ${reason}`));
  }
  if (report.conflicts.length > 0) {
    lines.push("", "## Conflicts", "", ...report.conflicts.map((file) => `- ${file}`));
  }
  if (report.statusShort) {
    lines.push("", "## Short status", "", "```text", report.statusShort, "```");
  }
  if (report.steps.length > 0) {
    lines.push("", "## Planned steps", "", ...report.steps.map((step) => `- ${step}`));
  }
  if (report.gates.length > 0) {
    lines.push("", "## Gates", "");
    for (const gate of report.gates) {
      const result = gate.exitCode === 0 ? "pass" : `FAIL (exit ${gate.exitCode ?? "signal"})`;
      lines.push(
        `- ${gate.name}: ${result} (${gate.durationMs}ms) — \`${gate.command}\` — \`${gate.logPath}\``,
      );
      if (gate.exitCode !== 0 && gate.tail) {
        lines.push("", "```text", gate.tail, "```", "");
      }
    }
  }
  if (report.logDir) lines.push("", `Logs: \`${report.logDir}\``);
  if (report.next) lines.push("", "## Next", "", "```sh", report.next, "```");
  lines.push("");
  return lines.join("\n");
}

function finish(fields, exitCode, { persist = true } = {}) {
  const report = makeReport(fields);
  const markdown = renderReport(report);
  if (!persist) {
    process.stdout.write(markdown);
    process.stdout.write("Dry run: nothing written.\n");
    process.exit(exitCode);
  }
  ensureStateDirs();
  atomicWrite(latestReportPath, markdown);
  atomicWrite(latestJsonPath, `${JSON.stringify(report, null, 2)}\n`);
  const summary =
    `${report.status}${report.tag ? ` ${report.tag}` : ""}${report.summary ? `: ${report.summary}` : ""}`
      .replace(/\s+/g, " ")
      .trim();
  NodeFS.appendFileSync(historyPath, `${report.timestamp} | ${summary} | ${latestReportPath}\n`);
  process.stdout.write(markdown);
  process.stdout.write(`Report: ${latestReportPath}\n`);
  process.exit(exitCode);
}

function runGate(gate, logDir, index) {
  const startedAt = Date.now();
  const result = NodeChildProcess.spawnSync(gate.command, gate.args, {
    cwd: config.buildDir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${NodePath.dirname(process.execPath)}:${process.env.PATH ?? ""}`,
      LC_ALL: "C",
      LANG: "C",
      ...gate.env,
    },
    maxBuffer: 64 * 1024 * 1024,
    ...(gate.shell ? { shell: true } : {}),
  });
  const spawnError = result.error ? `\n[spawn error] ${result.error.message}\n` : "";
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}${spawnError}`;
  const logFile = NodePath.join(logDir, `${String(index).padStart(2, "0")}-${gate.slug}.log`);
  const command = gate.shell ? gate.command : `${gate.command} ${gate.args.join(" ")}`;
  NodeFS.writeFileSync(logFile, `$ ${command}\n\n${output}`);
  const lines = output.trimEnd().split(/\r?\n/).filter(Boolean);
  const exitCode = result.status ?? (result.error ? 127 : null);
  return {
    name: gate.name,
    command,
    exitCode,
    signal: result.signal ?? null,
    durationMs: Date.now() - startedAt,
    logPath: NodePath.relative(config.stateDir, logFile),
    tail: lines.slice(-20).join("\n"),
    passed: exitCode === 0,
  };
}

function gateSpecs(lockfileChanged) {
  const vp = NodePath.join(config.buildDir, "node_modules", ".bin", "vp");
  if (config.gateCmd) {
    return [
      { name: "custom gate", slug: "custom-gate", command: config.gateCmd, args: [], shell: true },
    ];
  }
  const gates = [];
  if (lockfileChanged) {
    gates.push({
      name: "pnpm install --frozen-lockfile",
      slug: "pnpm-install",
      command: config.pnpmBin,
      args: ["install", "--frozen-lockfile"],
    });
  }
  gates.push(
    { name: "fork:check", slug: "fork-check", command: vp, args: ["run", "fork:check"] },
    {
      name: "fork:sync:check",
      slug: "fork-sync-check",
      command: vp,
      args: ["run", "fork:sync:check"],
    },
    {
      name: "check:changed",
      slug: "check-changed",
      command: vp,
      args: ["run", "check:changed", "--compact"],
      env: { CHECK_CHANGED_TIMEOUT: config.checkChangedTimeout },
    },
    {
      name: "theme tests",
      slug: "theme-tests",
      command: vp,
      args: [
        "test",
        "run",
        "packages/shared/src/themeBdesign.test.ts",
        "apps/web/src/fork/bdesign/theme.browser.test.tsx",
        "apps/web/src/themeBoot.test.ts",
      ],
    },
  );
  return gates;
}

function readOnlyChecks() {
  const reasons = [];
  const mainCheck = inspectCheckout(config.mainDir, config.mainBranch, "main");
  const buildCheck = inspectCheckout(config.buildDir, config.buildBranch, "build");
  if (!mainCheck.ok) reasons.push(mainCheck.reason);
  if (!buildCheck.ok) reasons.push(buildCheck.reason);
  return { mainCheck, buildCheck, reasons };
}

function runDryRun() {
  const dry = (fields, code) => finish(fields, code, { persist: false });
  const { mainCheck, reasons } = readOnlyChecks();
  if (reasons.length > 0) {
    return dry(
      {
        mode: "dry-run",
        status: "refused",
        reasons,
        summary: "checkouts are not ready",
        next: "Fix the listed checkout issues, then rerun with --dry-run.",
      },
      2,
    );
  }
  const latest = selectLatestStableTag(config.mainDir, config.upstreamRemote);
  if (latest.error) {
    return dry(
      {
        mode: "dry-run",
        status: "error",
        reasons: [latest.error],
        summary: "could not list upstream stable tags",
      },
      1,
    );
  }
  const { tag, remoteCommit } = latest;
  const localCommit = localTagCommit(config.mainDir, tag);
  const localMatchesRemote = localCommit !== null && localCommit === remoteCommit;
  const tagCommit = localMatchesRemote ? localCommit : null;
  if (tagCommit && isAncestor(config.mainDir, tagCommit, config.mainBranch)) {
    return dry(
      {
        mode: "dry-run",
        status: "up-to-date",
        tag,
        tagCommit,
        mainSha: mainCheck.head,
        summary: `${config.mainBranch} already contains ${tag}; nothing would change`,
        next: "Nothing to do.",
      },
      0,
    );
  }
  const reasonsOut = [];
  const steps = [];
  const branchName = candidateBranch(tag);
  const existingBranch = branchCommit(config.buildDir, branchName);
  if (existingBranch) {
    const metadata = readCandidate(tag);
    const recorded = metadata?.status === "ready" && metadata.candidateSha === existingBranch;
    if (recorded) {
      return dry(
        {
          mode: "dry-run",
          status: "candidate-ready",
          tag,
          tagCommit,
          mainSha: mainCheck.head,
          candidateBranch: branchName,
          candidateSha: existingBranch,
          summary: "recorded candidate already exists; --accept would fast-forward and push",
          next: `node scripts/fork/sync-upstream.mjs --accept ${tag}`,
        },
        0,
      );
    }
    reasonsOut.push(
      `${branchName} already exists and is not a recorded ready candidate; refusing to overwrite`,
    );
  }
  if (!tagCommit) {
    steps.push(
      `fetch tag ${tag} (${remoteCommit}) from ${config.upstreamRemote} (--no-tags, single tag ref${localCommit ? ", replacing stale local tag" : ""})`,
    );
    steps.push(
      `fast-forward ${config.mainBranch} to ${tag} if possible, then push ${config.originRemote} ${config.mainBranch}`,
    );
  } else {
    if (!isAncestor(config.mainDir, mainCheck.head, tagCommit)) {
      reasonsOut.push(
        `${config.mainBranch} at ${mainCheck.head} cannot fast-forward to ${tag} (${tagCommit})`,
      );
    } else {
      steps.push(`fast-forward ${config.mainBranch} ${mainCheck.head} -> ${tagCommit}`);
      steps.push(`push ${config.originRemote} ${config.mainBranch}`);
    }
    const preview = conflictPreview(tagCommit);
    if (preview.conflicts && preview.conflicts.length > 0) {
      steps.push(
        `create ${branchName} from ${config.buildBranch} and merge ${tag}: predicted conflicts in ${preview.conflicts.length} file(s) (${preview.conflicts.join(", ")})`,
      );
    } else if (preview.conflicts) {
      steps.push(
        `create ${branchName} from ${config.buildBranch} and merge ${tag} (clean merge predicted)`,
      );
    }
  }
  steps.push(
    `run gates on ${branchName} via node_modules/.bin/vp: fork:check, fork:sync:check, check:changed, theme browser tests`,
  );
  steps.push(
    `switch ${config.buildDir} back to ${config.buildBranch}, leave ${branchName} for --accept`,
  );
  if (reasonsOut.length > 0) {
    return dry(
      {
        mode: "dry-run",
        status: "refused",
        tag,
        tagCommit,
        mainSha: mainCheck.head,
        reasons: reasonsOut,
        steps,
        summary: "dry run found blockers; no changes made",
        next: "Resolve the blockers, then rerun with --dry-run.",
      },
      2,
    );
  }
  return dry(
    {
      mode: "dry-run",
      status: "dry-run",
      tag,
      tagCommit,
      mainSha: mainCheck.head,
      candidateBranch: branchName,
      steps,
      summary: `would sync ${tag}; no refs, branches, checkouts, remotes, or state files changed`,
      next: "Rerun without --dry-run to perform the sync.",
    },
    0,
  );
}

function runAuto() {
  const { mainCheck, buildCheck, reasons } = readOnlyChecks();
  if (reasons.length > 0) {
    return finish(
      {
        mode: "auto",
        status: "refused",
        reasons,
        summary: "checkouts are not ready",
        next: "Fix the listed checkout issues, then rerun.",
      },
      2,
    );
  }
  const latest = selectLatestStableTag(config.mainDir, config.upstreamRemote);
  if (latest.error) {
    return finish(
      {
        mode: "auto",
        status: "error",
        reasons: [latest.error],
        summary: "could not list upstream stable tags",
      },
      1,
    );
  }
  const { tag, remoteCommit } = latest;
  let tagCommit = localTagCommit(config.mainDir, tag);
  if (tagCommit === remoteCommit && isAncestor(config.mainDir, tagCommit, config.mainBranch)) {
    return finish(
      {
        mode: "auto",
        status: "up-to-date",
        tag,
        tagCommit,
        mainSha: mainCheck.head,
        summary: `${config.mainBranch} already contains ${tag}; no mutation performed`,
        next: "Nothing to do.",
      },
      0,
    );
  }
  if (tagCommit !== remoteCommit) {
    const fetched = git(config.mainDir, [
      "fetch",
      "--no-tags",
      config.upstreamRemote,
      `+refs/tags/${tag}:refs/tags/${tag}`,
    ]);
    if (fetched.status !== 0) {
      return finish(
        {
          mode: "auto",
          status: "error",
          tag,
          reasons: [`git fetch tag ${tag} failed: ${(fetched.stderr ?? "").trim()}`],
          summary: "could not fetch the latest stable tag",
          next: "Check network/remote access and rerun.",
        },
        1,
      );
    }
    tagCommit = localTagCommit(config.mainDir, tag);
    if (!tagCommit || tagCommit !== remoteCommit) {
      return finish(
        {
          mode: "auto",
          status: "error",
          tag,
          reasons: [
            `tag ${tag} resolved to ${tagCommit ?? "nothing"} after fetch, expected ${remoteCommit}`,
          ],
          summary: "fetched tag does not match the advertised remote tag",
        },
        1,
      );
    }
    if (isAncestor(config.mainDir, tagCommit, config.mainBranch)) {
      return finish(
        {
          mode: "auto",
          status: "up-to-date",
          tag,
          tagCommit,
          mainSha: mainCheck.head,
          summary: `${config.mainBranch} already contains ${tag}`,
          next: "Nothing to do.",
        },
        0,
      );
    }
  }

  if (!isAncestor(config.mainDir, mainCheck.head, tagCommit)) {
    return finish(
      {
        mode: "auto",
        status: "refused",
        tag,
        tagCommit,
        reasons: [
          `${config.mainBranch} at ${mainCheck.head} cannot fast-forward to ${tag} (${tagCommit})`,
        ],
        summary: "main has diverged from the upstream tag",
        next: `Resolve ${config.mainBranch} manually, then rerun.`,
      },
      2,
    );
  }

  const branchName = candidateBranch(tag);
  const existingBranch = branchCommit(config.buildDir, branchName);
  if (existingBranch) {
    const metadata = readCandidate(tag);
    const gatesPassed =
      Array.isArray(metadata?.gates) &&
      metadata.gates.length > 0 &&
      metadata.gates.every((gate) => gate.exitCode === 0);
    if (metadata?.status === "ready" && metadata.candidateSha === existingBranch && gatesPassed) {
      return finish(
        {
          mode: "auto",
          status: "candidate-ready",
          tag,
          tagCommit,
          mainSha: mainCheck.head,
          candidateBranch: branchName,
          candidateSha: existingBranch,
          gates: metadata.gates,
          summary: "recorded candidate already exists; no overwrite performed",
          next: `node scripts/fork/sync-upstream.mjs --accept ${tag}`,
        },
        0,
      );
    }
    return finish(
      {
        mode: "auto",
        status: "refused",
        tag,
        tagCommit,
        mainSha: mainCheck.head,
        candidateBranch: branchName,
        candidateSha: existingBranch,
        reasons: [
          `${branchName} already exists at ${existingBranch} and is not a recorded ready candidate`,
        ],
        summary: "refusing to overwrite existing branch",
        next: `Inspect ${branchName} in ${config.buildDir}; delete or rename it, then rerun.`,
      },
      2,
    );
  }

  const ffMain = git(config.mainDir, ["merge", "--ff-only", tagCommit]);
  if (ffMain.status !== 0) {
    return finish(
      {
        mode: "auto",
        status: "error",
        tag,
        tagCommit,
        mainSha: mainCheck.head,
        reasons: [`fast-forwarding ${config.mainBranch} failed: ${(ffMain.stderr ?? "").trim()}`],
        summary: "main fast-forward failed",
      },
      1,
    );
  }
  const mainNew = gitOut(config.mainDir, ["rev-parse", "HEAD"]);
  const pushMain = git(config.mainDir, ["push", config.originRemote, config.mainBranch]);
  if (pushMain.status !== 0) {
    return finish(
      {
        mode: "auto",
        status: "push-failed",
        tag,
        tagCommit,
        mainSha: mainNew,
        reasons: [
          `git push ${config.originRemote} ${config.mainBranch} failed: ${(pushMain.stderr ?? "").trim()}`,
        ],
        summary: `${config.mainBranch} fast-forwarded locally at ${mainNew}, but push failed`,
        next: `Push ${config.mainBranch} from ${config.mainDir}, then rerun.`,
      },
      1,
    );
  }

  const switchCandidate = git(config.buildDir, ["switch", "-c", branchName, config.buildBranch]);
  if (switchCandidate.status !== 0) {
    return finish(
      {
        mode: "auto",
        status: "error",
        tag,
        tagCommit,
        mainSha: mainNew,
        candidateBranch: branchName,
        reasons: [`creating ${branchName} failed: ${(switchCandidate.stderr ?? "").trim()}`],
        summary: "could not create candidate branch",
      },
      1,
    );
  }

  const mergeResult = git(config.buildDir, ["merge", "--no-edit", tagCommit]);
  if (mergeResult.status !== 0) {
    const conflicts = git(config.buildDir, ["diff", "--name-only", "--diff-filter=U"])
      .stdout.trim()
      .split(/\r?\n/)
      .filter(Boolean);
    const shortStatus = git(config.buildDir, ["status", "--short"]).stdout.trim();
    git(config.buildDir, ["merge", "--abort"]);
    git(config.buildDir, ["switch", config.buildBranch]);
    const head = branchCommit(config.buildDir, config.buildBranch);
    if (branchCommit(config.buildDir, branchName) === head) {
      git(config.buildDir, ["branch", "-d", branchName]);
    }
    return finish(
      {
        mode: "auto",
        status: "conflict",
        tag,
        tagCommit,
        mainSha: mainNew,
        candidateBranch: branchName,
        conflicts,
        statusShort: shortStatus,
        reasons: [
          `git merge --no-edit ${tagCommit} failed${conflicts.length > 0 ? " with conflicts" : ""}`,
        ],
        summary: `merge conflict in ${conflicts.length} file(s); candidate branch aborted and checkout restored to ${config.buildBranch}`,
        next: `Resolve manually in ${config.buildDir}: git switch -c ${branchName} ${config.buildBranch} && git merge ${tag}`,
      },
      1,
    );
  }

  const candidateSha = gitOut(config.buildDir, ["rev-parse", "HEAD"]);
  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const logDir = NodePath.join(logsDir, `${runId}-${safeTag(tag)}`);
  NodeFS.mkdirSync(logDir, { recursive: true });
  const lockfileChanged =
    git(config.buildDir, [
      "diff",
      "--name-only",
      config.buildBranch,
      "HEAD",
      "--",
      "pnpm-lock.yaml",
    ]).stdout.trim() !== "";
  const gates = gateSpecs(lockfileChanged).map((gate, index) => runGate(gate, logDir, index + 1));
  const passed = gates.every((gate) => gate.exitCode === 0);
  const metadata = {
    tag,
    tagCommit,
    candidateBranch: branchName,
    candidateSha,
    baseBuildSha: buildCheck.head,
    mainSha: mainNew,
    status: passed ? "ready" : "failed",
    createdAt: new Date().toISOString(),
    gates,
  };
  writeCandidate(tag, metadata);

  const switchBack = git(config.buildDir, ["switch", config.buildBranch]);
  if (switchBack.status !== 0) {
    return finish(
      {
        mode: "auto",
        status: "error",
        tag,
        tagCommit,
        mainSha: mainNew,
        candidateBranch: branchName,
        candidateSha,
        gates,
        logDir,
        reasons: [
          `could not switch ${config.buildDir} back to ${config.buildBranch}: ${(switchBack.stderr ?? "").trim()}`,
        ],
        summary: "candidate created but build checkout is not back on build",
      },
      1,
    );
  }

  if (!passed) {
    const failed = gates.filter((gate) => gate.exitCode !== 0).map((gate) => gate.name);
    return finish(
      {
        mode: "auto",
        status: "gate-failed",
        tag,
        tagCommit,
        mainSha: mainNew,
        candidateBranch: branchName,
        candidateSha,
        gates,
        logDir,
        reasons: [`gate failure: ${failed.join(", ")}`],
        summary: `candidate ${candidateSha} kept for inspection; ${config.buildDir} restored to ${config.buildBranch}`,
        next: `Inspect the gate logs in ${logDir}, resolve on ${branchName} or delete it, then rerun.`,
      },
      1,
    );
  }

  return finish(
    {
      mode: "auto",
      status: "candidate-ready",
      tag,
      tagCommit,
      mainSha: mainNew,
      candidateBranch: branchName,
      candidateSha,
      gates,
      logDir,
      summary: `candidate ${branchName} @ ${candidateSha} passed ${gates.length} gate(s)`,
      next: `node scripts/fork/sync-upstream.mjs --accept ${tag}`,
    },
    0,
  );
}

function runAccept(tag) {
  if (!tag || tag.startsWith("-")) {
    return finish(
      {
        mode: "accept",
        status: "refused",
        reasons: ["--accept requires a tag argument, e.g. --accept v0.1.18"],
        summary: "missing tag",
      },
      2,
    );
  }
  const buildCheck = inspectCheckout(config.buildDir, config.buildBranch, "build");
  if (!buildCheck.ok) {
    return finish(
      {
        mode: "accept",
        status: "refused",
        tag,
        reasons: [buildCheck.reason],
        summary: "build checkout is not ready",
        next: "Fix the build checkout, then rerun --accept.",
      },
      2,
    );
  }
  const metadata = readCandidate(tag);
  if (!metadata) {
    return finish(
      {
        mode: "accept",
        status: "refused",
        tag,
        reasons: [`no recorded candidate metadata at ${candidatePath(tag)}`],
        summary: "candidate not recorded",
      },
      2,
    );
  }
  const reasons = [];
  if (metadata.tag !== tag) reasons.push(`metadata tag ${metadata.tag} does not match ${tag}`);
  const gatesPassed =
    Array.isArray(metadata.gates) &&
    metadata.gates.length > 0 &&
    metadata.gates.every((gate) => gate.exitCode === 0);
  if (metadata.status !== "ready" || !gatesPassed) {
    reasons.push(
      `candidate status is ${metadata.status ?? "unknown"} without a full passing gate set`,
    );
  }
  const branchName = candidateBranch(tag);
  if (metadata.candidateBranch && metadata.candidateBranch !== branchName) {
    reasons.push(`metadata branch ${metadata.candidateBranch} does not match ${branchName}`);
  }
  const existingSha = branchCommit(config.buildDir, branchName);
  if (!existingSha) {
    reasons.push(`candidate branch ${branchName} does not exist`);
  } else if (existingSha !== metadata.candidateSha) {
    reasons.push(
      `candidate branch ${branchName} is at ${existingSha}, metadata recorded ${metadata.candidateSha}`,
    );
  }
  if (existingSha && !isAncestor(config.buildDir, buildCheck.head, existingSha)) {
    reasons.push(
      `${config.buildBranch} at ${buildCheck.head} cannot fast-forward to ${existingSha}`,
    );
  }
  if (reasons.length > 0) {
    return finish(
      {
        mode: "accept",
        status: "refused",
        tag,
        tagCommit: metadata.tagCommit ?? null,
        mainSha: metadata.mainSha ?? null,
        candidateBranch: branchName,
        candidateSha: existingSha,
        reasons,
        summary: "candidate does not match its recorded passing metadata",
        next: `Inspect ${candidatePath(tag)} and rerun the sync to build a fresh candidate.`,
      },
      2,
    );
  }
  const merge = git(config.buildDir, ["merge", "--ff-only", existingSha]);
  if (merge.status !== 0) {
    return finish(
      {
        mode: "accept",
        status: "error",
        tag,
        tagCommit: metadata.tagCommit ?? null,
        mainSha: metadata.mainSha ?? null,
        candidateBranch: branchName,
        candidateSha: existingSha,
        reasons: [`git merge --ff-only ${existingSha} failed: ${(merge.stderr ?? "").trim()}`],
        summary: "build fast-forward failed",
      },
      1,
    );
  }
  const mergedSha = gitOut(config.buildDir, ["rev-parse", "HEAD"]);
  if (mergedSha !== existingSha) {
    return finish(
      {
        mode: "accept",
        status: "error",
        tag,
        tagCommit: metadata.tagCommit ?? null,
        mainSha: metadata.mainSha ?? null,
        candidateBranch: branchName,
        candidateSha: existingSha,
        reasons: [`${config.buildBranch} is at ${mergedSha} after merge, expected ${existingSha}`],
        summary: "build moved while accepting the candidate",
      },
      1,
    );
  }
  const push = git(config.buildDir, [
    "push",
    config.originRemote,
    `${mergedSha}:refs/heads/${config.buildBranch}`,
  ]);
  if (push.status !== 0) {
    return finish(
      {
        mode: "accept",
        status: "push-failed",
        tag,
        tagCommit: metadata.tagCommit ?? null,
        mainSha: metadata.mainSha ?? null,
        candidateBranch: branchName,
        candidateSha: existingSha,
        reasons: [
          `git push ${config.originRemote} ${config.buildBranch} failed: ${(push.stderr ?? "").trim()}`,
        ],
        summary: `${config.buildBranch} fast-forwarded locally to ${existingSha}, but push failed`,
        next: `Push ${config.buildBranch} from ${config.buildDir} manually.`,
      },
      1,
    );
  }
  const accepted = {
    ...metadata,
    acceptedAt: new Date().toISOString(),
  };
  writeCandidate(tag, accepted);
  return finish(
    {
      mode: "accept",
      status: "accepted",
      tag,
      tagCommit: metadata.tagCommit ?? null,
      mainSha: metadata.mainSha ?? null,
      candidateBranch: branchName,
      candidateSha: existingSha,
      gates: metadata.gates,
      summary: `${config.buildBranch} fast-forwarded to ${existingSha} and pushed to ${config.originRemote}`,
      next: "None. Package from the build branch when ready.",
    },
    0,
  );
}

if (acceptTag !== undefined || args.includes("--accept")) {
  runAccept(acceptTag);
} else if (dryRun) {
  runDryRun();
} else {
  runAuto();
}
