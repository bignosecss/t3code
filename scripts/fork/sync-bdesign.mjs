#!/usr/bin/env node
// Generates the fork's bdesign theme artifacts from the bdesign checkout.
// The generated files are committed; builds never read the bdesign repo.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const repoRoot = NodePath.resolve(import.meta.dirname, "../..");
const bdesignDir = process.env.BDESIGN_DIR ?? "/home/petro/dev/own/bdesign";
const checkOnly = process.argv.includes("--check");

const tokensPath = NodePath.join(bdesignDir, "packages/tokens/src/tokens.json");
const tokensCssPath = NodePath.join(bdesignDir, "packages/tokens/src/styles.css");
const tokensPackagePath = NodePath.join(bdesignDir, "packages/tokens/package.json");

const outputTokensCss = NodePath.join(repoRoot, "apps/web/src/fork/bdesign/tokens.generated.css");
const outputThemeTs = NodePath.join(repoRoot, "packages/shared/src/themeBdesign.ts");
const outputLock = NodePath.join(repoRoot, "bdesign.lock.json");

const readJson = (path) => JSON.parse(NodeFS.readFileSync(path, "utf8"));
const readText = (path) => NodeFS.readFileSync(path, "utf8");
const sha256 = (value) => NodeCrypto.createHash("sha256").update(value).digest("hex");

