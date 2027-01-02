# Fork notes: bdesign theme

This fork adds a first-class `bdesign` theme for the Web and desktop clients. It is a
runtime theme, not a replacement frontend: selecting any official theme removes the
bdesign skin wholesale.

## Branch layout

- `main` mirrors the official stable release baseline and carries no fork commits. Move
  it only with `git merge --ff-only <release-commit>` and push it to `origin/main`.
- `build` is the long-lived fork branch: `main` plus the bdesign theme, fork identity,
  and fixes not yet upstream. Sync it by merging `main`; do not rebase or force-push it
  because shipped builds are tagged on this branch. Build dmgs from here.
- `fix/<topic>` branches start from `upstream/main` (not `main`) in their own worktree
  and are for upstream PRs. Delete them after merge or close. If the fork needs a fix
  before upstream releases it, cherry-pick it onto `build` and drop the duplicate when
  a later release merge includes it.

## Architecture

```
Layer 1  tokens   packages/shared/src/themeBdesign.ts        (generated ThemeDefinition)
                  apps/web/src/fork/bdesign/tokens.generated.css (generated, --bd-* prefixed)
Layer 2  skin     apps/web/src/fork/bdesign/{bridge,primitives,primitives-extra,surfaces}.css
                  applied only while bdesign is the active theme
Layer 3  adapters apps/web/src/fork/designKits.ts            (reserved seam, no adapters yet)
```

The theme engine in `apps/web/src/themePalette.ts` applies the skin through
`applyThemeCss(...)` and sets `data-theme-id` / `data-design-kit` on `<html>`. Feature
components never import fork code.

## Fork identity

The fork is installable next to the official app:

- App name: `T3 Code Bdesign (Beta)`.
- macOS bundle id: `com.bignosecss.t3code.bdesign` (official is `com.t3tools.t3code`).
- Server data: `~/.t3-bdesign/userdata` (official keeps `~/.t3/userdata`).
- Electron profile: `~/Library/Application Support/t3code-bdesign-v2`.
- launchd service label: `com.bignosecss.t3code.bdesign.service`.

The two apps can run at the same time. Do not point both apps at the same home.
Signed fork builds need a provisioning profile for the fork bundle id; unsigned
local/CI builds do not.

### Migrate provider and environment config

`scripts/fork/migrate-config.mjs` copies the provider and environment setup from the
official home (`~/.t3`) into the fork home (`~/.t3-bdesign`) without copying T3
threads. Quit both apps first, then run it from a checkout of this fork:

```sh
node scripts/fork/migrate-config.mjs --dry-run
node scripts/fork/migrate-config.mjs
```

It copies:

- `providerInstances` and `providerModelPreferences` from `settings.json`, plus
  other server settings (display names, idle compaction, per-project overrides).
- The whole `secrets/` directory, including `provider-env-*` values and the
  signing/cloud/MCP keys.
- `saved-environments.json` when present.
- Provider CLI config homes under `~/.t3/providers/*` (`config.toml`,
  `.claude.json`, `auth.json`, `skills`, `plugins`) into
  `~/.t3-bdesign/providers/*`, rewriting each `homePath` to the fork copy. Session
  databases, transcripts, logs, and provider session directories are skipped.

It deliberately leaves behind `statev2.sqlite`, attachments, worktrees, logs,
favorites, `defaultTheme`/`defaultAppearance` (the fork stays on bdesign), and the
local `environment-id` so the two servers do not claim the same environment.

Use `--keep-provider-homes` to leave provider homes shared at their official paths
instead of copying them. Use `--copy-environment-id` only if the fork must present
the official server's local environment identity (not recommended while both run).
The script fails if it finds a running server for either home; pass `--force` only
if the recorded PID is stale.

After launching the fork, verify `Settings -> Providers` shows every custom
instance with its endpoint, environment variables, and custom models, and
`Settings -> Environments` shows the saved remote environments. Provider CLI
binaries (`binaryPath`) are external to the data homes and must still exist on the
machine.

## Design system source

bdesign lives at `bignosecss/bdesign` (default checkout: `/home/petro/dev/own/bdesign`).
The repo is not consumed at build time; generated artifacts are committed and pinned to
`v0.9.0` (`775233ea790ba9a63472b2ed2d88ce8af753ac5d`) in `scripts/fork/sync-bdesign.mjs`.

```sh
BDESIGN_DIR=/path/to/bdesign vp run fork:sync        # regenerate at the pinned commit
BDESIGN_DIR=/path/to/bdesign vp run fork:sync:check  # verify against the pinned commit
vp run fork:check                                    # verify committed artifacts + skin
```

`fork:sync` and `fork:sync:check` read the token files from the pinned commit in the
bdesign git object store (`git show <commit>:...`), so the checkout's HEAD does not matter.
Without a bdesign clone, `fork:sync:check` still verifies the committed artifacts against
the pinned metadata and SHA-256 hashes in `bdesign.lock.json`. Bump the pin constants in
`sync-bdesign.mjs` only after updating `BDESIGN_VERSION`/`BDESIGN_COMMIT`/`BDESIGN_TAG`,
then regenerate and commit all three artifacts together.

