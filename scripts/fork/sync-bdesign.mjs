#!/usr/bin/env node
// Generates committed bdesign theme artifacts from the pinned commit via git show,
// never the checkout HEAD; --check verifies against the pin or locked hashes offline.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const repoRoot = NodePath.resolve(import.meta.dirname, "../..");
const bdesignDir = process.env.BDESIGN_DIR ?? "/home/petro/dev/own/bdesign";
const checkOnly = process.argv.includes("--check");

// Single source of truth for the bdesign release the fork consumes. Bump these,
// then run `BDESIGN_DIR=... vp run fork:sync` to regenerate the committed artifacts.
const BDESIGN_REPOSITORY = "bignosecss/bdesign";
const BDESIGN_VERSION = "0.9.0";
const BDESIGN_TAG = "v0.9.0";
const BDESIGN_COMMIT = "775233ea790ba9a63472b2ed2d88ce8af753ac5d";
const requestedRef = process.env.BDESIGN_REF ?? BDESIGN_COMMIT;

const TOKENS_JSON = "packages/tokens/src/tokens.json";
const TOKENS_CSS = "packages/tokens/src/styles.css";
const TOKENS_PACKAGE = "packages/tokens/package.json";

const outputTokensCss = NodePath.join(repoRoot, "apps/web/src/fork/bdesign/tokens.generated.css");
const outputThemeTs = NodePath.join(repoRoot, "packages/shared/src/themeBdesign.ts");
const outputLock = NodePath.join(repoRoot, "bdesign.lock.json");

const readText = (path) => NodeFS.readFileSync(path, "utf8");
const sha256 = (value) => NodeCrypto.createHash("sha256").update(value).digest("hex");
const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

