#!/usr/bin/env node
// Guards the fork's bdesign skin: lockfile freshness, size budget, no remote
// fetches, and every skin hook resolving to something the app really renders.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const repoRoot = NodePath.resolve(import.meta.dirname, "../..");
const skinDir = NodePath.join(repoRoot, "apps/web/src/fork/bdesign");
const lockPath = NodePath.join(repoRoot, "bdesign.lock.json");
const generatedTokensPath = NodePath.join(skinDir, "tokens.generated.css");
const generatedThemePath = NodePath.join(repoRoot, "packages/shared/src/themeBdesign.ts");
const uiComponentsDir = NodePath.join(repoRoot, "apps/web/src/components/ui");
const appComponentsDir = NodePath.join(repoRoot, "apps/web/src");

// Full v0.7.0 surface coverage (shell, chat, settings, diagnostics, Git Graph) plus the
// generated token sheet stays a single ~104 KB adopted stylesheet.
const SKIN_CSS_BUDGET_BYTES = 120_000;
const GENERATED_CSS_FILE = "tokens.generated.css";
// Every hand-written sheet a person may edit. The generated token sheet is
// rebuilt by scripts/fork/sync-bdesign.mjs and gets hashed, not linted.
const HAND_WRITTEN_CSS_FILES = new Set([
  "bridge.css",
  "primitives.css",
  "primitives-extra.css",
  "surfaces.css",
]);
// Slots the skin targets that no app component renders yet. Add entries only
// for third-party or dynamically rendered hooks; dead selectors should be fixed.
const ALLOWED_UNRENDERED_SLOTS = new Set([]);
// Non-slot hooks the skin depends on. `data-variant`/`data-size` values can
// still drift; the attribute names at least must stay in the app tree.
const REQUIRED_DATA_ATTRIBUTES = [
  "data-active-tab",
  "data-app-modal",
  "data-app-sidebar",
  "data-chat-canvas",
  "data-chat-column",
  "data-chat-composer-form",
  "data-chat-composer-main-surface",
  "data-chat-composer-prompt",
  "data-chat-composer-resting-controls",
  "data-chat-composer-stack",
  "data-chat-composer-surface",
  "data-chat-header",
  "data-chat-markdown",
  "data-chat-markdown-artifact-template",
  "data-chat-thread-status-line",
  "data-background-work-details",
  "data-bdesign-destructive",
  "data-bdesign-heading",
  "data-bdesign-hero-cta",
  "data-bdesign-tracking",
  "data-browser-resize-grip",
  "data-browser-resize-handle",
  "data-command-palette",
  "data-context-chip",
  "data-context-menu",
  "data-composer-sync-status",
  "data-diagnostics-divider",
  "data-diagnostics-stat",
  "data-diagnostics-stat-label",
  "data-diagnostics-stat-value",
  "data-diagnostics-stats-grid",
  "data-diff-comment-annotation",
  "data-draft-project-trigger",
  "data-floating-card",
  "data-floating-surface",
  "data-ghost-bar",
  "data-git-action-detail",
  "data-git-graph-details",
  "data-git-graph-file-row",
  "data-git-graph-header",
  "data-git-graph-message",
  "data-git-graph-panel",
  "data-git-graph-ref",
  "data-git-graph-row",
  "data-image-annotation-label",
  "data-image-annotation-swatch",
  "data-image-annotation-toolbar",
  "data-footnote-ref",
  "data-labs-warning-backdrop",
  "data-live-activity-focus",
  "data-live-tool-shine",
  "data-option-tile",
  "data-provider-list",
  "data-footnotes",
  "data-markdown-alert",
  "data-markdown-alert-label",
  "data-markdown-details-summary",
  "data-markdown-mermaid",
  "data-pr-detail-collapsible",
  "data-preview-browser-badge",
  "data-preview-browser-dialog",
  "data-preview-browser-overlay",
  "data-preview-browser-toolbar",
  "data-preview-browser-viewport",
  "data-preview-panel-mode",
  "data-preview-panel-shell",
  "data-preview-view",
  "data-provider-update-main",
  "data-right-panel-launcher",
  "data-right-panel-surface-content",
  "data-right-panel-tab",
  "data-right-panel-tabbar",
  "data-sidebar-update-capsule",
  "data-terminal-stack",
  "data-selected",
  "data-semantic-tone",
  "data-selected-tab",
  "data-settings-page-scroll",
  "data-settings-scroll-target",
  "data-settings-section",
  "data-settings-slider",
  "data-settings-table",
  'data-slot="field-shell"',
  "data-sidebar-control",
  "data-sidebar-row",
  "data-status-loop",
  "data-streaming",
  "data-surface-subheader",
  "data-telemetry-badge",
  "data-telemetry-category",
  "data-telemetry-error",
  "data-telemetry-header",
  "data-telemetry-stat",
  "data-telemetry-stat-detail",
  "data-telemetry-stat-label",
  "data-telemetry-stat-value",
  "data-terminal-owner",
  "data-theme-color-role",
  "data-theme-editor-panel",
  "data-theme-id",
  "data-theme-library-card",
  "data-thread-details-card",
  "data-thread-find-bar",
  "data-thread-now-line",
  "data-tone",
  "data-unstyled",
  "data-thread-terminal-drawer",
  "data-timeline-root",
  "data-timeline-row-kind",
  "data-tools-table-group",
  "data-tools-table-header",
  "data-tools-table-row",
  "data-usage-chart-tooltip",
  "data-user-message-attribution",
  "data-user-message-body",
  "data-user-message-bubble",
  "data-user-message-footer",
  "data-v2-item-type",
  "data-workspace-area",
  "data-workspace-page-container",
  "data-workspace-page-header",
  "data-workspace-page-width",
  "data-workspace-titlebar-controls",
];

