// oxlint-disable effecttsgo/node-builtin-import -- drives the fork sync script against local git fixtures.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

const scriptPath = NodePath.resolve(import.meta.dirname, "sync-upstream.mjs");
const TAG = "v1.2.10";
const BRANCH = `sync/upstream-${TAG}`;

function git(cwd: string, args: ReadonlyArray<string>): string {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr ?? result.stdout}`);
  }
  return (result.stdout ?? "").trim();
}

function initRepo(dir: string, branch: string): void {
  NodeFS.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", branch]);
  git(dir, ["config", "user.email", "fork-sync-test@example.com"]);
  git(dir, ["config", "user.name", "Fork Sync Test"]);
}

function write(dir: string, name: string, content: string): void {
  NodeFS.mkdirSync(NodePath.dirname(NodePath.join(dir, name)), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(dir, name), content);
}

function commitAll(dir: string, message: string): string {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]);
}

interface Fixture {
  readonly root: string;
  readonly mainDir: string;
  readonly buildDir: string;
  readonly stateDir: string;
  readonly originDir: string;
  readonly upstreamDir: string;
  readonly baseCommit: string;
  readonly latestCommit: string;
}

function createFixture(
  options: { conflict?: boolean; mainAtLatest?: boolean; annotatedTag?: boolean } = {},
): Fixture {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3code-fork-sync-"));
  const originDir = NodePath.join(root, "origin.git");
  const upstreamDir = NodePath.join(root, "upstream.git");
  const seedDir = NodePath.join(root, "seed");
  const mainDir = NodePath.join(root, "main");
  const buildDir = NodePath.join(root, "build");
  const stateDir = NodePath.join(root, "state");
  NodeFS.mkdirSync(originDir);
  NodeFS.mkdirSync(upstreamDir);
  git(originDir, ["init", "--bare", "-q", "-b", "main"]);
  git(upstreamDir, ["init", "--bare", "-q", "-b", "main"]);

  initRepo(seedDir, "main");
  write(seedDir, "upstream.txt", "base\n");
  const baseCommit = commitAll(seedDir, "base");
  git(seedDir, ["tag", "v1.0.0"]);
  write(seedDir, "upstream.txt", "upstream one\n");
  commitAll(seedDir, "upstream one");
  git(seedDir, ["tag", "v1.2.3"]);
  write(seedDir, "upstream.txt", "upstream two\n");
  const latestCommit = commitAll(seedDir, "upstream two");
  if (options.annotatedTag) git(seedDir, ["tag", "-a", TAG, "-m", "release"]);
  else git(seedDir, ["tag", TAG]);
  git(seedDir, ["tag", "v3.0.0-rc.1"]);
  git(seedDir, ["tag", "v9.9.9-nightly.20260101"]);
  git(seedDir, ["remote", "add", "upstream", upstreamDir]);
  git(seedDir, ["push", "-q", "upstream", "main", "--tags"]);

  initRepo(mainDir, "main");
  git(mainDir, ["remote", "add", "origin", originDir]);
  git(mainDir, ["remote", "add", "upstream", upstreamDir]);
  git(mainDir, ["fetch", "-q", "--no-tags", "upstream", "main"]);
  git(mainDir, ["reset", "--hard", baseCommit]);
  createForkBuild(root, buildDir, originDir, mainDir, options.conflict === true);

  if (options.mainAtLatest) {
    git(mainDir, ["reset", "--hard", latestCommit]);
    git(mainDir, ["tag", TAG, latestCommit]);
  }
  git(mainDir, ["push", "-q", "-u", "origin", "main"]);

  return { root, mainDir, buildDir, stateDir, originDir, upstreamDir, baseCommit, latestCommit };
}

function createForkBuild(
  root: string,
  buildDir: string,
  originDir: string,
  mainDir: string,
  conflict: boolean,
): void {
  const cloneSource = NodePath.join(root, "build-seed");
  git(root, ["clone", "-q", "--no-tags", mainDir, cloneSource]);
  NodeFS.renameSync(cloneSource, buildDir);
  git(buildDir, ["config", "user.email", "fork-sync-test@example.com"]);
  git(buildDir, ["config", "user.name", "Fork Sync Test"]);
  git(buildDir, ["remote", "set-url", "origin", originDir]);
  git(buildDir, ["switch", "-q", "-c", "build"]);
  if (conflict) {
    write(buildDir, "upstream.txt", "fork edit\n");
  } else {
    write(buildDir, "fork.txt", "fork\n");
  }
  commitAll(buildDir, "fork: build change");
  git(buildDir, ["push", "-q", "-u", "origin", "build"]);
}

function cleanup(fixture: Fixture): void {
  NodeFS.rmSync(fixture.root, { recursive: true, force: true });
}

function runSync(fixture: Fixture, args: ReadonlyArray<string>, env: Record<string, string> = {}) {
  const result = NodeChildProcess.spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: fixture.root,
    encoding: "utf8",
    env: {
      ...process.env,
      T3CODE_MAIN_DIR: fixture.mainDir,
      T3CODE_BUILD_DIR: fixture.buildDir,
      T3CODE_STATE_DIR: fixture.stateDir,
      T3CODE_UPSTREAM_REMOTE: "upstream",
      T3CODE_ORIGIN_REMOTE: "origin",
      T3CODE_GATE_CMD: "true",
      ...env,
    },
  });
  const latestJsonPath = NodePath.join(fixture.stateDir, "latest.json");
  const report = NodeFS.existsSync(latestJsonPath)
    ? (JSON.parse(NodeFS.readFileSync(latestJsonPath, "utf8")) as {
        status: string;
        tag: string | null;
        conflicts: string[];
        reasons: string[];
        candidateBranch: string | null;
        candidateSha: string | null;
        gates: Array<{ name: string; exitCode: number; logPath: string; tail: string }>;
        next: string;
      })
    : null;
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    report,
    latestMarkdown: NodeFS.existsSync(NodePath.join(fixture.stateDir, "latest.md"))
      ? NodeFS.readFileSync(NodePath.join(fixture.stateDir, "latest.md"), "utf8")
      : null,
  };
}

function snapshotRefs(repo: string): string {
  return git(repo, ["show-ref"]);
}

function snapshotObjectFiles(repo: string): string {
  const objectsDir = NodePath.resolve(repo, git(repo, ["rev-parse", "--git-path", "objects"]));
  const files: string[] = [];
  const walk = (dir: string) => {
    if (!NodeFS.existsSync(dir)) return;
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      const path = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else files.push(NodePath.relative(objectsDir, path));
    }
  };
  walk(objectsDir);
  return files.sort().join("\n");
}

function snapshotGitMetadata(repo: string): string {
  const indexPath = NodePath.resolve(repo, git(repo, ["rev-parse", "--git-path", "index"]));
  if (!NodeFS.existsSync(indexPath)) return "";
  const stat = NodeFS.statSync(indexPath, { bigint: true });
  return `${stat.size}:${stat.mtimeNs}`;
}

describe("fork upstream sync script", () => {
  it("selects the latest stable tag and dry-run leaves every ref, object, and state file untouched", () => {
    const fixture = createFixture();
    try {
      const mainBefore = snapshotRefs(fixture.mainDir);
      const buildBefore = snapshotRefs(fixture.buildDir);
      const originBefore = snapshotRefs(fixture.originDir);
      const mainObjectsBefore = snapshotObjectFiles(fixture.mainDir);
      const buildObjectsBefore = snapshotObjectFiles(fixture.buildDir);
      const mainIndexBefore = snapshotGitMetadata(fixture.mainDir);
      const buildIndexBefore = snapshotGitMetadata(fixture.buildDir);
      const result = runSync(fixture, ["--dry-run"]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain(`Tag: ${TAG}`);
      expect(result.stdout).toContain("Status: dry-run");
      expect(result.stdout).not.toContain("v9.9.9-nightly");
      expect(result.report).toBeNull();
      expect(result.latestMarkdown).toBeNull();
      expect(NodeFS.existsSync(fixture.stateDir)).toBe(false);
      expect(snapshotRefs(fixture.mainDir)).toBe(mainBefore);
      expect(snapshotRefs(fixture.buildDir)).toBe(buildBefore);
      expect(snapshotRefs(fixture.originDir)).toBe(originBefore);
      expect(snapshotObjectFiles(fixture.mainDir)).toBe(mainObjectsBefore);
      expect(snapshotObjectFiles(fixture.buildDir)).toBe(buildObjectsBefore);
      expect(snapshotGitMetadata(fixture.mainDir)).toBe(mainIndexBefore);
      expect(snapshotGitMetadata(fixture.buildDir)).toBe(buildIndexBefore);
      expect(git(fixture.mainDir, ["branch", "--show-current"])).toBe("main");
      expect(git(fixture.buildDir, ["branch", "--show-current"])).toBe("build");
    } finally {
      cleanup(fixture);
    }
  });

  it("refuses combining --dry-run with --accept without mutating anything", () => {
    const fixture = createFixture();
    try {
      const mainBefore = snapshotRefs(fixture.mainDir);
      const buildBefore = snapshotRefs(fixture.buildDir);
      const originBefore = snapshotRefs(fixture.originDir);
      const result = runSync(fixture, ["--dry-run", "--accept", TAG]);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("--dry-run cannot be combined with --accept");
      expect(NodeFS.existsSync(fixture.stateDir)).toBe(false);
      expect(snapshotRefs(fixture.mainDir)).toBe(mainBefore);
      expect(snapshotRefs(fixture.buildDir)).toBe(buildBefore);
      expect(snapshotRefs(fixture.originDir)).toBe(originBefore);
    } finally {
      cleanup(fixture);
    }
  });

  it("refuses a state directory inside a checkout", () => {
    const fixture = createFixture();
    try {
      const result = runSync(fixture, ["--dry-run"], {
        T3CODE_STATE_DIR: NodePath.join(fixture.buildDir, ".sync-state"),
      });
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("state directory inside the build checkout");
      expect(NodeFS.existsSync(NodePath.join(fixture.buildDir, ".sync-state"))).toBe(false);

      const link = NodePath.join(fixture.root, "state-link");
      NodeFS.symlinkSync(fixture.buildDir, link, "dir");
      const viaLink = runSync(fixture, ["--dry-run"], {
        T3CODE_STATE_DIR: NodePath.join(link, "nested"),
      });
      expect(viaLink.status).toBe(2);
      expect(viaLink.stderr).toContain("state directory inside the build checkout");

      const dangling = NodePath.join(fixture.root, "dangling-state");
      NodeFS.symlinkSync(NodePath.join(fixture.buildDir, "state"), dangling, "dir");
      const viaDangling = runSync(fixture, ["--dry-run"], {
        T3CODE_STATE_DIR: NodePath.join(dangling, "nested"),
      });
      expect(viaDangling.status).toBe(2);
      expect(viaDangling.stderr).toContain("state directory inside the build checkout");
    } finally {
      cleanup(fixture);
    }
  });

  it("writes an up-to-date report without mutating anything when main already has the tag", () => {
    const fixture = createFixture({ mainAtLatest: true });
    try {
      const mainBefore = snapshotRefs(fixture.mainDir);
      const buildBefore = snapshotRefs(fixture.buildDir);
      const originBefore = snapshotRefs(fixture.originDir);
      const result = runSync(fixture, [], { T3CODE_GATE_CMD: "false" });
      expect(result.status, result.stderr).toBe(0);
      expect(result.report?.status).toBe("up-to-date");
      expect(snapshotRefs(fixture.mainDir)).toBe(mainBefore);
      expect(snapshotRefs(fixture.buildDir)).toBe(buildBefore);
      expect(snapshotRefs(fixture.originDir)).toBe(originBefore);
    } finally {
      cleanup(fixture);
    }
  });

  it("refuses a dirty checkout with exit 2 and no mutation", () => {
    const fixture = createFixture();
    try {
      write(fixture.buildDir, "fork.txt", "dirty\n");
      const mainBefore = snapshotRefs(fixture.mainDir);
      const buildBefore = snapshotRefs(fixture.buildDir);
      const result = runSync(fixture, []);
      expect(result.status).toBe(2);
      expect(result.report?.status).toBe("refused");
      expect(result.report?.reasons.join("\n")).toContain("dirty");
      expect(snapshotRefs(fixture.mainDir)).toBe(mainBefore);
      expect(snapshotRefs(fixture.buildDir)).toBe(buildBefore);
      expect(git(fixture.buildDir, ["status", "--porcelain"])).toContain("fork.txt");
    } finally {
      cleanup(fixture);
    }
  });

  it("aborts a conflicting merge, restores build, and reports the conflicts", () => {
    const fixture = createFixture({ conflict: true });
    try {
      git(fixture.mainDir, ["tag", TAG, fixture.latestCommit]);
      const dryRun = runSync(fixture, ["--dry-run"]);
      expect(dryRun.status, dryRun.stderr).toBe(0);
      expect(dryRun.stdout).toContain("upstream.txt");
      expect(dryRun.latestMarkdown).toBeNull();
      const result = runSync(fixture, []);
      expect(result.status).toBe(1);
      expect(result.report?.status).toBe("conflict");
      expect(result.report?.conflicts).toContain("upstream.txt");
      expect(result.latestMarkdown).toContain("upstream.txt");
      expect(git(fixture.buildDir, ["branch", "--show-current"])).toBe("build");
      expect(git(fixture.buildDir, ["status", "--porcelain"])).toBe("");
      const branches = git(fixture.buildDir, ["branch", "--list", BRANCH]);
      expect(branches).toBe("");
      expect(git(fixture.mainDir, ["rev-parse", "HEAD"])).toBe(fixture.latestCommit);
    } finally {
      cleanup(fixture);
    }
  });

  it("replaces a stale local tag whose commit differs from the remote tag", () => {
    const fixture = createFixture();
    try {
      git(fixture.mainDir, ["tag", "-f", TAG, fixture.baseCommit]);
      const result = runSync(fixture, []);
      expect(result.status, result.stderr).toBe(0);
      expect(result.report?.status).toBe("candidate-ready");
      expect(git(fixture.mainDir, ["rev-parse", "HEAD"])).toBe(fixture.latestCommit);
      expect(git(fixture.mainDir, ["rev-parse", `refs/tags/${TAG}^{commit}`])).toBe(
        fixture.latestCommit,
      );
    } finally {
      cleanup(fixture);
    }
  });

  it("syncs when the latest stable tag is annotated", () => {
    const fixture = createFixture({ annotatedTag: true });
    try {
      const result = runSync(fixture, []);
      expect(result.status, result.stderr).toBe(0);
      expect(result.report?.status).toBe("candidate-ready");
      expect(git(fixture.mainDir, ["rev-parse", "HEAD"])).toBe(fixture.latestCommit);
      expect(git(fixture.mainDir, ["rev-parse", `refs/tags/${TAG}^{commit}`])).toBe(
        fixture.latestCommit,
      );
    } finally {
      cleanup(fixture);
    }
  });

  it("creates a candidate branch and ready metadata after a clean merge", () => {
    const fixture = createFixture();
    try {
      const buildBefore = git(fixture.buildDir, ["rev-parse", "build"]);
      const result = runSync(fixture, []);
      expect(result.status, result.stderr).toBe(0);
      expect(result.report?.status).toBe("candidate-ready");
      expect(result.report?.candidateBranch).toBe(BRANCH);
      const candidateSha = result.report?.candidateSha ?? "";
      expect(candidateSha).not.toBe("");
      expect(git(fixture.buildDir, ["rev-parse", BRANCH])).toBe(candidateSha);
      expect(git(fixture.buildDir, ["rev-parse", "HEAD"])).toBe(buildBefore);
      expect(
        git(fixture.buildDir, ["merge-base", "--is-ancestor", fixture.latestCommit, candidateSha]),
      ).toBe("");
      expect(git(fixture.buildDir, ["branch", "--show-current"])).toBe("build");
      expect(git(fixture.buildDir, ["status", "--porcelain"])).toBe("");
      expect(git(fixture.mainDir, ["rev-parse", "HEAD"])).toBe(fixture.latestCommit);
      const originMain = git(fixture.originDir, ["rev-parse", "refs/heads/main"]);
      expect(originMain).toBe(fixture.latestCommit);
      const metadata = JSON.parse(
        NodeFS.readFileSync(NodePath.join(fixture.stateDir, "candidates", `${TAG}.json`), "utf8"),
      ) as {
        status: string;
        candidateSha: string;
        gates: Array<{ exitCode: number; logPath: string }>;
      };
      expect(metadata.status).toBe("ready");
      expect(metadata.candidateSha).toBe(candidateSha);
      expect(metadata.gates).toHaveLength(1);
      expect(metadata.gates[0]?.exitCode).toBe(0);
      expect(NodeFS.existsSync(NodePath.join(fixture.stateDir, metadata.gates[0]!.logPath))).toBe(
        true,
      );
      expect(result.report?.next).toContain(`--accept ${TAG}`);
    } finally {
      cleanup(fixture);
    }
  });

  it("keeps a failed candidate branch and restores build when a gate fails", () => {
    const fixture = createFixture();
    try {
      const result = runSync(fixture, [], { T3CODE_GATE_CMD: "printf boom; exit 7" });
      expect(result.status).toBe(1);
      expect(result.report?.status).toBe("gate-failed");
      expect(result.report?.candidateBranch).toBe(BRANCH);
      expect(result.report?.gates[0]?.exitCode).toBe(7);
      expect(result.report?.gates[0]?.tail).toContain("boom");
      expect(git(fixture.buildDir, ["rev-parse", "--verify", `refs/heads/${BRANCH}`])).not.toBe("");
      expect(git(fixture.buildDir, ["branch", "--show-current"])).toBe("build");
      expect(git(fixture.buildDir, ["status", "--porcelain"])).toBe("");
      const metadata = JSON.parse(
        NodeFS.readFileSync(NodePath.join(fixture.stateDir, "candidates", `${TAG}.json`), "utf8"),
      ) as { status: string };
      expect(metadata.status).toBe("failed");

      const accept = runSync(fixture, ["--accept", TAG]);
      expect(accept.status).toBe(2);
      expect(accept.report?.status).toBe("refused");
      expect(accept.report?.reasons.join("\n")).toContain("passing gate");
    } finally {
      cleanup(fixture);
    }
  });

  it("refuses --accept when the candidate branch no longer matches recorded metadata", () => {
    const fixture = createFixture();
    try {
      const sync = runSync(fixture, []);
      expect(sync.status, sync.stderr).toBe(0);
      const buildBase = git(fixture.buildDir, ["rev-parse", "build"]);
      git(fixture.buildDir, ["update-ref", `refs/heads/${BRANCH}`, buildBase]);
      const originBuildBefore = git(fixture.originDir, ["rev-parse", "refs/heads/build"]);
      const accept = runSync(fixture, ["--accept", TAG]);
      expect(accept.status).toBe(2);
      expect(accept.report?.status).toBe("refused");
      expect(accept.report?.reasons.join("\n")).toContain("metadata recorded");
      expect(git(fixture.buildDir, ["rev-parse", "HEAD"])).toBe(buildBase);
      expect(git(fixture.originDir, ["rev-parse", "refs/heads/build"])).toBe(originBuildBefore);
    } finally {
      cleanup(fixture);
    }
  });

  it("fast-forwards build and pushes origin build when accepting a valid candidate", () => {
    const fixture = createFixture();
    try {
      const sync = runSync(fixture, []);
      expect(sync.status, sync.stderr).toBe(0);
      const candidateSha = sync.report?.candidateSha ?? "";
      const accept = runSync(fixture, ["--accept", TAG]);
      expect(accept.status, accept.stderr).toBe(0);
      expect(accept.report?.status).toBe("accepted");
      expect(git(fixture.buildDir, ["rev-parse", "HEAD"])).toBe(candidateSha);
      expect(git(fixture.originDir, ["rev-parse", "refs/heads/build"])).toBe(candidateSha);
      expect(git(fixture.buildDir, ["branch", "--show-current"])).toBe("build");
      expect(git(fixture.buildDir, ["status", "--porcelain"])).toBe("");
    } finally {
      cleanup(fixture);
    }
  });
});
