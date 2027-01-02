import { BDESIGN_THEME_ID } from "@t3tools/shared/themePalettes";
import type { CSSProperties } from "react";
import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AnimatedHeight } from "~/components/AnimatedHeight";
import { ContextChip } from "~/components/ContextChip";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { Skeleton } from "~/components/ui/skeleton";
import { Avatar } from "~/components/ui/avatar";
import { Dot } from "~/components/ui/dot";
import { Field } from "~/components/ui/field";
import { AnimatedWidth } from "~/components/AnimatedWidth";
import { Badge } from "~/components/ui/badge";
import { Calendar } from "~/components/ui/calendar";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import { render } from "../../../test/render";
import { applyThemeCss, readAppliedThemeCss } from "../../themeCss";
import { applyThemePalette } from "../../themePalette";
import { designKitForTheme, skinCssForTheme } from "../designKits";
import { bdesignSkinCss } from "./skin";

function applyBdesignTheme(): Disposable {
  applyThemePalette(BDESIGN_THEME_ID);
  return {
    [Symbol.dispose]() {
      applyThemeCss(undefined);
      delete document.documentElement.dataset.designKit;
      delete document.documentElement.dataset.themeId;
    },
  };
}

/** Let the skin's state transitions finish so computed values are the settled ones. */
async function settleTransitions(element: Element): Promise<void> {
  await Promise.all(
    element.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  );
}

