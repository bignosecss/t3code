#!/usr/bin/env node
// Copies provider and environment config from the official T3 home into the fork
// home, plus provider CLI config files (not session data). Threads, attachments,
// worktrees, theme choices, and the local environment id stay behind.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const force = args.has("--force");
const copyEnvironmentId = args.has("--copy-environment-id");
const keepProviderHomes = args.has("--keep-provider-homes");
const valueAfter = (flag) => {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
};

const home = NodeOS.homedir();
const source = NodePath.resolve(valueAfter("--source") ?? NodePath.join(home, ".t3", "userdata"));
const destination = NodePath.resolve(
  valueAfter("--dest") ?? NodePath.join(home, ".t3-bdesign", "userdata"),
);
const sourceBase = NodePath.dirname(source);
const destinationBase = NodePath.dirname(destination);

// Server settings that are UI/session state, not provider or environment config.
const SETTINGS_DENY = new Set([
  "defaultTheme",
  "defaultThemeSetAt",
  "defaultAppearance",
  "defaultAppearanceSetAt",
  "favorites",
  "githubStarPromptDismissed",
  "projectSettingsFolded",
]);

// Provider CLI session/runtime state. Configuration files (config.toml, .claude.json,
// auth.json, skills, plugins) are kept.
const PROVIDER_HOME_SKIP_DIRS = new Set([
  ".tmp",
  "backups",
  "logs",
  "plans",
  "projects",
  "session-env",
  "sessions",
  "shell-snapshots",
  "shell_snapshots",
  "thread-writer-locks",
]);
const PROVIDER_HOME_SKIP_FILES = new Set([
  ".last-cleanup",
  ".sandbox_migration",
  ".sqlite-maintenance.lock",
  "session_index.jsonl",
  "session_index.jsonl.lock",
]);
const shouldSkipProviderEntry = (name) =>
  PROVIDER_HOME_SKIP_DIRS.has(name) ||
  PROVIDER_HOME_SKIP_FILES.has(name) ||
  name.endsWith(".sqlite") ||
  name.endsWith(".sqlite-wal") ||
  name.endsWith(".sqlite-shm") ||
  name.endsWith(".lock") ||
  name.endsWith(".jsonl");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(NodeFS.readFileSync(file, "utf8"));
}

function readJsonOptional(file) {
  try {
    return readJson(file);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

function writeJson(file, value) {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true, mode: 0o700 });
  NodeFS.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  NodeFS.chmodSync(file, 0o600);
}

function copyDirectoryContents(from, to) {
  NodeFS.mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const entry of NodeFS.readdirSync(from, { withFileTypes: true })) {
    const sourcePath = NodePath.join(from, entry.name);
    const destinationPath = NodePath.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryContents(sourcePath, destinationPath);
      continue;
    }
    NodeFS.copyFileSync(sourcePath, destinationPath);
    NodeFS.chmodSync(destinationPath, 0o600);
  }
}

function copyProviderConfig(from, to) {
  NodeFS.mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const entry of NodeFS.readdirSync(from, { withFileTypes: true })) {
    if (shouldSkipProviderEntry(entry.name)) continue;
    const sourcePath = NodePath.join(from, entry.name);
    const destinationPath = NodePath.join(to, entry.name);
    if (entry.isDirectory()) {
      copyProviderConfig(sourcePath, destinationPath);
      continue;
    }
    NodeFS.copyFileSync(sourcePath, destinationPath);
    // Keep owner permissions only; provider config can contain a bearer token.
    NodeFS.chmodSync(destinationPath, NodeFS.statSync(sourcePath).mode & 0o700);
  }
}

function listProviderConfigFiles(root, relative = "") {
  const files = [];
  const directory = NodePath.join(root, relative);
  if (!NodeFS.existsSync(directory)) return files;
  for (const entry of NodeFS.readdirSync(directory, { withFileTypes: true })) {
    if (shouldSkipProviderEntry(entry.name)) continue;
    const next = NodePath.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...listProviderConfigFiles(root, next));
    else files.push(next);
  }
  return files.sort();
}

