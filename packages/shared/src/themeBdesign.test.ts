// oxlint-disable effecttsgo/node-builtin-import -- hashes the committed generated theme against bdesign.lock.json on disk.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  BDESIGN_THEME,
  BDESIGN_THEME_ID,
  BUILT_IN_THEME_IDS,
  BUILT_IN_THEMES,
  MOBILE_DEFAULT_THEME_ID,
  MOBILE_THEME_IDS,
  RESERVED_THEME_IDS,
  THEME_COLOR_ROLES,
  WEB_ONLY_BUILT_IN_THEME_IDS,
  type ThemeColorRole,
  type ThemeColors,
} from "./themePalettes.ts";

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const OKLCH_COLOR = /^oklch\(\s*[\d.]+%?\s+[\d.]+%?\s+[\d.]+(?:deg)?(?:\s*\/\s*[\d.]+%?)?\s*\)$/i;

function isCssColor(value: string): boolean {
  return HEX_COLOR.test(value) || OKLCH_COLOR.test(value);
}

function relativeLuminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`Expected a 6-digit hex color, received ${hex}`);
  }
  return [1, 3, 5]
    .map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
}

function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function findRepoRoot(start: string): string {
  let directory = start;
  for (;;) {
    if (NodeFS.existsSync(NodePath.join(directory, "bdesign.lock.json"))) return directory;
    const parent = NodePath.dirname(directory);
    if (parent === directory) throw new Error("Could not find bdesign.lock.json above the test");
    directory = parent;
  }
}

const darkColors = BDESIGN_THEME.variants?.dark;
if (!darkColors) throw new Error("The bdesign theme must define dark colors");

const APPEARANCES: ReadonlyArray<readonly [string, ThemeColors]> = [
  ["light", BDESIGN_THEME.colors],
  ["dark", darkColors],
];

const CONTRAST_PAIRS = [
  ["text", "canvas"],
  ["mutedForeground", "surface"],
  ["accentForeground", "accent"],
  ["messageForeground", "messageSurface"],
  ["sidebarForeground", "sidebar"],
  ["sidebarForeground", "sidebarRowSelected"],
  ["sidebarMutedForeground", "sidebar"],
  ["sidebarMutedForeground", "sidebarRowActive"],
  ["sidebarMutedForeground", "sidebarRowSelected"],
  ["secondaryLabel", "sidebarRowActive"],
  ["secondaryLabel", "sidebarRowSelected"],
  ["warningForeground", "warningSurface"],
  ["errorForeground", "errorSurface"],
] as const satisfies ReadonlyArray<readonly [ThemeColorRole, ThemeColorRole]>;

describe("bdesign theme", () => {
  it("defines every color role in light and dark with literal CSS colors", () => {
    const invalid: string[] = [];
    for (const [appearance, colors] of APPEARANCES) {
      const roles = Object.keys(colors).sort();
      expect(roles, `${appearance} color roles`).toEqual([...THEME_COLOR_ROLES].sort());
      for (const role of THEME_COLOR_ROLES) {
        if (!isCssColor(colors[role])) {
          invalid.push(`${appearance}.${role}=${colors[role]}`);
        }
      }
    }
    expect(invalid).toEqual([]);
  });

  it("keeps key foreground and surface pairs at WCAG AA contrast", () => {
    for (const [appearance, colors] of APPEARANCES) {
      for (const [foreground, background] of CONTRAST_PAIRS) {
        expect(
          contrastRatio(colors[foreground], colors[background]),
          `${appearance}: ${foreground} on ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("is a reserved web built-in and stays out of the mobile theme list", () => {
    expect(BDESIGN_THEME.id).toBe(BDESIGN_THEME_ID);
    expect(BUILT_IN_THEME_IDS).toContain(BDESIGN_THEME_ID);
    expect(BUILT_IN_THEMES).toContain(BDESIGN_THEME);
    expect(MOBILE_THEME_IDS).not.toContain(BDESIGN_THEME_ID);
    expect(RESERVED_THEME_IDS.has(BDESIGN_THEME_ID)).toBe(true);
  });

  it("keeps the mobile list aligned with the web-only exclusion", () => {
    const expected = [
      MOBILE_DEFAULT_THEME_ID,
      ...BUILT_IN_THEME_IDS.filter(
        (id) => !(WEB_ONLY_BUILT_IN_THEME_IDS as readonly string[]).includes(id),
      ),
    ];
    expect([...MOBILE_THEME_IDS]).toEqual(expected);
  });

  it("matches the generated theme hash recorded in bdesign.lock.json", () => {
    const repoRoot = findRepoRoot(import.meta.dirname);
    const lock = JSON.parse(
      NodeFS.readFileSync(NodePath.join(repoRoot, "bdesign.lock.json"), "utf8"),
    ) as { generated: { themeTs: string } };
    const themePath = NodePath.join(repoRoot, "packages/shared/src/themeBdesign.ts");
    const actual = NodeCrypto.createHash("sha256")
      .update(NodeFS.readFileSync(themePath))
      .digest("hex");
    expect(actual, "run vp run fork:sync when themeBdesign.ts is stale").toBe(
      lock.generated.themeTs,
    );
  });
});