describe("designKitForTheme", () => {
  it("maps bdesign to its skin", () => {
    expect(designKitForTheme(BDESIGN_THEME_ID)).toMatchObject({ id: "bdesign" });
    expect(skinCssForTheme(BDESIGN_THEME_ID)).toBe(bdesignSkinCss);
  });

  it("falls back to the default kit for every other theme", () => {
    const themeIds = ["t3-chat", "grove", "custom-theme", undefined];
    expect(themeIds.map((themeId) => designKitForTheme(themeId).id)).toEqual([
      "default",
      "default",
      "default",
      "default",
    ]);
    expect(themeIds.map((themeId) => skinCssForTheme(themeId))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("bdesign skin", () => {
  it("styles rendered primitives through the theme engine", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
        <Input aria-label="Name" />
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    const inputControl = screen.container.querySelector<HTMLElement>('[data-slot="input-control"]');
    if (!button || !inputControl) throw new Error("Expected the button and input to render");

    expect(document.documentElement.dataset.designKit).toBe("bdesign");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");
    expect(getComputedStyle(button).boxShadow).toBe("none");
    expect(getComputedStyle(inputControl).borderRadius).toBe("10px");
  });

  it("removes the skin when switching back to an official theme", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    if (!button) throw new Error("Expected the button to render");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");
    expect(readAppliedThemeCss()).toContain('[data-slot="button"]');

    applyThemePalette("t3-chat");

    expect(document.documentElement.dataset.themeId).toBe("t3-chat");
    expect(document.documentElement.dataset.designKit).toBe("default");
    expect(getComputedStyle(button).borderRadius).not.toBe("9999px");
    expect(readAppliedThemeCss()).not.toContain('[data-slot="button"]');
  });

  it("clears the skin on the standard no-palette branch", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    if (!button) throw new Error("Expected the button to render");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");

    applyThemePalette("light");

    expect(document.documentElement.dataset.themeId).toBeUndefined();
    expect(document.documentElement.dataset.designKit).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--app-theme-canvas")).toBe("");
    expect(getComputedStyle(button).borderRadius).not.toBe("9999px");
    expect(readAppliedThemeCss()).not.toContain('[data-slot="button"]');
  });
});

describe("bdesign token sync", () => {
  it("exposes the v0.9.0 roles, measures, and motion tokens", () => {
    using _theme = applyBdesignTheme();
    const root = getComputedStyle(document.documentElement);
    const value = (name: string) => root.getPropertyValue(name).trim();

    expect(value("--bd-content-navigation")).not.toBe("");
    expect(value("--bd-content-navigation")).not.toBe(value("--bd-content-secondary"));
    expect(value("--bd-decoration-grid")).not.toBe("");
    expect(value("--bd-spacing-content-max-width")).toBe("48rem");
    expect(value("--bd-spacing-measure-prose")).toBe("65ch");
    expect(value("--bd-spacing-measure-prose-cjk")).toBe("40ic");
    expect(value("--bd-motion-stream-in-duration")).toBe("600ms");
    expect(value("--bd-motion-stream-in-timing-function")).toBe("ease-out");
    expect(value("--bd-text-label-lg")).toBe("16px");
    expect(value("--bd-text-label-lg--line-height")).toBe("1.5");
    expect(value("--bd-motion-blur-in-duration")).toBe("150ms");
    expect(value("--bd-motion-blur-in-delay")).toBe("0ms");
    expect(value("--bd-motion-shimmer-duration")).toBe("1800ms");
    expect(value("--bd-motion-skeleton-duration")).toBe("1400ms");
    expect(value("--workspace-gutter")).toBe("20px");
    expect(value("--chat-content-max-width")).toBe("48rem");
  });
});

describe("bdesign focus", () => {
  it("gives a button one keyboard outline at offset 2px", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    if (!button) throw new Error("Expected the button to render");

    await userEvent.tab();
    await settleTransitions(button);

    expect(document.activeElement).toBe(button);
    expect(button.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(button);
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineWidth).toBe("2px");
    expect(style.outlineOffset).toBe("2px");
    expect(style.boxShadow).toBe("none");
  });

  it("rings the input control once and keeps its control border", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Input aria-label="Name" />
      </div>,
    );

    const control = screen.container.querySelector<HTMLElement>('[data-slot="input-control"]');
    const input = screen.container.querySelector<HTMLInputElement>('[data-slot="input"]');
    if (!control || !input) throw new Error("Expected the input to render");
    const borderBefore = getComputedStyle(control).borderColor;

    await userEvent.tab();

    expect(document.activeElement).toBe(input);
    expect(input.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(control);
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineWidth).toBe("2px");
    expect(style.outlineOffset).toBe("2px");
    expect(style.boxShadow).toBe("none");
    expect(style.borderColor).toBe(borderBefore);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
  });

  it("rings an input group for keyboard focus but not for an addon click", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <InputGroup>
        <InputGroupInput aria-label="Find" />
        <InputGroupAddon align="inline-end">
          <Button type="button">Next</Button>
        </InputGroupAddon>
      </InputGroup>,
    );

    const group = screen.container.querySelector<HTMLElement>('[data-slot="input-group"]');
    const input = screen.container.querySelector<HTMLInputElement>("input");
    const addon = screen.container.querySelector<HTMLButtonElement>("button");
    if (!group || !input || !addon) throw new Error("Expected the input group to render");

    await userEvent.tab();

    expect(document.activeElement).toBe(input);
    expect(getComputedStyle(group).outlineStyle).toBe("solid");
    expect(getComputedStyle(group).outlineWidth).toBe("2px");
    expect(getComputedStyle(group).outlineOffset).toBe("2px");
    expect(getComputedStyle(group).boxShadow).toBe("none");
    expect(getComputedStyle(input).outlineStyle).toBe("none");

    await userEvent.click(addon);

    expect(document.activeElement).toBe(addon);
    expect(addon.matches(":focus-visible")).toBe(false);
    expect(getComputedStyle(group).outlineStyle).toBe("none");
  });

  it("leaves an unstyled input without skin chrome", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Input unstyled aria-label="Search" />
      </div>,
    );

    const control = screen.container.querySelector<HTMLElement>('[data-slot="input-control"]');
    if (!control) throw new Error("Expected the input control to render");

    expect(control.hasAttribute("data-unstyled")).toBe(true);
    expect(getComputedStyle(control).borderTopWidth).toBe("0px");
    expect(getComputedStyle(control).height).not.toBe("36px");
  });

  it("rings a plain control and a trigger slot without a second indicator", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <button type="button">Plain</button>
        <button type="button" data-slot="menu-trigger">
          Menu
        </button>
      </div>,
    );

    const plain = screen.container.querySelector<HTMLButtonElement>("button:not([data-slot])");
    const trigger = screen.container.querySelector<HTMLButtonElement>('[data-slot="menu-trigger"]');
    if (!plain || !trigger) throw new Error("Expected both buttons to render");

    await userEvent.tab();
    await settleTransitions(plain);
    expect(document.activeElement).toBe(plain);
    expect(getComputedStyle(plain).outlineWidth).toBe("2px");
    expect(getComputedStyle(plain).outlineOffset).toBe("2px");
    expect(getComputedStyle(plain).boxShadow).toBe("none");

    await userEvent.tab();
    await settleTransitions(trigger);
    expect(document.activeElement).toBe(trigger);
    expect(getComputedStyle(trigger).outlineWidth).toBe("2px");
    expect(getComputedStyle(trigger).outlineOffset).toBe("2px");
    expect(getComputedStyle(trigger).boxShadow).toBe("none");
  });

  it("makes icon actions circular and keeps text rows at 8px", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <button type="button" data-size="icon" data-slot="sidebar-menu-button">
          Icon
        </button>
        <button type="button" data-size="default" data-slot="sidebar-menu-button">
          Row
        </button>
        <button type="button" data-size="icon" data-slot="combobox-trigger">
          Projects
        </button>
      </div>,
    );

    const icon = screen.container.querySelector<HTMLButtonElement>(
      '[data-slot="sidebar-menu-button"][data-size="icon"]',
    );
    const row = screen.container.querySelector<HTMLButtonElement>(
      '[data-slot="sidebar-menu-button"][data-size="default"]',
    );
    const trigger = screen.container.querySelector<HTMLButtonElement>(
      '[data-slot="combobox-trigger"][data-size="icon"]',
    );
    if (!icon || !row || !trigger) throw new Error("Expected the buttons to render");

    expect(getComputedStyle(icon).borderRadius).toBe("9999px");
    expect(getComputedStyle(row).borderRadius).toBe("8px");
    expect(getComputedStyle(trigger).borderRadius).toBe("9999px");
    expect(getComputedStyle(trigger).borderTopWidth).toBe("0px");
    expect(getComputedStyle(trigger).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("maps placeholders and badges to bdesign colour roles", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <span data-probe="secondary" style={{ color: "var(--bd-content-secondary)" }} />
        <span data-probe="tertiary" style={{ color: "var(--bd-content-tertiary)" }} />
        <div data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
        <div data-probe="accent" style={{ backgroundColor: "var(--bd-accent-container)" }} />
        <Input aria-label="Name" placeholder="Name" />
        <Badge>Default</Badge>
        <Badge variant="secondary">Accent</Badge>
        <Badge size="sm">Small</Badge>
      </div>,
    );

    const probe = (name: string) =>
      screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!;
    const badge = (selector: string) =>
      screen.container.querySelector<HTMLElement>(`[data-slot="badge"]${selector}`)!;

    const input = screen.container.querySelector<HTMLInputElement>('[data-slot="input"]');
    if (!input) throw new Error("Expected the input to render");

    const secondary = getComputedStyle(probe("secondary")).color;
    const tertiary = getComputedStyle(probe("tertiary")).color;
    expect(tertiary).not.toBe(secondary);
    expect(getComputedStyle(input, "::placeholder").color).toBe(secondary);

    const defaultBadge = badge('[data-variant="default"]');
    expect(getComputedStyle(defaultBadge).backgroundColor).toBe(
      getComputedStyle(probe("muted")).backgroundColor,
    );
    expect(getComputedStyle(defaultBadge).height).toBe("20px");
    expect(getComputedStyle(defaultBadge).fontSize).toBe("12px");

    const secondaryBadge = badge('[data-variant="secondary"]');
    expect(getComputedStyle(secondaryBadge).backgroundColor).toBe(
      getComputedStyle(probe("accent")).backgroundColor,
    );

    const smallBadge = badge('[data-size="sm"]');
    expect(getComputedStyle(smallBadge).height).toBe("20px");
    expect(getComputedStyle(smallBadge).fontSize).toBe("12px");
  });

  it("keeps one focus outline on a checked checkbox and shows the disabled state", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Checkbox defaultChecked aria-label="Agree" />
        <Button disabled>Save</Button>
      </div>,
    );

    const checkbox = screen.container.querySelector<HTMLElement>('[data-slot="checkbox"]');
    const indicator = screen.container.querySelector<HTMLElement>(
      '[data-slot="checkbox-indicator"]',
    );
    const button = screen.container.querySelector<HTMLButtonElement>('[data-slot="button"]');
    if (!checkbox || !indicator || !button) throw new Error("Expected the controls to render");

    await userEvent.tab();

    expect(document.activeElement).toBe(checkbox);
    expect(getComputedStyle(checkbox).outlineStyle).toBe("solid");
    expect(getComputedStyle(checkbox).outlineOffset).toBe("2px");
    expect(getComputedStyle(indicator).outlineStyle).toBe("none");
    expect(getComputedStyle(indicator).boxShadow).toBe("none");

    expect(getComputedStyle(button).opacity).toBe("0.5");
    expect(getComputedStyle(button).cursor).toBe("not-allowed");
  });

  it("drops layout-property transitions in the bdesign skin", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <AnimatedHeight>
          <div>tall content</div>
        </AnimatedHeight>
        <AnimatedWidth>wide</AnimatedWidth>
        <Collapsible defaultOpen>
          <CollapsiblePanel>panel</CollapsiblePanel>
        </Collapsible>
      </div>,
    );

    const elements = [
      screen.container.querySelector<HTMLElement>('[data-slot="animated-height"]'),
      screen.container.querySelector<HTMLElement>('[data-slot="animated-width"]'),
      screen.container.querySelector<HTMLElement>('[data-slot="collapsible-panel"]'),
    ];
    for (const element of elements) {
      if (!element) throw new Error("Expected the animated element to render");
      const style = getComputedStyle(element);
      expect(style.transitionProperty).not.toContain("height");
      expect(style.transitionProperty).not.toContain("width");
      expect(style.transitionDuration).toBe("0s");
    }
  });
});

