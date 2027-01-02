// oxlint-disable effecttsgo/node-builtin-import -- drives the systemd installer against temp dirs and a fake systemctl.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

const installerPath = NodePath.resolve(import.meta.dirname, "install-systemd.mjs");
const scriptPath = NodePath.resolve(import.meta.dirname, "sync-upstream.mjs");
const serviceName = "t3code-upstream-sync.service";
const timerName = "t3code-upstream-sync.timer";

function runInstaller(root: string, args: ReadonlyArray<string>, env: Record<string, string> = {}) {
  const result = NodeChildProcess.spawnSync(process.execPath, [installerPath, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      T3CODE_MAIN_DIR: "/fixture/main",
      T3CODE_BUILD_DIR: "/fixture/build",
      T3CODE_STATE_DIR: "/fixture/state",
      T3CODE_NODE_BIN: process.execPath,
      T3CODE_SYSTEMD_USER_DIR: NodePath.join(root, "user"),
      T3CODE_SYSTEMCTL_BIN: NodePath.join(root, "bin/systemctl"),
      ...env,
    },
  });
  const callsPath = NodePath.join(root, "calls.log");
  const calls = NodeFS.existsSync(callsPath)
    ? NodeFS.readFileSync(callsPath, "utf8").trim().split(/\r?\n/).filter(Boolean)
    : [];
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "", calls };
}

function createInstallerFixture() {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-systemd-install-"));
  const binDir = NodePath.join(root, "bin");
  NodeFS.mkdirSync(binDir, { recursive: true });
  const callsPath = NodePath.join(root, "calls.log");
  NodeFS.writeFileSync(
    NodePath.join(binDir, "systemctl"),
    `#!/bin/sh\necho "systemctl $*" >> "${callsPath}"\n`,
    { mode: 0o755 },
  );
  return root;
}

describe("fork systemd installer", () => {
  it("installs rendered absolute units without enabling, and can enable, disable, and uninstall", () => {
    const root = createInstallerFixture();
    try {
      const install = runInstaller(root, []);
      expect(install.status, install.stderr).toBe(0);
      expect(install.calls).toEqual(["systemctl --user daemon-reload"]);
      const service = NodeFS.readFileSync(NodePath.join(root, "user", serviceName), "utf8");
      expect(service).toContain(`ExecStart=${process.execPath} ${scriptPath}`);
      expect(service).toContain("TimeoutStartSec=3600");
      expect(service).toContain("WorkingDirectory=/fixture/build");
      expect(service).toContain('Environment="T3CODE_MAIN_DIR=/fixture/main"');
      expect(service).toContain('Environment="T3CODE_STATE_DIR=/fixture/state"');
      expect(service).toContain("/usr/bin");
      const timer = NodeFS.readFileSync(NodePath.join(root, "user", timerName), "utf8");
      expect(timer).toContain("OnCalendar=*-*-* 09:00:00");
      expect(timer).toContain("Persistent=true");
      expect(timer).toContain("RandomizedDelaySec=15m");

      const enable = runInstaller(root, ["--enable"]);
      expect(enable.status, enable.stderr).toBe(0);
      expect(enable.calls).toContain("systemctl --user enable --now t3code-upstream-sync.timer");

      const disable = runInstaller(root, ["--disable"]);
      expect(disable.status, disable.stderr).toBe(0);
      expect(disable.calls.at(-1)).toBe(
        "systemctl --user disable --now t3code-upstream-sync.timer",
      );
      expect(NodeFS.existsSync(NodePath.join(root, "user", timerName))).toBe(true);

      const uninstall = runInstaller(root, ["--uninstall"]);
      expect(uninstall.status, uninstall.stderr).toBe(0);
      expect(NodeFS.existsSync(NodePath.join(root, "user", serviceName))).toBe(false);
      expect(NodeFS.existsSync(NodePath.join(root, "user", timerName))).toBe(false);
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  });

  it("prints rendered units in --dry-run without writing or calling systemctl", () => {
    const root = createInstallerFixture();
    try {
      const result = runInstaller(root, ["--dry-run"]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.calls).toEqual([]);
      expect(result.stdout).toContain("OnCalendar=*-*-* 09:00:00");
      expect(NodeFS.existsSync(NodePath.join(root, "user"))).toBe(false);
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects conflicting flags, unsafe values, and paths inside a checkout", () => {
    const root = createInstallerFixture();
    try {
      expect(runInstaller(root, ["--enable", "--dry-run"]).status).toBe(1);
      expect(runInstaller(root, ["--enable", "--uninstall"]).status).toBe(1);
      expect(
        runInstaller(root, [], { T3CODE_UPSTREAM_REMOTE: 'upstream" T3CODE_STATE_DIR=/tmp/x' })
          .status,
      ).toBe(1);
      expect(runInstaller(root, [], { T3CODE_UPSTREAM_REMOTE: "@PATH@" }).status).toBe(1);
      expect(runInstaller(root, [], { T3CODE_STATE_DIR: "/fixture/build/state" }).status).toBe(1);
      expect(
        runInstaller(root, [], { T3CODE_SYSTEMD_USER_DIR: "/fixture/main/units" }).status,
      ).toBe(1);

      const buildDir = NodePath.join(root, "repo-build");
      NodeFS.mkdirSync(buildDir, { recursive: true });
      const link = NodePath.join(root, "build-link");
      NodeFS.symlinkSync(buildDir, link, "dir");
      expect(
        runInstaller(root, [], {
          T3CODE_BUILD_DIR: buildDir,
          T3CODE_STATE_DIR: NodePath.join(link, "nested"),
        }).status,
      ).toBe(1);
      const dangling = NodePath.join(root, "dangling-build");
      NodeFS.symlinkSync(NodePath.join(buildDir, "state"), dangling, "dir");
      expect(
        runInstaller(root, [], {
          T3CODE_BUILD_DIR: buildDir,
          T3CODE_STATE_DIR: NodePath.join(dangling, "nested"),
        }).status,
      ).toBe(1);
      expect(NodeFS.existsSync(NodePath.join(root, "user"))).toBe(false);
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  });
});