## Upstream merge fences

Everything else is additive. These files are the only expected conflicts when merging
a new release into `build`:

- `packages/shared/src/themePalettes.ts` — registers `BDESIGN_THEME`, ids, mobile exclusion.
- `packages/shared/src/mobileTheme.ts` — filters web-only built-ins from mobile options.
- `apps/server/src/environmentTheme.ts` — built-in id list for `t3 theme set`.
- `apps/server/src/mcp/toolkits/theme/handlers.ts` — built-in id list for MCP.
- `apps/web/src/themePalette.ts` — applies the kit skin and `data-design-kit`.
- `apps/web/src/hooks/useTheme.ts` — default theme / appearance.
- `apps/web/index.html` — boot script defaults and splash palette.
- `apps/web/src/components/settings/ThemeSettings.tsx` — theme library entry.
- `apps/web/src/components/settings/LabsSettingsPanel.tsx` — bdesign hooks on the labs notice.
- `apps/web/src/components/settings/AddProviderInstanceDialog.tsx` — `data-option-tile` and token classes.
- `apps/web/src/components/settings/ChatGptAccountPicker.tsx` — `data-option-tile` hooks.
- `apps/web/src/components/settings/ProviderSettingsPanel.tsx` — `data-provider-list` hook.
- `apps/web/src/components/ui/{button,badge,standalone-page,toggle,command}.tsx` — additive `data-*` attributes/hooks and `--command-active-*` vars.
- `apps/web/src/components/ChatMarkdown.tsx` — `data-chat-markdown` hook and streaming blur-in.
- `apps/web/src/components/CommandPalette.tsx` — Git graph action and preload.
- `apps/web/src/components/ThreadStatusIndicators.tsx` — `data-status-loop` hooks.
- `apps/web/src/components/chat/AssistantSelectionToolbar.tsx` — `data-floating-surface` (moved into `AssistantSelectionMenu.tsx` when upstream extracts the menu).
- `apps/web/src/components/chat/RightPanelSurfaceContent.tsx` and `chat/rightPanelSurfacePreload.ts` — lazy Git graph panel.
- `apps/web/src/components/chat/TimelineWorkGroupRows.tsx` — `data-live-tool-shine` hook.
- `apps/web/src/browser/ServerBrowserSurface.tsx` — `data-preview-browser-*` hooks.
- `apps/web/src/components/media/MediaActions.tsx` — delayed copy-image toast fix.
- `apps/web/src/components/WorkspacePageHeader.tsx` — `data-workspace-page-header` hook.
- `apps/server/src/review/ReviewService.ts` and `apps/server/src/vcs/GitVcsDriver.ts` — read-only Git graph RPC.
- `apps/web/src/i18n/translations/*.json` — fork strings (Git graph, copy-image toast); regenerate with `gt generate` in `apps/web` after resolving, keeping fork translations.
- `apps/web/src/themeBoot.test.ts` — boot/runtime default parity for bdesign.
- `apps/desktop/package.json` — fork product name.
- `apps/desktop/src/app/DesktopEnvironment.ts` — fork display name.
- `apps/desktop/src/app/DesktopStatePaths.ts` — `~/.t3-bdesign` default home.
- `apps/desktop/src/app/DesktopUserData.ts` — fork Electron profile names.
- `apps/server/src/cloud/bootService.ts` — fork launchd label.
- `scripts/build-desktop-artifact.ts` — fork macOS bundle id and dmg name.
- Identity tests: `apps/desktop/src/app/{DesktopEnvironment,DesktopUserData,DesktopAppIdentity,DesktopPreReadyPlatform,DesktopClerk}.test.ts`,
  `apps/server/src/{serverRuntimeState,cloud/selfUpdate,cloud/bootService}.test.ts`,
  `scripts/build-desktop-artifact.test.ts`.
- `apps/mobile/scripts/generate-uniwind-themes.mts` and
  `apps/mobile/src/lib/mobileThemeRuntime.ts` — keep web-only themes out of the
  generated mobile theme names.
- `vite.config.ts` — formatter ignores for generated artifacts.
- `package.json` — `fork:sync`, `fork:sync:check`, `fork:check` scripts.

Upstream component extractions can move a fork hook into a new file: `AssistantSelectionMenu.tsx`
and `ProviderInstanceRow.tsx` were added in v0.1.18. Re-check their fork hooks on the next
merge (`fork:check` fails when a required hook disappears).

If upstream adds a built-in theme, decide whether mobile should render it:

- Web/desktop only: add it to `WEB_ONLY_BUILT_IN_THEME_IDS`.
- Also on mobile: add it to the explicit `MOBILE_THEME_IDS` tuple.