describe("bdesign component primitives", () => {
  it("sizes avatars and renders a two-character fallback", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Avatar alt="Ada Lovelace" fallback="Ada" size="compact" />
        <Avatar alt="Ada Lovelace" fallback="Ada" size="sm" />
        <Avatar alt="Ada Lovelace" fallback="Ada" size="md" />
        <Avatar alt="Ada Lovelace" fallback="Ada" size="lg" />
        <span data-probe="accent" style={{ backgroundColor: "var(--bd-accent-container)" }} />
      </div>,
    );

    const avatars = [...screen.container.querySelectorAll<HTMLElement>('[data-slot="avatar"]')];
    expect(avatars.map((avatar) => getComputedStyle(avatar).width)).toEqual([
      "20px",
      "32px",
      "40px",
      "48px",
    ]);
    expect(getComputedStyle(avatars[2]!).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="accent"]')!).backgroundColor,
    );
    expect(avatars[0]!.querySelector('[data-slot="avatar-fallback"]')?.textContent).toBe("Ad");
    expect(avatars[0]!.querySelector('[aria-label="Ada Lovelace"]')).not.toBeNull();
  });

  it("tones dots from the bdesign semantic roles", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        {(["neutral", "accent", "success", "warning", "info", "error"] as const).map((tone) => (
          <Dot key={tone} size="md" tone={tone} />
        ))}
        <Dot size="sm" tone="neutral" />
        <span data-probe="neutral" style={{ backgroundColor: "var(--bd-content-tertiary)" }} />
        <span data-probe="error" style={{ backgroundColor: "var(--bd-error-base)" }} />
      </div>,
    );

    const dots = [...screen.container.querySelectorAll<HTMLElement>('[data-slot="dot"]')];
    expect(new Set(dots.map((dot) => getComputedStyle(dot).backgroundColor)).size).toBe(6);
    expect(getComputedStyle(dots[0]!).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="neutral"]')!).backgroundColor,
    );
    expect(getComputedStyle(dots[5]!).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="error"]')!).backgroundColor,
    );
    expect(getComputedStyle(dots[0]!).width).toBe("8px");
    expect(getComputedStyle(dots[6]!).width).toBe("6px");
    expect(dots[0]!.getAttribute("aria-hidden")).toBe("true");
  });

  it("wires a field label, description and error to its control", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Field description="Shown in lists." error="Required." label="Name">
          <Input />
        </Field>
        <span data-probe="error" style={{ color: "var(--bd-error-base)" }} />
      </div>,
    );

    const label = screen.container.querySelector<HTMLLabelElement>('[data-slot="field-label"]');
    const input = screen.container.querySelector<HTMLInputElement>('[data-slot="input"]');
    const description = screen.container.querySelector<HTMLElement>(
      '[data-slot="field-description"]',
    );
    const error = screen.container.querySelector<HTMLElement>('[data-slot="field-error"]');
    if (!label || !input || !description || !error) throw new Error("Expected the field to render");

    expect(label.htmlFor).toBe(input.id);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      [description.id, error.id].filter(Boolean).join(" "),
    );
    expect(error.getAttribute("role")).toBe("alert");
    expect(getComputedStyle(error).color).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="error"]')!).color,
    );
  });

  it("keeps the new primitives on host theme tokens outside bdesign", async () => {
    applyThemePalette("t3-chat");
    try {
      await using screen = await render(
        <div>
          <Avatar alt="Ada Lovelace" fallback="Ada" />
          <Field description="Help" error="Bad" label="Name">
            <Input />
          </Field>
          <ContextChip>Toast</ContextChip>
          <span data-probe="muted" style={{ backgroundColor: "var(--muted)" }} />
          <span data-probe="muted-foreground" style={{ color: "var(--muted-foreground)" }} />
          <span data-probe="destructive" style={{ color: "var(--destructive)" }} />
        </div>,
      );

      const avatar = screen.container.querySelector<HTMLElement>('[data-slot="avatar"]');
      const description = screen.container.querySelector<HTMLElement>(
        '[data-slot="field-description"]',
      );
      const error = screen.container.querySelector<HTMLElement>('[data-slot="field-error"]');
      const chip = screen.container.querySelector<HTMLElement>('[data-slot="context-chip"]');
      if (!avatar || !description || !error || !chip) throw new Error("Expected the primitives");
      const probe = (name: string) =>
        screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!;
      // Theme colors may serialize as oklch or oklab; compare the resolved pixels.
      const normalize = (color: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
      };

      expect(normalize(getComputedStyle(avatar).backgroundColor)).toBe(
        normalize(getComputedStyle(probe("muted")).backgroundColor),
      );
      expect(normalize(getComputedStyle(description).color)).toBe(
        normalize(getComputedStyle(probe("muted-foreground")).color),
      );
      expect(normalize(getComputedStyle(error).color)).toBe(
        normalize(getComputedStyle(probe("destructive")).color),
      );
      expect(getComputedStyle(chip).borderRadius).toBe("4px");
    } finally {
      applyThemePalette("light");
    }
  });

  it("keeps calendar day focus inside the dense grid", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(<Calendar mode="single" />);

    await userEvent.tab();
    const day = screen.container.querySelector<HTMLButtonElement>(
      '[data-slot="calendar"] [data-day] > button',
    );
    const nav = screen.container.querySelector<HTMLButtonElement>(
      '[data-slot="calendar"] button[aria-label*="Previous"]',
    );
    if (!day || !nav) throw new Error("Expected the calendar buttons to render");

    day.focus();
    expect(getComputedStyle(day).outlineStyle).toBe("solid");
    expect(getComputedStyle(day).outlineWidth).toBe("2px");
    expect(getComputedStyle(day).outlineOffset).toBe("-2px");

    await userEvent.tab();
    nav.focus();
    expect(getComputedStyle(nav).outlineStyle).toBe("solid");
    expect(getComputedStyle(nav).outlineWidth).toBe("2px");
    expect(getComputedStyle(nav).outlineOffset).toBe("2px");
  });

  it("lifts the active tab onto the default surface", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-active-tab="true">Tab</div>
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
      </div>,
    );

    const tab = screen.container.querySelector<HTMLElement>('[data-active-tab="true"]');
    if (!tab) throw new Error("Expected the tab to render");
    expect(getComputedStyle(tab).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="surface"]')!).backgroundColor,
    );
    expect(getComputedStyle(tab).boxShadow).not.toBe("none");
  });

  it("renders a selected chip as a pressed accent pill", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <ContextChip selected>Selected</ContextChip>
        <span data-probe="accent" style={{ backgroundColor: "var(--bd-accent-container)" }} />
      </div>,
    );

    const chip = screen.container.querySelector<HTMLElement>('[data-slot="context-chip"]');
    if (!chip) throw new Error("Expected the chip to render");

    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.dataset.selected).toBe("true");
    expect(getComputedStyle(chip).borderRadius).toBe("9999px");
    expect(getComputedStyle(chip).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="accent"]')!).backgroundColor,
    );
    expect(getComputedStyle(chip).minHeight).toBe("28px");
  });
});