function gitCommit() {
  try {
    return NodeChildProcess.execFileSync("git", ["-C", bdesignDir, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function parseHex(value) {
  const hex = value.replace(/^#/, "");
  if (hex.length === 3) {
    return [0, 1, 2].map((index) => Number.parseInt(hex[index] + hex[index], 16));
  }
  if (hex.length !== 6) throw new Error(`Unsupported color ${value}`);
  return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function toHex(channels) {
  return `#${channels
    .map((channel) =>
      Math.round(Math.max(0, Math.min(255, channel)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function mixHex(from, to, weightTo) {
  const a = parseHex(from);
  const b = parseHex(to);
  return toHex(a.map((channel, index) => channel * (1 - weightTo) + b[index] * weightTo));
}

const tokens = readJson(tokensPath);
const tokensCss = readText(tokensCssPath);
const tokensPackage = readJson(tokensPackagePath);
const commit = gitCommit();

const prefixedCss = tokensCss.replace(/--([a-zA-Z0-9_-]+)/g, "--bd-$1");
const tokensCssOutput = [
  "/* GENERATED FILE - do not edit.",
  ` * Source: bdesign ${tokensPackage.version} (${commit}).`,
  " * Regenerate: vp run fork:sync",
  " */",
  prefixedCss.trimEnd(),
  "",
].join("\n");

function themeColors(appearance) {
  const section = tokens.colors[appearance];
  if (!section) throw new Error(`bdesign tokens are missing colors.${appearance}`);
  const color = (role) => {
    const entry = section[role];
    if (!entry?.hex) throw new Error(`bdesign tokens are missing ${appearance}.${role}`);
    return entry.hex;
  };
  return {
    canvas: color("surface.page"),
    chrome: color("surface.page"),
    toolbar: color("surface.default"),
    toolbarForeground: color("content.primary"),
    toolbarBorder: color("border.default"),
    toolbarControl: color("surface.raised"),
    toolbarControlForeground: color("content.primary"),
    toolbarControlHover: color("surface.muted"),
    surface: color("surface.default"),
    surfaceRaised: color("surface.raised"),
    surfaceOverlay: color("surface.default"),
    text: color("content.primary"),
    textMuted: color("content.secondary"),
    border: color("border.default"),
    input: color("border.control"),
    focus: color("focus.ring"),
    accent: color("accent.base"),
    accentForeground: color("accent.foreground"),
    secondary: color("accent.muted-container"),
    secondaryForeground: color("accent.muted-container-foreground"),
    muted: color("surface.muted"),
    mutedForeground: color("content.secondary"),
    placeholder: color("content.secondary"),
    secondaryLabel: color("content.secondary"),
    iconMuted: color("content.tertiary"),
    error: color("error.base"),
    errorForeground: color("error.base"),
    errorSurface: color("error.container"),
    warning: color("warning.base"),
    warningForeground: color("warning.base"),
    warningSurface: color("warning.container"),
    update: color("info.base"),
    updateForeground: color("info.base"),
    updateSurface: color("info.container"),
    accentSurface: color("accent.muted-container"),
    accentSurfaceForeground: color("accent.muted-container-foreground"),
    messageSurface: color("accent.container"),
    messageForeground: color("accent.container-foreground"),
    messageAction: color("accent.base"),
    messageActionForeground: color("accent.foreground"),
    messageActionHover: mixHex(
      color("accent.base"),
      appearance === "light" ? "#000000" : "#ffffff",
      0.12,
    ),
    codeBackground: color("surface.raised"),
    codeForeground: color("content.primary"),
    searchMatchBackground: color("warning.container"),
    searchMatchForeground: color("warning.container-foreground"),
    searchMatchActiveBackground: color("warning.base"),
    searchMatchActiveForeground: color("warning.foreground"),
    sidebar: color("surface.raised"),
    sidebarForeground: color("content.primary"),
    sidebarMutedForeground: color("content.secondary"),
    sidebarControlSurface: color("surface.default"),
    sidebarRowHover: color("surface.muted"),
    sidebarRowActive: color("accent.muted-container"),
    sidebarRowSelected: color("accent.container"),
    sidebarBorder: color("border.default"),
    terminalBackground: color("surface.page"),
    terminalForeground: color("content.primary"),
    terminalCursor: color("accent.base"),
    terminalSelection: color("accent.muted-container"),
    terminalScrollbar: color("border.default"),
    terminalScrollbarHover: color("border.strong"),
  };
}

function renderColors(colors, indent) {
  const pad = " ".repeat(indent);
  return Object.entries(colors)
    .map(([role, value]) => `${pad}${role}: ${JSON.stringify(value)},`)
    .join("\n");
}

const light = themeColors("light");
const dark = themeColors("dark");

const themeTsOutput = `// GENERATED FILE - do not edit. Source: bdesign ${tokensPackage.version} (${commit}).
// Regenerate: vp run fork:sync
import type { ThemeDefinition } from "./themePalettes.ts";

export const BDESIGN_THEME_ID = "bdesign" as const;

export const BDESIGN_THEME: ThemeDefinition = {
  id: BDESIGN_THEME_ID,
  label: "bdesign",
  appearance: "light",
  sidebarArtwork: false,
  colors: {
${renderColors(light, 4)}
  },
  variants: {
    dark: {
${renderColors(dark, 6)}
    },
  },
};
`;

const lockOutput = `${JSON.stringify(
  {
    repository: "bignosecss/bdesign",
    version: tokensPackage.version,
    commit,
    source: {
      tokensJson: sha256(readText(tokensPath)),
      tokensCss: sha256(tokensCss),
    },
    generated: {
      tokensCss: sha256(tokensCssOutput),
      themeTs: sha256(themeTsOutput),
    },
  },
  null,
  2,
)}\n`;

const outputs = [
  [outputTokensCss, tokensCssOutput],
  [outputThemeTs, themeTsOutput],
  [outputLock, lockOutput],
];

let drift = false;
for (const [path, content] of outputs) {
  const current = NodeFS.existsSync(path) ? readText(path) : null;
  if (checkOnly) {
    if (current !== content) {
      drift = true;
      process.stderr.write(`drift: ${NodePath.relative(repoRoot, path)}\n`);
    }
    continue;
  }
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, content);
  process.stdout.write(`wrote ${NodePath.relative(repoRoot, path)}\n`);
}

if (checkOnly) {
  if (drift) process.exit(1);
  process.stdout.write("bdesign artifacts are fresh\n");
}