const errors = [];

function fail(path, message) {
  errors.push(`${path}: ${message}`);
}

function relative(path) {
  return NodePath.relative(repoRoot, path);
}

function lineAt(text, index) {
  let line = 1;
  for (let offset = 0; offset < index; offset += 1) {
    if (text.charCodeAt(offset) === 10) line += 1;
  }
  return line;
}

function sha256File(path) {
  return NodeCrypto.createHash("sha256").update(NodeFS.readFileSync(path)).digest("hex");
}

function readText(path) {
  try {
    return NodeFS.readFileSync(path, "utf8");
  } catch (error) {
    fail(relative(path), `cannot read: ${error.message}`);
    return null;
  }
}

function* walkFiles(dir) {
  let entries;
  try {
    entries = NodeFS.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = NodePath.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(path);
    else yield path;
  }
}

function checkLockfile() {
  const text = readText(lockPath);
  if (text === null) return;

  let lock;
  try {
    lock = JSON.parse(text);
  } catch (error) {
    fail(relative(lockPath), `cannot parse: ${error.message}`);
    return;
  }

  const generated = lock?.generated;
  if (
    typeof generated !== "object" ||
    generated === null ||
    typeof generated.tokensCss !== "string" ||
    typeof generated.themeTs !== "string"
  ) {
    fail(relative(lockPath), "missing generated.tokensCss or generated.themeTs");
    return;
  }

  const hashes = [
    ["generated.tokensCss", generated.tokensCss, generatedTokensPath],
    ["generated.themeTs", generated.themeTs, generatedThemePath],
  ];
  for (const [label, expected, path] of hashes) {
    if (!NodeFS.existsSync(path)) {
      fail(relative(path), "generated file is missing; run vp run fork:sync");
      continue;
    }
    const actual = sha256File(path);
    if (actual !== expected) {
      fail(
        relative(path),
        `sha256 does not match bdesign.lock.json ${label} (lock ${expected.slice(0, 12)}..., disk ${actual.slice(0, 12)}...); run vp run fork:sync`,
      );
    }
  }
}

function readSkinSheets() {
  let names;
  try {
    names = NodeFS.readdirSync(skinDir).filter((name) => name.endsWith(".css"));
  } catch (error) {
    fail(relative(skinDir), `cannot read skin directory: ${error.message}`);
    return new Map();
  }
  const sheets = new Map();
  for (const name of names.sort()) {
    const text = readText(NodePath.join(skinDir, name));
    if (text !== null) sheets.set(name, text);
  }
  return sheets;
}

function maskCssComments(css) {
  // Keep newlines so reported line numbers still point at the source.
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

function cssFunctionArguments(text, start) {
  let depth = 1;
  let quote = null;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (quote !== null) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index);
    }
  }
  return text.slice(start);
}