describe("bdesign variants and surfaces", () => {
  it("keeps a ghost select borderless with a muted hover fill", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Select defaultValue="main">
          <SelectTrigger size="xs" variant="ghost" aria-label="Branch">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="main">main</SelectItem>
          </SelectPopup>
        </Select>
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
      </div>,
    );

    const trigger = screen.container.querySelector<HTMLElement>('[data-slot="select-trigger"]');
    if (!trigger) throw new Error("Expected the select trigger to render");
    expect(trigger.dataset.variant).toBe("ghost");

    const style = getComputedStyle(trigger);
    expect(style.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.borderRadius).toBe("10px");
    // The skin must not force the 36px input height onto a compact ghost trigger.
    expect(style.height).not.toBe("36px");
    expect(style.minHeight).not.toBe("36px");

    const value = trigger.querySelector<HTMLElement>('[data-slot="select-value"]');
    const icon = trigger.querySelector<HTMLElement>('[data-slot="select-icon"]');
    if (!value || !icon) throw new Error("Expected the select value and icon to render");
    const restColor = style.color;
    expect(getComputedStyle(value).color).toBe(restColor);
    expect(getComputedStyle(icon).color).toBe(restColor);

    await userEvent.hover(trigger);
    await settleTransitions(trigger);
    const hoveredFill = getComputedStyle(trigger).backgroundColor;
    expect(hoveredFill).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="muted"]')!).backgroundColor,
    );
    expect(hoveredFill).not.toBe("rgba(0, 0, 0, 0)");
    const hoverColor = getComputedStyle(trigger).color;
    expect(getComputedStyle(value).color).toBe(hoverColor);
    expect(getComputedStyle(icon).color).toBe(hoverColor);
  });

  it("keeps a ghost input group transparent and the popover group glassy", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <InputGroup variant="ghost">
          <InputGroupInput aria-label="Find" />
        </InputGroup>
        <InputGroup variant="popover">
          <InputGroupInput aria-label="Find in page" />
        </InputGroup>
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
      </div>,
    );

    const ghost = screen.container.querySelector<HTMLElement>('[data-variant="ghost"]');
    const popover = screen.container.querySelector<HTMLElement>('[data-variant="popover"]');
    if (!ghost || !popover) throw new Error("Expected both input groups to render");

    expect(ghost.matches('[data-slot="input-group"]')).toBe(true);
    expect(getComputedStyle(ghost).borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(ghost).backgroundColor).toBe("rgba(0, 0, 0, 0)");

    await userEvent.hover(ghost);
    const hoveredFill = getComputedStyle(ghost).backgroundColor;
    expect(hoveredFill).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="muted"]')!).backgroundColor,
    );
    expect(hoveredFill).not.toBe("rgba(0, 0, 0, 0)");

    // The popover variant owns upstream's glass fill; the skin must not flatten it.
    expect(getComputedStyle(popover).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("rings a custom field shell once and keeps the inner field plain", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div data-slot="field-shell">
        <input aria-label="Field" />
      </div>,
    );

    const shell = screen.container.querySelector<HTMLElement>('[data-slot="field-shell"]');
    const input = screen.container.querySelector<HTMLInputElement>("input");
    if (!shell || !input) throw new Error("Expected the field shell to render");

    await userEvent.tab();

    expect(document.activeElement).toBe(input);
    const style = getComputedStyle(shell);
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineWidth).toBe("2px");
    expect(style.outlineOffset).toBe("2px");
    expect(style.boxShadow).toBe("none");
    expect(getComputedStyle(input).outlineStyle).toBe("none");
    expect(getComputedStyle(input).boxShadow).toBe("none");
  });

  it("resolves the raised-surface utility to the host token in both appearances", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div className="bg-surface-raised" data-probe="utility" />
        <span data-probe="token" style={{ backgroundColor: "var(--surface-raised)" }} />
      </div>,
    );

    const utility = screen.container.querySelector<HTMLElement>('[data-probe="utility"]');
    const token = screen.container.querySelector<HTMLElement>('[data-probe="token"]');
    if (!utility || !token) throw new Error("Expected the surface probes to render");

    expect(getComputedStyle(utility).backgroundColor).toBe(getComputedStyle(token).backgroundColor);

    applyThemePalette(BDESIGN_THEME_ID, "dark");
    try {
      expect(getComputedStyle(utility).backgroundColor).toBe(
        getComputedStyle(token).backgroundColor,
      );
    } finally {
      applyThemePalette(BDESIGN_THEME_ID);
    }
  });

  it("paints the floating-surface hook with the overlay shadow", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div className="shadow-lg" data-floating-surface="" data-probe="floating" />
        <span data-probe="shadow" style={{ boxShadow: "var(--bd-overlay-shadow)" }} />
      </div>,
    );

    const floating = screen.container.querySelector<HTMLElement>("[data-floating-surface]");
    const probe = screen.container.querySelector<HTMLElement>('[data-probe="shadow"]');
    if (!floating || !probe) throw new Error("Expected the floating surface to render");

    expect(getComputedStyle(floating).boxShadow).not.toBe("none");
    expect(getComputedStyle(floating).boxShadow).toBe(getComputedStyle(probe).boxShadow);
  });
});

