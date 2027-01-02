#!/usr/bin/env node
// Renders and installs the user-level systemd service/timer for local upstream sync.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = new Set(process.argv.slice(2));
const enable = args.has("--enable");
const disable = args.has("--disable");
const uninstall = args.has("--uninstall");
const dryRun = args.has("--dry-run");
const help = args.has("--help") || args.has("-h");

if (help) {
  process.stdout.write(
    [
      "Usage: node scripts/fork/install-systemd.mjs [--enable | --disable | --uninstall] [--dry-run]",
      "",
      "  (default)       Render and install the user units, then run systemctl --user daemon-reload.",
      "  --enable        Install, reload, and enable/start t3code-upstream-sync.timer.",
      "  --disable       Disable/stop t3code-upstream-sync.timer (unit files stay installed).",
      "  --uninstall     Disable the timer and remove the unit files.",
      "  --dry-run       Print the rendered units without writing files or calling systemctl.",
      "",
      "Environment: T3CODE_MAIN_DIR, T3CODE_BUILD_DIR, T3CODE_STATE_DIR, T3CODE_UPSTREAM_REMOTE,",
      "  T3CODE_ORIGIN_REMOTE, T3CODE_NODE_BIN, T3CODE_SYSTEMD_USER_DIR, T3CODE_SYSTEMCTL_BIN,",
      "  T3CODE_SERVICE_PATH",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

const serviceName = "t3code-upstream-sync.service";
const timerName = "t3code-upstream-sync.timer";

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
const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const canonicalPath = (path) => {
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
};
const isPathInside = (parent, child) => {
  const relative = NodePath.relative(canonicalPath(parent), canonicalPath(child));
  return relative === "" || (!relative.startsWith("..") && !NodePath.isAbsolute(relative));
};

const selectedModes = [enable, disable, uninstall].filter(Boolean).length;
if (selectedModes > 1) fail("Choose only one of --enable, --disable, or --uninstall.");
if (dryRun && selectedModes > 0) {
  fail("--dry-run cannot be combined with --enable, --disable, or --uninstall.");
}

const repoRoot = NodePath.resolve(import.meta.dirname, "../..");
const scriptPath = NodePath.join(repoRoot, "scripts/fork/sync-upstream.mjs");
const nodeBin = resolvePath(envOrDefault("T3CODE_NODE_BIN", process.execPath));
const mainDir = resolvePath(envOrDefault("T3CODE_MAIN_DIR", "/home/petro/dev/own/t3code"));
const buildDir = resolvePath(
  envOrDefault("T3CODE_BUILD_DIR", "/home/petro/dev/own/t3code-bdesign"),
);
const stateDir = resolvePath(envOrDefault("T3CODE_STATE_DIR", "~/.local/state/t3code-fork-sync"));
const upstreamRemote = envOrDefault("T3CODE_UPSTREAM_REMOTE", "upstream");
const originRemote = envOrDefault("T3CODE_ORIGIN_REMOTE", "origin");
const unitDir = resolvePath(
  envOrDefault("T3CODE_SYSTEMD_USER_DIR", NodePath.join(NodeOS.homedir(), ".config/systemd/user")),
);
const systemctlBin = envOrDefault("T3CODE_SYSTEMCTL_BIN", "systemctl");
const servicePath =
  process.env.T3CODE_SERVICE_PATH?.trim() ||
  [
    ...new Set([
      NodePath.dirname(nodeBin),
      "/home/petro/.local/node/bin",
      "/home/petro/.local/bin",
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
    ]),
  ].join(":");

if (!NodeFS.existsSync(scriptPath)) {
  fail(`Sync script not found: ${scriptPath}`);
}

for (const [label, checkout] of [
  ["main", mainDir],
  ["build", buildDir],
]) {
  for (const [kind, value] of [
    ["state", stateDir],
    ["systemd unit", unitDir],
  ]) {
    if (isPathInside(checkout, value)) {
      fail(`${kind} directory must be outside the ${label} checkout: ${value}`);
    }
  }
}

const replacements = {
  "@BUILD_DIR@": buildDir,
  "@MAIN_DIR@": mainDir,
  "@STATE_DIR@": stateDir,
  "@UPSTREAM_REMOTE@": upstreamRemote,
  "@ORIGIN_REMOTE@": originRemote,
  "@NODE_BIN@": nodeBin,
  "@SCRIPT_PATH@": scriptPath,
  "@PATH@": servicePath,
};

for (const [placeholder, rawValue] of Object.entries(replacements)) {
  if (/["\\\r\n\0]/.test(rawValue)) {
    fail(`Value for ${placeholder} contains characters unsafe for a systemd unit`);
  }
  if (/@[A-Z_]+@/.test(rawValue)) {
    fail(`Value for ${placeholder} contains a placeholder-like sequence`);
  }
}
if (/\s/.test(nodeBin) || /\s/.test(scriptPath)) {
  fail("Node and script paths must not contain whitespace");
}

function renderUnit(templateName) {
  const templatePath = NodePath.join(import.meta.dirname, "systemd", templateName);
  const template = NodeFS.readFileSync(templatePath, "utf8");
  return template.replace(/@[A-Z_]+@/g, (token) => {
    if (!(token in replacements)) fail(`${templateName} has an unresolved placeholder ${token}`);
    return replacements[token].replaceAll("%", "%%");
  });
}

const serviceUnit = renderUnit(serviceName);
const timerUnit = renderUnit(timerName);

if (dryRun) {
  process.stdout.write(`# ${serviceName}\n${serviceUnit}\n# ${timerName}\n${timerUnit}`);
  process.exit(0);
}

function runSystemctl(systemctlArgs, { allowFailure = false } = {}) {
  const result = NodeChildProcess.spawnSync(systemctlBin, systemctlArgs, { encoding: "utf8" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    const detail = result.error?.message ?? `exit ${result.status}`;
    if (allowFailure) return false;
    fail(`systemctl ${systemctlArgs.join(" ")} failed (${detail})`);
  }
  return true;
}

if (disable || uninstall) {
  runSystemctl(["--user", "disable", "--now", timerName], { allowFailure: true });
  if (uninstall) {
    for (const name of [serviceName, timerName]) {
      const path = NodePath.join(unitDir, name);
      if (NodeFS.existsSync(path)) NodeFS.unlinkSync(path);
      process.stdout.write(`removed ${path}\n`);
    }
    runSystemctl(["--user", "daemon-reload"]);
  }
  process.exit(0);
}

NodeFS.mkdirSync(unitDir, { recursive: true });
for (const [name, content] of [
  [serviceName, serviceUnit],
  [timerName, timerUnit],
]) {
  const path = NodePath.join(unitDir, name);
  NodeFS.writeFileSync(path, content);
  process.stdout.write(`wrote ${path}\n`);
}
runSystemctl(["--user", "daemon-reload"]);
if (enable) {
  runSystemctl(["--user", "enable", "--now", timerName]);
  process.stdout.write(`enabled ${timerName}\n`);
}