function cssFunctionReferences(name, args) {
  if (name.toLowerCase() === "url") {
    const value = args
      .trim()
      .replace(/^(["'])([\s\S]*)\1$/, "$2")
      .trim();
    return value ? [value] : [];
  }
  const quoted = [...args.matchAll(/(["'])((?:\\.|(?!\1)[\s\S])*)\1/g)]
    .map((match) => match[2].trim())
    // image-set descriptors (1x) and font formats (woff2) are not addresses.
    .filter((value) => /[:/#.]/.test(value) || value.startsWith("#"));
  if (quoted.length > 0) return quoted;
  const bare = args.trim();
  return bare ? [bare.split(/[\s,]+/)[0]] : [];
}

function checkFetchingCss(name, text) {
  const masked = maskCssComments(text);
  const path = relative(NodePath.join(skinDir, name));

  for (const match of masked.matchAll(/@import\b/gi)) {
    fail(path, `@import is not allowed (line ${lineAt(masked, match.index)})`);
  }

  for (const match of masked.matchAll(/\b(url|image-set|src)\s*\(/gi)) {
    const name = match[1];
    const references = cssFunctionReferences(
      name,
      cssFunctionArguments(masked, match.index + match[0].length),
    );
    for (const reference of references) {
      if (/^data:/i.test(reference) || reference.startsWith("#")) continue;
      fail(
        path,
        `${name}(${reference.slice(0, 80)}) can fetch; only data: and # references are allowed (line ${lineAt(masked, match.index)})`,
      );
    }
  }
}

const SLOT_DEFINITION = /(?<!\[)(?:["']data-slot["']|data-slot)\s*[:=]\s*["']([a-zA-Z0-9_-]+)["']/g;

function collectSlotDefinitions(dir) {
  const slots = new Set();
  for (const path of walkFiles(dir)) {
    if (!path.endsWith(".tsx")) continue;
    if (/\.(?:test|spec|story)\.tsx$/.test(path)) continue;
    const text = readText(path);
    if (text === null) continue;
    for (const match of text.matchAll(SLOT_DEFINITION)) slots.add(match[1]);
  }
  return slots;
}

function checkSlots(sheets, definedSlots) {
  for (const [name, text] of sheets) {
    const masked = maskCssComments(text);
    const path = relative(NodePath.join(skinDir, name));
    for (const match of masked.matchAll(/\[data-slot=(?:"([^"]+)"|'([^']+)')\]/g)) {
      const slot = match[1] ?? match[2];
      if (definedSlots.has(slot) || ALLOWED_UNRENDERED_SLOTS.has(slot)) continue;
      fail(
        path,
        `[data-slot="${slot}"] matches no component; add data-slot="${slot}" or allowlist it (line ${lineAt(masked, match.index)})`,
      );
    }
    for (const match of masked.matchAll(/\[data-slot\s*=\s*([^"'\s\]]+)\s*\]/g)) {
      fail(
        path,
        `quote the data-slot selector [data-slot=${match[1]}] (line ${lineAt(masked, match.index)})`,
      );
    }
  }

  for (const slot of ALLOWED_UNRENDERED_SLOTS) {
    if (definedSlots.has(slot)) {
      fail(
        relative(import.meta.filename),
        `allowlisted slot "${slot}" is now defined by a component; remove it from ALLOWED_UNRENDERED_SLOTS`,
      );
    }
  }
}

function collectSourceCorpus(dir) {
  const parts = [];
  for (const path of walkFiles(dir)) {
    if (!/\.(?:ts|tsx)$/.test(path)) continue;
    if (/\.(?:test|spec|story)\.(?:ts|tsx)$/.test(path)) continue;
    const text = readText(path);
    if (text !== null) parts.push(text);
  }
  return parts.join("\n");
}

function checkRequiredDataAttributes() {
  const corpus = collectSourceCorpus(appComponentsDir);
  for (const attribute of REQUIRED_DATA_ATTRIBUTES) {
    if (corpus.includes(attribute)) continue;
    fail(
      relative(import.meta.filename),
      `${attribute} is no longer set anywhere in apps/web/src; update the bdesign skin selector`,
    );
  }
}

function checkTokens(sheets) {
  const definitions = new Set();
  for (const name of [GENERATED_CSS_FILE, "bridge.css"]) {
    const text = sheets.get(name);
    if (text === undefined) continue;
    for (const match of maskCssComments(text).matchAll(/(--bd-[a-zA-Z0-9_-]+)\s*:/g)) {
      definitions.add(match[1]);
    }
  }

  for (const [name, text] of sheets) {
    const masked = maskCssComments(text);
    const path = relative(NodePath.join(skinDir, name));
    for (const match of masked.matchAll(/var\(\s*(--bd-[a-zA-Z0-9_-]+)/g)) {
      if (definitions.has(match[1])) continue;
      fail(
        path,
        `${match[1]} is not defined by ${GENERATED_CSS_FILE} or bridge.css (line ${lineAt(masked, match.index)})`,
      );
    }
    if (name === GENERATED_CSS_FILE || name === "bridge.css") continue;
    for (const match of masked.matchAll(/(--bd-[a-zA-Z0-9_-]+)\s*:/g)) {
      fail(
        path,
        `defines ${match[1]}; bdesign tokens belong in ${GENERATED_CSS_FILE} or bridge.css (line ${lineAt(masked, match.index)})`,
      );
    }
  }
}

function checkSize(sheets) {
  let total = 0;
  for (const name of sheets.keys()) {
    total += NodeFS.statSync(NodePath.join(skinDir, name)).size;
  }
  if (total >= SKIN_CSS_BUDGET_BYTES) {
    fail(
      relative(skinDir),
      `skin CSS is ${total} bytes; keep it under ${SKIN_CSS_BUDGET_BYTES} bytes`,
    );
  }
}

checkLockfile();

const sheets = readSkinSheets();
checkSize(sheets);
for (const [name, text] of sheets) {
  if (HAND_WRITTEN_CSS_FILES.has(name)) checkFetchingCss(name, text);
}
checkTokens(sheets);

// components/ui owns the slot vocabulary. Composed surfaces (composer, settings,
// sidebar) add their own hooks, so the whole app tree is scanned as well.
const definedSlots = new Set([
  ...collectSlotDefinitions(uiComponentsDir),
  ...collectSlotDefinitions(appComponentsDir),
]);
checkSlots(sheets, definedSlots);
checkRequiredDataAttributes();

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`${error}\n`);
  process.exit(1);
}
process.stdout.write("bdesign guard: ok\n");