function resolveGitCommit() {
  let gitDir;
  try {
    gitDir = NodeChildProcess.execFileSync("git", ["-C", bdesignDir, "rev-parse", "--git-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
  if (!gitDir) return null;
  let commit;
  try {
    commit = NodeChildProcess.execFileSync(
      "git",
      ["-C", bdesignDir, "rev-parse", `${requestedRef}^{commit}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    return { git: true, commit: null };
  }
  return { git: true, commit };
}

function readGitSource(commit) {
  const show = (path) =>
    NodeChildProcess.execFileSync("git", ["-C", bdesignDir, "show", `${commit}:${path}`], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  return {
    tokensJsonText: show(TOKENS_JSON),
    tokensCssText: show(TOKENS_CSS),
    packageText: show(TOKENS_PACKAGE),
  };
}

function readDirectorySource() {
  return {
    tokensJsonText: readText(NodePath.join(bdesignDir, TOKENS_JSON)),
    tokensCssText: readText(NodePath.join(bdesignDir, TOKENS_CSS)),
    packageText: readText(NodePath.join(bdesignDir, TOKENS_PACKAGE)),
  };
}

function loadSource() {
  const resolved = resolveGitCommit();
  if (resolved === null) {
    // Plain directory override: accept only a snapshot of the pinned version.
    let source;
    try {
      source = readDirectorySource();
    } catch {
      return { available: false, reason: `no bdesign checkout at ${bdesignDir}` };
    }
    const pkg = JSON.parse(source.packageText);
    if (pkg.version !== BDESIGN_VERSION) {
      return {
        available: false,
        reason: `plain directory at ${bdesignDir} is version ${pkg.version}, expected ${BDESIGN_VERSION}`,
        plainMismatch: true,
      };
    }
    return { available: true, source, commit: BDESIGN_COMMIT };
  }
  if (resolved.commit === null) {
    return {
      available: false,
      reason: `bdesign commit ${requestedRef} is not available in ${bdesignDir}`,
    };
  }
  if (resolved.commit !== BDESIGN_COMMIT) {
    return {
      available: false,
      reason: `BDESIGN_REF resolved to ${resolved.commit}, expected pinned commit ${BDESIGN_COMMIT}`,
      refMismatch: true,
    };
  }
  try {
    return { available: true, source: readGitSource(resolved.commit), commit: resolved.commit };
  } catch {
    return {
      available: false,
      reason: `bdesign commit ${resolved.commit} exists but its token files are incomplete`,
    };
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

function buildOutputs(source, commit, version) {
  const tokens = JSON.parse(source.tokensJsonText);
  const tokensCss = source.tokensCssText;
  const tokensPackage = JSON.parse(source.packageText);
  if (tokensPackage.version !== BDESIGN_VERSION) {
    fail(
      `bdesign package version is ${tokensPackage.version}, expected pinned ${BDESIGN_VERSION} (${commit})`,
    );
  }

  const prefixedCss = tokensCss.replace(/--([a-zA-Z0-9_-]+)/g, "--bd-$1");
  const tokensCssOutput = [
    "/* GENERATED FILE - do not edit.",
    ` * Source: bdesign ${version} (${commit}).`,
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

  const themeTsOutput = `// GENERATED FILE - do not edit. Source: bdesign ${version} (${commit}).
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
      repository: BDESIGN_REPOSITORY,
      version,
      tag: BDESIGN_TAG,
      commit,
      source: {
        tokensJson: sha256(source.tokensJsonText),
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

  return [
    [outputTokensCss, tokensCssOutput],
    [outputThemeTs, themeTsOutput],
    [outputLock, lockOutput],
  ];
}

const loaded = loadSource();

if (checkOnly) {
  const drift = [];
  const reportDrift = (path, message = "") => {
    drift.push(NodePath.relative(repoRoot, path));
    process.stderr.write(
      `drift: ${NodePath.relative(repoRoot, path)}${message ? ` (${message})` : ""}\n`,
    );
  };

  if (loaded.available) {
    const outputs = buildOutputs(loaded.source, loaded.commit, BDESIGN_VERSION);
    for (const [path, content] of outputs) {
      const current = NodeFS.existsSync(path) ? readText(path) : null;
      if (current !== content) reportDrift(path);
    }
  } else if (loaded.refMismatch || loaded.plainMismatch) {
    fail(`bdesign source is pinned incorrectly: ${loaded.reason}`);
  } else {
    // Without the bdesign source, still verify the committed artifacts against the
    // pinned lock metadata and generated hashes.
    let lock;
    try {
      lock = JSON.parse(readText(outputLock));
    } catch {
      fail(`cannot read ${NodePath.relative(repoRoot, outputLock)}: ${loaded.reason}`);
    }
    const metadata = [
      ["repository", BDESIGN_REPOSITORY],
      ["version", BDESIGN_VERSION],
      ["commit", BDESIGN_COMMIT],
    ];
    for (const [field, expected] of metadata) {
      if (lock[field] !== expected) reportDrift(outputLock, `${field} should be ${expected}`);
    }
    for (const [field, path] of [
      ["tokensCss", outputTokensCss],
      ["themeTs", outputThemeTs],
    ]) {
      if (!NodeFS.existsSync(path)) {
        reportDrift(path, "missing");
        continue;
      }
      if (sha256(readText(path)) !== lock.generated?.[field]) {
        reportDrift(path, `sha256 does not match bdesign.lock.json generated.${field}`);
      }
    }
    if (drift.length === 0) {
      process.stdout.write(
        `bdesign artifacts match pinned bdesign ${BDESIGN_VERSION} (${BDESIGN_COMMIT}); source unavailable (${loaded.reason})\n`,
      );
      process.exit(0);
    }
    process.exit(1);
  }

  if (drift.length > 0) process.exit(1);
  process.stdout.write("bdesign artifacts are fresh\n");
} else {
  if (!loaded.available) {
    fail(
      `Cannot read bdesign ${BDESIGN_VERSION} (${BDESIGN_COMMIT}) from ${bdesignDir}: ${loaded.reason}. ` +
        `Fetch tag ${BDESIGN_TAG} or point BDESIGN_DIR at a bdesign clone.`,
    );
  }
  const outputs = buildOutputs(loaded.source, loaded.commit, BDESIGN_VERSION);
  for (const [path, content] of outputs) {
    NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
    NodeFS.writeFileSync(path, content);
    process.stdout.write(`wrote ${NodePath.relative(repoRoot, path)}\n`);
  }
}
