import { BDESIGN_THEME_ID } from "@t3tools/shared/themePalettes";
import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AnimatedHeight } from "~/components/AnimatedHeight";
import { AnimatedWidth } from "~/components/AnimatedWidth";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";
import { Input } from "~/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";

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