function assertStopped(stateDir, label) {
  const runtimePath = NodePath.join(stateDir, "server-runtime.json");
  let runtime;
  try {
    runtime = readJson(runtimePath);
  } catch {
    return;
  }
  const pid = Number(runtime.pid);
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, 0);
  } catch {
    return;
  }
  if (!force) {
    fail(
      `${label} still has a server running (PID ${pid}). Quit ${label} first, or pass --force if you are certain it is stale.`,
    );
  }
}

function relativeFileList(root) {
  const files = [];
  const walk = (directory) => {
    for (const entry of NodeFS.readdirSync(directory, { withFileTypes: true })) {
      const path = NodePath.join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else files.push(NodePath.relative(root, path));
    }
  };
  if (NodeFS.existsSync(root)) walk(root);
  return files.sort();
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function hashFile(file) {
  return NodeCrypto.createHash("sha256").update(NodeFS.readFileSync(file)).digest("hex");
}

function encodeSecretPart(value) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function isInside(parent, child) {
  const relative = NodePath.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !NodePath.isAbsolute(relative);
}

function relocateProviderHomes(settings) {
  const instances = structuredClone(settings.providerInstances ?? {});
  const copies = new Map();
  const shared = [];
  for (const [id, instance] of Object.entries(instances)) {
    const configuredHome = instance?.config?.homePath;
    if (typeof configuredHome !== "string" || configuredHome.length === 0) continue;
    const resolvedHome = NodePath.resolve(configuredHome);
    const relative = NodePath.relative(sourceBase, resolvedHome);
    const firstSegment = relative.split(NodePath.sep)[0];
    const canRelocate =
      firstSegment === "providers" &&
      isInside(sourceBase, resolvedHome) &&
      NodeFS.existsSync(resolvedHome);
    if (!canRelocate) {
      shared.push({ id, home: configuredHome });
      continue;
    }
    const destinationHome = NodePath.join(destinationBase, relative);
    copies.set(resolvedHome, destinationHome);
    instance.config = { ...instance.config, homePath: destinationHome };
  }
  return { instances, copies, shared };
}

if (source === destination) fail("Source and destination are the same directory.");
if (isInside(source, destination) || isInside(destination, source)) {
  fail("Source and destination must not contain each other.");
}
if (!NodeFS.existsSync(source)) fail(`Source home not found: ${source}`);
assertStopped(source, "the official T3 Code");
assertStopped(destination, "the fork");

const sourceSettings = readJson(NodePath.join(source, "settings.json"));
const copiedSettings = Object.fromEntries(
  Object.entries(sourceSettings).filter(([key]) => !SETTINGS_DENY.has(key)),
);
const relocated = keepProviderHomes
  ? {
      instances: structuredClone(sourceSettings.providerInstances ?? {}),
      copies: new Map(),
      shared: [],
    }
  : relocateProviderHomes(sourceSettings);
const expectedSettings = { ...copiedSettings, providerInstances: relocated.instances };
const destinationSettingsPath = NodePath.join(destination, "settings.json");
const existingDestinationSettings = readJsonOptional(destinationSettingsPath);
const nextSettings = { ...existingDestinationSettings, ...expectedSettings };

const secretsSource = NodePath.join(source, "secrets");
const secretsDestination = NodePath.join(destination, "secrets");
const secretFiles = relativeFileList(secretsSource);
const savedEnvironmentsSource = NodePath.join(source, "saved-environments.json");
const environmentIdSource = NodePath.join(source, "environment-id");
const expectedProviderEnvSecrets = [];
for (const [id, instance] of Object.entries(relocated.instances)) {
  for (const variable of instance.environment ?? []) {
    if (variable?.valueRedacted === true) {
      expectedProviderEnvSecrets.push(
        `provider-env-${encodeSecretPart(id)}-${encodeSecretPart(variable.name)}.bin`,
      );
    }
  }
}

process.stdout.write(`Source:      ${source}\n`);
process.stdout.write(`Destination: ${destination}\n`);
process.stdout.write(
  `Provider instances: ${Object.keys(sourceSettings.providerInstances ?? {}).join(", ") || "none"}\n`,
);
for (const [id, instance] of Object.entries(relocated.instances)) {
  const environment = instance.environment?.length ?? 0;
  const models = instance.config?.customModels?.length ?? 0;
  const configuredHome = instance.config?.homePath;
  process.stdout.write(
    `  ${id}: driver=${instance.driver} enabled=${instance.enabled} env=${environment} models=${models}${configuredHome ? ` home=${configuredHome}` : ""}\n`,
  );
}
for (const { id, home: sharedHome } of relocated.shared) {
  process.stdout.write(`  ${id}: provider home stays shared at ${sharedHome}\n`);
}
process.stdout.write(`Secret files: ${secretFiles.length}\n`);
process.stdout.write(`Provider env secrets: ${expectedProviderEnvSecrets.length}\n`);
process.stdout.write(
  `Saved environments: ${NodeFS.existsSync(savedEnvironmentsSource) ? "copy" : "none"}\n`,
);
process.stdout.write(`Environment id: ${copyEnvironmentId ? "copy" : "leave fork's own"}\n`);
process.stdout.write(`Provider CLI config homes: ${relocated.copies.size} to copy\n`);
if (dryRun) {
  process.stdout.write("Dry run: no files written.\n");
  process.exit(0);
}

NodeFS.mkdirSync(destination, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-");
if (existingDestinationSettings !== undefined) {
  const backup = `${destinationSettingsPath}.bak-migrate-${stamp}`;
  NodeFS.copyFileSync(destinationSettingsPath, backup);
  NodeFS.chmodSync(backup, 0o600);
  process.stdout.write(`Backed up existing settings: ${backup}\n`);
}
writeJson(destinationSettingsPath, nextSettings);

if (NodeFS.existsSync(secretsSource)) {
  copyDirectoryContents(secretsSource, secretsDestination);
  NodeFS.chmodSync(secretsDestination, 0o700);
}
if (NodeFS.existsSync(savedEnvironmentsSource)) {
  const target = NodePath.join(destination, "saved-environments.json");
  NodeFS.copyFileSync(savedEnvironmentsSource, target);
  NodeFS.chmodSync(target, 0o600);
  readJson(target);
}
if (copyEnvironmentId && NodeFS.existsSync(environmentIdSource)) {
  const target = NodePath.join(destination, "environment-id");
  NodeFS.copyFileSync(environmentIdSource, target);
  NodeFS.chmodSync(target, 0o600);
}

const copiedProviderFiles = [];
for (const [sourceHome, destinationHome] of relocated.copies) {
  copyProviderConfig(sourceHome, destinationHome);
  for (const file of listProviderConfigFiles(sourceHome)) {
    copiedProviderFiles.push({ sourceHome, file });
  }
}

const writtenSettings = readJson(destinationSettingsPath);
if (!sameJson(writtenSettings.providerInstances, expectedSettings.providerInstances)) {
  fail("Provider instances did not round-trip through settings.json.");
}
if (!sameJson(writtenSettings.providerModelPreferences, sourceSettings.providerModelPreferences)) {
  fail("Provider model preferences did not round-trip through settings.json.");
}
const missingSecrets = secretFiles.filter(
  (file) => !NodeFS.existsSync(NodePath.join(secretsDestination, file)),
);
if (missingSecrets.length > 0) {
  fail(`Secrets missing after copy: ${missingSecrets.slice(0, 5).join(", ")}`);
}
for (const name of expectedProviderEnvSecrets) {
  const file = NodePath.join(secretsDestination, name);
  if (!NodeFS.existsSync(file)) fail(`Provider env secret missing after copy: ${name}`);
  if (NodeFS.statSync(file).size === 0) fail(`Provider env secret is empty after copy: ${name}`);
}
for (const { sourceHome, file } of copiedProviderFiles) {
  const sourceFile = NodePath.join(sourceHome, file);
  const destinationFile = NodePath.join(relocated.copies.get(sourceHome), file);
  if (!NodeFS.existsSync(destinationFile)) {
    fail(`Provider config file missing after copy: ${destinationFile}`);
  }
  if (hashFile(sourceFile) !== hashFile(destinationFile)) {
    fail(`Provider config file changed during copy: ${destinationFile}`);
  }
}

process.stdout.write(`Provider config files copied: ${copiedProviderFiles.length}\n`);
process.stdout.write("Provider and environment config copied and verified.\n");
process.stdout.write(
  "Launch the fork, then check Settings -> Providers (custom instances, endpoints, env vars) and Settings -> Environments.\n",
);