describe("bdesign audit fixes", () => {
  it("styles tooltips and glass hover cards as opaque floating layers", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-slot="tooltip-popup" data-variant="default">
          Tip
        </div>
        <div data-slot="tooltip-popup" data-variant="glass" className="dropdown-glass">
          Card
        </div>
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
        <span data-probe="shadow" style={{ boxShadow: "var(--bd-overlay-shadow)" }} />
      </div>,
    );

    const tooltip = screen.container.querySelector<HTMLElement>(
      '[data-slot="tooltip-popup"][data-variant="default"]',
    );
    const hoverCard = screen.container.querySelector<HTMLElement>(
      '[data-slot="tooltip-popup"][data-variant="glass"]',
    );
    const surface = screen.container.querySelector<HTMLElement>('[data-probe="surface"]')!;
    const shadow = screen.container.querySelector<HTMLElement>('[data-probe="shadow"]')!;
    if (!tooltip || !hoverCard) throw new Error("Expected the tooltips to render");

    for (const popup of [tooltip, hoverCard]) {
      const style = getComputedStyle(popup);
      expect(style.backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
      expect(style.boxShadow).toBe(getComputedStyle(shadow).boxShadow);
      expect(style.backdropFilter).toBe("none");
    }
    expect(getComputedStyle(tooltip).fontSize).toBe("11px");
    expect(getComputedStyle(tooltip).fontWeight).toBe("600");
    expect(getComputedStyle(hoverCard).fontWeight).toBe("400");
  });

  it("renders empty states on the muted surface at their size roles", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Empty>
          <EmptyTitle>Default</EmptyTitle>
          <EmptyDescription>Description</EmptyDescription>
        </Empty>
        <Empty size="compact">
          <EmptyTitle>Compact</EmptyTitle>
        </Empty>
        <Empty size="hero">
          <EmptyTitle>Hero</EmptyTitle>
        </Empty>
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
        <span data-probe="secondary" style={{ color: "var(--bd-content-secondary)" }} />
      </div>,
    );

    const empties = [...screen.container.querySelectorAll<HTMLElement>('[data-slot="empty"]')];
    expect(empties.map((empty) => empty.dataset.size)).toEqual(["default", "compact", "hero"]);
    for (const empty of empties) {
      expect(getComputedStyle(empty).backgroundColor).toBe(
        getComputedStyle(screen.container.querySelector('[data-probe="muted"]')!).backgroundColor,
      );
      expect(getComputedStyle(empty).borderTopWidth).toBe("0px");
    }
    const titles = [...screen.container.querySelectorAll<HTMLElement>('[data-slot="empty-title"]')];
    expect(titles.map((title) => getComputedStyle(title).fontSize)).toEqual([
      "18px",
      "16px",
      "24px",
    ]);
    const description = screen.container.querySelector<HTMLElement>(
      '[data-slot="empty-description"]',
    )!;
    expect(getComputedStyle(description).color).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="secondary"]')!).color,
    );
  });

  it("uses the navigation role at rest and primary on hover/active", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-right-panel-tab="" data-active-tab="false">
          Inactive
        </div>
        <div data-right-panel-tab="" data-active-tab="true">
          Active
        </div>
        <div data-right-panel-tab="" data-selected-tab="true">
          Selected
        </div>
        <span data-probe="nav" style={{ color: "var(--bd-content-navigation)" }} />
        <span data-probe="primary" style={{ color: "var(--bd-content-primary)" }} />
        <span data-probe="selected" style={{ color: "var(--bd-accent-container-foreground)" }} />
      </div>,
    );

    const tabs = [...screen.container.querySelectorAll<HTMLElement>("[data-right-panel-tab]")];
    const probe = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!)
        .color;
    expect(getComputedStyle(tabs[0]!).color).toBe(probe("nav"));
    expect(getComputedStyle(tabs[1]!).color).toBe(probe("primary"));
    expect(getComputedStyle(tabs[2]!).color).toBe(probe("selected"));
  });

  it("neutralizes dialog-glass cards and app modals onto bdesign surfaces", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <section data-floating-card="" className="dialog-glass rounded-2xl border" />
        <div
          data-slot="dialog-popup"
          data-app-modal=""
          data-floating-surface=""
          className="sm:rounded-2xl sm:border sm:shadow-2xl/40"
        />
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
        <span data-probe="shadow" style={{ boxShadow: "var(--bd-overlay-shadow)" }} />
      </div>,
    );

    const card = screen.container.querySelector<HTMLElement>("[data-floating-card]")!;
    const modal = screen.container.querySelector<HTMLElement>("[data-app-modal]")!;
    const surface = getComputedStyle(
      screen.container.querySelector<HTMLElement>('[data-probe="surface"]')!,
    ).backgroundColor;
    const shadow = getComputedStyle(
      screen.container.querySelector<HTMLElement>('[data-probe="shadow"]')!,
    ).boxShadow;
    for (const element of [card, modal]) {
      const style = getComputedStyle(element);
      expect(style.borderRadius).toBe("12px");
      expect(style.backgroundColor).toBe(surface);
      expect(style.boxShadow).toBe(shadow);
      expect(style.backdropFilter).toBe("none");
    }
  });

  it("skins the context menu fallback through its hooks", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div data-context-menu="true" className="dropdown-glass">
        <button
          type="button"
          role="menuitem"
          style={{ fontSize: "var(--context-menu-item-font-size, 0.875rem)" }}
        >
          Open
        </button>
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
      </div>,
    );

    const menu = screen.container.querySelector<HTMLElement>('[data-context-menu="true"]')!;
    const item = screen.container.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
    expect(getComputedStyle(menu).borderRadius).toBe("12px");
    expect(getComputedStyle(menu).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="surface"]')!).backgroundColor,
    );
    expect(getComputedStyle(item).fontSize).toBe("12px");
  });

  it("caps prose with the language-aware measure", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-chat-markdown="">
          <p data-probe="latin">Some prose</p>
        </div>
        <div lang="zh">
          <div data-chat-markdown="">
            <p data-probe="cjk">中文段落</p>
          </div>
        </div>
      </div>,
    );

    const latin = getComputedStyle(
      screen.container.querySelector<HTMLElement>('[data-probe="latin"]')!,
    ).maxWidth;
    const cjk = getComputedStyle(
      screen.container.querySelector<HTMLElement>('[data-probe="cjk"]')!,
    ).maxWidth;
    expect(latin).not.toBe("none");
    expect(cjk).not.toBe("none");
    expect(latin).not.toBe(cjk);
  });

  it("keeps settings descriptions on the secondary ink", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div data-slot="settings-row">
        <p>Description</p>
        <span data-probe="secondary" style={{ color: "var(--bd-content-secondary)" }} />
      </div>,
    );

    const description = screen.container.querySelector("p")!;
    expect(getComputedStyle(description).color).toBe(
      getComputedStyle(screen.container.querySelector('[data-probe="secondary"]')!).color,
    );
  });

  it("caps readable workspace pages to 48rem and preserves wide/expanded widths", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <WorkspacePageContainer width="readable" data-probe="readable" />
        <WorkspacePageContainer width="wide" data-probe="wide" />
        <WorkspacePageContainer width="expanded" data-probe="expanded" />
      </div>,
    );

    const page = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!);
    expect(page("readable").maxWidth).toBe("768px");
    expect(page("wide").maxWidth).toBe("1024px");
    expect(page("expanded").maxWidth).toBe("1152px");
    for (const name of ["readable", "wide", "expanded"]) {
      expect(page(name).paddingLeft).toBe("20px");
      expect(page(name).paddingTop).toBe("24px");
    }
  });

  it("drives stream-in blur, skeleton sweep, and status pulse motion", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-chat-markdown="" data-streaming="">
          <p>
            <span
              data-bd-blur-unit=""
              data-bd-blur-new=""
              style={{ "--bd-blur-delay": "40ms" } as CSSProperties}
            >
              Hello
            </span>
          </p>
        </div>
        <div data-slot="skeleton" />
        <Skeleton data-probe="registered-skeleton" />
        <span data-status-loop="pulse" className="motion-safe:animate-status-pulse" />
      </div>,
    );

    const unit = screen.container.querySelector<HTMLElement>("[data-bd-blur-unit]")!;
    const style = getComputedStyle(unit);
    expect(style.transitionProperty).toContain("opacity");
    expect(style.transitionProperty).toContain("filter");
    expect(style.transitionDuration).toContain("0.15s");
    expect(style.transitionDelay).toContain("0.04s");

    const skeleton = screen.container.querySelector<HTMLElement>('[data-slot="skeleton"]')!;
    const sweep = getComputedStyle(skeleton, "::after");
    expect(sweep.animationName).toBe("bd-skeleton-sweep");
    expect(sweep.animationDuration).toBe("1.4s");
    expect(sweep.animationPlayState).toBe("paused");

    const registered = screen.container.querySelector<HTMLElement>(
      '[data-probe="registered-skeleton"]',
    )!;
    const visibleState = registered.style.getPropertyValue("--visible-animation-state");
    expect(["paused", "running"]).toContain(visibleState);
    expect(getComputedStyle(registered, "::after").animationPlayState).toBe(visibleState);

    const pulse = screen.container.querySelector<HTMLElement>('[data-status-loop="pulse"]')!;
    expect(getComputedStyle(pulse).animationName).toBe("status-pulse");
  });

  it("gates bdesign headings, CJK tracking, CTA, destructive, and tone hooks", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <h1 data-bdesign-heading="" data-probe="heading" className="tracking-tight">
          Welcome
        </h1>
        <div lang="zh">
          <h1 data-probe="zh-heading" className="tracking-tight">
            中文标题
          </h1>
          <span data-probe="zh-label" className="tracking-widest">
            标签
          </span>
        </div>
        <div data-bdesign-tracking="" data-probe="tracked" className="tracking-tight">
          Draft
        </div>
        <Button size="sm" data-bdesign-hero-cta="" data-probe="hero">
          Add project
        </Button>
        <span data-probe="tone" className={["bd", "tone", "success"].join("-")}>
          Open
        </span>
        <Button
          variant="outline"
          data-bdesign-destructive="outline"
          data-probe="destructive-outline"
        >
          Delete now
        </Button>
        <Button data-bdesign-destructive="filled" data-probe="destructive-filled">
          Restart and reclaim
        </Button>
        <span data-probe="success-token" style={{ color: "var(--bd-success-base)" }} />
        <span data-probe="error-token" style={{ color: "var(--bd-error-base)" }} />
        <span data-probe="error-bg" style={{ backgroundColor: "var(--bd-error-base)" }} />
      </div>,
    );

    const probe = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!);
    const tracking = (element: Element) => {
      const value = getComputedStyle(element).letterSpacing;
      return value === "normal" ? 0 : Number.parseFloat(value);
    };

    expect(probe("heading").fontWeight).toBe("700");
    expect(tracking(screen.container.querySelector('[data-probe="heading"]')!)).toBe(0);
    expect(tracking(screen.container.querySelector('[data-probe="zh-heading"]')!)).toBe(0);
    expect(tracking(screen.container.querySelector('[data-probe="zh-label"]')!)).toBe(0);
    expect(tracking(screen.container.querySelector('[data-probe="tracked"]')!)).toBe(0);
    expect(probe("hero").height).toBe("32px");
    expect(probe("tone").color).toBe(probe("success-token").color);
    expect(probe("destructive-outline").color).toBe(probe("error-token").color);
    expect(probe("destructive-filled").backgroundColor).toBe(probe("error-bg").backgroundColor);

    const bdesignToneColor = probe("tone").color;
    applyThemePalette("t3-chat");
    try {
      expect(probe("tone").color).not.toBe(bdesignToneColor);
      expect(probe("heading").fontWeight).not.toBe("700");
    } finally {
      applyThemePalette(BDESIGN_THEME_ID);
    }
  });

  it("styles the Git Graph panel, annotations, and preview browser chrome", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <div data-git-graph-panel="">
          <header data-git-graph-header="">Commits</header>
          <div data-git-graph-row="">
            <span data-git-graph-ref="">main</span>
          </div>
          <div data-git-graph-details="">
            <button type="button" data-git-graph-file-row="">
              file.ts
            </button>
          </div>
          <div data-git-graph-message="">No commits yet</div>
        </div>
        <div data-diff-comment-annotation="">Comment</div>
        <div data-image-annotation-toolbar="" className="backdrop-blur-xl">
          Toolbar
        </div>
        <div data-preview-browser-toolbar="">Toolbar</div>
        <div data-preview-browser-dialog="" className="shadow-lg">
          Dialog
        </div>
        <div data-preview-browser-badge="" className="backdrop-blur-sm">
          800 × 600
        </div>
        <div data-browser-resize-grip="" />
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
        <span data-probe="accent" style={{ backgroundColor: "var(--bd-accent-container)" }} />
        <span data-probe="primary" style={{ color: "var(--bd-content-primary)" }} />
        <span data-probe="shadow" style={{ boxShadow: "var(--bd-overlay-shadow)" }} />
      </div>,
    );

    const probe = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!);
    const header = screen.container.querySelector<HTMLElement>("[data-git-graph-header]")!;
    const row = screen.container.querySelector<HTMLElement>("[data-git-graph-row]")!;
    const ref = screen.container.querySelector<HTMLElement>("[data-git-graph-ref]")!;
    const details = screen.container.querySelector<HTMLElement>("[data-git-graph-details]")!;
    const fileRow = screen.container.querySelector<HTMLButtonElement>("[data-git-graph-file-row]")!;

    expect(getComputedStyle(header).backgroundColor).toBe(probe("surface").backgroundColor);
    expect(getComputedStyle(row).color).toBe(probe("primary").color);
    await userEvent.hover(row);
    await settleTransitions(row);
    expect(getComputedStyle(row).backgroundColor).toBe(probe("muted").backgroundColor);
    expect(getComputedStyle(ref).borderRadius).toBe("8px");
    expect(getComputedStyle(ref).backgroundColor).toBe(probe("muted").backgroundColor);
    expect(getComputedStyle(details).borderRadius).toBe("10px");
    await userEvent.hover(fileRow);
    await settleTransitions(fileRow);
    expect(getComputedStyle(fileRow).backgroundColor).toBe(probe("muted").backgroundColor);

    const diffComment = screen.container.querySelector<HTMLElement>(
      "[data-diff-comment-annotation]",
    )!;
    expect(getComputedStyle(diffComment).backgroundColor).toBe(probe("accent").backgroundColor);

    const toolbar = screen.container.querySelector<HTMLElement>("[data-image-annotation-toolbar]")!;
    const dialog = screen.container.querySelector<HTMLElement>("[data-preview-browser-dialog]")!;
    const badge = screen.container.querySelector<HTMLElement>("[data-preview-browser-badge]")!;
    for (const element of [toolbar, dialog, badge]) {
      const style = getComputedStyle(element);
      expect(style.boxShadow).toBe(probe("shadow").boxShadow);
      expect(style.backdropFilter).toBe("none");
    }
    const browserToolbar = screen.container.querySelector<HTMLElement>(
      "[data-preview-browser-toolbar]",
    )!;
    expect(getComputedStyle(browserToolbar).backgroundColor).toBe(probe("surface").backgroundColor);
    const grip = screen.container.querySelector<HTMLElement>("[data-browser-resize-grip]")!;
    expect(getComputedStyle(grip).color).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("styles settings tables, diagnostics, pickers, and provider selection", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <table data-settings-table="">
          <thead>
            <tr>
              <th>Name</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Value</td>
            </tr>
          </tbody>
        </table>
        <div data-slot="settings-row" data-selected="true">
          Provider
        </div>
        <button type="button" data-option-tile="" aria-pressed="true">
          Tile
        </button>
        <div data-diagnostics-stat="">
          <div data-diagnostics-stat-label="">CPU</div>
          <div data-diagnostics-stat-value="">42%</div>
        </div>
        <div data-telemetry-error="">Failed</div>
        <div data-telemetry-category="server" />
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
        <span data-probe="secondary" style={{ color: "var(--bd-content-secondary)" }} />
        <span data-probe="primary" style={{ color: "var(--bd-content-primary)" }} />
        <span data-probe="accent" style={{ backgroundColor: "var(--bd-accent-container)" }} />
        <span
          data-probe="accent-muted"
          style={{ backgroundColor: "var(--bd-accent-muted-container)" }}
        />
        <span data-probe="error" style={{ backgroundColor: "var(--bd-error-container)" }} />
      </div>,
    );

    const probe = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!);
    const thead = screen.container.querySelector<HTMLElement>("[data-settings-table] thead")!;
    expect(getComputedStyle(thead).backgroundColor).toBe(probe("muted").backgroundColor);
    expect(getComputedStyle(thead).letterSpacing).toBe("normal");
    expect(getComputedStyle(thead).textTransform).toBe("none");
    expect(
      getComputedStyle(screen.container.querySelector("[data-settings-table] th")!).color,
    ).toBe(probe("secondary").color);

    const selectedRow = screen.container.querySelector<HTMLElement>(
      '[data-slot="settings-row"][data-selected="true"]',
    )!;
    expect(getComputedStyle(selectedRow).backgroundColor).toBe(
      probe("accent-muted").backgroundColor,
    );

    const tile = screen.container.querySelector<HTMLElement>("[data-option-tile]")!;
    expect(getComputedStyle(tile).borderRadius).toBe("12px");
    expect(getComputedStyle(tile).backgroundColor).toBe(probe("accent").backgroundColor);

    const statValue = screen.container.querySelector<HTMLElement>("[data-diagnostics-stat-value]")!;
    expect(getComputedStyle(statValue).color).toBe(probe("primary").color);
    expect(getComputedStyle(statValue).fontWeight).toBe("700");

    const telemetryError = screen.container.querySelector<HTMLElement>("[data-telemetry-error]")!;
    expect(getComputedStyle(telemetryError).backgroundColor).toBe(probe("error").backgroundColor);
  });

  it("renders the right-panel launcher on the muted surface with navigation labels", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div data-right-panel-launcher="">
        <div data-right-panel-launcher-card="">
          <h3 data-right-panel-launcher-title="">Open a surface</h3>
          <button type="button" data-right-panel-launcher-action="" data-highlighted="true">
            Files
          </button>
        </div>
        <span data-probe="muted" style={{ backgroundColor: "var(--bd-surface-muted)" }} />
        <span data-probe="surface" style={{ backgroundColor: "var(--bd-surface-default)" }} />
      </div>,
    );

    const card = screen.container.querySelector<HTMLElement>("[data-right-panel-launcher-card]")!;
    const title = screen.container.querySelector<HTMLElement>("[data-right-panel-launcher-title]")!;
    const action = screen.container.querySelector<HTMLElement>(
      "[data-right-panel-launcher-action]",
    )!;
    const probe = (name: string) =>
      getComputedStyle(screen.container.querySelector<HTMLElement>(`[data-probe="${name}"]`)!);
    expect(getComputedStyle(card).backgroundColor).toBe(probe("muted").backgroundColor);
    expect(getComputedStyle(card).borderRadius).toBe("12px");
    expect(getComputedStyle(title).fontSize).toBe("16px");
    expect(getComputedStyle(title).fontWeight).toBe("700");
    expect(getComputedStyle(action).backgroundColor).toBe(probe("surface").backgroundColor);
    expect(getComputedStyle(action).borderRadius).toBe("9999px");
  });
});