`packages/shared/src/themeBdesign.test.ts` fails when `MOBILE_THEME_IDS` drifts from
`BUILT_IN_THEME_IDS` minus `WEB_ONLY_BUILT_IN_THEME_IDS`.

Fork-owned new files:

- `packages/shared/src/themeBdesign.ts`
- `packages/shared/src/themeBdesign.test.ts`
- `apps/web/src/fork/**`
- `scripts/fork/**`
- `bdesign.lock.json`
- `FORK.md`

## Merge procedure

```sh
# preferred: local automation builds and gates a candidate branch, then pushes on accept
vp run fork:sync-upstream
vp run fork:sync-upstream -- --accept vX.Y.Z

# manual path:
git fetch --no-tags upstream refs/tags/vX.Y.Z:refs/tags/vX.Y.Z
# in the main checkout: advance the clean release mirror
git switch main
git merge --ff-only refs/tags/vX.Y.Z
git push origin main
# in the build checkout:
git switch build
git merge vX.Y.Z
# resolve only the fence files above; keep fork intent while adopting new upstream APIs
vp run fork:check
vp run fork:sync:check
vp run check:changed
vp test run packages/shared/src/themeBdesign.test.ts \
  apps/web/src/fork/bdesign/*.test.* \
  apps/web/src/themeBoot.test.ts
vp run dev                       # switch themes both ways, light/dark
```

`git rerere` is useful here. If upstream renames a `data-slot`, `fork:check` fails before
packaging instead of silently losing part of the skin.

## Automation

Local upstream sync runs on this host. GitHub Actions minutes stay at zero: no workflow is added
or changed for it.

- `vp run fork:sync-upstream` (or `node scripts/fork/sync-upstream.mjs`) lists upstream tags with
  `git ls-remote` (stable `vMAJOR.MINOR.PATCH` only), fetches just the chosen tag with `--no-tags`,
  fast-forwards and pushes `main`, creates `sync/upstream-<tag>` in the build checkout, merges the
  tag, installs deps only when `pnpm-lock.yaml` changed, and runs the gates: `fork:check`,
  `fork:sync:check`, `check:changed`, and the theme tests (`packages/shared/src/themeBdesign.test.ts`,
  `apps/web/src/fork/bdesign/theme.browser.test.tsx`, `apps/web/src/themeBoot.test.ts`). A clean
  run records candidate metadata and restores the build checkout to `build`; conflicts abort the
  merge and exit 1; gate failures keep the candidate branch for inspection and exit 1.
- `--dry-run`: reports the latest tag and planned steps to stdout without modifying refs, branches,
  checkouts, remotes, or state files.
- `--accept <tag>`: verifies the recorded passing candidate matches `sync/upstream-<tag>`, requires
  a clean `build` checkout on `build`, fast-forwards `build`, and pushes `origin build`.
- State/reports live under `~/.local/state/t3code-fork-sync/`: `latest.md` (atomic), `latest.json`,
  `history.log`, `candidates/<tag>.json`, and per-gate logs under `logs/`. The script refuses a
  state directory inside either checkout; otherwise nothing is written into them.
- Daily timer: templates live in `scripts/fork/systemd/`. Install without enabling with
  `node scripts/fork/install-systemd.mjs`, then enable the 09:00 local-time run with
  `node scripts/fork/install-systemd.mjs --enable` (or `systemctl --user enable --now
  t3code-upstream-sync.timer`). Disable with `node scripts/fork/install-systemd.mjs --disable`.
  The installer rejects unit/state directories inside either checkout and unsafe unit values.
- Overrides: `T3CODE_MAIN_DIR`, `T3CODE_BUILD_DIR`, `T3CODE_STATE_DIR`,
  `T3CODE_UPSTREAM_REMOTE`, `T3CODE_ORIGIN_REMOTE`; fixture tests override the gate list with
  `T3CODE_GATE_CMD`.

## Packaging

1. Check out `build` and confirm the tree is clean.
2. macOS: `vp run dist:desktop:dmg` (or `:dmg:arm64` / `:dmg:x64`).
   The artifacts are unsigned; expect a one-time Gatekeeper bypass.
3. No Mac: run **Build fork dmg** (`.github/workflows/fork-desktop-dmg.yml`) from
   this fork's Actions tab on the `build` branch, then download the dmg artifact.
4. Linux: `vp run dist:desktop:linux` (AppImage + deb in `release/`).
5. Install and verify theme switching, then repackage.
6. Tag the shipped commit `bdesign-<upstream-version>-<date>-<arch>` so each dmg maps to
   its upstream release and build commit.

## Known limits

- Mobile keeps its own themes; `bdesign` is excluded from `MOBILE_THEME_IDS`.
- CSS cannot change DOM structure. If a component needs a different structure, register
  a component adapter in `apps/web/src/fork/designKits.ts` and only change that primitive.
- bdesign has no syntax/token palette; code highlighting keeps T3's default syntax colors.
- A duplicated custom theme inherits bdesign colors but not the skin.
